import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

const appWindow = getCurrentWindow();

// State
let activeMode = 'copy'; // 'copy' | 'delete'
let mtThreads = 16; // number (1..128) or null when Off
let sourceItems = []; // Array<{ path: string, is_dir: boolean }>
let destPath = '';
let deleteItems = []; // Array<{ path: string, is_dir: boolean }>
let isRunning = false;
let isDeleting = false;

// DOM Elements — Titlebar & Mode Switcher
const tabCopy = document.getElementById('tab-copy');
const tabDelete = document.getElementById('tab-delete');
const deleteTabBadge = document.getElementById('delete-tab-badge');
const viewCopy = document.getElementById('view-copy');
const viewDelete = document.getElementById('view-delete');

// DOM Elements — Copy Mode
const mtPresets = document.querySelectorAll('.mt-preset');
const inputMtCustom = document.getElementById('input-mt-custom');
const paneSource = document.getElementById('pane-source');
const paneDest = document.getElementById('pane-dest');
const inputSource = document.getElementById('input-source');
const inputDest = document.getElementById('input-dest');
const sourceEmpty = document.getElementById('source-empty');
const sourceList = document.getElementById('source-list');
const sourceCount = document.getElementById('source-count');
const destEmpty = document.getElementById('dest-empty');
const destCard = document.getElementById('dest-card');
const destPathDisplay = document.getElementById('dest-path-display');
const btnStart = document.getElementById('btn-start');
const btnCancel = document.getElementById('btn-cancel');
const statusText = document.getElementById('status-text');
const copyPercentText = document.getElementById('copy-percent-text');
const speedText = document.getElementById('speed-text');
const progressFill = document.getElementById('progress-fill');

// DOM Elements — Delete Mode
const paneDelete = document.getElementById('pane-delete');
const inputDelete = document.getElementById('input-delete');
const btnAddDelete = document.getElementById('btn-add-delete');
const deleteEmpty = document.getElementById('delete-empty');
const deleteList = document.getElementById('delete-list');
const deleteCount = document.getElementById('delete-count');
const deleteStatusText = document.getElementById('delete-status-text');
const deletePercentText = document.getElementById('delete-percent-text');
const deleteProgressFill = document.getElementById('delete-progress-fill');
const btnApplyDelete = document.getElementById('btn-apply-delete');

// DOM Elements — Confirmation Modal & Terminal
const deleteConfirmModal = document.getElementById('delete-confirm-modal');
const confirmSummary = document.getElementById('confirm-summary');
const confirmList = document.getElementById('confirm-list');
const btnConfirmCancel = document.getElementById('btn-confirm-cancel');
const btnConfirmExecute = document.getElementById('btn-confirm-execute');
const terminalDrawer = document.getElementById('terminal-drawer');
const btnToggleLog = document.getElementById('btn-toggle-log');
const logOutput = document.getElementById('log-output');

// DOM Elements — About & Auto Update
const btnAbout = document.getElementById('btn-about');
const aboutUpdateDot = document.getElementById('about-update-dot');
const updateBanner = document.getElementById('update-banner');
const updateBannerText = document.getElementById('update-banner-text');
const btnBannerUpdate = document.getElementById('btn-banner-update');
const btnBannerDetails = document.getElementById('btn-banner-details');
const btnBannerDismiss = document.getElementById('btn-banner-dismiss');
const aboutModal = document.getElementById('about-modal');
const btnAboutX = document.getElementById('btn-about-x');
const btnAboutClose = document.getElementById('btn-about-close');
const aboutVersionPill = document.getElementById('about-version-pill');
const aboutMetaVersion = document.getElementById('about-meta-version');
const aboutAppFolder = document.getElementById('about-app-folder');
const aboutUpdateStatus = document.getElementById('about-update-status');
const btnCheckUpdate = document.getElementById('btn-check-update');
const btnApplyUpdate = document.getElementById('btn-apply-update');
const btnOpenGithub = document.getElementById('btn-open-github');
const btnOpenTelegram = document.getElementById('btn-open-telegram');

