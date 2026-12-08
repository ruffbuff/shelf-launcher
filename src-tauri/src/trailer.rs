//! Game trailers from Steam's public store endpoint (no key), cached on disk
//! next to the executable. Only the small JSON answer is cached; the video
//! itself is streamed by the page (HLS).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Trailer {
    pub hls: Option<String>,
    pub thumb: Option<String>,
    pub name: Option<String>,
    pub fetched: u64,
}

const TTL_FOUND: u64 = 14 * 86400;
const TTL_MISSING: u64 = 3 * 86400;

pub struct TrailerCache {
    path: PathBuf,
    map: Mutex<HashMap<u32, Trailer>>,
}

pub trait TrailerProvider {
    fn trailer(&self, appid: u32) -> Result<Trailer, String>;
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

impl TrailerCache {
    pub fn new(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("trailers.json");
        let map = fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        Self {
            path,
            map: Mutex::new(map),
        }
    }

    pub fn get(&self, appid: u32) -> Result<Trailer, String> {
        if let Some(t) = self.map.lock().unwrap().get(&appid) {
            let ttl = if t.hls.is_some() {
                TTL_FOUND
            } else {
                TTL_MISSING
            };
            if now().saturating_sub(t.fetched) < ttl {
                return Ok(t.clone());
            }
        }
        let t = fetch(appid)?;
        let mut map = self.map.lock().unwrap();
        map.insert(appid, t.clone());
        if let Ok(json) = serde_json::to_string(&*map) {
            let _ = fs::write(&self.path, json);
        }
        Ok(t)
    }
}

impl TrailerProvider for TrailerCache {
    fn trailer(&self, appid: u32) -> Result<Trailer, String> {
        self.get(appid)
    }
}

fn fetch(appid: u32) -> Result<Trailer, String> {
    let url =
        format!("https://store.steampowered.com/api/appdetails?appids={appid}&filters=movies");
    let body = ureq::get(&url)
        .timeout(Duration::from_secs(8))
        .call()
        .map_err(|e| e.to_string())?
        .into_string()
        .map_err(|e| e.to_string())?;
    let v: serde_json::Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    let movies = v
        .get(appid.to_string())
        .and_then(|a| a.get("data"))
        .and_then(|d| d.get("movies"))
        .and_then(|m| m.as_array())
        .cloned()
        .unwrap_or_default();
    // prefer a highlighted trailer, then anything called "trailer", then the first one
    let pick = movies
        .iter()
        .find(|m| m.get("highlight").and_then(|h| h.as_bool()) == Some(true))
        .or_else(|| {
            movies.iter().find(|m| {
                m.get("name")
                    .and_then(|n| n.as_str())
                    .map(|n| n.to_lowercase().contains("trailer"))
                    .unwrap_or(false)
            })
        })
        .or(movies.first());
    let s = |m: &serde_json::Value, k: &str| m.get(k).and_then(|x| x.as_str()).map(String::from);
    Ok(Trailer {
        hls: pick.and_then(|m| s(m, "hls_h264")),
        thumb: pick.and_then(|m| s(m, "thumbnail")),
        name: pick.and_then(|m| s(m, "name")),
        fetched: now(),
    })
}
