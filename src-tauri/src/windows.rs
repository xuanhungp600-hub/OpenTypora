use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};
static NEXT: AtomicU64 = AtomicU64::new(0);

fn valid(label: &str) -> bool {
    label
        .strip_prefix("aux-")
        .is_some_and(|v| !v.is_empty() && v.len() <= 32 && v.chars().all(|c| c.is_ascii_digit()))
}
pub fn configure_profile(config: &mut tauri::Config) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let Some(home) = std::env::var_os("INKFOLD_HOME") else {
        return Ok(());
    };
    let path = PathBuf::from(home);
    if !path.is_absolute() || !path.is_dir() {
        return Err("INKFOLD_HOME 必须指向已存在的绝对目录。".to_owned());
    }
    let root = fs::canonicalize(&path).map_err(|e| e.to_string())?;
    let key = root.to_str().ok_or("配置目录名称无效")?.to_lowercase();
    let digest = format!("{:x}", Sha256::digest(key.as_bytes()));
    config.identifier.push_str(".profile-");
    config.identifier.push_str(&digest[..24]);
    // A config-only WebView path is resolved relative to LocalAppData. Construct
    // portable windows explicitly so Tauri never creates an unused profile there.
    config.app.windows[0].create = false;
    // Set this before WebView2 starts. Its cache and origin storage must
    // remain distinct from those used by the normal desktop installation.
    if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
        std::env::set_var(
            "WEBVIEW2_USER_DATA_FOLDER",
            path.join("InkFoldData").join("WebView"),
        );
    }
    Ok(())
}
fn open_window(app: &AppHandle, config: &tauri::utils::config::WindowConfig) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::from_config(app, config)?;
    if std::env::var_os("INKFOLD_HOME").is_some() {
        if let Some(path) = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
        {
            builder = builder.data_directory(path);
        }
    }
    builder.build()?;
    Ok(())
}

pub fn initialize(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    if std::env::var_os("INKFOLD_HOME").is_some() {
        open_window(app.handle(), &app.config().app.windows[0])?;
    } else {
        // An uninstalled portable EXE can share the installed copy's default
        // profile. Explicit purge must wait until the user has closed both.
        use std::os::windows::fs::OpenOptionsExt;
        if let Ok(root) = app.path().app_local_data_dir() {
            if let Ok(guard) = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .share_mode(0)
                .custom_flags(0x04000000) // FILE_FLAG_DELETE_ON_CLOSE
                .open(root.join(".inkfold-running"))
            {
                app.manage(guard);
            }
        }
    }
    Ok(())
}

pub fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    // A separate, explicit portable profile keeps field tests and portable
    // sessions independent of the user's normal recovery files.
    if let Some(value) = std::env::var_os("INKFOLD_HOME") {
        let dir = PathBuf::from(value);
        if dir.is_absolute() && dir.is_dir() {
            return Ok(dir.join("InkFoldData"));
        }
        return Err("INKFOLD_HOME 必须指向已存在的绝对目录".to_owned());
    }
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}
pub fn session(window: &WebviewWindow) -> Result<PathBuf, String> {
    let label = window.label();
    let dir = folder(window.app_handle())?;
    if label == "main" {
        Ok(dir.join("session.json"))
    } else if valid(label) {
        Ok(dir.join(format!("session-{label}.json")))
    } else {
        Err("未知的编辑窗口".into())
    }
}
fn spawn(app: &AppHandle, label: String) -> Result<(), String> {
    if !valid(&label) {
        return Err("无效窗口".into());
    }
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }
    let mut config = app.config().app.windows[0].clone();
    config.label = label;
    open_window(app, &config).map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
pub async fn new_window(app: AppHandle) -> Result<(), String> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    spawn(
        &app,
        format!(
            "aux-{}{:05}",
            nanos,
            NEXT.fetch_add(1, Ordering::Relaxed) % 100000
        ),
    )
}
#[tauri::command]
pub async fn restore_windows(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Ok(());
    }
    let app = window.app_handle();
    let folder = folder(app)?;
    if !folder.exists() {
        return Ok(());
    }
    for item in fs::read_dir(&folder).map_err(|e| e.to_string())?.flatten() {
        let path = item.path();
        let Some(label) = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_prefix("session-"))
            .and_then(|n| n.strip_suffix(".json"))
        else {
            continue;
        };
        if !valid(label) || !item.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        if item.metadata().is_ok_and(|m| m.len() <= 128 * 1024 * 1024) {
            let Some(data) = fs::read(&path)
                .ok()
                .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
            else {
                continue;
            };
            if data["clean"] == false
                && data["items"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|i| i.get("text").is_some()))
            {
                spawn(app, label.to_owned())?
            }
        }
    }
    Ok(())
}
