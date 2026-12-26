#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[path = "windows.rs"]
mod editor_windows;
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
    // Namespace the single-instance lock before any plugin starts. Opening a
    // file in a portable profile must never forward it to the installed app.
    let mut context = tauri::generate_context!();
    if let Err(reason) = editor_windows::configure_profile(context.config_mut()) {
        use windows::{
            core::{w, HSTRING},
            Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK},
        };
        unsafe {
            let _ = MessageBoxW(
                None,
                &HSTRING::from(reason),
                w!("InkFold"),
                MB_ICONERROR | MB_OK,
            );
        }
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(window) = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().values().next().cloned())
            {
                let _ = window.unminimize();
                let _ = window.set_focus();
                let paths =
                    storage::open_targets(std::path::Path::new(&cwd), args.into_iter().skip(1));
                let _ = window.emit_to(window.label(), "open-paths", paths);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(editor_windows::initialize)
        .invoke_handler(tauri::generate_handler![
            editor_windows::new_window,
            editor_windows::restore_windows,
            storage::ops::new_entry,
            storage::ops::document_link,
            storage::ops::relative_links,
            storage::ops::manage_image,
            storage::ops::move_document,
            storage::ops::reopen_encoded,
            storage::ops::document_info,
            storage::ops::reveal_file,
            storage::ops::recycle_doc,
            storage::convert::create_export_folder,
            storage::convert::has_pandoc,
            storage::convert::write_converted_file,
            storage::convert::convert_document,
            storage::convert::import_document,
            storage::convert::read_import,
            storage::read_doc,
            storage::save_doc,
            storage::doc_stamp,
            storage::list_dir,
            storage::list_documents,
            storage::search_folder,
            storage::read_image,
            storage::read_media,
            storage::net_images::fetch_picture,
            storage::net_images::send_picture,
            storage::import_image,
            storage::write_export,
            storage::save_resource,
            storage::read_session,
            storage::write_session,
            storage::startup_paths,
            open_link,
            pdf::print_pdf
        ])
        .run(context)
        .expect("InkFold failed to start");
}
