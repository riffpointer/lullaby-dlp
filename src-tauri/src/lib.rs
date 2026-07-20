use tauri::{Emitter, Manager};

use std::sync::Mutex;
static ACTIVE_PID: Mutex<Option<u32>> = Mutex::new(None);

#[tauri::command]
fn cancel_download() -> Result<(), String> {
    let mut active = ACTIVE_PID.lock().unwrap();
    if let Some(pid) = active.take() {
        #[cfg(target_os = "windows")]
        {
            let _ = std::process::Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .output();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = std::process::Command::new("kill")
                .arg(&pid.to_string())
                .output();
        }
    }
    Ok(())
}

#[derive(serde::Serialize, Clone)]
struct ProgressPayload {
    percentage: f32,
    total_size: String,
    speed: String,
    eta: String,
    status: String,
    message: String,
}

#[derive(serde::Serialize, Clone)]
struct InstallProgress {
    percentage: f32,
    message: String,
    status: String,
}

#[derive(serde::Serialize)]
struct DownloadResult {
    file_path: String,
    thumbnail_path: String,
    title: String,
    site: String,
    playlist_files: Vec<String>,
}

#[derive(serde::Deserialize)]
struct DownloadConfig {
    url: String,
    format_type: String,
    custom_dir: Option<String>,
    resolution: Option<String>,
    download_subs: bool,
    bypass_geo: bool,
    embed_thumbnail: bool,
    embed_metadata: bool,
    sponsorblock_remove: bool,
    split_chapters: bool,
    custom_args: Option<String>,
    audio_format: Option<String>,
    audio_quality: Option<String>,
    keep_video: bool,
    prefer_free_formats: bool,
}

#[derive(serde::Serialize)]
struct ToolInfo {
    installed: bool,
    path: String,
}

#[derive(serde::Serialize)]
struct ToolsStatus {
    ytdlp: ToolInfo,
    ffmpeg: ToolInfo,
    ffprobe: ToolInfo,
    deno: ToolInfo,
}

#[derive(serde::Serialize)]
struct FileItem {
    name: String,
    is_dir: bool,
    path: String,
}

#[derive(serde::Serialize)]
struct DirInfo {
    current_path: String,
    parent_path: Option<String>,
    items: Vec<FileItem>,
}

fn get_tools_dir() -> std::path::PathBuf {
    let meedia_studio = std::path::PathBuf::from(r"C:\Users\User\AppData\Local\RPSoft\MeediaStudio\bin");
    if meedia_studio.exists() {
        meedia_studio
    } else {
        std::path::PathBuf::from(r"C:\Users\User\AppData\Local\RPSoft\LullabyDLP")
    }
}

fn get_ytdlp_path() -> std::path::PathBuf {
    let mut path = get_tools_dir();
    if cfg!(target_os = "windows") {
        path.push("yt-dlp.exe");
    } else {
        path.push("yt-dlp");
    }
    path
}

fn get_ffmpeg_path() -> Option<std::path::PathBuf> {
    let mut path = get_tools_dir();
    if cfg!(target_os = "windows") {
        path.push("ffmpeg.exe");
    } else {
        path.push("ffmpeg");
    }
    if path.exists() {
        Some(path)
    } else {
        None
    }
}

/// Copy ffmpeg and ffprobe from an extracted archive (handle subdirectory structure)
fn copy_ffmpeg_binaries(extract_dir: &std::path::Path, tools_dir: &std::path::Path) -> Result<(), String> {
    // Walk one level deep to find the bin/ folder (e.g. ffmpeg-7.1-essentials_build/bin/)
    let mut bin_dir = None;
    if let Ok(entries) = std::fs::read_dir(extract_dir) {
        for entry in entries.flatten() {
            let candidate = entry.path().join("bin");
            if candidate.exists() && candidate.is_dir() {
                bin_dir = Some(candidate);
                break;
            }
        }
    }
    let bin_dir = bin_dir.ok_or_else(|| "Could not find bin/ directory in extracted FFmpeg archive".to_string())?;

    let src_ffmpeg = bin_dir.join("ffmpeg.exe");
    let src_ffprobe = bin_dir.join("ffprobe.exe");
    let dst_ffmpeg = tools_dir.join("ffmpeg.exe");
    let dst_ffprobe = tools_dir.join("ffprobe.exe");

    std::fs::copy(&src_ffmpeg, &dst_ffmpeg)
        .map_err(|e| format!("Failed to copy ffmpeg.exe: {}", e))?;
    std::fs::copy(&src_ffprobe, &dst_ffprobe)
        .map_err(|e| format!("Failed to copy ffprobe.exe: {}", e))?;
    Ok(())
}

