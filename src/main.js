import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

const appWindow = getCurrentWindow();

// State
let activeMode = 'copy'; // 'copy' | 'delete'
let isMiniMode = false;
let miniViewType = 'none'; // 'none' | 'copy' | 'delete'
let miniAutoCloseTimer = null;
let mtThreads = 16; // number (1..128) or null when Off
let conflictMode = 'ask'; // 'ask' | 'overwrite' | 'skip' | 'newer' | 'smart'
let sourceItems = []; // Array<{ path: string, is_dir: boolean }>
let destPath = '';
let deleteItems = []; // Array<{ path: string, is_dir: boolean }>
let isRunning = false;
let isCheckingConflicts = false;
let isDeleting = false;
let conflictResolver = null;

// DOM Elements — Shells & Titlebar
const appShell = document.getElementById('app-shell');
const miniShell = document.getElementById('mini-shell');
const miniDeleteShell = document.getElementById('mini-delete-shell');
const tabCopy = document.getElementById('tab-copy');
const tabDelete = document.getElementById('tab-delete');
const deleteTabBadge = document.getElementById('delete-tab-badge');
const viewCopy = document.getElementById('view-copy');
const viewDelete = document.getElementById('view-delete');

// DOM Elements — Copy Mode
const mtPresets = document.querySelectorAll('.mt-preset');
const inputMtCustom = document.getElementById('input-mt-custom');
const selectConflictMode = document.getElementById('select-conflict-mode');
const btnConflictHelp = document.getElementById('btn-conflict-help');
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
const deleteSpeedText = document.getElementById('delete-speed-text');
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
const conflictModal = document.getElementById('conflict-modal');
const btnConflictX = document.getElementById('btn-conflict-x');
const btnConflictCancel = document.getElementById('btn-conflict-cancel');
const conflictSummary = document.getElementById('conflict-summary');
const conflictStats = document.getElementById('conflict-stats');
const conflictMirWarning = document.getElementById('conflict-mir-warning');
const conflictSampleCount = document.getElementById('conflict-sample-count');
const conflictList = document.getElementById('conflict-list');
const conflictMoreNote = document.getElementById('conflict-more-note');
const conflictActionButtons = document.querySelectorAll('[data-conflict-action]');
const conflictHelpModal = document.getElementById('conflict-help-modal');
const btnConflictHelpX = document.getElementById('btn-conflict-help-x');
const btnConflictHelpClose = document.getElementById('btn-conflict-help-close');
const terminalDrawer = document.getElementById('terminal-drawer');
const tabDrawerSpeed = document.getElementById('tab-drawer-speed');
const tabDrawerLog = document.getElementById('tab-drawer-log');
const speedPanel = document.getElementById('speed-panel');
const speedChartCanvas = document.getElementById('speed-chart-canvas');
const miniSpeedCanvas = document.getElementById('mini-speed-canvas');
const chartSpeedCurrent = document.getElementById('chart-speed-current');
const chartSpeedAvg = document.getElementById('chart-speed-avg');
const chartSpeedPeak = document.getElementById('chart-speed-peak');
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

// DOM Elements — Mini Delete Mode
const btnMiniDelExpand = document.getElementById('btn-mini-del-expand');
const miniDelSpeedCanvas = document.getElementById('mini-del-speed-canvas');
const miniDelTargetBadge = document.getElementById('mini-del-target-badge');
const miniDelTargetPath = document.getElementById('mini-del-target-path');
const miniDelTargetWarn = document.getElementById('mini-del-target-warn');
const miniDelStatusText = document.getElementById('mini-del-status-text');
const miniDelPercentText = document.getElementById('mini-del-percent-text');
const miniDelProgressFill = document.getElementById('mini-del-progress-fill');
const miniDelResultBadge = document.getElementById('mini-del-result-badge');
const chkMiniDelAutoClose = document.getElementById('chk-mini-del-autoclose');
const btnMiniDelCancel = document.getElementById('btn-mini-del-cancel');
const btnMiniDelApply = document.getElementById('btn-mini-del-apply');
const btnMiniDelDone = document.getElementById('btn-mini-del-done');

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
document.getElementById('mini-del-win-min').addEventListener('click', () => appWindow.minimize());
document.getElementById('mini-del-win-close').addEventListener('click', () => appWindow.close());

const VALID_CONFLICT_MODES = ['ask', 'overwrite', 'skip', 'newer', 'smart'];

