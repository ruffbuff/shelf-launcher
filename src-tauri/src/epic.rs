//! Epic library discovery through Legendary/Heroic's local data.
//!
//! This deliberately reads the local cache instead of calling Epic on every
//! Shelf start. Heroic and standalone Legendary share this metadata layout.

#[cfg(windows)]
use crate::local;
use crate::sources::{Art, Game, GameSource, LaunchTarget, Library, SourceInfo};
#[cfg(windows)]
use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(windows)]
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
    #[serde(default, rename = "bIsIncompleteInstall")]
    incomplete: bool,
}

#[cfg(windows)]
fn valid_app_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

#[cfg(windows)]
pub fn launch_url(app_name: &str) -> Result<String, String> {
    if !valid_app_name(app_name) {
        return Err("invalid Epic app name".into());
    }
    Ok(format!(
        "com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"
    ))
}

#[cfg(not(windows))]
fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn config_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    #[cfg(not(windows))]
    if let Some(config) = std::env::var_os("XDG_CONFIG_HOME") {
        let config = PathBuf::from(config);
        roots.push(config.join("heroic/legendaryConfig/legendary"));
        roots.push(config.join("legendary"));
    }
    #[cfg(not(windows))]
    if let Some(home) = home() {
        roots.push(home.join(".config/heroic/legendaryConfig/legendary"));
        roots.push(home.join(".config/legendary"));
        roots.push(
            home.join(
                ".var/app/com.heroicgameslauncher.hgl/config/heroic/legendaryConfig/legendary",
            ),
        );
    }
    #[cfg(windows)]
    {
        if let Some(app_data) = std::env::var_os("APPDATA") {
            let app_data = PathBuf::from(app_data);
            roots.push(app_data.join("heroic/legendaryConfig/legendary"));
            roots.push(app_data.join("legendary"));
        }
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            roots.push(PathBuf::from(local_app_data).join("heroic/legendaryConfig/legendary"));
        }
    }
    roots
}

fn value_string(value: Option<&Value>) -> Option<String> {
    value.and_then(|v| v.as_str().map(str::to_string))
}

fn number(value: Option<&Value>) -> u64 {
    value
        .and_then(|v| v.as_u64())
        .or_else(|| value.and_then(|v| v.as_str()?.parse().ok()))
        .unwrap_or(0)
}

fn stable_id(app_name: &str) -> u32 {
    // Keep Epic IDs distinct from the usual numeric Steam IDs in the shared
    // frontend maps while remaining stable across launches.
    let mut hash = 2166136261u32;
    for byte in format!("epic:{app_name}").bytes() {
        hash ^= u32::from(byte);
        hash = hash.wrapping_mul(16777619);
    }
    if hash == 0 { 1 } else { hash }
}

fn image(metadata: &Value, kinds: &[&str]) -> Option<String> {
    metadata
        .get("keyImages")?
        .as_array()?
        .iter()
        .find_map(|image| {
            let kind = image.get("type")?.as_str()?;
            kinds
                .iter()
                .any(|candidate| *candidate == kind)
                .then(|| value_string(image.get("url")))?
        })
}

fn metadata_value(file: &Path) -> Option<Value> {
    let value: Value = serde_json::from_str(&fs::read_to_string(file).ok()?).ok()?;
    Some(value.get("metadata").cloned().unwrap_or(value))
}

fn runner_path() -> String {
    let executable = if cfg!(windows) {
        "legendary.exe"
    } else {
        "legendary"
    };
    if let Some(path) = std::env::var_os("PATH").and_then(|path| {
        std::env::split_paths(&path)
            .map(|dir| dir.join(executable))
            .find(|path| path.is_file())
    }) {
        return path.to_string_lossy().into_owned();
    }
    #[cfg(not(windows))]
    for path in [
        "/opt/Heroic/resources/app.asar.unpacked/build/bin/x64/linux/legendary",
        "/usr/lib/heroic-games-launcher/resources/app.asar.unpacked/build/bin/x64/linux/legendary",
        "/app/bin/heroic/resources/app.asar.unpacked/build/bin/x64/linux/legendary",
    ] {
        if Path::new(path).is_file() {
            return path.to_string();
        }
    }
    executable.to_string()
}

