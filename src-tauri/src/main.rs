#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod pdf;
mod storage;

use tauri::{Emitter, Manager};

#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    use windows::{
        core::{w, HSTRING},
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    };
    let uri = tauri::Url::parse(&url).map_err(|_| "网址无效")?;
    if !matches!(uri.scheme(), "http" | "https" | "mailto") {
        return Err("只允许网页和邮件链接".into());
    }
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(uri.as_str()),
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize <= 32 {
        return Err("无法打开外部链接".into());
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
                let paths: Vec<_> = args
                    .iter()
                    .skip(1)
                    .filter(|a| !a.starts_with('-'))
                    .map(|a| std::path::Path::new(&cwd).join(a))
                    .filter(|p| p.exists())
                    .collect();
                let _ = window.emit("open-paths", paths);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            storage::read_doc,
            storage::save_doc,
            storage::doc_stamp,
            storage::list_dir,
            storage::list_documents,
            storage::search_folder,
            storage::read_image,
            storage::import_image,
            storage::write_export,
            storage::read_session,
            storage::write_session,
            storage::startup_paths,
            open_link,
            pdf::print_pdf
        ])
        .run(tauri::generate_context!())
        .expect("InkFold failed to start");
}
