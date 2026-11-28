import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

const appWindow = getCurrentWindow();

// State
let activeMode = 'copy'; // 'copy' | 'delete'
let isMiniMode = false;
let miniAutoCloseTimer = null;
let mtThreads = 16; // number (1..128) or null when Off
let sourceItems = []; // Array<{ path: string, is_dir: boolean }>
let destPath = '';
let deleteItems = []; // Array<{ path: string, is_dir: boolean }>
let isRunning = false;
let isDeleting = false;

// DOM Elements — Shells & Titlebar
const appShell = document.getElementById('app-shell');
const miniShell = document.getElementById('mini-shell');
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
const copyResultBadge = document.getElementById('copy-result-badge');
const dropAreaSource = document.getElementById('drop-area-source');
const dropAreaDest = document.getElementById('drop-area-dest');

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
const deleteResultBadge = document.getElementById('delete-result-badge');
const btnApplyDelete = document.getElementById('btn-apply-delete');
const dropAreaDelete = document.getElementById('drop-area-delete');

// DOM Elements — Confirmation Modal & Terminal
const deleteConfirmModal = document.getElementById('delete-confirm-modal');
const confirmSummary = document.getElementById('confirm-summary');
const confirmList = document.getElementById('confirm-list');
const btnConfirmCancel = document.getElementById('btn-confirm-cancel');
const btnConfirmExecute = document.getElementById('btn-confirm-execute');
const terminalDrawer = document.getElementById('terminal-drawer');
const btnToggleLog = document.getElementById('btn-toggle-log');
const logOutput = document.getElementById('log-output');

// DOM Elements — About, Tutorial, Explorer & Auto Update
const btnExplorerMenu = document.getElementById('btn-explorer-menu');
const explorerMenuDot = document.getElementById('explorer-menu-dot');
const explorerModal = document.getElementById('explorer-modal');
const btnCtxX = document.getElementById('btn-ctx-x');
const btnCtxClose = document.getElementById('btn-ctx-close');
const btnCtxSave = document.getElementById('btn-ctx-save');
const chkCtxPaste = document.getElementById('chk-ctx-paste');
const chkCtxDelete = document.getElementById('chk-ctx-delete');
const ctxPathWarning = document.getElementById('ctx-path-warning');
const ctxStatusText = document.getElementById('ctx-status-text');

// DOM Elements — Mini Mode
const miniMtBadge = document.getElementById('mini-mt-badge');
const btnMiniExpand = document.getElementById('btn-mini-expand');
const miniRouteText = document.getElementById('mini-route-text');
const miniStatusText = document.getElementById('mini-status-text');
const miniPercentText = document.getElementById('mini-percent-text');
const miniSpeedText = document.getElementById('mini-speed-text');
const miniProgressFill = document.getElementById('mini-progress-fill');
const miniResultBadge = document.getElementById('mini-result-badge');
const chkMiniAutoClose = document.getElementById('chk-mini-autoclose');
const btnMiniStop = document.getElementById('btn-mini-stop');
const btnMiniRetry = document.getElementById('btn-mini-retry');
const btnMiniDone = document.getElementById('btn-mini-done');

const btnTutorial = document.getElementById('btn-tutorial');
const tutorialModal = document.getElementById('tutorial-modal');
const btnTutorialX = document.getElementById('btn-tutorial-x');
const btnTutorialClose = document.getElementById('btn-tutorial-close');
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
document.getElementById('mini-win-min').addEventListener('click', () => appWindow.minimize());
document.getElementById('mini-win-close').addEventListener('click', () => appWindow.close());

// Preferences Persistence
function savePrefs() {
  try {
    const prefs = {
      mtThreads,
      flagZ: document.getElementById('flag-z').checked,
      flagE: document.getElementById('flag-e').checked,
      miniAutoClose: chkMiniAutoClose.checked,
    };
    localStorage.setItem('zedcopy_prefs', JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem('zedcopy_prefs');
    if (!raw) return;
    const prefs = JSON.parse(raw);
    if (prefs.mtThreads === null || (typeof prefs.mtThreads === 'number' && prefs.mtThreads >= 1 && prefs.mtThreads <= 128)) {
      mtThreads = prefs.mtThreads;
      syncMtUI();
    }
    if (typeof prefs.flagZ === 'boolean') {
      document.getElementById('flag-z').checked = prefs.flagZ;
    }
    if (typeof prefs.flagE === 'boolean') {
      document.getElementById('flag-e').checked = prefs.flagE;
    }
    if (typeof prefs.miniAutoClose === 'boolean') {
      chkMiniAutoClose.checked = prefs.miniAutoClose;
    }
  } catch {
    // Ignore parse errors
  }
}

document.getElementById('flag-z').addEventListener('change', savePrefs);
document.getElementById('flag-e').addEventListener('change', savePrefs);
chkMiniAutoClose.addEventListener('change', savePrefs);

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
    savePrefs();
  });
});