fn to_game(app_name: &str, metadata: &Value, installed: Option<&Value>) -> Game {
    let install_path = installed.and_then(|v| value_string(v.get("install_path")));
    let title = value_string(metadata.get("title")).unwrap_or_else(|| app_name.to_string());
    let cover = image(metadata, &["DieselGameBox", "OfferImageWide"]);
    let tall = image(
        metadata,
        &[
            "DieselGameBoxTall",
            "OfferImageTall",
            "DieselStoreFrontTall",
        ],
    );
    Game {
        appid: stable_id(app_name),
        source: GameSource::Epic,
        launch_target: Some(LaunchTarget::Epic {
            app_id: app_name.to_string(),
        }),
        name: title.clone(),
        sort_name: title.to_lowercase(),
        installed: installed.is_some(),
        size_on_disk: installed
            .map(|v| number(v.get("install_size")))
            .unwrap_or(0),
        install_path,
        art: Art {
            cover: cover.clone().or_else(|| tall.clone()),
            hero: cover.clone(),
            hero_blur: cover.clone(),
            logo: image(metadata, &["DieselGameBoxLogo"]),
            header: cover,
            ..Default::default()
        },
        ..Default::default()
    }
}

fn load_games_from_root(root: &Path) -> Vec<Game> {
    let installed: BTreeMap<String, Value> = fs::read_to_string(root.join("installed.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    let mut games = Vec::new();
    let metadata_dir = root.join("metadata");
    if let Ok(entries) = fs::read_dir(&metadata_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(app_name) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let Some(metadata) = metadata_value(&path) else {
                continue;
            };
            games.push(to_game(app_name, &metadata, installed.get(app_name)));
        }
    }
    for (app_name, info) in &installed {
        if !games.iter().any(|game| {
            game.launch_target.as_ref().is_some_and(
                |target| matches!(target, LaunchTarget::Epic { app_id } if app_id == app_name),
            )
        }) {
            games.push(to_game(
                app_name,
                &Value::Object(Default::default()),
                Some(info),
            ));
        }
    }
    games.sort_by(|a, b| a.sort_name.cmp(&b.sort_name));
    games
}

#[cfg(windows)]
fn load_windows_library() -> Option<Library> {
    let data = std::env::var_os("PROGRAMDATA")?;
    let root = PathBuf::from(data).join(r"Epic\EpicGamesLauncher\Data\Manifests");
    let entries = fs::read_dir(&root).ok()?;
    let mut games = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path
            .extension()
            .is_none_or(|e| !e.eq_ignore_ascii_case("item"))
        {
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(manifest) = serde_json::from_str::<Manifest>(text.trim_start_matches('\u{feff}'))
        else {
            continue;
        };
        let is_game = manifest.app_categories.iter().any(|c| c == "games");
        if !is_game || !valid_app_name(&manifest.app_name) || manifest.display_name.is_empty() {
            continue;
        }
        let install = PathBuf::from(&manifest.install_location);
        let art = if manifest.launch_executable.is_empty() {
            Art::default()
        } else {
            local::discover_art(&install.join(&manifest.launch_executable).to_string_lossy())
        };
        games.push(Game {
            appid: stable_id(&manifest.app_name),
            source: GameSource::Epic,
            launch_target: Some(LaunchTarget::Epic {
                app_id: manifest.app_name,
            }),
            name: manifest.display_name.clone(),
            sort_name: manifest.display_name.to_lowercase(),
            installed: !manifest.incomplete && install.is_dir(),
            install_path: Some(manifest.install_location),
            art,
            ..Default::default()
        });
    }
    games.sort_by(|a, b| a.sort_name.cmp(&b.sort_name));
    Some(Library {
        steam_path: String::new(),
        user_name: None,
        avatar: None,
        sources: vec![SourceInfo {
            id: GameSource::Epic,
            name: "Epic Games".into(),
            connected: true,
        }],
        games,
        local_games: Vec::new(),
        recent_achievements: Vec::new(),
        collections: Vec::new(),
        history: Default::default(),
        demo: false,
        open_settings: None,
    })
}

/// Returns an empty, disconnected source when Heroic/Legendary has no local data.
pub fn load_library() -> Result<Library, String> {
    #[cfg(windows)]
    if let Some(library) = load_windows_library() {
        return Ok(library);
    }
    let mut root = None;
    for candidate in config_roots() {
        if candidate.join("metadata").is_dir() || candidate.join("installed.json").is_file() {
            root = Some(candidate);
            break;
        }
    }
    let Some(root) = root else {
        return Ok(empty_library(false));
    };

    let games = load_games_from_root(&root);
    Ok(Library {
        steam_path: String::new(),
        user_name: None,
        avatar: None,
        sources: vec![SourceInfo {
            id: GameSource::Epic,
            name: "Epic Games".into(),
            connected: true,
        }],
        games,
        local_games: Vec::new(),
        recent_achievements: Vec::new(),
        collections: Vec::new(),
        history: Default::default(),
        demo: false,
        open_settings: None,
    })
}

fn empty_library(connected: bool) -> Library {
    Library {
        steam_path: String::new(),
        user_name: None,
        avatar: None,
        sources: vec![SourceInfo {
            id: GameSource::Epic,
            name: "Epic Games".into(),
            connected,
        }],
        games: Vec::new(),
        local_games: Vec::new(),
        recent_achievements: Vec::new(),
        collections: Vec::new(),
        history: Default::default(),
        demo: false,
        open_settings: None,
    }
}

pub fn launch_command(app_id: String) -> Result<super::sources::LaunchCommand, String> {
    Ok(super::sources::LaunchCommand::Executable {
        path: runner_path(),
        args: vec!["launch".into(), app_id],
        working_dir: None,
    })
}

pub fn action_command(
    app_id: String,
    action: &str,
) -> Result<super::sources::LaunchCommand, String> {
    let verb = match action {
        "install" | "uninstall" | "update" => action,
        _ => return Err(format!("unsupported Epic action: {action}")),
    };
    Ok(super::sources::LaunchCommand::Executable {
        path: runner_path(),
        args: vec![verb.into(), app_id],
        working_dir: None,
    })
}

#[cfg(test)]
mod tests {
    use super::{load_games_from_root, stable_id, to_game};
    use serde_json::json;
    use std::fs;

    #[test]
    fn epic_ids_are_stable_and_nonzero() {
        assert_eq!(stable_id("game-name"), stable_id("game-name"));
        assert_ne!(stable_id("game-name"), stable_id("other-game"));
        assert_ne!(stable_id("game-name"), 0);
    }

    #[test]
    fn metadata_becomes_a_launchable_game() {
        let metadata = json!({
            "title": "Example Epic Game",
            "keyImages": [
                { "type": "DieselGameBox", "url": "https://cdn.example/cover.jpg" },
                { "type": "DieselGameBoxLogo", "url": "https://cdn.example/logo.png" }
            ]
        });
        let installed = json!({ "install_path": "/games/example", "install_size": 1234 });
        let game = to_game("ExampleApp", &metadata, Some(&installed));
        assert_eq!(game.name, "Example Epic Game");
        assert!(game.installed);
        assert_eq!(game.install_path.as_deref(), Some("/games/example"));
        assert_eq!(
            game.art.cover.as_deref(),
            Some("https://cdn.example/cover.jpg")
        );
        assert!(matches!(
            game.launch_target,
            Some(super::super::sources::LaunchTarget::Epic { .. })
        ));
    }

    #[test]
    fn heroic_cache_root_loads_metadata_and_installed_state() {
        let root = std::env::temp_dir().join(format!(
            "shelf-epic-test-{}-{}",
            std::process::id(),
            stable_id("fixture")
        ));
        let metadata_dir = root.join("metadata");
        fs::create_dir_all(&metadata_dir).unwrap();
        fs::write(
            metadata_dir.join("FixtureApp.json"),
            serde_json::to_vec(&serde_json::json!({
                "metadata": {
                    "title": "Fixture Game",
                    "keyImages": [{ "type": "DieselGameBox", "url": "https://cdn.example/fixture.jpg" }]
                }
            }))
            .unwrap(),
        )
        .unwrap();
        fs::write(
            root.join("installed.json"),
            serde_json::to_vec(&serde_json::json!({
                "FixtureApp": { "install_path": "/games/fixture", "install_size": 9876 }
            }))
            .unwrap(),
        )
        .unwrap();

        let games = load_games_from_root(&root);
        fs::remove_dir_all(&root).unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].name, "Fixture Game");
        assert!(games[0].installed);
        assert_eq!(games[0].size_on_disk, 9876);
        assert_eq!(
            games[0].art.cover.as_deref(),
            Some("https://cdn.example/fixture.jpg")
        );
    }
}
