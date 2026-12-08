//! Reads the local Steam installation: library folders, installed manifests,
//! appinfo cache (names / metadata for every known app), per-user playtime
//! and the artwork cache. No network, no Web API.

use crate::sources::{
    Achievement, Art, Collection, Download, Downloads, Game, GameSource, LaunchTarget, Library,
    LogoPos, Screenshot,
};
use crate::vdf::{self, BinReader, Node};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

pub fn find_steam_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use winreg::RegKey;
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam")
            && let Ok(p) = k.get_value::<String, _>("SteamPath")
        {
            let p = PathBuf::from(p.replace('/', "\\"));
            if p.exists() {
                return Some(p);
            }
        }
        for sub in [
            "SOFTWARE\\WOW6432Node\\Valve\\Steam",
            "SOFTWARE\\Valve\\Steam",
        ] {
            if let Ok(k) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(sub)
                && let Ok(p) = k.get_value::<String, _>("InstallPath")
            {
                let p = PathBuf::from(p);
                if p.exists() {
                    return Some(p);
                }
            }
        }
    }

    #[cfg(unix)]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let data_home = std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| home.as_ref().map(|p| p.join(".local/share")));
        let mut candidates = Vec::new();
        if let Some(home) = home {
            candidates.extend([
                home.join(".steam/steam"),
                home.join(".steam/root"),
                home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"),
            ]);
        }
        if let Some(data_home) = data_home {
            candidates.extend([data_home.join("Steam"), data_home.join("steam")]);
        }
        return candidates
            .into_iter()
            .find(|p| p.join("steamapps").is_dir());
    }

    #[cfg(windows)]
    {
        let fallback = PathBuf::from("C:\\Program Files (x86)\\Steam");
        return fallback.exists().then_some(fallback);
    }

    #[allow(unreachable_code)]
    None
}

fn read_text(path: &Path) -> Option<Node> {
    let bytes = fs::read(path).ok()?;
    Some(vdf::parse_text(&String::from_utf8_lossy(&bytes)))
}

struct Installed {
    size: u64,
    path: String,
    updating: bool,
    name: String,
    flags: i64,
    bytes_done: u64,
    bytes_total: u64,
}

/// Steam-owned operations exposed to the application service layer.
pub struct SteamProvider;

impl SteamProvider {
    pub fn action_url(appid: u32, action: &str) -> Result<String, String> {
        action_url(appid, action)
    }

    pub fn downloads() -> Downloads {
        downloads()
    }

    pub fn screenshots(appid: u32) -> Vec<Screenshot> {
        screenshots(appid)
    }
}