function applyCustomMtInput() {
  const raw = inputMtCustom.value.trim();
  if (raw === '') {
    mtThreads = null;
    syncMtUI();
    savePrefs();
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
  savePrefs();
}

inputMtCustom.addEventListener('change', applyCustomMtInput);
inputMtCustom.addEventListener('input', () => {
  const raw = inputMtCustom.value.trim();
  if (raw === '') {
    mtThreads = null;
    mtPresets.forEach((btn) => btn.classList.toggle('active', Number(btn.dataset.mt) === 0));
    savePrefs();
    return;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 128) {
    mtThreads = parsed;
    mtPresets.forEach((btn) => btn.classList.toggle('active', Number(btn.dataset.mt) === mtThreads));
    savePrefs();
  }
});

// Log & Terminal Controls (Ring-Buffer + Batched Render)
const MAX_LOG_LINES = 600;
let logLines = [];
let droppedLogLines = 0;
let logRenderScheduled = false;
let lastLogRenderAt = 0;

function flushLogToDom(forceScroll = false) {
  logRenderScheduled = false;
  lastLogRenderAt = performance.now();

  if (terminalDrawer.classList.contains('collapsed')) {
    return;
  }

  const wasAtBottom =
    forceScroll ||
    logOutput.scrollHeight - logOutput.scrollTop - logOutput.clientHeight < 24;

  const prefix =
    droppedLogLines > 0
      ? `[... ${droppedLogLines.toLocaleString()} earlier lines trimmed for performance ...]\n`
      : '';

  logOutput.textContent =
    prefix + (logLines.length > 0 ? logLines.join('\n') + '\n' : '');

  if (wasAtBottom) {
    logOutput.scrollTop = logOutput.scrollHeight;
  }
}

function scheduleLogRender() {
  if (terminalDrawer.classList.contains('collapsed') || logRenderScheduled) {
    return;
  }
  logRenderScheduled = true;
  const elapsed = performance.now() - lastLogRenderAt;
  const delay = elapsed >= 50 ? 0 : 50 - elapsed;

  setTimeout(() => {
    requestAnimationFrame(() => flushLogToDom(false));
  }, delay);
}

function appendLogs(lines) {
  if (!lines || lines.length === 0) return;

  for (let i = 0; i < lines.length; i++) {
    logLines.push(lines[i]);
  }

  if (logLines.length > MAX_LOG_LINES) {
    const excess = logLines.length - MAX_LOG_LINES;
    logLines.splice(0, excess);
    droppedLogLines += excess;
  }

  scheduleLogRender();
}

function appendLog(line) {
  appendLogs([line]);
}

function clearLogs() {
  logLines = [];
  droppedLogLines = 0;
  logOutput.textContent = '';
}

function expandAndScrollLog() {
  if (terminalDrawer.classList.contains('collapsed')) {
    terminalDrawer.classList.remove('collapsed');
    btnToggleLog.textContent = 'Minimize';
  }
  flushLogToDom(true);
}

document.getElementById('btn-clear-log').addEventListener('click', clearLogs);

btnToggleLog.addEventListener('click', () => {
  const collapsed = terminalDrawer.classList.toggle('collapsed');
  btnToggleLog.textContent = collapsed ? 'Expand' : 'Minimize';
  if (!collapsed) {
    flushLogToDom(true);
  }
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
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onRemove(index);
  });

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

// Click-to-Browse Native Pickers
async function browseSourceFiles() {
  const paths = await invoke('pick_files', { title: 'Select Source Files' });
  if (paths && paths.length > 0) {
    await addSourcePaths(paths);
  }
}

async function browseSourceFolders() {
  const paths = await invoke('pick_folders', { title: 'Select Source Folders' });
  if (paths && paths.length > 0) {
    await addSourcePaths(paths);
  }
}

async function browseDestFolder() {
  const path = await invoke('pick_folder', { title: 'Select Destination Folder' });
  if (path) {
    setDestination(path);
  }
}

async function browseDeleteFiles() {
  const paths = await invoke('pick_files', { title: 'Select Files to Delete' });
  if (paths && paths.length > 0) {
    await addDeletePaths(paths);
  }
}

async function browseDeleteFolders() {
  const paths = await invoke('pick_folders', { title: 'Select Folders to Delete' });
  if (paths && paths.length > 0) {
    await addDeletePaths(paths);
  }
}

document.getElementById('btn-browse-src-files').addEventListener('click', browseSourceFiles);
document.getElementById('btn-browse-src-folders').addEventListener('click', browseSourceFolders);
document.getElementById('btn-drop-src-files').addEventListener('click', (e) => {
  e.stopPropagation();
  browseSourceFiles();
});
document.getElementById('btn-drop-src-folders').addEventListener('click', (e) => {
  e.stopPropagation();
  browseSourceFolders();
});
dropAreaSource.addEventListener('click', (e) => {
  if (e.target.closest('li') || e.target.closest('button')) return;
  browseSourceFiles();
});

document.getElementById('btn-browse-dest').addEventListener('click', browseDestFolder);
dropAreaDest.addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  browseDestFolder();
});