// Preferences Persistence
function savePrefs() {
  try {
    const prefs = {
      mtThreads,
      flagZ: document.getElementById('flag-z').checked,
      flagE: document.getElementById('flag-e').checked,
      miniAutoClose: chkMiniAutoClose.checked,
      conflictMode,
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
      chkMiniDelAutoClose.checked = prefs.miniAutoClose;
    }
    if (typeof prefs.conflictMode === 'string' && VALID_CONFLICT_MODES.includes(prefs.conflictMode)) {
      conflictMode = prefs.conflictMode;
    } else {
      conflictMode = 'ask';
    }
    selectConflictMode.value = conflictMode;
  } catch {
    // Ignore parse errors
  }
}

selectConflictMode.addEventListener('change', () => {
  const val = selectConflictMode.value;
  conflictMode = VALID_CONFLICT_MODES.includes(val) ? val : 'ask';
  savePrefs();
});

document.getElementById('flag-z').addEventListener('change', savePrefs);
document.getElementById('flag-e').addEventListener('change', savePrefs);
chkMiniAutoClose.addEventListener('change', () => {
  chkMiniDelAutoClose.checked = chkMiniAutoClose.checked;
  savePrefs();
});
chkMiniDelAutoClose.addEventListener('change', () => {
  chkMiniAutoClose.checked = chkMiniDelAutoClose.checked;
  savePrefs();
});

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

  if (!isRunning && !isDeleting && chartPoints.length === 0) {
    chartMode = isCopy ? 'copy' : 'delete';
    chartTheme = isCopy ? 'blue' : 'red';
    requestAnimationFrame(renderActiveSpeedChart);
  }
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

// Bottom Drawer Tabs, Windows-Style Speed Chart Engine & Ring-Buffer Logger
let activeDrawerTab = 'speed'; // 'speed' | 'log'
let chartMode = 'copy'; // 'copy' | 'delete'
let chartPoints = []; // Array<{ pct: number, speed: number }>
let chartPct = 0;
let currentSpeedVal = 0;
let avgSpeedVal = 0;
let peakSpeedVal = 0;
let chartTheme = 'blue'; // 'blue' | 'green' | 'amber' | 'red' | 'muted'

const CHART_PALETTES = {
  blue: {
    backdrop: 'rgba(97, 175, 239, 0.16)',
    fillTop: 'rgba(94, 200, 248, 0.85)',
    fillBot: 'rgba(94, 200, 248, 0.42)',
    stroke: '#7fd6ff',
  },
  green: {
    backdrop: 'rgba(152, 195, 121, 0.16)',
    fillTop: 'rgba(152, 195, 121, 0.82)',
    fillBot: 'rgba(152, 195, 121, 0.38)',
    stroke: '#b5dc98',
  },
  amber: {
    backdrop: 'rgba(229, 192, 123, 0.16)',
    fillTop: 'rgba(229, 192, 123, 0.82)',
    fillBot: 'rgba(229, 192, 123, 0.38)',
    stroke: '#f0d295',
  },
  red: {
    backdrop: 'rgba(224, 108, 117, 0.18)',
    fillTop: 'rgba(224, 108, 117, 0.84)',
    fillBot: 'rgba(224, 108, 117, 0.42)',
    stroke: '#f28b94',
  },
  muted: {
    backdrop: 'rgba(132, 139, 152, 0.14)',
    fillTop: 'rgba(132, 139, 152, 0.55)',
    fillBot: 'rgba(132, 139, 152, 0.24)',
    stroke: '#a0a8b7',
  },
};

function formatSpeedLabel(val) {
  if (chartMode === 'delete') {
    const rounded = val >= 10 ? Math.round(val).toLocaleString() : val.toFixed(1);
    return `${rounded} items/s`;
  }
  return `${val.toFixed(1)} MB/s`;
}

