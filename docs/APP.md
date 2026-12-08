# Shelf — application description

Written 2026-12-03 by the analyst role from the code (not from memory). Anchors are `path:line` at that date.
Statuses: **working** / **rough** / **partial** / **planned** (not in code). Version 0.1.0.

## 1. What the app is

Shelf is a Windows desktop "console-style" home for a game library: Home (tilted shelf of recent games over hero art
with a streaming store trailer), Library (filters, sort, search, collections), Profile (play statistics and history), a
game page, and a "What should I play?" spinner. Audience: PC players with big libraries who like a TV/couch UI and use
keyboard or gamepad. Today it reads Steam's local files (no account, no Steam Web API), Heroic/Legendary's local Epic
metadata, and user-added local executables. Open source, GPL-3.0, repo `ruffbuff/shelf-launcher`
(README.md:1-41, docs/PLAN.md, Cargo.toml:5-8). Long-term pitch: one place for a fragmented library, with swappable
visual themes (README.md:23-32) — themes are **planned**, not in code.

## 2. Features today

| Feature | Status | How to reach | Code |
|---|---|---|---|
| Home: tilted shelf of recent games (or one collection), hero backdrop, auto-playing trailer | working | start tab; `Q`/`E`, LB/RB switch tabs | src/components/Home.tsx:76, Backdrop.tsx:17, TrailerVideo.tsx:20 |
| Home zones: shelf row → action buttons → "quick" buttons | working | →/Enter, ← back | Home.tsx:240-268 |
| Library: grid, filter chips, sort (recent/playtime/release/name), search, source filter, collection chips | working | tab 2; `/` or Back button = search; `[` `]` / LT RT = filter | Library.tsx:86-208 |
| Profile (Stats): hours, top games, release years, genres, achievements, comebacks, activity calendar, weekly hours, streaks | working | tab 3 | Stats.tsx:25, lib/history.ts |
| Game page: trailer, art, facts, genres, modes, sessions bars, screenshots gallery + lightbox, Steam shortcuts | working (Steam-centric) | Enter on a game | Detail.tsx:51, Shots.tsx:11,43 |
| Actions: Play / Install / Favorite / Collections / Steam page / Open folder / Uninstall (2-press confirm) | working for Steam; Install/Details/Uninstall always call Steam even for local games → **rough** | game page, Home buttons | Actions.tsx:65-108 |
| Launch: Steam via `steam://rungameid`, local via spawn; launch animation then optional minimize | working | Play | App.tsx:73-82, Launch.tsx:12, lib.rs:115-139, sources.rs:53-70 |
| Install/update/uninstall progress (polls appmanifest) | working | automatic | lib/downloads.ts:19, steam.rs:102-146 |
| "What should I play?" (4 pools, spin, glow, opens page) | working | `R`, stick click, button on Home | lib/pick.ts:43, Home.tsx, App.tsx:106,131 |
| Favorites | working (localStorage only) | `F` key (no own gamepad button; via collections menu Y) | lib/favorites.ts, nav.ts:7 |
| Collections: Steam static (read-only) + own (create, add/remove, delete) ; Steam "Hidden" respected | working; rename, gamepad delete, Steam dynamic collections **missing** | `C` / Y / stack button | CollectionsMenu.tsx:29, lib/collections.ts, steam.rs:566, lib.rs:186-206 |
| Local (non-Steam) games: add exe manually or scan a folder; art discovered next to exe | partial (no playtime, no Install/Details sensible, name-based dedupe) | Settings → Local games | Settings.tsx:95-125, local.rs:43-290, lib.rs:57-111 |
| Play-session history (diff of Steam totals, JSONL) | working, with limits (merging, starts at first run) | Profile, game page | sessions.rs:47-170 |
| UI sounds (WebAudio, 4 levels) | working | Settings | lib/sound.ts, App.tsx:31-38,175 |
| Settings: language, trailers on/off, home shelf, pick pool, sound, minimize on launch, local games | working | `S`, Start, gear icon | Settings.tsx:32, lib/settings.tsx |
| Languages en / ru | working | Settings | lib/i18n.tsx:3-4,22,284 |
| Demo mode (`SHELF_DEMO`), fake user, no side effects | working | env var | demo.rs, lib.rs:37,117,153,230-236 |
| Dev FPS meter | working, DEV only | `tauri dev` | FpsMeter.tsx, App.tsx:293 |
| Window: frameless, fullscreen `F11`, refresh `F5` and on focus | working | keys | lib.rs:248-268, App.tsx:141-154,85-88 |
| Epic source through Heroic/Legendary | Linux: local metadata and `legendary launch`; GOG still planned | source filter and launch target | src-tauri/src/epic.rs, sources.rs |
| Themes, start with Windows/tray, screensaver, custom art, full achievements, friends | planned | — | docs/PLAN.md "Later / ideas" |
| Linux | supported (native Steam paths, Heroic/Legendary Epic cache, AppImage/deb) | current Linux-first target | steam.rs, epic.rs, docs/BUILD-LINUX.md |
| macOS | not supported yet | — | — |

