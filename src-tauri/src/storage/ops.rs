//! Native document operations. No arbitrary command strings, no permanent delete fallback.
use super::*;
use windows::{
    core::HSTRING,
    Win32::{
        Storage::FileSystem::{MoveFileExW, MOVEFILE_COPY_ALLOWED, MOVEFILE_WRITE_THROUGH},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{
            FileOperation, IFileOperation, ILCreateFromPathW, IShellItem,
            SHCreateItemFromParsingName, SHOpenFolderAndSelectItems, FOFX_RECYCLEONDELETE,
            FOF_ALLOWUNDO,
        },
    },
};

fn validate_name(name: &str) -> Outcome<()> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(
        stem.as_str(),
        "CON" | "NUL" | "AUX" | "PRN" | "CLOCK$" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|n| {
            n.chars().count() == 1
                && n.contains([
                    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³',
                ])
        })
    });
    if name.trim().is_empty()
        || name.ends_with([' ', '.'])
        || name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
        || name.chars().any(char::is_control)
        || reserved
    {
        return Err("名称不能包含路径、设备名称或无效字符。".into());
    }
    Ok(())
}

fn create_entry(dir: &Path, name: &str, directory: bool) -> Outcome<String> {
    check_local(dir)?;
    check_path(dir)?;
    let meta = fs::symlink_metadata(dir).map_err(|e| io_error(dir, e))?;
    if !meta.is_dir() || is_link(&meta) {
        return Err("请在普通的本地目录下创建。".into());
    }
    validate_name(name)?;
    let path = dir.join(name);
    if !directory && !is_doc(&path) {
        return Err("请使用 Markdown 或文本扩展名。".into());
    }
    let display = path_string(&path)?;
    let result = if directory {
        fs::create_dir(&path)
    } else {
        File::create_new(&path).map(drop)
    };
    result.map_err(|e| {
        if e.kind() == io::ErrorKind::AlreadyExists {
            "已存在同名文件或目录。".into()
        } else {
            io_error(&path, e)
        }
    })?;
    Ok(display)
}
#[tauri::command]
pub async fn new_entry(parent: String, name: String, directory: bool) -> Outcome<String> {
    background(move || create_entry(Path::new(&parent), &name, directory)).await
}

// Only reached by an explicit click. Never create a link target while
// resolving it. A separate confirmation is required before new_entry.
fn inspect_link(doc: &Path, relative: &str) -> Outcome<(String, String)> {
    check_path(doc)?;
    check_local(doc)?;
    if !is_doc(doc) || !doc.is_file() {
        return Err("请先保存当前文档。".into());
    }
    let link = Path::new(relative);
    if link.is_absolute() || link.has_root() || relative.contains(':') || relative.is_empty() {
        return Err("请使用相对文件路径。".into());
    }
    let parent = doc.parent().ok_or("文档目录无效。")?;
    let mut path = parent.to_path_buf();
    for part in link.components() {
        match part {
            Component::Normal(p) => {
                validate_name(p.to_str().ok_or("文件名不正确。")?)?;
                path.push(p);
            }
            Component::CurDir => continue,
            Component::ParentDir if path.pop() => continue,
            _ => return Err("文件路径无效。".into()),
        }
        match fs::symlink_metadata(&path) {
            Ok(m) if is_link(&m) => return Err("不自动打开链接或映射目录。".into()),
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(io_error(&path, e)),
            _ => {}
        }
    }
    let target = path_string(&path)?;
    let kind = if path.is_dir() {
        "dir"
    } else if is_doc(&path) && path.is_file() {
        "doc"
    } else if path.is_file() {
        // Non-document links can be revealed in Explorer, never executed.
        "attachment"
    } else if !path.try_exists().map_err(|e| io_error(&path, e))?
        && path.starts_with(parent)
        && path.parent().is_some_and(Path::is_dir)
    {
        if relative.ends_with(['/', '\\']) {
            "new-dir"
        } else if is_doc(&path) {
            "new-doc"
        } else {
            return Err("仅能新建 Markdown、文本或以斜杠结尾的文件夹链接。".into());
        }
    } else {
        return Err("找不到目标，或者文件类型不受支持。".into());
    };
    Ok((kind.to_string(), target))
}
#[tauri::command]
pub async fn document_link(path: String, relative: String) -> Outcome<(String, String)> {
    background(move || inspect_link(Path::new(&path), &relative)).await
}

