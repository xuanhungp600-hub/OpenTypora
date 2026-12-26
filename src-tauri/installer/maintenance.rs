// Private, unelevated NSIS payload. Never load a document, shell command, URL,
// wildcard, filename or deletion path from an installed manifest.
#![cfg_attr(not(test), windows_subsystem = "windows")]
mod package;
mod registration;
use registration::Registry;
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Component, Path, PathBuf, Prefix},
    process,
};

const INDEX: &str = ".inkfold-files";
const TAG: &str = "org.inkfold.editor/installed-files/v1";
const EXE: &str = "inkfold.exe";
const UNINSTALL: &str = "uninstall.exe";
const ASSETS: &[&str] = &[
    "LICENSE",
    "README.md",
    "THIRD-PARTY-NOTICES.txt",
    "examples/代码与写作对照.md",
    "examples/清理行尾空格.js",
    "examples/靛青.css",
    UNINSTALL,
    EXE,
];
const PREVIOUS: &str = include_str!("legacy.sha256");
const REPARSE: u32 = 0x400;
type Result<T> = std::result::Result<T, i32>;
const INVALID: i32 = 10;
const OCCUPIED: i32 = 11;
const BUSY: i32 = 12;
const UNKNOWN: i32 = 13;
const WRITE: i32 = 14;
const CACHE: i32 = 15;
const MODIFIED: i32 = 16;
const ROLLBACK: i32 = 17;
// Keep space for the stage name, examples and longest bundled filename
// beneath a chosen path, including on systems with legacy MAX_PATH.
const MAX_INSTALL_UNITS: usize = 205;

fn meta(path: &Path) -> Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.file_attributes() & REPARSE != 0 => Err(INVALID),
        Ok(m) => Ok(Some(m)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(BUSY),
    }
}
fn directory(dir: &Path) -> Result<()> {
    let s = dir.to_str().ok_or(INVALID)?;
    if !dir.is_absolute()
        || !matches!(dir.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
        || dir.components().count() < 3
        || s[2..].contains([':', '*', '?', '"', '/', '|', '<', '>'])
        || s.split('\\')
            .skip(1)
            .any(|p| p.is_empty() || p.ends_with(['.', ' ']) || p.chars().any(char::is_control))
    {
        return Err(INVALID);
    }
    for part in dir.ancestors() {
        if meta(part)?.is_some_and(|m| !m.is_dir()) {
            return Err(INVALID);
        }
    }
    Ok(())
}
fn install_directory(dir: &Path) -> Result<()> {
    directory(dir)?;
    if dir.to_str().ok_or(INVALID)?.encode_utf16().count() > MAX_INSTALL_UNITS {
        return Err(INVALID);
    }
    Ok(())
}
fn same(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}
fn within(a: &Path, b: &Path) -> bool {
    a.ancestors().any(|p| same(p, b))
}
fn empty(dir: &Path) -> Result<bool> {
    Ok(meta(dir)?.is_none() || fs::read_dir(dir).map_err(|_| BUSY)?.next().is_none())
}
fn trim_empty(dir: &Path) {
    if matches!(empty(dir), Ok(true)) {
        let _ = fs::remove_dir(dir);
    }
}
fn digest(path: &Path) -> Result<String> {
    let m = meta(path)?.ok_or(UNKNOWN)?;
    if !m.is_file() || m.len() > 256 * 1024 * 1024 {
        return Err(UNKNOWN);
    }
    let mut file = File::open(path).map_err(|_| BUSY)?;
    let mut hash = Sha256::new();
    io::copy(&mut file, &mut hash).map_err(|_| BUSY)?;
    Ok(format!("{:x}", hash.finalize()))
}
fn matches(index: &str, name: &str, path: &Path) -> Result<bool> {
    let hash = digest(path)?;
    Ok(index
        .lines()
        .any(|line| line.split_once("  ") == Some((hash.as_str(), name))))
}
fn writable(path: &Path) -> Result<()> {
    // A running editor must exit normally, never kill a process by image name.
    OpenOptions::new()
        .write(true)
        .share_mode(0)
        .open(path)
        .map_err(|_| BUSY)?;
    Ok(())
}
fn owned(dir: &Path) -> Result<Vec<&'static str>> {
    install_directory(dir)?;
    if empty(dir)? {
        return Ok(Vec::new());
    }
    let index = dir.join(INDEX);
    let current = meta(&index)?.is_some_and(|m| m.is_file() && m.len() < 16 * 1024);
    let ledger = if current {
        let text = fs::read_to_string(&index).map_err(|_| BUSY)?;
        if text.lines().next() != Some(TAG) {
            return Err(UNKNOWN);
        }
        text
    } else {
        if !matches(PREVIOUS, EXE, &dir.join(EXE))? {
            return Err(UNKNOWN);
        }
        PREVIOUS.to_owned()
    };
    if meta(&dir.join("examples"))?.is_some_and(|m| !m.is_dir()) {
        return Err(INVALID);
    }
    let mut files = Vec::new();
    for &name in ASSETS {
        let path = dir.join(name);
        let Some(m) = meta(&path)? else { continue };
        if !m.is_file() {
            return Err(OCCUPIED);
        }
        // Legacy installers are accepted by digest, never just by file size.
        if matches(&ledger, name, &path)? {
            writable(&path)?;
            files.push(name);
        } else if matches!(name, EXE | UNINSTALL) {
            return Err(UNKNOWN);
        }
    }
    if current {
        writable(&index)?;
        files.push(INDEX)
    }
    Ok(files)
}
fn validate(target: &Path, old: Option<&Path>, profiles: &[PathBuf]) -> Result<Vec<&'static str>> {
    install_directory(target)?;
    let repair = old.is_some_and(|v| same(v, target));
    if profiles
        .iter()
        .any(|p| within(target, p) || within(p, target))
        || (!repair && old.is_some_and(|v| within(target, v) || within(v, target)))
    {
        return Err(INVALID);
    }
    if !repair && !empty(target)? {
        return Err(OCCUPIED);
    }
    let files = old.map(owned).transpose()?.unwrap_or_default();
    if repair {
        for &name in ASSETS {
            if meta(&target.join(name))?.is_some() && !files.contains(&name) {
                return Err(MODIFIED);
            }
        }
    }
    Ok(files)
}

