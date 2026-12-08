# Contributing to Shelf

Thanks for helping improve Shelf. The most useful early contributions are
reproducible bug reports, controller and accessibility feedback, and small,
focused pull requests.

## Before opening an issue

- Check existing issues and the roadmap in `docs/PLAN.md`.
- Include your Windows version, Shelf version and whether you used the installer
  or portable build.
- For Steam-library problems, mention whether Steam was signed in at least once.
- Do not attach private Steam files, account identifiers or screenshots containing
  personal information.

## Development setup

Shelf is a Tauri 2 application with a React/TypeScript frontend and a Rust
backend.

```powershell
npm install
npm run tauri dev
```

Before submitting a pull request, run:

```powershell
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo check --manifest-path src-tauri/Cargo.toml
```

Keep changes focused, avoid committing generated output, and explain user-visible
changes in the pull request description. If the change affects keyboard or
gamepad navigation, test both input paths.

## Pull requests

Please describe:

1. what changed;
2. why it is useful;
3. how it was tested;
4. any remaining limitations.

For visual changes, include a screenshot or short recording when practical.
