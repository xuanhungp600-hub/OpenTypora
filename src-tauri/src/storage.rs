//! Local files are the source of truth. Edits retain encoding and line endings,
//! while change stamps refer to the original bytes, never to normalized text.
pub mod convert;
pub mod net_images;
pub mod ops;
mod vector;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use encoding_rs::GBK;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    env,
    ffi::OsStr,
    fs::{self, File, Metadata},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};

use tempfile::NamedTempFile;
use walkdir::WalkDir;

type Outcome<T> = Result<T, String>;
const MIB: usize = 1024 * 1024;
const DOC_LIMIT: usize = 32 * MIB;
const IMAGE_LIMIT: usize = 32 * MIB;
const SESSION_LIMIT: usize = 128 * MIB;
const EXPORT_LIMIT: usize = 192 * MIB;
const SEARCH_LIMIT: usize = 500;
const CONFLICT_MISSING: &str = "CONFLICT: 文件已被移动或删除，请另存为或确认重新创建。";
const DOC_EXTENSIONS: &[&str] = &[
    "md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "mdtxt", "mtext", "mdx", "txt", "qmd", "rmd",
];

async fn background<T: Send + 'static>(
    work: impl FnOnce() -> Outcome<T> + Send + 'static,
) -> Outcome<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("后台文件任务中断：{e}"))?
}

fn io_error(path: &Path, err: io::Error) -> String {
    format!("无法访问「{}」：{err}", path.display())
}

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(OsStr::to_str)
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn is_doc(path: &Path) -> bool {
    DOC_EXTENSIONS.contains(&extension(path).as_str())
}

fn is_link(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Includes NTFS junctions as well as symbolic links.
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

/// File dialogs and shell-open always pass absolute paths. Reject alternate
/// streams (including "name.exe:stream.md") and ambiguous device namespaces.
fn check_path(path: &Path) -> Outcome<()> {
    if !path.is_absolute() {
        return Err("请提供完整的本地文件路径。".into());
    }
    #[cfg(windows)]
    for part in path.components() {
        match part {
            Component::Normal(value) if value.to_string_lossy().contains(':') => {
                return Err("不支持 Windows 备用数据流。".into())
            }
            Component::Prefix(prefix)
                if matches!(
                    prefix.kind(),
                    std::path::Prefix::DeviceNS(_) | std::path::Prefix::Verbatim(_)
                ) =>
            {
                return Err("不支持设备路径。".into())
            }
            _ => {}
        }
    }
    Ok(())
}

fn path_string(path: &Path) -> Outcome<String> {
    let raw = path.to_str().ok_or("路径含有无法显示的字符。")?;
    #[cfg(windows)]
    {
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return Ok(format!(r"\\{rest}"));
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return Ok(rest.to_string());
        }
    }
    Ok(raw.to_string())
}

fn read_limited(path: &Path, max: usize) -> Outcome<Vec<u8>> {
    let file = File::open(path).map_err(|e| io_error(path, e))?;
    let meta = file.metadata().map_err(|e| io_error(path, e))?;
    let too_large = || format!("「{}」超过 {} MiB 限制。", path.display(), max / MIB);
    if !meta.is_file() {
        return Err("请选择普通文件。".into());
    }
    if meta.len() > max as u64 {
        return Err(too_large());
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(max as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| io_error(path, e))?;
    if bytes.len() > max {
        return Err(too_large());
    }
    Ok(bytes)
}

fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn read_stamp(path: &Path) -> Outcome<String> {
    check_path(path)?;
    if !is_doc(path) {
        return Err("仅支持检查 Markdown 和文本文件。".into());
    }
    if !path.try_exists().map_err(|e| io_error(path, e))? {
        return Err(CONFLICT_MISSING.into());
    }
    read_limited(path, DOC_LIMIT).map(|b| hash(&b))
}

#[tauri::command]
pub async fn doc_stamp(path: String) -> Outcome<String> {
    background(move || read_stamp(Path::new(&path))).await
}

// Serializes the short commit phase of concurrent saves from multiple tabs.
// Writing/syncing a temporary file never truncates the original. Re-check the
// expected disk bytes immediately before replacing the destination.
static COMMIT: Mutex<()> = Mutex::new(());

fn write_atomic(
    path: &Path,
    bytes: &[u8],
    expected: Option<&str>,
    create_only: bool,
) -> Outcome<()> {
    check_path(path)?;
    let directory = path.parent().ok_or("目标目录无效。")?;
    let mut temp = NamedTempFile::new_in(directory).map_err(|e| io_error(directory, e))?;
    temp.write_all(bytes)
        .and_then(|_| temp.as_file().sync_all())
        .map_err(|e| io_error(path, e))?;
    let _guard = COMMIT.lock().map_err(|_| "写入服务中断，请重启应用。")?;
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if !meta.is_file() || is_link(&meta) {
                return Err("不能覆盖目录、链接或特殊文件。".into());
            }
            if let Some(stamp) = expected {
                if stamp != read_stamp(path)? {
                    return Err("CONFLICT: 其他程序已修改此文件，请先核对磁盘版本。".into());
                }
            }
            if meta.permissions().readonly() {
                return Err("文件是只读的，请选择另存为。".into());
            }
            temp.as_file()
                .set_permissions(meta.permissions())
                .map_err(|e| io_error(path, e))?;
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            if expected.is_some() {
                return Err(CONFLICT_MISSING.into());
            }
        }
        Err(e) => return Err(io_error(path, e)),
    }
    if create_only {
        temp.persist_noclobber(path)
    } else {
        temp.persist(path)
    }
    .map_err(|e| io_error(path, e.error))?;
    Ok(())
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    path: String,
    text: String,
    stamp: String,
    eol: String,
    bom: bool,
    encoding: String,
}

const UTF8_BOM: &[u8] = b"\xef\xbb\xbf";

