mod demo;
mod epic;
mod local;
mod sessions;
mod sources;
mod steam;
mod trailer;
mod vdf;

use crate::sources::SourceProvider;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
struct LibrarySnapshot {
    value: Mutex<Option<(Instant, sources::Library)>>,
}

const FORCE_REFRESH_COOLDOWN: Duration = Duration::from_millis(650);

#[tauri::command]
async fn get_library(
    app: tauri::AppHandle,
    force: Option<bool>,
    find_games: Option<bool>,
) -> Result<sources::Library, String> {
    let force = force.unwrap_or(false);
    if let Some((loaded_at, lib)) = app
        .state::<LibrarySnapshot>()
        .value
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
    {
        if !force || loaded_at.elapsed() < FORCE_REFRESH_COOLDOWN {
            return Ok(lib);
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        // only on a forced read, so the first screen never waits; a demo never looks at real drives
        if force && find_games.unwrap_or(false) && demo::profile().is_none() {
            let mut excluded: Vec<PathBuf> = steam::find_steam_path().into_iter().collect();
            let epic = epic::load_library()?.games.into_iter();
            excluded.extend(
                epic.filter_map(|g| g.install_path)
                    .filter(|p| !p.is_empty())
                    .map(PathBuf::from),
            );
            if let Err(e) = local::find_games(&data_root(), &excluded) {
                eprintln!("{e}");
            }
        }
        let mut lib = sources::LibraryService::new(data_root()).load()?;
        allow_epic_art(&app, &lib.games);
        if let Some(name) = demo::profile() {
            demo::apply(&name, &mut lib)?;
            return Ok(lib);
        }
        lib.history = app
            .state::<sessions::SessionLog>()
            .record(&lib.games, unix_now());
        app.state::<LibrarySnapshot>()
            .value
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .replace((Instant::now(), lib.clone()));
        Ok(lib)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Epic install folders can be anywhere, so each picture or clip found there is
/// allowed one by one, never the folder.
fn allow_epic_art(app: &tauri::AppHandle, games: &[sources::Game]) {
    let scope = app.asset_protocol_scope();
    for game in games {
        if game.source != sources::GameSource::Epic {
            continue;
        }
        let a = &game.art;
        for file in [&a.cover, &a.hero, &a.logo, &a.header, &a.video]
            .into_iter()
            .flatten()
        {
            let _ = scope.allow_file(file);
        }
    }
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[tauri::command]
fn add_local_game(
    name: String,
    path: String,
    args: String,
    working_dir: Option<String>,
) -> Result<(), String> {
    let path = path.trim().to_string();
    let name = name.trim().to_string();
    if name.is_empty() || path.is_empty() {
        return Err("name and executable path are required".into());
    }
    sources::check_executable(&path)?;
    let entry = sources::LocalGame {
        id: local::id_for_path(&path),
        name,
        path,
        args: args.split_whitespace().map(str::to_string).collect(),
        working_dir: working_dir.filter(|p| !p.trim().is_empty()),
        playtime_minutes: 0,
        last_played: 0,
    };
    local::add(&data_root(), entry)
}

#[tauri::command]
fn remove_local_game(id: u32) -> Result<(), String> {
    local::remove(&data_root(), id)
}

#[tauri::command]
async fn pick_local_folder() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let folder = rfd::FileDialog::new()
            .set_title("Choose a folder with games")
            .pick_folder()
            .map(|p| p.to_string_lossy().to_string())?;
        if let Err(e) = local::remember_folder(&data_root(), &folder) {
            eprintln!("{e}");
        }
        Some(folder)
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn scan_local_folder(path: String) -> Result<Vec<sources::LocalGame>, String> {
    tauri::async_runtime::spawn_blocking(move || local::discover(std::path::Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// Launches a game through its source-specific target. UI code does not need
/// to know how a source represents a launch action.
#[tauri::command]
fn launch_game(app: tauri::AppHandle, target: sources::LaunchTarget) -> Result<(), String> {
    if demo::profile().is_some() {
        return Ok(());
    }
    match sources::plan_launch(target)? {
        sources::LaunchCommand::Url(url) => app
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|e| e.to_string()),
        sources::LaunchCommand::Executable {
            path,
            args,
            working_dir,
        } => {
            let root = data_root();
            let entries = local::read_entries(&root)?;
            let Some(id) = sources::registered_id(&entries, &path, &args, working_dir.as_deref())
            else {
                return Err("not a registered local game".into());
            };
            let mut command = std::process::Command::new(path);
            command.args(args);
            if let Some(dir) = working_dir {
                command.current_dir(dir);
            }
            let mut child = command.spawn().map_err(|e| e.to_string())?;
            let started = std::time::Instant::now();
            // the game is already running: a failed write must not report a failed launch
            if let Err(e) = local::mark_launched(&root, id, unix_now()) {
                eprintln!("{e}");
            }
            std::thread::spawn(move || {
                if child.wait().is_ok()
                    && let Err(e) = local::add_playtime(&root, id, started.elapsed().as_secs())
                {
                    eprintln!("{e}");
                }
            });
            Ok(())
        }
    }
}

#[tauri::command]
async fn get_trailer(app: tauri::AppHandle, appid: u32) -> Result<trailer::Trailer, String> {
    tauri::async_runtime::spawn_blocking(move || {
        trailer::TrailerProvider::trailer(&*app.state::<trailer::TrailerCache>(), appid)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens a steam:// action for a game: run, install, store page, details.
#[tauri::command]
fn steam_action(app: tauri::AppHandle, appid: u32, action: String) -> Result<(), String> {
    if demo::profile().is_some() {
        return Ok(()); // a demo never installs, removes or starts anything
    }
    let url = sources::SteamAdapter.action_url(appid, &action)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn epic_action(app_id: String, action: String) -> Result<(), String> {
    match epic::action_command(app_id, &action)? {
        sources::LaunchCommand::Executable {
            path,
            args,
            working_dir,
        } => {
            let mut command = std::process::Command::new(path);
            command.args(args);
            if let Some(dir) = working_dir {
                command.current_dir(dir);
            }
            command.spawn().map_err(|e| e.to_string())?;
            Ok(())
        }
        sources::LaunchCommand::Url(_) => Err("Epic actions cannot open URLs".into()),
    }
}

#[tauri::command]
async fn get_screenshots(appid: u32) -> Result<Vec<sources::Screenshot>, String> {
    tauri::async_runtime::spawn_blocking(move || sources::SteamAdapter.screenshots(appid))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_downloads() -> Result<sources::Downloads, String> {
    tauri::async_runtime::spawn_blocking(|| sources::SteamAdapter.downloads())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_folder(app: tauri::AppHandle, path: String) -> Result<(), String> {
    if demo::profile().is_some() {
        return Ok(());
    }
    let dir = match app
        .state::<LibrarySnapshot>()
        .value
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        Some((_, lib)) => sources::folder_to_open(&lib.games, &path)?,
        None => return Err("library is not loaded yet".into()),
    };
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

const COLLECTIONS_FILE: &str = "collections.json";

/// Shelf's own collections, stored as JSON the page owns; "[]" when there are none yet.
#[tauri::command]
fn load_collections() -> String {
    std::fs::read_to_string(data_root().join(COLLECTIONS_FILE)).unwrap_or_else(|_| "[]".into())
}

#[tauri::command]
fn save_collections(json: String) -> Result<(), String> {
    let v: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    if !v.is_array() {
        return Err("collections must be an array".into());
    }
    write_data_file(&data_root(), COLLECTIONS_FILE, &json)
}

/// Write then rename, so a crash never leaves a half-written file.
fn write_data_file(root: &Path, name: &str, json: &str) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let tmp = root.join(format!("{name}.tmp"));
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, root.join(name)).map_err(|e| e.to_string())
}

const SETTINGS_FILE: &str = "settings.json";

/// Favorites and settings, a JSON object the page owns; `None` when there is no usable file.
#[tauri::command]
fn load_settings() -> Result<Option<String>, String> {
    read_settings(&data_root())
}

/// A corrupt file is moved to settings.json.bad before anything can overwrite it.
/// An error means the file is still there, so the page must not save over it.
fn read_settings(root: &Path) -> Result<Option<String>, String> {
    let path = root.join(SETTINGS_FILE);
    let bytes = match std::fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    if let Ok(text) = String::from_utf8(bytes) {
        let text = text.trim_start_matches('\u{feff}'); // Notepad may add a BOM
        if serde_json::from_str::<serde_json::Value>(text).is_ok_and(|v| v.is_object()) {
            return Ok(Some(text.to_string()));
        }
    }
    std::fs::rename(&path, root.join(format!("{SETTINGS_FILE}.bad"))).map_err(|e| e.to_string())?;
    Ok(None)
}

#[tauri::command]
fn save_settings(json: String) -> Result<(), String> {
    let v: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    if !v.is_object() {
        return Err("settings must be an object".into());
    }
    write_data_file(&data_root(), SETTINGS_FILE, &json)
}

/// Everything the app writes (webview profile, http cache, trailer list) lives
/// next to the executable, so nothing grows on the system drive.
fn data_root() -> PathBuf {
    if let Some(name) = demo::profile() {
        return demo::dir(&name);
    }
    #[cfg(windows)]
    {
        return std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(|| PathBuf::from("."))
            .join("shelf-data");
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
            .unwrap_or_else(|| PathBuf::from("."))
            .join("shelf")
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(LibrarySnapshot::default())
        .setup(|app| {
            let root = data_root();
            app.manage(trailer::TrailerCache::new(root.join("cache")));
            app.manage(sessions::SessionLog::new(root.clone()));
            let demo = demo::profile();
            if let Some(name) = &demo {
                demo::seed(name);
                let _ = app
                    .asset_protocol_scope()
                    .allow_directory(demo::dir(name), false);
            }

            if let Some(steam) = steam::find_steam_path() {
                let scope = app.asset_protocol_scope();
                let _ = scope.allow_directory(steam.join("appcache").join("librarycache"), true);
                let _ = scope.allow_directory(steam.join("config").join("avatarcache"), false);
            }
            // only the screenshot folders of the signed-in user, not the rest of userdata
            if let Some(shots) = steam::screenshots_root() {
                let _ = app.asset_protocol_scope().allow_directory(shots, true);
            }

            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Shelf")
                .inner_size(1600.0, 900.0)
                .min_inner_size(1100.0, 680.0)
                .decorations(false)
                .center()
                .background_color(tauri::window::Color(6, 9, 18, 255))
                .data_directory(root.join("webview"))
                // Tauri's default flags + a 60 fps compositor cap + a bounded http cache
                .additional_browser_args(&format!(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
                     --frame-throttle-fps=60 --disk-cache-size=268435456{}",
                    // demo only: a local DevTools port, used to drive the page while recording
                    if demo.is_some() {
                        " --remote-debugging-port=9222"
                    } else {
                        ""
                    }
                ))
                .build()?
                .maximize()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_library,
            add_local_game,
            remove_local_game,
            pick_local_folder,
            scan_local_folder,
            launch_game,
            get_trailer,
            steam_action,
            epic_action,
            open_folder,
            get_screenshots,
            get_downloads,
            load_collections,
            save_collections,
            load_settings,
            save_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corrupt_settings_are_set_aside() {
        let root = std::env::temp_dir().join(format!("shelf-settings-{}", std::process::id()));
        assert_eq!(read_settings(&root), Ok(None));
        write_data_file(&root, SETTINGS_FILE, "{}").unwrap();
        assert_eq!(read_settings(&root), Ok(Some("{}".into())));
        write_data_file(&root, SETTINGS_FILE, "[1").unwrap();
        assert_eq!(read_settings(&root), Ok(None));
        assert!(!root.join(SETTINGS_FILE).exists());
        let bad = std::fs::read_to_string(root.join("settings.json.bad")).unwrap();
        assert_eq!(bad, "[1");
        std::fs::remove_dir_all(&root).unwrap();
    }
}
