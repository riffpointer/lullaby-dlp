const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const appStorage = {
  data: {},
  getItem(key) { return this.data[key] !== undefined ? String(this.data[key]) : null; },
  setItem(key, value) { this.data[key] = String(value); this.save(); },
  removeItem(key) { delete this.data[key]; this.save(); },
  async init() {
    try { this.data = await invoke("load_config"); } catch(e) {}
  },
  save() {
    invoke("save_config", { config: this.data }).catch(console.error);
  }
};


let downloadForm, urlInput, btnDownload;
let btnMoreOptions;
let progressContainer, progressBar;
let terminalContainer, terminalOutput;
let customFolderPickerModal;

// View states
let homeView, optionsView, manageToolsView, settingsView, updatesView;
let titlebarBack, breadcrumbList;
let currentView = "home";
let isNavigating = false;

// Config state
let customDir = "";
let customAudioDir = "";
let useSameDir = true;
let resolution = "best";
let downloadSubs = false;
let bypassGeo = false;
let embedThumbnail = false;
let embedMetadata = false;
let sponsorblockRemove = false;
let splitChapters = false;
let customArgs = "";
let audioFormat = "best";
let audioQuality = "0";
let keepVideo = false;
let preferFreeFormats = false;

// Download operation tracking state
let isDownloading = false;
let confirmExitModal, confirmStopModal, confirmResetModal, browserChoiceModal, downloadCompleteModal, errorModal, aboutModal;
let lastDownloadResult = null;

// Theme state
let themeMode = "dark";
let themeStyle = "bootstrap";

// New settings state
let concurrentDownloads = 1;
let speedLimit = "best";
let autoResume = false;
let checkUpdatesStartup = false;

// Custom folder picker state
let pickerPath = "";
let parentPath = null;
let pickerTarget = "video";