fn decode(bytes: &[u8]) -> Outcome<(String, &'static str, bool)> {
    let result = if let Some(body) = bytes.strip_prefix(UTF8_BOM) {
        (
            std::str::from_utf8(body)
                .map_err(|_| "UTF-8 文档已损坏。")?
                .to_owned(),
            "UTF-8",
            true,
        )
    } else if bytes.starts_with(b"\xff\xfe") || bytes.starts_with(b"\xfe\xff") {
        let little = bytes[0] == 0xff;
        let mut pairs = bytes[2..].chunks_exact(2);
        if !pairs.remainder().is_empty() {
            return Err("UTF-16 文档末尾不完整。".into());
        }
        let units = pairs.by_ref().map(|p| {
            if little {
                u16::from_le_bytes([p[0], p[1]])
            } else {
                u16::from_be_bytes([p[0], p[1]])
            }
        });
        let text = char::decode_utf16(units)
            .collect::<Result<String, _>>()
            .map_err(|_| "UTF-16 文档包含无效字符。")?;
        (text, if little { "UTF-16LE" } else { "UTF-16BE" }, true)
    } else if let Ok(text) = std::str::from_utf8(bytes) {
        (text.to_owned(), "UTF-8", false)
    } else {
        let text = GBK
            .decode_without_bom_handling_and_without_replacement(bytes)
            .ok_or("无法识别文本编码，请转换为 UTF-8 后再打开。")?;
        let (round_trip, _, invalid) = GBK.encode(&text);
        if invalid || round_trip.as_ref() != bytes {
            return Err("无法无损读取此编码，请先转换为 UTF-8。".into());
        }
        (text.into_owned(), "GBK", false)
    };
    if result.0.contains('\0') {
        return Err("文件含空字节，可能是二进制数据。".into());
    }
    Ok(result)
}

fn normalize(text: String) -> (String, &'static str) {
    if !text.contains('\r') {
        return (text, "LF");
    }
    let pairs = text.matches("\r\n").count();
    let lf = text.matches('\n').count() - pairs;
    let cr = text.matches('\r').count() - pairs;
    let eol = if pairs >= lf && pairs >= cr {
        "CRLF"
    } else if cr > lf {
        "CR"
    } else {
        "LF"
    };
    (text.replace("\r\n", "\n").replace('\r', "\n"), eol)
}

fn encode(text: &str, eol: &str, bom: bool, encoding: &str) -> Outcome<Vec<u8>> {
    use std::borrow::Cow;
    let text = match eol {
        "LF" => Cow::Borrowed(text),
        "CRLF" => Cow::Owned(text.replace('\n', "\r\n")),
        "CR" => Cow::Owned(text.replace('\n', "\r")),
        _ => return Err("不支持此换行格式。".into()),
    };
    match encoding {
        "UTF-8" => {
            let mut bytes = Vec::with_capacity(text.len() + 3);
            if bom {
                bytes.extend_from_slice(UTF8_BOM);
            }
            bytes.extend_from_slice(text.as_bytes());
            Ok(bytes)
        }
        "GBK" | "Big5" | "Shift_JIS" | "Windows-1252" | "EUC-KR" if !bom => {
            let codec = ops::legacy_codec(encoding)?;
            let (bytes, _, invalid) = codec.encode(&text);
            if invalid {
                return Err(format!("{encoding} 无法保存某些字符，请改用 UTF-8 保存。"));
            }
            Ok(bytes.into_owned())
        }
        "UTF-16LE" | "UTF-16BE" => {
            let mut bytes = Vec::new();
            for unit in bom.then_some(0xfeff).into_iter().chain(text.encode_utf16()) {
                let pair = if encoding == "UTF-16LE" {
                    unit.to_le_bytes()
                } else {
                    unit.to_be_bytes()
                };
                bytes.extend_from_slice(&pair);
            }
            Ok(bytes)
        }
        _ => Err("不支持此编码或字节顺序标记组合。".into()),
    }
}

fn open_document(path: &Path) -> Outcome<Document> {
    check_path(path)?;
    if !is_doc(path) && !matches!(extension(path).as_str(), "css" | "json" | "js") {
        return Err("请选择 Markdown、文本文件或支持的配置文件。".into());
    }
    let path = fs::canonicalize(path).map_err(|e| io_error(path, e))?;
    let bytes = read_limited(&path, DOC_LIMIT)?;
    let (text, encoding, bom) = decode(&bytes)?;
    let (text, eol) = normalize(text);
    Ok(Document {
        path: path_string(&path)?,
        text,
        stamp: hash(&bytes),
        eol: eol.into(),
        bom,
        encoding: encoding.into(),
    })
}

#[tauri::command]
pub async fn read_doc(path: String) -> Outcome<Document> {
    background(move || open_document(Path::new(&path))).await
}

fn save_document(
    path: &Path,
    text: String,
    stamp: Option<&str>,
    eol: String,
    bom: bool,
    encoding: String,
) -> Outcome<Document> {
    if !is_doc(path) {
        return Err("请使用 .md、.markdown 或 .txt 等文档扩展名。".into());
    }
    if text.contains('\0') {
        return Err("文档含空字节，无法作为文本保存。".into());
    }
    let (text, _) = normalize(text);
    let bytes = encode(&text, &eol, bom, &encoding)?;
    if bytes.len() > DOC_LIMIT {
        return Err("文档超过 32 MiB，请拆分后保存。".into());
    }
    let display = path_string(path)?;
    write_atomic(path, &bytes, stamp, false)?;
    Ok(Document {
        path: display,
        text,
        stamp: hash(&bytes),
        eol,
        bom,
        encoding,
    })
}

#[tauri::command]
pub async fn save_doc(
    path: String,
    text: String,
    stamp: Option<String>,
    eol: String,
    bom: bool,
    encoding: String,
) -> Outcome<Document> {
    background(move || save_document(Path::new(&path), text, stamp.as_deref(), eol, bom, encoding))
        .await
}

#[derive(Serialize, Debug)]
pub struct Entry {
    name: String,
    path: String,
    dir: bool,
    changed: u64,
    created: u64,
    bytes: u64,
}

