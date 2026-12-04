# Screen Recorder Pro 2.1.0

Windows-focused desktop screen recorder built with Electron 28, Chromium capture APIs, MediaRecorder and Web Audio API. This package contains the complete source, Windows NSIS installer configuration, GitHub release automation, and a static product website.

## Features

- Arabic RTL dark recording studio, media library and settings.
- Screen and application-window source selection.
- WebM recording, pause/resume, microphone and system-audio mixing.
- Floating always-on-top recording controls; `setContentProtection(true)` asks supported Windows capture APIs to exclude this overlay from recordings.
- Screenshot capture, media library, integrated player and global hotkeys.
- Windows notification-area tray icon with Show, floating-controls, update-check and Quit commands.
- Closing the main window hides it to the tray by default; the app continues running until Quit is selected.
- Optional launch at Windows sign-in and close-to-tray preferences.
- GitHub Releases update checker and installer download/install flow.
- Windows NSIS installer configuration with Start Menu and Desktop shortcuts.
- GitHub Actions workflow builds and publishes the installer when a `v*` tag is pushed.
- Static Arabic product website in `website/`, including download page and owner release-console guidance.

## Requirements

- Windows 10/11 x64 for the desktop app and installer build.
- Node.js 18+ and npm for development/building.

## Run from source

```powershell
npm ci
npm start
```

Or double-click `INSTALL-AND-RUN.bat`.

## Build the Windows installer locally

On Windows, run `BUILD-EXE.bat` or:

```powershell
npm ci
npm run check
npm run build
```

The NSIS installer is written to `release/`.

## Public distribution and owner-controlled releases

Read `OWNER-SETUP-AR.md` first. Create your own GitHub repository, replace `dm2rr` in `src/main.js`, `package.json` and `website/`, push the source, and push a version tag such as `v2.1.0`. The included GitHub Actions workflow builds the installer on a Windows runner and publishes it to GitHub Releases. The website reads the latest release and links to its EXE asset. Host `website/` using GitHub Pages or another HTTPS static host.

The owner manages release permissions through the GitHub account/repository; no GitHub access token or owner password is embedded in the distributed app. The owner console is a secure link/instructions page for GitHub Releases, not a separate custom authentication backend.

## Update behavior

Packaged builds check the configured GitHub repository for a newer release. When available, the user can download the EXE and launch its NSIS silent installer. This updater must be tested with the real owner repository and on a clean Windows VM before broad release.

## Important release limitations

- This source archive is not itself a prebuilt EXE. A Windows build runner (local Windows PC or included GitHub Actions workflow) must produce the installer.
- The installer is not code-signed. Windows SmartScreen may show an unknown-publisher warning until the owner obtains and uses a trusted code-signing certificate.
- Floating-overlay exclusion depends on Windows capture API support; verify it with the actual capture source, Windows version and target games.
- Capture is Chromium-based, not a native DirectX Game Capture hook like OBS. Some protected/exclusive-fullscreen games or anti-cheat environments may not be capturable.
- Recording output is WebM; MP4 transcoding is not bundled. System-audio support varies by Windows version and capture source.
- No real Windows installer build or live recording session was executed in this workspace.

## Default shortcuts

| Action | Shortcut |
|---|---|
| Start/stop recording | F9 |
| Pause/resume | F10 |
| Screenshot | F11 |