fn default_ytdlp_url() -> String {
    if cfg!(target_os = "windows") {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe".to_string()
    } else {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp".to_string()
    }
}

fn run_curl_with_progress(
    app_handle: &tauri::AppHandle,
    tool_name: &str,
    url: &str,
    dest_path: &std::path::Path,
    start_pct: f32,
    end_pct: f32,
) -> Result<(), String> {
    use std::io::Read;
    use std::io::BufReader;
    use std::process::{Command, Stdio};

    let dest_str = dest_path.to_str().ok_or("Invalid destination path")?;

    // Run curl with --progress-bar (-#) and -L (follow redirects)
    let mut child = Command::new("curl")
        .args(["-L", "-#", "-o", dest_str, url])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn curl: {}", e))?;

    let stderr = child.stderr.take().ok_or("Failed to open curl stderr")?;
    let reader = BufReader::new(stderr);

    let mut buffer = Vec::new();
    for byte in reader.bytes() {
        let byte = match byte {
            Ok(b) => b,
            Err(_) => break,
        };

        if byte == b'\r' || byte == b'\n' {
            if !buffer.is_empty() {
                if let Ok(line) = String::from_utf8(buffer.clone()) {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        // Parse percentage from line, e.g. "## 25.1%" or "100.0%"
                        if let Some(pct_idx) = trimmed.rfind('%') {
                            let start_idx = trimmed[..pct_idx].rfind(|c: char| c.is_whitespace() || c == '#').unwrap_or(0);
                            let pct_str = trimmed[start_idx..pct_idx].trim().replace("#", "");
                            if let Ok(parsed_pct) = pct_str.parse::<f32>() {
                                let scaled_pct = start_pct + (parsed_pct * (end_pct - start_pct) / 100.0);
                                let _ = app_handle.emit("install-progress", InstallProgress {
                                    percentage: scaled_pct,
                                    message: format!("Downloading {}...", tool_name),
                                    status: "downloading".to_string(),
                                });
                            }
                        }
                    }
                }
                buffer.clear();
            }
        } else {
            buffer.push(byte);
        }
    }

    let status = child.wait().map_err(|e| format!("curl process wait error: {}", e))?;
    if !status.success() {
        return Err(format!("Download failed with exit code {}", status));
    }

    Ok(())
}

fn download_ytdlp_binary(app_handle: &tauri::AppHandle, dest: &std::path::Path, custom_url: Option<String>) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let url = if let Some(ref u) = custom_url {
        if !u.trim().is_empty() {
            u.clone()
        } else {
            default_ytdlp_url()
        }
    } else {
        default_ytdlp_url()
    };

    run_curl_with_progress(app_handle, "yt-dlp", &url, dest, 10.0, 95.0)?;

    #[cfg(not(target_os = "windows"))]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(dest).map_err(|e| e.to_string())?.permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(dest, perms).map_err(|e| e.to_string())?;
    }

    Ok(())
}