// Stage on the destination volume first. The old installation remains intact
// until the new files and their digests have all been written.
fn place(
    payload: &Path,
    target: &Path,
    old: Option<&Path>,
    profiles: &[PathBuf],
    scope: &str,
    menu: bool,
) -> Result<()> {
    let files = validate(target, old, profiles)?;
    if menu && target.to_string_lossy().contains('%') {
        return Err(INVALID);
    }
    if payload.read_dir().map_err(|_| WRITE)?.count() != 6
        || payload
            .join("examples")
            .read_dir()
            .map_err(|_| WRITE)?
            .count()
            != 3
    {
        return Err(WRITE);
    }
    let existed = meta(target)?.is_some();
    let had_examples = meta(&target.join("examples"))?.is_some();
    fs::create_dir_all(target).map_err(|_| WRITE)?;
    directory(target)?;
    let stage = target.join(format!(".inkfold-stage-{}", process::id()));
    fs::create_dir(&stage).map_err(|_| WRITE)?;
    let names = ASSETS.iter().copied().chain([INDEX]).collect::<Vec<_>>();
    let mut stored: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut committed: Vec<PathBuf> = Vec::new();
    let outcome = (|| {
        fs::create_dir(stage.join("examples")).map_err(|_| WRITE)?;
        let mut text = format!("{TAG}\n");
        let mut size = 0_u64;
        for &name in ASSETS {
            let src = payload.join(name);
            let dst = stage.join(name);
            let hash = digest(&src)?;
            size += fs::copy(&src, &dst).map_err(|_| WRITE)?;
            if digest(&dst)? != hash {
                return Err(WRITE);
            }
            text.push_str(&format!("{hash}  {name}\n"));
        }
        File::create_new(stage.join(INDEX))
            .and_then(|mut f| f.write_all(text.as_bytes()))
            .map_err(|_| WRITE)?;
        fs::create_dir_all(target.join("examples")).map_err(|_| WRITE)?;
        directory(&target.join("examples"))?;
        let registry = Registry::new(scope, old)?;
        registry.install(
            old,
            target,
            menu,
            (size + text.len() as u64).div_ceil(1024) as u32,
        )?;
        if let Some(dir) = old {
            for (i, name) in files.iter().enumerate() {
                let src = dir.join(name);
                let backup = dir.join(format!(".inkfold-change-{}-{i}", process::id()));
                if meta(&backup)?.is_some() {
                    return Err(OCCUPIED);
                }
                fs::rename(&src, &backup).map_err(|_| BUSY)?;
                stored.push((src, backup));
            }
        }
        for name in &names {
            let dst = target.join(name);
            if meta(&dst)?.is_some() {
                return Err(OCCUPIED);
            }
            fs::rename(stage.join(name), &dst).map_err(|_| WRITE)?;
            committed.push(dst);
        }
        registry.commit()
    })();
    let mut failed = false;
    if outcome.is_err() {
        for file in committed.iter().rev() {
            failed |= fs::remove_file(file).is_err()
        }
        for (original, backup) in stored.iter().rev() {
            if original.exists() || fs::rename(backup, original).is_err() {
                failed = true
            }
        }
    } else {
        for (_, backup) in &stored {
            failed |= fs::remove_file(backup).is_err()
        }
    }
    for name in names {
        let _ = fs::remove_file(stage.join(name));
    }
    trim_empty(&stage.join("examples"));
    trim_empty(&stage);
    if outcome.is_err() {
        if !had_examples {
            trim_empty(&target.join("examples"));
        }
        if !existed {
            trim_empty(target);
        }
    } else if let Some(dir) = old.filter(|d| !same(d, target)) {
        trim_empty(&dir.join("examples"));
        trim_empty(dir)
    }
    if failed {
        return Err(ROLLBACK);
    }
    outcome
}