// Return only portable Markdown destinations. A failed multi-file operation
// leaves the original document and selection unchanged.
fn relative_destination(doc: &Path, file: &Path) -> Outcome<(String, String)> {
    check_local(doc)?;
    check_path(doc)?;
    check_local(file)?;
    check_path(file)?;
    // A shell drop and a saved document can spell the same local volume
    // with different (ordinary or extended) Windows path prefixes.
    let doc_name = path_string(doc)?;
    let file_name = path_string(file)?;
    let doc = Path::new(&doc_name);
    let file = Path::new(&file_name);
    let start = doc.parent().ok_or("请先保存当前文档。")?;
    let parts = |p: &Path| -> Outcome<Vec<String>> {
        p.components()
            .map(|part| match part {
                Component::Normal(name) => {
                    let name = name.to_str().ok_or("无法识别文件名。")?;
                    validate_name(name)?;
                    Ok(name.to_owned())
                }
                Component::RootDir | Component::Prefix(_) => {
                    Ok(part.as_os_str().to_string_lossy().to_string())
                }
                _ => Err("请选择完整的本地文件路径。".to_string()),
            })
            .collect()
    };
    let from = parts(start)?;
    let to = parts(file)?;
    let common = from
        .iter()
        .zip(&to)
        .take_while(|(a, b)| a.to_lowercase() == b.to_lowercase())
        .count();
    if common < 2 {
        return Err("相对链接需要文档和目标在同一盘符。".into());
    }
    let mut segments = vec![".."; from.len() - common];
    segments.extend(to[common..].iter().map(String::as_str));
    let mut relative = if segments.is_empty() {
        ".".to_owned()
    } else {
        segments.join("/")
    };
    let (kind, _) = inspect_link(doc, &relative)?;
    if kind.starts_with("new-") {
        return Err("链接目标已移动，请重新选择。".into());
    }
    if kind == "dir" {
        relative.push('/');
    }
    let label = file.file_name().and_then(OsStr::to_str).unwrap_or("文件夹");
    Ok((label.to_owned(), relative))
}

#[tauri::command]
pub async fn relative_links(path: String, targets: Vec<String>) -> Outcome<Vec<(String, String)>> {
    if targets.is_empty() || targets.len() > 100 {
        return Err("每次可插入 1 到 100 个本地链接。".into());
    }
    background(move || {
        targets
            .iter()
            .map(|p| relative_destination(Path::new(&path), Path::new(p)))
            .collect()
    })
    .await
}