fn parse_progress_line(line: &str) -> Option<ProgressPayload> {
    if line.starts_with("[download] Downloading video ") {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 6 && parts[4] == "of" {
            let current = parts[3].parse::<f32>().unwrap_or(0.0);
            let total = parts[5].parse::<f32>().unwrap_or(1.0);
            let total_str = format!("Video {} of {}", parts[3], parts[5]);
            return Some(ProgressPayload {
                percentage: (current / total) * 100.0,
                total_size: total_str,
                speed: "".to_string(),
                eta: "".to_string(),
                status: "playlist_progress".to_string(),
                message: line.to_string(),
            });
        }
    }
    if !line.starts_with("[download]") {
        return None;
    }
    let parts: Vec<&str> = line.split_whitespace().collect();
    if parts.len() >= 8 && parts[2] == "of" && parts[4] == "at" && parts[6] == "ETA" {
        let percentage = parts[1].replace("%", "").parse::<f32>().unwrap_or(0.0);
        let total_size = parts[3].to_string();
        let speed = parts[5].to_string();
        let eta = parts[7].to_string();
        Some(ProgressPayload {
            percentage,
            total_size,
            speed,
            eta,
            status: "downloading".to_string(),
            message: line.to_string(),
        })
    } else if parts.len() >= 6 && parts[2] == "of" && parts[4] == "in" {
        let percentage = parts[1].replace("%", "").parse::<f32>().unwrap_or(100.0);
        let total_size = parts[3].to_string();
        let duration = parts[5].to_string();
        Some(ProgressPayload {
            percentage,
            total_size,
            speed: "0B/s".to_string(),
            eta: format!("Finished in {}", duration),
            status: "finished".to_string(),
            message: line.to_string(),
        })
    } else {
        None
    }
}

