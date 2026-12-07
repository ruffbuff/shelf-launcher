//! Demo mode, for trailers and screenshots: `SHELF_DEMO=<profile>` swaps the
//! signed-in user for a made-up one. Games, names, art and trailers stay real
//! (they come from the local Steam cache); hours, dates, installs, collections
//! and the play history come from `shelf-demo/<profile>/profile.json` next to
//! the executable. The profile folder is also the data folder, so nothing in the
//! real `shelf-data` is read or written, and Steam actions do nothing.

use crate::sessions::{History, Session};
use crate::sources::{Game, Library};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Deserialize)]
struct Profile {
    name: String,
    /// file in the profile folder
    avatar: Option<String>,
    games: Vec<DemoGame>,
    /// written to the profile's collections.json on first start
    #[serde(default)]
    collections: serde_json::Value,
    #[serde(default)]
    sessions: Vec<Session>,
    since: i64,
    /// settings row to open on start, so a screenshot can show it
    open_settings: Option<String>,
}

#[derive(Deserialize)]
struct DemoGame {
    appid: u32,
    minutes: u64,
    #[serde(default)]
    two_weeks: u64,
    #[serde(default)]
    last_played: i64,
    #[serde(default)]
    installed: bool,
    #[serde(default)]
    size_gb: f64,
    /// share of achievements unlocked, 0..1
    #[serde(default)]
    achieved: f64,
}

/// The demo profile name, when demo mode is on.
pub fn profile() -> Option<String> {
    std::env::var("SHELF_DEMO")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// shelf-demo/<profile> next to the executable.
pub fn dir(name: &str) -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("shelf-demo")
        .join(name)
}

/// Seeds the profile's collections the first time it runs.
pub fn seed(name: &str) {
    let d = dir(name);
    let target = d.join("collections.json");
    if target.exists() {
        return;
    }
    if let Ok(text) = std::fs::read_to_string(d.join("profile.json"))
        && let Ok(p) = serde_json::from_str::<Profile>(&text)
        && p.collections.is_array()
    {
        let _ = std::fs::write(target, p.collections.to_string());
    }
}

/// Replaces the user's data in `lib` with the profile's.
pub fn apply(name: &str, lib: &mut Library) -> Result<(), String> {
    let d = dir(name);
    let text = std::fs::read_to_string(d.join("profile.json"))
        .map_err(|e| format!("demo profile {name}: {e}"))?;
    let p: Profile =
        serde_json::from_str(&text).map_err(|e| format!("demo profile {name}: {e}"))?;

    let mut real: HashMap<u32, Game> = lib.games.drain(..).map(|g| (g.appid, g)).collect();
    for dg in &p.games {
        let Some(mut g) = real.remove(&dg.appid) else {
            continue;
        };
        g.playtime_minutes = dg.minutes;
        g.playtime_2wks = dg.two_weeks;
        g.last_played = dg.last_played;
        g.installed = dg.installed;
        g.updating = false;
        g.install_path = None;
        g.size_on_disk = (dg.size_gb * 1024.0 * 1024.0 * 1024.0) as u64;
        g.achieved = (g.achievements_total as f64 * dg.achieved.clamp(0.0, 1.0)).round() as u32;
        g.screenshots = 0;
        lib.games.push(g);
    }
    lib.games.sort_by(|a, b| a.sort_name.cmp(&b.sort_name));
    let ids: std::collections::HashSet<u32> = lib.games.iter().map(|g| g.appid).collect();
    lib.recent_achievements.retain(|a| ids.contains(&a.appid));
    lib.user_name = Some(p.name);
    lib.avatar = p
        .avatar
        .map(|a| d.join(a))
        .filter(|a| a.exists())
        .map(|a| a.to_string_lossy().to_string());
    lib.collections = Vec::new();
    lib.history = History {
        since: p.since,
        sessions: p.sessions,
    };
    lib.demo = true;
    lib.open_settings = p.open_settings;
    Ok(())
}
