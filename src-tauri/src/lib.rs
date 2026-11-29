mod demo;
mod sessions;
mod steam;
mod trailer;
mod vdf;

use std::path::PathBuf;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
async fn get_library(app: tauri::AppHandle) -> Result<steam::Library, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut lib = steam::load_library()?;
        if let Some(name) = demo::profile() {
            demo::apply(&name, &mut lib)?;
            return Ok(lib);
        }
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        lib.history = app.state::<sessions::SessionLog>().record(&lib.games, now);
        Ok(lib)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_trailer(app: tauri::AppHandle, appid: u32) -> Result<trailer::Trailer, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<trailer::TrailerCache>().get(appid))
        .await
        .map_err(|e| e.to_string())?
}

/// Opens a steam:// action for a game: run, install, store page, details.
#[tauri::command]
fn steam_action(app: tauri::AppHandle, appid: u32, action: String) -> Result<(), String> {
    if demo::profile().is_some() {
        return Ok(()); // a demo never installs, removes or starts anything
    }
    let url = match action.as_str() {
        "run" => format!("steam://rungameid/{appid}"),
        "install" => format!("steam://install/{appid}"),
        "store" => format!("steam://store/{appid}"),
        "details" => format!("steam://nav/games/details/{appid}"),
        "uninstall" => format!("steam://uninstall/{appid}"),
        "screenshots" => format!("steam://open/screenshots/{appid}"),
        "achievements" => format!("steam://url/SteamIDAchievementsPage/{appid}"),
        "downloads" => "steam://open/downloads".to_string(),
        _ => return Err("unknown action".into()),
    };
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_screenshots(appid: u32) -> Result<Vec<steam::Screenshot>, String> {
    tauri::async_runtime::spawn_blocking(move || steam::screenshots(appid))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_downloads() -> Result<steam::Downloads, String> {
    tauri::async_runtime::spawn_blocking(steam::downloads).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn open_folder(app: tauri::AppHandle, path: String) -> Result<(), String> {
    if demo::profile().is_some() {
        return Ok(());
    }
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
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
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("shelf-data")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let root = data_root();
            app.manage(trailer::TrailerCache::new(root.join("cache")));
            app.manage(sessions::SessionLog::new(root.clone()));
            let demo = demo::profile();
            if let Some(name) = &demo {
                demo::seed(name);
                let _ = app.asset_protocol_scope().allow_directory(demo::dir(name), false);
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
                    if demo.is_some() { " --remote-debugging-port=9222" } else { "" }
                ))
                .build()?
                .maximize()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_library,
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
