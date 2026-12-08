//! Source adapters and source-independent launch targets.
//!
//! The first adapter is Steam. Keeping the adapter boundary here means a new
//! store can provide the same library shape without making the UI know how it
//! was discovered or launched.

use serde::{Deserialize, Serialize};

use std::path::{Path, PathBuf};

use crate::{epic, local, steam};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum GameSource {
    #[default]
    Steam,
    Epic,
    Gog,
    Local,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LaunchTarget {
    Steam {
        appid: u32,
    },
    Epic {
        #[serde(rename = "appId")]
        app_id: String,
    },
    Gog {
        game_id: String,
    },
    Executable {
        path: String,
        args: Vec<String>,
        working_dir: Option<String>,
    },
}

pub enum LaunchCommand {
    Url(String),
    Executable {
        path: String,
        args: Vec<String>,
        working_dir: Option<String>,
    },
}

/// Converts a source-neutral target into an OS-level launch operation.
/// The UI and Tauri command layer do not need source-specific URL knowledge.
pub fn plan_launch(target: LaunchTarget) -> Result<LaunchCommand, String> {
    match target {
        LaunchTarget::Steam { appid } => {
            Ok(LaunchCommand::Url(format!("steam://rungameid/{appid}")))
        }
        LaunchTarget::Executable {
            path,
            args,
            working_dir,
        } => Ok(LaunchCommand::Executable {
            path,
            args,
            working_dir,
        }),
        LaunchTarget::Epic { app_id } => {
            #[cfg(windows)]
            {
                epic::launch_url(&app_id).map(LaunchCommand::Url)
            }
            #[cfg(not(windows))]
            {
                epic::launch_command(app_id)
            }
        }
        LaunchTarget::Gog { .. } => Err("GOG launch is not implemented yet".into()),
    }
}

/// The id of the registered local game whose program, arguments and working
/// directory all match exactly.
pub fn registered_id(
    entries: &[LocalGame],
    path: &str,
    args: &[String],
    working_dir: Option<&str>,
) -> Option<u32> {
    entries
        .iter()
        .find(|e| e.path == path && e.args == args && e.working_dir.as_deref() == working_dir)
        .map(|e| e.id)
}

/// The directory to show for `requested`, which must be the install path of a
/// library game. A file (a local game's executable) yields its parent, so that
/// it is never handed to the OS to open.
pub fn folder_to_open(games: &[Game], requested: &str) -> Result<PathBuf, String> {
    if !games
        .iter()
        .any(|g| g.install_path.as_deref() == Some(requested))
    {
        return Err("not a folder of a library game".into());
    }
    let path = Path::new(requested);
    let dir = if path.is_file() {
        path.parent()
    } else {
        Some(path)
    };
    dir.filter(|d| d.is_dir())
        .map(Path::to_path_buf)
        .ok_or_else(|| "folder does not exist".into())
}

/// Only an existing `.exe` file can be registered as a local game.
pub fn check_executable(path: &str) -> Result<(), String> {
    let path = Path::new(path);
    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        if path.is_file()
            && path
                .metadata()
                .map(|m| m.permissions().mode() & 0o111 != 0)
                .unwrap_or(false)
        {
            return Ok(());
        }
    }
    let is_exe = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
    if is_exe && path.is_file() {
        Ok(())
    } else {
        Err("path must be an existing .exe file".into())
    }
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Art {
    pub cover: Option<String>,
    pub hero: Option<String>,
    pub hero_blur: Option<String>,
    pub logo: Option<String>,
    pub header: Option<String>,
    pub video: Option<String>,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LogoPos {
    pub pinned: String,
    pub width_pct: f64,
    pub height_pct: f64,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub appid: u32,
    pub source: GameSource,
    pub launch_target: Option<LaunchTarget>,
    pub name: String,
    pub sort_name: String,
    pub installed: bool,
    pub updating: bool,
    pub size_on_disk: u64,
    pub install_path: Option<String>,
    pub playtime_minutes: u64,
    pub last_played: i64,
    pub release_date: i64,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub review_pct: Option<i64>,
    pub metacritic: Option<i64>,
    pub controller: Option<String>,
    pub art: Art,
    pub logo_pos: Option<LogoPos>,
    pub playtime_2wks: u64,
    pub genres: Vec<String>,
    pub achieved: u32,
    pub achievements_total: u32,
    pub screenshots: u32,
    pub single_player: bool,
    pub multi_player: bool,
    pub coop: bool,
    pub free_to_play: bool,
    pub early_access: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Achievement {
    pub appid: u32,
    pub name: String,
    pub description: String,
    pub icon: Option<String>,
    pub unlocked: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    pub id: GameSource,
    pub name: String,
    pub connected: bool,
}

/// A source-neutral view of background install/update activity.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    pub appid: u32,
    /// "downloading" | "paused" | "queued" | "validating" | "uninstalling"
    pub state: String,
    pub done: u64,
    pub total: u64,
}

/// Source state used to refresh the library after installs change.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Downloads {
    pub active: Vec<Download>,
    /// Every installed appid, so the page notices an install or removal finishing.
    pub installed: Vec<u32>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Screenshot {
    pub path: String,
    pub thumb: Option<String>,
    /// file time, unix seconds
    pub time: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub apps: Vec<u32>,
    pub source: GameSource,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalGame {
    pub id: u32,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub working_dir: Option<String>,
    /// Counted by Shelf from the launches it made itself.
    #[serde(default)]
    pub playtime_minutes: u64,
    /// Unix seconds of the last launch from Shelf, 0 if never.
    #[serde(default)]
    pub last_played: i64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    /// Kept for the current settings/about screen during the migration.
    pub steam_path: String,
    pub user_name: Option<String>,
    pub avatar: Option<String>,
    pub sources: Vec<SourceInfo>,
    pub games: Vec<Game>,
    pub local_games: Vec<LocalGame>,
    pub recent_achievements: Vec<Achievement>,
    pub collections: Vec<Collection>,
    pub history: crate::sessions::History,
    pub demo: bool,
    /// Demo only: the settings row to open on start.
    pub open_settings: Option<String>,
}

/// Every source contributes the same source-neutral library payload.
pub struct SteamAdapter;

impl LibraryAdapter for SteamAdapter {
    fn load_library(&self) -> Result<Library, String> {
        steam::load_library()
    }
}

/// Optional source capabilities consumed by the application service layer.
/// Unsupported operations stay explicit and source-neutral for future stores.
pub trait SourceProvider: LibraryAdapter {
    fn action_url(&self, _appid: u32, _action: &str) -> Result<String, String> {
        Err("source action is not implemented".into())
    }

    fn screenshots(&self, _appid: u32) -> Vec<Screenshot> {
        Vec::new()
    }

    fn downloads(&self) -> Downloads {
        Downloads {
            active: Vec::new(),
            installed: Vec::new(),
        }
    }
}

impl SourceProvider for SteamAdapter {
    fn action_url(&self, appid: u32, action: &str) -> Result<String, String> {
        steam::SteamProvider::action_url(appid, action)
    }

    fn screenshots(&self, appid: u32) -> Vec<Screenshot> {
        steam::SteamProvider::screenshots(appid)
    }

    fn downloads(&self) -> Downloads {
        steam::SteamProvider::downloads()
    }
}

pub struct EpicAdapter;

impl LibraryAdapter for EpicAdapter {
    fn load_library(&self) -> Result<Library, String> {
        epic::load_library()
    }
}

impl SourceProvider for EpicAdapter {}

pub struct LocalAdapter {
    root: PathBuf,
}

/// Source aggregation lives here instead of inside the Tauri command layer.
/// A future source only needs an adapter implementing this contract.
pub trait LibraryAdapter {
    fn load_library(&self) -> Result<Library, String>;
}

pub struct LibraryService {
    adapters: Vec<Box<dyn SourceProvider>>,
}

impl LibraryService {
    pub fn new(local_root: PathBuf) -> Self {
        Self {
            adapters: vec![
                Box::new(SteamAdapter),
                Box::new(EpicAdapter),
                Box::new(LocalAdapter::new(local_root)),
            ],
        }
    }

    pub fn load(&self) -> Result<Library, String> {
        let mut merged: Option<Library> = None;
        for adapter in &self.adapters {
            let next = adapter.load_library()?;
            if let Some(base) = &mut merged {
                base.games.extend(next.games);
                base.sources.extend(next.sources);
                base.local_games.extend(next.local_games);
            } else {
                merged = Some(next);
            }
        }
        merged.ok_or_else(|| "no library sources are configured".into())
    }
}

impl LocalAdapter {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }
}

impl LibraryAdapter for LocalAdapter {
    fn load_library(&self) -> Result<Library, String> {
        local::load_library(&self.root)
    }
}

impl SourceProvider for LocalAdapter {}

#[cfg(test)]
mod tests {
    use super::{
        Game, GameSource, LaunchCommand, LaunchTarget, LocalGame, check_executable, folder_to_open,
        plan_launch, registered_id,
    };

    #[test]
    fn only_an_exact_registered_launch_is_allowed() {
        let entries = [LocalGame {
            id: 1,
            name: "Game".into(),
            path: "game.exe".into(),
            args: vec!["-w".into()],
            working_dir: Some("games".into()),
            playtime_minutes: 0,
            last_played: 0,
        }];
        let args = vec!["-w".to_string()];
        assert_eq!(
            registered_id(&entries, "game.exe", &args, Some("games")),
            Some(1)
        );
        assert_eq!(
            registered_id(&entries, "cmd.exe", &args, Some("games")),
            None
        );
        assert_eq!(
            registered_id(&entries, "game.exe", &[], Some("games")),
            None
        );
        assert_eq!(
            registered_id(&entries, "game.exe", &args, Some("other")),
            None
        );
        assert_eq!(registered_id(&entries, "game.exe", &args, None), None);
        assert_eq!(registered_id(&[], "game.exe", &args, Some("games")), None);
    }

    #[test]
    fn folders_and_executables_are_checked() {
        let dir = std::env::temp_dir().join(format!("shelf-guard-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("Game.EXE");
        let script = dir.join("run.bat");
        std::fs::write(&exe, b"").unwrap();
        std::fs::write(&script, b"").unwrap();
        let text = |p: &std::path::Path| p.to_string_lossy().to_string();
        let game = |p: &std::path::Path| Game {
            install_path: Some(text(p)),
            ..Default::default()
        };
        let missing = dir.join("missing.exe");
        let games = [game(&dir), game(&exe), game(&missing)];

        assert_eq!(folder_to_open(&games, &text(&dir)).unwrap(), dir);
        assert_eq!(folder_to_open(&games, &text(&exe)).unwrap(), dir);
        assert!(folder_to_open(&games, &text(&script)).is_err());
        assert!(folder_to_open(&games, &text(&missing)).is_err());

        assert!(check_executable(&text(&exe)).is_ok());
        assert!(check_executable(&text(&script)).is_err());
        assert!(check_executable(&text(&dir)).is_err());
        assert!(check_executable(&text(&missing)).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn launch_targets_have_stable_frontend_shape() {
        let value = serde_json::to_value(LaunchTarget::Steam { appid: 42 }).unwrap();
        assert_eq!(value["kind"], "steam");
        assert_eq!(value["appid"], 42);

        let epic = LaunchTarget::Epic { app_id: "x".into() };
        assert_eq!(serde_json::to_value(epic).unwrap()["appId"], "x");
    }

    #[test]
    fn source_ids_are_lowercase() {
        assert_eq!(serde_json::to_value(GameSource::Local).unwrap(), "local");
    }

    #[test]
    fn launch_plans_are_source_specific_but_ui_neutral() {
        let command = plan_launch(LaunchTarget::Steam { appid: 42 }).unwrap();
        assert!(matches!(command, LaunchCommand::Url(url) if url == "steam://rungameid/42"));

        let command = plan_launch(LaunchTarget::Executable {
            path: "game.exe".into(),
            args: vec!["--fullscreen".into()],
            working_dir: Some("games".into()),
        })
        .unwrap();
        assert!(matches!(command, LaunchCommand::Executable { path, .. } if path == "game.exe"));
    }
}