let pendingUpdate = null;
let isCheckingUpdate = false;
let isApplyingUpdate = false;
let appGithubUrl = 'https://github.com/aozora-kenzu/zedcopy';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / (1024 ** idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

// Window Controls
document.getElementById('win-min').addEventListener('click', () => appWindow.minimize());
document.getElementById('win-max').addEventListener('click', () => appWindow.toggleMaximize());
document.getElementById('win-close').addEventListener('click', () => appWindow.close());

// Mode Switcher
function switchMode(mode) {
  activeMode = mode;
  const isCopy = mode === 'copy';
  tabCopy.classList.toggle('active', isCopy);
  tabCopy.setAttribute('aria-selected', String(isCopy));
  tabDelete.classList.toggle('active', !isCopy);
  tabDelete.setAttribute('aria-selected', String(!isCopy));

  viewCopy.classList.toggle('hidden', !isCopy);
  viewDelete.classList.toggle('hidden', isCopy);

  paneSource.classList.remove('drag-over');
  paneDest.classList.remove('drag-over');
  paneDelete.classList.remove('drag-over');
}

tabCopy.addEventListener('click', () => switchMode('copy'));
tabDelete.addEventListener('click', () => switchMode('delete'));

// /MT Variation Controls
function syncMtUI() {
  mtPresets.forEach((btn) => {
    const val = Number(btn.dataset.mt);
    const isMatch = mtThreads === null ? val === 0 : val === mtThreads;
    btn.classList.toggle('active', isMatch);
  });
  inputMtCustom.value = mtThreads === null ? '' : String(mtThreads);
}

mtPresets.forEach((btn) => {
  btn.addEventListener('click', () => {
    const val = Number(btn.dataset.mt);
    mtThreads = val === 0 ? null : val;
    syncMtUI();
  });
});

function applyCustomMtInput() {
  const raw = inputMtCustom.value.trim();
  if (raw === '') {
    mtThreads = null;
    syncMtUI();
    return;
  }
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < 1) {
    mtThreads = 1;
  } else if (parsed > 128) {
    mtThreads = 128;
  } else {
    mtThreads = parsed;
  }
  syncMtUI();
}

inputMtCustom.addEventListener('change', applyCustomMtInput);
inputMtCustom.addEventListener('input', () => {
  const raw = inputMtCustom.value.trim();
  if (raw === '') {
    mtThreads = null;
    mtPresets.forEach((btn) => btn.classList.toggle('active', Number(btn.dataset.mt) === 0));
    return;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 128) {
    mtThreads = parsed;
    mtPresets.forEach((btn) => btn.classList.toggle('active', Number(btn.dataset.mt) === mtThreads));
  }
});

// Log & Terminal Controls
function appendLog(line) {
  logOutput.textContent += line + '\n';
  logOutput.scrollTop = logOutput.scrollHeight;
}

document.getElementById('btn-clear-log').addEventListener('click', () => {
  logOutput.textContent = '';
});

btnToggleLog.addEventListener('click', () => {
  const collapsed = terminalDrawer.classList.toggle('collapsed');
  btnToggleLog.textContent = collapsed ? 'Expand' : 'Minimize';
});

// Helper: create item row safely without innerHTML XSS
function createQueueItemElement(item, index, onRemove, isDeleteMode = false) {
  const li = document.createElement('li');

  const main = document.createElement('div');
  main.className = 'item-main';

  const badge = document.createElement('span');
  if (isDeleteMode) {
    badge.className = `item-badge ${item.is_dir ? 'dir-danger' : 'file'}`;
    badge.textContent = item.is_dir ? 'FOLDER' : 'FILE';
  } else {
    badge.className = `item-badge ${item.is_dir ? 'dir' : 'file'}`;
    badge.textContent = item.is_dir ? 'DIR' : 'FILE';
  }

  const pathSpan = document.createElement('span');
  pathSpan.className = 'item-path';
  pathSpan.title = item.path;
  pathSpan.textContent = item.path;

  main.appendChild(badge);
  main.appendChild(pathSpan);

  if (isDeleteMode && item.is_dir) {
    const warn = document.createElement('span');
    warn.className = 'item-warn';
    warn.textContent = '+ all contents';
    main.appendChild(warn);
  }

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'item-remove';
  removeBtn.title = 'Remove from list';
  removeBtn.textContent = '✕';
  removeBtn.addEventListener('click', () => onRemove(index));

  li.appendChild(main);
  li.appendChild(removeBtn);
  return li;
}