fn time_key(time: io::Result<std::time::SystemTime>) -> u64 {
    time.ok()
        .and_then(|stamp| stamp.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

fn ignored_dir(path: &Path) -> bool {
    matches!(
        path.file_name().and_then(OsStr::to_str),
        Some(
            ".git" | ".hg" | ".svn" | "node_modules" | "$RECYCLE.BIN" | "System Volume Information"
        )
    )
}

#[cfg(test)]
fn list(path: &Path) -> Outcome<Vec<Entry>> {
    list_visible(path, false, true)
}
fn list_visible(path: &Path, all: bool, hidden: bool) -> Outcome<Vec<Entry>> {
    check_path(path)?;
    let children = fs::read_dir(path).map_err(|e| io_error(path, e))?;
    let mut result = Vec::new();
    for child in children.flatten() {
        let path = child.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if is_link(&meta)
            || (!hidden && hidden_path(&path, &meta))
            || (meta.is_dir() && ignored_dir(&path))
            || (!meta.is_dir() && (!meta.is_file() || (!all && !is_doc(&path))))
        {
            continue;
        }
        let Ok(full) = path_string(&path) else {
            continue;
        };
        result.push(Entry {
            name: child.file_name().to_string_lossy().into_owned(),
            path: full,
            dir: meta.is_dir(),
            changed: time_key(meta.modified()),
            created: time_key(meta.created()),
            bytes: if meta.is_file() { meta.len() } else { 0 },
        });
    }
    result.sort_by_cached_key(|e| (!e.dir, e.name.to_lowercase()));
    Ok(result)
}

#[tauri::command]
pub async fn list_dir(
    path: String,
    all: Option<bool>,
    hidden: Option<bool>,
) -> Outcome<Vec<Entry>> {
    background(move || {
        list_visible(
            Path::new(&path),
            all.unwrap_or(false),
            hidden.unwrap_or(true),
        )
    })
    .await
}

// File name lookup does not open or decode any of the documents.
#[tauri::command]
pub async fn list_documents(
    path: String,
    all: Option<bool>,
    hidden: Option<bool>,
    exclude: Option<String>,
    order: Option<String>,
) -> Outcome<Vec<String>> {
    background(move || {
        let root = Path::new(&path);
        check_path(root)?;
        fs::read_dir(root).map_err(|e| io_error(root, e))?;
        let mut names = Vec::new();
        let sort = order.as_deref().unwrap_or("name");
        let use_metadata = matches!(sort, "changed" | "created" | "bytes");
        for item in visible_tree(
            root,
            all.unwrap_or(false),
            hidden.unwrap_or(true),
            exclusions(exclude.as_deref().unwrap_or(""))?,
        )
        .take(50_000)
        {
            if let Ok(full) = path_string(item.path()) {
                let key = if use_metadata {
                    item.metadata().ok().map_or(0, |meta| match sort {
                        "changed" => time_key(meta.modified()),
                        "created" => time_key(meta.created()),
                        _ => meta.len(),
                    })
                } else {
                    0
                };
                names.push((full, key));
                if names.len() >= 10_000 {
                    break;
                }
            }
        }
        if use_metadata {
            names.sort_by_key(|v| std::cmp::Reverse(v.1));
        }
        Ok(names.into_iter().map(|(name, _)| name).collect())
    })
    .await
}

#[derive(Serialize, Debug)]
pub struct Hit {
    path: String,
    line: usize,
    excerpt: String,
    start: usize,
    end: usize,
}

fn hidden_path(path: &Path, meta: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    meta.file_attributes() & 2 != 0
        || path
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with('.'))
}
fn exclusions(value: &str) -> Outcome<Option<regex::Regex>> {
    if value.trim().is_empty() {
        return Ok(None);
    }
    if value.chars().count() > 500 {
        return Err("排除模式太长".into());
    }
    let patterns = value
        .split([',', '，'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            s.split('*')
                .map(regex::escape)
                .collect::<Vec<_>>()
                .join(".*")
        })
        .collect::<Vec<_>>()
        .join("|");
    if patterns.is_empty() {
        return Ok(None);
    }
    regex::RegexBuilder::new(&format!("^(?:{patterns})$"))
        .case_insensitive(true)
        .size_limit(2 * MIB)
        .build()
        .map(Some)
        .map_err(|e| format!("文件筛选表达式无效：{e}"))
}
fn visible_tree(
    root: &Path,
    all: bool,
    hidden: bool,
    ignored: Option<regex::Regex>,
) -> impl Iterator<Item = walkdir::DirEntry> {
    WalkDir::new(root)
        .follow_links(false)
        .max_depth(64)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(move |e| {
            e.depth() == 0
                || (!e.file_type().is_symlink()
                    && !ignored
                        .as_ref()
                        .is_some_and(|p| p.is_match(&e.file_name().to_string_lossy()))
                    && (hidden || e.metadata().is_ok_and(|m| !hidden_path(e.path(), &m)))
                    && (!e.file_type().is_dir()
                        || (!ignored_dir(e.path())
                            && e.metadata().is_ok_and(|meta| !is_link(&meta)))))
        })
        .flatten()
        .filter(move |e| {
            e.file_type().is_file()
                && (all || is_doc(e.path()))
                && e.metadata().is_ok_and(|meta| !is_link(&meta))
        })
}

#[cfg(test)]
fn search(root: &Path, query: &str, case_sensitive: bool) -> Outcome<Vec<Hit>> {
    search_with(root, query, case_sensitive, false, false, true, "", false)
}
fn search_with(
    root: &Path,
    query: &str,
    case_sensitive: bool,
    regexp: bool,
    whole_word: bool,
    hidden: bool,
    exclude: &str,
    markdown_only: bool,
) -> Outcome<Vec<Hit>> {
    check_path(root)?;
    fs::read_dir(root).map_err(|e| io_error(root, e))?;
    let mut results = Vec::new();
    if query.is_empty() {
        return Ok(results);
    }
    if query.len() > 8192 {
        return Err("搜索表达式过长".into());
    }
    let needle = if regexp {
        query.to_string()
    } else {
        regex::escape(query)
    };
    let pattern = if whole_word {
        format!(r"\b(?:{needle})\b")
    } else {
        needle
    };
    let matcher = regex::RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .size_limit(4 * MIB)
        .build()
        .map_err(|e| format!("搜索表达式无效：{e}"))?;
    for entry in visible_tree(root, false, hidden, exclusions(exclude)?) {
        let path = entry.path();
        if markdown_only && extension(path) == "txt" {
            continue;
        }
        let Ok(bytes) = read_limited(path, 8 * MIB) else {
            continue;
        };
        let Ok((text, _, _)) = decode(&bytes) else {
            continue;
        };
        let (normalized, _) = normalize(text);
        for (index, line) in normalized.lines().enumerate() {
            let mut previous = 0;
            let mut units = 0;
            for matched in matcher.find_iter(line) {
                let at = matched.start();
                units += line[previous..at].encode_utf16().count();
                let start = units;
                units += matched.as_str().encode_utf16().count();
                previous = matched.end();
                // Collect a bounded context on either side of this particular
                // match, including when a long line contains hundreds of hits.
                let left = line[..at]
                    .char_indices()
                    .rev()
                    .nth(59)
                    .map_or(0, |(i, _)| i);
                let mut chars = line[left..].chars();
                let mut excerpt = if left > 0 {
                    String::from("…")
                } else {
                    String::new()
                };
                excerpt.extend(chars.by_ref().take(170));
                if chars.next().is_some() {
                    excerpt.push('…')
                }
                results.push(Hit {
                    path: path_string(path)?,
                    line: index + 1,
                    excerpt,
                    start,
                    end: units,
                });
                if results.len() == SEARCH_LIMIT {
                    return Ok(results);
                }
            }
        }
    }
    Ok(results)
}

#[tauri::command]
pub async fn search_folder(
    path: String,
    query: String,
    case_sensitive: bool,
    regexp: Option<bool>,
    whole_word: Option<bool>,
    hidden: Option<bool>,
    exclude: Option<String>,
    markdown_only: Option<bool>,
) -> Outcome<Vec<Hit>> {
    background(move || {
        search_with(
            Path::new(&path),
            &query,
            case_sensitive,
            regexp.unwrap_or(false),
            whole_word.unwrap_or(false),
            hidden.unwrap_or(true),
            exclude.as_deref().unwrap_or(""),
            markdown_only.unwrap_or(false),
        )
    })
    .await
}

fn decode_base64(data: &str, max: usize) -> Outcome<Vec<u8>> {
    let too_large = || format!("数据超过 {} MiB 限制。", max / MIB);
    if data.len() > max.div_ceil(3) * 4 {
        return Err(too_large());
    }
    let bytes = STANDARD
        .decode(data)
        .map_err(|_| "传入的 Base64 数据不完整。")?;
    if bytes.len() > max {
        return Err(too_large());
    }
    Ok(bytes)
}

// Infer type from payload, not the user-provided clipboard filename.
fn image_type(bytes: &[u8]) -> Outcome<(&'static str, &'static str)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok(("png", "image/png"))
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Ok(("jpg", "image/jpeg"))
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Ok(("gif", "image/gif"))
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Ok(("webp", "image/webp"))
    } else if bytes.starts_with(b"BM") {
        Ok(("bmp", "image/bmp"))
    } else if matches!(bytes.get(4..12), Some(b"ftypavif" | b"ftypavis")) {
        Ok(("avif", "image/avif"))
    } else {
        let svg = std::str::from_utf8(bytes)
            .unwrap_or_default()
            .trim_start_matches('\u{feff}')
            .trim_start();
        if svg.starts_with("<svg")
            || ((svg.starts_with("<?xml") || svg.starts_with("<!--")) && svg.contains("<svg"))
        {
            Ok(("svg", "image/svg+xml"))
        } else {
            Err("无法识别图片，请使用 PNG、JPEG、GIF、WebP、AVIF、BMP 或 SVG。".into())
        }
    }
}

