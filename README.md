# Shelf

*A beautiful home for your game library.*

Shelf is a fast, console-style launcher for the games you already own. It works with Steam today;
more stores are planned. Everything is read from the files Steam keeps on your PC: no account
login, no Steam Web API. Built with Tauri 2, Rust, React and TypeScript.

<p align="center">
  <img src="docs/media/trailer-preview.webp" alt="Shelf trailer: the Home shelf, What should I play?, the library, a game page, play history and the launch animation" width="960">
</p>

**The trailer with sound** (20 s):

https://github.com/user-attachments/assets/700fc2a8-fba2-4868-8418-ebaf935121b0

The players in the trailer are made up with [demo mode](#demo-mode); the games, art and trailers are real.

- **Home:** a tilted vertical shelf of recent games over the focused game's hero art,
  with its store trailer streaming in after a moment (muted; `M` toggles sound).
- **Library:** all owned games with filters, sorting and search, over an aurora
  tinted with the focused game's colour.
- **Profile:** hours, top games, release years, genres, achievements, comebacks.
- **Game page:** trailer, logo placed where Steam pins it, facts, genres, modes.
- English and Russian; settings sheet (`S` / gamepad Start).
- Keyboard and gamepad throughout; animations and video pause when the window is unfocused.

## Download

Windows 10/11 (x64): get the latest build from [Releases](https://github.com/ruffbuff/shelf-launcher/releases/latest).

- **Installer** (`Shelf_x.y.z_x64-setup.exe`): installs for your user only, no admin rights, adds a Start menu
  shortcut and an uninstaller.
- **Portable** (`Shelf_x.y.z_x64_portable.zip`): unzip anywhere and run `Shelf.exe`; it keeps its data in
  `shelf-data` next to itself.

Needs Steam installed and signed in at least once. The builds are not code-signed yet, so Windows
SmartScreen may warn on first start: choose **More info → Run anyway**. Every release lists SHA-256
checksums in `SHA256SUMS.txt` and has a GitHub build attestation; see [CODE_SIGNING.md](CODE_SIGNING.md).

## Run from source

```
npm install
npm run tauri dev                     # development
npm run tauri build -- --no-bundle    # release exe in src-tauri/target/release/shelf.exe
```

Requires Rust (MSVC toolchain), Node 20+, WebView2 (ships with Windows 10/11).

## Demo mode

For trailers and screenshots: `SHELF_DEMO=<profile>` replaces the signed-in user with a made-up one.
The profile lives in `shelf-demo/<profile>/profile.json` next to the executable (name, avatar file,
appids with hours, dates and installs, collections, play sessions). Games, names, art and trailers stay
real; the real `shelf-data` is not touched, Steam actions do nothing, animations ignore the system's
reduced-motion setting, and a local DevTools port (9222) is opened so a recording script can drive the page.

## Where data comes from

| What | Source |
|---|---|
| Steam folder | registry `HKCU\Software\Valve\Steam\SteamPath` |
| Library folders, installed games | `steamapps/libraryfolders.vdf`, `appmanifest_*.acf` |
| Names, developers, genres, release dates, logo position | `appcache/appinfo.vdf` (binary KV, v28/v29) |
| Playtime, last played, last 2 weeks | `userdata/<id>/config/localconfig.vdf` |
| Achievements | `userdata/<id>/config/librarycache/<appid>.json` |
| Screenshots | `userdata/<id>/760/remote/<appid>/screenshots` |
| Cover, hero, logo art | `appcache/librarycache/<appid>/` (falls back to Steam's image CDN) |
| Avatar | `config/avatarcache/<steamid64>.png` |
| Trailers (only network call besides images) | `store.steampowered.com/api/appdetails?filters=movies`, HLS streamed |

The app writes only to `shelf-data/` next to the executable (webview profile,
bounded http cache, trailer list cache).

## Layout

- `src-tauri/src/vdf.rs` text and binary VDF parsers
- `src-tauri/src/steam.rs` library assembly
- `src-tauri/src/trailer.rs` trailer lookup with disk cache
- `src-tauri/src/lib.rs` window, commands, browser flags (60 fps cap)
- `src/components/*` views; `src/lib/*` i18n, settings, nav (keys + gamepad), accent colour
- `tools/*.ps1` window screenshot helpers used while developing
- `docs/PLAN.md` what's next

## Contributing

Bug reports, usability feedback and code contributions are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the development setup and pull request
guidelines. GitHub issue templates are available for bug reports and feature
requests.

## License

Shelf is free software under the [GNU General Public License v3.0](LICENSE).

**Builds and privacy:** how releases are built, verified and what Shelf connects to: [CODE_SIGNING.md](CODE_SIGNING.md).

Steam is a trademark of Valve Corporation. Shelf is an independent project and is not affiliated with,
endorsed or sponsored by Valve. It reads only files that Steam keeps on your own PC, uses no Steam Web API,
and leaves installing, updating and launching games to the Steam client.