// Source & Destination Management
async function addSourcePaths(paths) {
  const cleaned = paths.map((p) => p.trim()).filter(Boolean);
  if (cleaned.length === 0) return;

  const infos = await invoke('inspect_paths', { paths: cleaned });
  for (const info of infos) {
    if (!sourceItems.some((item) => item.path === info.path)) {
      sourceItems.push({ path: info.path, is_dir: info.is_dir });
    }
  }
  renderSources();
}

function renderSources() {
  if (sourceItems.length === 0) {
    sourceEmpty.classList.remove('hidden');
    sourceList.classList.add('hidden');
    sourceCount.classList.add('hidden');
    sourceCount.textContent = '0';
    sourceList.innerHTML = '';
    return;
  }

  sourceEmpty.classList.add('hidden');
  sourceList.classList.remove('hidden');
  sourceCount.classList.remove('hidden');
  sourceCount.textContent = String(sourceItems.length);

  sourceList.innerHTML = '';
  sourceItems.forEach((item, idx) => {
    const li = createQueueItemElement(item, idx, (removeIdx) => {
      sourceItems.splice(removeIdx, 1);
      renderSources();
    }, false);
    sourceList.appendChild(li);
  });
}

function setDestination(path) {
  destPath = path.trim();
  inputDest.value = destPath;
  if (destPath) {
    destEmpty.classList.add('hidden');
    destCard.classList.remove('hidden');
    destPathDisplay.textContent = destPath;
  } else {
    destEmpty.classList.remove('hidden');
    destCard.classList.add('hidden');
    destPathDisplay.textContent = '';
  }
}

inputSource.addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const val = inputSource.value.trim();
    if (val) {
      await addSourcePaths([val]);
      inputSource.value = '';
    }
  }
});

inputSource.addEventListener('change', async () => {
  const val = inputSource.value.trim();
  if (val) {
    await addSourcePaths([val]);
    inputSource.value = '';
  }
});

inputDest.addEventListener('change', () => {
  setDestination(inputDest.value);
});

document.getElementById('btn-clear-src').addEventListener('click', () => {
  sourceItems = [];
  inputSource.value = '';
  renderSources();
});

document.getElementById('btn-clear-dest').addEventListener('click', () => {
  setDestination('');
});

document.getElementById('btn-swap').addEventListener('click', async () => {
  if (sourceItems.length === 1 && destPath) {
    const prevSrc = sourceItems[0].path;
    const newSrc = destPath;
    sourceItems = [];
    await addSourcePaths([newSrc]);
    const resolvedDest = await invoke('resolve_directory', { path: prevSrc });
    setDestination(resolvedDest);
  }
});

// Delete Queue Management
async function addDeletePaths(paths) {
  const cleaned = paths.map((p) => p.trim()).filter(Boolean);
  if (cleaned.length === 0) return;

  const infos = await invoke('inspect_paths', { paths: cleaned });
  for (const info of infos) {
    if (!deleteItems.some((item) => item.path === info.path)) {
      deleteItems.push({ path: info.path, is_dir: info.is_dir });
    }
  }
  renderDeleteQueue();
}

