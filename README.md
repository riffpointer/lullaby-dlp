# LullabyDLP 🌙

LullabyDLP is a sleek, premium, and easy-to-use desktop frontend for `yt-dlp` built with **Tauri v2** and **Bootstrap 5 (Dark Mode)**. 

It features a clean, focused, single-purpose interface to download videos or extract MP3 audio from YouTube and hundreds of other websites.

## Features 🚀

- **Zero-Setup Auto Installer**: Automatically detects if `yt-dlp` is available. If missing, it downloads the latest binary with a single click to the app data directory.
- **Real-Time Progress Tracking**: Shows download percentage, current speed, file size, and estimated time remaining (ETA).
- **Format Toggle**: Easily switch between downloading high-quality video (standard format merge) or extracting audio directly to MP3.
- **FFmpeg Presence Checker**: Notifies you if FFmpeg is available on your system path (needed for merging 1080p+ video formats or converting audio).
- **One-Click Folder Access**: Open your Downloads folder instantly from within the application.
- **Diagnostic Output Logs**: Collapsible logs let you view exact stdout terminal messages from `yt-dlp` for advanced troubleshooting.

## Requirements 🛠️

- **Rust**: For building the native Tauri wrapper.
- **Node.js & npm**: For managing client dependencies.
- **FFmpeg** (Optional but highly recommended): Place `ffmpeg` in your system PATH to allow high-resolution video merging and audio format conversions.

## Get Started 💻

1. **Install JavaScript dependencies**:
   ```bash
   npm install
   ```

2. **Run in development mode**:
   ```bash
   npm run tauri dev
   ```

3. **Build the production release**:
   ```bash
   npm run tauri build
   ```

## Tech Stack 📦

- **Core**: HTML5, Vanilla JavaScript, CSS3
- **UI Framework**: Bootstrap 5.3 (native dark mode theme) & Bootstrap Icons
- **Backend Wrapper**: Tauri v2 (Rust)
- **Engine**: yt-dlp
