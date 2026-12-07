# Plan

Chosen next (in this order is fine, each stands alone; all four are done):

## 1. Custom collections (done 2026-11-29)
- Steam's static collections are read from `cloud-storage-namespace-1.json`; dynamic (filter) ones are skipped.
- Steam's "Hidden" games are left out of Home and Library, with their own filter chip.
- Own collections live in `shelf-data/collections.json`; menu on `C` / gamepad Y / the stack button.
- Library: collection chips, `[` `]` or LT/RT cycle filters. Home shelf can show a collection (Settings).
- Not done: renaming a collection, deleting from a gamepad (Delete key or mouse only), dynamic Steam collections.

## 3. "What should I play?" (done 2026-11-29)
- `R` (any tab), gamepad stick click, or the button under the game on Home.
- Pools in Settings: all three (default), installed and never launched, under 2 h played, not played for 120+ days.
  Steam-hidden games are never picked; an empty pool falls back to the whole visible library.
- The shelf spins through ~16 covers, slows down, lands with a glow, then opens the game page.
  Esc / B cancels. Reduced motion opens the pick directly.

## 6. UI sounds (done 2026-11-29)
- WebAudio, no files (`src/lib/sound.ts`): move, select, back, favorite, tab/filter, plus spin ticks and a landing chord.
- Settings: Off / Quiet (default) / Medium / Loud; changing it plays a sample.
- Silent while the window is idle or a trailer plays with sound. Keyboard and gamepad only, not mouse clicks.
- Dev fps meter shows the audio context state and a sound counter.

## 10. Play session history (done 2026-11-29)
- `src-tauri/src/sessions.rs`: every library read diffs totals against `shelf-data/snapshot.json` and appends
  `{appid, start, minutes}` to `shelf-data/sessions.jsonl`. Start = new `LastPlayed`, else the old one.
  Updates while a game runs share a start and are summed on read. Unit tests cover the cases.
- Profile: "Activity" calendar (26 weeks, one hue; days before recording are outlined), this week, longest
  session, streak / best streak, hours per week (12 weeks).
- Game page: "Your sessions" bars for the last 30 days.
- Limits: history starts on first run; several sessions between two reads merge into one; the start time is
  Steam's LastPlayed, the day is the local day the session started.

## Round 5 (done 2026-11-29)
- Game page: hero melts into a blurred copy of itself behind the page; Steam screenshots gallery + viewer.
- Install / update / uninstall progress shown in Shelf (manifest polling, `get_downloads`); Uninstall with a
  second-press confirm. Steam still shows its own install/uninstall dialog.
- Launch animation (hero swells, logo, "Starting"), then minimize (setting).
- Key hints keep the same items per view; the sound hint dims instead of disappearing.

## Later / ideas
- Quick search from any screen by just typing.
- Sort by size on disk; "Updating" filter.
- Non-Steam games (Epic, GOG, any exe shortcut).
- Screensaver: slideshow of hero art after idle.
- Custom cover / hero per game.
- Full achievement list with icons and rarity on the game page.
- Start with Windows, minimize to tray.
- Installer (MSI/NSIS) with a Start menu shortcut.
- 2x art for 4K screens.
- Friends online (needs Steam Web API key: optional, user's choice).

## Known notes
- `--frame-throttle-fps=60` is passed to WebView2; on a 60 Hz monitor it can't be observed.
  To verify: set the monitor to 120 Hz and watch the dev fps meter (bottom-left in `tauri dev`).
- Trailers are capped at 1080p H.264: higher Steam renditions are AV1 only, which a GTX 750 Ti can't decode in hardware.
- In dev the window sometimes started minimized; release build starts maximized (`maximize()` after build).

## 2026-12-03: crash recovery
- Harness plan rebuilt from session transcripts. t4-t6, t8-t10 done; t11-t15 todo; t7, t16 paused.
- `tools/shot.sh` now builds the embedded frontend itself (`--no-build` to skip).
- t8: changing a setting by mouse not checked; docs/APP.md still says localStorage.
- Changes are uncommitted.