window.addEventListener("DOMContentLoaded", async () => {
  await appStorage.init();
  
  customDir = appStorage.getItem("lullaby_custom_dir") || "";
  customAudioDir = appStorage.getItem("lullaby_custom_audio_dir") || "";
  useSameDir = appStorage.getItem("lullaby_use_same_dir") !== "false";
  resolution = appStorage.getItem("lullaby_resolution") || "best";
  downloadSubs = appStorage.getItem("lullaby_download_subs") === "true";
  bypassGeo = appStorage.getItem("lullaby_bypass_geo") === "true";
  embedThumbnail = appStorage.getItem("lullaby_embed_thumbnail") === "true";
  embedMetadata = appStorage.getItem("lullaby_embed_metadata") === "true";
  sponsorblockRemove = appStorage.getItem("lullaby_sponsorblock_remove") === "true";
  splitChapters = appStorage.getItem("lullaby_split_chapters") === "true";
  customArgs = appStorage.getItem("lullaby_custom_args") || "";
  audioFormat = appStorage.getItem("lullaby_audio_format") || "best";
  audioQuality = appStorage.getItem("lullaby_audio_quality") || "0";
  keepVideo = appStorage.getItem("lullaby_keep_video") === "true";
  preferFreeFormats = appStorage.getItem("lullaby_prefer_free_formats") === "true";
  themeMode = appStorage.getItem("lullaby_theme_mode") || "dark";
  themeStyle = appStorage.getItem("lullaby_theme_style") || "bootstrap";
  concurrentDownloads = parseInt(appStorage.getItem("lullaby_concurrent_downloads")) || 1;
  speedLimit = appStorage.getItem("lullaby_speed_limit") || "best";
  autoResume = appStorage.getItem("lullaby_auto_resume") === "true";
  checkUpdatesStartup = appStorage.getItem("lullaby_check_updates_startup") === "true";

  // Bind custom titlebar controls
  let appWindow = null;
  try {
    if (window.__TAURI__) {
      appWindow = window.__TAURI__.window?.getCurrentWindow?.() || window.__TAURI__.getCurrentWindow?.();
    }
  } catch (err) {
    console.error("Failed to initialize Tauri window handle:", err);
  }

  // Initialize all modals
  confirmExitModal = new bootstrap.Modal(document.getElementById("confirmExitModal"));
  confirmStopModal = new bootstrap.Modal(document.getElementById("confirmStopModal"));
  confirmResetModal = new bootstrap.Modal(document.getElementById("confirmResetModal"));
  browserChoiceModal = new bootstrap.Modal(document.getElementById("browserChoiceModal"));
  downloadCompleteModal = new bootstrap.Modal(document.getElementById("downloadCompleteModal"));
  errorModal = new bootstrap.Modal(document.getElementById("errorModal"));
  aboutModal = new bootstrap.Modal(document.getElementById("aboutModal"));

  document.getElementById("btn-about").addEventListener("click", () => {
    aboutModal.show();
  });

  document.getElementById("about-github-link").addEventListener("click", (e) => {
    e.preventDefault();
    window.open("https://github.com/riffpointer/LullabyDLP", "_blank");
  });

  /** Show a Bootstrap dialog for any error, replacing browser alert() */
  window.showErrorModal = function(title, message) {
    document.getElementById("errorModalLabel").textContent = title;
    document.getElementById("error-modal-message").textContent = message;
    errorModal.show();
  };

  document.getElementById("btn-open-file").addEventListener("click", async () => {
    if (lastDownloadResult?.file_path) {
      try { await invoke("open_file", { path: lastDownloadResult.file_path }); } catch (e) { showErrorModal("Open File", String(e)); }
    }
  });

  document.getElementById("btn-open-file-location").addEventListener("click", async () => {
    if (lastDownloadResult?.file_path) {
      try { await invoke("open_file_location", { path: lastDownloadResult.file_path }); } catch (e) { showErrorModal("Open Location", String(e)); }
    }
  });

  document.getElementById("titlebar-close").addEventListener("click", () => {
    if (isDownloading) {
      confirmExitModal.show();
    } else {
      exitApp();
    }
  });

  document.getElementById("btn-confirm-exit").addEventListener("click", () => {
    confirmExitModal.hide();
    exitApp();
  });

  // (btnDownload stop-click listener registered below after element is assigned)

  document.getElementById("btn-confirm-stop").addEventListener("click", async () => {
    confirmStopModal.hide();
    try {
      await invoke("cancel_download");
    } catch (err) {
      showErrorModal("Cancel Download", String(err));
    }
  });

  // Browser button listeners
  document.getElementById("btn-open-browser").addEventListener("click", () => {
    browserChoiceModal.show();
  });

  document.getElementById("btn-browser-youtube").addEventListener("click", async () => {
    browserChoiceModal.hide();
    try {
      await invoke("open_browser_window", { url: "https://www.youtube.com" });
    } catch (err) {
      showErrorModal("Browser", String(err));
    }
  });

  document.getElementById("btn-browser-ytmusic").addEventListener("click", async () => {
    browserChoiceModal.hide();
    try {
      await invoke("open_browser_window", { url: "https://music.youtube.com" });
    } catch (err) {
      showErrorModal("Browser", String(err));
    }
  });

  // Listen for URLs sent from the browser window (auto-detect playback pages)
  // Only fills the input if it's empty — never auto-downloads.
  try {
    if (window.__TAURI__) {
      await listen("browser-download-url", (event) => {
        const url = event.payload;
        if (!urlInput.value.trim()) {
          urlInput.value = url;
          urlInput.focus();
        }
      });
    }
  } catch (err) {
    console.error("Failed to bind browser-download-url listener:", err);
  }

  // Check clipboard for YT / YT Music links when the window gains focus
  async function checkClipboardForUrl() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || urlInput.value.trim()) return;
      // Detect YouTube / YouTube Music / youtu.be / playlist links
      if (/(youtube\.com|music\.youtube\.com|youtu\.be)\//.test(text)) {
        urlInput.value = text;
        urlInput.focus();
      }
    } catch (_) {
      // Clipboard read not available (permission / secure context)
    }
  }

  window.addEventListener('focus', checkClipboardForUrl);
  // Also check when the page becomes visible (tab switch)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkClipboardForUrl();
  });
  // Initial check
  setTimeout(checkClipboardForUrl, 500);

  async function exitApp() {
    try {
      await invoke("close_app");
      return;
    } catch (err) {
      console.error("Failed to close app via backend command:", err);
    }
    try {
      if (appWindow) {
        await appWindow.close();
        return;
      }
    } catch (err) {
      console.error("Failed to close window via Tauri API:", err);
    }
    window.close(); // Fallback
  }


  // Programmatic titlebar drag handler
  document.getElementById("titlebar").addEventListener("mousedown", (e) => {
    if (!e.target.closest(".titlebar-controls") && !e.target.closest("#titlebar-back") && !e.target.closest(".breadcrumb-item a")) {
      if (appWindow && appWindow.startDragging) {
        appWindow.startDragging();
      }
    }
  });

  // Bind View panels, back button and breadcrumb
  homeView = document.getElementById("home-view");
  optionsView = document.getElementById("options-view");
  manageToolsView = document.getElementById("manage-tools-view");
  settingsView = document.getElementById("settings-view");
  updatesView = document.getElementById("updates-view");
  titlebarBack = document.getElementById("titlebar-back");
  breadcrumbList = document.getElementById("breadcrumb-list");

  // Bind elements
  downloadForm = document.getElementById("download-form");
  urlInput = document.getElementById("url-input");
  btnDownload = document.getElementById("btn-download");

  // Intercept button click — when downloading, act as Stop instead of Download
  btnDownload.addEventListener("click", (e) => {
    if (isDownloading) {
      e.preventDefault();
      confirmStopModal.show();
    }
  });
  btnMoreOptions = document.getElementById("btn-more-options");
  progressContainer = document.getElementById("progress-container");
  progressBar = document.getElementById("download-progress-bar");
  terminalContainer = document.getElementById("terminal-container");
  terminalOutput = document.getElementById("terminal-output");

  // Load saved format selection checked state
  const savedFormat = appStorage.getItem("lullaby_format_type");
  if (savedFormat === "audio") {
    document.getElementById("fmt-audio").checked = true;
  } else {
    document.getElementById("fmt-video").checked = true;
  }

  // Save format choice automatically on change
  document.querySelectorAll('input[name="format-type"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      appStorage.setItem("lullaby_format_type", e.target.value);
    });
  });

  // Restore last entered URL
  const savedUrl = appStorage.getItem("lullaby_last_url");
  if (savedUrl) urlInput.value = savedUrl;

  // Save URL on every keystroke
  urlInput.addEventListener("input", () => {
    appStorage.setItem("lullaby_last_url", urlInput.value);
  });

  // Strip tracking/metadata params on paste
  urlInput.addEventListener("paste", (e) => {
    e.preventDefault();
    const raw = (e.clipboardData || window.clipboardData).getData("text").trim();
    const cleaned = sanitizeUrl(raw);
    urlInput.value = cleaned;
    appStorage.setItem("lullaby_last_url", cleaned);
    // Flash green if anything was actually stripped
    if (cleaned !== raw) {
      urlInput.classList.add("url-cleaned-flash");
      urlInput.addEventListener("animationend", () => {
        urlInput.classList.remove("url-cleaned-flash");
      }, { once: true });
    }
  });

  // Initialize Bootstrap folder picker modal
  customFolderPickerModal = new bootstrap.Modal(document.getElementById("customFolderPickerModal"));

  // Navigate to Options View
  btnMoreOptions.addEventListener("click", () => {
    // Sync UI elements with current settings state
    document.getElementById("custom-dir-input").value = customDir;
    document.getElementById("custom-audio-dir-input").value = customAudioDir;
    document.getElementById("use-same-dir-check").checked = useSameDir;
    updateAudioDirDisabledState();
    document.getElementById("resolution-select").value = resolution;
    document.getElementById("download-subs-check").checked = downloadSubs;
    document.getElementById("bypass-geo-check").checked = bypassGeo;
    document.getElementById("embed-thumbnail-check").checked = embedThumbnail;
    document.getElementById("embed-metadata-check").checked = embedMetadata;
    document.getElementById("sponsorblock-check").checked = sponsorblockRemove;
    document.getElementById("split-chapters-check").checked = splitChapters;
    document.getElementById("custom-args-input").value = customArgs;
    document.getElementById("audio-format-select").value = audioFormat;
    document.getElementById("audio-quality-select").value = audioQuality;
    document.getElementById("keep-video-check").checked = keepVideo;
    document.getElementById("prefer-free-formats-check").checked = preferFreeFormats;
    
    showView("options", "forward");
  });

  // Save changes button inside Options View
  document.getElementById("btn-save-options").addEventListener("click", () => {
    saveOptionsData();
    showView("home", "backward");
  });

  // Reset options button — show confirmation dialog
  document.getElementById("btn-reset-options").addEventListener("click", () => {
    confirmResetModal.show();
  });

  // Confirm reset — reset all options to defaults
  document.getElementById("btn-confirm-reset").addEventListener("click", () => {
    resetAllOptions();
    confirmResetModal.hide();
  });

  // Navigate to Manage Tools View
  document.getElementById("btn-open-manage-tools").addEventListener("click", () => {
    updateManageToolsUI();
    showView("tools", "forward");
  });

  // Back button in Titlebar click handler (debounced)
  titlebarBack.addEventListener("click", () => {
    if (isNavigating) return;
    triggerBack();
  });

  // ESC key triggers back navigation
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && currentView !== "home" && !isNavigating) {
      // Don't trigger back if a modal is open
      const openModals = document.querySelectorAll('.modal.show');
      if (openModals.length > 0) return;
      e.preventDefault();
      triggerBack();
    }
  });

  function triggerBack() {
    if (currentView === "options") {
      saveOptionsData();
      showView("home", "backward");
    } else if (currentView === "tools") {
      showView("options", "backward");
    } else if (currentView === "settings") {
      showView("home", "backward");
    } else if (currentView === "updates") {
      showView("settings", "backward");
    }
  }

  // Choose custom directory button
  document.getElementById("btn-choose-dir").addEventListener("click", () => {
    pickerTarget = "video";
    loadFolderPicker(customDir);
    customFolderPickerModal.show();
  });

  // Choose custom audio directory button
  document.getElementById("btn-choose-audio-dir").addEventListener("click", () => {
    pickerTarget = "audio";
    loadFolderPicker(customAudioDir);
    customFolderPickerModal.show();
  });

  // Toggle audio directory when checkbox changes
  document.getElementById("use-same-dir-check").addEventListener("change", updateAudioDirDisabledState);

  // Sync audio directory input with video directory input if checkbox is checked
  document.getElementById("custom-dir-input").addEventListener("input", () => {
    if (document.getElementById("use-same-dir-check").checked) {
      document.getElementById("custom-audio-dir-input").value = document.getElementById("custom-dir-input").value;
    }
  });

  // Up navigator inside picker
  document.getElementById("btn-picker-up").addEventListener("click", () => {
    if (parentPath) {
      loadFolderPicker(parentPath);
    }
  });

  // New folder button inside picker
  document.getElementById("btn-picker-new-folder").addEventListener("click", async () => {
    const folderName = prompt("Enter new folder name:");
    if (folderName && folderName.trim()) {
      try {
        await invoke("create_new_folder", { parent: pickerPath, name: folderName });
        loadFolderPicker(pickerPath);
      } catch (err) {
        showErrorModal("New Folder", String(err));
      }
    }
  });

  // Confirm folder pick selection
  document.getElementById("btn-picker-confirm").addEventListener("click", () => {
    if (pickerTarget === "video") {
      document.getElementById("custom-dir-input").value = pickerPath;
      customDir = pickerPath;
      if (document.getElementById("use-same-dir-check").checked) {
        document.getElementById("custom-audio-dir-input").value = pickerPath;
        customAudioDir = pickerPath;
      }
    } else {
      document.getElementById("custom-audio-dir-input").value = pickerPath;
      customAudioDir = pickerPath;
    }
    customFolderPickerModal.hide();
  });

  // Open Tools Directory trigger
  document.getElementById("btn-open-tools-dir").addEventListener("click", async () => {
    try {
      await invoke("open_tools_dir");
    } catch (err) {
      showErrorModal("Tools Directory", String(err));
    }
  });

  // Load custom update URLs
  const ytdlpCustomUrlInput = document.getElementById("ytdlp-custom-url");
  const ffmpegCustomUrlInput = document.getElementById("ffmpeg-custom-url");
  const denoCustomUrlInput = document.getElementById("deno-custom-url");

  ytdlpCustomUrlInput.value = appStorage.getItem("lullaby_ytdlp_custom_url") || "";
  ffmpegCustomUrlInput.value = appStorage.getItem("lullaby_ffmpeg_custom_url") || "";
  denoCustomUrlInput.value = appStorage.getItem("lullaby_deno_custom_url") || "";

  ytdlpCustomUrlInput.addEventListener("input", (e) => {
    appStorage.setItem("lullaby_ytdlp_custom_url", e.target.value.trim());
  });
  ffmpegCustomUrlInput.addEventListener("input", (e) => {
    appStorage.setItem("lullaby_ffmpeg_custom_url", e.target.value.trim());
  });
  denoCustomUrlInput.addEventListener("input", (e) => {
    appStorage.setItem("lullaby_deno_custom_url", e.target.value.trim());
  });

  // Installer triggers for all tools inside Manage Tools dialog
  setupToolInstallers();

  // Verify and auto install yt-dlp dependencies
  await ensureDependencies();

  // Initialize breadcrumb navigation with initial state
  renderBreadcrumb("home", "forward");

  // Initialize Material 3 ripple effects on all buttons
  initRippleEffects();

  // Initialize Material 2 style dropdown menus
  initMD2Dropdowns();

  // Apply saved theme preferences
  applyThemeMode(themeMode);
  applyThemeStyle(themeStyle);

  // Settings gear button — navigate to settings view
  document.getElementById("btn-open-settings").addEventListener("click", () => {
    // Sync radio buttons and controls with current state
    document.querySelector(`input[name="theme-mode"][value="${themeMode}"]`).checked = true;
    document.querySelector(`input[name="theme-style"][value="${themeStyle}"]`).checked = true;
    
    document.getElementById("concurrent-downloads-select").value = concurrentDownloads;
    document.getElementById("speed-limit-select").value = speedLimit;
    
    // Sync MD2 dropdown selections
    document.getElementById("concurrent-downloads-select").dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById("speed-limit-select").dispatchEvent(new Event('change', { bubbles: true }));

    document.getElementById("auto-resume-check").checked = autoResume;
    document.getElementById("check-updates-startup-check").checked = checkUpdatesStartup;

    showView("settings", "forward");
  });

  // Theme mode radio change handler
  document.querySelectorAll('input[name="theme-mode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      themeMode = e.target.value;
      appStorage.setItem("lullaby_theme_mode", themeMode);
      applyThemeMode(themeMode);
    });
  });

  // Theme style radio change handler
  document.querySelectorAll('input[name="theme-style"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      themeStyle = e.target.value;
      appStorage.setItem("lullaby_theme_style", themeStyle);
      applyThemeStyle(themeStyle);
    });
  });

  // Bind and save new settings
  document.getElementById("concurrent-downloads-select").addEventListener("change", (e) => {
    concurrentDownloads = parseInt(e.target.value);
    appStorage.setItem("lullaby_concurrent_downloads", concurrentDownloads);
  });

  document.getElementById("speed-limit-select").addEventListener("change", (e) => {
    speedLimit = e.target.value;
    appStorage.setItem("lullaby_speed_limit", speedLimit);
  });

  document.getElementById("auto-resume-check").addEventListener("change", (e) => {
    autoResume = e.target.checked;
    appStorage.setItem("lullaby_auto_resume", autoResume);
  });

  document.getElementById("check-updates-startup-check").addEventListener("change", (e) => {
    checkUpdatesStartup = e.target.checked;
    appStorage.setItem("lullaby_check_updates_startup", checkUpdatesStartup);
  });

  // App Updates flow setup
  let updateInterval = null;

  function resetUpdateStages() {
    document.getElementById("update-stage-checking").classList.remove("d-none");
    document.getElementById("update-stage-available").classList.add("d-none");
    document.getElementById("update-stage-progress").classList.add("d-none");
    document.getElementById("update-stage-success").classList.add("d-none");
    
    // reset progress bar
    const pbar = document.getElementById("update-progress-bar");
    pbar.style.width = "0%";
    pbar.classList.add("progress-bar-striped", "progress-bar-animated");
    pbar.classList.remove("bg-success");
    document.getElementById("update-progress-percent").textContent = "0%";
    document.getElementById("update-progress-label").textContent = "Downloading update...";
  }

  document.getElementById("btn-check-app-updates").addEventListener("click", () => {
    resetUpdateStages();
    showView("updates", "forward");
    
    // Simulate checking
    setTimeout(() => {
      if (currentView === "updates") {
        document.getElementById("update-stage-checking").classList.add("d-none");
        document.getElementById("update-stage-available").classList.remove("d-none");
      }
    }, 1500);
  });

  document.getElementById("btn-start-update").addEventListener("click", () => {
    document.getElementById("update-stage-available").classList.add("d-none");
    document.getElementById("update-stage-progress").classList.remove("d-none");
    
    let progress = 0;
    const pbar = document.getElementById("update-progress-bar");
    const ppercent = document.getElementById("update-progress-percent");
    const plabel = document.getElementById("update-progress-label");
    
    if (updateInterval) clearInterval(updateInterval);
    updateInterval = setInterval(() => {
      progress += Math.floor(Math.random() * 12) + 5; // increment 5-16%
      if (progress >= 100) {
        progress = 100;
        clearInterval(updateInterval);
        updateInterval = null;
        
        pbar.style.width = "100%";
        ppercent.textContent = "100%";
        plabel.textContent = "Installing update...";
        
        setTimeout(() => {
          if (currentView === "updates") {
            document.getElementById("update-stage-progress").classList.add("d-none");
            document.getElementById("update-stage-success").classList.remove("d-none");
          }
        }, 1200);
      } else {
        pbar.style.width = progress + "%";
        ppercent.textContent = progress + "%";
      }
    }, 200);
  });

  document.getElementById("btn-relaunch-app").addEventListener("click", () => {
    alert("Relaunching LullabyDLP to complete update...");
    window.location.reload();
  });

  // Initialize hero title character reveal
  initHeroTitleAnimation();

  // Restore last view — navigate silently without slide animation
  const savedView = appStorage.getItem("lullaby_last_view");
  if (savedView && savedView !== "home") {
    // Determine correct direction based on view hierarchy
    const viewOrder = ["home", "options", "tools", "settings", "updates"];
    const dir = viewOrder.indexOf(savedView) >= 0 ? "forward" : "forward";
    showView(savedView, dir);
  }

  // Handle URL form submission (starts download immediately)
  downloadForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    await triggerDownload();
  });

  // Show window now that all bindings are ready — prevents white flash
  try {
    if (appWindow && appWindow.show) {
      await appWindow.show();
    }
  } catch (err) {
    console.error("Failed to show window:", err);
  }
});

