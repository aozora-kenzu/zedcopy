use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, Size, State};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Mutex;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const GITHUB_REPO: &str = "aozora-kenzu/zedcopy";

#[derive(Serialize, Clone, Default)]
pub struct StartupContext {
    pub mode: String,
    pub sources: Vec<String>,
    pub destination: String,
    pub auto_start: bool,
}

#[derive(Serialize)]
pub struct ContextMenuStatus {
    pub paste_enabled: bool,
    pub delete_enabled: bool,
    pub registered_exe: Option<String>,
    pub current_exe: String,
    pub path_mismatch: bool,
}

struct AppState {
    cancel_tx: Arc<Mutex<Option<tokio::sync::oneshot::Sender<()>>>>,
    startup_context: StartupContext,
}

#[derive(Deserialize)]
pub struct CopyOptions {
    pub sources: Vec<String>,
    pub destination: String,
    pub mt_threads: Option<u8>,
    pub restartable: bool,
    pub subdirs: bool,
    pub mirror: bool,
    #[serde(default)]
    pub conflict_mode: String,
}

#[derive(Serialize, Clone)]
pub struct ConflictItem {
    pub rel_path: String,
    pub name: String,
    pub src_size: u64,
    pub dest_size: u64,
    pub src_modified_ms: i64,
    pub dest_modified_ms: i64,
    pub status: String,
}

#[derive(Serialize, Clone)]
pub struct ConflictReport {
    pub total_conflicts: u64,
    pub same_count: u64,
    pub newer_src_count: u64,
    pub older_src_count: u64,
    pub diff_size_count: u64,
    pub existing_folders: u64,
    pub samples: Vec<ConflictItem>,
}

#[derive(Serialize)]
pub struct PathInfo {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub exists: bool,
}

#[derive(Serialize, Clone)]
pub struct DeleteSummary {
    pub deleted_paths: Vec<String>,
    pub failed_paths: Vec<String>,
}

#[derive(Serialize, Clone)]
pub struct CopyProgress {
    pub percent: f64,
    pub done_files: u64,
    pub total_files: u64,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub speed_mbs: f64,
    pub avg_speed_mbs: f64,
    pub current_file: String,
}

#[derive(Serialize, Clone)]
pub struct RobocopyDone {
    pub exit_code: i32,
    pub done_files: u64,
    pub total_files: u64,
    pub done_bytes: u64,
    pub error_count: u64,
    pub cancelled: bool,
}

#[derive(Serialize, Clone)]
pub struct DeleteProgress {
    pub percent: f64,
    pub deleted_items: u64,
    pub total_items: u64,
    pub speed_items_sec: f64,
    pub avg_items_sec: f64,
    pub current_path: String,
}

#[derive(Serialize)]
pub struct AppInfo {
    pub version: String,
    pub app_folder: String,
    pub github_url: String,
}

#[derive(Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub download_url: Option<String>,
    pub release_url: String,
    pub release_notes: Option<String>,
    pub message: String,
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    let app_folder = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
        .unwrap_or_else(|| ".".to_string());

    AppInfo {
        version: format!("v{}", APP_VERSION),
        app_folder,
        github_url: format!("https://github.com/{}", GITHUB_REPO),
    }
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
        return Err("Unsupported URL scheme.".to_string());
    }

    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL: {}", e))?;
    }

    #[cfg(not(windows))]
    {
        let _ = url;
    }

    Ok(())
}

fn parse_semver(version: &str) -> (u64, u64, u64) {
    let cleaned = version.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split(['-', '+']).next().unwrap_or("");
    let mut parts = core.split('.');
    let major = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch)
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

#[tauri::command]
async fn check_app_update() -> Result<UpdateCheckResult, String> {
    let api_url = format!("https://api.github.com/repos/{}/releases/latest", GITHUB_REPO);
    let fallback_release_url = format!("https://github.com/{}/releases", GITHUB_REPO);

    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-sSL",
        "--connect-timeout",
        "10",
        "--max-time",
        "20",
        "-w",
        "\n%{http_code}",
        "-H",
        "User-Agent: ZedCopy",
        "-H",
        "Accept: application/vnd.github+json",
        &api_url,
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run update check: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Network error while checking for updates.".to_string()
        } else {
            format!("Network error: {}", stderr)
        });
    }

    let raw = String::from_utf8_lossy(&output.stdout);
    let (body, status_str) = match raw.trim_end().rsplit_once('\n') {
        Some((b, code)) => (b.trim(), code.trim()),
        None => ("", raw.trim()),
    };

    let status_code: u16 = status_str
        .parse()
        .map_err(|_| "Unexpected response from GitHub API.".to_string())?;

    if status_code == 404 {
        return Ok(UpdateCheckResult {
            current_version: format!("v{}", APP_VERSION),
            latest_version: format!("v{}", APP_VERSION),
            update_available: false,
            download_url: None,
            release_url: fallback_release_url,
            release_notes: None,
            message: format!("ZedCopy v{} is up to date", APP_VERSION),
        });
    }

    if status_code != 200 {
        return Err(format!("GitHub API returned HTTP {}", status_code));
    }

    let json: serde_json::Value = serde_json::from_str(body)
        .map_err(|e| format!("Failed to parse GitHub release metadata: {}", e))?;

    let tag_name = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if tag_name.is_empty() {
        return Err("Latest GitHub release is missing tag_name.".to_string());
    }

    let release_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or(&fallback_release_url)
        .to_string();

    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut preferred_exe: Option<String> = None;
    let mut fallback_exe: Option<String> = None;
    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
        for asset in assets {
            let name = asset
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase();
            let dl_url = asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if name.ends_with(".exe") && !dl_url.is_empty() {
                if name.contains("zedcopy") && !name.contains("setup") {
                    preferred_exe = Some(dl_url.to_string());
                    break;
                }
                if fallback_exe.is_none() {
                    fallback_exe = Some(dl_url.to_string());
                }
            }
        }
    }

    let download_url = preferred_exe.or(fallback_exe);
    let update_available = is_newer_version(&tag_name, APP_VERSION);
    let normalized_latest = if tag_name.starts_with(['v', 'V']) {
        tag_name
    } else {
        format!("v{}", tag_name)
    };

    let message = if update_available {
        format!("Update available: {}", normalized_latest)
    } else {
        format!("ZedCopy v{} is up to date", APP_VERSION)
    };

    Ok(UpdateCheckResult {
        current_version: format!("v{}", APP_VERSION),
        latest_version: normalized_latest,
        update_available,
        download_url,
        release_url,
        release_notes,
        message,
    })
}

