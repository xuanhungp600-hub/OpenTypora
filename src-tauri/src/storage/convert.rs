//! Explicit reader/writer pairs only. Documents are supplied via stdin, never as
//! options or shell text. A private working directory contains no user files.
use super::*;
use std::{
    os::windows::process::CommandExt,
    process::Command,
    time::{Duration, Instant},
};

#[tauri::command]
pub async fn create_export_folder(path: String) -> Outcome<String> {
    background(move || {
        let dir = Path::new(&path);
        check_path(dir)?;
        check_local(dir)?;
        let info = fs::symlink_metadata(dir).map_err(|e| io_error(dir, e))?;
        if !info.is_dir() || is_link(&info) {
            return Err("请选择普通的本地文件夹".into());
        }
        for i in 0..1000 {
            let out = dir.join(if i == 0 {
                "InkFold-Exports".to_string()
            } else {
                format!("InkFold-Exports-{i}")
            });
            match fs::create_dir(&out) {
                Ok(()) => return path_string(&out),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(io_error(&out, e)),
            }
        }
        Err("请改用其他导出目录".into())
    })
    .await
}

fn pandoc() -> Option<PathBuf> {
    let mut bases: Vec<PathBuf> = ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(env::var_os)
        .map(PathBuf::from)
        .collect();
    if let Some(home) = env::var_os("USERPROFILE") {
        bases.push(PathBuf::from(home).join("AppData/Local"))
    }
    bases
        .into_iter()
        .flat_map(|base| {
            [
                base.join("Pandoc/pandoc.exe"),
                base.join("Programs/Pandoc/pandoc.exe"),
            ]
        })
        .find(|p| {
            p.is_absolute()
                && check_local(p).is_ok()
                && fs::symlink_metadata(p).is_ok_and(|m| m.is_file() && !is_link(&m))
        })
}
#[tauri::command]
pub fn has_pandoc() -> bool {
    pandoc().is_some()
}

pub(super) fn reader(ext: &str) -> Outcome<&'static str> {
    Ok(match ext {
        "html" | "htm" => "html",
        "docx" => "docx",
        "odt" => "odt",
        "epub" => "epub",
        "rtf" => "rtf",
        "tex" | "latex" => "latex",
        "wiki" | "mediawiki" => "mediawiki",
        "rst" => "rst",
        "textile" => "textile",
        "opml" => "opml",
        "org" => "org",
        "csv" => "csv",
        "tsv" => "tsv",
        "pptx" => "pptx",
        "xlsx" => "xlsx",
        "ipynb" => "ipynb",
        "typ" => "typst",
        "adoc" | "asciidoc" => "asciidoc",
        _ => return Err("不支持这种导入格式。".into()),
    })
}
fn writer(ext: &str) -> Outcome<&'static str> {
    Ok(match ext {
        "odt" => "odt",
        "epub" => "epub3",
        "rtf" => "rtf",
        "tex" => "latex",
        "wiki" | "mediawiki" => "mediawiki",
        "rst" => "rst",
        "textile" => "textile",
        "opml" => "opml",
        _ => return Err("不支持这种转换格式。".into()),
    })
}

fn run(data: &[u8], from: &str, to: &str, title: &str, limit: usize) -> Outcome<Vec<u8>> {
    let executable = pandoc()
        .ok_or("此转换需要本地 Pandoc 3。可在用户的 Pandoc 或 Program Files/Pandoc 目录安装。")?;
    if data.len() > DOC_LIMIT {
        return Err("导入或转换源超过 32 MiB。".into());
    }
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let input = dir.path().join("input");
    let out = dir.path().join("result");
    let err = dir.path().join("warnings");
    fs::write(&input, data).map_err(|e| e.to_string())?;
    let mut command = Command::new(&executable);
    command
        .creation_flags(0x08000000)
        .current_dir(dir.path())
        .args([
            "--sandbox",
            "--wrap=none",
            "--from",
            from,
            "--to",
            to,
            "-o",
            "-",
        ])
        .stdin(File::open(&input).map_err(|e| e.to_string())?)
        .stdout(File::create(&out).map_err(|e| e.to_string())?)
        .stderr(File::create(&err).map_err(|e| e.to_string())?);
    if !to.starts_with("gfm") {
        command.arg("--standalone").arg(format!(
            "--metadata=title:{}",
            title
                .chars()
                .filter(|c| !c.is_control())
                .take(200)
                .collect::<String>()
        ));
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("无法启动本地 Pandoc：{e}"))?;
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e.to_string());
            }
        }
        if start.elapsed() > Duration::from_secs(50)
            || out.metadata().is_ok_and(|m| m.len() > limit as u64)
            || err.metadata().is_ok_and(|m| m.len() > MIB as u64)
        {
            let _ = child.kill();
            let _ = child.wait();
            return Err("转换超时或内容过大，已取消，未改动目标文件。".into());
        }
        std::thread::sleep(Duration::from_millis(30));
    };
    if !status.success() {
        let message = read_limited(&err, MIB).unwrap_or_default();
        return Err(format!(
            "文档转换失败：{}",
            String::from_utf8_lossy(&message)
                .chars()
                .take(520)
                .collect::<String>()
        ));
    }
    let bytes = read_limited(&out, limit)?;
    if bytes.is_empty() {
        return Err("文档转换结果为空".into());
    }
    Ok(bytes)
}