function updateAudioDirDisabledState() {
  const useSame = document.getElementById("use-same-dir-check").checked;
  const audioInput = document.getElementById("custom-audio-dir-input");
  const audioBtn = document.getElementById("btn-choose-audio-dir");
  if (useSame) {
    audioInput.disabled = true;
    audioBtn.disabled = true;
    audioInput.value = document.getElementById("custom-dir-input").value;
  } else {
    audioInput.disabled = false;
    audioBtn.disabled = false;
    audioInput.value = customAudioDir;
  }
}

function saveOptionsData() {
  // Save UI elements state to settings variables
  customDir = document.getElementById("custom-dir-input").value.trim();
  customAudioDir = document.getElementById("custom-audio-dir-input").value.trim();
  useSameDir = document.getElementById("use-same-dir-check").checked;
  resolution = document.getElementById("resolution-select").value;
  downloadSubs = document.getElementById("download-subs-check").checked;
  bypassGeo = document.getElementById("bypass-geo-check").checked;
  embedThumbnail = document.getElementById("embed-thumbnail-check").checked;
  embedMetadata = document.getElementById("embed-metadata-check").checked;
  sponsorblockRemove = document.getElementById("sponsorblock-check").checked;
  splitChapters = document.getElementById("split-chapters-check").checked;
  customArgs = document.getElementById("custom-args-input").value.trim();
  audioFormat = document.getElementById("audio-format-select").value;
  audioQuality = document.getElementById("audio-quality-select").value;
  keepVideo = document.getElementById("keep-video-check").checked;
  preferFreeFormats = document.getElementById("prefer-free-formats-check").checked;

  // Persist variables in LocalStorage
  appStorage.setItem("lullaby_custom_dir", customDir);
  appStorage.setItem("lullaby_custom_audio_dir", customAudioDir);
  appStorage.setItem("lullaby_use_same_dir", useSameDir);
  appStorage.setItem("lullaby_resolution", resolution);
  appStorage.setItem("lullaby_download_subs", downloadSubs);
  appStorage.setItem("lullaby_bypass_geo", bypassGeo);
  appStorage.setItem("lullaby_embed_thumbnail", embedThumbnail);
  appStorage.setItem("lullaby_embed_metadata", embedMetadata);
  appStorage.setItem("lullaby_sponsorblock_remove", sponsorblockRemove);
  appStorage.setItem("lullaby_split_chapters", splitChapters);
  appStorage.setItem("lullaby_custom_args", customArgs);
  appStorage.setItem("lullaby_audio_format", audioFormat);
  appStorage.setItem("lullaby_audio_quality", audioQuality);
  appStorage.setItem("lullaby_keep_video", keepVideo);
  appStorage.setItem("lullaby_prefer_free_formats", preferFreeFormats);
}