/// Builds the Steam protocol action while keeping Steam-specific routing in
/// the Steam provider rather than the Tauri command layer.
pub fn action_url(appid: u32, action: &str) -> Result<String, String> {
    let url = match action {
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
    Ok(url)
}

// appmanifest StateFlags bits
const ST_FULLY_INSTALLED: i64 = 4;
const ST_UPDATE_RUNNING: i64 = 256;
const ST_UPDATE_PAUSED: i64 = 512;
const ST_UNINSTALLING: i64 = 2048;
const ST_VALIDATING: i64 = 131072;
const ST_DOWNLOADING: i64 = 1048576;

fn download_state(appid: u32, i: &Installed) -> Option<Download> {
    let f = i.flags;
    let state = if f & ST_UNINSTALLING != 0 {
        "uninstalling"
    } else if f & ST_VALIDATING != 0 {
        "validating"
    } else if f & ST_UPDATE_PAUSED != 0 {
        "paused"
    } else if f & (ST_UPDATE_RUNNING | ST_DOWNLOADING) != 0 {
        "downloading"
    } else if f & ST_FULLY_INSTALLED == 0 {
        "queued"
    } else {
        return None;
    };
    Some(Download {
        appid,
        state: state.into(),
        done: i.bytes_done,
        total: i.bytes_total,
    })
}

/// Cheap poll: reads only the app manifests.
pub fn downloads() -> Downloads {
    let Some(steam) = find_steam_path() else {
        return Downloads {
            active: Vec::new(),
            installed: Vec::new(),
        };
    };
    let inst = installed_apps(&steam);
    let mut active: Vec<Download> = inst
        .iter()
        .filter_map(|(id, i)| download_state(*id, i))
        .collect();
    active.sort_by_key(|d| d.appid);
    let mut installed: Vec<u32> = inst
        .iter()
        .filter(|(_, i)| i.flags & ST_FULLY_INSTALLED != 0)
        .map(|(id, _)| *id)
        .collect();
    installed.sort();
    Downloads { active, installed }
}

fn library_dirs(steam: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![steam.to_path_buf()];
    if let Some(root) = read_text(&steam.join("steamapps").join("libraryfolders.vdf"))
        && let Some(lf) = root.get("libraryfolders")
    {
        for (_, entry) in lf.entries() {
            if let Some(p) = entry.str_at(&["path"]) {
                let p = PathBuf::from(p);
                if !dirs.iter().any(|d| same_path(d, &p)) {
                    dirs.push(p);
                }
            }
        }
    }
    dirs
}

fn same_path(a: &Path, b: &Path) -> bool {
    let n = |p: &Path| {
        p.to_string_lossy()
            .to_lowercase()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_string()
    };
    n(a) == n(b)
}

fn installed_apps(steam: &Path) -> HashMap<u32, Installed> {
    let mut out = HashMap::new();
    for lib in library_dirs(steam) {
        let apps = lib.join("steamapps");
        let Ok(rd) = fs::read_dir(&apps) else {
            continue;
        };
        for e in rd.flatten() {
            let fname = e.file_name().to_string_lossy().to_string();
            if !(fname.starts_with("appmanifest_") && fname.ends_with(".acf")) {
                continue;
            }
            let Some(root) = read_text(&e.path()) else {
                continue;
            };
            let Some(st) = root.get("AppState") else {
                continue;
            };
            let Some(appid) = st.i64_at(&["appid"]) else {
                continue;
            };
            let flags = st.i64_at(&["StateFlags"]).unwrap_or(0);
            let dir = st.str_at(&["installdir"]).unwrap_or_default();
            let bytes = |k: &str| st.i64_at(&[k]).unwrap_or(0).max(0) as u64;
            // while downloading, the download counters; when staging, the staging ones
            let (done, total) = if bytes("BytesToDownload") > 0
                && bytes("BytesDownloaded") < bytes("BytesToDownload")
            {
                (bytes("BytesDownloaded"), bytes("BytesToDownload"))
            } else if bytes("BytesToStage") > 0 {
                (bytes("BytesStaged"), bytes("BytesToStage"))
            } else {
                (bytes("BytesDownloaded"), bytes("BytesToDownload"))
            };
            out.insert(
                appid as u32,
                Installed {
                    size: st.i64_at(&["SizeOnDisk"]).unwrap_or(0).max(0) as u64,
                    path: apps.join("common").join(dir).to_string_lossy().to_string(),
                    updating: flags & 4 == 0 || flags & 2 != 0,
                    name: st.str_at(&["name"]).unwrap_or_default(),
                    flags,
                    bytes_done: done,
                    bytes_total: total,
                },
            );
        }
    }
    out
}

/// Picks the most recent logged-in user: (account id folder name, persona name, steamid64).
fn current_user(steam: &Path) -> Option<(String, Option<String>, Option<String>)> {
    let ud = steam.join("userdata");
    let mut persona = None;
    let mut account: Option<String> = None;
    let mut sid64: Option<String> = None;
    if let Some(root) = read_text(&steam.join("config").join("loginusers.vdf"))
        && let Some(users) = root.get("users")
    {
        let pick = users
            .entries()
            .iter()
            .find(|(_, u)| u.str_at(&["MostRecent"]).as_deref() == Some("1"))
            .or_else(|| users.entries().first());
        if let Some((sid, u)) = pick {
            persona = u.str_at(&["PersonaName"]);
            sid64 = Some(sid.clone());
            if let Ok(id64) = sid.parse::<u64>() {
                account = Some(((id64 & 0xFFFF_FFFF) as u32).to_string());
            }
        }
    }
    if let Some(a) = &account
        && ud.join(a).exists()
    {
        return Some((a.clone(), persona, sid64));
    }
    // fall back to the most recently modified userdata folder
    let best = fs::read_dir(&ud)
        .ok()?
        .flatten()
        .filter(|e| e.path().join("config").join("localconfig.vdf").exists())
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())?;
    Some((
        best.file_name().to_string_lossy().to_string(),
        persona,
        sid64,
    ))
}