document.getElementById('btn-browse-del-files').addEventListener('click', browseDeleteFiles);
document.getElementById('btn-browse-del-folders').addEventListener('click', browseDeleteFolders);
document.getElementById('btn-drop-del-files').addEventListener('click', (e) => {
  e.stopPropagation();
  browseDeleteFiles();
});
document.getElementById('btn-drop-del-folders').addEventListener('click', (e) => {
  e.stopPropagation();
  browseDeleteFolders();
});
dropAreaDelete.addEventListener('click', (e) => {
  if (e.target.closest('li') || e.target.closest('button')) return;
  browseDeleteFiles();
});

copyResultBadge.addEventListener('click', expandAndScrollLog);
deleteResultBadge.addEventListener('click', expandAndScrollLog);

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
    } else if (!explorerModal.classList.contains('hidden')) {
      closeExplorerModal();
    } else if (!tutorialModal.classList.contains('hidden')) {
      closeTutorialModal();
    } else if (!aboutModal.classList.contains('hidden')) {
      closeAboutModal();
    }
  }
});

// Explorer Context Menu Modal
async function refreshContextMenuStatus(updateCheckboxes = false) {
  try {
    const status = await invoke('get_context_menu_status');
    const anyEnabled = status.paste_enabled || status.delete_enabled;
    explorerMenuDot.classList.toggle('hidden', !anyEnabled);
    if (updateCheckboxes) {
      chkCtxPaste.checked = status.paste_enabled;
      chkCtxDelete.checked = status.delete_enabled;
      ctxPathWarning.classList.toggle('hidden', !status.path_mismatch);
      if (anyEnabled) {
        const activeList = [
          status.paste_enabled ? 'Paste' : null,
          status.delete_enabled ? 'Delete' : null,
        ].filter(Boolean).join(' & ');
        ctxStatusText.textContent = `Enabled (${activeList}) for ${status.registered_exe || status.current_exe}`;
      } else {
        ctxStatusText.textContent = 'Not registered in Explorer right-click menu.';
      }
    }
  } catch {
    // Ignore non-Windows / error
  }
}

async function openExplorerModal() {
  explorerModal.classList.remove('hidden');
  await refreshContextMenuStatus(true);
}

function closeExplorerModal() {
  explorerModal.classList.add('hidden');
}

btnExplorerMenu.addEventListener('click', openExplorerModal);
btnCtxX.addEventListener('click', closeExplorerModal);
btnCtxClose.addEventListener('click', closeExplorerModal);
explorerModal.addEventListener('click', (e) => {
  if (e.target === explorerModal) {
    closeExplorerModal();
  }
});