function renderDeleteQueue() {
  const total = deleteItems.length;

  if (total === 0) {
    deleteEmpty.classList.remove('hidden');
    deleteList.classList.add('hidden');
    deleteCount.classList.add('hidden');
    deleteTabBadge.classList.add('hidden');
    deleteList.innerHTML = '';
    btnApplyDelete.disabled = true;
    if (!isDeleting) {
      deleteStatusText.textContent = 'Ready — Drop files or folders into the delete queue';
    }
    return;
  }

  deleteEmpty.classList.add('hidden');
  deleteList.classList.remove('hidden');
  deleteCount.classList.remove('hidden');
  deleteTabBadge.classList.remove('hidden');

  const dirCount = deleteItems.filter((i) => i.is_dir).length;
  const fileCount = total - dirCount;
  deleteCount.textContent = pluralize(total, 'item');
  deleteTabBadge.textContent = String(total);
  btnApplyDelete.disabled = isDeleting;

  if (!isDeleting) {
    deleteStatusText.textContent = `Staged: ${pluralize(dirCount, 'folder')} (+ all contents) & ${pluralize(fileCount, 'file')} — Click Apply Delete to confirm`;
  }

  deleteList.innerHTML = '';
  deleteItems.forEach((item, idx) => {
    const li = createQueueItemElement(item, idx, (removeIdx) => {
      if (isDeleting) return;
      deleteItems.splice(removeIdx, 1);
      renderDeleteQueue();
    }, true);
    deleteList.appendChild(li);
  });
}

async function handleManualAddDelete() {
  const val = inputDelete.value.trim();
  if (!val) return;
  await addDeletePaths([val]);
  inputDelete.value = '';
}

btnAddDelete.addEventListener('click', handleManualAddDelete);
inputDelete.addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    await handleManualAddDelete();
  }
});

document.getElementById('btn-clear-delete').addEventListener('click', () => {
  if (isDeleting) return;
  deleteItems = [];
  renderDeleteQueue();
});

// Apply Delete + Confirmation Modal
function openDeleteModal() {
  if (deleteItems.length === 0 || isDeleting) return;

  const dirCount = deleteItems.filter((i) => i.is_dir).length;
  const fileCount = deleteItems.length - dirCount;
  confirmSummary.textContent = `You are about to permanently delete ${pluralize(dirCount, 'folder')} (including all contents) and ${pluralize(fileCount, 'file')}:`;

  confirmList.innerHTML = '';
  deleteItems.forEach((item) => {
    const li = document.createElement('li');
    const badge = document.createElement('span');
    badge.className = `item-badge ${item.is_dir ? 'dir-danger' : 'file'}`;
    badge.textContent = item.is_dir ? 'FOLDER' : 'FILE';

    const pathSpan = document.createElement('span');
    pathSpan.className = 'item-path';
    pathSpan.textContent = item.path;
    pathSpan.title = item.path;

    li.appendChild(badge);
    li.appendChild(pathSpan);
    confirmList.appendChild(li);
  });

  deleteConfirmModal.classList.remove('hidden');
}

function closeDeleteModal() {
  deleteConfirmModal.classList.add('hidden');
}

btnApplyDelete.addEventListener('click', openDeleteModal);
btnConfirmCancel.addEventListener('click', closeDeleteModal);
deleteConfirmModal.addEventListener('click', (e) => {
  if (e.target === deleteConfirmModal) {
    closeDeleteModal();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!deleteConfirmModal.classList.contains('hidden')) {
      closeDeleteModal();
    } else if (!aboutModal.classList.contains('hidden')) {
      closeAboutModal();
    }
  }
});

// About Modal & Portable Auto-Updater
function openAboutModal() {
  aboutModal.classList.remove('hidden');
}

function closeAboutModal() {
  aboutModal.classList.add('hidden');
}

btnAbout.addEventListener('click', openAboutModal);
btnBannerDetails.addEventListener('click', openAboutModal);
btnAboutX.addEventListener('click', closeAboutModal);
btnAboutClose.addEventListener('click', closeAboutModal);
aboutModal.addEventListener('click', (e) => {
  if (e.target === aboutModal) {
    closeAboutModal();
  }
});
btnBannerDismiss.addEventListener('click', () => {
  updateBanner.classList.add('hidden');
});

