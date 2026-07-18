const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

let downloadForm, urlInput, btnDownload;
let btnMoreOptions;
let progressContainer, progressBar;
let terminalContainer, terminalOutput;
let customFolderPickerModal;

// View states
let homeView, optionsView, manageToolsView;
let titlebarText, titlebarBack;
let currentView = "home";

// Config state with LocalStorage defaults
let customDir = localStorage.getItem("lullaby_custom_dir") || "";
let resolution = localStorage.getItem("lullaby_resolution") || "best";
let downloadSubs = localStorage.getItem("lullaby_download_subs") === "true";
let bypassGeo = localStorage.getItem("lullaby_bypass_geo") === "true";
let embedThumbnail = localStorage.getItem("lullaby_embed_thumbnail") === "true";
let embedMetadata = localStorage.getItem("lullaby_embed_metadata") === "true";
let sponsorblockRemove = localStorage.getItem("lullaby_sponsorblock_remove") === "true";
let splitChapters = localStorage.getItem("lullaby_split_chapters") === "true";
let customArgs = localStorage.getItem("lullaby_custom_args") || "";
let audioFormat = localStorage.getItem("lullaby_audio_format") || "best";
let audioQuality = localStorage.getItem("lullaby_audio_quality") || "0";
let keepVideo = localStorage.getItem("lullaby_keep_video") === "true";
let preferFreeFormats = localStorage.getItem("lullaby_prefer_free_formats") === "true";

// Download operation tracking state
let isDownloading = false;
let confirmExitModal, confirmStopModal, browserChoiceModal, downloadCompleteModal, errorModal;
let lastDownloadResult = null;

// Custom folder picker state
let pickerPath = "";
let parentPath = null;