struct Usage {
    playtime: u64,
    playtime_2wks: u64,
    last_played: i64,
}

fn user_usage(steam: &Path, account: &str) -> (HashMap<u32, Usage>, HashSet<u32>) {
    let mut usage = HashMap::new();
    let mut known = HashSet::new();
    let cfg = steam.join("userdata").join(account).join("config");
    if let Some(root) = read_text(&cfg.join("localconfig.vdf"))
        && let Some(apps) =
            root.path(&["UserLocalConfigStore", "Software", "Valve", "Steam", "apps"])
    {
        for (id, a) in apps.entries() {
            let Ok(id) = id.parse::<u32>() else { continue };
            known.insert(id);
            usage.insert(
                id,
                Usage {
                    playtime: a.i64_at(&["Playtime"]).unwrap_or(0).max(0) as u64,
                    last_played: a.i64_at(&["LastPlayed"]).unwrap_or(0),
                    playtime_2wks: a.i64_at(&["Playtime2wks"]).unwrap_or(0).max(0) as u64,
                },
            );
        }
    }
    // per-user library cache json files exist for apps shown in the user's library
    if let Ok(rd) = fs::read_dir(cfg.join("librarycache")) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if let Some(id) = n.strip_suffix(".json").and_then(|s| s.parse::<u32>().ok()) {
                known.insert(id);
            }
        }
    }
    (usage, known)
}

/// Parses appcache/appinfo.vdf into appid -> "common" section (+ library_assets).
fn appinfo(steam: &Path) -> HashMap<u32, Node> {
    let mut out = HashMap::new();
    let Ok(data) = fs::read(steam.join("appcache").join("appinfo.vdf")) else {
        return out;
    };
    let mut r = BinReader {
        data: &data,
        pos: 0,
        strings: None,
    };
    let Some(magic) = r.u32() else { return out };
    let _universe = r.u32();
    let v29 = match magic {
        0x07564429 => true,
        0x07564428 | 0x07564427 => false,
        _ => return out,
    };
    if v29 {
        let Some(off) = r.u64() else { return out };
        let mut sr = BinReader {
            data: &data,
            pos: off as usize,
            strings: None,
        };
        if let Some(count) = sr.u32() {
            let mut table = Vec::with_capacity(count as usize);
            for _ in 0..count {
                match sr.cstr() {
                    Some(s) => table.push(s),
                    None => break,
                }
            }
            r.strings = Some(table);
        }
    }
    let has_bin_sha = magic != 0x07564427;
    while let Some(appid) = r.u32() {
        if appid == 0 {
            break;
        }
        let Some(size) = r.u32() else { break };
        let next = r.pos + size as usize;
        // info_state, last_updated, pics token, sha1, change number, [binary sha1]
        r.pos += 4 + 4 + 8 + 20 + 4 + if has_bin_sha { 20 } else { 0 };
        if let Some(items) = r.obj() {
            let root = Node::Obj(items);
            if let Some(common) = root.path(&["appinfo", "common"]) {
                out.insert(appid, common.clone());
            }
        }
        r.pos = next;
    }
    out
}