async function openExternal(url) {
  try {
    await invoke('open_external_url', { url });
  } catch (err) {
    appendLog(`[ERROR] ${err}`);
  }
}

document.querySelectorAll('[data-open-url]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    const url = el.getAttribute('data-open-url');
    if (url) openExternal(url);
  });
});

btnOpenGithub.addEventListener('click', () => openExternal(appGithubUrl));
btnOpenTelegram.addEventListener('click', () => openExternal('https://t.me/AozoraKZ'));

async function runUpdateCheck(isAuto = false) {
  if (isCheckingUpdate || isApplyingUpdate) return;
  isCheckingUpdate = true;
  btnCheckUpdate.disabled = true;
  btnCheckUpdate.textContent = 'Checking...';
  if (!isAuto) {
    aboutUpdateStatus.textContent = 'Checking GitHub releases...';
  }

  try {
    const result = await invoke('check_app_update');
    const checkedTime = new Date().toLocaleTimeString('en-GB', { hour12: false });

    if (result.update_available) {
      pendingUpdate = result;
      aboutUpdateDot.classList.remove('hidden');
      updateBannerText.textContent = `New version ${result.latest_version} is available! (Current: ${result.current_version})`;
      updateBanner.classList.remove('hidden');
      btnApplyUpdate.classList.remove('hidden');
      aboutUpdateStatus.textContent = `Update available: ${result.latest_version} · Last checked: ${checkedTime}`;
    } else {
      pendingUpdate = null;
      aboutUpdateDot.classList.add('hidden');
      updateBanner.classList.add('hidden');
      btnApplyUpdate.classList.add('hidden');
      aboutUpdateStatus.textContent = `${result.message} · Last checked: ${checkedTime}`;
    }
  } catch (err) {
    if (!isAuto) {
      aboutUpdateStatus.textContent = `Update check failed: ${err}`;
    }
  } finally {
    isCheckingUpdate = false;
    btnCheckUpdate.disabled = false;
    btnCheckUpdate.textContent = 'Check App Update';
  }
}

async function triggerPortableUpdate() {
  if (!pendingUpdate || isApplyingUpdate) return;
  if (!pendingUpdate.download_url) {
    await openExternal(pendingUpdate.release_url);
    return;
  }

  isApplyingUpdate = true;
  btnCheckUpdate.disabled = true;
  btnApplyUpdate.disabled = true;
  btnBannerUpdate.disabled = true;
  btnApplyUpdate.textContent = 'Updating...';
  btnBannerUpdate.textContent = 'Updating...';

  try {
    await invoke('apply_portable_update', { downloadUrl: pendingUpdate.download_url });
  } catch (err) {
    isApplyingUpdate = false;
    btnCheckUpdate.disabled = false;
    btnApplyUpdate.disabled = false;
    btnBannerUpdate.disabled = false;
    btnApplyUpdate.textContent = 'Update & Restart';
    btnBannerUpdate.textContent = 'Update & Restart';
    aboutUpdateStatus.textContent = `Update failed: ${err}`;
    updateBannerText.textContent = `Update failed: ${err}`;
    appendLog(`[UPDATE ERROR] ${err}`);
  }
}

btnCheckUpdate.addEventListener('click', () => runUpdateCheck(false));
btnApplyUpdate.addEventListener('click', triggerPortableUpdate);
btnBannerUpdate.addEventListener('click', triggerPortableUpdate);

listen('update-status', (event) => {
  const msg = event.payload;
  aboutUpdateStatus.textContent = msg;
  updateBannerText.textContent = msg;
});