fn decode_url_path(src: &str) -> Outcome<PathBuf> {
    let src = src.split(['?', '#']).next().unwrap_or_default();
    if src.to_ascii_lowercase().starts_with("file:") {
        let url = tauri::Url::parse(src).map_err(|_| "图片链接无效。")?;
        if url.host_str().is_some() {
            return Err("不加载网络共享图片。".into());
        }
        return url
            .to_file_path()
            .map_err(|_| "请使用本地图片路径。".into());
    }
    let mut bytes = Vec::with_capacity(src.len());
    let mut chars = src.bytes().peekable();
    while let Some(c) = chars.next() {
        if c == b'%' {
            let mut lookahead = chars.clone();
            if let (Some(a), Some(b)) = (lookahead.next(), lookahead.next()) {
                if let (Some(hi), Some(lo)) = ((a as char).to_digit(16), (b as char).to_digit(16)) {
                    bytes.push((hi * 16 + lo) as u8);
                    chars = lookahead;
                    continue;
                }
            }
        }
        bytes.push(c);
    }
    let text = String::from_utf8(bytes).map_err(|_| "图片路径不是 UTF-8。")?;
    Ok(PathBuf::from(text))
}

fn check_local(path: &Path) -> Outcome<()> {
    #[cfg(windows)]
    if let Some(Component::Prefix(prefix)) = path.components().next() {
        // fs::canonicalize on a local volume returns a verbatim disk path.
        // Neither verbatim UNC nor device paths are local disk paths.
        if matches!(prefix.kind(), std::path::Prefix::VerbatimDisk(_)) {
            return check_path(path);
        }
    }
    let raw = path.as_os_str().to_string_lossy().replace('/', "\\");
    if raw.starts_with(r"\\") {
        return Err("不加载网络共享或设备路径。".into());
    }
    Ok(())
}

fn image_path(src: &str, document: Option<&Path>) -> Outcome<PathBuf> {
    let decoded = if document.is_some() {
        decode_url_path(src)?
    } else {
        PathBuf::from(src)
    };
    check_local(&decoded)?;
    let Some(doc) = document else {
        // Only a user-selected local image may be opened without a document.
        check_path(&decoded)?;
        return Ok(decoded);
    };
    check_local(doc)?;
    check_path(doc)?;
    let root = doc.parent().ok_or("文档目录无效。")?;
    let relative = if decoded.is_absolute() {
        decoded
            .strip_prefix(root)
            .map_err(|_| "图片位于文档目录之外。")?
    } else {
        &decoded
    };
    let mut candidate = root.to_path_buf();
    for part in relative.components() {
        match part {
            Component::CurDir => continue,
            Component::Normal(p) if !p.to_string_lossy().contains(':') => candidate.push(p),
            _ => return Err("图片路径不能越过文档目录。".into()),
        }
        let meta = fs::symlink_metadata(&candidate).map_err(|e| io_error(&candidate, e))?;
        if is_link(&meta) {
            return Err("图片路径不能穿过链接。".into());
        }
    }
    let root = fs::canonicalize(root).map_err(|e| io_error(root, e))?;
    let resolved = fs::canonicalize(&candidate).map_err(|e| io_error(&candidate, e))?;
    if !resolved.starts_with(root) {
        return Err("图片位于文档目录之外。".into());
    }
    Ok(resolved)
}