#[tauri::command]
async fn apply_portable_update(app: AppHandle, download_url: String) -> Result<(), String> {
    if !download_url.starts_with("https://") {
        return Err("Invalid update download URL.".to_string());
    }

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Failed to locate current executable: {}", e))?;
    let tmp_exe = current_exe.with_extension("update.tmp.exe");

    let _ = app.emit("update-status", "Downloading new version...".to_string());

    let tmp_str = tmp_exe.to_string_lossy().to_string();
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-fSL",
        "--retry",
        "2",
        "--connect-timeout",
        "15",
        "-H",
        "User-Agent: ZedCopy",
        "-o",
        &tmp_str,
        &download_url,
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to download update: {}", e))?;

    if !output.status.success() {
        let _ = std::fs::remove_file(&tmp_exe);
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Failed to download update binary.".to_string()
        } else {
            format!("Download failed: {}", stderr)
        });
    }

    let meta = std::fs::metadata(&tmp_exe)
        .map_err(|e| format!("Downloaded file check failed: {}", e))?;
    if meta.len() < 100_000 {
        let _ = std::fs::remove_file(&tmp_exe);
        return Err("Downloaded file is invalid or incomplete.".to_string());
    }

    let _ = app.emit("update-status", "Installing update & restarting...".to_string());

    let script_path = std::env::temp_dir().join(format!("zedcopy_update_{}.cmd", std::process::id()));
    let src_escaped = tmp_str.replace('"', "");
    let dst_escaped = current_exe.to_string_lossy().replace('"', "");
    let script_content = format!(
        "@echo off\r\nsetlocal\r\nset \"SRC={}\"\r\nset \"DST={}\"\r\nfor /L %%i in (1,1,30) do (\r\n    move /Y \"%SRC%\" \"%DST%\" >nul 2>&1\r\n    if not errorlevel 1 goto launch\r\n    timeout /t 1 /nobreak >nul\r\n)\r\nexit /b 1\r\n:launch\r\nstart \"\" \"%DST%\"\r\ndel \"%~f0\"\r\n",
        src_escaped, dst_escaped
    );

    std::fs::write(&script_path, script_content)
        .map_err(|e| format!("Failed to write updater script: {}", e))?;

    let mut launch_cmd = std::process::Command::new("cmd");
    launch_cmd.args(["/C", &script_path.to_string_lossy()]);
    #[cfg(windows)]
    launch_cmd.creation_flags(CREATE_NO_WINDOW);

    launch_cmd
        .spawn()
        .map_err(|e| format!("Failed to launch updater script: {}", e))?;

    app.exit(0);
    Ok(())
}

#[cfg(windows)]
mod clipboard_win {
    use std::ffi::c_void;

    const CF_HDROP: u32 = 15;

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(h_wnd_new_owner: *mut c_void) -> i32;
        fn GetClipboardData(u_format: u32) -> *mut c_void;
        fn CloseClipboard() -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn DragQueryFileW(
            h_drop: *mut c_void,
            i_file: u32,
            lpsz_file: *mut u16,
            cch: u32,
        ) -> u32;
    }

    pub fn read_files() -> Vec<String> {
        let mut paths = Vec::new();
        unsafe {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return paths;
            }
            let h_drop = GetClipboardData(CF_HDROP);
            if !h_drop.is_null() {
                let count = DragQueryFileW(h_drop, u32::MAX, std::ptr::null_mut(), 0);
                for idx in 0..count {
                    let len = DragQueryFileW(h_drop, idx, std::ptr::null_mut(), 0);
                    if len > 0 {
                        let mut buf = vec![0u16; (len as usize) + 1];
                        let written = DragQueryFileW(h_drop, idx, buf.as_mut_ptr(), len + 1);
                        if written > 0 {
                            let s = String::from_utf16_lossy(&buf[..written as usize]);
                            if !s.is_empty() {
                                paths.push(s);
                            }
                        }
                    }
                }
            }
            CloseClipboard();
        }
        paths
    }
}

#[cfg(not(windows))]
mod clipboard_win {
    pub fn read_files() -> Vec<String> {
        Vec::new()
    }
}

#[cfg(windows)]
fn query_process_write_bytes(handle: *mut std::ffi::c_void) -> Option<u64> {
    #[repr(C)]
    struct IoCounters {
        read_op: u64,
        write_op: u64,
        other_op: u64,
        read_bytes: u64,
        write_bytes: u64,
        other_bytes: u64,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetProcessIoCounters(
            h_process: *mut std::ffi::c_void,
            lp_io_counters: *mut IoCounters,
        ) -> i32;
    }

    if handle.is_null() {
        return None;
    }

    let mut counters = IoCounters {
        read_op: 0,
        write_op: 0,
        other_op: 0,
        read_bytes: 0,
        write_bytes: 0,
        other_bytes: 0,
    };

    unsafe {
        if GetProcessIoCounters(handle, &mut counters) != 0 {
            Some(counters.write_bytes)
        } else {
            None
        }
    }
}

#[cfg(not(windows))]
fn query_process_write_bytes(_handle: *mut std::ffi::c_void) -> Option<u64> {
    None
}

fn normalize_cli_path(raw: &str) -> String {
    let mut s = raw.trim().trim_matches('"').to_string();
    if s.len() == 2 && s.as_bytes()[1] == b':' {
        s.push('\\');
    }
    s
}

fn parse_startup_context() -> StartupContext {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() >= 2 && args[0] == "--paste" {
        let destination = normalize_cli_path(&args[1]);
        let sources = clipboard_win::read_files();
        let auto_start = !sources.is_empty() && !destination.is_empty();
        return StartupContext {
            mode: "paste".to_string(),
            sources,
            destination,
            auto_start,
        };
    }

    if args.len() >= 2 && args[0] == "--delete" {
        let target = normalize_cli_path(&args[1]);
        let sources = if target.is_empty() {
            Vec::new()
        } else {
            vec![target]
        };
        return StartupContext {
            mode: "delete".to_string(),
            sources,
            destination: String::new(),
            auto_start: false,
        };
    }

    StartupContext {
        mode: "normal".to_string(),
        sources: Vec::new(),
        destination: String::new(),
        auto_start: false,
    }
}