async function initAppInfoAndAutoUpdate() {
  try {
    const info = await invoke('get_app_info');
    aboutVersionPill.textContent = info.version;
    aboutMetaVersion.textContent = info.version;
    aboutAppFolder.textContent = info.app_folder;
    appGithubUrl = info.github_url;
    aboutUpdateStatus.textContent = `ZedCopy ${info.version} is up to date`;
  } catch {
    // Fallback values from markup remain intact
  }

  setTimeout(() => {
    runUpdateCheck(true);
  }, 1500);
}

initAppInfoAndAutoUpdate();

btnConfirmExecute.addEventListener('click', async () => {
  if (isDeleting || deleteItems.length === 0) return;
  closeDeleteModal();

  isDeleting = true;
  btnApplyDelete.disabled = true;
  deletePercentText.textContent = '0%';
  deleteProgressFill.style.width = '';
  deleteProgressFill.classList.add('indeterminate');
  deleteStatusText.textContent = 'Calculating folder contents...';
  appendLog(`[DELETE] Starting deletion of ${pluralize(deleteItems.length, 'item')}...`);

  try {
    await invoke('delete_paths', { paths: deleteItems.map((i) => i.path) });
  } catch (err) {
    isDeleting = false;
    btnApplyDelete.disabled = deleteItems.length === 0;
    deleteProgressFill.classList.remove('indeterminate');
    deleteStatusText.textContent = `Error: ${err}`;
    appendLog(`[ERROR] ${err}`);
  }
});

// Native Tauri v2 Drag & Drop Handler (with HiDPI coordinate conversion)
appWindow.onDragDropEvent(async (event) => {
  const payload = event.payload;
  const dpr = window.devicePixelRatio || 1;

  if (payload.type === 'over') {
    if (activeMode === 'delete') {
      paneDelete.classList.add('drag-over');
      paneSource.classList.remove('drag-over');
      paneDest.classList.remove('drag-over');
    } else {
      paneDelete.classList.remove('drag-over');
      const x = payload.position.x / dpr;
      const y = payload.position.y / dpr;
      const destRect = paneDest.getBoundingClientRect();
      const isOverDest =
        x >= destRect.left &&
        x <= destRect.right &&
        y >= destRect.top &&
        y <= destRect.bottom;

      paneDest.classList.toggle('drag-over', isOverDest);
      paneSource.classList.toggle('drag-over', !isOverDest);
    }
  } else if (payload.type === 'drop') {
    paneSource.classList.remove('drag-over');
    paneDest.classList.remove('drag-over');
    paneDelete.classList.remove('drag-over');

    const paths = payload.paths || [];
    if (paths.length === 0) return;

    if (activeMode === 'delete') {
      await addDeletePaths(paths);
      return;
    }

    const x = payload.position.x / dpr;
    const y = payload.position.y / dpr;
    const destRect = paneDest.getBoundingClientRect();
    const droppedInDest =
      x >= destRect.left &&
      x <= destRect.right &&
      y >= destRect.top &&
      y <= destRect.bottom;

    if (droppedInDest) {
      const resolvedDir = await invoke('resolve_directory', { path: paths[0] });
      setDestination(resolvedDir);
    } else {
      await addSourcePaths(paths);
    }
  } else {
    paneSource.classList.remove('drag-over');
    paneDest.classList.remove('drag-over');
    paneDelete.classList.remove('drag-over');
  }
});

// Robocopy Execution
btnStart.addEventListener('click', async () => {
  if (isRunning) return;
  if (sourceItems.length === 0 || !destPath) {
    statusText.textContent = 'Error: Please specify both Source and Destination first.';
    return;
  }

  isRunning = true;
  btnStart.disabled = true;
  btnCancel.classList.remove('hidden');
  copyPercentText.textContent = '0%';
  speedText.textContent = '0.0 MB/s';
  progressFill.style.width = '';
  progressFill.classList.add('indeterminate');
  statusText.textContent = 'Calculating total files & size...';
  logOutput.textContent = '';

  const options = {
    sources: sourceItems.map((item) => item.path),
    destination: destPath,
    mt_threads: mtThreads,
    restartable: document.getElementById('flag-z').checked,
    subdirs: document.getElementById('flag-e').checked,
    mirror: document.getElementById('flag-mir').checked,
  };

  try {
    await invoke('start_robocopy', { options });
  } catch (err) {
    appendLog(`[ERROR] ${err}`);
    resetRunState('Failed to launch Robocopy.', false);
  }
});