## 3. Architecture

**Frontend** (React 19, Vite, framer-motion, hls.js) — `src/main.tsx` → providers (`lib/i18n.tsx:567`, `lib/settings.tsx`) →
`App.tsx` (single owner of state: library, tab, detail, settings/collection overlays, launch).
Views are kept mounted after first visit and toggled (App.tsx:204-241). Each view registers a nav handler via
`bindNav` refs; `useNav` (lib/nav.ts:27) feeds one handler in App.tsx:122. Overlay priority: launch > collections menu >
settings > detail > random > active tab.

**Backend** (Tauri 2, Rust, edition 2024), modules:
- `lib.rs` — window creation, commands (13), asset-protocol scopes, `data_root()` (lib.rs:210).
- `sources.rs` — shared model (serde camelCase), `LibraryAdapter`/`SourceProvider` traits, `LibraryService` merges
  `SteamAdapter` + `LocalAdapter` (sources.rs:260-300), `plan_launch`.
- `steam.rs` (904 lines) — Steam reader; `vdf.rs` text+binary VDF parser; `local.rs` local games; `sessions.rs`
  history; `trailer.rs` trailer lookup + disk cache; `demo.rs` demo profile.

**Commands** (lib.rs:271-285; TS wrappers in `src/lib/steam.ts`, `local.ts`, `launch.ts`, `collections.ts`):
`get_library(force)`, `add_local_game`, `remove_local_game`, `pick_local_folder`, `scan_local_folder`, `launch_game`,
`get_trailer`, `steam_action`, `open_folder`, `get_screenshots`, `get_downloads`, `load_collections`, `save_collections`.

**Data flow of a library read:** `get_library` → in-memory snapshot unless `force` (lib.rs:21-34) → spawn_blocking →
`LibraryService.load` (Steam + Epic + local) → demo overlay or `SessionLog.record` → snapshot. Frontend reloads on window focus,
`F5`, and when downloads finish. **Art** comes as local file paths served through Tauri asset protocol
(`convertFileSrc`, steam.ts:30) with Steam CDN fallback URLs (steam.ts:35-49); remote images are cached in Cache Storage
(lib/media-cache.ts, 96 blob URLs max). **Trailers:** `get_trailer` → `store.steampowered.com/api/appdetails` (ureq, 8 s)
→ `hls_h264` URL → hls.js in webview (TrailerVideo.tsx).

**Shared types** are hand-written twice: `src/types.ts` ↔ `sources.rs`/`sessions.rs`/`trailer.rs` structs. Key types:
`Game` (types.ts:25), `Library` (:65), `LaunchTarget` (:19), `Session`, `Download(s)`, `Collection` vs `SteamCollection`,
`NavAction` (:150). Local games reuse `appid` as a hash id "reserved" range (local.rs:15, test local.rs:299).

