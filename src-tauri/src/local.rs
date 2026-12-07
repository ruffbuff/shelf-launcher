//! Local games: added by hand, or found in the game folders.
//!
//! Shelf intentionally does not scan the whole disk for executables. Only
//! `<drive>:\Games`, `<drive>:\Игры` and folders the user picked are searched,
//! which keeps the library useful and avoids importing unrelated programs.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::sources::{Art, Game, GameSource, LaunchTarget, Library, LocalGame, SourceInfo};

const FILE: &str = "local-games.json";
const SCAN_FILE: &str = "local-scan.json";

/// What the automatic search remembers between runs.
#[derive(Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
struct ScanState {
    /// folders the user picked
    folders: Vec<String>,
    /// ids of removed games: never added again by the search
    removed: Vec<u32>,
}

/// Serializes read-modify-write: a game can exit while another command saves.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

pub fn id_for_path(path: &str) -> u32 {
    let mut hash = 2_166_136_261u32;
    for byte in path.to_lowercase().as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(16_777_619);
    }
    hash | 0x8000_0000
}

pub fn read_entries(root: &Path) -> Result<Vec<LocalGame>, String> {
    let path = root.join(FILE);
    let Ok(text) = fs::read_to_string(path) else {
        return Ok(Vec::new());
    };
    serde_json::from_str(&text).map_err(|e| format!("local games: {e}"))
}

pub fn update_entries(root: &Path, change: impl FnOnce(&mut Vec<LocalGame>)) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut entries = read_entries(root)?;
    change(&mut entries);
    save_entries(root, &entries)
}

/// Adds a game, or replaces the one with the same id keeping its play history.
pub fn upsert(entries: &mut Vec<LocalGame>, mut entry: LocalGame) {
    if let Some(existing) = entries.iter_mut().find(|e| e.id == entry.id) {
        entry.playtime_minutes = existing.playtime_minutes;
        entry.last_played = existing.last_played;
        *existing = entry;
    } else {
        entries.push(entry);
    }
}

pub fn mark_launched(root: &Path, id: u32, now: i64) -> Result<(), String> {
    update_entries(root, |entries| {
        if let Some(e) = entries.iter_mut().find(|e| e.id == id) {
            e.last_played = now;
        }
    })
}

/// Adds a finished run, rounded to whole minutes.
pub fn add_playtime(root: &Path, id: u32, seconds: u64) -> Result<(), String> {
    let minutes = (seconds + 30) / 60;
    if minutes == 0 {
        return Ok(());
    }
    update_entries(root, |entries| {
        if let Some(e) = entries.iter_mut().find(|e| e.id == id) {
            e.playtime_minutes += minutes;
        }
    })
}

fn save_entries(root: &Path, entries: &[LocalGame]) -> Result<(), String> {
    save_json(root, FILE, &entries)
}

fn save_json(root: &Path, file: &str, value: &impl serde::Serialize) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    let tmp = root.join(format!("{file}.tmp"));
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(tmp, root.join(file)).map_err(|e| e.to_string())
}

fn read_scan_state(root: &Path) -> Result<ScanState, String> {
    match fs::read_to_string(root.join(SCAN_FILE)) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("local scan: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ScanState::default()),
        Err(e) => Err(e.to_string()),
    }
}

fn update_scan_state(root: &Path, change: impl FnOnce(&mut ScanState)) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = read_scan_state(root).or_else(|e| {
        // set a broken file aside so that removing a game keeps working
        eprintln!("{e}");
        fs::rename(
            root.join(SCAN_FILE),
            root.join(format!("{SCAN_FILE}.bad")),
        )
        .map(|()| ScanState::default())
        .map_err(|e| e.to_string())
    })?;
    change(&mut state);
    save_json(root, SCAN_FILE, &state)
}

/// Adds a folder to the automatic search. A whole drive is not remembered.
pub fn remember_folder(root: &Path, folder: &str) -> Result<(), String> {
    if Path::new(folder).parent().is_none() {
        return Ok(());
    }
    update_scan_state(root, |state| {
        if !state.folders.iter().any(|f| f == folder) {
            state.folders.push(folder.to_string());
        }
    })
}

/// Adds a game by hand, which also forgets an earlier removal.
pub fn add(root: &Path, entry: LocalGame) -> Result<(), String> {
    let id = entry.id;
    update_scan_state(root, |state| state.removed.retain(|r| *r != id))?;
    update_entries(root, |entries| upsert(entries, entry))
}

/// Removes a game and remembers it. The removal is saved first, so a search
/// running at the same time cannot bring the game back.
pub fn remove(root: &Path, id: u32) -> Result<(), String> {
    update_scan_state(root, |state| {
        if !state.removed.contains(&id) {
            state.removed.push(id);
        }
    })?;
    update_entries(root, |entries| entries.retain(|entry| entry.id != id))
}