fn check_cmd_in_path(cmd: &str) -> bool {
    let arg = if cmd == "deno" { "--version" } else { "-version" };
    std::process::Command::new(cmd)
        .arg(arg)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[tauri::command]
fn get_tools_status() -> ToolsStatus {
    let tools_dir = get_tools_dir();
    
    let ytdlp_path = get_ytdlp_path();
    let ytdlp_installed = ytdlp_path.exists();
    
    let mut ffmpeg_path = tools_dir.clone();
    ffmpeg_path.push(if cfg!(target_os = "windows") { "ffmpeg.exe" } else { "ffmpeg" });
    let ffmpeg_installed = ffmpeg_path.exists();
    
    let mut ffprobe_path = tools_dir.clone();
    ffprobe_path.push(if cfg!(target_os = "windows") { "ffprobe.exe" } else { "ffprobe" });
    let ffprobe_installed = ffprobe_path.exists();
    
    let mut deno_path = tools_dir.clone();
    deno_path.push(if cfg!(target_os = "windows") { "deno.exe" } else { "deno" });
    let deno_installed = deno_path.exists();
    
    let final_ffmpeg_path = if ffmpeg_installed {
        ffmpeg_path.to_string_lossy().to_string()
    } else if check_cmd_in_path("ffmpeg") {
        "System PATH".to_string()
    } else {
        "Not Found".to_string()
    };
    
    let final_ffprobe_path = if ffprobe_installed {
        ffprobe_path.to_string_lossy().to_string()
    } else if check_cmd_in_path("ffprobe") {
        "System PATH".to_string()
    } else {
        "Not Found".to_string()
    };
    
    let final_deno_path = if deno_installed {
        deno_path.to_string_lossy().to_string()
    } else if check_cmd_in_path("deno") {
        "System PATH".to_string()
    } else {
        "Not Found".to_string()
    };
    
    ToolsStatus {
        ytdlp: ToolInfo {
            installed: ytdlp_installed,
            path: if ytdlp_installed { ytdlp_path.to_string_lossy().to_string() } else { "Not Found".to_string() },
        },
        ffmpeg: ToolInfo {
            installed: ffmpeg_installed || final_ffmpeg_path != "Not Found",
            path: final_ffmpeg_path,
        },
        ffprobe: ToolInfo {
            installed: ffprobe_installed || final_ffprobe_path != "Not Found",
            path: final_ffprobe_path,
        },
        deno: ToolInfo {
            installed: deno_installed || final_deno_path != "Not Found",
            path: final_deno_path,
        },
    }
}

#[tauri::command]
fn check_ytdlp() -> bool {
    get_ytdlp_path().exists()
}

#[tauri::command]
fn check_ffmpeg() -> bool {
    if get_ffmpeg_path().is_some() {
        return true;
    }
    std::process::Command::new("ffmpeg")
        .arg("-version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[tauri::command]
async fn install_ytdlp(app_handle: tauri::AppHandle, custom_url: Option<String>) -> Result<String, String> {
    let ytdlp_path = get_ytdlp_path();
    let _ = app_handle.emit("install-progress", InstallProgress {
        percentage: 10.0,
        message: "Downloading yt-dlp binary... Please wait.".to_string(),
        status: "downloading".to_string(),
    });

    if let Err(e) = download_ytdlp_binary(&app_handle, &ytdlp_path, custom_url) {
        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 0.0,
            message: format!("Failed to download yt-dlp: {}", e),
            status: "error".to_string(),
        });
        return Err(e);
    }

    let _ = app_handle.emit("install-progress", InstallProgress {
        percentage: 100.0,
        message: "yt-dlp installed successfully!".to_string(),
        status: "done".to_string(),
    });

    Ok("yt-dlp installed successfully!".to_string())
}

#[tauri::command]
async fn install_tool(app_handle: tauri::AppHandle, name: String, custom_url: Option<String>) -> Result<String, String> {
    let tools_dir = get_tools_dir();
    
    std::fs::create_dir_all(&tools_dir).map_err(|e| e.to_string())?;

    if name == "ytdlp" {
        return install_ytdlp(app_handle, custom_url).await;
    }

    if name == "deno" {
        let default_url = "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip";
        let url = match custom_url {
            Some(ref u) if !u.trim().is_empty() => u.as_str(),
            _ => default_url,
        };

        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 10.0,
            message: "Downloading Deno with curl...".to_string(),
            status: "downloading".to_string(),
        });

        // Download zip with curl (native, no PowerShell) with progress
        let temp_zip = std::env::temp_dir().join("deno.zip");
        run_curl_with_progress(&app_handle, "Deno", url, &temp_zip, 10.0, 60.0)?;

        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 60.0,
            message: "Extracting Deno...".to_string(),
            status: "extracting".to_string(),
        });

        // Extract with PowerShell (zip crate not available)
        let extract_dir = std::env::temp_dir().join("deno_extracted");
        let _ = std::fs::create_dir_all(&extract_dir);

        let ps_script = format!(
            "Expand-Archive -Path '{}' -DestinationPath '{}' -Force;",
            temp_zip.to_string_lossy(),
            extract_dir.to_string_lossy()
        );
        let ps_output = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps_script])
            .output()
            .map_err(|e| format!("Failed to extract: {}", e))?;

        if !ps_output.status.success() {
            let stderr = String::from_utf8_lossy(&ps_output.stderr);
            return Err(format!("Extraction failed: {}", stderr));
        }

        // Copy binary
        let deno_exe = extract_dir.join("deno.exe");
        let dest = std::path::Path::new(&tools_dir).join("deno.exe");
        std::fs::copy(&deno_exe, &dest).map_err(|e| format!("Failed to copy deno.exe: {}", e))?;

        // Cleanup
        let _ = std::fs::remove_file(&temp_zip);
        let _ = std::fs::remove_dir_all(&extract_dir);

        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 100.0,
            message: "Deno installed successfully!".to_string(),
            status: "done".to_string(),
        });
        return Ok("Deno installed successfully!".to_string());
    }

    if name == "ffmpeg" {
        let default_url = "https://github.com/GyanD/codexffmpeg/releases/download/8.1.2/ffmpeg-8.1.2-essentials_build.zip";
        let url = match custom_url {
            Some(ref u) if !u.trim().is_empty() => u.as_str(),
            _ => default_url,
        };

        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 10.0,
            message: "Downloading FFmpeg with curl...".to_string(),
            status: "downloading".to_string(),
        });

        // Download zip with curl (native, no PowerShell) with progress
        let temp_zip = std::env::temp_dir().join("ffmpeg.zip");
        run_curl_with_progress(&app_handle, "FFmpeg", url, &temp_zip, 10.0, 60.0)?;

        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 60.0,
            message: "Extracting FFmpeg...".to_string(),
            status: "extracting".to_string(),
        });

        // Extract with PowerShell
        let extract_dir = std::env::temp_dir().join("ffmpeg_extracted");
        let _ = std::fs::create_dir_all(&extract_dir);

        let ps_script = format!(
            "Expand-Archive -Path '{}' -DestinationPath '{}' -Force;",
            temp_zip.to_string_lossy(),
            extract_dir.to_string_lossy()
        );
        let ps_output = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps_script])
            .output()
            .map_err(|e| format!("Failed to extract: {}", e))?;

        if !ps_output.status.success() {
            let stderr = String::from_utf8_lossy(&ps_output.stderr);
            return Err(format!("Extraction failed: {}", stderr));
        }

        // Copy binaries (the build folder has a version subdirectory like ffmpeg-7.1-essentials_build)
        copy_ffmpeg_binaries(&extract_dir, &tools_dir)?;

        // Cleanup
        let _ = std::fs::remove_file(&temp_zip);
        let _ = std::fs::remove_dir_all(&extract_dir);

        let _ = app_handle.emit("install-progress", InstallProgress {
            percentage: 100.0,
            message: "FFmpeg installed successfully!".to_string(),
            status: "done".to_string(),
        });
        return Ok("FFmpeg and FFprobe installed successfully!".to_string());
    }

    Err("Unknown tool".to_string())
}