function resetAllOptions() {
  // Default values
  const defaults = {
    customDir: "",
    customAudioDir: "",
    useSameDir: true,
    resolution: "best",
    downloadSubs: false,
    bypassGeo: false,
    embedThumbnail: false,
    embedMetadata: false,
    sponsorblockRemove: false,
    splitChapters: false,
    customArgs: "",
    audioFormat: "best",
    audioQuality: "0",
    keepVideo: false,
    preferFreeFormats: false
  };

  // Reset in-memory variables
  customDir = defaults.customDir;
  customAudioDir = defaults.customAudioDir;
  useSameDir = defaults.useSameDir;
  resolution = defaults.resolution;
  downloadSubs = defaults.downloadSubs;
  bypassGeo = defaults.bypassGeo;
  embedThumbnail = defaults.embedThumbnail;
  embedMetadata = defaults.embedMetadata;
  sponsorblockRemove = defaults.sponsorblockRemove;
  splitChapters = defaults.splitChapters;
  customArgs = defaults.customArgs;
  audioFormat = defaults.audioFormat;
  audioQuality = defaults.audioQuality;
  keepVideo = defaults.keepVideo;
  preferFreeFormats = defaults.preferFreeFormats;

  // Reset UI elements
  document.getElementById("custom-dir-input").value = defaults.customDir;
  document.getElementById("custom-audio-dir-input").value = defaults.customAudioDir;
  document.getElementById("use-same-dir-check").checked = defaults.useSameDir;
  updateAudioDirDisabledState();
  document.getElementById("resolution-select").value = defaults.resolution;
  document.getElementById("download-subs-check").checked = defaults.downloadSubs;
  document.getElementById("bypass-geo-check").checked = defaults.bypassGeo;
  document.getElementById("embed-thumbnail-check").checked = defaults.embedThumbnail;
  document.getElementById("embed-metadata-check").checked = defaults.embedMetadata;
  document.getElementById("sponsorblock-check").checked = defaults.sponsorblockRemove;
  document.getElementById("split-chapters-check").checked = defaults.splitChapters;
  document.getElementById("custom-args-input").value = defaults.customArgs;
  document.getElementById("audio-format-select").value = defaults.audioFormat;
  document.getElementById("audio-quality-select").value = defaults.audioQuality;
  document.getElementById("keep-video-check").checked = defaults.keepVideo;
  document.getElementById("prefer-free-formats-check").checked = defaults.preferFreeFormats;

  // Reset format type to Video
  document.getElementById("fmt-video").checked = true;

  // Clear custom install URLs
  document.getElementById("ytdlp-custom-url").value = "";
  document.getElementById("ffmpeg-custom-url").value = "";
  document.getElementById("deno-custom-url").value = "";

  // Clear all appStorage keys (except tool install URLs cleared below)
  appStorage.removeItem("lullaby_custom_dir");
  appStorage.removeItem("lullaby_custom_audio_dir");
  appStorage.removeItem("lullaby_use_same_dir");
  appStorage.removeItem("lullaby_resolution");
  appStorage.removeItem("lullaby_download_subs");
  appStorage.removeItem("lullaby_bypass_geo");
  appStorage.removeItem("lullaby_embed_thumbnail");
  appStorage.removeItem("lullaby_embed_metadata");
  appStorage.removeItem("lullaby_sponsorblock_remove");
  appStorage.removeItem("lullaby_split_chapters");
  appStorage.removeItem("lullaby_custom_args");
  appStorage.removeItem("lullaby_audio_format");
  appStorage.removeItem("lullaby_audio_quality");
  appStorage.removeItem("lullaby_keep_video");
  appStorage.removeItem("lullaby_prefer_free_formats");
  appStorage.removeItem("lullaby_format_type");
  appStorage.removeItem("lullaby_ytdlp_custom_url");
  appStorage.removeItem("lullaby_ffmpeg_custom_url");
  appStorage.removeItem("lullaby_deno_custom_url");

  // Reset new settings state
  concurrentDownloads = 1;
  speedLimit = "best";
  autoResume = false;
  checkUpdatesStartup = false;

  // Reset new settings UI elements
  document.getElementById("concurrent-downloads-select").value = "1";
  document.getElementById("speed-limit-select").value = "best";
  document.getElementById("auto-resume-check").checked = false;
  document.getElementById("check-updates-startup-check").checked = false;

  // Sync new MD2 dropdown wrappers
  document.getElementById("concurrent-downloads-select").dispatchEvent(new Event('change', { bubbles: true }));
  document.getElementById("speed-limit-select").dispatchEvent(new Event('change', { bubbles: true }));

  appStorage.removeItem("lullaby_concurrent_downloads");
  appStorage.removeItem("lullaby_speed_limit");
  appStorage.removeItem("lullaby_auto_resume");
  appStorage.removeItem("lullaby_check_updates_startup");
}

const BREADCRUMB_TRAILS = {
  home: [
    { id: null, label: "LullabyDLP" }
  ],
  options: [
    { id: "home", label: "LullabyDLP" },
    { id: null, label: "yt-dlp options" }
  ],
  tools: [
    { id: "home", label: "LullabyDLP" },
    { id: "options", label: "yt-dlp options" },
    { id: null, label: "Manage Tools" }
  ],
  settings: [
    { id: "home", label: "LullabyDLP" },
    { id: null, label: "Settings" }
  ],
  updates: [
    { id: "home", label: "LullabyDLP" },
    { id: "settings", label: "Settings" },
    { id: null, label: "Check for Updates" }
  ]
};

function createBreadcrumbLink(item) {
  const link = document.createElement("a");
  link.href = "#";
  link.className = "breadcrumb-link";
  link.textContent = item.label;
  link.addEventListener("click", (e) => {
    e.preventDefault();
    if (item.id === "home") {
      if (currentView === "options" || currentView === "tools") {
        saveOptionsData();
        showView("home", "backward");
      } else if (currentView === "settings" || currentView === "updates") {
        showView("home", "backward");
      }
    } else if (item.id === "options" && currentView === "tools") {
      showView("options", "backward");
    } else if (item.id === "settings" && currentView === "updates") {
      showView("settings", "backward");
    }
  });
  return link;
}

function renderBreadcrumb(viewId, direction) {
  const trail = BREADCRUMB_TRAILS[viewId] || BREADCRUMB_TRAILS.home;
  const existingItems = breadcrumbList.querySelectorAll('.breadcrumb-item');
  const existingCount = existingItems.length;

  if (direction === 'forward' && trail.length > existingCount) {
    // Forward: append only the new last item with slide-in animation
    // Update the previously-last item's active state (if it was marked active)
    if (existingCount > 0) {
      const prevLast = existingItems[existingCount - 1];
      prevLast.classList.remove('active');
    }

    for (let i = existingCount; i < trail.length; i++) {
      if (i > 0) {
        const chevron = document.createElement("i");
        chevron.className = "bi bi-chevron-right breadcrumb-chevron";
        breadcrumbList.appendChild(chevron);
      }

      const li = document.createElement("li");
      li.className = "breadcrumb-item" + (i === trail.length - 1 ? " active" : "");

      if (trail[i].id !== null) {
        li.appendChild(createBreadcrumbLink(trail[i]));
      } else {
        li.textContent = trail[i].label;
      }

      breadcrumbList.appendChild(li);

      // Animate the new item sliding in from the right
      li.style.opacity = '0';
      requestAnimationFrame(() => {
        li.style.animation = 'crumbSlideInLeft 0.25s cubic-bezier(.17,-0.06,0,.99) forwards';
        li.style.opacity = '1';
      });
    }
  } else if (direction === 'backward' && trail.length < existingCount) {
    // Backward: collect all items to remove, animate them, then clean up
    const itemsToRemove = existingCount - trail.length;
    const toRemove = [];

    for (let i = 0; i < itemsToRemove; i++) {
      const allItems = breadcrumbList.querySelectorAll('.breadcrumb-item');
      const lastItem = allItems[allItems.length - 1];
      const prevChevron = lastItem.previousElementSibling?.classList.contains('breadcrumb-chevron')
        ? lastItem.previousElementSibling : null;
      toRemove.push({ item: lastItem, chevron: prevChevron });
    }

    // Animate all items to be removed
    toRemove.forEach(({ item }) => {
      item.style.animation = 'crumbSlideOutLeft 0.2s cubic-bezier(.17,-0.06,0,.99) forwards';
    });

    // Single animationend handler on the last-to-remove item
    const lastToRemove = toRemove[toRemove.length - 1].item;
    lastToRemove.addEventListener('animationend', () => {
      toRemove.forEach(({ item, chevron }) => {
        if (chevron) chevron.remove();
        item.remove();
      });
      const remaining = breadcrumbList.querySelectorAll('.breadcrumb-item');
      if (remaining.length > 0) {
        remaining[remaining.length - 1].classList.add('active');
      }
    }, { once: true });
  } else if (existingCount === 0) {
    // Initial: render without animation
    trail.forEach((item, i) => {
      if (i > 0) {
        const chevron = document.createElement("i");
        chevron.className = "bi bi-chevron-right breadcrumb-chevron";
        breadcrumbList.appendChild(chevron);
      }
      const li = document.createElement("li");
      li.className = "breadcrumb-item" + (item.id === null ? " active" : "");
      if (item.id !== null) {
        li.appendChild(createBreadcrumbLink(item));
      } else {
        li.textContent = item.label;
      }
      breadcrumbList.appendChild(li);
    });
  }
}