// Video and audio come from the same bounded, document-relative directory
// as illustrations. Reject unrelated files that happen to have a media suffix.
fn media_type(ext: &str, bytes: &[u8]) -> Outcome<&'static str> {
    let iso = bytes.get(4..8) == Some(b"ftyp") && bytes.len() >= 16;
    let webm = bytes.starts_with(b"\x1A\x45\xDF\xA3");
    Ok(match ext {
        "mp4" | "m4v" if iso => "video/mp4",
        "m4a" if iso => "audio/mp4",
        "webm" if webm => "video/webm",
        "weba" if webm => "audio/webm",
        "oga" | "ogg" if bytes.starts_with(b"OggS") => "audio/ogg",
        "ogv" if bytes.starts_with(b"OggS") => "video/ogg",
        "flac" if bytes.starts_with(b"fLaC") => "audio/flac",
        "wav" if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE") => "audio/wav",
        "mp3"
            if bytes.starts_with(b"ID3")
                || (bytes.first() == Some(&0xff)
                    && bytes.get(1).is_some_and(|b| b & 0xe0 == 0xe0)) =>
        {
            "audio/mpeg"
        }
        _ => return Err("文件头或音视频类型不匹配。".into()),
    })
}

fn media_file(src: &str, doc: &Path) -> Outcome<String> {
    check_path(doc)?;
    check_local(doc)?;
    if !is_doc(doc) || !doc.is_file() {
        return Err("请先保存 Markdown 文档。".into());
    }
    let decoded = decode_url_path(src)?;
    if decoded.is_absolute() || decoded.has_root() {
        return Err("请使用相对媒体路径。".into());
    }
    let source = image_path(src, Some(doc))?;
    let bytes = read_limited(&source, IMAGE_LIMIT)?;
    let mime = media_type(&extension(&source), &bytes)?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn read_media(src: String, path: String) -> Outcome<String> {
    background(move || media_file(&src, Path::new(&path))).await
}

#[tauri::command]
pub async fn read_image(src: String, path: Option<String>) -> Outcome<String> {
    background(move || {
        let source = image_path(&src, path.as_deref().map(Path::new))?;
        let bytes = read_limited(&source, IMAGE_LIMIT)?;
        let (_, mime) = image_type(&bytes)?;
        Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
    })
    .await
}

#[cfg(test)]
fn save_image(doc: &Path, name: &str, bytes: &[u8]) -> Outcome<String> {
    save_image_in(doc, name, bytes, "assets")
}
fn save_image_in(doc: &Path, name: &str, bytes: &[u8], mode: &str) -> Outcome<String> {
    check_path(doc)?;
    check_local(doc)?;
    if !is_doc(doc) {
        return Err("请先保存当前文档。".into());
    }
    let (ext, _) = image_type(bytes)?;
    let parent = doc.parent().ok_or("文档目录无效。")?;
    let leaf = match mode {
        "named" => format!(
            "{}.assets",
            doc.file_stem()
                .and_then(OsStr::to_str)
                .ok_or("无效的文档名")?
        ),
        "same" => String::new(),
        "images" => "images".to_string(),
        "assets" => "assets".to_string(),
        _ => return Err("不支持该图片目录规则".into()),
    };
    let directory = if leaf.is_empty() {
        parent.to_owned()
    } else {
        parent.join(&leaf)
    };
    match fs::create_dir(&directory) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
        Err(err) => return Err(io_error(&directory, err)),
    }
    let meta = fs::symlink_metadata(&directory).map_err(|e| io_error(&directory, e))?;
    if !meta.is_dir() || is_link(&meta) {
        return Err("assets 必须是普通文件夹。".into());
    }
    let stem: String = Path::new(name)
        .file_stem()
        .and_then(OsStr::to_str)
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
        .take(48)
        .collect();
    let stem = if stem.is_empty() { "image" } else { &stem };
    let filename = format!("{}-{}.{}", stem, &hash(bytes)[..20], ext);
    let destination = directory.join(&filename);
    if let Err(err) = write_atomic(&destination, bytes, None, true) {
        // Pasting the same image twice should reuse the first copy.
        let same = fs::symlink_metadata(&destination).is_ok_and(|m| m.is_file() && !is_link(&m))
            && read_limited(&destination, IMAGE_LIMIT).is_ok_and(|existing| existing == bytes);
        if !same {
            return Err(err);
        }
    }
    Ok(if leaf.is_empty() {
        filename
    } else {
        format!("{leaf}/{filename}")
    })
}

#[tauri::command]
pub async fn import_image(
    path: String,
    name: String,
    data: String,
    folder: Option<String>,
) -> Outcome<String> {
    background(move || {
        save_image_in(
            Path::new(&path),
            &name,
            &decode_base64(&data, IMAGE_LIMIT)?,
            folder.as_deref().unwrap_or("assets"),
        )
    })
    .await
}

#[tauri::command]
pub async fn save_resource(path: String, data: String) -> Outcome<()> {
    background(move || {
        let target = Path::new(&path);
        check_local(target)?;
        check_path(target)?;
        let bytes = decode_base64(&data, IMAGE_LIMIT)?;
        let (kind, _) = image_type(&bytes)?;
        let ext = extension(target);
        if !(kind == ext || (kind == "jpg" && ext == "jpeg")) {
            return Err("扩展名必须与实际图片格式一致。".into());
        }
        if kind == "svg" {
            vector::check(&bytes)?;
        }
        write_atomic(target, &bytes, None, false)
    })
    .await
}

fn write_output(path: &Path, bytes: &[u8]) -> Outcome<()> {
    match extension(path).as_str() {
        "html" | "htm" if std::str::from_utf8(bytes).is_ok() => {}
        "png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n") => {}
        "jpg" | "jpeg" if bytes.starts_with(&[255, 216, 255]) && bytes.ends_with(&[255, 217]) => {}
        "docx" if bytes.starts_with(b"PK\x03\x04") => {}
        _ => return Err("导出格式与文件名不符，请检查输出扩展名。".into()),
    }
    write_atomic(path, bytes, None, false)
}

#[tauri::command]
pub async fn write_export(path: String, data: String) -> Outcome<()> {
    background(move || write_output(Path::new(&path), &decode_base64(&data, EXPORT_LIMIT)?)).await
}