fn session(name: &str) -> bool {
    name == "session.json"
        || name
            .strip_prefix("session-aux-")
            .and_then(|s| s.strip_suffix(".json"))
            .is_some_and(|s| {
                !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_digit())
            })
}
fn profile_files(dir: &Path) -> Result<Vec<PathBuf>> {
    directory(dir)?;
    if dir.file_name().and_then(|v| v.to_str()) != Some("org.inkfold.editor") {
        return Err(INVALID);
    }
    if meta(dir)?.is_none() {
        return Ok(vec![]);
    }
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).map_err(|_| CACHE)? {
        let p = entry.map_err(|_| CACHE)?.path();
        let name = p.file_name().and_then(|v| v.to_str()).unwrap_or("");
        if name == ".inkfold-running" {
            return Err(BUSY);
        }
        if name == "EBWebView" {
            if !meta(&p)?.is_some_and(|m| m.is_dir())
                || fs::canonicalize(&p).map_err(|_| CACHE)?.parent()
                    != Some(fs::canonicalize(dir).map_err(|_| CACHE)?.as_path())
            {
                return Err(INVALID);
            }
            files.push(p)
        } else if session(name) {
            if !meta(&p)?.is_some_and(|m| m.is_file()) {
                return Err(INVALID);
            }
            writable(&p)?;
            files.push(p)
        }
    }
    Ok(files)
}
fn clean_profiles(profiles: &[PathBuf]) -> Result<()> {
    let mut files = Vec::new();
    for profile in profiles {
        for p in profile_files(profile)? {
            if !files.iter().any(|q: &PathBuf| same(q, &p)) {
                files.push(p)
            }
        }
    }
    // Clear browser-owned caches before drafts. No recursive removal of a
    // custom install location, AppData root, document directory or parent.
    for p in files.iter().filter(|p| p.ends_with("EBWebView")) {
        if !meta(p)?.is_some_and(|m| m.is_dir()) {
            return Err(INVALID);
        }
        fs::remove_dir_all(p).map_err(|_| CACHE)?;
    }
    for p in files.iter().filter(|p| !p.ends_with("EBWebView")) {
        fs::remove_file(p).map_err(|_| CACHE)?;
    }
    for profile in profiles {
        trim_empty(profile);
        if !profile_files(profile)?.is_empty() {
            return Err(CACHE);
        }
        // Early 0.4 preview builds created an empty Tauri directory while
        // using a separate portable profile. Never enter non-empty profiles.
        if let Some(parent) = profile.parent() {
            if let Ok(entries) = fs::read_dir(parent) {
                for entry in entries.flatten() {
                    if entry
                        .file_name()
                        .to_str()
                        .and_then(|n| n.strip_prefix("org.inkfold.editor.profile-"))
                        .is_some_and(|s| s.len() == 24 && s.bytes().all(|b| b.is_ascii_hexdigit()))
                        && matches!(meta(&entry.path()),Ok(Some(m)) if m.is_dir())
                    {
                        let _ = fs::remove_dir(entry.path());
                    }
                }
            }
        }
    }
    Ok(())
}
fn remove(dir: &Path, purge: bool, profiles: &[PathBuf], scope: &str) -> Result<()> {
    let files = owned(dir)?;
    let registry = Registry::new(scope, Some(dir))?;
    registry.remove(dir)?;
    let mut stored: Vec<(PathBuf, PathBuf)> = Vec::new();
    let outcome = (|| {
        // Reversible until the file moves and the registry updates succeed.
        // In particular a locked cache must not orphan the uninstaller.
        for (i, name) in files.iter().enumerate() {
            let src = dir.join(name);
            let backup = dir.join(format!(".inkfold-change-{}-{i}", process::id()));
            if meta(&backup)?.is_some() {
                return Err(OCCUPIED);
            }
            fs::rename(&src, &backup).map_err(|_| BUSY)?;
            stored.push((src, backup));
        }
        if purge {
            clean_profiles(profiles)?;
        }
        registry.commit()
    })();
    let mut failed = false;
    for (src, backup) in stored.into_iter().rev() {
        if outcome.is_err() {
            failed |= src.exists() || fs::rename(backup, src).is_err();
        } else {
            failed |= fs::remove_file(backup).is_err();
        }
    }
    if failed {
        return Err(ROLLBACK);
    }
    outcome?;
    trim_empty(&dir.join("examples"));
    trim_empty(dir);
    Ok(())
}
fn run() -> Result<()> {
    let args: Vec<_> = env::args_os().skip(1).map(PathBuf::from).collect();
    if let [op, pid] = args.as_slice() {
        if op == Path::new("finish-setup") {
            let id = pid
                .to_str()
                .and_then(|s| s.parse::<u32>().ok())
                .ok_or(INVALID)?;
            return package::finish(id);
        }
    }
    let [op, target, prior, local, roaming, scope, menu] = args.as_slice() else {
        return Err(INVALID);
    };
    let scope = scope.to_str().ok_or(INVALID)?;
    let menu = menu == Path::new("1");
    let old = (prior != Path::new("-")).then_some(prior.as_path());
    let profiles = [
        local.join("org.inkfold.editor"),
        roaming.join("org.inkfold.editor"),
    ];
    let payload = env::current_exe()
        .map_err(|_| INVALID)?
        .parent()
        .ok_or(INVALID)?
        .join("payload");
    match op.to_str() {
        Some("check") => validate(target, old, &profiles).map(|_| ()),
        Some("install") => place(&payload, target, old, &profiles, scope, menu),
        Some("remove" | "purge") if old.is_some_and(|p| same(p, target)) => {
            remove(target, op == Path::new("purge"), &profiles, scope)
        }
        Some("residual") if old.is_none() => clean_profiles(&profiles),
        _ => Err(INVALID),
    }
}
fn main() {
    if let Err(code) = run() {
        process::exit(code)
    }
}
