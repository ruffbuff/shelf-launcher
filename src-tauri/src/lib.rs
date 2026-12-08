mod demo;
mod epic;
mod local;
mod sessions;
mod sources;
mod steam;
mod trailer;
mod vdf;

use crate::sources::SourceProvider;
use std::path::PathBuf;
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
) -> Result<sources::Library, String> {
    let force = force.unwrap_or(false);
    if let Some((loaded_at, lib)) = app
        .state::<LibrarySnapshot>()
        .value
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
    {
        // Window-focus, download and keyboard refresh events commonly arrive
        // as a burst. Avoid reparsing Steam's large VDF tree several times in
        // the same burst while still allowing a later forced refresh through.
        if !force || loaded_at.elapsed() < FORCE_REFRESH_COOLDOWN {
            return Ok(lib);
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut lib = sources::LibraryService::new(data_root()).load()?;
        if let Some(name) = demo::profile() {
            demo::apply(&name, &mut lib)?;
            app.state::<LibrarySnapshot>()
                .value
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .replace((Instant::now(), lib.clone()));
            return Ok(lib);
        }
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        lib.history = app.state::<sessions::SessionLog>().record(&lib.games, now);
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
    let mut entries = local::read_entries(&data_root())?;
    let entry = sources::LocalGame {
        id: local::id_for_path(&path),
        name,
        path,
        args: args.split_whitespace().map(str::to_string).collect(),
        working_dir: working_dir.filter(|p| !p.trim().is_empty()),
    };
    if let Some(existing) = entries.iter_mut().find(|e| e.id == entry.id) {
        *existing = entry;
    } else {
        entries.push(entry);
    }
    local::save_entries(&data_root(), &entries)
}

#[tauri::command]
fn remove_local_game(id: u32) -> Result<(), String> {
    let root = data_root();
    let mut entries = local::read_entries(&root)?;
    entries.retain(|entry| entry.id != id);
    local::save_entries(&root, &entries)
}

#[tauri::command]
async fn pick_local_folder() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose a folder with games")
            .pick_folder()
            .map(|p| p.to_string_lossy().to_string())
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
            let mut command = std::process::Command::new(path);
            command.args(args);
            if let Some(dir) = working_dir {
                command.current_dir(dir);
            }
            command.spawn().map_err(|e| e.to_string())?;
            Ok(())
        }
    }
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
    app.opener()
        .open_path(path, None::<&str>)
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
    let root = data_root();
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    // write then rename, so a crash never leaves a half-written file
    let tmp = root.join(format!("{COLLECTIONS_FILE}.tmp"));
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, root.join(COLLECTIONS_FILE)).map_err(|e| e.to_string())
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
        let base = std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| {
                std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share"))
            })
            .unwrap_or_else(|| PathBuf::from("."));
        return base.join("shelf");
    }
}

/// AppImage bundles GStreamer libraries but WebKit's plugin loader still needs
/// the host plugin directory and scanner for elements such as `appsink`.
/// Discover the common Linux locations without changing Windows or requiring
/// a distro-specific installation path.
#[cfg(target_os = "linux")]
fn configure_gstreamer_plugins() {
    let roots = [
        "/usr/lib/gstreamer-1.0",
        "/usr/lib64/gstreamer-1.0",
        "/usr/lib/x86_64-linux-gnu/gstreamer-1.0",
    ];
    let Some(root) = roots.iter().find(|p| std::path::Path::new(p).is_dir()) else {
        return;
    };
    let root = *root;
    // Rust 2024 marks environment mutation unsafe because it must happen
    // before any other thread can observe the process environment. `run` is
    // called before Tauri starts its runtime threads.
    unsafe {
        if std::env::var_os("GST_PLUGIN_PATH_1_0").is_none() {
            std::env::set_var("GST_PLUGIN_PATH_1_0", root);
        }
        if std::env::var_os("GST_PLUGIN_SYSTEM_PATH_1_0").is_none() {
            std::env::set_var("GST_PLUGIN_SYSTEM_PATH_1_0", root);
        }
        let scanner = std::path::Path::new(root).join("gst-plugin-scanner");
        if scanner.is_file() && std::env::var_os("GST_PLUGIN_SCANNER").is_none() {
            std::env::set_var("GST_PLUGIN_SCANNER", scanner);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    configure_gstreamer_plugins();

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
            epic_action,
            get_trailer,
            steam_action,
            open_folder,
            get_screenshots,
            get_downloads,
            load_collections,
            save_collections
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