fn apply_window_mode(window: &tauri::WebviewWindow, mode: &str) {
    match mode {
        "paste" => {
            let _ = window.unmaximize();
            let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(420.0, 215.0))));
            let _ = window.set_size(Size::Logical(LogicalSize::new(490.0, 245.0)));
            let _ = window.set_always_on_top(true);
            let _ = window.center();
        }
        "delete" => {
            let _ = window.unmaximize();
            let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(420.0, 240.0))));
            let _ = window.set_size(Size::Logical(LogicalSize::new(490.0, 270.0)));
            let _ = window.set_always_on_top(true);
            let _ = window.center();
        }
        "conflict" => {
            let _ = window.unmaximize();
            let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(480.0, 380.0))));
            let _ = window.set_size(Size::Logical(LogicalSize::new(560.0, 480.0)));
            let _ = window.set_always_on_top(true);
            let _ = window.center();
        }
        _ => {
            let _ = window.set_always_on_top(false);
            let _ = window.set_min_size(Some(Size::Logical(LogicalSize::new(680.0, 460.0))));
            let _ = window.set_size(Size::Logical(LogicalSize::new(860.0, 580.0)));
            let _ = window.center();
        }
    }
}

#[tauri::command]
fn get_startup_context(state: State<'_, AppState>) -> StartupContext {
    state.startup_context.clone()
}

#[tauri::command]
fn set_window_mode(window: tauri::WebviewWindow, mode: String) -> Result<(), String> {
    apply_window_mode(&window, &mode);
    Ok(())
}

#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
fn read_clipboard_paths() -> Vec<String> {
    clipboard_win::read_files()
}

#[cfg(windows)]
const PASTE_CONTEXT_KEYS: &[(&str, &str)] = &[
    (
        "Software\\Classes\\Directory\\Background\\shell\\ZedCopyPaste",
        "Paste here with ZedCopy",
    ),
    (
        "Software\\Classes\\Directory\\shell\\ZedCopyPaste",
        "Paste into folder with ZedCopy",
    ),
    (
        "Software\\Classes\\Drive\\shell\\ZedCopyPaste",
        "Paste into drive with ZedCopy",
    ),
];

#[cfg(windows)]
const DELETE_CONTEXT_KEYS: &[(&str, &str)] = &[
    (
        "Software\\Classes\\*\\shell\\ZedCopyDelete",
        "Delete with ZedCopy",
    ),
    (
        "Software\\Classes\\Directory\\shell\\ZedCopyDelete",
        "Delete with ZedCopy",
    ),
];

#[cfg(windows)]
fn extract_command_exe(cmd_val: &str) -> Option<String> {
    let trimmed = cmd_val.trim();
    if let Some(after_quote) = trimmed.strip_prefix('"') {
        after_quote
            .find('"')
            .map(|end| after_quote[..end].to_string())
    } else {
        trimmed.split_whitespace().next().map(|s| s.to_string())
    }
}

#[cfg(windows)]
#[tauri::command]
fn get_context_menu_status() -> ContextMenuStatus {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let current_exe = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let paste_cmd: Option<String> = hkcu
        .open_subkey(format!("{}\\command", PASTE_CONTEXT_KEYS[0].0))
        .ok()
        .and_then(|k| k.get_value::<String, _>("").ok());
    let delete_cmd: Option<String> = hkcu
        .open_subkey(format!("{}\\command", DELETE_CONTEXT_KEYS[0].0))
        .ok()
        .and_then(|k| k.get_value::<String, _>("").ok());

    let paste_enabled = paste_cmd.is_some();
    let delete_enabled = delete_cmd.is_some();
    let registered_exe = paste_cmd
        .or(delete_cmd)
        .and_then(|c| extract_command_exe(&c));

    let path_mismatch = match &registered_exe {
        Some(reg) if !current_exe.is_empty() => !reg.eq_ignore_ascii_case(&current_exe),
        _ => false,
    };

    ContextMenuStatus {
        paste_enabled,
        delete_enabled,
        registered_exe,
        current_exe,
        path_mismatch,
    }
}

#[cfg(not(windows))]
#[tauri::command]
fn get_context_menu_status() -> ContextMenuStatus {
    ContextMenuStatus {
        paste_enabled: false,
        delete_enabled: false,
        registered_exe: None,
        current_exe: String::new(),
        path_mismatch: false,
    }
}

#[cfg(windows)]
#[tauri::command]
fn set_context_menu(paste_enabled: bool, delete_enabled: bool) -> Result<ContextMenuStatus, String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let exe_path = std::env::current_exe()
        .map_err(|e| format!("Failed to locate current executable: {}", e))?;
    let exe_str = exe_path.to_string_lossy().to_string();
    let icon_val = format!("{},0", exe_str);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);

    for (key_path, label) in PASTE_CONTEXT_KEYS {
        if paste_enabled {
            let (key, _) = hkcu
                .create_subkey(key_path)
                .map_err(|e| format!("Failed to register Explorer paste menu: {}", e))?;
            key.set_value("", label)
                .map_err(|e| format!("Failed to write menu label: {}", e))?;
            key.set_value("Icon", &icon_val)
                .map_err(|e| format!("Failed to write menu icon: {}", e))?;
            let (cmd_key, _) = key
                .create_subkey("command")
                .map_err(|e| format!("Failed to write menu command key: {}", e))?;
            cmd_key
                .set_value("", &format!("\"{}\" --paste \"%V\"", exe_str))
                .map_err(|e| format!("Failed to write menu command: {}", e))?;
        } else {
            let _ = hkcu.delete_subkey_all(key_path);
        }
    }

    for (key_path, label) in DELETE_CONTEXT_KEYS {
        if delete_enabled {
            let (key, _) = hkcu
                .create_subkey(key_path)
                .map_err(|e| format!("Failed to register Explorer delete menu: {}", e))?;
            key.set_value("", label)
                .map_err(|e| format!("Failed to write menu label: {}", e))?;
            key.set_value("Icon", &icon_val)
                .map_err(|e| format!("Failed to write menu icon: {}", e))?;
            let (cmd_key, _) = key
                .create_subkey("command")
                .map_err(|e| format!("Failed to write menu command key: {}", e))?;
            cmd_key
                .set_value("", &format!("\"{}\" --delete \"%1\"", exe_str))
                .map_err(|e| format!("Failed to write menu command: {}", e))?;
        } else {
            let _ = hkcu.delete_subkey_all(key_path);
        }
    }

    Ok(get_context_menu_status())
}

#[cfg(not(windows))]
#[tauri::command]
fn set_context_menu(_paste_enabled: bool, _delete_enabled: bool) -> Result<ContextMenuStatus, String> {
    Err("Explorer Context Menu is only supported on Windows.".to_string())
}

#[tauri::command]
fn resolve_directory(path: String) -> String {
    let p = Path::new(&path);
    if p.is_file() {
        p.parent()
            .map(|parent| parent.to_string_lossy().to_string())
            .unwrap_or(path)
    } else {
        path
    }
}