#[tauri::command]
pub async fn read_session(window: tauri::WebviewWindow) -> Outcome<Option<String>> {
    let path = crate::editor_windows::session(&window)?;
    background(move || {
        if !path.try_exists().map_err(|e| io_error(&path, e))? {
            return Ok(None);
        }
        String::from_utf8(read_limited(&path, SESSION_LIMIT)?)
            .map(Some)
            .map_err(|_| "无法读取会话恢复数据。".into())
    })
    .await
}

static NEXT_SNAPSHOT: AtomicU64 = AtomicU64::new(1);
static LAST_SNAPSHOT: Mutex<u64> = Mutex::new(0);

fn save_snapshot(path: &Path, data: &str, ticket: u64, last: &Mutex<u64>) -> Outcome<()> {
    if data.len() > SESSION_LIMIT {
        return Err("恢复数据超过 128 MiB，请先保存文档。".into());
    }
    serde_json::from_str::<serde::de::IgnoredAny>(data).map_err(|_| "恢复数据格式无效。")?;
    let mut committed = last.lock().map_err(|_| "会话服务中断。")?;
    if *committed >= ticket {
        return Ok(());
    }
    let dir = path.parent().ok_or("恢复数据目录无效。")?;
    fs::create_dir_all(dir).map_err(|e| io_error(dir, e))?;
    write_atomic(path, data.as_bytes(), None, false)?;
    *committed = ticket;
    Ok(())
}

#[tauri::command]
pub async fn write_session(window: tauri::WebviewWindow, data: String) -> Outcome<()> {
    let path = crate::editor_windows::session(&window)?;
    let ticket = NEXT_SNAPSHOT.fetch_add(1, Ordering::Relaxed);
    if window.label() != "main" {
        return background(move || {
            static SERIAL: Mutex<Option<std::collections::HashMap<PathBuf, u64>>> =
                Mutex::new(None);
            let mut locked = SERIAL.lock().map_err(|_| "会话服务中断")?;
            let last = locked
                .get_or_insert_with(Default::default)
                .entry(path.clone())
                .or_insert(0);
            if ticket <= *last {
                return Ok(());
            }
            let clean = serde_json::from_str::<serde_json::Value>(&data)
                .map_err(|_| "无效的会话")?["clean"]
                == true;
            if clean {
                if path.exists() {
                    fs::remove_file(&path).map_err(|e| io_error(&path, e))?
                }
            } else {
                save_snapshot(&path, &data, ticket, &Mutex::new(*last))?
            }
            *last = ticket;
            Ok(())
        })
        .await;
    }
    background(move || save_snapshot(&path, &data, ticket, &LAST_SNAPSHOT)).await
}

#[tauri::command]
pub fn startup_paths() -> Vec<OpenTarget> {
    let Ok(cwd) = env::current_dir() else {
        return Vec::new();
    };
    open_targets(
        &cwd,
        env::args_os()
            .skip(1)
            .filter_map(|arg| arg.into_string().ok()),
    )
}

#[derive(Clone, Serialize)]
pub struct OpenTarget {
    path: String,
    line: Option<u32>,
    column: Option<u32>,
    directory: bool,
    create: bool,
}

// Accept a literal path, or --goto FILE:LINE[:COLUMN]. Parse numeric suffixes
// from the right so a Windows volume prefix is never mistaken for a line.
fn split_position(value: &str) -> (&str, Option<u32>, Option<u32>) {
    let split = |s: &str| -> Option<u32> {
        if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        s.parse().ok().filter(|&v| v > 0)
    };
    if let Some((prefix, last)) = value.rsplit_once(':') {
        if let Some(tail) = split(last) {
            if let Some((path, n)) = prefix.rsplit_once(':') {
                if let Some(line) = split(n) {
                    return (path, Some(line), Some(tail));
                }
            }
            return (prefix, Some(tail), None);
        }
    }
    (value, None, None)
}