/// Finds artwork for an app inside appcache/librarycache/<appid>, including
/// files stored in hashed sub-folders.
fn find_art(cache: &Path, appid: u32) -> Art {
    let dir = cache.join(appid.to_string());
    let mut files: HashMap<String, PathBuf> = HashMap::new();
    let visit = |p: PathBuf, prefer: bool, files: &mut HashMap<String, PathBuf>| {
        if let Some(n) = p.file_name().map(|n| n.to_string_lossy().to_lowercase())
            && (prefer || !files.contains_key(&n))
        {
            files.insert(n, p);
        }
    };
    if let Ok(rd) = fs::read_dir(&dir) {
        let mut subdirs = Vec::new();
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                subdirs.push(p);
            } else {
                visit(p, true, &mut files);
            }
        }
        for sd in subdirs {
            if let Ok(rd) = fs::read_dir(&sd) {
                for e in rd.flatten() {
                    visit(e.path(), false, &mut files);
                }
            }
        }
    }
    let pick = |names: &[&str]| -> Option<String> {
        names
            .iter()
            .find_map(|n| files.get(*n))
            .map(|p| p.to_string_lossy().to_string())
    };
    let logo = pick(&["logo.png"]).or_else(|| {
        files
            .iter()
            .find(|(n, _)| n.starts_with("logo") && n.ends_with(".png"))
            .map(|(_, p)| p.to_string_lossy().to_string())
    });
    Art {
        cover: pick(&[
            "library_600x900.jpg",
            "library_capsule.jpg",
            "library_600x900_2x.jpg",
        ]),
        hero: pick(&["library_hero.jpg"]),
        hero_blur: pick(&["library_hero_blur.jpg"]),
        logo,
        header: pick(&["header.jpg", "library_header.jpg"]),
        video: None,
    }
}

fn sort_name(name: &str) -> String {
    let l = name.to_lowercase();
    for p in ["the ", "a "] {
        if let Some(rest) = l.strip_prefix(p) {
            return rest.to_string();
        }
    }
    l
}

fn first_association(common: &Node, kind: &str) -> Option<String> {
    if let Some(assoc) = common.get("associations") {
        for (_, a) in assoc.entries() {
            if a.str_at(&["type"]).as_deref() == Some(kind)
                && let Some(n) = a.str_at(&["name"])
            {
                return Some(n);
            }
        }
    }
    common.str_at(&[kind])
}

/// Steam genre ids -> stable keys; the page translates them.
const GENRES: &[(i64, &str)] = &[
    (1, "action"),
    (2, "strategy"),
    (3, "rpg"),
    (4, "casual"),
    (9, "racing"),
    (18, "sports"),
    (23, "indie"),
    (25, "adventure"),
    (28, "simulation"),
    (29, "mmo"),
];

/// Genre names plus (free to play, early access) flags.
fn genres(common: &Node) -> (Vec<String>, bool, bool) {
    let mut out = Vec::new();
    let (mut f2p, mut ea) = (false, false);
    if let Some(g) = common.get("genres") {
        for (_, v) in g.entries() {
            match v.as_i64() {
                Some(37) => f2p = true,
                Some(70) => ea = true,
                Some(id) => {
                    if let Some((_, n)) = GENRES.iter().find(|(gid, _)| *gid == id) {
                        out.push(n.to_string());
                    }
                }
                None => {}
            }
        }
    }
    (out, f2p, ea)
}

fn has_category(common: &Node, ids: &[u32]) -> bool {
    common
        .get("category")
        .map(|c| {
            ids.iter()
                .any(|id| c.get(&format!("category_{id}")).is_some())
        })
        .unwrap_or(false)
}

struct AchInfo {
    achieved: u32,
    total: u32,
    unlocked: Vec<Achievement>,
}

