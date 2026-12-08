# Shelf

*A beautiful home for your game library.*

Shelf is a beautiful home for the games you already own, even when they are spread across different
launchers. The long-term goal is one place to see, manage and use your whole collection, with a
visual experience that feels intentional instead of like a list of separate storefronts.

Steam and Linux Epic libraries through Heroic/Legendary are supported sources today; more stores and standalone games are planned. Shelf does
not require its own account, and the current integration reads the local files already kept on the
computer. The project is open source and built to grow with its community.

<p align="center">
  <img src="docs/media/trailer-preview.webp" alt="Shelf trailer: the Home shelf, What should I play?, the library, a game page, play history and the launch animation" width="960">
</p>

**The trailer with sound** (20 s):

https://github.com/user-attachments/assets/700fc2a8-fba2-4868-8418-ebaf935121b0

The players in the trailer are made up with [demo mode](#demo-mode); the games, art and trailers are real.

## The idea

PC gaming is fragmented across launchers, libraries and storefronts. Shelf is an attempt to make
that feel like one coherent game space: easy to browse, useful when deciding what to play, and
pleasant enough that opening it feels like part of the gaming experience.

The visual language is inspired by the care put into console interfaces, but Shelf is not meant to
imitate one platform. Over time, the plan is to support a library of visual styles and themes, and
eventually let people create and share their own. The interface should be able to fit the player,
not force every player into the same dashboard.

- **Home:** a tilted vertical shelf of recent games over the focused game's hero art,
  with its store trailer streaming in after a moment (muted; `M` toggles sound).
- **Library:** all owned games with filters, sorting and search, over an aurora
  tinted with the focused game's colour.
- **Profile:** hours, top games, release years, genres, achievements, comebacks.
- **Game page:** trailers, artwork, facts, genres, modes and actions for the current source.
- **Profile:** play history and collection statistics that make a large library easier to understand.
- **Keyboard and gamepad throughout**, with motion and video pausing when the window is unfocused.

## Download

Get the latest build from [Releases](https://github.com/ruffbuff/shelf-launcher/releases/latest).

- **Linux (x86_64):** use the AppImage on Arch Linux and other distributions with WebKitGTK 4.1. Steam is read locally; Epic games are read from Heroic/Legendary metadata and launched through Legendary.
- **Windows 10/11 (x64):** use the installer or portable ZIP.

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
npm run tauri dev                         # development
npm run tauri:build:linux                 # AppImage + deb on Linux
npm run tauri:build:windows               # NSIS installer on Windows
```

On Linux, install Rust, Node 20+, GTK 3, WebKitGTK 4.1, librsvg and
libayatana-appindicator. On Windows, use the MSVC Rust toolchain and WebView2
(ships with Windows 10/11).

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
| Epic library on Linux | Heroic/Legendary `legendaryConfig/metadata` and `installed.json`; actions use the Legendary CLI |

On Windows the app writes to `shelf-data/` next to the executable. On Linux it
uses `$XDG_DATA_HOME/shelf` (or `~/.local/share/shelf`) so installed packages
can write their webview profile, bounded HTTP cache and trailer list cache.

## Layout

- `src-tauri/src/vdf.rs` text and binary VDF parsers
- `src-tauri/src/steam.rs` library assembly
- `src-tauri/src/trailer.rs` trailer lookup with disk cache
- `src-tauri/src/lib.rs` window, commands, browser flags (60 fps cap)
- `src/components/*` views; `src/lib/*` i18n, settings, nav (keys + gamepad), accent colour
- `tools/*.ps1` window screenshot helpers used while developing
- `docs/PLAN.md` what's next

## Contributing

Shelf needs both users and builders. If you have a large or fragmented game
collection, feedback about how you browse, choose and manage games is valuable.
If you are interested in Rust, Tauri, React, integrations or visual systems,
there are many directions to explore.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup and pull request
guidelines. GitHub issue templates are available for bug reports and feature
requests. The roadmap includes additional game sources and future theming work.

## License

Shelf is free software under the [GNU General Public License v3.0](LICENSE).

**Builds and privacy:** how releases are built, verified and what Shelf connects to: [CODE_SIGNING.md](CODE_SIGNING.md).

Steam is a trademark of Valve Corporation. Shelf is an independent project and is not affiliated with,
endorsed or sponsored by Valve. It reads only files that Steam keeps on your own PC, uses no Steam Web API,
and leaves installing, updating and launching games to the Steam client.
