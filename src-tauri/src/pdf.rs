//! Use WebView2's local print pipeline with the same fonts as the editor.
use std::{path::PathBuf, time::Duration};
use webview2_com::{Microsoft::Web::WebView2::Win32::ICoreWebView2_7, PrintToPdfCompletedHandler};
use windows::core::{Interface, HSTRING};

#[tauri::command]
pub async fn print_pdf(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    let dest = PathBuf::from(path);
    if !dest.is_absolute()
        || !dest
            .extension()
            .is_some_and(|v| v.eq_ignore_ascii_case("pdf"))
    {
        return Err("请选择 PDF 文件名".into());
    }
    let temporary = tempfile::Builder::new()
        .suffix(".pdf")
        .tempfile_in(dest.parent().ok_or("无效的保存目录")?)
        .map_err(|e| e.to_string())?
        .into_temp_path();
    let out_file = HSTRING::from(temporary.as_os_str());
    let (send, receive) = tokio::sync::oneshot::channel::<Result<(), String>>();
    window
        .with_webview(move |platform| {
            // The callback runs on the WebView apartment. Never block that thread while printing.
            let sender = std::sync::Arc::new(std::sync::Mutex::new(Some(send)));
            let callback = sender.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, success| {
                let result = hr.map_err(|err| err.to_string()).and_then(|_| {
                    if success {
                        Ok(())
                    } else {
                        Err("PDF 写入失败".to_string())
                    }
                });
                if let Some(tx) = callback.lock().unwrap().take() {
                    let _ = tx.send(result);
                }
                Ok(())
            }));
            // SAFETY: controller is provided by Tauri on the owning thread; PrintToPdf copies the path.
            let start = unsafe {
                platform
                    .controller()
                    .CoreWebView2()
                    .and_then(|wv| wv.cast::<ICoreWebView2_7>())
                    .and_then(|pdf| pdf.PrintToPdf(&out_file, None, &handler))
            };
            if let Err(error) = start {
                if let Some(tx) = sender.lock().unwrap().take() {
                    let _ = tx.send(Err(error.to_string()));
                }
            }
        })
        .map_err(|e| e.to_string())?;
    tokio::time::timeout(Duration::from_secs(90), receive)
        .await
        .map_err(|_| "导出 PDF 超时")?
        .map_err(|_| "打印进程中断")??;
    if temporary.metadata().map_err(|e| e.to_string())?.len() < 50 {
        return Err("未生成有效 PDF".into());
    }
    temporary.persist(dest).map_err(|err| err.error.to_string())
}