**Persistence** (everything next to the exe, `shelf-data/`, gitignored):
| What | Where |
|---|---|
| Webview profile, localStorage (favorites, filter, sort, locale, all settings, home sort, local folder) | `shelf-data/webview` (lib.rs:255) |
| Own collections | `shelf-data/collections.json` (atomic write, lib.rs:194-206) |
| Local games | `shelf-data/local-games.json` (atomic, local.rs:13,24-42) |
| Play sessions + snapshot | `shelf-data/sessions.jsonl`, `snapshot.json` (sessions.rs) |
| Trailer cache | `shelf-data/cache/trailers.json` (TTL found/missing, trailer.rs:40) |
| HTTP cache | webview, 256 MB flag (lib.rs:259) |
Steam files are only read. Demo uses `shelf-demo/<profile>/` as the data root.

**Settings** (localStorage keys `shelf.*`, lib/settings.tsx:32-54, Library.tsx:41,114-115, Home.tsx:83-88): trailers,
muted, homeShelf, pickPool, uiSound, minimizeOnLaunch, locale, sort, filter, homeSort, localFolder.
**Network:** Steam store API (trailers), Steam image CDNs (art fallback), HLS video from Steam CDN. No telemetry found.

## 4. Input, navigation, accessibility, languages

- **Keyboard** (nav.ts:4-14): arrows, Enter=ok, Esc/Backspace=back, `Q`/`E` tabs, `F` favorite, `/` search, `M` sound,
  `S` settings, `C` collections, `[` `]` filters, `Delete` remove, `R` random; Russian-layout twins for most letters
  (not for `/`). F11 fullscreen, F5 refresh (App.tsx:141).
- **Gamepad** (nav.ts:17-21, standard mapping): A ok, B back, X sound, Y collections, LB/RB tabs, LT/RT filters,
  Back=search, Start=settings, stick clicks=random, d-pad + left stick (threshold 0.55, repeat after 380 ms/110 ms).
  Polled each animation frame, always, even when the window is idle.
- **Mouse:** buttons carry `tabIndex={-1}` (Detail.tsx:245) and clicks work; UI sounds fire only on keyboard/gamepad.
- **Held-key throttle** 88 ms (nav.ts:40-47). Typing in inputs is protected (nav.ts:33).
- **A11y:** ~42 aria/role/reduced-motion hits across 12 files; framer-motion respects reduced-motion except demo
  (pick.ts:75 `setForceMotion`). Focus is a custom "cursor index" model, not DOM focus, so screen readers get little;
  no tests for it.
- **Languages:** `en`, `ru` only (i18n.tsx:3-4), ~260 keys each, default `en`, no auto-detection from the OS
  (i18n.tsx:568). NSIS installer en/ru (tauri.conf.json).

## 5. Build, run, check, release

- `npm install`; `npm run tauri dev` (dev, not for agents); `npm run tauri build -- --no-bundle` → `src-tauri/target/release/shelf.exe`;
  `npm run tauri build` → NSIS installer (tauri.conf.json bundle target `nsis`, per-user). `npm run build` = `tsc && vite build` → `dist/`.
- Release: `.github/workflows/release.yml` on tag `v*` (windows-latest, Node 22, `npm ci`, `tauri build`, SHA256SUMS, GitHub
  attestation, installer + portable zip). Builds are **not code-signed** (CODE_SIGNING.md).
- Checks: `bash tools/verify.sh [--compile-only|--changed|--full|steps]` (tsc, build to tmp/vite-out, cargo fmt --check,
  cargo check, cargo test). Screenshots: `bash tools/shot.sh <name> [--demo=<profile>]`.
- **`bash tools/verify.sh --full` run 2026-12-03: `ok tsc, ok build, ok fmt, ok check, ok test` → `VERIFY: PASS`.**
- **Tests:** Rust unit tests cover sessions, local games, source targets, Steam parsing and Epic metadata conversion. **No frontend tests**, no
  e2e. Every push/PR now runs Linux checks and a Windows release build through `.github/workflows/check.yml`. Untested: vdf.rs parsers, trailer.rs, demo.rs, nav, pick, history
  (pure TS, easy to test), collections, downloads, the commands in lib.rs.