#[tauri::command]
async fn pick_files(window: tauri::WebviewWindow, title: Option<String>) -> Option<Vec<String>> {
    let mut dialog = rfd::AsyncFileDialog::new().set_parent(&window);
    if let Some(t) = title {
        dialog = dialog.set_title(&t);
    }
    dialog.pick_files().await.map(|files| {
        files
            .into_iter()
            .map(|f| f.path().to_string_lossy().to_string())
            .collect()
    })
}

#[tauri::command]
async fn pick_folders(window: tauri::WebviewWindow, title: Option<String>) -> Option<Vec<String>> {
    let mut dialog = rfd::AsyncFileDialog::new().set_parent(&window);
    if let Some(t) = title {
        dialog = dialog.set_title(&t);
    }
    dialog.pick_folders().await.map(|folders| {
        folders
            .into_iter()
            .map(|f| f.path().to_string_lossy().to_string())
            .collect()
    })
}

#[tauri::command]
async fn pick_folder(window: tauri::WebviewWindow, title: Option<String>) -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_parent(&window);
    if let Some(t) = title {
        dialog = dialog.set_title(&t);
    }
    dialog
        .pick_folder()
        .await
        .map(|f| f.path().to_string_lossy().to_string())
}

#[tauri::command]
fn inspect_paths(paths: Vec<String>) -> Vec<PathInfo> {
    paths
        .into_iter()
        .map(|p| {
            let path_obj = Path::new(&p);
            let exists = path_obj.exists();
            let is_dir = path_obj.is_dir();
            let name = path_obj
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| p.clone());
            PathInfo {
                path: p,
                name,
                is_dir,
                exists,
            }
        })
        .collect()
}

fn scan_dir_stats(dir: &Path, recursive: bool, files: &mut u64, bytes: &mut u64) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            if recursive {
                scan_dir_stats(&path, true, files, bytes);
            }
        } else {
            *files += 1;
            *bytes += meta.len();
        }
    }
}

fn scan_sources(sources: &[String], recursive: bool) -> (u64, u64) {
    let mut total_files = 0u64;
    let mut total_bytes = 0u64;

    for src in sources {
        let path = Path::new(src);
        let Ok(meta) = std::fs::metadata(path) else {
            continue;
        };
        if meta.is_dir() {
            scan_dir_stats(path, recursive, &mut total_files, &mut total_bytes);
        } else {
            total_files += 1;
            total_bytes += meta.len();
        }
    }

    (total_files, total_bytes)
}

const MAX_CONFLICT_DIFF_SAMPLES: usize = 80;
const MAX_CONFLICT_SAME_SAMPLES: usize = 40;

#[derive(Default)]
struct ConflictAccumulator {
    total_conflicts: u64,
    same_count: u64,
    newer_src_count: u64,
    older_src_count: u64,
    diff_size_count: u64,
    existing_folders: u64,
    diff_samples: Vec<ConflictItem>,
    same_samples: Vec<ConflictItem>,
}

fn system_time_to_ms(t: std::io::Result<std::time::SystemTime>) -> i64 {
    let Ok(st) = t else {
        return 0;
    };
    match st.duration_since(UNIX_EPOCH) {
        Ok(d) => d.as_millis().min(i64::MAX as u128) as i64,
        Err(e) => -(e.duration().as_millis().min(i64::MAX as u128) as i64),
    }
}

fn record_file_conflict(
    acc: &mut ConflictAccumulator,
    src_file: &Path,
    dest_file: &Path,
    rel_path: String,
) {
    let Ok(dest_meta) = std::fs::metadata(dest_file) else {
        return;
    };
    if !dest_meta.is_file() {
        return;
    }
    let Ok(src_meta) = std::fs::metadata(src_file) else {
        return;
    };
    if !src_meta.is_file() {
        return;
    }

    let src_size = src_meta.len();
    let dest_size = dest_meta.len();
    let src_modified_ms = system_time_to_ms(src_meta.modified());
    let dest_modified_ms = system_time_to_ms(dest_meta.modified());
    let time_diff = src_modified_ms.saturating_sub(dest_modified_ms);

    // Use 2-second tolerance matching Robocopy's FAT/NTFS timestamp comparison window
    let status = if time_diff > 2000 {
        acc.newer_src_count += 1;
        "newer_source"
    } else if time_diff < -2000 {
        acc.older_src_count += 1;
        "older_source"
    } else if src_size != dest_size {
        acc.diff_size_count += 1;
        "different"
    } else {
        acc.same_count += 1;
        "same"
    };

    acc.total_conflicts += 1;

    let name = src_file
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| rel_path.clone());

    if status == "same" {
        if acc.same_samples.len() < MAX_CONFLICT_SAME_SAMPLES {
            acc.same_samples.push(ConflictItem {
                rel_path,
                name,
                src_size,
                dest_size,
                src_modified_ms,
                dest_modified_ms,
                status: status.to_string(),
            });
        }
    } else if acc.diff_samples.len() < MAX_CONFLICT_DIFF_SAMPLES {
        acc.diff_samples.push(ConflictItem {
            rel_path,
            name,
            src_size,
            dest_size,
            src_modified_ms,
            dest_modified_ms,
            status: status.to_string(),
        });
    }
}

fn scan_dir_conflicts(
    src_dir: &Path,
    dest_dir: &Path,
    rel_prefix: &str,
    recursive: bool,
    acc: &mut ConflictAccumulator,
) {
    if !dest_dir.exists() || !dest_dir.is_dir() {
        return;
    }
    acc.existing_folders += 1;

    let Ok(entries) = std::fs::read_dir(src_dir) else {
        return;
    };

    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().to_string();
        if name.is_empty() {
            continue;
        }
        let rel = if rel_prefix.is_empty() {
            name.clone()
        } else {
            format!("{}\\{}", rel_prefix, name)
        };
        let dest_child = dest_dir.join(&name);

        if ft.is_dir() {
            if recursive && dest_child.exists() && dest_child.is_dir() {
                scan_dir_conflicts(&entry.path(), &dest_child, &rel, true, acc);
            }
        } else if ft.is_file() && dest_child.exists() && dest_child.is_file() {
            record_file_conflict(acc, &entry.path(), &dest_child, rel);
        }
    }
}