/// userdata/<acc>/config/librarycache/<appid>.json holds the client's achievement summary.
fn achievements(steam: &Path, account: &str) -> HashMap<u32, AchInfo> {
    let mut out = HashMap::new();
    let dir = steam
        .join("userdata")
        .join(account)
        .join("config")
        .join("librarycache");
    let Ok(rd) = fs::read_dir(dir) else {
        return out;
    };
    for e in rd.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        let Some(appid) = n.strip_suffix(".json").and_then(|s| s.parse::<u32>().ok()) else {
            continue;
        };
        let Ok(text) = fs::read_to_string(e.path()) else {
            continue;
        };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        let Some(arr) = v.as_array() else { continue };
        for pair in arr {
            if pair.get(0).and_then(|k| k.as_str()) != Some("achievements") {
                continue;
            }
            let Some(d) = pair.get(1).and_then(|x| x.get("data")) else {
                continue;
            };
            let total = d.get("nTotal").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
            let achieved = d.get("nAchieved").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
            let mut unlocked = Vec::new();
            for key in ["vecHighlight", "vecAchievedHidden"] {
                if let Some(list) = d.get(key).and_then(|x| x.as_array()) {
                    for a in list {
                        if a.get("bAchieved").and_then(|x| x.as_bool()) != Some(true) {
                            continue;
                        }
                        unlocked.push(Achievement {
                            appid,
                            name: a
                                .get("strName")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            description: a
                                .get("strDescription")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            icon: a.get("strImage").and_then(|x| x.as_str()).map(String::from),
                            unlocked: a.get("rtUnlocked").and_then(|x| x.as_i64()).unwrap_or(0),
                        });
                    }
                }
            }
            if total > 0 {
                out.insert(
                    appid,
                    AchInfo {
                        achieved,
                        total,
                        unlocked,
                    },
                );
            }
        }
    }
    out
}

/// userdata/<acc>/config/cloudstorage/cloud-storage-namespace-1.json holds the
/// client's collections as `[key, {value: "<json>", is_deleted?}]` pairs.
fn steam_collections(steam: &Path, account: &str) -> Vec<Collection> {
    let path = steam
        .join("userdata")
        .join(account)
        .join("config")
        .join("cloudstorage")
        .join("cloud-storage-namespace-1.json");
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(serde_json::Value::Array(pairs)) = serde_json::from_str::<serde_json::Value>(&text)
    else {
        return Vec::new();
    };
    let ids = |v: Option<&serde_json::Value>| -> Vec<u32> {
        v.and_then(|x| x.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|n| n.as_u64())
                    .map(|n| n as u32)
                    .collect()
            })
            .unwrap_or_default()
    };
    let mut out = Vec::new();
    for pair in pairs {
        let Some(key) = pair.get(0).and_then(|k| k.as_str()) else {
            continue;
        };
        let Some(id) = key.strip_prefix("user-collections.") else {
            continue;
        };
        let Some(entry) = pair.get(1) else { continue };
        if entry.get("is_deleted").and_then(|d| d.as_bool()) == Some(true) {
            continue;
        }
        let Some(value) = entry.get("value").and_then(|v| v.as_str()) else {
            continue;
        };
        let Ok(c) = serde_json::from_str::<serde_json::Value>(value) else {
            continue;
        };
        if c.get("filterSpec").is_some() {
            continue;
        }
        let removed: HashSet<u32> = ids(c.get("removed")).into_iter().collect();
        let apps: Vec<u32> = ids(c.get("added"))
            .into_iter()
            .filter(|a| !removed.contains(a))
            .collect();
        out.push(Collection {
            id: id.to_string(),
            name: c
                .get("name")
                .and_then(|n| n.as_str())
                .unwrap_or(id)
                .to_string(),
            apps,
            source: GameSource::Steam,
        });
    }
    out.sort_by_key(|a| a.name.to_lowercase());
    out
}

/// userdata/<acc>/760/remote: Steam's screenshot folders, one per appid.
pub fn screenshots_root() -> Option<PathBuf> {
    let steam = find_steam_path()?;
    let (acc, _, _) = current_user(&steam)?;
    Some(steam.join("userdata").join(acc).join("760").join("remote"))
}

/// A game's Steam screenshots, newest first.
pub fn screenshots(appid: u32) -> Vec<Screenshot> {
    let Some(root) = screenshots_root() else {
        return Vec::new();
    };
    let dir = root.join(appid.to_string()).join("screenshots");
    let Ok(rd) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out: Vec<Screenshot> = rd
        .flatten()
        .filter(|e| {
            e.path()
                .extension()
                .map(|x| x.eq_ignore_ascii_case("jpg"))
                .unwrap_or(false)
        })
        .map(|e| {
            let p = e.path();
            let thumb = dir.join("thumbnails").join(e.file_name());
            let time = e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            Screenshot {
                path: p.to_string_lossy().to_string(),
                thumb: thumb.exists().then(|| thumb.to_string_lossy().to_string()),
                time,
            }
        })
        .collect();
    out.sort_by_key(|s| -s.time);
    out
}