btnCancel.addEventListener('click', async () => {
  await invoke('cancel_robocopy');
  appendLog('[SYSTEM] Process cancelled by user.');
});

function resetRunState(message, success = true) {
  isRunning = false;
  btnStart.disabled = false;
  btnCancel.classList.add('hidden');
  progressFill.classList.remove('indeterminate');
  if (success) {
    progressFill.style.width = '100%';
    copyPercentText.textContent = '100%';
  }
  statusText.textContent = message;
}

// Listen to Rust Backend Events
listen('robocopy-progress', (event) => {
  if (!isRunning) return;
  const p = event.payload;
  const pct = Math.max(0, Math.min(100, p.percent || 0));

  progressFill.classList.remove('indeterminate');
  progressFill.style.width = `${pct.toFixed(1)}%`;
  copyPercentText.textContent = `${Math.round(pct)}%`;
  speedText.textContent = `${(p.speed_mbs || 0).toFixed(1)} MB/s`;

  const filePart = p.total_files > 0 ? `${p.done_files}/${p.total_files} files` : `${p.done_files} files`;
  const sizePart = p.total_bytes > 0 ? ` • ${formatBytes(p.done_bytes)} / ${formatBytes(p.total_bytes)}` : '';
  const currentPart = p.current_file ? ` — ${p.current_file}` : '';
  statusText.textContent = `Copying (${filePart}${sizePart})${currentPart}`;
});

listen('robocopy-log', (event) => {
  const line = event.payload;
  appendLog(line);

  const speedMatch = line.match(/([0-9.,]+)\s*MegaBytes\/min/i);
  if (speedMatch) {
    const mbMin = parseFloat(speedMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(mbMin)) {
      speedText.textContent = `${(mbMin / 60).toFixed(1)} MB/s`;
    }
  }
});

listen('robocopy-done', (event) => {
  const code = event.payload;
  if (code >= 0 && code <= 7) {
    resetRunState(`Completed (Exit Code: ${code})`, true);
  } else {
    resetRunState(`Completed with warnings/errors (Exit Code: ${code})`, false);
  }
});

listen('delete-progress', (event) => {
  if (!isDeleting) return;
  const p = event.payload;
  const pct = Math.max(0, Math.min(100, p.percent || 0));

  deleteProgressFill.classList.remove('indeterminate');
  deleteProgressFill.style.width = `${pct.toFixed(1)}%`;
  deletePercentText.textContent = `${Math.round(pct)}%`;

  const currentPart = p.current_path ? ` — ${p.current_path}` : '';
  deleteStatusText.textContent = `Deleting (${p.deleted_items}/${p.total_items} items)${currentPart}`;
});

listen('delete-log', (event) => {
  appendLog(event.payload);
});

listen('delete-done', (event) => {
  const summary = event.payload || { deleted_paths: [], failed_paths: [] };
  const deletedSet = new Set(summary.deleted_paths || []);
  deleteItems = deleteItems.filter((item) => !deletedSet.has(item.path));

  isDeleting = false;
  deleteProgressFill.classList.remove('indeterminate');
  deleteProgressFill.style.width = '100%';
  deletePercentText.textContent = '100%';

  renderDeleteQueue();

  const okCount = (summary.deleted_paths || []).length;
  const errCount = (summary.failed_paths || []).length;
  if (errCount === 0) {
    deleteStatusText.textContent = `Done: ${pluralize(okCount, 'item')} permanently deleted.`;
  } else {
    deleteStatusText.textContent = `Done: ${okCount} deleted, ${errCount} failed (check Output Log).`;
  }
});