/// `Games` and `Игры` on every fixed drive.
fn drive_folders() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetDriveTypeW(root: *const u16) -> u32;
        }
        const DRIVE_FIXED: u32 = 3;
        ('A'..='Z')
            .map(|letter| format!("{letter}:\\"))
            .filter(|drive| {
                let wide: Vec<u16> = drive.encode_utf16().chain([0]).collect();
                // SAFETY: `wide` is a nul-terminated string that outlives the call
                unsafe { GetDriveTypeW(wide.as_ptr()) == DRIVE_FIXED }
            })
            .flat_map(|drive| ["Games", "Игры"].map(|name| Path::new(&drive).join(name)))
            .collect()
    }
    #[cfg(not(windows))]
    Vec::new()
}

/// The automatic search: adds what is new in the drive folders and the picked ones.
pub fn find_games(root: &Path, excluded: &[PathBuf]) -> Result<(), String> {
    add_found(root, &drive_folders(), excluded)
}

fn add_found(root: &Path, defaults: &[PathBuf], excluded: &[PathBuf]) -> Result<(), String> {
    let picked = read_scan_state(root)?.folders;
    let excluded: Vec<PathBuf> = excluded.iter().map(|p| lowercase(p)).collect();
    // Steam and Epic games are already in the library
    let skip = |dir: &Path| {
        let name = dir
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        let dir = lowercase(dir);
        matches!(name.as_str(), "steamapps" | "epic games")
            || excluded.iter().any(|e| dir.starts_with(e))
    };
    let found: Vec<LocalGame> = defaults
        .iter()
        .cloned()
        .chain(picked.iter().map(PathBuf::from))
        .filter(|folder| folder.is_dir() && !skip(folder))
        .flat_map(|folder| candidates(&folder, &skip))
        .collect();
    if found.is_empty() {
        return Ok(());
    }

    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    // read under the lock: a game may have been removed during the walk
    let removed = read_scan_state(root)?.removed;
    let mut entries = read_entries(root)?;
    let before = entries.len();
    for game in found {
        let name = normalize_name(&game.name);
        let known = entries.iter().any(|e| {
            e.id == game.id
                || (!name.is_empty()
                    && normalize_name(&e.name) == name
                    && Path::new(&e.path).is_file())
        });
        if !known && !removed.contains(&game.id) {
            entries.push(game);
        }
    }
    if entries.len() == before {
        return Ok(());
    }
    save_entries(root, &entries)
}

fn lowercase(path: &Path) -> PathBuf {
    PathBuf::from(path.to_string_lossy().to_lowercase())
}

/// Finds likely game executables under a user-selected folder without adding
/// anything automatically. The depth limit and name/size checks keep common
/// redistributables and helper tools out of the candidate list.
pub fn discover(root: &Path) -> Result<Vec<LocalGame>, String> {
    if !root.is_dir() {
        return Err("selected path is not a folder".into());
    }
    Ok(candidates(root, &|_| false))
}

fn candidates(root: &Path, skip: &dyn Fn(&Path) -> bool) -> Vec<LocalGame> {
    let mut found = Vec::new();
    let mut seen_paths = HashSet::new();
    visit(root, 0, &mut found, &mut seen_paths, skip);
    // Several build variants can share one game identity. Prefer the
    // canonical executable ("PunchRollers.exe") over variants such as
    // "PunchRollers fresh.exe" regardless of filesystem traversal order.
    found.sort_by(|a, b| {
        candidate_rank(a)
            .cmp(&candidate_rank(b))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    let mut seen_names = HashSet::new();
    found.retain(|game| seen_names.insert(normalize_name(&game.name)));
    found.sort_by_key(|a| a.name.to_lowercase());
    found
}

fn visit(
    dir: &Path,
    depth: u8,
    found: &mut Vec<LocalGame>,
    seen_paths: &mut HashSet<u32>,
    skip: &dyn Fn(&Path) -> bool,
) {
    if depth > 3 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if !is_ignored_directory(&name) && !skip(&path) {
                visit(&path, depth + 1, found, seen_paths, skip);
            }
            continue;
        }
        let is_exe = path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
        let large_enough = entry
            .metadata()
            .map(|m| m.len() >= 5 * 1024 * 1024)
            .unwrap_or(false);
        let name = path
            .file_stem()
            .and_then(|n| n.to_str())
            .unwrap_or_default();
        let lower = name.to_lowercase();
        let ignored = [
            "unins",
            "uninstall",
            "setup",
            "install",
            "vcredist",
            "dxsetup",
            "crashreport",
            "reporting",
            "before",
            "backup",
            "debug",
        ]
        .iter()
        .any(|part| lower.contains(part));
        let tool = matches!(
            lower.as_str(),
            "godot" | "rojo" | "shelf" | "python" | "node" | "cargo" | "rustc"
        );
        if !is_exe || !large_enough || ignored || tool {
            continue;
        }
        let path_string = path.to_string_lossy().to_string();
        let id = id_for_path(&path_string);
        // A project often leaves several copies of the same executable in
        // different build folders. Keep one candidate per display name so a
        // scan does not turn development artefacts into duplicate games.
        let display_name = name.replace(['_', '-'], " ");
        if seen_paths.insert(id) {
            found.push(LocalGame {
                id,
                name: display_name,
                path: path_string,
                args: Vec::new(),
                working_dir: path.parent().map(|p| p.to_string_lossy().to_string()),
                playtime_minutes: 0,
                last_played: 0,
            });
        }
    }
}