function showView(targetViewId, direction) {
  isNavigating = true;

  const views = {
    home: { el: homeView, title: "LullabyDLP" },
    options: { el: optionsView, title: "yt-dlp options" },
    tools: { el: manageToolsView, title: "Manage Tools" },
    settings: { el: settingsView, title: "Settings" },
    updates: { el: updatesView, title: "Check for Updates" }
  };

  const fromViewKey = currentView;
  const toViewKey = targetViewId;
  
  const fromViewObj = views[fromViewKey];
  const toViewObj = views[toViewKey];

  // Update breadcrumb navigation
  renderBreadcrumb(targetViewId, direction);

  // Show/hide back button with slide animation
  const backWrapper = document.getElementById("titlebar-back-wrapper");
  if (targetViewId === "home") {
    backWrapper.style.width = "0px";
    backWrapper.style.marginRight = "0px";
    titlebarBack.style.opacity = "0";
    titlebarBack.style.pointerEvents = "none";
  } else {
    backWrapper.style.width = "65px";
    backWrapper.style.marginRight = "4px";
    titlebarBack.style.opacity = "1";
    titlebarBack.style.pointerEvents = "auto";
  }

  currentView = targetViewId;
  appStorage.setItem("lullaby_last_view", targetViewId);

  // Animate slide-fade transitions
  const fromEl = fromViewObj.el;
  const toEl = toViewObj.el;

  toEl.classList.remove("d-none");
  toEl.classList.remove("active", "exit-left", "enter-right", "exit-right", "enter-left");

  if (direction === "forward") {
    toEl.classList.add("enter-right");
    
    toEl.offsetHeight; // force reflow
    
    fromEl.classList.remove("active");
    fromEl.classList.add("exit-left");
    
    toEl.classList.remove("enter-right");
    toEl.classList.add("active");
  } else {
    toEl.classList.add("enter-left");
    
    toEl.offsetHeight; // force reflow
    
    fromEl.classList.remove("active");
    fromEl.classList.add("exit-right");
    
    toEl.classList.remove("enter-left");
    toEl.classList.add("active");
  }

  setTimeout(() => {
    if (currentView !== fromViewKey) {
      fromEl.classList.add("d-none");
      fromEl.classList.remove("exit-left", "exit-right");
    }
    isNavigating = false;
  }, 350);
}

async function loadFolderPicker(path) {
  const pickerCurrentPath = document.getElementById("picker-current-path");
  const pickerFolderList = document.getElementById("picker-folder-list");
  const btnPickerUp = document.getElementById("btn-picker-up");

  pickerFolderList.innerHTML = `
      <div class="p-3 h-100 flex-fill d-flex flex-column justify-content-center text-center text-secondary small delayed-loader">
        <i class="bi bi-star d-block mb-2" style="font-size: 5rem;"></i>
        <span>Loading directories...</span>
      </div>
  `;

  try {
    const dirInfo = await invoke("read_dir", { path });
    pickerPath = dirInfo.current_path;
    parentPath = dirInfo.parent_path;

    pickerCurrentPath.value = pickerPath;
    btnPickerUp.disabled = !parentPath;

    pickerFolderList.innerHTML = "";
    if (dirInfo.items.length === 0) {
      pickerFolderList.innerHTML = `
        <div class="p-4 h-100 flex-fill d-flex flex-column justify-content-center text-center text-secondary">
          <i class="bi bi-folder d-block" style="font-size: 4rem;"></i>
          <span class="small">It's empty here!</span>
        </div>
      `;
      return;
    }

    dirInfo.items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "list-group-item list-group-item-action py-1 text-start border-0 rounded mb-1 text-truncate flex-shrink-0";
      btn.innerHTML = `<i class="bi bi-folder-fill text-warning me-2"></i>${item.name}`;
      btn.addEventListener("click", () => loadFolderPicker(item.path));
      pickerFolderList.appendChild(btn);
    });
  } catch (err) {
    console.error(err);
    pickerFolderList.innerHTML = `<div class="p-3 text-center text-danger small">Error reading path: ${err}</div>`;
  }
}


function setupToolInstallers() {
  // yt-dlp
  const btnUpdateYtdlp = document.getElementById("btn-update-ytdlp");
  btnUpdateYtdlp.addEventListener("click", async () => {
    const orig = btnUpdateYtdlp.textContent.trim();
    btnUpdateYtdlp.disabled = true;

    const unlisten = await listen("install-progress", (event) => {
      const p = event.payload;
      const pct = Math.round(p.percentage);
      btnUpdateYtdlp.style.setProperty('--btn-progress', `${pct}%`);
      btnUpdateYtdlp.classList.add('btn-progress-active');
      const msg = p.message.length > 42 ? p.message.slice(0, 42) + '\u2026' : p.message;
      btnUpdateYtdlp.textContent = `${pct}% \u2014 ${msg}`;
    });

    try {
      const customUrlVal = document.getElementById("ytdlp-custom-url").value.trim() || null;
      await invoke("install_tool", { name: "ytdlp", customUrl: customUrlVal });
      await updateManageToolsUI();
      btnUpdateYtdlp.textContent = '\u2713 Done';
    } catch (err) {
      btnUpdateYtdlp.textContent = `\u2717 Failed`;
      showErrorModal('yt-dlp', String(err));
    } finally {
      unlisten();
      btnUpdateYtdlp.disabled = false;
      btnUpdateYtdlp.style.removeProperty('--btn-progress');
      btnUpdateYtdlp.classList.remove('btn-progress-active');
      setTimeout(() => { btnUpdateYtdlp.textContent = orig; }, 2500);
    }
  });

  // FFmpeg
  const btnUpdateFfmpeg = document.getElementById("btn-update-ffmpeg");
  btnUpdateFfmpeg.addEventListener("click", async () => {
    const orig = btnUpdateFfmpeg.textContent.trim();
    btnUpdateFfmpeg.disabled = true;

    const unlisten = await listen("install-progress", (event) => {
      const p = event.payload;
      const pct = Math.round(p.percentage);
      btnUpdateFfmpeg.style.setProperty('--btn-progress', `${pct}%`);
      btnUpdateFfmpeg.classList.add('btn-progress-active');
      const msg = p.message.length > 42 ? p.message.slice(0, 42) + '\u2026' : p.message;
      btnUpdateFfmpeg.textContent = `${pct}% \u2014 ${msg}`;
    });

    try {
      const customUrlVal = document.getElementById("ffmpeg-custom-url").value.trim() || null;
      await invoke("install_tool", { name: "ffmpeg", customUrl: customUrlVal });
      await updateManageToolsUI();
      btnUpdateFfmpeg.textContent = '\u2713 Done';
    } catch (err) {
      btnUpdateFfmpeg.textContent = `\u2717 Failed`;
      showErrorModal('FFmpeg', String(err));
    } finally {
      unlisten();
      btnUpdateFfmpeg.disabled = false;
      btnUpdateFfmpeg.style.removeProperty('--btn-progress');
      btnUpdateFfmpeg.classList.remove('btn-progress-active');
      setTimeout(() => { btnUpdateFfmpeg.textContent = orig; }, 2500);
    }
  });

  // Deno
  const btnUpdateDeno = document.getElementById("btn-update-deno");
  btnUpdateDeno.addEventListener("click", async () => {
    const orig = btnUpdateDeno.textContent.trim();
    btnUpdateDeno.disabled = true;

    const unlisten = await listen("install-progress", (event) => {
      const p = event.payload;
      const pct = Math.round(p.percentage);
      btnUpdateDeno.style.setProperty('--btn-progress', `${pct}%`);
      btnUpdateDeno.classList.add('btn-progress-active');
      const msg = p.message.length > 42 ? p.message.slice(0, 42) + '\u2026' : p.message;
      btnUpdateDeno.textContent = `${pct}% \u2014 ${msg}`;
    });

    try {
      const customUrlVal = document.getElementById("deno-custom-url").value.trim() || null;
      await invoke("install_tool", { name: "deno", customUrl: customUrlVal });
      await updateManageToolsUI();
      btnUpdateDeno.textContent = '\u2713 Done';
    } catch (err) {
      btnUpdateDeno.textContent = `\u2717 Failed`;
      showErrorModal('Deno', String(err));
    } finally {
      unlisten();
      btnUpdateDeno.disabled = false;
      btnUpdateDeno.style.removeProperty('--btn-progress');
      btnUpdateDeno.classList.remove('btn-progress-active');
      setTimeout(() => { btnUpdateDeno.textContent = orig; }, 2500);
    }
  });
}