#[tauri::command]
async fn check_copy_conflicts(
    sources: Vec<String>,
    destination: String,
    recursive: bool,
) -> Result<ConflictReport, String> {
    tokio::task::spawn_blocking(move || {
        let mut acc = ConflictAccumulator::default();
        let dest_root = Path::new(&destination);

        for src in sources {
            let src_path = Path::new(&src);
            if !src_path.exists() {
                continue;
            }
            if src_path.is_file() {
                let file_name = src_path
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_default();
                if file_name.is_empty() {
                    continue;
                }
                let target_file = dest_root.join(&file_name);
                if target_file.exists() && target_file.is_file() {
                    record_file_conflict(&mut acc, src_path, &target_file, file_name);
                }
            } else if src_path.is_dir() {
                let folder_name = src_path
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_default();
                if folder_name.is_empty() {
                    continue;
                }
                let target_dir = dest_root.join(&folder_name);
                if target_dir.exists() && target_dir.is_dir() {
                    scan_dir_conflicts(src_path, &target_dir, &folder_name, recursive, &mut acc);
                }
            }
        }

        let mut samples = acc.diff_samples;
        let remaining = MAX_CONFLICT_DIFF_SAMPLES.saturating_sub(samples.len());
        if remaining > 0 {
            samples.extend(acc.same_samples.into_iter().take(remaining));
        }

        ConflictReport {
            total_conflicts: acc.total_conflicts,
            same_count: acc.same_count,
            newer_src_count: acc.newer_src_count,
            older_src_count: acc.older_src_count,
            diff_size_count: acc.diff_size_count,
            existing_folders: acc.existing_folders,
            samples,
        }
    })
    .await
    .map_err(|e| format!("Failed to scan conflicts: {}", e))
}

fn parse_robocopy_file_line(line: &str, treat_same_as_copy: bool) -> Option<(bool, bool, u64, String)> {
    let mut rest = line.trim();
    let mut has_100 = false;

    if let Some(after_pct) = rest.strip_prefix("100%") {
        has_100 = true;
        rest = after_pct.trim_start();
    }

    const STATUSES: &[&str] = &[
        "New File",
        "Newer",
        "Older",
        "Changed",
        "Same",
        "Tweaked",
        "Extra File",
        "*EXTRA File",
    ];

    let mut matched_status: Option<&str> = None;
    for status in STATUSES {
        if let Some(after_status) = rest.strip_prefix(status) {
            if after_status.is_empty()
                || after_status.starts_with(char::is_whitespace)
            {
                rest = after_status.trim_start();
                matched_status = Some(status);
                break;
            }
        }
    }

    let status_name = matched_status?;
    let is_already_done = match status_name {
        "Extra File" | "*EXTRA File" => true,
        "Same" => !treat_same_as_copy,
        _ => false,
    };

    let digit_end = rest
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(rest.len());
    if digit_end == 0 {
        return None;
    }

    let bytes: u64 = rest[..digit_end].parse().ok()?;
    let file_part = rest[digit_end..].trim();
    if file_part.is_empty() {
        return None;
    }

    let file_name = Path::new(file_part)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| file_part.to_string());

    Some((has_100, is_already_done, bytes, file_name))
}

fn count_entries(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    if !path.is_dir() {
        return 1;
    }
    let mut count = 1u64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let child = entry.path();
            if child.is_dir() {
                count += count_entries(&child);
            } else {
                count += 1;
            }
        }
    }
    count
}

struct DeleteTracker {
    app: AppHandle,
    deleted_items: u64,
    total_items: u64,
    start_time: Instant,
    last_emit: Instant,
    speed_samples: VecDeque<(Instant, u64)>,
}

impl DeleteTracker {
    fn new(app: AppHandle, total_items: u64) -> Self {
        let now = Instant::now();
        let mut speed_samples = VecDeque::new();
        speed_samples.push_back((now, 0));
        Self {
            app,
            deleted_items: 0,
            total_items,
            start_time: now,
            last_emit: now - Duration::from_secs(1),
            speed_samples,
        }
    }

    fn emit_now(&mut self, current_path: &str) {
        let now = Instant::now();
        let percent = if self.total_items > 0 {
            ((self.deleted_items as f64 / self.total_items as f64) * 100.0).min(100.0)
        } else {
            100.0
        };
        let elapsed_total = now.duration_since(self.start_time).as_secs_f64().max(0.05);
        let avg_items_sec = (self.deleted_items as f64) / elapsed_total;

        self.speed_samples.push_back((now, self.deleted_items));
        while self.speed_samples.len() > 1 {
            if let Some((front_t, _)) = self.speed_samples.front() {
                if now.duration_since(*front_t) > Duration::from_millis(1000) {
                    self.speed_samples.pop_front();
                    continue;
                }
            }
            break;
        }

        let speed_items_sec = if let Some((oldest_t, oldest_count)) = self.speed_samples.front() {
            let win_secs = now.duration_since(*oldest_t).as_secs_f64();
            if win_secs >= 0.12 {
                (self.deleted_items.saturating_sub(*oldest_count) as f64) / win_secs
            } else {
                avg_items_sec
            }
        } else {
            avg_items_sec
        };

        let _ = self.app.emit(
            "delete-progress",
            DeleteProgress {
                percent,
                deleted_items: self.deleted_items,
                total_items: self.total_items,
                speed_items_sec,
                avg_items_sec,
                current_path: current_path.to_string(),
            },
        );
        self.last_emit = now;
    }

    fn emit_final(&self) {
        let elapsed_total = self.start_time.elapsed().as_secs_f64().max(0.05);
        let final_items = self.deleted_items.max(self.total_items);
        let avg_items_sec = (final_items as f64) / elapsed_total;
        let _ = self.app.emit(
            "delete-progress",
            DeleteProgress {
                percent: 100.0,
                deleted_items: final_items,
                total_items: self.total_items,
                speed_items_sec: avg_items_sec,
                avg_items_sec,
                current_path: String::new(),
            },
        );
    }

    fn tick(&mut self, path: &Path) {
        self.deleted_items += 1;
        if self.last_emit.elapsed() >= Duration::from_millis(60)
            || self.deleted_items >= self.total_items
        {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| path.to_string_lossy().to_string());
            self.emit_now(&name);
        }
    }
}