#[test]
fn dropped_links_are_relative_and_keep_attachments_inert() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("周记");
    fs::create_dir(&root).unwrap();
    let doc = root.join("a.md");
    let other = dir.path().join("表 #1 (A).pdf");
    fs::write(&doc, "hello").unwrap();
    fs::write(&other, "sample").unwrap();
    let (_, link) = relative_destination(&doc, &other).unwrap();
    assert_eq!(link, "../表 #1 (A).pdf");
    assert_eq!(inspect_link(&doc, &link).unwrap().0, "attachment");
    assert_eq!(relative_destination(&doc, &root).unwrap().1, "./");
    assert_eq!(relative_destination(&doc, &doc).unwrap().1, "a.md");
    assert_eq!(
        relative_destination(&doc, &fs::canonicalize(&other).unwrap())
            .unwrap()
            .1,
        link
    );
    let different_drive = if doc.to_string_lossy().starts_with("Z:") {
        r"Y:\\b.md"
    } else {
        r"Z:\\b.md"
    };
    assert!(relative_destination(&doc, Path::new(different_drive))
        .unwrap_err()
        .contains("同一盘符"));
    assert!(relative_destination(&doc, &root.join("absent.md")).is_err());
    assert!(relative_destination(&doc, Path::new(r"\\server\private\file.md")).is_err());
    assert!(relative_destination(&doc, Path::new("relative.md")).is_err());
}
#[test]
fn linked_documents_do_not_create_or_replace_files() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("journal");
    fs::create_dir(&root).unwrap();
    let doc = root.join("a.md");
    fs::write(&doc, "ok").unwrap();
    assert_eq!(inspect_link(&doc, "./a.md").unwrap().0, "doc");
    assert_eq!(inspect_link(&doc, "新 文档.md").unwrap().0, "new-doc");
    assert_eq!(inspect_link(&doc, "子文件夹/").unwrap().0, "new-dir");
    assert_eq!(inspect_link(&doc, ".").unwrap().0, "dir");
    assert!(!root.join("新 文档.md").exists());
    for f in [
        "../out.md",
        "//server/share/a.md",
        "CON.md",
        "a.exe",
        "a.md:ads.txt",
        "sub/missing.md",
    ] {
        assert!(inspect_link(&doc, f).is_err());
    }
}
pub(super) fn legacy_codec(name: &str) -> Outcome<&'static encoding_rs::Encoding> {
    match name {
        "GBK" => Ok(GBK),
        "Big5" => Ok(encoding_rs::BIG5),
        "Shift_JIS" => Ok(encoding_rs::SHIFT_JIS),
        "Windows-1252" => Ok(encoding_rs::WINDOWS_1252),
        "EUC-KR" => Ok(encoding_rs::EUC_KR),
        _ => Err("不支持的文本编码".into()),
    }
}
fn explicit(bytes: &[u8], encoding: &str) -> Outcome<(String, bool)> {
    let (text, bom) = match encoding {
        "UTF-8" => (
            std::str::from_utf8(bytes.strip_prefix(UTF8_BOM).unwrap_or(bytes))
                .map_err(|_| "无法按 UTF-8 解码")?
                .to_owned(),
            bytes.starts_with(UTF8_BOM),
        ),
        "UTF-16LE" | "UTF-16BE" => {
            let le = encoding == "UTF-16LE";
            let marker = if le { [255u8, 254] } else { [254u8, 255] };
            let data = bytes.strip_prefix(&marker).unwrap_or(bytes);
            if data.len() % 2 != 0 {
                return Err("UTF-16 末尾不完整".into());
            }
            let words = data.chunks_exact(2).map(|p| {
                if le {
                    u16::from_le_bytes([p[0], p[1]])
                } else {
                    u16::from_be_bytes([p[0], p[1]])
                }
            });
            (
                char::decode_utf16(words)
                    .collect::<Result<String, _>>()
                    .map_err(|_| "无效的 UTF-16 数据")?,
                data.len() != bytes.len(),
            )
        }
        _ => (
            legacy_codec(encoding)?
                .decode_without_bom_handling_and_without_replacement(bytes)
                .ok_or("无法无损解码，请选择其他编码。")?
                .into_owned(),
            false,
        ),
    };
    if text.contains('\0') {
        return Err("检测到二进制数据或选择的编码不正确".into());
    }
    Ok((text, bom))
}
#[tauri::command]
pub async fn reopen_encoded(path: String, encoding: String) -> Outcome<Document> {
    background(move || {
        let path = Path::new(&path);
        check_path(path)?;
        if !is_doc(path) {
            return Err("请指定一份文本或 Markdown 文档".into());
        }
        let bytes = read_limited(path, DOC_LIMIT)?;
        let (text, bom) = explicit(&bytes, &encoding)?;
        let (text, eol) = normalize(text);
        Ok(Document {
            path: path_string(path)?,
            text,
            stamp: hash(&bytes),
            encoding,
            bom,
            eol: eol.into(),
        })
    })
    .await
}