fn candidate_rank(game: &LocalGame) -> u8 {
    let name = game.name.to_lowercase();
    let canonical = normalize_name(&game.name);
    if name == canonical { 0 } else { 1 }
}

fn normalize_name(name: &str) -> String {
    let words: Vec<String> = name
        .replace(['_', '-'], " ")
        .split_whitespace()
        .map(str::to_lowercase)
        .collect();
    let cut = words.iter().position(|word| {
        matches!(
            word.as_str(),
            "fresh" | "dev" | "debug" | "test" | "prototype" | "copy"
        )
    });
    words[..cut.unwrap_or(words.len())].join(" ")
}

fn is_ignored_directory(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | ".godot"
            | "node_modules"
            | "bin"
            | "obj"
            | "debug"
            | "incremental"
            | "redist"
            | "redistributables"
            | "runtime"
            | "engine"
            | "support"
            | "__installer__"
    ) || name.contains("godot")
}

pub fn load_library(root: &Path) -> Result<Library, String> {
    // a broken file must not take the other sources down; writes still refuse it
    let local_games = read_entries(root).unwrap_or_else(|e| {
        eprintln!("{e}");
        Vec::new()
    });
    let games = local_games.iter().map(to_game).collect();
    Ok(Library {
        steam_path: String::new(),
        user_name: None,
        avatar: None,
        sources: vec![SourceInfo {
            id: GameSource::Local,
            name: "Local".into(),
            connected: true,
        }],
        games,
        local_games,
        recent_achievements: Vec::new(),
        collections: Vec::new(),
        history: Default::default(),
        demo: false,
        open_settings: None,
    })
}

fn to_game(entry: &LocalGame) -> Game {
    let installed = Path::new(&entry.path).is_file();
    Game {
        appid: entry.id,
        source: GameSource::Local,
        launch_target: Some(LaunchTarget::Executable {
            path: entry.path.clone(),
            args: entry.args.clone(),
            working_dir: entry.working_dir.clone(),
        }),
        name: entry.name.clone(),
        sort_name: entry.name.to_lowercase(),
        installed,
        playtime_minutes: entry.playtime_minutes,
        last_played: entry.last_played,
        install_path: Some(entry.path.clone()),
        art: discover_art(&entry.path),
        ..Default::default()
    }
}

pub(crate) fn discover_art(executable: &str) -> Art {
    let Some(dir) = Path::new(executable).parent() else {
        return Art::default();
    };
    let exe_stem = Path::new(executable)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_lowercase();
    Art {
        cover: find_media(
            dir,
            &[
                "cover",
                "box",
                "poster",
                "library",
                "library_capsule",
                "library_capsule_600x900",
                "icon",
                "game",
                &exe_stem,
            ],
        ),
        hero: find_media(
            dir,
            &[
                "hero",
                "background",
                "backdrop",
                "main_capsule",
                "header_capsule",
            ],
        ),
        hero_blur: None,
        logo: find_media(dir, &["logo", "wordmark"]),
        header: find_media(dir, &["header", "header_capsule"]),
        video: find_media_with_extensions(
            dir,
            &["trailer", "teaser", "background", "video"],
            &["mp4", "webm", "m4v"],
        ),
    }
}

fn find_media(dir: &Path, stems: &[&str]) -> Option<String> {
    find_media_with_extensions(dir, stems, &["jpg", "jpeg", "png", "webp"])
}