btnCtxSave.addEventListener('click', async () => {
  btnCtxSave.disabled = true;
  btnCtxSave.textContent = 'Applying...';
  try {
    const status = await invoke('set_context_menu', {
      pasteEnabled: chkCtxPaste.checked,
      deleteEnabled: chkCtxDelete.checked,
    });
    const anyEnabled = status.paste_enabled || status.delete_enabled;
    explorerMenuDot.classList.toggle('hidden', !anyEnabled);
    ctxPathWarning.classList.toggle('hidden', !status.path_mismatch);
    ctxStatusText.textContent = anyEnabled
      ? `Saved! Active for ${status.current_exe}`
      : 'Removed ZedCopy entries from Explorer right-click menu.';
  } catch (err) {
    ctxStatusText.textContent = `Error: ${err}`;
  } finally {
    btnCtxSave.disabled = false;
    btnCtxSave.textContent = 'Apply Changes';
  }
});

// Mini Mode Transitions & Controls
function updateMiniHeaderAndRoute() {
  miniMtBadge.textContent = mtThreads ? `/MT:${mtThreads}` : '1-THREAD';
  if (sourceItems.length > 0 && destPath) {
    const label = sourceItems.length === 1 ? sourceItems[0].path : `${sourceItems.length} items`;
    miniRouteText.textContent = `${label} → ${destPath}`;
    miniRouteText.title = `${label} → ${destPath}`;
  } else if (destPath) {
    miniRouteText.textContent = `Destination: ${destPath}`;
    miniRouteText.title = destPath;
  } else {
    miniRouteText.textContent = 'Preparing transfer...';
  }
}

async function enterMiniMode(resizeWindow = true) {
  isMiniMode = true;
  appShell.classList.add('hidden');
  miniShell.classList.remove('hidden');
  updateMiniHeaderAndRoute();
  if (resizeWindow) {
    await invoke('set_window_mode', { mini: true });
  }
}

async function exitMiniMode() {
  if (miniAutoCloseTimer) {
    clearTimeout(miniAutoCloseTimer);
    miniAutoCloseTimer = null;
  }
  isMiniMode = false;
  miniShell.classList.add('hidden');
  appShell.classList.remove('hidden');
  await invoke('set_window_mode', { mini: false });
}

btnMiniExpand.addEventListener('click', () => exitMiniMode());
btnMiniDone.addEventListener('click', () => appWindow.close());
miniResultBadge.addEventListener('click', async () => {
  await exitMiniMode();
  expandAndScrollLog();
});

// Tutorial Modal
function openTutorialModal() {
  tutorialModal.classList.remove('hidden');
}

function closeTutorialModal() {
  tutorialModal.classList.add('hidden');
}

