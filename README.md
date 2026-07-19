# LullabyDLP 🌙

LullabyDLP is an easy-to-use desktop frontend for `yt-dlp` built with **Tauri v2** and **Bootstrap 5**. 

Featuring a clean, focused, single-purpose interface to download videos or extract MP3 audio from YouTube and hundreds of other websites.

## Features

- **Zero-Setup Auto Installer**: Automatically detects if `yt-dlp` is available. If missing, it downloads the latest binary with a single click to the app data directory.
- **Real-Time Progress Tracking**: Shows download percentage, current speed, file size, and estimated time remaining (ETA).
- **Format Toggle**: Easily switch between downloading high-quality video (standard format merge) or extracting audio directly to MP3.
- **FFmpeg Presence Checker**: Notifies you if FFmpeg is available on your system path (needed for merging 1080p+ video formats or converting audio).
- **One-Click Folder Access**: Open your Downloads folder instantly from within the application.
- **Diagnostic Output Logs**: Collapsible logs let you view exact stdout terminal messages from `yt-dlp` for advanced troubleshooting.

## Prerequisites for Building

To compile and package LullabyDLP, your system needs the following tools configured:

### General Requirements
- **Node.js** (LTS recommended) & **npm**
- **Rust** stable toolchain (`stable-x86_64-pc-windows-msvc` on Windows)

### Windows Prerequisites (For Tauri compiler and packaging)
1. **C++ Build Tools**: Install [Microsoft Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (select the **Desktop development with C++** workload).
2. **WiX Toolset v3**: Required to compile `.msi` installers. Download and install [WiX Toolset v3.11.2](https://wixtoolset.org/releases/v3-11-2-rtm/) (ensure `candle.exe` and `light.exe` are added to your system environment `PATH`).
3. **NSIS**: Required to package standalone `.exe` setup installers. Download and install [NSIS (Unicode version)](https://nsis.sourceforge.io/Download).

---

## Building from Source

### Automated Build (Windows)
We provide an automated PowerShell script that installs frontend dependencies, compiles the optimized release builds, and packages the binary and installers into a clean distribution folder:
```powershell
.\build.ps1
```
This output is saved to the `dist/` directory, containing:
* Standalone executable (`LullabyDLP.exe`)
* Standalone compressed folder (`LullabyDLP-v0.1.0-windows-x64.zip`)
* MSI Installer (`LullabyDLP_0.1.0_x64_en-US.msi`)
* NSIS Setup Installer (`LullabyDLP_0.1.0_x64-setup.exe`)

### Manual Build Steps
1. **Install JavaScript dependencies**:
   ```bash
   npm install
   ```

2. **Run in development mode**:
   ```bash
   npm run tauri dev
   ```

3. **Build the production release manually**:
   ```bash
   npx tauri build
   ```

## Tech Stack

- **Core**: HTML5, Vanilla JavaScript, CSS3
- **UI Framework**: [Bootstrap 5.3](https://getbootstrap.com/docs/5.3/getting-started/introduction/) & [Bootstrap Icons](https://icons.getbootstrap.com/)
- **Backend Wrapper**: [Tauri v2 (Rust)](https://v2.tauri.app/)
- **Engine that makes it work**: [yt-dlp](https://github.com/yt-dlp/yt-dlp)
