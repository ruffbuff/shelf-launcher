# Code signing policy

Windows builds of Shelf (the `Shelf_x.y.z_x64-setup.exe` installer and the portable `Shelf.exe`) are
built from this repository by the [Release workflow](.github/workflows/release.yml) on GitHub-hosted
runners and attached to the GitHub release of the tag. Nothing is built or uploaded by hand.

The builds are **not code-signed yet**, so Windows SmartScreen may warn on first start
(**More info → Run anyway**). To check a download, compare its SHA-256 hash with `SHA256SUMS.txt`
from the same release:

```powershell
Get-FileHash .\Shelf_x.y.z_x64-setup.exe -Algorithm SHA256
```

Each release also carries a GitHub build provenance attestation for the installer, the portable zip
and the `Shelf.exe` inside it. It proves the file was built by the Release workflow from this
repository. Check it with the [GitHub CLI](https://cli.github.com):

```powershell
gh attestation verify .\Shelf_x.y.z_x64-setup.exe --repo ruffbuff/shelf-launcher
```

## Team

| Role | Members |
|---|---|
| Committers and reviewers | [ruffbuff](https://github.com/ruffbuff) |
| Approvers | [ruffbuff](https://github.com/ruffbuff) |

Changes from people outside the team are reviewed by a committer before they are merged. All team
members use multi-factor authentication for GitHub.

## Privacy policy

Shelf does not collect, store or send personal data, has no telemetry and no accounts.

It reads the files Steam keeps on your PC (library folders, app manifests, the app info cache,
playtime and achievement caches, artwork and screenshots). Everything it writes stays on your PC, in
`shelf-data` next to the program.

It connects to these services, with no personal information in the requests:

- **Steam Store** (`store.steampowered.com`): the list of trailers for a game, by its app id. The
  trailer videos then stream from Steam's CDN (`steamstatic.com`). Both happen only while
  *Trailers in the background* is on; turning it off in Settings stops these requests.
- **Steam's CDN** (`steamstatic.com`): cover, hero and logo images, by app id, when an image is not
  already in Steam's local cache, and the icons of recent achievements on the Profile page.
- **Steam client** (`steam://` links): installing, uninstalling, launching and opening pages are
  handed to the Steam client you already have.

These services are run by Valve under the [Steam Privacy Policy](https://store.steampowered.com/privacy_agreement/).
Like any web request, they see your IP address.

The installer only installs Shelf for the current user and adds a Start menu shortcut and an
uninstaller (Windows Settings → Apps).