fn clear_readonly(path: &Path) {
    if let Ok(meta) = std::fs::metadata(path) {
        let mut perms = meta.permissions();
        if perms.readonly() {
            perms.set_readonly(false);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
}

fn force_remove_file(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(_) => {
            clear_readonly(path);
            std::fs::remove_file(path)
        }
    }
}

fn force_remove_dir_all(path: &Path, tracker: &mut DeleteTracker) -> std::io::Result<()> {
    clear_readonly(path);
    let entries = std::fs::read_dir(path)?;
    for entry in entries {
        let entry = entry?;
        let entry_path = entry.path();
        clear_readonly(&entry_path);
        if entry_path.is_dir() {
            force_remove_dir_all(&entry_path, tracker)?;
        } else {
            force_remove_file(&entry_path)?;
            tracker.tick(&entry_path);
        }
    }
    clear_readonly(path);
    std::fs::remove_dir(path)?;
    tracker.tick(path);
    Ok(())
}

#[tauri::command]
async fn delete_paths(app: AppHandle, paths: Vec<String>) -> Result<(), String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let mut total_items = 0u64;
        for p in &paths {
            let path = Path::new(p);
            if path.parent().is_some() && path.exists() {
                total_items += count_entries(path);
            }
        }

        let mut tracker = DeleteTracker::new(app_clone.clone(), total_items);
        tracker.emit_now("");

        let mut deleted_paths: Vec<String> = Vec::new();
        let mut failed_paths: Vec<String> = Vec::new();

        for p in paths {
            let path = Path::new(&p);
            if path.parent().is_none() {
                let _ = app_clone.emit(
                    "delete-log",
                    format!("[BLOCKED] Deleting a drive root is not allowed: {}", p),
                );
                failed_paths.push(p);
                continue;
            }

            if !path.exists() {
                let _ = app_clone.emit(
                    "delete-log",
                    format!("[SKIP] Path not found: {}", p),
                );
                deleted_paths.push(p);
                continue;
            }

            if path.is_dir() {
                let _ = app_clone.emit(
                    "delete-log",
                    format!("[DELETE DIR] Deleting folder and all contents: {}", p),
                );
                match force_remove_dir_all(path, &mut tracker) {
                    Ok(()) => {
                        let _ = app_clone.emit("delete-log", format!("[OK] Folder deleted: {}", p));
                        deleted_paths.push(p);
                    }
                    Err(e) => {
                        let _ = app_clone.emit(
                            "delete-log",
                            format!("[ERROR] Failed to delete folder {}: {}", p, e),
                        );
                        failed_paths.push(p);
                    }
                }
            } else {
                let _ = app_clone.emit(
                    "delete-log",
                    format!("[DELETE FILE] Deleting file: {}", p),
                );
                match force_remove_file(path) {
                    Ok(()) => {
                        tracker.tick(path);
                        let _ = app_clone.emit("delete-log", format!("[OK] File deleted: {}", p));
                        deleted_paths.push(p);
                    }
                    Err(e) => {
                        let _ = app_clone.emit(
                            "delete-log",
                            format!("[ERROR] Failed to delete file {}: {}", p, e),
                        );
                        failed_paths.push(p);
                    }
                }
            }
        }

        tracker.emit_final();

        let _ = app_clone.emit(
            "delete-done",
            DeleteSummary {
                deleted_paths,
                failed_paths,
            },
        );
    })
    .await
    .map_err(|e| format!("Failed to run delete task: {}", e))?;

    Ok(())
}