#[tauri::command]
async fn download_video(
    app_handle: tauri::AppHandle,
    config: DownloadConfig,
) -> Result<DownloadResult, String> {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    let ytdlp_path = get_ytdlp_path();
    if !ytdlp_path.exists() {
        return Err("yt-dlp is not installed. Please download it first.".to_string());
    }

    let download_dir = if let Some(ref dir) = config.custom_dir {
        let path = std::path::PathBuf::from(dir);
        if path.as_os_str().is_empty() {
            app_handle
                .path()
                .download_dir()
                .map_err(|e| format!("Failed to get download directory: {}", e))?
        } else {
            path
        }
    } else {
        app_handle
            .path()
            .download_dir()
            .map_err(|e| format!("Failed to get download directory: {}", e))?
    };

    // Thumbnail temp dir alongside downloads
    let thumb_template = format!("{}/%(title)s.%(ext)s", download_dir.to_string_lossy());

    // Prepare arguments
    let mut args = vec![
        "--newline".to_string(),
        "-o".to_string(),
        thumb_template,
        // Always write thumbnail so we can show preview
        "--write-thumbnail".to_string(),
        "--convert-thumbnails".to_string(),
        "jpg".to_string(),
    ];

    if config.format_type == "audio" {
        args.push("-x".to_string());
        if let Some(ref fmt) = config.audio_format {
            if fmt != "best" && !fmt.is_empty() {
                args.push("--audio-format".to_string());
                args.push(fmt.clone());
            }
        }
        if let Some(ref q) = config.audio_quality {
            if !q.is_empty() {
                args.push("--audio-quality".to_string());
                args.push(q.clone());
            }
        }
    } else if let Some(ref res) = config.resolution {
        if res != "best" && !res.is_empty() {
            args.push("-f".to_string());
            args.push(format!("bestvideo[height<={res}]+bestaudio/best"));
        }
    }

    if config.download_subs {
        args.push("--write-subs".to_string());
    }

    if config.bypass_geo {
        args.push("--geo-bypass".to_string());
    }

    if config.embed_thumbnail {
        args.push("--embed-thumbnail".to_string());
    }

    if config.embed_metadata {
        args.push("--embed-metadata".to_string());
    }

    if config.sponsorblock_remove {
        args.push("--sponsorblock-remove".to_string());
        args.push("sponsor".to_string());
    }

    if config.split_chapters {
        args.push("--split-chapters".to_string());
    }

    if config.keep_video {
        args.push("--keep-video".to_string());
    }

    if config.prefer_free_formats {
        args.push("--prefer-free-formats".to_string());
    }

    // Add ffmpeg location if ffmpeg exists in our tools folder
    if get_ffmpeg_path().is_some() {
        args.push("--ffmpeg-location".to_string());
        args.push(get_tools_dir().to_string_lossy().to_string());
    }

    if let Some(ref custom) = config.custom_args {
        for arg in custom.split_whitespace() {
            if !arg.is_empty() {
                args.push(arg.to_string());
            }
        }
    }

    let url_str = config.url.clone();
    args.push(config.url);

    // Spawn process
    let mut child = Command::new(&ytdlp_path)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to start download process: {}", e))?;

    let stdout = child.stdout.take().ok_or("Failed to open stdout")?;
    let pid = child.id();
    {
        let mut active = ACTIVE_PID.lock().unwrap();
        *active = Some(pid);
    }

    let app_handle_clone = app_handle.clone();

    // Shared state for tracking destination file
    let dest_files: std::sync::Arc<std::sync::Mutex<Vec<String>>> = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let dest_files_clone = dest_files.clone();

    // Spawn a thread to read output
    let reader_thread = std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            // Capture destination file path from yt-dlp output
            let trimmed = line.trim();
            if let Some(path) = trimmed.strip_prefix("[download] Destination: ") {
                let mut guard = dest_files_clone.lock().unwrap();
                guard.push(path.to_string());
            } else if let Some(path) = trimmed.strip_prefix("[Merger] Merging formats into \"") {
                let path = path.trim_end_matches('"');
                let mut guard = dest_files_clone.lock().unwrap();
                guard.push(path.to_string());
            } else if let Some(path) = trimmed.strip_prefix("[ExtractAudio] Destination: ") {
                let mut guard = dest_files_clone.lock().unwrap();
                guard.push(path.to_string());
            } else if let Some(path_and_rest) = trimmed.strip_prefix("[download] ") {
                if let Some(path) = path_and_rest.strip_suffix(" has already been downloaded") {
                    let mut guard = dest_files_clone.lock().unwrap();
                    guard.push(path.to_string());
                } else if let Some(path) = path_and_rest.strip_suffix(" has already been downloaded and merged") {
                    let mut guard = dest_files_clone.lock().unwrap();
                    guard.push(path.to_string());
                }
            }

            // Parse line and emit progress
            if let Some(mut progress) = parse_progress_line(&line) {
                progress.message = line.clone();
                let _ = app_handle_clone.emit("download-progress", progress);
            } else {
                let _ = app_handle_clone.emit("download-progress", ProgressPayload {
                    percentage: 0.0,
                    total_size: "".to_string(),
                    speed: "".to_string(),
                    eta: "".to_string(),
                    status: "info".to_string(),
                    message: line,
                });
            }
        }
    });

    // Wait for the process to finish
    let status = child.wait().map_err(|e| format!("Failed to wait for process: {}", e))?;

    {
        let mut active = ACTIVE_PID.lock().unwrap();
        *active = None;
    }

    // Wait for the stdout reader thread to finish processing all output
    let _ = reader_thread.join();

    if !status.success() {
        return Err("Download failed or cancelled.".to_string());
    }

    // Build result
    let mut all_files = dest_files.lock().unwrap().clone();
    all_files.retain(|f| std::path::Path::new(f).exists());
    all_files.sort();
    all_files.dedup();
    let file_path = all_files.last().cloned().unwrap_or_default();
    let playlist_files = all_files.clone();

    // Derive thumbnail path: same base stem, try common extensions
    let thumbnail_path = if !file_path.is_empty() {
        let p = std::path::Path::new(&file_path);
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        let dir = p.parent().and_then(|d| d.to_str()).unwrap_or("");
        let mut found = String::new();
        for ext in &["jpg", "jpeg", "png", "webp"] {
            let candidate = format!("{}/{}.{}", dir, stem, ext);
            if std::path::Path::new(&candidate).exists() {
                found = candidate;
                break;
            }
        }
        found
    } else {
        String::new()
    };

    // Derive title from filename
    let title = if !file_path.is_empty() {
        std::path::Path::new(&file_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Unknown")
            .to_string()
    } else {
        "Unknown".to_string()
    };

    // Derive site from URL
    let site = if url_str.contains("music.youtube.com") {
        "YouTube Music".to_string()
    } else if url_str.contains("youtube.com") || url_str.contains("youtu.be") {
        "YouTube".to_string()
    } else if url_str.contains("soundcloud.com") {
        "SoundCloud".to_string()
    } else if url_str.contains("vimeo.com") {
        "Vimeo".to_string()
    } else if url_str.contains("twitch.tv") {
        "Twitch".to_string()
    } else if url_str.contains("twitter.com") || url_str.contains("x.com") {
        "X (Twitter)".to_string()
    } else if url_str.contains("instagram.com") {
        "Instagram".to_string()
    } else {
        // Extract hostname
        url_str.split('/').nth(2).unwrap_or("Unknown").to_string()
    };

    Ok(DownloadResult { file_path, thumbnail_path, title, site, playlist_files })
}

