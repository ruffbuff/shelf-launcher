//! Source adapters and source-independent launch targets.
//!
//! The first adapter is Steam. Keeping the adapter boundary here means a new
//! store can provide the same library shape without making the UI know how it
//! was discovered or launched.

use serde::{Deserialize, Serialize};

use std::path::PathBuf;

use crate::epic;
use crate::{local, steam};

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
        LaunchTarget::Epic { app_id } => epic::launch_command(app_id),
        LaunchTarget::Gog { .. } => Err("GOG launch is not implemented yet".into()),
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
    use super::{GameSource, LaunchCommand, LaunchTarget, plan_launch};

    #[test]
    fn launch_targets_have_stable_frontend_shape() {
        let value = serde_json::to_value(LaunchTarget::Steam { appid: 42 }).unwrap();
        assert_eq!(value["kind"], "steam");
        assert_eq!(value["appid"], 42);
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