fn screenshot_counts(steam: &Path, account: &str) -> HashMap<u32, u32> {
    let mut out = HashMap::new();
    let dir = steam
        .join("userdata")
        .join(account)
        .join("760")
        .join("remote");
    let Ok(rd) = fs::read_dir(dir) else {
        return out;
    };
    for e in rd.flatten() {
        let Ok(appid) = e.file_name().to_string_lossy().parse::<u32>() else {
            continue;
        };
        let n = fs::read_dir(e.path().join("screenshots"))
            .map(|r| {
                r.flatten()
                    .filter(|f| {
                        f.path()
                            .extension()
                            .map(|x| x.eq_ignore_ascii_case("jpg"))
                            .unwrap_or(false)
                    })
                    .count()
            })
            .unwrap_or(0);
        if n > 0 {
            out.insert(appid, n as u32);
        }
    }
    out
}

pub fn load_library() -> Result<Library, String> {
    let steam = find_steam_path().ok_or("Steam not found")?;
    let cache = steam.join("appcache").join("librarycache");
    let installed = installed_apps(&steam);
    let user = current_user(&steam);
    let (usage, known) = match &user {
        Some((acc, _, _)) => user_usage(&steam, acc),
        None => (HashMap::new(), HashSet::new()),
    };
    let mut ach = user
        .as_ref()
        .map(|u| achievements(&steam, &u.0))
        .unwrap_or_default();
    let shots = user
        .as_ref()
        .map(|u| screenshot_counts(&steam, &u.0))
        .unwrap_or_default();
    let collections = user
        .as_ref()
        .map(|u| steam_collections(&steam, &u.0))
        .unwrap_or_default();
    let mut recent_achievements: Vec<Achievement> = Vec::new();
    let info = appinfo(&steam);

    let mut candidates: HashSet<u32> = HashSet::new();
    candidates.extend(installed.keys().copied());
    candidates.extend(known.iter().copied());
    if let Ok(rd) = fs::read_dir(&cache) {
        for e in rd.flatten() {
            if let Ok(id) = e.file_name().to_string_lossy().parse::<u32>() {
                candidates.insert(id);
            }
        }
    }

    let mut games = Vec::new();
    for appid in candidates {
        let common = info.get(&appid);
        let ty = common
            .and_then(|c| c.str_at(&["type"]))
            .unwrap_or_default()
            .to_lowercase();
        let inst = installed.get(&appid);
        // Keep games; unknown types only if installed (e.g. not yet in appinfo cache)
        let is_game = ty == "game" || (ty.is_empty() && inst.is_some());
        if !is_game || appid == 228980 {
            continue;
        }
        let name = common
            .and_then(|c| c.str_at(&["name"]))
            .or_else(|| inst.map(|i| i.name.clone()))
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| format!("App {appid}"));
        let u = usage.get(&appid);
        let logo_pos = common
            .and_then(|c| c.path(&["library_assets", "logo_position"]))
            .map(|lp| LogoPos {
                pinned: lp
                    .str_at(&["pinned_position"])
                    .unwrap_or_else(|| "BottomLeft".into()),
                width_pct: lp
                    .str_at(&["width_pct"])
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(50.0),
                height_pct: lp
                    .str_at(&["height_pct"])
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(50.0),
            });
        let (genre_list, f2p, ea) = common.map(genres).unwrap_or_default();
        let a = ach.remove(&appid);
        if let Some(a) = &a {
            recent_achievements.extend(a.unlocked.iter().cloned());
        }
        games.push(Game {
            source: GameSource::Steam,
            launch_target: Some(LaunchTarget::Steam { appid }),
            playtime_2wks: u.map(|u| u.playtime_2wks).unwrap_or(0),
            genres: genre_list,
            achieved: a.as_ref().map(|a| a.achieved).unwrap_or(0),
            achievements_total: a.as_ref().map(|a| a.total).unwrap_or(0),
            screenshots: shots.get(&appid).copied().unwrap_or(0),
            single_player: common.map(|c| has_category(c, &[2])).unwrap_or(false),
            multi_player: common
                .map(|c| has_category(c, &[1, 36, 49]))
                .unwrap_or(false),
            coop: common
                .map(|c| has_category(c, &[9, 38, 39]))
                .unwrap_or(false),
            free_to_play: f2p,
            early_access: ea,
            appid,
            sort_name: sort_name(&name),
            name,
            installed: inst.is_some(),
            updating: inst.map(|i| i.updating).unwrap_or(false),
            size_on_disk: inst.map(|i| i.size).unwrap_or(0),
            install_path: inst.map(|i| i.path.clone()),
            playtime_minutes: u.map(|u| u.playtime).unwrap_or(0),
            last_played: u.map(|u| u.last_played).unwrap_or(0),
            release_date: common
                .and_then(|c| {
                    c.i64_at(&["steam_release_date"])
                        .or_else(|| c.i64_at(&["original_release_date"]))
                })
                .unwrap_or(0),
            developer: common.and_then(|c| first_association(c, "developer")),
            publisher: common.and_then(|c| first_association(c, "publisher")),
            review_pct: common.and_then(|c| c.i64_at(&["review_percentage"])),
            metacritic: common.and_then(|c| c.i64_at(&["metacritic_score"])),
            controller: common.and_then(|c| c.str_at(&["controller_support"])),
            art: find_art(&cache, appid),
            logo_pos,
        });
    }
    games.sort_by(|a, b| a.sort_name.cmp(&b.sort_name));
    recent_achievements.sort_by_key(|a| -a.unlocked);
    recent_achievements.truncate(12);

    let avatar = user
        .as_ref()
        .and_then(|u| u.2.as_ref())
        .map(|sid| {
            steam
                .join("config")
                .join("avatarcache")
                .join(format!("{sid}.png"))
        })
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().to_string());

    Ok(Library {
        steam_path: steam.to_string_lossy().to_string(),
        user_name: user.and_then(|u| u.1),
        avatar,
        sources: vec![crate::sources::SourceInfo {
            id: GameSource::Steam,
            name: "Steam".into(),
            connected: true,
        }],
        games,
        local_games: Vec::new(),
        recent_achievements,
        collections,
        history: Default::default(),
        demo: false,
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn action_urls_are_owned_by_steam_provider() {
        assert_eq!(
            super::action_url(42, "run").unwrap(),
            "steam://rungameid/42"
        );
        assert_eq!(super::action_url(42, "store").unwrap(), "steam://store/42");
        assert_eq!(
            super::action_url(42, "downloads").unwrap(),
            "steam://open/downloads"
        );
        assert!(super::action_url(42, "unknown").is_err());
    }

    #[test]
    fn dump_local_library() {
        let lib = super::load_library().expect("library");
        let n = lib.games.len();
        let inst = lib.games.iter().filter(|g| g.installed).count();
        let cover = lib.games.iter().filter(|g| g.art.cover.is_some()).count();
        let hero = lib.games.iter().filter(|g| g.art.hero.is_some()).count();
        let logo = lib.games.iter().filter(|g| g.art.logo.is_some()).count();
        let played = lib.games.iter().filter(|g| g.playtime_minutes > 0).count();
        for c in &lib.collections {
            println!("collection {} {:?} {} apps", c.id, c.name, c.apps.len());
        }
        println!(
            "user={:?} games={n} installed={inst} cover={cover} hero={hero} logo={logo} played={played}",
            lib.user_name
        );
        let mut recent: Vec<_> = lib.games.iter().collect();
        recent.sort_by_key(|g| -g.last_played);
        for g in recent.iter().take(8) {
            println!(
                "{} {} {}min dev={:?} inst={} logo={:?}",
                g.appid,
                g.name,
                g.playtime_minutes,
                g.developer,
                g.installed,
                g.logo_pos.as_ref().map(|l| l.pinned.clone())
            );
        }
    }
}
