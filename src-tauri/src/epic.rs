//! Epic Games Store, read from the launcher's local install manifests.
//!
//! No login and no network: only `*.item` files are read, nothing is written.
//! A missing launcher or a broken manifest is skipped silently, so Epic can
//! never stop the rest of the library from loading.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::local;
use crate::sources::{Art, Game, GameSource, LaunchTarget, Library, SourceInfo};

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Manifest {
    display_name: String,
    app_name: String,
    install_location: String,
    #[serde(default)]
    launch_executable: String,
    #[serde(default)]
    app_categories: Vec<String>,
    /// Differs from `app_name` for DLC and other add-ons.
    #[serde(default)]
    main_game_app_name: String,
    #[serde(default, rename = "bIsIncompleteInstall")]
    incomplete: bool,
}

/// `AppName` goes into a launcher URL, so only a plain token is accepted.
pub fn valid_app_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn launch_url(app_name: &str) -> Result<String, String> {
    if !valid_app_name(app_name) {
        return Err("invalid Epic app name".into());
    }
    Ok(format!(
        "com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"
    ))
}

/// Stable id in `0x4000_0000..0x8000_0000`: above Steam appids and below the
/// local games, which always have the high bit set.
fn id_for_app(app_name: &str) -> u32 {
    (local::id_for_path(&format!("epic:{app_name}")) & 0x3FFF_FFFF) | 0x4000_0000
}

fn manifest_dir() -> Option<PathBuf> {
    let data = std::env::var_os("PROGRAMDATA")?;
    Some(PathBuf::from(data).join(r"Epic\EpicGamesLauncher\Data\Manifests"))
}

pub fn load_library() -> Library {
    load_from(manifest_dir().as_deref())
}

fn load_from(dir: Option<&Path>) -> Library {
    let entries = dir.and_then(|d| std::fs::read_dir(d).ok());
    let connected = entries.is_some();
    let mut paths: Vec<PathBuf> = entries
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("item"))
        })
        .collect();
    paths.sort();
    let mut seen = HashSet::new();
    let games = paths
        .iter()
        .filter_map(|p| read_game(p))
        .filter(|g| seen.insert(g.appid))
        .collect();
    Library {
        steam_path: String::new(),
        user_name: None,
        avatar: None,
        sources: if connected {
            vec![SourceInfo {
                id: GameSource::Epic,
                name: "Epic Games".into(),
                connected,
            }]
        } else {
            Vec::new()
        },
        games,
        local_games: Vec::new(),
        recent_achievements: Vec::new(),
        collections: Vec::new(),
        history: Default::default(),
        demo: false,
        open_settings: None,
    }
}

fn read_game(path: &Path) -> Option<Game> {
    let text = std::fs::read_to_string(path).ok()?;
    let m: Manifest = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let has = |category: &str| m.app_categories.iter().any(|c| c == category);
    let addon =
        has("addons") || (!m.main_game_app_name.is_empty() && m.main_game_app_name != m.app_name);
    if !has("games") || addon || !valid_app_name(&m.app_name) || m.display_name.is_empty() {
        return None;
    }
    let dir = Path::new(&m.install_location);
    Some(Game {
        appid: id_for_app(&m.app_name),
        source: GameSource::Epic,
        sort_name: m.display_name.to_lowercase(),
        installed: !m.incomplete && dir.is_dir(),
        install_path: Some(m.install_location.clone()),
        art: art_inside(dir, &m.launch_executable),
        launch_target: Some(LaunchTarget::Epic { app_id: m.app_name }),
        name: m.display_name,
        ..Default::default()
    })
}

/// Local art, limited to the install folder: the search climbs parent folders
/// and must not pick up pictures that belong to something else.
fn art_inside(dir: &Path, executable: &str) -> Art {
    if !dir.is_absolute() || executable.is_empty() {
        return Art::default();
    }
    let art = local::discover_art(&dir.join(executable).to_string_lossy());
    let inside = |p: Option<String>| p.filter(|p| Path::new(p).starts_with(dir));
    Art {
        cover: inside(art.cover),
        hero: inside(art.hero),
        hero_blur: inside(art.hero_blur),
        logo: inside(art.logo),
        header: inside(art.header),
        video: inside(art.video),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(app: &str, main: &str, categories: &[&str], location: &Path) -> String {
        serde_json::json!({
            "DisplayName": format!("Title {app}"),
            "AppName": app,
            "MainGameAppName": main,
            "InstallLocation": location.to_string_lossy(),
            "LaunchExecutable": "bin/game.exe",
            "AppCategories": categories,
            "bIsIncompleteInstall": false,
        })
        .to_string()
    }

    #[test]
    fn only_games_are_read_from_manifests() {
        let root = std::env::temp_dir().join(format!("shelf-epic-{}", std::process::id()));
        let manifests = root.join("manifests");
        let install = root.join("install");
        std::fs::create_dir_all(&manifests).unwrap();
        std::fs::create_dir_all(install.join("bin")).unwrap();
        std::fs::write(install.join("cover.png"), b"").unwrap();
        // outside the install folder: must not be picked up
        std::fs::write(root.join("hero.png"), b"").unwrap();
        let games = ["public", "games", "applications"];
        let write = |file: &str, text: String| std::fs::write(manifests.join(file), text).unwrap();
        write("a.item", manifest("Good_1", "Good_1", &games, &install));
        write("b.item", manifest("Dlc", "Good_1", &games, &install));
        write(
            "c.item",
            manifest("Addon", "", &["games", "addons"], &install),
        );
        write("d.item", manifest("Engine", "", &["engines"], &install));
        write("e.item", manifest("bad?name", "", &games, &install));
        write("f.item", "{ broken".into());
        write("g.txt", manifest("Other", "", &games, &install));

        let lib = load_from(Some(&manifests));
        assert_eq!(lib.games.len(), 1);
        let game = &lib.games[0];
        assert_eq!(game.name, "Title Good_1");
        assert!(game.source == GameSource::Epic && game.installed);
        assert_eq!(game.appid, id_for_app("Good_1"));
        assert_eq!(game.appid >> 30, 1);
        assert!(game.art.cover.as_deref().unwrap().ends_with("cover.png"));
        assert!(game.art.hero.is_none());
        assert_eq!(lib.sources.len(), 1);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn no_launcher_means_nothing() {
        let lib = load_from(Some(Path::new("shelf-no-such-folder")));
        assert!(lib.games.is_empty() && lib.sources.is_empty());
    }

    #[test]
    fn launch_url_rejects_unsafe_names() {
        assert_eq!(
            launch_url("Fn-1_a").unwrap(),
            "com.epicgames.launcher://apps/Fn-1_a?action=launch&silent=true"
        );
        for bad in ["", "a/b", "a?x=1", "a b", "a&b", "a%20"] {
            assert!(launch_url(bad).is_err(), "{bad}");
        }
    }
}