fn find_media_with_extensions(dir: &Path, stems: &[&str], extensions: &[&str]) -> Option<String> {
    let mut ancestors = Vec::new();
    let mut current = Some(dir);
    for _ in 0..4 {
        let Some(path) = current else { break };
        ancestors.push(path.to_path_buf());
        current = path.parent();
    }
    for ancestor in ancestors {
        for base in [
            ancestor.clone(),
            ancestor.join("assets"),
            ancestor.join("media"),
            ancestor.join("art"),
            ancestor.join("marketing"),
        ] {
            for stem in stems {
                if stem.is_empty() {
                    continue;
                }
                for ext in extensions {
                    let path = base.join(format!("{stem}.{ext}"));
                    if path.is_file() {
                        return Some(path.to_string_lossy().to_string());
                    }
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::{
        add_found, add_playtime, candidate_rank, id_for_path, load_library, mark_launched,
        normalize_name, read_entries, remember_folder, remove, to_game, update_entries, upsert,
    };
    use crate::sources::LocalGame;

    #[test]
    fn ids_are_stable_and_reserved_for_local_games() {
        let id = id_for_path("C:/Games/MyGame/game.exe");
        assert_eq!(id, id_for_path("c:/games/mygame/game.exe"));
        assert_ne!(id & 0x8000_0000, 0);
    }

    #[test]
    fn scan_names_are_normalized_for_deduplication() {
        assert_eq!(normalize_name("Pixel_ARPG"), "pixel arpg");
        assert_eq!(normalize_name(" pixel   arpg "), "pixel arpg");
        assert_eq!(normalize_name("PunchRollers fresh"), "punchrollers");
    }

    #[test]
    fn canonical_executable_wins_over_variant() {
        let canonical = LocalGame {
            id: 1,
            name: "PunchRollers".into(),
            path: "p.exe".into(),
            args: Vec::new(),
            working_dir: None,
            playtime_minutes: 0,
            last_played: 0,
        };
        let variant = LocalGame {
            id: 2,
            name: "PunchRollers fresh".into(),
            path: "fresh.exe".into(),
            args: Vec::new(),
            working_dir: None,
            playtime_minutes: 0,
            last_played: 0,
        };
        assert!(candidate_rank(&canonical) < candidate_rank(&variant));
    }

    fn exe(path: &std::path::Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let file = std::fs::File::create(path).unwrap();
        file.set_len(6 * 1024 * 1024).unwrap();
    }

    #[test]
    fn found_games_are_added_once_and_stay_removed() {
        let dir = std::env::temp_dir().join(format!("shelf-local-find-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (data, games, picked) = (dir.join("data"), dir.join("Games"), dir.join("picked"));
        exe(&games.join("Alpha").join("Alpha.exe"));
        exe(&games.join("steamapps").join("common").join("Valve.exe"));
        exe(&games.join("EpicOne").join("EpicOne.exe"));
        exe(&picked.join("Beta.exe"));
        let excluded = [games.join("epicone")];
        let scan = || add_found(&data, std::slice::from_ref(&games), &excluded).unwrap();
        let names = || {
            let entries = read_entries(&data).unwrap();
            entries.into_iter().map(|e| e.name).collect::<Vec<_>>()
        };

        scan();
        scan();
        assert_eq!(names(), ["Alpha"]);

        remember_folder(&data, &picked.to_string_lossy()).unwrap();
        scan();
        assert_eq!(names(), ["Alpha", "Beta"]);

        let alpha = read_entries(&data).unwrap()[0].id;
        remove(&data, alpha).unwrap();
        scan();
        assert_eq!(names(), ["Beta"]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn corrupt_file_leaves_the_library_loading_and_is_not_overwritten() {
        let dir = std::env::temp_dir().join(format!("shelf-local-bad-{}", std::process::id()));
        exe(&dir.join("Games").join("Alpha.exe"));
        std::fs::write(dir.join("local-games.json"), "[1").unwrap();
        assert!(load_library(&dir).unwrap().games.is_empty());
        assert!(add_found(&dir, &[dir.join("Games")], &[]).is_err());
        let text = std::fs::read_to_string(dir.join("local-games.json")).unwrap();
        assert_eq!(text, "[1");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn old_file_loads_and_play_time_accumulates() {
        let dir = std::env::temp_dir().join(format!("shelf-local-time-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("local-games.json"),
            r#"[{"id":1,"name":"Game","path":"game.exe","workingDir":null}]"#,
        )
        .unwrap();
        let old = read_entries(&dir).unwrap().remove(0);
        assert_eq!((old.playtime_minutes, old.last_played), (0, 0));

        mark_launched(&dir, 1, 5_000).unwrap();
        add_playtime(&dir, 1, 10).unwrap(); // a launcher that exits at once
        add_playtime(&dir, 1, 600).unwrap();
        add_playtime(&dir, 1, 90).unwrap();
        let played = read_entries(&dir).unwrap().remove(0);
        let game = to_game(&played);
        assert_eq!((game.playtime_minutes, game.last_played), (12, 5_000));

        // adding the same game again keeps its history
        update_entries(&dir, |entries| {
            let mut again = old.clone();
            again.name = "Renamed".into();
            upsert(entries, again);
        })
        .unwrap();
        let entries = read_entries(&dir).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "Renamed");
        assert_eq!(entries[0].playtime_minutes, 12);
        assert_eq!(entries[0].last_played, 5_000);
        let _ = std::fs::remove_dir_all(dir);
    }
}