fn valid_output(ext: &str, data: &[u8]) -> bool {
    match ext {
        "epub" | "odt" => {
            data.starts_with(b"PK\x03\x04") && data.windows(8).take(4096).any(|b| b == b"mimetype")
        }
        "rtf" => data.starts_with(b"{\\rtf"),
        "opml" => {
            std::str::from_utf8(data).is_ok_and(|s| s.contains("<opml") && s.contains("</opml>"))
        }
        "tex" | "textile" | "wiki" | "mediawiki" | "rst" => {
            !data.contains(&0) && std::str::from_utf8(data).is_ok()
        }
        _ => false,
    }
}
pub(super) fn write_converted(path: &Path, kind: &str, data: &[u8]) -> Outcome<()> {
    check_path(path)?;
    let ext = extension(path);
    if writer(&ext)? != writer(kind)? || !valid_output(&ext, data) {
        return Err("文档格式和扩展名不一致，未写入文件。".into());
    }
    write_atomic(path, data, None, false)
}
#[tauri::command]
pub async fn write_converted_file(path: String, kind: String, data: String) -> Outcome<()> {
    background(move || {
        let path = Path::new(&path);
        check_local(path)?;
        let bytes = decode_base64(&data, EXPORT_LIMIT)?;
        write_converted(path, &kind, &bytes)
    })
    .await
}
#[tauri::command]
pub async fn convert_document(
    path: String,
    kind: String,
    markdown: String,
    title: String,
) -> Outcome<()> {
    background(move || {
        let output = writer(&kind)?;
        let target = Path::new(&path);
        if writer(&extension(target))? != output {
            return Err("扩展名不匹配".into());
        }
        let data = run(
            markdown.as_bytes(),
            "markdown+tex_math_dollars+pipe_tables+task_lists-raw_tex-raw_html",
            output,
            &title,
            EXPORT_LIMIT,
        )?;
        write_converted(target, &kind, &data)
    })
    .await
}
#[tauri::command]
pub async fn read_import(path: String) -> Outcome<String> {
    background(move || {
        let p = Path::new(&path);
        check_local(p)?;
        check_path(p)?;
        match extension(p).as_str() {
            "docx" | "odt" | "epub" | "opml" | "html" | "htm" | "csv" | "tsv" => {}
            _ => return Err("不支持的本地导入文件".into()),
        }
        Ok(STANDARD.encode(read_limited(p, DOC_LIMIT)?))
    })
    .await
}
#[tauri::command]
pub async fn import_document(path: String) -> Outcome<String> {
    background(move || {
        let p = Path::new(&path);
        check_path(p)?;
        check_local(p)?;
        let from = reader(&extension(p))?;
        let doc = read_limited(p, DOC_LIMIT)?;
        let content = run(
            &doc,
            from,
            "gfm+tex_math_dollars+footnotes-raw_html",
            "",
            DOC_LIMIT,
        )?;
        let text = String::from_utf8(content).map_err(|_| "转换后的 Markdown 不是 UTF-8")?;
        if text.contains('\0') {
            return Err("转换后的文本包含空字节".into());
        }
        Ok(normalize(text).0)
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_wrong_format_and_options() {
        assert!(writer("pdf").is_err() && reader("--lua-filter").is_err());
        assert!(!valid_output("odt", b"not a file"));
        assert!(!valid_output("opml", b"<xml/>"));
    }
    #[test]
    fn available_pandoc_formats() {
        if pandoc().is_none() {
            eprintln!("本机没有 Pandoc，跳过可选转换器检查");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        for kind in [
            "odt", "epub", "rtf", "tex", "wiki", "rst", "textile", "opml",
        ] {
            let path = dir.path().join(format!("稿件.{kind}"));
            let body = "# 墨栖\n\n正文 42\n\n```rust\nfn run() {}\n```";
            let data = run(
                body.as_bytes(),
                "markdown+tex_math_dollars+pipe_tables+task_lists-raw_tex-raw_html",
                writer(kind).unwrap(),
                "墨栖",
                EXPORT_LIMIT,
            )
            .unwrap();
            write_converted(&path, kind, &data).unwrap_or_else(|e| panic!("{kind}: {e}"));
            let md = run(
                &data,
                reader(kind).unwrap(),
                "gfm+tex_math_dollars+footnotes-raw_html",
                "",
                DOC_LIMIT,
            )
            .unwrap_or_else(|e| panic!("{kind}: {e}"));
            let md = String::from_utf8(md).unwrap();
            assert!(
                md.contains("墨栖") || md.contains("42"),
                "{kind} round trip: {md}"
            );
        }
    }
}