// Update the badges/statuses/paths inside the Manage Tools Dialog
async function updateManageToolsUI() {
  const ytdlpBadge = document.getElementById("manage-ytdlp-badge");
  const ytdlpPathText = document.getElementById("manage-ytdlp-path");
  const btnUpdateYtdlp = document.getElementById("btn-update-ytdlp");

  const ffmpegBadge = document.getElementById("manage-ffmpeg-badge");
  const ffmpegPathText = document.getElementById("manage-ffmpeg-path");
  const btnUpdateFfmpeg = document.getElementById("btn-update-ffmpeg");

  const denoBadge = document.getElementById("manage-deno-badge");
  const denoPathText = document.getElementById("manage-deno-path");
  const btnUpdateDeno = document.getElementById("btn-update-deno");

  try {
    const status = await invoke("get_tools_status");
    
    // yt-dlp
    if (status.ytdlp.installed) {
      ytdlpBadge.className = "badge bg-success";
      ytdlpBadge.textContent = "Installed";
      btnUpdateYtdlp.textContent = "Update yt-dlp";
    } else {
      ytdlpBadge.className = "badge bg-danger";
      ytdlpBadge.textContent = "Missing";
      btnUpdateYtdlp.textContent = "Install yt-dlp";
    }
    ytdlpPathText.textContent = `Path: ${status.ytdlp.path}`;

    // FFmpeg
    if (status.ffmpeg.installed) {
      ffmpegBadge.className = "badge bg-success";
      ffmpegBadge.textContent = "Installed";
      btnUpdateFfmpeg.textContent = "Update FFmpeg";
    } else {
      ffmpegBadge.className = "badge bg-danger";
      ffmpegBadge.textContent = "Missing";
      btnUpdateFfmpeg.textContent = "Install FFmpeg";
    }
    ffmpegPathText.textContent = `Path: ${status.ffmpeg.path}`;

    // Deno
    if (status.deno.installed) {
      denoBadge.className = "badge bg-success";
      denoBadge.textContent = "Installed";
      btnUpdateDeno.textContent = "Update Deno";
    } else {
      denoBadge.className = "badge bg-danger";
      denoBadge.textContent = "Missing";
      btnUpdateDeno.textContent = "Install Deno";
    }
    denoPathText.textContent = `Path: ${status.deno.path}`;

  } catch (err) {
    console.error(err);
  }
}

async function ensureDependencies() {
  try {
    const installed = await invoke("check_ytdlp");
    if (!installed) {
      setUIBusy(true, "Installing yt-dlp...");
      await invoke("install_tool", { name: "ytdlp" });
    }
  } catch (err) {
    showErrorModal("Dependency Error", String(err));
  } finally {
    setUIBusy(false, "Download");
  }
}

/* ---- Morphing Transition Helpers ---- */

const MORPH_DURATION = 280; // ms

/* ---- URL Sanitiser ---- */

/**
 * Strips well-known tracking and metadata query parameters from a URL.
 * Preserves all parameters that are essential for content identification.
 * Returns the original string unchanged if it can't be parsed as a URL.
 */
function sanitizeUrl(raw) {
  // Tracking params to always strip (case-insensitive match)
  const BLOCKED = new Set([
    // UTM (universal)
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "utm_id", "utm_referrer", "utm_reader", "utm_name", "utm_social",
    "utm_social-type",
    // Google
    "gclid", "gclsrc", "dclid", "gbraid", "wbraid", "_ga", "ga_source",
    "ga_medium", "ga_term", "ga_content", "ga_campaign", "ga_place",
    // Facebook / Meta
    "fbclid", "fb_action_ids", "fb_action_types", "fb_source", "fb_ref",
    "fb_medium", "fbid",
    // Microsoft
    "msclkid",
    // Twitter / X
    "ref_src", "ref_url", "twclid",
    // YouTube tracking (NOT v, t, list, start, end, index, loop, controls etc.)
    "si", "feature", "pp", "enablejsapi", "origin", "widgetid",
    // TikTok
    "_r", "share_app_id", "share_link_id", "tt_from", "tt_medium",
    "tt_campaign", "checksum",
    // Instagram
    "igshid", "igsh",
    // Amazon
    "tag", "linkcode", "linkid", "camp", "creative", "creativeasin",
    "pd_rd_r", "pd_rd_w", "pd_rd_wg", "pf_rd_i", "pf_rd_m", "pf_rd_p",
    "pf_rd_r", "pf_rd_s", "pf_rd_t", "psc",
    // Mailchimp
    "mc_eid", "mc_cid",
    // HubSpot
    "hsctatracking", "_hsenc", "_hsmi", "hsmi", "hsctatrack",
    // Yandex
    "yclid", "ymclid",
    // Pinterest
    "source_app",
    // Misc
    "ref", "referrer", "source", "via", "origin_referrer", "correlator",
    "icid", "ncid", "cid", "sc_campaign", "sc_channel", "sc_content",
    "sc_medium", "sc_outcome", "sc_geo", "sc_country",
  ]);

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    // Not a valid URL — return as-is
    return raw;
  }

  const before = parsed.search;
  const keep = new URLSearchParams();

  for (const [key, value] of parsed.searchParams.entries()) {
    if (!BLOCKED.has(key.toLowerCase())) {
      keep.append(key, value);
    }
  }

  parsed.search = keep.toString();

  // Strip empty fragment (#) that some sites append as tracking
  if (parsed.hash === "#" || parsed.hash === "#!") {
    parsed.hash = "";
  }

  const result = parsed.toString();
  // Trim trailing ? if all params were removed
  return result.replace(/\?$/, "");
}



