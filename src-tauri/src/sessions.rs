//! Play session history. Steam keeps only totals, so on every library read the
//! totals are compared with the previous snapshot and the growth is appended to
//! `sessions.jsonl` as `{appid, start, minutes}`.
//!
//! Records are append-only. While a game is still running Steam can bump its
//! total more than once with the same `LastPlayed`; those records share a
//! `start` and are merged (summed) when read.

use crate::sources::Game;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Session {
    pub appid: u32,
    /// Unix seconds, best guess of when the session began.
    pub start: i64,
    pub minutes: u64,
}

#[derive(Serialize, Deserialize, Default)]
struct Snapshot {
    /// When Shelf first took a snapshot: history starts here.
    since: i64,
    /// appid -> (total minutes, last played)
    games: HashMap<u32, (u64, i64)>,
}

pub struct SessionLog {
    dir: PathBuf,
    // library reads can overlap (window focus + F5); recording must not
    lock: Mutex<()>,
}

/// Merged history plus the moment it started.
#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct History {
    pub since: i64,
    pub sessions: Vec<Session>,
}

impl SessionLog {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            lock: Mutex::new(()),
        }
    }

    /// Diffs `games` against the last snapshot, appends new sessions, saves the
    /// new snapshot and returns the whole merged history.
    pub fn record(&self, games: &[Game], now: i64) -> History {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let snap_path = self.dir.join("snapshot.json");
        let log_path = self.dir.join("sessions.jsonl");

        let prev: Option<Snapshot> = fs::read_to_string(&snap_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());
        let mut next = Snapshot {
            since: prev.as_ref().map(|p| p.since).unwrap_or(now),
            games: games
                .iter()
                .map(|g| (g.appid, (g.playtime_minutes, g.last_played)))
                .collect(),
        };
        // keep entries for games that vanished from this read (e.g. a library
        // folder on a disconnected drive), so their totals aren't counted again
        if let Some(p) = &prev {
            for (id, v) in &p.games {
                next.games.entry(*id).or_insert(*v);
            }
        }

        if let Some(p) = &prev {
            let new = diff(&p.games, games, now);
            if !new.is_empty() {
                let _ = fs::create_dir_all(&self.dir);
                if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&log_path) {
                    for s in &new {
                        if let Ok(line) = serde_json::to_string(s) {
                            let _ = writeln!(f, "{line}");
                        }
                    }
                }
            }
        }

        if prev.as_ref().map(|p| p.games != next.games).unwrap_or(true) {
            let _ = fs::create_dir_all(&self.dir);
            if let Ok(json) = serde_json::to_string(&next) {
                let tmp = self.dir.join("snapshot.json.tmp");
                if fs::write(&tmp, json).is_ok() {
                    let _ = fs::rename(&tmp, &snap_path);
                }
            }
        }

        History {
            since: next.since,
            sessions: read_merged(&log_path),
        }
    }
}

/// How far past its length a session may still be "the same one" (Steam writes
/// totals on exit and now and then while running).
const STILL_RUNNING_SLACK: i64 = 6 * 3600;

/// Sessions implied by the growth of each game's total since the snapshot.
fn diff(prev: &HashMap<u32, (u64, i64)>, games: &[Game], now: i64) -> Vec<Session> {
    let mut out = Vec::new();
    for g in games {
        let Some(&(old_min, old_last)) = prev.get(&g.appid) else {
            continue;
        };
        if g.playtime_minutes <= old_min {
            continue;
        }
        let minutes = g.playtime_minutes - old_min;
        // Steam sets LastPlayed when a game starts; if it moved, that is the start.
        // If it didn't and the game could have been running since then, the minutes
        // belong to that same session. Otherwise (time synced from another PC, long
        // after the last launch here) the session is dated to when Shelf noticed it.
        let span = minutes as i64 * 60;
        let start = if g.last_played > old_last {
            g.last_played
        } else if old_last > 0 && now - old_last <= span + STILL_RUNNING_SLACK {
            old_last
        } else {
            now - span
        };
        out.push(Session {
            appid: g.appid,
            start,
            minutes,
        });
    }
    out
}