pub fn open_targets(cwd: &Path, args: impl IntoIterator<Item = String>) -> Vec<OpenTarget> {
    let mut result = Vec::new();
    let mut goto = false;
    let mut literal = false;
    let mut new_in = false;
    for arg in args {
        if !literal && arg == "--" {
            literal = true;
            continue;
        }
        if !literal && matches!(arg.as_str(), "-g" | "--goto") {
            goto = true;
            new_in = false;
            continue;
        }
        if !literal && arg == "--new-in" {
            new_in = true;
            goto = false;
            continue;
        }
        if !literal && arg.starts_with('-') {
            goto = false;
            new_in = false;
            continue;
        }
        let create = std::mem::take(&mut new_in);
        let (file, line, column) = if goto {
            split_position(&arg)
        } else {
            (arg.as_str(), None, None)
        };
        goto = false;
        if file.is_empty() {
            continue;
        }
        let path = cwd.join(file);
        if check_path(&path).is_err() || check_local(&path).is_err() {
            continue;
        }
        let Ok(resolved) = fs::canonicalize(&path) else {
            continue;
        };
        if check_local(&resolved).is_err() {
            continue;
        }
        let directory = resolved.is_dir();
        if create && !directory {
            continue;
        }
        let ext = extension(&resolved);
        if !directory
            && !(resolved.is_file() && (is_doc(&resolved) || convert::reader(&ext).is_ok()))
        {
            continue;
        }
        if let Ok(path) = path_string(&resolved) {
            result.push(OpenTarget {
                path,
                line,
                column,
                directory,
                create,
            });
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn scoped_media_is_local_and_type_checked() {
        let root = tempdir().unwrap();
        let parent = root.path().join("notes");
        fs::create_dir(&parent).unwrap();
        let doc = parent.join("hello.md");
        fs::write(&doc, "test").unwrap();
        let wave = b"RIFF\x24\0\0\0WAVEfmt ";
        fs::write(parent.join("一 首.wav"), wave).unwrap();
        fs::write(parent.join("invalid.mp4"), wave).unwrap();
        fs::write(root.path().join("other.wav"), wave).unwrap();
        assert!(media_file("一%20首.wav", &doc)
            .unwrap()
            .starts_with("data:audio/wav;base64,"));
        assert_eq!(
            media_type("webm", b"\x1A\x45\xDF\xA3").unwrap(),
            "video/webm"
        );
        let canonical_doc = fs::canonicalize(&doc).unwrap();
        assert!(media_file("一%20首.wav", &canonical_doc).is_ok());
        for untrusted in [
            r"\\server\volume\file.wav",
            r"\\?\UNC\server\volume\file.wav",
            r"\\.\COM1",
            "//server/volume/file.wav",
        ] {
            assert!(check_local(Path::new(untrusted)).is_err());
        }
        assert!(media_file("invalid.mp4", &doc).is_err());
        assert!(media_file("../other.wav", &doc).is_err());
        assert!(media_file("https://invalid.test/sample.mp4", &doc).is_err());
    }

    #[test]
    fn launch_targets_handle_imports_and_editor_positions() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        for name in ["一 篇.md", "表.csv", "文档.docx", "not-a-doc.exe"] {
            fs::write(root.join(name), b"sample").unwrap();
        }
        fs::create_dir(root.join("books.md")).unwrap();
        let targets = open_targets(
            root,
            [
                "--goto",
                "一 篇.md:12:6",
                "表.csv",
                "文档.docx",
                "not-a-doc.exe",
                "books.md",
            ]
            .map(str::to_string),
        );
        assert_eq!(targets.len(), 4);
        assert_eq!((targets[0].line, targets[0].column), (Some(12), Some(6)));
        assert!(targets[3].directory);
        let create = open_targets(
            root,
            ["--new-in", "一 篇.md", "--new-in", "books.md", "表.csv"].map(str::to_string),
        );
        assert_eq!(create.len(), 2);
        assert!(create[0].create && !create[1].create);
        let canonical = fs::canonicalize(root).unwrap();
        let canonical_target = open_targets(&canonical, ["-g", "一 篇.md:2"].map(str::to_string));
        assert_eq!(canonical_target[0].path, targets[0].path);
        assert_eq!(canonical_target[0].line, Some(2));
        assert!(open_targets(root, ["--goto", "一 篇.md:2:0"].map(str::to_string)).is_empty());
        assert_eq!(
            split_position(r"D:\\writing\essay.md:15"),
            (r"D:\\writing\essay.md", Some(15), None)
        );
        assert_eq!(
            split_position(r"D:\\writing\essay.md"),
            (r"D:\\writing\essay.md", None, None)
        );
        assert!(open_targets(root, ["一 篇.md:4".to_string()]).is_empty());
    }

    fn save(path: &Path, text: &str, stamp: Option<&str>) -> Outcome<Document> {
        save_document(
            path,
            text.to_owned(),
            stamp,
            "LF".into(),
            false,
            "UTF-8".into(),
        )
    }

    #[test]
    fn round_trip_encoded_documents_and_unicode_paths() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("旅行笔记 ①.MD");
        let cases: &[(&[u8], &str, &str, bool)] = &[
            ("中文\n".as_bytes(), "UTF-8", "LF", false),
            ("\u{feff}中文\r\n".as_bytes(), "UTF-8", "CRLF", true),
            (
                &[0xff, 0xfe, 0x2d, 0x4e, 0x87, 0x65, 13, 0],
                "UTF-16LE",
                "CR",
                true,
            ),
            (
                &[0xfe, 0xff, 0x4e, 0x2d, 0x65, 0x87, 0, 13, 0, 10],
                "UTF-16BE",
                "CRLF",
                true,
            ),
            (&[0xd6, 0xd0, 0xce, 0xc4, 13, 10], "GBK", "CRLF", false),
        ];
        for &(original, encoding, eol, bom) in cases {
            fs::write(&path, original).unwrap();
            let doc = open_document(&path).unwrap();
            assert_eq!(doc.text, "中文\n");
            assert_eq!(doc.encoding, encoding);
            assert_eq!(doc.eol, eol);
            assert_eq!(doc.bom, bom);
            assert_eq!(doc.stamp, read_stamp(&path).unwrap());
            let saved = save_document(
                Path::new(&doc.path),
                doc.text,
                Some(&doc.stamp),
                doc.eol,
                doc.bom,
                doc.encoding,
            )
            .unwrap();
            assert_eq!(saved.stamp, doc.stamp);
            assert_eq!(fs::read(&path).unwrap(), original);
        }
    }

    #[test]
    fn malformed_binary_or_unrepresentable_input_never_replaces_a_document() {
        assert!(decode(b"file\0name").is_err());
        assert!(decode(b"\xff\xfe\x00").is_err());
        assert!(decode(b"\xfe\xff\xd8\x00").is_err());
        assert!(decode(b"\xef\xbb\xbf\xff").is_err());
        let dir = tempdir().unwrap();
        let path = dir.path().join("note.md");
        let doc = save(&path, "original", None).unwrap();
        assert!(save_document(
            &path,
            "👋".into(),
            Some(&doc.stamp),
            "LF".into(),
            false,
            "GBK".into()
        )
        .is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        assert!(save(&dir.path().join("script.js"), "script", None).is_err());
        assert!(save(Path::new("relative.md"), "doc", None).is_err());
        #[cfg(windows)]
        assert!(save(&dir.path().join("data:stream.md"), "doc", None).is_err());
    }

    #[test]
    fn conflicts_preserve_modified_and_deleted_files_until_explicit_overwrite() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("note.md");
        let doc = save(&path, "draft", None).unwrap();
        // Same byte length, different data; timestamp-based checks can miss this.
        fs::write(&path, "other").unwrap();
        assert!(save(&path, "local", Some(&doc.stamp))
            .unwrap_err()
            .starts_with("CONFLICT:"));
        assert_eq!(fs::read_to_string(&path).unwrap(), "other");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        let next = save(&path, "confirmed", None).unwrap();
        fs::remove_file(&path).unwrap();
        assert_eq!(
            save(&path, "local", Some(&next.stamp)).unwrap_err(),
            CONFLICT_MISSING
        );
        assert!(!path.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn two_tabs_cannot_both_commit_from_the_same_stamp() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("note.md");
        let doc = save(&path, "first", None).unwrap();
        let (a, b) = std::thread::scope(|scope| {
            let a = scope.spawn(|| save(&path, "a", Some(&doc.stamp)));
            let b = scope.spawn(|| save(&path, "b", Some(&doc.stamp)));
            (a.join().unwrap(), b.join().unwrap())
        });
        assert_ne!(a.is_ok(), b.is_ok());
        assert_eq!(a.or(b).unwrap().stamp, read_stamp(&path).unwrap());
    }

    #[test]
    fn file_tree_and_search_use_one_based_lines_and_bounded_utf8_excerpts() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir(root.join("子目录")).unwrap();
        fs::create_dir(root.join(".git")).unwrap();
        fs::write(root.join("skip.svg"), "Ink").unwrap();
        fs::write(root.join(".git/secret.md"), "Ink").unwrap();
        fs::write(root.join("A.md"), "first\r\nink 中文").unwrap();
        fs::write(
            root.join("子目录/B.MARKDOWN"),
            format!("first\rsecond\r{}Ink 🦀", "字".repeat(150)),
        )
        .unwrap();
        let entries = list(root).unwrap();
        assert_eq!(entries.len(), 2);
        assert!(entries[0].dir);
        assert_eq!(entries[1].name, "A.md");
        assert_eq!(entries[1].bytes, "first\r\nink 中文".len() as u64);
        assert!(entries[1].changed > 0);
        let hits = search(root, "Ink", true).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line, 3);
        assert!(hits[0].excerpt.starts_with('…'));
        assert!(hits[0].excerpt.ends_with("Ink 🦀"));
        assert_eq!(search(root, "INk", false).unwrap().len(), 2);
        fs::write(root.join("many.txt"), "Ink\n".repeat(SEARCH_LIMIT + 1)).unwrap();
        assert_eq!(search(root, "Ink", true).unwrap().len(), SEARCH_LIMIT);
    }

    #[test]
    fn search_modes_and_filters_preserve_utf16_offsets() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("笔记.md"), "墨🖋 Run42\nrun123\nmyRun42x").unwrap();
        fs::write(root.join("tmp-note.md"), "Run42").unwrap();
        fs::write(root.join("ignore.txt"), "Run42").unwrap();
        fs::write(root.join(".hidden.md"), "Run42").unwrap();
        fs::create_dir(root.join("build")).unwrap();
        fs::write(root.join("build/test.md"), "Run42").unwrap();
        let result = search_with(
            root,
            r"Run\d{2}",
            true,
            true,
            true,
            false,
            "tmp*,build",
            true,
        )
        .unwrap();
        assert_eq!(result.len(), 1);
        fs::write(root.join("same.md"), "a🖋xx🖋xx\nx").unwrap();
        let items = search(root, "xx", true).unwrap();
        assert_eq!(
            items.iter().map(|h| (h.start, h.end)).collect::<Vec<_>>(),
            [(3, 5), (7, 9)]
        );
        assert_eq!((result[0].line, result[0].start, result[0].end), (1, 4, 9));
        assert!(search_with(root, "[", false, true, false, true, "", false).is_err());
        assert_eq!(
            search_with(root, "run42", false, false, true, true, "", false)
                .unwrap()
                .len(),
            5
        );
    }
    #[test]
    fn named_media_folder_and_escaped_references() {
        let d = tempdir().unwrap();
        let file = d.path().join("示例 #1.md");
        fs::write(&file, "").unwrap();
        let data = b"\x89PNG\r\n\x1a\n...";
        let path = save_image_in(&file, "图片.png", data, "named").unwrap();
        assert!(path.starts_with("示例 #1.assets/"));
        assert!(image_path(&path.replace(" #", "%20%23"), Some(&file)).is_ok());
        assert!(save_image_in(&file, "name.png", data, "../other").is_err());
        assert!(save_image_in(&file, "name.png", data, "images")
            .unwrap()
            .starts_with("images/"));
    }
    #[test]
    fn image_import_and_path_containment() {
        let dir = tempdir().unwrap();
        let folder = dir.path().join("notes");
        fs::create_dir(&folder).unwrap();
        let doc = folder.join("doc.md");
        save(&doc, "!", None).unwrap();
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>"#;
        let src = save_image(&doc, "../风景 图.png", svg).unwrap();
        assert!(src.starts_with("assets/风景图-") && src.ends_with(".svg"));
        assert_eq!(save_image(&doc, "风景 图.png", svg).unwrap(), src);
        assert_eq!(fs::read_dir(folder.join("assets")).unwrap().count(), 1);
        assert_eq!(
            fs::read(image_path(&src, Some(&doc)).unwrap()).unwrap(),
            svg
        );
        let special = folder.join("photo #1%20.svg");
        fs::write(&special, svg).unwrap();
        let resolved = image_path("photo%20%231%2520.svg?rev=1#size", Some(&doc)).unwrap();
        assert_eq!(resolved, fs::canonicalize(&special).unwrap());
        assert_eq!(
            image_path(special.to_str().unwrap(), None).unwrap(),
            special
        );
        fs::write(dir.path().join("outside.svg"), svg).unwrap();
        for src in [
            "../outside.svg",
            "%2e%2e%2foutside.svg",
            "file://share/photo.png",
            r"\\share\photo.png",
            "//share/photo.png",
            "https://example.invalid/photo.png",
        ] {
            assert!(image_path(src, Some(&doc)).is_err(), "{src}");
        }
        assert!(save_image(&doc, "unsafe.png", b"<script></script>").is_err());
    }

    #[test]
    fn only_valid_recovery_snapshots_commit_and_late_writes_do_not_rollback() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("state/session.json");
        let latest = Mutex::new(0);
        save_snapshot(&path, r#"{"draft":"新"}"#, 2, &latest).unwrap();
        save_snapshot(&path, r#"{"draft":"旧"}"#, 1, &latest).unwrap();
        assert!(save_snapshot(&path, "{", 3, &latest).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), r#"{"draft":"新"}"#);
    }

    #[test]
    fn export_limits_and_extension_checks_prevent_accidental_overwrite() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("report.html");
        let html = "<html><p>测试</p></html>".as_bytes();
        let decoded = decode_base64(&STANDARD.encode(html), html.len()).unwrap();
        assert_eq!(decoded, html);
        assert!(decode_base64(&STANDARD.encode(html), html.len() - 1).is_err());
        assert!(decode_base64("?", 32).is_err());
        write_output(&path, &decoded).unwrap();
        assert_eq!(fs::read(path).unwrap(), html);
        assert!(write_output(&dir.path().join("note.md"), html).is_err());
        assert!(write_output(&dir.path().join("report.docx"), html).is_err());
    }
}
