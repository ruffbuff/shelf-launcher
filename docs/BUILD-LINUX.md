# Linux build

Shelf has a native Linux build. The first supported target is x86_64 Arch Linux;
the same AppImage also works on distributions with compatible WebKitGTK 4.1
libraries.

## Arch Linux dependencies

Install the system dependencies before building:

```bash
sudo pacman -S --needed nodejs npm rust gtk3 webkit2gtk-4.1 \
  libayatana-appindicator librsvg patchelf
```

Then build from the repository root:

```bash
npm ci
npm run tauri:build:linux
```

The artifacts are created at:

```text
src-tauri/target/release/bundle/appimage/Shelf_0.1.0_amd64.AppImage
src-tauri/target/release/bundle/deb/Shelf_0.1.0_amd64.deb
```

The AppImage is the recommended format on Arch Linux. The application discovers
Steam in the native Linux and Flatpak locations, launches Steam through the
`steam://` protocol, and stores its own data under the XDG data directory.

## Native Arch package

To build an installable Arch package from a tagged source checkout:

```bash
cd packaging/arch
makepkg -si
```

The package installs `shelf` in `/usr/bin` and a desktop entry in the application
menu. Its writable data remains in the user's XDG data directory.