#[tauri::command]
fn open_downloads_dir(app_handle: tauri::AppHandle) -> Result<(), String> {
    let download_dir = app_handle
        .path()
        .download_dir()
        .map_err(|e| format!("Failed to get download directory: {}", e))?;

    if cfg!(target_os = "windows") {
        std::process::Command::new("explorer")
            .arg(&download_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open")
            .arg(&download_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    } else {
        std::process::Command::new("xdg-open")
            .arg(&download_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

#[tauri::command]
fn open_tools_dir() -> Result<(), String> {
    let tools_dir = get_tools_dir();
    if cfg!(target_os = "windows") {
        std::process::Command::new("explorer")
            .arg(&tools_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open")
            .arg(&tools_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    } else {
        std::process::Command::new("xdg-open")
            .arg(&tools_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn close_app(window: tauri::WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
fn open_file(path: String) -> Result<(), String> {
    if cfg!(target_os = "windows") {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    } else {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_file_location(path: String) -> Result<(), String> {
    if path.is_empty() {
        return Err("No file path to open".to_string());
    }
    let p = std::path::Path::new(&path);
    let dir = p.parent().map(|d| d.to_string_lossy().to_string()).unwrap_or(path.clone());
    if cfg!(target_os = "windows") {
        // /select, must be a SINGLE argument with no space after the comma:
        //   explorer /select,"C:\path\to\file.mp4"
        // Splitting into two args ["/select,", &path] does NOT work on many Windows versions.
        let arg = format!("/select,\"{}\"", path.replace('\\', "\\\\"));
        std::process::Command::new("explorer")
            .arg(&arg)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {}", e))?;
    } else {
        std::process::Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
fn read_file_base64(path: String) -> Result<String, String> {
    use std::io::Read;
    let mut file = std::fs::File::open(&path).map_err(|e| format!("Cannot open file: {}", e))?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| format!("Cannot read file: {}", e))?;
    // Simple base64 encode
    Ok(base64_encode(&buf))
}

fn base64_encode(data: &[u8]) -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    let mut i = 0;
    while i < data.len() {
        let b0 = data[i] as u32;
        let b1 = if i + 1 < data.len() { data[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < data.len() { data[i + 2] as u32 } else { 0 };
        out.push(CHARS[((b0 >> 2) & 0x3F) as usize] as char);
        out.push(CHARS[(((b0 << 4) | (b1 >> 4)) & 0x3F) as usize] as char);
        out.push(if i + 1 < data.len() { CHARS[(((b1 << 2) | (b2 >> 6)) & 0x3F) as usize] as char } else { '=' });
        out.push(if i + 2 < data.len() { CHARS[(b2 & 0x3F) as usize] as char } else { '=' });
        i += 3;
    }
    out
}

#[tauri::command]
async fn open_browser_window(app_handle: tauri::AppHandle, url: String) -> Result<(), String> {
    if let Some(existing) = app_handle.get_webview_window("browser") {
        let _ = existing.close();
    }

    let browser_window = tauri::WebviewWindowBuilder::new(
        &app_handle,
        "browser",
        tauri::WebviewUrl::External(url.parse().map_err(|e| format!("Invalid URL: {}", e))?)
    )
    .title("LullabyDLP Browser")
    .inner_size(1024.0, 768.0)
    .decorations(true)
    .build()
    .map_err(|e| format!("Failed to build browser window: {}", e))?;

    let js_payload = r##"
        (function() {
            var lastSentUrl = '';

            function isVideoUrl(url) {
                return url.indexOf('watch?v=') !== -1 || url.indexOf('/shorts/') !== -1;
            }

            function sendUrl(url) {
                if (url === lastSentUrl) return;
                lastSentUrl = url;
                try {
                    window.__TAURI__.core.invoke('trigger_url_from_browser', { url: url });
                } catch(e) {}
            }

            function checkVideoPage() {
                var url = window.location.href;
                if (isVideoUrl(url)) {
                    sendUrl(url);
                }
            }

            // Detect URL changes (catches SPA navigation)
            var lastUrl = window.location.href;
            function pollUrl() {
                var curr = window.location.href;
                if (curr !== lastUrl) {
                    lastUrl = curr;
                    checkVideoPage();
                }
            }

            // Browser back/forward
            window.addEventListener('popstate', function() {
                setTimeout(checkVideoPage, 300);
            });

            // YT Music track changes — send new URL when player-bar updates
            function watchMusicPlayer() {
                var playerBar = document.querySelector('ytmusic-player-bar');
                if (playerBar) {
                    new MutationObserver(function() {
                        checkVideoPage();
                    }).observe(playerBar, { childList: true, subtree: true, characterData: true });
                } else {
                    setTimeout(watchMusicPlayer, 1000);
                }
            }

            checkVideoPage();
            watchMusicPlayer();
            setInterval(pollUrl, 1000);
        })();
    "##;
    
    let browser_window_clone = browser_window.clone();
    tauri::async_runtime::spawn(async move {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        let _ = browser_window_clone.eval(js_payload);
    });

    Ok(())
}

#[tauri::command]
fn trigger_url_from_browser(app_handle: tauri::AppHandle, url: String) {
    let _ = app_handle.emit("browser-download-url", url);
    if let Some(main_win) = app_handle.get_webview_window("main") {
        let _ = main_win.set_focus();
    }
}

fn clean_unc_path(path: &str) -> String {
    if let Some(stripped) = path.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        path.to_string()
    }
}

#[tauri::command]
fn read_dir(path: String) -> Result<DirInfo, String> {
    let target_path = if path.is_empty() {
        let home = if cfg!(target_os = "windows") {
            std::env::var("USERPROFILE").unwrap_or_default()
        } else {
            std::env::var("HOME").unwrap_or_default()
        };
        if home.is_empty() {
            std::path::PathBuf::from(".")
        } else {
            std::path::PathBuf::from(home)
        }
    } else {
        std::path::PathBuf::from(path)
    };

    let canonical_path = std::fs::canonicalize(&target_path)
        .unwrap_or(target_path.clone());

    let mut items = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&canonical_path) {
        for entry in entries.flatten() {
            let file_type = entry.file_type();
            let is_dir = file_type.map(|t| t.is_dir()).unwrap_or(false);
            let name = entry.file_name().to_string_lossy().to_string();
            let item_path = entry.path().to_string_lossy().to_string();
            
            if is_dir {
                items.push(FileItem {
                    name,
                    is_dir: true,
                    path: clean_unc_path(&item_path),
                });
            }
        }
    }

    items.sort_by_key(|a| a.name.to_lowercase());
    let parent_path = canonical_path.parent().map(|p| clean_unc_path(&p.to_string_lossy()));

    Ok(DirInfo {
        current_path: clean_unc_path(&canonical_path.to_string_lossy()),
        parent_path,
        items,
    })
}

#[tauri::command]
fn create_new_folder(parent: String, name: String) -> Result<String, String> {
    if name.trim().is_empty() {
        return Err("Folder name cannot be empty".to_string());
    }
    let mut path = std::path::PathBuf::from(parent);
    path.push(name.trim());
    
    std::fs::create_dir_all(&path).map_err(|e| format!("Failed to create folder: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn load_config(app_handle: tauri::AppHandle) -> std::collections::HashMap<String, String> {
    use tauri::Manager;
    let mut path = app_handle.path().local_data_dir().unwrap_or_else(|_| std::path::PathBuf::from("."));
    path.push("RPSoft");
    path.push("LullabyDLP");
    path.push("config.json");
    if let Ok(data) = std::fs::read_to_string(&path) {
        if let Ok(config) = serde_json::from_str(&data) {
            return config;
        }
    }
    std::collections::HashMap::new()
}

#[tauri::command]
fn save_config(app_handle: tauri::AppHandle, config: std::collections::HashMap<String, String>) -> Result<(), String> {
    use tauri::Manager;
    let mut path = app_handle.path().local_data_dir().map_err(|e| e.to_string())?;
    path.push("RPSoft");
    path.push("LullabyDLP");
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    path.push("config.json");
    
    let data = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    std::fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            check_ytdlp,
            check_ffmpeg,
            install_ytdlp,
            download_video,
            open_downloads_dir,
            open_tools_dir,
            get_tools_status,
            install_tool,
            read_dir,
            create_new_folder,
            load_config,
            save_config,
            cancel_download,
            close_app,
            open_browser_window,
            trigger_url_from_browser,
            open_file,
            open_file_location,
            read_file_base64
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
