# Shelf

*A beautiful home for your game library.*

Shelf is a beautiful home for the games you already own, even when they are spread across different
launchers. The long-term goal is one place to see, manage and use your whole collection, with a
visual experience that feels intentional instead of like a list of separate storefronts.

Shelf shows Steam games, installed Epic Games Store games and local (non-Steam) games you add or it
finds in your game folders. It runs on Windows only for now, does not require its own account, and
reads the library from files already kept on the computer. The project is open source and built to grow with its community.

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
- **Profile:** hours, top games, release years, genres, achievements, comebacks and play history.
- **Game page:** trailers, artwork, facts, genres, modes and actions for the current source.
- **Local games:** add an executable or scan a folder in Settings; new games in `Games` / `Игры` on your
  drives and in folders you chose are picked up on refresh (can be turned off). Playtime is counted for
  launches made from Shelf.
- **Keyboard and gamepad throughout**, with motion and video pausing when the window is unfocused.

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
| Epic games | `%PROGRAMDATA%/Epic/EpicGamesLauncher/Data/Manifests/*.item` |
| Local games | `Games` / `Игры` on fixed drives and folders you chose |
| Trailers (only network call besides images) | `store.steampowered.com/api/appdetails?filters=movies`, HLS streamed |

The app writes only to `shelf-data/` next to the executable (webview profile,
bounded http cache, trailer list cache, collections, local games, play sessions).

## Layout

- `src-tauri/src/vdf.rs` text and binary VDF parsers
- `src-tauri/src/sources.rs` source adapters, library merge, launch targets
- `src-tauri/src/steam.rs` Steam library reader
- `src-tauri/src/epic.rs` Epic install manifests reader
- `src-tauri/src/local.rs` local (non-Steam) games
- `src-tauri/src/sessions.rs` play-session history
- `src-tauri/src/demo.rs` demo mode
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
endorsed or sponsored by Valve. It only reads Steam's files on your own PC, uses no Steam Web API,
and leaves installing, updating and launching Steam games to the Steam client.