function drawWindowsSpeedChart(canvas, compact = false) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const w = rect.width;
  const h = rect.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle vertical + horizontal Windows-style grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.lineWidth = 1;
  const cols = 10;
  for (let i = 1; i < cols; i++) {
    const x = Math.round((w / cols) * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  const rows = compact ? 3 : 4;
  for (let i = 1; i < rows; i++) {
    const y = Math.round((h / rows) * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const palette = CHART_PALETTES[chartTheme] || CHART_PALETTES.blue;
  const progressRatio = Math.max(0, Math.min(100, chartPct)) / 100;
  const progressX = progressRatio * w;
  const yMax = Math.max(peakSpeedVal, currentSpeedVal, 1) * 1.35;

  const padTop = compact ? 4 : 6;
  const padBot = 2;
  const usableH = Math.max(4, h - padTop - padBot);
  const speedToY = (val) => padTop + usableH - (Math.max(0, val) / yMax) * usableH;

  // Translucent progress region backdrop (0% -> current %)
  if (progressX > 0.5) {
    ctx.fillStyle = palette.backdrop;
    ctx.fillRect(0, 0, progressX, h);
  }

  // Bright filled speed curve up to progressX (crisp segments preserving exact peaks & dips)
  if (chartPoints.length > 0 && progressX > 0.5) {
    const pts = chartPoints.map((pt) => ({
      x: (Math.max(0, Math.min(100, pt.pct)) / 100) * w,
      y: speedToY(pt.speed),
    }));
    const lastCommitted = pts[pts.length - 1];
    if (progressX > lastCommitted.x + 0.5) {
      pts.push({ x: progressX, y: speedToY(currentSpeedVal) });
    }

    const areaGrad = ctx.createLinearGradient(0, padTop, 0, h);
    areaGrad.addColorStop(0, palette.fillTop);
    areaGrad.addColorStop(1, palette.fillBot);

    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    const lastPt = pts[pts.length - 1];
    ctx.lineTo(lastPt.x, h);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Crisp top curve stroke
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = compact ? 1.3 : 1.6;
    ctx.stroke();
  }

  // Full-width horizontal live-speed indicator line (Windows style)
  const lineY = Math.round(Math.max(padTop, Math.min(h - padBot, speedToY(currentSpeedVal)))) + 0.5;
  ctx.strokeStyle = 'rgba(240, 244, 248, 0.9)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, lineY);
  ctx.lineTo(w, lineY);
  ctx.stroke();

  // "Speed: XX.X MB/s" label tracking above (or below if near top) the horizontal line
  const label = `Speed: ${formatSpeedLabel(currentSpeedVal)}`;
  ctx.font = compact
    ? '10.5px "Segoe UI", system-ui, sans-serif'
    : '11px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  const showBelow = lineY < (compact ? 18 : 20);
  ctx.textBaseline = showBelow ? 'top' : 'bottom';
  const textY = showBelow ? lineY + 4 : lineY - 4;

  ctx.fillStyle = 'rgba(15, 17, 22, 0.78)';
  ctx.fillText(label, w - 7, textY + 1);
  ctx.fillStyle = '#e6edf3';
  ctx.fillText(label, w - 8, textY);
}

function renderActiveSpeedChart() {
  chartSpeedCurrent.textContent = formatSpeedLabel(currentSpeedVal);
  chartSpeedAvg.textContent = formatSpeedLabel(avgSpeedVal);
  chartSpeedPeak.textContent = formatSpeedLabel(peakSpeedVal);

  if (miniViewType === 'copy') {
    drawWindowsSpeedChart(miniSpeedCanvas, true);
  } else if (miniViewType === 'delete') {
    drawWindowsSpeedChart(miniDelSpeedCanvas, true);
  } else if (activeDrawerTab === 'speed' && !terminalDrawer.classList.contains('collapsed')) {
    drawWindowsSpeedChart(speedChartCanvas, false);
  }
}

function resetSpeedChart(mode = 'copy') {
  chartMode = mode;
  chartPoints = [];
  chartPct = 0;
  currentSpeedVal = 0;
  avgSpeedVal = 0;
  peakSpeedVal = 0;
  chartTheme = mode === 'delete' ? 'red' : 'blue';
  requestAnimationFrame(renderActiveSpeedChart);
}

function recordSpeedSample(pct, instantSpeed, avgSpeed) {
  chartPct = Math.max(0, Math.min(100, pct || 0));
  currentSpeedVal = Math.max(0, instantSpeed || 0);
  avgSpeedVal = Math.max(0, avgSpeed != null ? avgSpeed : currentSpeedVal);
  if (currentSpeedVal > peakSpeedVal) {
    peakSpeedVal = currentSpeedVal;
  }

  if (chartPoints.length === 0) {
    if (chartPct > 0 || currentSpeedVal > 0) {
      chartPoints.push({ pct: 0, speed: currentSpeedVal });
      if (chartPct > 0.05) {
        chartPoints.push({ pct: chartPct, speed: currentSpeedVal });
      }
    }
  } else {
    const prev = chartPoints[chartPoints.length - 1];
    // Never overwrite previously committed points; only append as progress advances
    if (chartPct > prev.pct + 0.05 || (chartPct >= 100 && prev.pct < 100)) {
      chartPoints.push({ pct: chartPct, speed: currentSpeedVal });
    }
  }

  renderActiveSpeedChart();
}

function switchDrawerTab(tab) {
  activeDrawerTab = tab;
  const isSpeed = tab === 'speed';
  tabDrawerSpeed.classList.toggle('active', isSpeed);
  tabDrawerSpeed.setAttribute('aria-selected', String(isSpeed));
  tabDrawerLog.classList.toggle('active', !isSpeed);
  tabDrawerLog.setAttribute('aria-selected', String(!isSpeed));

  speedPanel.classList.toggle('hidden', !isSpeed);
  logOutput.classList.toggle('hidden', isSpeed);

  if (!terminalDrawer.classList.contains('collapsed')) {
    if (isSpeed) {
      requestAnimationFrame(renderActiveSpeedChart);
    } else {
      flushLogToDom(true);
    }
  }
}

tabDrawerSpeed.addEventListener('click', () => {
  if (terminalDrawer.classList.contains('collapsed')) {
    terminalDrawer.classList.remove('collapsed');
    btnToggleLog.textContent = 'Minimize';
  }
  switchDrawerTab('speed');
});

tabDrawerLog.addEventListener('click', () => {
  if (terminalDrawer.classList.contains('collapsed')) {
    terminalDrawer.classList.remove('collapsed');
    btnToggleLog.textContent = 'Minimize';
  }
  switchDrawerTab('log');
});

window.addEventListener('resize', () => {
  requestAnimationFrame(renderActiveSpeedChart);
});

const MAX_LOG_LINES = 600;
let logLines = [];
let droppedLogLines = 0;
let logRenderScheduled = false;
let lastLogRenderAt = 0;

function flushLogToDom(forceScroll = false) {
  logRenderScheduled = false;
  lastLogRenderAt = performance.now();

  if (terminalDrawer.classList.contains('collapsed') || activeDrawerTab !== 'log') {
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
  if (
    terminalDrawer.classList.contains('collapsed') ||
    activeDrawerTab !== 'log' ||
    logRenderScheduled
  ) {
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
  switchDrawerTab('log');
}

document.getElementById('btn-clear-log').addEventListener('click', clearLogs);

btnToggleLog.addEventListener('click', () => {
  const collapsed = terminalDrawer.classList.toggle('collapsed');
  btnToggleLog.textContent = collapsed ? 'Expand' : 'Minimize';
  if (!collapsed) {
    if (activeDrawerTab === 'log') {
      flushLogToDom(true);
    } else {
      requestAnimationFrame(renderActiveSpeedChart);
    }
  }
});

requestAnimationFrame(renderActiveSpeedChart);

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
    if (!conflictHelpModal.classList.contains('hidden')) {
      closeConflictHelpModal();
    } else if (!conflictModal.classList.contains('hidden')) {
      resolveConflictModal(null);
    } else if (!deleteConfirmModal.classList.contains('hidden')) {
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

// Conflict Resolution & Comparison Modals
function formatDateTime(epochMs) {
  if (!epochMs || epochMs <= 0) return 'Unknown';
  const d = new Date(epochMs);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatSizeDelta(srcBytes, destBytes) {
  if (srcBytes === destBytes) return '';
  const diff = srcBytes - destBytes;
  const sign = diff > 0 ? '+' : '-';
  return `${sign}${formatBytes(Math.abs(diff))}`;
}

function describeConflictMode(mode) {
  switch (mode) {
    case 'overwrite':
      return 'Replace All (/IS /IT)';
    case 'skip':
      return 'Skip Existing (/XC /XN /XO)';
    case 'newer':
      return 'Replace If Newer (/XO)';
    default:
      return 'Smart Sync (Robocopy Default)';
  }
}

function addConflictStatPill(label, variantClass) {
  const pill = document.createElement('span');
  pill.className = `conflict-stat-pill ${variantClass}`;
  pill.textContent = label;
  conflictStats.appendChild(pill);
}

function renderConflictModal(report) {
  conflictSummary.textContent = `The destination already has ${pluralize(report.total_conflicts, 'file')} with the same names:`;
  conflictStats.innerHTML = '';

  if (report.newer_src_count > 0) {
    addConflictStatPill(`${report.newer_src_count} newer in source`, 'newer');
  }
  if (report.older_src_count > 0) {
    addConflictStatPill(`${report.older_src_count} older in source`, 'older');
  }
  if (report.diff_size_count > 0) {
    addConflictStatPill(`${report.diff_size_count} different size`, 'diff');
  }
  if (report.same_count > 0) {
    addConflictStatPill(`${report.same_count} identical`, 'same');
  }
  if (report.existing_folders > 0) {
    addConflictStatPill(`${pluralize(report.existing_folders, 'folder')} to merge`, 'folder');
  }

  const mirrorActive = document.getElementById('flag-mir').checked;
  conflictMirWarning.classList.toggle('hidden', !mirrorActive);

  const samples = report.samples || [];
  conflictSampleCount.textContent = report.total_conflicts > samples.length
    ? `Showing ${samples.length} of ${report.total_conflicts}`
    : `${samples.length} ${samples.length === 1 ? 'file' : 'files'}`;

  conflictList.innerHTML = '';
  for (const item of samples) {
    const li = document.createElement('li');
    li.className = 'conflict-item';

    const topRow = document.createElement('div');
    topRow.className = 'conflict-item-top';

    const pathSpan = document.createElement('span');
    pathSpan.className = 'conflict-item-path';
    pathSpan.textContent = item.rel_path || item.name;
    pathSpan.title = item.rel_path || item.name;

    const badges = document.createElement('div');
    badges.className = 'conflict-item-badges';

    const statusBadge = document.createElement('span');
    if (item.status === 'newer_source') {
      statusBadge.className = 'cbadge newer';
      statusBadge.textContent = 'Source Newer';
    } else if (item.status === 'older_source') {
      statusBadge.className = 'cbadge older';
      statusBadge.textContent = 'Dest Newer';
    } else if (item.status === 'different') {
      statusBadge.className = 'cbadge diff';
      statusBadge.textContent = 'Different Size';
    } else {
      statusBadge.className = 'cbadge same';
      statusBadge.textContent = 'Identical';
    }
    badges.appendChild(statusBadge);

    const deltaText = formatSizeDelta(item.src_size, item.dest_size);
    if (deltaText) {
      const deltaBadge = document.createElement('span');
      deltaBadge.className = 'cbadge size-delta';
      deltaBadge.textContent = deltaText;
      deltaBadge.title = 'Source size difference vs Destination';
      badges.appendChild(deltaBadge);
    }

    topRow.appendChild(pathSpan);
    topRow.appendChild(badges);

    const metaRow = document.createElement('div');
    metaRow.className = 'conflict-meta-row';

    const srcSide = document.createElement('div');
    srcSide.className = 'conflict-meta-side';
    const srcLabel = document.createElement('strong');
    srcLabel.textContent = 'SRC: ';
    srcSide.appendChild(srcLabel);
    srcSide.appendChild(document.createTextNode(`${formatBytes(item.src_size)} · ${formatDateTime(item.src_modified_ms)}`));

    const dstSide = document.createElement('div');
    dstSide.className = 'conflict-meta-side';
    const dstLabel = document.createElement('strong');
    dstLabel.textContent = 'DST: ';
    dstSide.appendChild(dstLabel);
    dstSide.appendChild(document.createTextNode(`${formatBytes(item.dest_size)} · ${formatDateTime(item.dest_modified_ms)}`));

    metaRow.appendChild(srcSide);
    metaRow.appendChild(dstSide);

    li.appendChild(topRow);
    li.appendChild(metaRow);
    conflictList.appendChild(li);
  }

  const remaining = report.total_conflicts - samples.length;
  if (remaining > 0) {
    conflictMoreNote.textContent = `+ ${pluralize(remaining, 'more conflicting file')} not shown (your chosen action applies to all ${report.total_conflicts} files).`;
    conflictMoreNote.classList.remove('hidden');
  } else {
    conflictMoreNote.classList.add('hidden');
  }
}

async function resolveConflictModal(action) {
  conflictModal.classList.add('hidden');
  if (isMiniMode && miniViewType === 'copy') {
    await invoke('set_window_mode', { mode: 'paste' }).catch(() => {});
    requestAnimationFrame(renderActiveSpeedChart);
  }
  if (conflictResolver) {
    const resolve = conflictResolver;
    conflictResolver = null;
    resolve(action);
  }
}

async function promptConflictResolution(report) {
  renderConflictModal(report);
  conflictModal.classList.remove('hidden');
  if (isMiniMode && miniViewType === 'copy') {
    await invoke('set_window_mode', { mode: 'conflict' }).catch(() => {});
  }
  return new Promise((resolve) => {
    conflictResolver = resolve;
  });
}

conflictActionButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.getAttribute('data-conflict-action');
    if (action) {
      resolveConflictModal(action);
    }
  });
});

btnConflictX.addEventListener('click', () => resolveConflictModal(null));
btnConflictCancel.addEventListener('click', () => resolveConflictModal(null));
conflictModal.addEventListener('click', (e) => {
  if (e.target === conflictModal) {
    resolveConflictModal(null);
  }
});

function openConflictHelpModal() {
  conflictHelpModal.classList.remove('hidden');
}

function closeConflictHelpModal() {
  conflictHelpModal.classList.add('hidden');
}

btnConflictHelp.addEventListener('click', openConflictHelpModal);
btnConflictHelpX.addEventListener('click', closeConflictHelpModal);
btnConflictHelpClose.addEventListener('click', closeConflictHelpModal);
conflictHelpModal.addEventListener('click', (e) => {
  if (e.target === conflictHelpModal) {
    closeConflictHelpModal();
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
  miniViewType = 'copy';
  appShell.classList.add('hidden');
  miniDeleteShell.classList.add('hidden');
  miniShell.classList.remove('hidden');
  updateMiniHeaderAndRoute();
  if (resizeWindow) {
    await invoke('set_window_mode', { mode: 'paste' });
  }
  requestAnimationFrame(renderActiveSpeedChart);
}

function updateMiniDeleteTargetUI() {
  if (deleteItems.length === 0) {
    miniDelTargetBadge.className = 'item-badge file';
    miniDelTargetBadge.textContent = 'NONE';
    miniDelTargetPath.textContent = 'No item selected';
    miniDelTargetPath.title = '';
    miniDelTargetWarn.classList.add('hidden');
    btnMiniDelApply.disabled = true;
    return;
  }

  const first = deleteItems[0];
  const isDir = first.is_dir;
  miniDelTargetBadge.className = `item-badge ${isDir ? 'dir-danger' : 'file'}`;
  miniDelTargetBadge.textContent = isDir ? 'FOLDER' : 'FILE';
  const label = deleteItems.length === 1 ? first.path : `${deleteItems.length} items (${first.path} ...)`;
  miniDelTargetPath.textContent = label;
  miniDelTargetPath.title = label;
  miniDelTargetWarn.classList.toggle('hidden', !deleteItems.some((i) => i.is_dir));
  btnMiniDelApply.disabled = isDeleting;
}

async function enterMiniDeleteMode(resizeWindow = true) {
  isMiniMode = true;
  miniViewType = 'delete';
  appShell.classList.add('hidden');
  miniShell.classList.add('hidden');
  miniDeleteShell.classList.remove('hidden');
  updateMiniDeleteTargetUI();
  if (resizeWindow) {
    await invoke('set_window_mode', { mode: 'delete' });
  }
  resetSpeedChart('delete');
  requestAnimationFrame(renderActiveSpeedChart);
}

async function exitMiniMode() {
  if (miniAutoCloseTimer) {
    clearTimeout(miniAutoCloseTimer);
    miniAutoCloseTimer = null;
  }
  const wasDelete = miniViewType === 'delete';
  isMiniMode = false;
  miniViewType = 'none';
  miniShell.classList.add('hidden');
  miniDeleteShell.classList.add('hidden');
  appShell.classList.remove('hidden');
  if (wasDelete) {
    switchMode('delete');
  }
  await invoke('set_window_mode', { mode: 'normal' });
  requestAnimationFrame(renderActiveSpeedChart);
}

btnMiniExpand.addEventListener('click', () => exitMiniMode());
btnMiniDone.addEventListener('click', () => appWindow.close());
miniResultBadge.addEventListener('click', async () => {
  await exitMiniMode();
  expandAndScrollLog();
});

btnMiniDelExpand.addEventListener('click', () => exitMiniMode());
btnMiniDelCancel.addEventListener('click', () => appWindow.close());
btnMiniDelDone.addEventListener('click', () => appWindow.close());
miniDelResultBadge.addEventListener('click', async () => {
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

function revealMainWindow() {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      invoke('show_main_window').catch(() => {});
    });
  });
}

async function initAppInfoAndAutoUpdate() {
  loadPrefs();
  refreshContextMenuStatus(false);

  let startupCtx = { mode: 'normal', sources: [], destination: '', auto_start: false };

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
    startupCtx = await invoke('get_startup_context');
    if (startupCtx.mode === 'paste') {
      if (startupCtx.destination) {
        setDestination(startupCtx.destination);
      }
      if (startupCtx.sources && startupCtx.sources.length > 0) {
        await addSourcePaths(startupCtx.sources);
      }
      await enterMiniMode(false);
    } else if (startupCtx.mode === 'delete') {
      switchMode('delete');
      if (startupCtx.sources && startupCtx.sources.length > 0) {
        await addDeletePaths(startupCtx.sources);
      }
      await enterMiniDeleteMode(false);
    }
  } catch {
    // Ignore startup context errors
  } finally {
    // Reveal the window once the dark shell and initial mode DOM have painted
    revealMainWindow();
  }

  if (startupCtx.mode === 'paste') {
    if (startupCtx.auto_start && sourceItems.length > 0 && destPath) {
      await startCopyOperation();
    } else {
      miniStatusText.textContent = 'Clipboard has no files/folders — copy with Ctrl+C first';
      btnMiniRetry.textContent = 'Read Clipboard';
      btnMiniRetry.classList.remove('hidden');
      btnMiniDone.classList.remove('hidden');
    }
  }

  setTimeout(() => {
    runUpdateCheck(true);
  }, 1500);
}

initAppInfoAndAutoUpdate();

async function executeDeleteOperation() {
  if (isDeleting || deleteItems.length === 0) return;

  if (miniAutoCloseTimer) {
    clearTimeout(miniAutoCloseTimer);
    miniAutoCloseTimer = null;
  }

  isDeleting = true;
  btnApplyDelete.disabled = true;
  deleteResultBadge.className = 'result-badge hidden';
  deleteResultBadge.textContent = '';
  deletePercentText.textContent = '0%';
  deleteSpeedText.textContent = '0 items/s';
  deleteProgressFill.style.width = '';
  deleteProgressFill.classList.add('indeterminate');
  deleteStatusText.textContent = 'Calculating folder contents...';
  resetSpeedChart('delete');

  if (miniViewType === 'delete') {
    btnMiniDelApply.disabled = true;
    btnMiniDelCancel.disabled = true;
    miniDelResultBadge.className = 'result-badge hidden';
    miniDelResultBadge.textContent = '';
    miniDelPercentText.textContent = '0%';
    miniDelProgressFill.style.width = '';
    miniDelProgressFill.classList.add('indeterminate');
    miniDelStatusText.textContent = 'Calculating folder contents...';
  }

  appendLog(`[DELETE] Starting deletion of ${pluralize(deleteItems.length, 'item')}...`);

  try {
    await invoke('delete_paths', { paths: deleteItems.map((i) => i.path) });
  } catch (err) {
    isDeleting = false;
    btnApplyDelete.disabled = deleteItems.length === 0;
    deleteProgressFill.classList.remove('indeterminate');
    deleteStatusText.textContent = `Error: ${err}`;

    if (miniViewType === 'delete') {
      btnMiniDelApply.disabled = deleteItems.length === 0;
      btnMiniDelCancel.disabled = false;
      miniDelProgressFill.classList.remove('indeterminate');
      miniDelStatusText.textContent = `Error: ${err}`;
    }

    appendLog(`[ERROR] ${err}`);
  }
}

btnConfirmExecute.addEventListener('click', async () => {
  if (isDeleting || deleteItems.length === 0) return;
  closeDeleteModal();
  await executeDeleteOperation();
});

btnMiniDelApply.addEventListener('click', executeDeleteOperation);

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
  if (isRunning || isCheckingConflicts) return;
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

  const restartable = document.getElementById('flag-z').checked;
  const subdirs = document.getElementById('flag-e').checked;
  const mirror = document.getElementById('flag-mir').checked;
  const recursive = subdirs || mirror;
  const sourcePaths = sourceItems.map((item) => item.path);

  let effectiveConflictMode = conflictMode;

  if (conflictMode === 'ask') {
    isCheckingConflicts = true;
    btnStart.disabled = true;
    progressFill.classList.remove('success', 'warn', 'danger');
    progressFill.style.width = '';
    progressFill.classList.add('indeterminate');
    statusText.textContent = 'Checking destination for duplicate files...';

    if (isMiniMode) {
      updateMiniHeaderAndRoute();
      miniProgressFill.classList.remove('success', 'warn', 'danger');
      miniProgressFill.style.width = '';
      miniProgressFill.classList.add('indeterminate');
      miniStatusText.textContent = 'Checking destination for duplicate files...';
      btnMiniRetry.classList.add('hidden');
      btnMiniDone.classList.add('hidden');
    }

    let report = null;
    try {
      report = await invoke('check_copy_conflicts', {
        sources: sourcePaths,
        destination: destPath,
        recursive,
      });
    } catch {
      report = null;
    } finally {
      isCheckingConflicts = false;
    }

    if (report && report.total_conflicts > 0) {
      progressFill.classList.remove('indeterminate');
      statusText.textContent = `Waiting for conflict decision (${pluralize(report.total_conflicts, 'duplicate file')})...`;
      if (isMiniMode) {
        miniProgressFill.classList.remove('indeterminate');
        miniStatusText.textContent = `Found ${pluralize(report.total_conflicts, 'duplicate file')} — choose action...`;
      }

      const chosen = await promptConflictResolution(report);
      if (!chosen) {
        btnStart.disabled = false;
        statusText.textContent = 'Copy cancelled — duplicate files were not modified.';
        if (isMiniMode) {
          miniStatusText.textContent = 'Copy cancelled — duplicate files were not modified.';
          btnMiniStop.classList.add('hidden');
          btnMiniRetry.textContent = 'Start';
          btnMiniRetry.classList.remove('hidden');
          btnMiniDone.classList.remove('hidden');
        }
        return;
      }
      effectiveConflictMode = chosen;
    } else {
      effectiveConflictMode = 'smart';
    }
  }

  isRunning = true;
  btnStart.disabled = true;
  btnCancel.classList.remove('hidden');
  copyResultBadge.className = 'result-badge hidden';
  copyResultBadge.textContent = '';
  progressFill.classList.remove('indeterminate', 'success', 'warn', 'danger');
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
  appendLog(`[CONFLICT] Mode: ${describeConflictMode(effectiveConflictMode)}`);
  resetSpeedChart('copy');

  const options = {
    sources: sourcePaths,
    destination: destPath,
    mt_threads: mtThreads,
    restartable,
    subdirs,
    mirror,
    conflict_mode: effectiveConflictMode,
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

  miniDelResultBadge.className = `result-badge ${variant}`;
  miniDelResultBadge.textContent = label;
  miniDelResultBadge.title = `${tooltip} (Click to open Full UI & Output Log)`;
}

function resetRunState(message, outcome = 'success') {
  isRunning = false;
  btnStart.disabled = false;
  btnCancel.classList.add('hidden');
  progressFill.classList.remove('indeterminate', 'success', 'warn', 'danger');
  miniProgressFill.classList.remove('indeterminate', 'success', 'warn', 'danger');

  if (outcome === 'success') {
    chartTheme = 'green';
    chartPct = 100;
    progressFill.classList.add('success');
    progressFill.style.width = '100%';
    copyPercentText.textContent = '100%';
    miniProgressFill.classList.add('success');
    miniProgressFill.style.width = '100%';
    miniPercentText.textContent = '100%';
  } else if (outcome === 'warn') {
    chartTheme = 'amber';
    chartPct = 100;
    progressFill.classList.add('warn');
    progressFill.style.width = '100%';
    copyPercentText.textContent = '100%';
    miniProgressFill.classList.add('warn');
    miniProgressFill.style.width = '100%';
    miniPercentText.textContent = '100%';
  } else if (outcome === 'error') {
    chartTheme = 'red';
    progressFill.classList.add('danger');
    miniProgressFill.classList.add('danger');
  } else {
    chartTheme = 'muted';
  }

  requestAnimationFrame(renderActiveSpeedChart);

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
  const instSpeed = p.speed_mbs || 0;
  const avgSpd = p.avg_speed_mbs != null ? p.avg_speed_mbs : instSpeed;
  const speedStr = `${instSpeed.toFixed(1)} MB/s`;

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

  recordSpeedSample(pct, instSpeed, avgSpd);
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
  const pctWidth = `${pct.toFixed(1)}%`;
  const pctText = `${Math.round(pct)}%`;
  const instItems = p.speed_items_sec || 0;
  const avgItems = p.avg_items_sec != null ? p.avg_items_sec : instItems;

  deleteProgressFill.classList.remove('indeterminate');
  deleteProgressFill.style.width = pctWidth;
  deletePercentText.textContent = pctText;
  deleteSpeedText.textContent = `${instItems >= 10 ? Math.round(instItems).toLocaleString() : instItems.toFixed(1)} items/s`;

  const currentPart = p.current_path ? ` — ${p.current_path}` : '';
  const statusLine = `Deleting (${p.deleted_items}/${p.total_items} items)${currentPart}`;
  deleteStatusText.textContent = statusLine;

  if (miniViewType === 'delete') {
    miniDelProgressFill.classList.remove('indeterminate');
    miniDelProgressFill.style.width = pctWidth;
    miniDelPercentText.textContent = pctText;
    miniDelStatusText.textContent = statusLine;
  }

  recordSpeedSample(pct, instItems, avgItems);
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
  if (miniViewType === 'delete') {
    miniDelProgressFill.classList.remove('indeterminate');
    miniDelProgressFill.style.width = '100%';
    miniDelPercentText.textContent = '100%';
    btnMiniDelCancel.classList.add('hidden');
    btnMiniDelApply.classList.add('hidden');
    btnMiniDelDone.classList.remove('hidden');
  }

  const okCount = (summary.deleted_paths || []).length;
  const errCount = (summary.failed_paths || []).length;
  let finalMsg = '';
  if (errCount === 0) {
    chartTheme = 'green';
    chartPct = 100;
    setDeleteResultBadge('success', `✓ DELETED (${okCount})`, `${pluralize(okCount, 'item')} permanently deleted`);
    finalMsg = `Done: ${pluralize(okCount, 'item')} permanently deleted.`;
  } else if (okCount > 0) {
    chartTheme = 'amber';
    chartPct = 100;
    setDeleteResultBadge('warn', `⚠ PARTIAL (${errCount} err)`, `${okCount} deleted, ${errCount} failed`);
    finalMsg = `Done: ${okCount} deleted, ${errCount} failed (check Output Log).`;
  } else {
    chartTheme = 'red';
    setDeleteResultBadge('error', `✕ FAILED (${errCount})`, `All ${errCount} items failed to delete`);
    finalMsg = `Done: ${okCount} deleted, ${errCount} failed (check Output Log).`;
  }

  requestAnimationFrame(renderActiveSpeedChart);

  deleteStatusText.textContent = finalMsg;
  if (miniViewType === 'delete') {
    miniDelStatusText.textContent = finalMsg;
    if (errCount === 0 && chkMiniDelAutoClose.checked) {
      miniAutoCloseTimer = setTimeout(() => {
        appWindow.close();
      }, 1500);
    }
  }
});