fn verify_doc(path: &Path, stamp: &str) -> Outcome<()> {
    check_path(path)?;
    check_local(path)?;
    if !is_doc(path) {
        return Err("仅限已保存的文档".into());
    }
    let meta = fs::symlink_metadata(path).map_err(|e| io_error(path, e))?;
    if !meta.is_file() || is_link(&meta) || meta.permissions().readonly() {
        return Err("不能操作只读、链接或特殊文件".into());
    }
    if stamp != read_stamp(path)? {
        return Err("磁盘内容已变化，请先重新加载文件。".into());
    }
    Ok(())
}
fn relocate(src: &Path, dest: &Path, stamp: &str) -> Outcome<String> {
    let _guard = COMMIT.lock().map_err(|_| "磁盘操作中断")?;
    verify_doc(src, stamp)?;
    check_local(dest)?;
    check_path(dest)?;
    if !is_doc(dest) || dest.try_exists().map_err(|e| io_error(dest, e))? {
        return Err("目标必须为尚不存在的 Markdown 或文本文件。".into());
    }
    let display = path_string(dest)?;
    // No MOVEFILE_REPLACE_EXISTING. If another process wins the name, fail.
    unsafe {
        MoveFileExW(
            &HSTRING::from(src.as_os_str()),
            &HSTRING::from(dest.as_os_str()),
            MOVEFILE_COPY_ALLOWED | MOVEFILE_WRITE_THROUGH,
        )
    }
    .map_err(|e| e.to_string())?;
    Ok(display)
}
#[tauri::command]
pub async fn move_document(path: String, destination: String, stamp: String) -> Outcome<String> {
    background(move || relocate(Path::new(&path), Path::new(&destination), &stamp)).await
}
fn apartment(work: impl FnOnce() -> Outcome<()> + Send + 'static) -> Outcome<()> {
    std::thread::spawn(move || {
        // Create a separate STA for shell APIs. Tauri worker threads may use MTA.
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }
            .ok()
            .map_err(|e| e.to_string())?;
        let result = work();
        unsafe { CoUninitialize() };
        result
    })
    .join()
    .map_err(|_| "资源管理器服务中断".to_owned())?
}
// Resolved paths never come from an arbitrary command. Both the file on
// disk and the bytes displayed when the user confirmed must still agree.
fn modify_picture(
    doc: &Path,
    src: &str,
    expected: &[u8],
    to: Option<&str>,
    copy: bool,
) -> Outcome<String> {
    if !is_doc(doc) || !doc.is_file() {
        return Err("请先保存文档。".into());
    }
    let origin = image_path(src, Some(doc))?;
    let base = doc.parent().ok_or("文档目录无效")?;
    let (kind, _) = image_type(expected)?;
    let suffix = |p: &Path| {
        let ext = extension(p);
        kind == ext || kind == "jpg" && matches!(ext.as_str(), "jpeg" | "jfif" | "jiff")
    };
    if !suffix(&origin) {
        return Err("图片内容和扩展名不匹配。".into());
    }
    let target = if let Some(to) = to {
        if to.is_empty() || to.starts_with(['/', '\\']) {
            return Err("请输入文档所在目录下的相对路径。".into());
        }
        let relative = to.replace('\\', "/");
        let mut dest = base.to_owned();
        let mut parts = relative.split('/').peekable();
        while let Some(part) = parts.next() {
            validate_name(part)?;
            dest.push(part);
            if parts.peek().is_some() {
                let meta = fs::symlink_metadata(&dest).map_err(|_| "请选择已存在的子目录。")?;
                if !meta.is_dir() || is_link(&meta) {
                    return Err("图片不能穿过链接目录。".into());
                }
            }
        }
        check_path(&dest)?;
        let root = fs::canonicalize(base).map_err(|e| io_error(base, e))?;
        let parent = dest.parent().ok_or("无效图片目录")?;
        let resolved = fs::canonicalize(parent).map_err(|e| io_error(parent, e))?;
        if !resolved.starts_with(&root) || !suffix(&dest) {
            return Err("请保留原格式和扩展名，并选择文档目录或子目录。".into());
        }
        if dest.try_exists().map_err(|e| io_error(&dest, e))? {
            return Err("已存在同名文件，请换一个名称。".into());
        }
        Some((dest, relative))
    } else {
        None
    };
    if target.is_some() && copy {
        if kind == "svg" {
            return Err("不支持复制 SVG 文件。".into());
        }
        let (dest, relative) = target.unwrap();
        if read_limited(&origin, IMAGE_LIMIT)? != expected {
            return Err("原图已经改变，请重新打开文档。".into());
        }
        write_atomic(&dest, expected, None, true)?;
        return Ok(relative);
    }
    let _guard = COMMIT.lock().map_err(|_| "磁盘操作中断")?;
    if read_limited(&origin, IMAGE_LIMIT)? != expected {
        return Err("原图已经改变，请重新打开文档。".into());
    }
    if let Some((dest, relative)) = target {
        unsafe {
            MoveFileExW(
                &HSTRING::from(origin.as_os_str()),
                &HSTRING::from(dest.as_os_str()),
                MOVEFILE_WRITE_THROUGH,
            )
        }
        .map_err(|e| e.to_string())?;
        Ok(relative)
    } else {
        recycle_path(Path::new(&path_string(&origin)?))?;
        Ok(String::new())
    }
}
#[tauri::command]
pub async fn manage_image(
    path: String,
    src: String,
    data: String,
    action: String,
    destination: Option<String>,
) -> Outcome<String> {
    background(move || {
        let expected = decode_base64(&data, IMAGE_LIMIT)?;
        let doc = PathBuf::from(path);
        match action.as_str() {
            "copy" | "move" => modify_picture(
                &doc,
                &src,
                &expected,
                Some(&destination.ok_or("缺少目标文件名")?),
                action == "copy",
            ),
            "recycle" => {
                apartment(move || modify_picture(&doc, &src, &expected, None, false).map(|_| ()))
                    .map(|_| String::new())
            }
            _ => Err("未知图片操作。".into()),
        }
    })
    .await
}
fn recycle_path(path: &Path) -> Outcome<()> {
    unsafe {
        let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)
            .map_err(|e| e.to_string())?;
        let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None)
            .map_err(|e| e.to_string())?;
        op.SetOperationFlags(FOFX_RECYCLEONDELETE | FOF_ALLOWUNDO)
            .map_err(|e| e.to_string())?;
        op.DeleteItem(&item, None).map_err(|e| e.to_string())?;
        op.PerformOperations().map_err(|e| e.to_string())?;
        if op
            .GetAnyOperationsAborted()
            .map_err(|e| e.to_string())?
            .as_bool()
            || path.exists()
        {
            return Err("移入回收站已取消或失败".into());
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn recycle_doc(path: String, stamp: String) -> Outcome<()> {
    background(move || {
        apartment(move || {
            let path = Path::new(&path);
            let _guard = COMMIT.lock().map_err(|_| "磁盘操作中断")?;
            verify_doc(path, &stamp)?;
            recycle_path(path)?;
            Ok(())
        })
    })
    .await
}
#[tauri::command]
pub async fn reveal_file(path: String) -> Outcome<()> {
    background(move || {
        apartment(move || {
            let path = Path::new(&path);
            check_path(path)?;
            check_local(path)?;
            if !path.exists() {
                return Err("磁盘上不存在这个项目".into());
            }
            unsafe {
                let id = ILCreateFromPathW(&HSTRING::from(path.as_os_str()));
                if id.is_null() {
                    return Err("无法定位磁盘项目".into());
                }
                let result = SHOpenFolderAndSelectItems(id, None, 0);
                CoTaskMemFree(Some(id.cast()));
                result.map_err(|e| e.to_string())
            }
        })
    })
    .await
}
#[tauri::command]
pub async fn document_info(path: String) -> Outcome<serde_json::Value> {
    background(move||{
        let p=Path::new(&path);check_path(p)?;
        if !is_doc(p){return Err("仅支持文档属性".into())}
        let meta=fs::metadata(p).map_err(|e|io_error(p,e))?;
        let millis=|t:io::Result<std::time::SystemTime>| t.ok()?.duration_since(std::time::UNIX_EPOCH).ok().map(|d|d.as_millis() as u64);
        Ok(serde_json::json!({"bytes":meta.len(),"modified":millis(meta.modified()),"created":millis(meta.created()),"readonly":meta.permissions().readonly()}))
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn image_operations_are_scoped_and_check_content() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let doc = root.join("一篇短文.md");
        let picture = b"\x89PNG\r\n\x1a\nsample";
        fs::write(&doc, "![内容](a.png)").unwrap();
        fs::write(root.join("a.png"), picture).unwrap();
        fs::create_dir(root.join("插图")).unwrap();
        for dest in [
            "NUL.png",
            "../b.png",
            "a.png",
            "b.exe",
            "\\b.png",
            "b.png:c.png",
            "插图/../b.png",
        ] {
            assert!(modify_picture(&doc, "a.png", picture, Some(dest), false).is_err());
        }
        assert!(modify_picture(
            &doc,
            "a.png",
            b"\x89PNG\r\n\x1a\nstale",
            Some("b.png"),
            false
        )
        .is_err());
        assert!(modify_picture(&doc, "a.png", picture, Some("插图/图.png"), true).is_ok());
        assert!(modify_picture(&doc, "a.png", picture, Some("新.png"), false).is_ok());
        assert_eq!(fs::read(root.join("新.png")).unwrap(), picture);
        assert_eq!(fs::read(root.join("插图/图.png")).unwrap(), picture);
        assert!(!root.join("a.png").exists());
        let jpeg = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\xff\xd9";
        fs::write(root.join("旧图.jfif"), jpeg).unwrap();
        assert!(modify_picture(&doc, "旧图.jfif", jpeg, Some("插图/图.jiff"), true).is_ok());
        assert_eq!(fs::read(root.join("插图/图.jiff")).unwrap(), jpeg);
        assert!(modify_picture(&doc, "旧图.jfif", jpeg, Some("伪装.png"), false).is_err());
    }
    #[test]
    fn creating_in_tree_never_overwrites_or_escapes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let path = PathBuf::from(create_entry(root, "随记", true).unwrap());
        let file = PathBuf::from(create_entry(&path, "阅读计划.md", false).unwrap());
        fs::write(&file, "正文").unwrap();
        for invalid in [
            "阅读计划.md",
            "NUL.txt",
            "../other.md",
            r"..\other.md",
            "file.exe",
            "a.md:a.md",
            "demo.md.",
        ] {
            assert!(create_entry(&path, invalid, false).is_err());
        }
        assert!(create_entry(root, "随记", true).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "正文");
    }
    #[test]
    fn safe_move_preserves_existing_files_and_rejects_stale_edits() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("旧稿.md");
        let b = d.path().join("新稿.md");
        let c = d.path().join("另稿.md");
        fs::write(&a, "正文").unwrap();
        fs::write(&b, "保留").unwrap();
        let stamp = read_stamp(&a).unwrap();
        assert!(relocate(&a, &b, &stamp).is_err());
        assert!(relocate(&a, &c, "stale").is_err());
        relocate(&a, &c, &stamp).unwrap();
        assert_eq!(fs::read_to_string(&b).unwrap(), "保留");
        assert_eq!(fs::read_to_string(&c).unwrap(), "正文");
        assert!(!a.exists());
    }
    #[test]
    fn explicit_reopen_roundtrips() {
        for encoding in [
            "Big5",
            "Windows-1252",
            "Shift_JIS",
            "EUC-KR",
            "UTF-16LE",
            "UTF-16BE",
        ] {
            let s = match encoding {
                "Big5" => "中文",
                "Windows-1252" => "café",
                "Shift_JIS" => "日本語",
                "EUC-KR" => "한국어",
                _ => "文档",
            };
            let bytes = encode(s, "LF", false, encoding).unwrap();
            let (text, bom) = explicit(&bytes, encoding).unwrap();
            assert_eq!((text.as_str(), bom), (s, false));
        }
    }
}