async function triggerDownload() {
  const url = urlInput.value.trim();
  if (!url) return;

  const formatType = document.querySelector('input[name="format-type"]:checked').value;

  isDownloading = true;
  setUIBusy(true);

  // Refs
  const heading = document.querySelector('#home-view h1');
  const subtitle = document.querySelector('#home-view p');
  const urlContainer = document.getElementById('url-input-container');
  const formatContainer = document.getElementById('format-selection-container');
  const moreOptions = document.getElementById('more-options-container');
  const logAccordion = document.getElementById('log-accordion');
  const progressOuter = document.getElementById('progress-container');
  const browserSearch = document.getElementById('browser-search-btn-container');

  // --- Phase 1: Fade out non-essential UI in parallel ---
  heading.classList.add('morph-heading-hidden');
  subtitle.classList.add('morph-subtitle-hidden');
  formatContainer.classList.add('morph-hidden');
  moreOptions.classList.add('morph-hidden');
  browserSearch.classList.add('morph-search-hidden');

  await new Promise(r => setTimeout(r, 280));

  // --- Phase 2: Hide faded elements, show progress + log ---
  // FLIP — snapshot position BEFORE DOM changes
  const firstY = urlContainer.getBoundingClientRect().top;

  formatContainer.classList.add('d-none');
  moreOptions.classList.add('d-none');
  browserSearch.classList.add('d-none');

  // Stage progress bar and log in hidden state
  progressOuter.classList.add('morph-hidden');
  logAccordion.classList.add('morph-hidden');
  progressOuter.classList.remove('d-none');
  logAccordion.classList.remove('d-none');

  // FLIP — snapshot AFTER DOM reflow, compute delta, invert
  const lastY = urlContainer.getBoundingClientRect().top;
  const deltaY = firstY - lastY;

  // Suppress transition momentarily, apply inverted offset
  urlContainer.style.transition = 'none';
  urlContainer.style.transform = `translateY(${deltaY}px)`;
  void urlContainer.offsetHeight; // commit invert

  // Play — release transform so CSS transition animates to translateY(0)
  urlContainer.style.transition = '';
  urlContainer.style.transform = '';

  progressBar.style.width = "0%";
  document.getElementById("download-progress-percent").textContent = "0%";
  terminalOutput.textContent = `[Info] Launching yt-dlp to download format: ${formatType}\n`;

  // Animate progress + log in together
  progressOuter.classList.remove('morph-hidden');
  logAccordion.classList.remove('morph-hidden');

  await new Promise(r => setTimeout(r, 280));

  let playlistProgressStr = "";
  // Hook into background Rust stdout channel
  const unlisten = await listen("download-progress", (event) => {
    const p = event.payload;
    if (p.status === "playlist_progress") {
      playlistProgressStr = p.total_size;
    } else if (p.status === "downloading") {
      const pct = Math.round(p.percentage);
      progressBar.style.width = `${pct}%`;
      document.getElementById("download-progress-percent").textContent = playlistProgressStr ? `${pct}% (${playlistProgressStr})` : `${pct}%`;
    } else if (p.status === "finished") {
      progressBar.style.width = "100%";
      document.getElementById("download-progress-percent").textContent = playlistProgressStr ? `100% (${playlistProgressStr})` : `100%`;
    }
    if (p.message) {
      terminalOutput.textContent += p.message + "\n";
      terminalOutput.scrollTop = terminalOutput.scrollHeight;
    }
  });

  const activeDir = formatType === "audio" 
    ? (useSameDir ? customDir : customAudioDir)
    : customDir;

  // Build backend payload config
  const config = {
    url,
    format_type: formatType,
    custom_dir: activeDir || null,
    resolution: resolution || null,
    download_subs: downloadSubs,
    bypass_geo: bypassGeo,
    embed_thumbnail: embedThumbnail,
    embed_metadata: embedMetadata,
    sponsorblock_remove: sponsorblockRemove,
    split_chapters: splitChapters,
    custom_args: customArgs || null,
    audio_format: audioFormat || null,
    audio_quality: audioQuality || null,
    keep_video: keepVideo,
    prefer_free_formats: preferFreeFormats
  };

  try {
    const result = await invoke("download_video", { config });
    lastDownloadResult = result;
    terminalOutput.textContent += `\n[Success] ${result.file_path || "Download complete"}\n`;
    urlInput.value = "";

    // Populate and show the Download Complete modal
    const thumbImg = document.getElementById("dl-thumb-img");
    const thumbPlaceholder = document.getElementById("dl-thumb-placeholder");
    const dlTitle = document.getElementById("dl-title");
    const dlSite = document.getElementById("dl-site");
    const playlistContainer = document.getElementById("dl-playlist-container");
    const playlistList = document.getElementById("dl-playlist-list");
    
    dlTitle.textContent = result.title || "Unknown";
    dlTitle.title = result.title || "";
    dlSite.textContent = result.site ? `From ${result.site}` : "";
    
    if (result.playlist_files && result.playlist_files.length > 1) {
      dlTitle.textContent = result.playlist_files.length + " files downloaded";
      playlistList.innerHTML = "";
      result.playlist_files.forEach(file => {
        const li = document.createElement("li");
        li.className = "list-group-item bg-dark text-light border-secondary text-truncate py-1";
        const parts = file.split(/[\\/]/);
        li.textContent = parts[parts.length - 1];
        li.title = file;
        playlistList.appendChild(li);
      });
      playlistContainer.classList.remove("d-none");
    } else {
      playlistContainer.classList.add("d-none");
    }

    thumbImg.classList.add("d-none");
    thumbPlaceholder.classList.remove("d-none");
    if (result.thumbnail_path) {
      try {
        const b64 = await invoke("read_file_base64", { path: result.thumbnail_path });
        thumbImg.src = `data:image/jpeg;base64,${b64}`;
        thumbImg.classList.remove("d-none");
        thumbPlaceholder.classList.add("d-none");
      } catch (_) { /* no thumbnail */ }
    }
    downloadCompleteModal.show();
    // Clear saved URL — download succeeded, don't re-fill on next launch
    urlInput.value = "";
    appStorage.removeItem("lullaby_last_url");
  } catch (err) {
    terminalOutput.textContent += `\n[Error] ${err}\n`;      if (!String(err).toLowerCase().includes("cancel")) {
        showErrorModal("Download Failed", String(err));
      }
  } finally {
    isDownloading = false;
    unlisten();
    setUIBusy(false);

    // --- Reverse morph: restore the idle UI ---
    // Fade out download-mode elements in parallel
    progressOuter.classList.add('morph-hidden');
    logAccordion.classList.add('morph-hidden');

    await new Promise(r => setTimeout(r, 320));

    // FLIP — snapshot BEFORE removing progress/log from layout
    const firstY = urlContainer.getBoundingClientRect().top;

    // Hide download elements from layout
    progressOuter.classList.add('d-none');
    logAccordion.classList.add('d-none');

    progressBar.style.width = "0%";
    document.getElementById("download-progress-percent").textContent = "0%";

    // Stage idle UI elements in hidden state before showing
    formatContainer.classList.add('morph-hidden');
    moreOptions.classList.add('morph-hidden');
    browserSearch.classList.add('morph-search-hidden');

    // Restore from d-none
    formatContainer.classList.remove('d-none');
    moreOptions.classList.remove('d-none');
    browserSearch.classList.remove('d-none');

    // FLIP — snapshot AFTER DOM reflow, invert, then play
    const lastY = urlContainer.getBoundingClientRect().top;
    const deltaY = firstY - lastY;

    urlContainer.style.transition = 'none';
    urlContainer.style.transform = `translateY(${deltaY}px)`;
    void urlContainer.offsetHeight; // commit invert

    urlContainer.style.transition = '';
    urlContainer.style.transform = '';

    // Animate idle elements back in parallel
    formatContainer.classList.remove('morph-hidden');
    moreOptions.classList.remove('morph-hidden');
    browserSearch.classList.remove('morph-search-hidden');

    // Heading & subtitle fade back in
    heading.classList.remove('morph-heading-hidden');
    subtitle.classList.remove('morph-subtitle-hidden');

    await new Promise(r => setTimeout(r, 320));

    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }
}

function setUIBusy(isBusy) {
  urlInput.disabled = isBusy;

  // Disable radio selectors
  document.getElementById("fmt-video").disabled = isBusy;
  document.getElementById("fmt-audio").disabled = isBusy;
  btnMoreOptions.disabled = isBusy;

  // Pin current pixel width so transition has a concrete start point
  const currentWidth = btnDownload.getBoundingClientRect().width;
  btnDownload.style.width = currentWidth + "px";

  if (isBusy) {
    // Morph Download → Stop
    btnDownload.type = "button"; // prevent form submit while acting as Stop
    btnDownload.innerHTML = `<i class="bi bi-x-circle me-2"></i>Stop`;
    btnDownload.classList.remove("btn-primary");
    btnDownload.classList.add("btn-danger");
  } else {
    // Restore Stop → Download
    btnDownload.type = "submit";
    btnDownload.innerHTML = `Download`;
    btnDownload.classList.remove("btn-danger");
    btnDownload.classList.add("btn-primary");
  }

  // Force reflow so the browser registers the pinned width as the start,
  // then release it so the element animates to its natural content width
  void btnDownload.offsetWidth;
  btnDownload.style.width = "";
}

/* ---- Material 2 Dropdown Menu Helpers ---- */

/** Initialize Material 2 dropdown menus on Bootstrap <select> elements */
function initMD2Dropdowns() {
  document.querySelectorAll('.md2-wrap').forEach(wrap => {
    const select = wrap.querySelector('select');
    const menu = wrap.querySelector('.md2-menu');
    if (!select || !menu) return;

    // Dynamically insert ripple container for select element
    if (!wrap.querySelector('.select-ripple-container')) {
      const rippleCont = document.createElement('div');
      rippleCont.className = 'select-ripple-container';
      wrap.insertBefore(rippleCont, select);
    }

    // Mark the currently selected item to match the select
    function syncSelected() {
      menu.querySelectorAll('.md2-item').forEach(item => {
        item.toggleAttribute('aria-selected', item.dataset.value === select.value);
      });
    }
    syncSelected();

    // Listen for select element programmatic changes to sync selected menu item
    select.addEventListener('change', syncSelected);

    // Intercept clicks on the select — prevent native dropdown, show Material menu
    select.addEventListener('mousedown', (e) => {
      // Let focus events pass through, but prevent the native dropdown from opening
      if (e.button !== 0) return;
      // Prevent default only on the select element itself to block native dropdown
      e.preventDefault();
      
      // Close other open menus
      document.querySelectorAll('.md2-wrap.md2-open').forEach(w => {
        if (w !== wrap) w.classList.remove('md2-open');
      });
      
      wrap.classList.toggle('md2-open');
    });

    // Clicking an item selects it
    menu.addEventListener('click', (e) => {
      const item = e.target.closest('.md2-item');
      if (!item) return;
      
      select.value = item.dataset.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      syncSelected();
      wrap.classList.remove('md2-open');
    });

    // Keyboard: Enter/Space on select toggles menu, Escape closes
    select.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        wrap.classList.remove('md2-open');
      }
    });
  });

  // Close all on outside click
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.md2-wrap')) {
      document.querySelectorAll('.md2-wrap.md2-open').forEach(w => w.classList.remove('md2-open'));
    }
  });
}

/* ---- End MD2 Dropdown Menu Helpers ---- */

/**
 * Ripple target selectors: standard .btn, .btn-close (modals),
 * .accordion-button (log toggle), .list-group-item-action (folder picker).
 */
const RIPPLE_SELECTORS = '.btn, .btn-close, .accordion-button, .list-group-item-action, .md2-item, .md2-wrap select.form-select, .segmented-option, .breadcrumb-link';

/**
 * Initialize Material Design 2 ripple effects.
 * Uses event delegation for press/release two-phase animation.
 */
function initRippleEffects() {
  // Add ripple-container class to all existing targets
  document.querySelectorAll(RIPPLE_SELECTORS).forEach(el => el.classList.add('ripple-container'));

  // Watch for new targets added to the DOM (e.g. folder picker items)
  const observer = new MutationObserver((mutations) => {
    mutations.forEach(mutation => {
      mutation.addedNodes.forEach(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.matches && node.matches(RIPPLE_SELECTORS)) {
          node.classList.add('ripple-container');
        }
        if (node.querySelectorAll) {
          node.querySelectorAll(RIPPLE_SELECTORS).forEach(el => el.classList.add('ripple-container'));
        }
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // --- Mouse press: start ripple expand ---
  document.body.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    startRipple(e.target, e.clientX, e.clientY);
  });

  // --- Mouse release: start ripple fade ---
  document.body.addEventListener('mouseup', () => {
    fadeAllRipples();
  });

  // --- Touch press ---
  document.body.addEventListener('touchstart', (e) => {
    const touch = e.changedTouches[0];
    startRipple(e.target, touch.clientX, touch.clientY);
  }, { passive: true });

  // --- Touch release ---
  document.body.addEventListener('touchend', () => {
    fadeAllRipples();
  }, { passive: true });

  // --- Keyboard activation (Enter / Space) ---
  document.body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    startRipple(e.target, null, null, true);
  });
}