- One "test" `dump_local_library` (steam.rs:875) reads the real Steam install of whoever runs it and asserts nothing;
  it errors on machines without Steam (see risks).

## 6. Known gaps and risks

1. **Docs drift:** README's Profile bullet is duplicated (README.md:37,40); some historical file anchors in this document
   predate the Linux/Epic work.
2. **Local games are second-class:** `Game.appid` doubles as id and local games still have no playtime tracking or
   source-specific details page, although Steam actions and Steam trailer lookups are now gated by source.
3. **`dump_local_library` test** depends on a real Steam install and prints personal library data (steam.rs:875-902);
   will fail in CI/clean machines; also leaks the user's library names to logs.
4. **Security:** `csp: null` (tauri.conf.json:15); asset protocol scope is set at runtime for Steam folders only, but
   local-game art is read from arbitrary exe directories — check it is in scope or silently fails (lib.rs:238-246,
   local.rs:212). `launch_game` spawns any path the webview sends (fine for a local app, but no allow-list; a XSS in
   the webview = code execution). `open_folder` opens any path. Demo mode opens DevTools on port 9222 (demo only).
4b. **A corrupt `local-games.json` breaks the whole library**: `read_entries` returns Err (local.rs:24-30) and `LibraryService.load` uses `?` (sources.rs:277), so the app shows the error screen even though Steam is fine.
5. **Collections JSON** is owned by the page; backend only checks "is an array" (lib.rs:196). Corrupt file → silent `[]`.
6. **Favorites and settings live in webview localStorage**: deleting `shelf-data/webview` loses them; not backed up.
7. **Performance:** Steam's `appinfo.vdf` is still parsed fully on a real library refresh (steam.rs:307), but snapshot
   caching, refresh burst coalescing, virtualized large grids and bounded art preloading cover the interactive path.
8. **Session history** is heuristic (diffs of Steam totals; sessions between two reads merge; sessions only recorded
   when Shelf runs).
9. **Legal:** GPL-3.0 with Steam trademark disclaimer (README.md:118). Steam art/trailers are fetched from Valve CDNs
   at runtime, not redistributed. Demo/trailer media in `docs/media` shows real game art. No code signing; the user
   must click through SmartScreen. Fonts: Onest via fontsource (OFL).
10. **Current source limits:** Epic import and launch are Linux-first through Heroic/Legendary; GOG still has no adapter;
   `Shelf.exe` (gitignored) and `_tmp/` sit in the repo root.
11. Window: WebView2 `--frame-throttle-fps=60` cannot be verified on a 60 Hz screen (PLAN.md "Known notes").
12. Hard-coded English in Rust errors and the folder dialog title ("Choose a folder with games", lib.rs:97) bypasses i18n.
13. Windows remains the final cross-platform build gate; Linux Steam paths, Epic cache paths and AppImage/deb packaging are implemented.

## 7. Open questions

- Next sources: GOG and others? Via local files (no login) or via their APIs/login?
- Themes: is a theme system the next big feature, or polish of the current look?
- Are local games meant to be first-class (playtime, covers from SteamGridDB, own actions)?
- Languages beyond en/ru; auto-detect from OS?
- Distribution: keep GitHub only, or Microsoft Store/Steam; code signing budget; monetisation (free forever?).
- Steam Web API key for friends/achievements rarity: allowed or "no network/no account" is a hard principle?
- Test strategy: add frontend unit tests; Linux and Windows CI checks now run on pushes/PRs.
- Fate of the `dump_local_library` test, `Shelf.exe` and `_tmp/` in the root.
- Accessibility targets (screen readers, high contrast) or controller-first only?
- Tray / autostart / screensaver: wanted?
- Where should favorites/settings live (file in `shelf-data` for portability) ?
