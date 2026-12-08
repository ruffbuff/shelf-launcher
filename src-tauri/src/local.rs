//! Explicitly registered local games.
//!
//! Shelf intentionally does not scan the whole disk for executables. Users
//! add the executable they want, which keeps the library useful and avoids
//! importing installers, tools, and unrelated programs.

use std::collections::HashSet;
use std::fs;
use std::path::Path;

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

use crate::sources::{Art, Game, GameSource, LaunchTarget, Library, LocalGame, SourceInfo};

const FILE: &str = "local-games.json";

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

pub fn save_entries(root: &Path, entries: &[LocalGame]) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(entries).map_err(|e| e.to_string())?;
    let tmp = root.join(format!("{FILE}.tmp"));
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(tmp, root.join(FILE)).map_err(|e| e.to_string())
}

/// Finds likely game executables under a user-selected folder without adding
/// anything automatically. The depth limit and name/size checks keep common
/// redistributables and helper tools out of the candidate list.
pub fn discover(root: &Path) -> Result<Vec<LocalGame>, String> {
    if !root.is_dir() {
        return Err("selected path is not a folder".into());
    }
    let mut found = Vec::new();
    let mut seen_paths = HashSet::new();
    visit(root, 0, &mut found, &mut seen_paths);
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
    Ok(found)
}

fn visit(dir: &Path, depth: u8, found: &mut Vec<LocalGame>, seen_paths: &mut HashSet<u32>) {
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
            if !is_ignored_directory(&name) {
                visit(&path, depth + 1, found, seen_paths);
            }
            continue;
        }
        let is_windows_exe = path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
        #[cfg(unix)]
        let is_linux_exe = entry
            .metadata()
            .map(|m| m.permissions().mode() & 0o111 != 0)
            .unwrap_or(false);
        #[cfg(not(unix))]
        let is_linux_exe = false;
        let is_exe = is_windows_exe || is_linux_exe;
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
    let local_games = read_entries(root)?;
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
        install_path: Some(entry.path.clone()),
        art: discover_art(&entry.path),
        ..Default::default()
    }
}

fn discover_art(executable: &str) -> Art {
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
    use super::{candidate_rank, id_for_path, normalize_name};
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
        };
        let variant = LocalGame {
            id: 2,
            name: "PunchRollers fresh".into(),
            path: "fresh.exe".into(),
            args: Vec::new(),
            working_dir: None,
        };
        assert!(candidate_rank(&canonical) < candidate_rank(&variant));
    }
}