/**
 * Begin the ripple expand phase.
 * @param {Element} target       The event target
 * @param {number}  clientX      Viewport X (null for keyboard)
 * @param {number}  clientY      Viewport Y (null for keyboard)
 * @param {boolean} isKeyboard   If true, centres the ripple
 */
function startRipple(target, clientX, clientY, isKeyboard) {
  let element = target.closest(RIPPLE_SELECTORS);
  if (!element) return;
  if (element.disabled) return;

  // Redirect SELECT elements in md2-wrap to their select-ripple-container wrapper
  if (element.tagName === 'SELECT') {
    const wrap = element.closest('.md2-wrap');
    const container = wrap ? wrap.querySelector('.select-ripple-container') : null;
    if (container) {
      element = container;
    }
  }

  // For segmented control, only show ripple on the active/highlighted option
  if (element.classList.contains('segmented-option')) {
    const radio = document.getElementById(element.getAttribute('for'));
    if (!radio || !radio.checked) return;
  }

  // Remove any existing ripple on this element
  const existing = element.querySelector('.ripple-effect');
  if (existing) existing.remove();

  const rect = element.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);

  let cx, cy;
  if (isKeyboard || clientX == null) {
    cx = rect.left + rect.width / 2;
    cy = rect.top + rect.height / 2;
  } else {
    cx = clientX;
    cy = clientY;
  }

  const ripple = document.createElement('span');
  ripple.classList.add('ripple-effect');
  ripple.dataset.startTime = String(Date.now()); // Record creation start time

  ripple.style.width = ripple.style.height = `${size}px`;
  ripple.style.left = `${cx - rect.left - size / 2}px`;
  ripple.style.top = `${cy - rect.top - size / 2}px`;
  ripple.style.transform = 'scale(0)';
  ripple.style.opacity = getRippleOpacity(element);

  element.appendChild(ripple);

  // Force reflow so the scale(0) is painted before we transition
  void ripple.offsetWidth;

  // Set both transitions upfront so mouseup can trigger opacity without
  // replacing the transition property (which would snap the transform).
  ripple.style.transition = 'transform 0.225s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.15s cubic-bezier(0.4, 0, 0.2, 1)';
  ripple.style.transform = 'scale(4)';
  // opacity stays at its current value — no transition triggered yet

  // For keyboard: fade on keyup (like mouseup for pointer input)
  if (isKeyboard) {
    const onKeyUp = (ke) => {
      if (ke.key !== 'Enter' && ke.key !== ' ') return;
      document.removeEventListener('keyup', onKeyUp);
      fadeRipple(ripple);
    };
    document.addEventListener('keyup', onKeyUp);
  }
}

/**
 * Look up the starting opacity for a ripple based on the button variant and specs.
 */
function getRippleOpacity(element) {
  const cls = element.className;
  const isLight = document.documentElement.getAttribute('data-bs-theme') === 'light';

  if (cls.includes('btn-light') || cls.includes('btn-close') || (cls.includes('btn-outline-light') && isLight)) {
    return '0.16'; // Dark ink on light surfaces
  }
  if (cls.includes('btn-dark') || cls.includes('btn-primary') || cls.includes('btn-danger') || cls.includes('btn-success')) {
    return '0.36'; // High contrast vibrant or light ink on dark surface
  }
  if (cls.includes('btn-outline-') || cls.includes('btn-secondary')) {
    return '0.24'; // Medium contrast
  }
  if (cls.includes('md2-item') || cls.includes('breadcrumb-link') || cls.includes('segmented-option')) {
    return isLight ? '0.16' : '0.28';
  }
  return '0.32';
}

/**
 * Fade out all active ripples on mouseup / touchend.
 * Postpones the fade-out if the click duration is shorter than the minimum expansion time.
 */
function fadeAllRipples() {
  document.querySelectorAll('.ripple-effect').forEach(ripple => {
    const startTime = parseInt(ripple.dataset.startTime || '0');
    const elapsed = Date.now() - startTime;
    const minDuration = 225; // Match transform scale transition duration

    if (elapsed < minDuration) {
      setTimeout(() => {
        fadeRipple(ripple);
      }, minDuration - elapsed);
    } else {
      fadeRipple(ripple);
    }
  });
}

/**
 * Fade a single ripple element out and remove it after transition.
 * The transition property was already set in startRipple — we only
 * change the opacity value here to trigger the fade.
 */
/* ---- Theme Application Helpers ---- */

let systemThemeListener = null;

/**
 * Apply the theme mode (light / dark / system) by setting
 * data-bs-theme on <html>.
 */
function applyThemeMode(mode) {
  const html = document.documentElement;
  
  // Clean up previous system preference listener
  if (systemThemeListener) {
    systemThemeListener.remove();
    systemThemeListener = null;
  }

  if (mode === "system") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      html.setAttribute("data-bs-theme", mq.matches ? "dark" : "light");
    };
    apply();
    // Listen for OS-level changes
    mq.addEventListener("change", apply);
    systemThemeListener = { remove: () => mq.removeEventListener("change", apply) };
  } else {
    html.setAttribute("data-bs-theme", mode);
  }
}

/**
 * Apply the theme style (bootstrap / material2) by setting
 * data-theme-style on <html>.
 */
function applyThemeStyle(style) {
  const html = document.documentElement;
  if (style === "material2") {
    html.setAttribute("data-theme-style", "material2");
  } else {
    html.removeAttribute("data-theme-style");
  }
}

/* ---- Hero Title Character Reveal (Playwrite Indonesia) ---- */

/**
 * Initialize the staggered character reveal on the LullabyDLP title.
 * On hover, each character lights up white in Playwrite Indonesia font
 * one-by-one over 1 second total. Animation always completes once started.
 */
function initHeroTitleAnimation() {
  const title = document.getElementById('hero-title');
  if (!title) return;

  const chars = title.querySelectorAll('.char');
  if (!chars.length) return;

  let isAnimating = false;
  let animTimeouts = [];

  function clearAnimTimeouts() {
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
    animTimeouts.forEach(t => clearTimeout(t));
    animTimeouts = [];
  }

  function resetChars() {
    chars.forEach(c => c.classList.remove('active'));
  }

  let hoverTimer = null;

  function startReveal() {
    if (isAnimating) return;
    isAnimating = true;

    clearAnimTimeouts();
    resetChars();

    // Force reflow so the reset paints before animation starts
    void title.offsetHeight;

    const stagger = 1000 / chars.length; // ~100ms per char for 10 chars

    chars.forEach((char, i) => {
      const timeout = setTimeout(() => {
        char.classList.add('active');

        // Last character — mark animation as done
        if (i === chars.length - 1) {
          isAnimating = false;
        }
      }, i * stagger);
      animTimeouts.push(timeout);
    });
  }

  title.addEventListener('mouseenter', () => {
    if (isAnimating) return;
    clearAnimTimeouts();
    resetChars();

    // Wait 2 seconds before starting the reveal
    hoverTimer = setTimeout(startReveal, 2000);
  });

  title.addEventListener('mouseleave', () => {
    // Cancel the 2s hover timer if mouse leaves early
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }

    if (isAnimating) {
      // Don't interrupt the animation — let it finish
      const checkTimeout = setTimeout(() => {
        if (!isAnimating) {
          setTimeout(resetChars, 800);
        }
      }, 1200);
      animTimeouts.push(checkTimeout);
    } else {
      // No animation running, reset
      const timeout = setTimeout(resetChars, 400);
      animTimeouts.push(timeout);
    }
  });

  // Reset on view change (e.g., navigating to options and back)
  const observer = new MutationObserver(() => {
    if (title.closest('.d-none') || !title.closest('.active')) {
      clearAnimTimeouts();
      resetChars();
      isAnimating = false;
    }
  });
  observer.observe(title.closest('.view-panel'), {
    attributes: true,
    attributeFilter: ['class']
  });
}

/* ---- End Hero Title Animation ---- */

function fadeRipple(ripple) {
  ripple.style.opacity = '0';

  const onEnd = (e) => {
    if (e.propertyName === 'opacity') {
      ripple.removeEventListener('transitionend', onEnd);
      ripple.remove();
    }
  };
  ripple.addEventListener('transitionend', onEnd);

  // Safety net: remove after 1s if transitionend somehow doesn't fire
  setTimeout(() => {
    if (ripple.parentElement) ripple.remove();
  }, 1000);
}