btnTutorial.addEventListener('click', openTutorialModal);
btnTutorialX.addEventListener('click', closeTutorialModal);
btnTutorialClose.addEventListener('click', closeTutorialModal);
tutorialModal.addEventListener('click', (e) => {
  if (e.target === tutorialModal) {
    closeTutorialModal();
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
  loadPrefs();
  refreshContextMenuStatus(false);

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

  try {
    const ctx = await invoke('get_startup_context');
    if (ctx.mode === 'paste') {
      if (ctx.destination) {
        setDestination(ctx.destination);
      }
      if (ctx.sources && ctx.sources.length > 0) {
        await addSourcePaths(ctx.sources);
      }
      await enterMiniMode(false);
      if (ctx.auto_start && sourceItems.length > 0 && destPath) {
        await startCopyOperation();
      } else {
        miniStatusText.textContent = 'Clipboard has no files/folders — copy with Ctrl+C first';
        btnMiniRetry.textContent = 'Read Clipboard';
        btnMiniRetry.classList.remove('hidden');
        btnMiniDone.classList.remove('hidden');
      }
    } else if (ctx.mode === 'delete') {
      switchMode('delete');
      if (ctx.sources && ctx.sources.length > 0) {
        await addDeletePaths(ctx.sources);
      }
    }
  } catch {
    // Ignore startup context errors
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
  deleteResultBadge.className = 'result-badge hidden';
  deleteResultBadge.textContent = '';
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
async function startCopyOperation() {
  if (isRunning) return;
  if (sourceItems.length === 0 || !destPath) {
    statusText.textContent = 'Error: Please specify both Source and Destination first.';
    if (isMiniMode) {
      miniStatusText.textContent = 'Error: Missing Source or Destination.';
    }
    return;
  }

  if (miniAutoCloseTimer) {
    clearTimeout(miniAutoCloseTimer);
    miniAutoCloseTimer = null;
  }

  isRunning = true;
  btnStart.disabled = true;
  btnCancel.classList.remove('hidden');
  copyResultBadge.className = 'result-badge hidden';
  copyResultBadge.textContent = '';
  progressFill.classList.remove('success', 'warn', 'danger');
  copyPercentText.textContent = '0%';
  speedText.textContent = '0.0 MB/s';
  progressFill.style.width = '';
  progressFill.classList.add('indeterminate');
  statusText.textContent = 'Calculating total files & size...';

  if (isMiniMode) {
    updateMiniHeaderAndRoute();
    miniResultBadge.className = 'result-badge hidden';
    miniResultBadge.textContent = '';
    miniProgressFill.classList.remove('success', 'warn', 'danger');
    miniPercentText.textContent = '0%';
    miniSpeedText.textContent = '0.0 MB/s';
    miniProgressFill.style.width = '';
    miniProgressFill.classList.add('indeterminate');
    miniStatusText.textContent = 'Calculating total files & size...';
    btnMiniStop.classList.remove('hidden');
    btnMiniRetry.classList.add('hidden');
    btnMiniDone.classList.add('hidden');
  }

  clearLogs();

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
    setCopyResultBadge('error', '✕ ERROR', `Failed to launch Robocopy: ${err}`);
    resetRunState('Failed to launch Robocopy.', 'error');
  }
}

btnStart.addEventListener('click', startCopyOperation);

btnMiniRetry.addEventListener('click', async () => {
  if (isRunning) return;
  if (sourceItems.length === 0) {
    const clipPaths = await invoke('read_clipboard_paths');
    if (clipPaths && clipPaths.length > 0) {
      await addSourcePaths(clipPaths);
    } else {
      miniStatusText.textContent = 'Clipboard still has no files or folders.';
      return;
    }
  }
  await startCopyOperation();
});

btnCancel.addEventListener('click', async () => {
  await invoke('cancel_robocopy');
  appendLog('[SYSTEM] Process cancelled by user.');
});

btnMiniStop.addEventListener('click', async () => {
  await invoke('cancel_robocopy');
  appendLog('[SYSTEM] Process cancelled by user.');
});

function setCopyResultBadge(variant, label, tooltip) {
  copyResultBadge.className = `result-badge ${variant}`;
  copyResultBadge.textContent = label;
  copyResultBadge.title = `${tooltip} (Click to view Output Log)`;

  miniResultBadge.className = `result-badge ${variant}`;
  miniResultBadge.textContent = label;
  miniResultBadge.title = `${tooltip} (Click to open Full UI & Output Log)`;
}

function setDeleteResultBadge(variant, label, tooltip) {
  deleteResultBadge.className = `result-badge ${variant}`;
  deleteResultBadge.textContent = label;
  deleteResultBadge.title = `${tooltip} (Click to view Output Log)`;
}

function resetRunState(message, outcome = 'success') {
  isRunning = false;
  btnStart.disabled = false;
  btnCancel.classList.add('hidden');
  progressFill.classList.remove('indeterminate', 'success', 'warn', 'danger');
  miniProgressFill.classList.remove('indeterminate', 'success', 'warn', 'danger');

  if (outcome === 'success') {
    progressFill.classList.add('success');
    progressFill.style.width = '100%';
    copyPercentText.textContent = '100%';
    miniProgressFill.classList.add('success');
    miniProgressFill.style.width = '100%';
    miniPercentText.textContent = '100%';
  } else if (outcome === 'warn') {
    progressFill.classList.add('warn');
    progressFill.style.width = '100%';
    copyPercentText.textContent = '100%';
    miniProgressFill.classList.add('warn');
    miniProgressFill.style.width = '100%';
    miniPercentText.textContent = '100%';
  } else if (outcome === 'error') {
    progressFill.classList.add('danger');
    miniProgressFill.classList.add('danger');
  }

  statusText.textContent = message;
  miniStatusText.textContent = message;

  btnMiniStop.classList.add('hidden');
  btnMiniDone.classList.remove('hidden');
  if (outcome === 'error' || outcome === 'stopped') {
    btnMiniRetry.textContent = 'Retry';
    btnMiniRetry.classList.remove('hidden');
  } else {
    btnMiniRetry.classList.add('hidden');
  }

  if (isMiniMode && outcome === 'success' && chkMiniAutoClose.checked) {
    miniAutoCloseTimer = setTimeout(() => {
      appWindow.close();
    }, 1500);
  }
}

// Listen to Rust Backend Events
listen('robocopy-progress', (event) => {
  if (!isRunning) return;
  const p = event.payload;
  const pct = Math.max(0, Math.min(100, p.percent || 0));
  const pctWidth = `${pct.toFixed(1)}%`;
  const pctText = `${Math.round(pct)}%`;
  const speedStr = `${(p.speed_mbs || 0).toFixed(1)} MB/s`;

  progressFill.classList.remove('indeterminate');
  progressFill.style.width = pctWidth;
  copyPercentText.textContent = pctText;
  speedText.textContent = speedStr;

  const filePart = p.total_files > 0 ? `${p.done_files}/${p.total_files} files` : `${p.done_files} files`;
  const sizePart = p.total_bytes > 0 ? ` • ${formatBytes(p.done_bytes)} / ${formatBytes(p.total_bytes)}` : '';
  const currentPart = p.current_file ? ` — ${p.current_file}` : '';
  const statusLine = `Copying (${filePart}${sizePart})${currentPart}`;
  statusText.textContent = statusLine;

  if (isMiniMode) {
    miniProgressFill.classList.remove('indeterminate');
    miniProgressFill.style.width = pctWidth;
    miniPercentText.textContent = pctText;
    miniSpeedText.textContent = speedStr;
    miniStatusText.textContent = statusLine;
  }
});

function checkSummarySpeed(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const speedMatch = lines[i].match(/([0-9.,]+)\s*MegaBytes\/min/i);
    if (speedMatch) {
      const mbMin = parseFloat(speedMatch[1].replace(/,/g, ''));
      if (!Number.isNaN(mbMin)) {
        speedText.textContent = `${(mbMin / 60).toFixed(1)} MB/s`;
        break;
      }
    }
  }
}

listen('robocopy-log-batch', (event) => {
  const lines = event.payload;
  if (!Array.isArray(lines) || lines.length === 0) return;
  appendLogs(lines);
  checkSummarySpeed(lines);
});

listen('robocopy-log', (event) => {
  const line = event.payload;
  appendLog(line);
  checkSummarySpeed([line]);
});

listen('robocopy-done', (event) => {
  const res = typeof event.payload === 'number'
    ? { exit_code: event.payload, done_files: 0, total_files: 0, error_count: 0, cancelled: event.payload < 0 }
    : event.payload;

  const code = res.exit_code;
  const errCount = res.error_count || 0;

  if (res.cancelled || code < 0) {
    setCopyResultBadge('stopped', '■ STOPPED', 'Copy operation cancelled by user');
    resetRunState('Cancelled by user.', 'stopped');
    return;
  }

  if (code >= 0 && code <= 3 && errCount === 0) {
    const detail = code === 0 ? 'Already in sync' : `${pluralize(res.done_files, 'file')} copied`;
    setCopyResultBadge('success', '✓ SUCCESS', `Exit Code ${code} — ${detail}`);
    resetRunState(`Completed — ${detail} (Exit Code: ${code})`, 'success');
  } else if (code >= 0 && code <= 7) {
    const errText = errCount > 0 ? ` (${pluralize(errCount, 'error')})` : '';
    setCopyResultBadge('warn', `⚠ WARNING${errText}`, `Exit Code ${code}${errText}`);
    resetRunState(`Completed with warnings (Exit Code: ${code}${errText})`, 'warn');
  } else {
    const errText = errCount > 0 ? `${pluralize(errCount, 'error')}` : `Code ${code}`;
    setCopyResultBadge('error', `✕ ERROR (${errText})`, `Robocopy failed with Exit Code ${code}`);
    resetRunState(`Failed with errors (Exit Code: ${code})`, 'error');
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
    setDeleteResultBadge('success', `✓ DELETED (${okCount})`, `${pluralize(okCount, 'item')} permanently deleted`);
    deleteStatusText.textContent = `Done: ${pluralize(okCount, 'item')} permanently deleted.`;
  } else if (okCount > 0) {
    setDeleteResultBadge('warn', `⚠ PARTIAL (${errCount} err)`, `${okCount} deleted, ${errCount} failed`);
    deleteStatusText.textContent = `Done: ${okCount} deleted, ${errCount} failed (check Output Log).`;
  } else {
    setDeleteResultBadge('error', `✕ FAILED (${errCount})`, `All ${errCount} items failed to delete`);
    deleteStatusText.textContent = `Done: ${okCount} deleted, ${errCount} failed (check Output Log).`;
  }
});