#[tauri::command]
async fn start_robocopy(
    app: AppHandle,
    state: State<'_, AppState>,
    options: CopyOptions,
) -> Result<(), String> {
    let (tx, mut rx) = tokio::sync::oneshot::channel::<()>();
    {
        let mut guard = state.cancel_tx.lock().await;
        *guard = Some(tx);
    }

    let app_clone = app.clone();
    tokio::spawn(async move {
        let recursive = options.subdirs || options.mirror;
        let sources_for_scan = options.sources.clone();
        let (total_files, total_bytes) = tokio::select! {
            _ = &mut rx => {
                let _ = app_clone.emit(
                    "robocopy-done",
                    RobocopyDone {
                        exit_code: -1,
                        done_files: 0,
                        total_files: 0,
                        done_bytes: 0,
                        error_count: 0,
                        cancelled: true,
                    },
                );
                return;
            }
            res = tokio::task::spawn_blocking(move || scan_sources(&sources_for_scan, recursive)) => {
                res.unwrap_or((0, 0))
            }
        };

        let _ = app_clone.emit(
            "robocopy-progress",
            CopyProgress {
                percent: 0.0,
                done_files: 0,
                total_files,
                done_bytes: 0,
                total_bytes,
                speed_mbs: 0.0,
                avg_speed_mbs: 0.0,
                current_file: String::new(),
            },
        );

        let start_time = Instant::now();
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let mut last_log_emit = Instant::now() - Duration::from_secs(1);
        let mut log_batch: Vec<String> = Vec::with_capacity(128);
        let mut completed_bytes = 0u64;
        let mut prior_sources_bytes = 0u64;
        let mut max_emitted_bytes = 0u64;
        let mut completed_files = 0u64;
        let mut in_flight_sizes: VecDeque<u64> = VecDeque::new();
        let mut speed_samples: VecDeque<(Instant, u64)> = VecDeque::new();
        speed_samples.push_back((start_time, 0));
        let mut active_file_pct = 0.0f64;
        let mut current_file_name = String::new();
        let mut error_count = 0u64;
        let stderr_errors = Arc::new(AtomicU64::new(0));
        let mut last_exit_code = 0;

        let flush_logs = |batch: &mut Vec<String>, last_log_emit: &mut Instant| {
            if !batch.is_empty() {
                let _ = app_clone.emit("robocopy-log-batch", std::mem::take(batch));
                *last_log_emit = Instant::now();
            }
        };

        let push_log = |line: String,
                        batch: &mut Vec<String>,
                        last_log_emit: &mut Instant,
                        err_count: &mut u64| {
            if line.starts_with("ERROR ") || line.starts_with("[ERROR]") {
                *err_count += 1;
            }
            batch.push(line);
            if batch.len() >= 100 || last_log_emit.elapsed() >= Duration::from_millis(80) {
                let _ = app_clone.emit("robocopy-log-batch", std::mem::take(batch));
                *last_log_emit = Instant::now();
            }
        };

        let mut emit_progress = |force: bool,
                                 last_emit: &mut Instant,
                                 effective_completed_bytes: u64,
                                 completed_files: u64,
                                 in_flight_front_bytes: u64,
                                 active_file_pct: f64,
                                 current_file_name: &str| {
            let partial = ((in_flight_front_bytes as f64) * (active_file_pct / 100.0)) as u64;
            let raw_done = effective_completed_bytes.saturating_add(partial);
            let clamped = if total_bytes > 0 {
                raw_done.min(total_bytes)
            } else {
                raw_done
            };
            let done_bytes = clamped.max(max_emitted_bytes);
            max_emitted_bytes = done_bytes;

            // Cap active transfer progress at 99% until robocopy finishes waiting on OS flush
            let raw_percent = if total_bytes > 0 {
                (done_bytes as f64 / total_bytes as f64) * 100.0
            } else if total_files > 0 {
                (completed_files as f64 / total_files as f64) * 100.0
            } else {
                0.0
            };
            let percent = raw_percent.min(99.0);

            if force || last_emit.elapsed() >= Duration::from_millis(75) {
                let now = Instant::now();
                let elapsed_total = now.duration_since(start_time).as_secs_f64().max(0.05);
                let avg_speed_mbs = (done_bytes as f64) / (1024.0 * 1024.0) / elapsed_total;

                speed_samples.push_back((now, done_bytes));
                while speed_samples.len() > 1 {
                    if let Some((front_t, _)) = speed_samples.front() {
                        if now.duration_since(*front_t) > Duration::from_millis(1200) {
                            speed_samples.pop_front();
                            continue;
                        }
                    }
                    break;
                }

                let speed_mbs = if let Some((oldest_t, oldest_bytes)) = speed_samples.front() {
                    let win_secs = now.duration_since(*oldest_t).as_secs_f64();
                    if win_secs >= 0.15 {
                        (done_bytes.saturating_sub(*oldest_bytes) as f64)
                            / (1024.0 * 1024.0)
                            / win_secs
                    } else {
                        avg_speed_mbs
                    }
                } else {
                    avg_speed_mbs
                };

                let _ = app_clone.emit(
                    "robocopy-progress",
                    CopyProgress {
                        percent,
                        done_files: completed_files.min(total_files.max(completed_files)),
                        total_files,
                        done_bytes,
                        total_bytes,
                        speed_mbs,
                        avg_speed_mbs,
                        current_file: current_file_name.to_string(),
                    },
                );
                *last_emit = now;
            }
        };

        for src in &options.sources {
            let src_path = Path::new(src);
            if !src_path.exists() {
                push_log(
                    format!("[SKIP] Path not found: {}", src),
                    &mut log_batch,
                    &mut last_log_emit,
                    &mut error_count,
                );
                continue;
            }

            let mut args: Vec<String> = Vec::new();
            let single_file_target = src_path.is_file() || total_files <= 1;

            if src_path.is_file() {
                let parent = src_path
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| ".".to_string());
                let file_name = src_path
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_default();

                args.push(parent);
                args.push(options.destination.clone());
                args.push(file_name);
            } else {
                let folder_name = src_path
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_default();
                let target_dir = Path::new(&options.destination)
                    .join(folder_name)
                    .to_string_lossy()
                    .to_string();

                args.push(src.clone());
                args.push(target_dir);

                if options.mirror {
                    args.push("/MIR".to_string());
                } else if options.subdirs {
                    args.push("/E".to_string());
                }
            }

            // Omit /MT for single-file transfers so robocopy streams smooth 0%..99% updates
            if !single_file_target {
                if let Some(threads) = options.mt_threads {
                    if (1..=128).contains(&threads) {
                        args.push(format!("/MT:{}", threads));
                    }
                }
            }
            if options.restartable {
                args.push("/Z".to_string());
            }

            match options.conflict_mode.as_str() {
                "skip" => {
                    args.push("/XC".to_string());
                    args.push("/XN".to_string());
                    args.push("/XO".to_string());
                }
                "newer" => {
                    args.push("/XO".to_string());
                }
                "overwrite" => {
                    args.push("/IS".to_string());
                    args.push("/IT".to_string());
                }
                _ => {}
            }

            // Emit exact bytes and clean output while keeping per-file % updates
            args.push("/BYTES".to_string());
            args.push("/NDL".to_string());
            args.push("/NJH".to_string());

            push_log(
                format!("> robocopy {}", args.join(" ")),
                &mut log_batch,
                &mut last_log_emit,
                &mut error_count,
            );
            flush_logs(&mut log_batch, &mut last_log_emit);

            let mut cmd = Command::new("robocopy");
            cmd.args(&args)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            match cmd.spawn() {
                Ok(mut child) => {
                    let stderr_handle = child.stderr.take().map(|stderr| {
                        let app_err = app_clone.clone();
                        let err_counter = Arc::clone(&stderr_errors);
                        tokio::spawn(async move {
                            let mut reader = BufReader::new(stderr).lines();
                            let mut batch: Vec<String> = Vec::new();
                            let mut last_flush = Instant::now();
                            while let Ok(Some(line)) = reader.next_line().await {
                                let trimmed = line.trim();
                                if trimmed.is_empty() {
                                    continue;
                                }
                                err_counter.fetch_add(1, Ordering::Relaxed);
                                batch.push(format!("[STDERR] {}", trimmed));
                                if batch.len() >= 50
                                    || last_flush.elapsed() >= Duration::from_millis(80)
                                {
                                    let _ = app_err.emit(
                                        "robocopy-log-batch",
                                        std::mem::take(&mut batch),
                                    );
                                    last_flush = Instant::now();
                                }
                            }
                            if !batch.is_empty() {
                                let _ = app_err.emit("robocopy-log-batch", batch);
                            }
                        })
                    });

                    #[cfg(windows)]
                    let child_handle_addr: Option<usize> = child.raw_handle().map(|h| h as usize);
                    #[cfg(not(windows))]
                    let child_handle_addr: Option<usize> = None;

                    let mut io_written_this_source = 0u64;

                    if let Some(mut stdout) = child.stdout.take() {
                        let mut buf = [0u8; 4096];
                        let mut pending: Vec<u8> = Vec::new();
                        let mut io_tick = tokio::time::interval(Duration::from_millis(150));
                        io_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

                        loop {
                            tokio::select! {
                                _ = &mut rx => {
                                    let _ = child.kill().await;
                                    flush_logs(&mut log_batch, &mut last_log_emit);
                                    if let Some(handle) = stderr_handle {
                                        handle.abort();
                                    }
                                    let _ = app_clone.emit(
                                        "robocopy-done",
                                        RobocopyDone {
                                            exit_code: -1,
                                            done_files: completed_files,
                                            total_files,
                                            done_bytes: max_emitted_bytes.max(completed_bytes),
                                            error_count: error_count + stderr_errors.load(Ordering::Relaxed),
                                            cancelled: true,
                                        },
                                    );
                                    return;
                                }
                                _ = io_tick.tick() => {
                                    if let Some(h_addr) = child_handle_addr {
                                        if let Some(written) = query_process_write_bytes(h_addr as *mut std::ffi::c_void) {
                                            io_written_this_source = io_written_this_source.max(written);
                                            let effective_bytes = completed_bytes.max(
                                                prior_sources_bytes.saturating_add(io_written_this_source),
                                            );
                                            emit_progress(
                                                false,
                                                &mut last_emit,
                                                effective_bytes,
                                                completed_files,
                                                in_flight_sizes.front().copied().unwrap_or(0),
                                                active_file_pct,
                                                &current_file_name,
                                            );
                                        }
                                    }
                                }
                                read_res = stdout.read(&mut buf) => {
                                    match read_res {
                                        Ok(0) => {
                                            if !pending.is_empty() {
                                                let text = String::from_utf8_lossy(&pending);
                                                let trimmed = text.trim();
                                                if !trimmed.is_empty() && !trimmed.ends_with('%') {
                                                    push_log(
                                                        trimmed.to_string(),
                                                        &mut log_batch,
                                                        &mut last_log_emit,
                                                        &mut error_count,
                                                    );
                                                }
                                            }
                                            flush_logs(&mut log_batch, &mut last_log_emit);
                                            break;
                                        }
                                        Ok(n) => {
                                            pending.extend_from_slice(&buf[..n]);
                                            let mut start = 0usize;
                                            for i in 0..pending.len() {
                                                if pending[i] == b'\r' || pending[i] == b'\n' {
                                                    let segment = String::from_utf8_lossy(&pending[start..i]);
                                                    start = i + 1;
                                                    let trimmed = segment.trim();
                                                    if trimmed.is_empty() {
                                                        continue;
                                                    }

                                                    if let Some(pct_str) = trimmed.strip_suffix('%') {
                                                        if let Ok(pct) = pct_str.trim().parse::<f64>() {
                                                            if (0.0..=100.0).contains(&pct) {
                                                                if pct >= 100.0 {
                                                                    if let Some(done_sz) = in_flight_sizes.pop_front() {
                                                                        completed_bytes = completed_bytes.saturating_add(done_sz);
                                                                        completed_files += 1;
                                                                    }
                                                                    active_file_pct = 0.0;
                                                                } else {
                                                                    active_file_pct = pct;
                                                                }
                                                                let effective_bytes = completed_bytes.max(
                                                                    prior_sources_bytes.saturating_add(io_written_this_source),
                                                                );
                                                                emit_progress(
                                                                    false,
                                                                    &mut last_emit,
                                                                    effective_bytes,
                                                                    completed_files,
                                                                    in_flight_sizes.front().copied().unwrap_or(0),
                                                                    active_file_pct,
                                                                    &current_file_name,
                                                                );
                                                                continue;
                                                            }
                                                        }
                                                    }

                                                    push_log(
                                                        trimmed.to_string(),
                                                        &mut log_batch,
                                                        &mut last_log_emit,
                                                        &mut error_count,
                                                    );

                                                    let treat_same_as_copy = options.conflict_mode == "overwrite";
                                                    if let Some((has_100, is_already_done, bytes, name)) = parse_robocopy_file_line(trimmed, treat_same_as_copy) {
                                                        current_file_name = name;
                                                        if has_100 || is_already_done || bytes == 0 {
                                                            completed_bytes = completed_bytes.saturating_add(bytes);
                                                            completed_files += 1;
                                                            active_file_pct = 0.0;
                                                        } else {
                                                            in_flight_sizes.push_back(bytes);
                                                        }
                                                        let effective_bytes = completed_bytes.max(
                                                            prior_sources_bytes.saturating_add(io_written_this_source),
                                                        );
                                                        emit_progress(
                                                            false,
                                                            &mut last_emit,
                                                            effective_bytes,
                                                            completed_files,
                                                            in_flight_sizes.front().copied().unwrap_or(0),
                                                            active_file_pct,
                                                            &current_file_name,
                                                        );
                                                    }
                                                }
                                            }
                                            if start > 0 {
                                                pending.drain(..start);
                                            }
                                            if last_log_emit.elapsed() >= Duration::from_millis(80) {
                                                flush_logs(&mut log_batch, &mut last_log_emit);
                                            }
                                        }
                                        Err(_) => {
                                            flush_logs(&mut log_batch, &mut last_log_emit);
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if let Some(handle) = stderr_handle {
                        let _ = handle.await;
                    }

                    if let Ok(status) = child.wait().await {
                        last_exit_code = status.code().unwrap_or(0);
                    }

                    while let Some(rem) = in_flight_sizes.pop_front() {
                        completed_bytes = completed_bytes.saturating_add(rem);
                        completed_files += 1;
                    }
                    active_file_pct = 0.0;
                    prior_sources_bytes = prior_sources_bytes
                        .saturating_add(io_written_this_source)
                        .max(completed_bytes);
                }
                Err(e) => {
                    push_log(
                        format!("[ERROR] Failed to launch robocopy: {}", e),
                        &mut log_batch,
                        &mut last_log_emit,
                        &mut error_count,
                    );
                    last_exit_code = 16;
                }
            }
        }

        flush_logs(&mut log_batch, &mut last_log_emit);
        let total_errors = error_count + stderr_errors.load(Ordering::Relaxed);
        let final_bytes = total_bytes.max(completed_bytes);

        if (0..=7).contains(&last_exit_code) {
            let elapsed = start_time.elapsed().as_secs_f64().max(0.05);
            let speed_mbs = (final_bytes as f64) / (1024.0 * 1024.0) / elapsed;
            let _ = app_clone.emit(
                "robocopy-progress",
                CopyProgress {
                    percent: 100.0,
                    done_files: total_files.max(completed_files),
                    total_files,
                    done_bytes: final_bytes,
                    total_bytes: final_bytes,
                    speed_mbs,
                    avg_speed_mbs: speed_mbs,
                    current_file: String::new(),
                },
            );
        }

        let _ = app_clone.emit(
            "robocopy-done",
            RobocopyDone {
                exit_code: last_exit_code,
                done_files: if (0..=7).contains(&last_exit_code) {
                    total_files.max(completed_files)
                } else {
                    completed_files
                },
                total_files,
                done_bytes: completed_bytes,
                error_count: total_errors,
                cancelled: false,
            },
        );
    });

    Ok(())
}

#[tauri::command]
async fn cancel_robocopy(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.cancel_tx.lock().await;
    if let Some(tx) = guard.take() {
        let _ = tx.send(());
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_context = parse_startup_context();
    let initial_mode = startup_context.mode.clone();

    tauri::Builder::default()
        .manage(AppState {
            cancel_tx: Arc::new(Mutex::new(None)),
            startup_context,
        })
        .setup(move |app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_background_color(Some(tauri::window::Color(30, 32, 37, 255)));
                if initial_mode == "paste" || initial_mode == "delete" {
                    apply_window_mode(&window, &initial_mode);
                }
                let fallback_win = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(1200));
                    if !fallback_win.is_visible().unwrap_or(true) {
                        let _ = fallback_win.show();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            resolve_directory,
            pick_files,
            pick_folders,
            pick_folder,
            get_startup_context,
            set_window_mode,
            show_main_window,
            read_clipboard_paths,
            get_context_menu_status,
            set_context_menu,
            inspect_paths,
            check_copy_conflicts,
            start_robocopy,
            cancel_robocopy,
            delete_paths,
            get_app_info,
            open_external_url,
            check_app_update,
            apply_portable_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
