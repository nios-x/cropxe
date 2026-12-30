# Cropxe for Windows

A [Tauri](https://tauri.app) window around https://cropxe.rwaft.live/. The game is loaded from the website, so updating the website updates the app too. It only needs building again when something in this folder changes.

## Build

Needs Node, Rust, and the Visual Studio C++ Build Tools.

```
npm install
npm run build
```

The installer is written to `src-tauri/target/release/bundle/nsis/`, and copied to `frontend/public/Cropxe-Setup.exe` for the download button on the website.

- `npm run dev` opens the app without making an installer.
- `npm run icon` makes the icons again from `frontend/public/favicon.svg`.
- For a new version, change `version` in `src-tauri/tauri.conf.json`.
- If the website moves, change its address in `src-tauri/src/main.rs`, `src-tauri/capabilities/game.json` and `ui/index.html`.