window.addEventListener("DOMContentLoaded", async () => {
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
  browserChoiceModal = new bootstrap.Modal(document.getElementById("browserChoiceModal"));
  downloadCompleteModal = new bootstrap.Modal(document.getElementById("downloadCompleteModal"));
  errorModal = new bootstrap.Modal(document.getElementById("errorModal"));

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

  document.getElementById("btn-stop-download").addEventListener("click", () => {
    confirmStopModal.show();
  });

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
    if (e.target.closest(".titlebar-controls") === null && e.target.closest("#titlebar-back") === null) {
      if (appWindow && appWindow.startDragging) {
        appWindow.startDragging();
      }
    }
  });

  // Bind View panels and titlebar texts
  homeView = document.getElementById("home-view");
  optionsView = document.getElementById("options-view");
  manageToolsView = document.getElementById("manage-tools-view");
  titlebarText = document.getElementById("titlebar-text");
  titlebarBack = document.getElementById("titlebar-back");

  // Bind elements
  downloadForm = document.getElementById("download-form");
  urlInput = document.getElementById("url-input");
  btnDownload = document.getElementById("btn-download");
  btnMoreOptions = document.getElementById("btn-more-options");
  progressContainer = document.getElementById("progress-container");
  progressBar = document.getElementById("download-progress-bar");
  terminalContainer = document.getElementById("terminal-container");
  terminalOutput = document.getElementById("terminal-output");

  // Load saved format selection checked state
  const savedFormat = localStorage.getItem("lullaby_format_type");
  if (savedFormat === "audio") {
    document.getElementById("fmt-audio").checked = true;
  } else {
    document.getElementById("fmt-video").checked = true;
  }

  // Save format choice automatically on change
  document.querySelectorAll('input[name="format-type"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      localStorage.setItem("lullaby_format_type", e.target.value);
    });
  });

  // Initialize Bootstrap folder picker modal
  customFolderPickerModal = new bootstrap.Modal(document.getElementById("customFolderPickerModal"));

  // Navigate to Options View
  btnMoreOptions.addEventListener("click", () => {
    // Sync UI elements with current settings state
    document.getElementById("custom-dir-input").value = customDir;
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

  // Navigate to Manage Tools View
  document.getElementById("btn-open-manage-tools").addEventListener("click", () => {
    updateManageToolsUI();
    showView("tools", "forward");
  });

  // Back button in Titlebar click handler
  titlebarBack.addEventListener("click", () => {
    if (currentView === "options") {
      saveOptionsData();
      showView("home", "backward");
    } else if (currentView === "tools") {
      showView("options", "backward");
    }
  });

  // Choose custom directory button
  document.getElementById("btn-choose-dir").addEventListener("click", () => {
    loadFolderPicker(customDir);
    customFolderPickerModal.show();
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
    document.getElementById("custom-dir-input").value = pickerPath;
    customDir = pickerPath;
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

  ytdlpCustomUrlInput.value = localStorage.getItem("lullaby_ytdlp_custom_url") || "";
  ffmpegCustomUrlInput.value = localStorage.getItem("lullaby_ffmpeg_custom_url") || "";
  denoCustomUrlInput.value = localStorage.getItem("lullaby_deno_custom_url") || "";

  ytdlpCustomUrlInput.addEventListener("input", (e) => {
    localStorage.setItem("lullaby_ytdlp_custom_url", e.target.value.trim());
  });
  ffmpegCustomUrlInput.addEventListener("input", (e) => {
    localStorage.setItem("lullaby_ffmpeg_custom_url", e.target.value.trim());
  });
  denoCustomUrlInput.addEventListener("input", (e) => {
    localStorage.setItem("lullaby_deno_custom_url", e.target.value.trim());
  });

  // Installer triggers for all tools inside Manage Tools dialog
  setupToolInstallers();

  // Verify and auto install yt-dlp dependencies
  await ensureDependencies();

  // Initialize Material 3 ripple effects on all buttons
  initRippleEffects();

  // Initialize Material 2 style dropdown menus
  initMD2Dropdowns();

  // Initialize hero title character reveal
  initHeroTitleAnimation();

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

function saveOptionsData() {
  // Save UI elements state to settings variables
  customDir = document.getElementById("custom-dir-input").value.trim();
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
  localStorage.setItem("lullaby_custom_dir", customDir);
  localStorage.setItem("lullaby_resolution", resolution);
  localStorage.setItem("lullaby_download_subs", downloadSubs);
  localStorage.setItem("lullaby_bypass_geo", bypassGeo);
  localStorage.setItem("lullaby_embed_thumbnail", embedThumbnail);
  localStorage.setItem("lullaby_embed_metadata", embedMetadata);
  localStorage.setItem("lullaby_sponsorblock_remove", sponsorblockRemove);
  localStorage.setItem("lullaby_split_chapters", splitChapters);
  localStorage.setItem("lullaby_custom_args", customArgs);
  localStorage.setItem("lullaby_audio_format", audioFormat);
  localStorage.setItem("lullaby_audio_quality", audioQuality);
  localStorage.setItem("lullaby_keep_video", keepVideo);
  localStorage.setItem("lullaby_prefer_free_formats", preferFreeFormats);
}

function showView(targetViewId, direction) {
  const views = {
    home: { el: homeView, title: "LullabyDLP", showBack: false },
    options: { el: optionsView, title: "yt-dlp options", showBack: true },
    tools: { el: manageToolsView, title: "Manage Tools", showBack: true }
  };

  const fromViewKey = currentView;
  const toViewKey = targetViewId;
  
  const fromViewObj = views[fromViewKey];
  const toViewObj = views[toViewKey];

  // Update titlebar text and back button visibility
  titlebarText.textContent = toViewObj.title;
  const backWrapper = document.getElementById("titlebar-back-wrapper");
  if (toViewObj.showBack) {
    backWrapper.style.width = "65px";
    backWrapper.style.marginRight = "4px";
    titlebarBack.style.opacity = "1";
    titlebarBack.style.pointerEvents = "auto";
  } else {
    backWrapper.style.width = "0px";
    backWrapper.style.marginRight = "0px";
    titlebarBack.style.opacity = "0";
    titlebarBack.style.pointerEvents = "none";
  }

  currentView = targetViewId;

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

/** Apply a CSS class and wait for its transition to finish */
function animateEl(el, className, duration) {
  if (!el) return Promise.resolve();
  return new Promise(resolve => {
    el.classList.add(className);
    setTimeout(resolve, duration || MORPH_DURATION);
  });
}

/** Stage an element for enter animation: hidden → reflow → visible */
function enterEl(el, prepClass, activeClass, duration) {
  if (!el) return Promise.resolve();
  return new Promise(resolve => {
    el.classList.remove('d-none');
    el.classList.add(prepClass);
    void el.offsetHeight; // force reflow
    el.classList.remove(prepClass);
    el.classList.add(activeClass);
    setTimeout(resolve, duration || MORPH_DURATION);
  });
}

/** Clear all morph classes from an element */
function resetMorph(el) {
  if (!el) return;
  el.classList.remove(
    'morph-exit', 'morph-heading-exit', 'morph-subtitle-exit',
    'morph-search-exit',
    'morph-enter-prep', 'morph-enter-active',
    'morph-search-enter-prep', 'morph-search-enter-active',
    'morph-progress-prep', 'morph-progress-active',
    'morph-log-prep', 'morph-log-active'
  );
}

/* ---- End Helpers ---- */

async function triggerDownload() {
  const url = urlInput.value.trim();
  if (!url) return;

  const formatType = document.querySelector('input[name="format-type"]:checked').value;

  isDownloading = true;
  setUIBusy(true, "Processing...");

  // Refs
  const heading = document.querySelector('#home-view h1');
  const subtitle = document.querySelector('#home-view p');
  const urlContainer = document.getElementById('url-input-container');
  const formatContainer = document.getElementById('format-selection-container');
  const moreOptions = document.getElementById('more-options-container');
  const stopContainer = document.getElementById('stop-download-container');
  const logAccordion = document.getElementById('log-accordion');
  const progressOuter = document.getElementById('progress-container');
  const browserSearch = document.getElementById('browser-search-btn-container');

  // --- Phase 1: Exit animations (250ms) ---
  resetMorph(heading);
  resetMorph(subtitle);
  resetMorph(urlContainer);
  resetMorph(formatContainer);
  resetMorph(moreOptions);
  resetMorph(browserSearch);

  // Animate all outgoing elements in parallel
  heading.classList.add('morph-heading-exit');
  subtitle.classList.add('morph-subtitle-exit');
  urlContainer.classList.add('morph-exit');
  formatContainer.classList.add('morph-exit');
  moreOptions.classList.add('morph-exit');
  browserSearch.classList.add('morph-search-exit');

  await new Promise(r => setTimeout(r, 260));

  // --- Phase 2: Hide outgoing, show incoming ---
  urlContainer.classList.add('d-none');
  formatContainer.classList.add('d-none');
  moreOptions.classList.add('d-none');
  browserSearch.classList.add('d-none');
  // Remove exit classes and inline style so they can animate back in
  heading.classList.remove('morph-heading-exit');
  subtitle.classList.remove('morph-subtitle-exit');
  heading.removeAttribute('style');
  subtitle.removeAttribute('style');
  urlContainer.removeAttribute('style');
  browserSearch.removeAttribute('style');

  // Show stop button with cross-fade — it sits below where the input was
  await enterEl(stopContainer, 'morph-enter-prep', 'morph-enter-active');

  // Show progress bar
  progressBar.style.width = "0%";
  document.getElementById("download-progress-percent").textContent = "0%";
  await enterEl(progressOuter, 'morph-progress-prep', 'morph-progress-active');

  // Show log accordion
  terminalOutput.textContent = `[Info] Launching yt-dlp to download format: ${formatType}\n`;
  await enterEl(logAccordion, 'morph-log-prep', 'morph-log-active');

  // Hook into background Rust stdout channel
  const unlisten = await listen("download-progress", (event) => {
    const p = event.payload;
    if (p.status === "downloading") {
      const pct = Math.round(p.percentage);
      progressBar.style.width = `${pct}%`;
      document.getElementById("download-progress-percent").textContent = `${pct}%`;
    } else if (p.status === "finished") {
      progressBar.style.width = "100%";
      document.getElementById("download-progress-percent").textContent = "100%";
    }
    if (p.message) {
      terminalOutput.textContent += p.message + "\n";
      terminalOutput.scrollTop = terminalOutput.scrollHeight;
    }
  });

  // Build backend payload config
  const config = {
    url,
    format_type: formatType,
    custom_dir: customDir || null,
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
    dlTitle.textContent = result.title || "Unknown";
    dlTitle.title = result.title || "";
    dlSite.textContent = result.site ? `From ${result.site}` : "";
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
  } catch (err) {
    terminalOutput.textContent += `\n[Error] ${err}\n`;      if (!String(err).toLowerCase().includes("cancel")) {
        showErrorModal("Download Failed", String(err));
      }
  } finally {
    isDownloading = false;
    unlisten();
    setUIBusy(false, "Download");

    // --- Reverse morph: restore the idle UI ---
    resetMorph(stopContainer);
    resetMorph(progressOuter);
    resetMorph(logAccordion);

    // Fade out download-mode elements
    stopContainer.classList.add('morph-exit');
    progressOuter.classList.add('morph-exit');
    logAccordion.classList.add('morph-exit');

    await new Promise(r => setTimeout(r, 260));

    stopContainer.classList.add('d-none');
    progressOuter.classList.add('d-none');
    logAccordion.classList.add('d-none');
    stopContainer.removeAttribute('style');
    progressOuter.removeAttribute('style');
    logAccordion.removeAttribute('style');

    progressBar.style.width = "0%";
    document.getElementById("download-progress-percent").textContent = "0%";

    // Clear lingering exit classes before re-entering idle UI
    resetMorph(urlContainer);
    resetMorph(formatContainer);
    resetMorph(moreOptions);
    resetMorph(browserSearch);

    // Fade in the idle UI
    await enterEl(urlContainer, 'morph-enter-prep', 'morph-enter-active');
    await enterEl(formatContainer, 'morph-enter-prep', 'morph-enter-active');
    await enterEl(moreOptions, 'morph-enter-prep', 'morph-enter-active');
    await enterEl(browserSearch, 'morph-search-enter-prep', 'morph-search-enter-active');

    // Heading & subtitle fade back in
    heading.classList.remove('morph-heading-exit');
    subtitle.classList.remove('morph-subtitle-exit');
    heading.removeAttribute('style');
    subtitle.removeAttribute('style');

    terminalOutput.scrollTop = terminalOutput.scrollHeight;
  }
}

function setUIBusy(isBusy, buttonText) {
  urlInput.disabled = isBusy;
  btnDownload.disabled = isBusy;
  btnDownload.textContent = buttonText;
  
  // Disable radio selectors
  document.getElementById("fmt-video").disabled = isBusy;
  document.getElementById("fmt-audio").disabled = isBusy;
  btnMoreOptions.disabled = isBusy;
}

/* ---- Material 2 Dropdown Menu Helpers ---- */

/** Initialize Material 2 dropdown menus on Bootstrap <select> elements */
function initMD2Dropdowns() {
  document.querySelectorAll('.md2-wrap').forEach(wrap => {
    const select = wrap.querySelector('select');
    const menu = wrap.querySelector('.md2-menu');
    if (!select || !menu) return;

    // Mark the currently selected item to match the select
    function syncSelected() {
      menu.querySelectorAll('.md2-item').forEach(item => {
        item.toggleAttribute('aria-selected', item.dataset.value === select.value);
      });
    }
    syncSelected();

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
const RIPPLE_SELECTORS = '.btn, .btn-close, .accordion-button, .list-group-item-action, .md2-item, .segmented-option';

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
  const element = target.closest(RIPPLE_SELECTORS);
  if (!element) return;
  if (element.disabled) return;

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
 * Look up the starting opacity for a ripple based on the button variant.
 * (Kept in sync with the variant-specific CSS.)
 */
function getRippleOpacity(element) {
  const cls = element.className;
  if (cls.includes('btn-danger')) return '0.50';
  if (cls.includes('btn-outline-')) return '0.25';
  if (cls.includes('btn-secondary')) return '0.28';
  if (cls.includes('btn-link')) return '0.18';
  if (cls.includes('segmented-option')) return '0.25';
  return '0.45';
}

/**
 * Fade out all active ripples on mouseup / touchend.
 */
function fadeAllRipples() {
  document.querySelectorAll('.ripple-effect').forEach(fadeRipple);
}

/**
 * Fade a single ripple element out and remove it after transition.
 * The transition property was already set in startRipple — we only
 * change the opacity value here to trigger the fade.
 */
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