/// Reads the log, merging records that share a game and a start.
fn read_merged(path: &Path) -> Vec<Session> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let mut merged: Vec<Session> = Vec::new();
    let mut index: HashMap<(u32, i64), usize> = HashMap::new();
    for line in text.lines() {
        let Ok(s) = serde_json::from_str::<Session>(line) else {
            continue;
        };
        match index.get(&(s.appid, s.start)) {
            Some(&i) => merged[i].minutes += s.minutes,
            None => {
                index.insert((s.appid, s.start), merged.len());
                merged.push(s);
            }
        }
    }
    merged.sort_by_key(|s| s.start);
    merged
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(appid: u32, minutes: u64, last: i64) -> Game {
        Game {
            appid,
            playtime_minutes: minutes,
            last_played: last,
            ..Default::default()
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("shelf-sessions-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn first_read_only_takes_a_snapshot() {
        let dir = temp_dir("first");
        let log = SessionLog::new(dir.clone());
        let h = log.record(&[game(10, 600, 1_000)], 5_000);
        assert_eq!(h.since, 5_000);
        assert!(h.sessions.is_empty());
        assert!(dir.join("snapshot.json").exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn growth_becomes_a_session_starting_at_last_played() {
        let dir = temp_dir("growth");
        let log = SessionLog::new(dir.clone());
        log.record(&[game(10, 600, 1_000), game(20, 30, 900)], 5_000);
        let h = log.record(&[game(10, 645, 8_000), game(20, 30, 900)], 9_000);
        assert_eq!(h.since, 5_000);
        assert_eq!(
            h.sessions,
            vec![Session {
                appid: 10,
                start: 8_000,
                minutes: 45
            }]
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn updates_during_one_session_are_merged() {
        let dir = temp_dir("merge");
        let log = SessionLog::new(dir.clone());
        log.record(&[game(10, 600, 1_000)], 5_000);
        log.record(&[game(10, 620, 8_000)], 9_000); // still playing
        let h = log.record(&[game(10, 650, 8_000)], 10_000); // same LastPlayed
        assert_eq!(
            h.sessions,
            vec![Session {
                appid: 10,
                start: 8_000,
                minutes: 50
            }]
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn time_synced_long_after_the_last_launch_is_dated_now() {
        let dir = temp_dir("synced");
        let log = SessionLog::new(dir.clone());
        log.record(&[game(10, 600, 1_000)], 5_000);
        // 11 extra minutes, LastPlayed unchanged, three weeks later
        let now = 1_000 + 21 * 86_400;
        let h = log.record(&[game(10, 611, 1_000)], now);
        assert_eq!(
            h.sessions,
            vec![Session {
                appid: 10,
                start: now - 660,
                minutes: 11
            }]
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn no_change_or_a_drop_records_nothing() {
        let dir = temp_dir("drop");
        let log = SessionLog::new(dir.clone());
        log.record(&[game(10, 600, 1_000)], 5_000);
        log.record(&[game(10, 600, 1_000)], 6_000);
        let h = log.record(&[game(10, 500, 1_000)], 7_000);
        assert!(h.sessions.is_empty());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_game_missing_from_one_read_is_not_counted_twice() {
        let dir = temp_dir("missing");
        let log = SessionLog::new(dir.clone());
        log.record(&[game(10, 600, 1_000), game(20, 100, 900)], 5_000);
        log.record(&[game(10, 600, 1_000)], 6_000); // drive with game 20 unplugged
        let h = log.record(&[game(10, 600, 1_000), game(20, 100, 900)], 7_000);
        assert!(h.sessions.is_empty());
        let _ = fs::remove_dir_all(dir);
    }
}
