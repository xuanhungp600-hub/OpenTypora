//! Optional removal of the single setup EXE chosen by the user on the final
//! page. No path arguments, no command interpreter, no reboot task. Operate
//! only on the image of the consenting, still-running setup process.
use super::{digest, meta, Result, INVALID};
use std::{
    fs::{File, OpenOptions},
    mem::size_of,
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::{Path, PathBuf},
    thread,
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{HANDLE, WAIT_OBJECT_0},
    Storage::FileSystem::{
        FileDispositionInfo, GetFileInformationByHandle, SetFileInformationByHandle,
        BY_HANDLE_FILE_INFORMATION, DELETE, FILE_DISPOSITION_INFO, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_GENERIC_READ, FILE_SHARE_READ,
    },
    System::Threading::{
        OpenEventW, OpenProcess, QueryFullProcessImageNameW, SetEvent, WaitForSingleObject,
        EVENT_MODIFY_STATE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
    },
};
const COULD_NOT_REMOVE: i32 = 24;

fn handle(h: HANDLE) -> Result<OwnedHandle> {
    if h.is_null() {
        return Err(INVALID);
    }
    // Only called for successful OpenProcess/OpenEvent handles.
    Ok(unsafe { OwnedHandle::from_raw_handle(h) })
}
fn identity(file: &File) -> Result<(u32, u32, u32)> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0
        || info.dwFileAttributes & 0x400 != 0
        || info.nNumberOfLinks != 1
    {
        return Err(INVALID);
    }
    Ok((
        info.dwVolumeSerialNumber,
        info.nFileIndexHigh,
        info.nFileIndexLow,
    ))
}
fn image(pid: u32) -> Result<(OwnedHandle, PathBuf)> {
    let process = handle(unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            0,
            pid,
        )
    })?;
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    if unsafe { QueryFullProcessImageNameW(process.as_raw_handle(), 0, buf.as_mut_ptr(), &mut len) }
        == 0
    {
        return Err(INVALID);
    }
    let path = PathBuf::from(String::from_utf16(&buf[..len as usize]).map_err(|_| INVALID)?);
    let s = path.to_str().ok_or(INVALID)?;
    if !path.is_absolute() || s.starts_with('\\') || !s.to_ascii_lowercase().ends_with(".exe") {
        return Err(INVALID);
    }
    for p in path.ancestors() {
        meta(p)?.ok_or(INVALID)?;
    }
    Ok((process, path))
}

fn verify_setup(path: &Path) -> Result<()> {
    use std::io::Read;
    let mut header = Vec::new();
    File::open(path)
        .map_err(|_| INVALID)?
        .take(256 * 1024)
        .read_to_end(&mut header)
        .map_err(|_| INVALID)?;
    let marker = concat!(
        "InkFold.Setup.",
        env!("CARGO_PKG_VERSION"),
        ".LocalMaintenance\0"
    );
    let signature: Vec<u8> = marker.encode_utf16().flat_map(u16::to_le_bytes).collect();
    if !header.starts_with(b"MZ") || !header.windows(signature.len()).any(|w| w == signature) {
        return Err(INVALID);
    }
    Ok(())
}

pub fn finish(pid: u32) -> Result<()> {
    let name = format!("Local\\InkFold.Setup.Consent.{pid}\0")
        .encode_utf16()
        .collect::<Vec<_>>();
    let signal = handle(unsafe { OpenEventW(EVENT_MODIFY_STATE, 0, name.as_ptr()) })?;
    let (process, path) = image(pid)?;
    let original = File::open(&path).map_err(|_| INVALID)?;
    let id = identity(&original)?;
    verify_setup(&path)?;
    let hash = digest(&path)?;
    if unsafe { SetEvent(signal.as_raw_handle()) } == 0 {
        return Err(INVALID);
    }
    if unsafe { WaitForSingleObject(process.as_raw_handle(), 20_000) } != WAIT_OBJECT_0 {
        return Err(COULD_NOT_REMOVE);
    }
    // Keep the first file open until an exclusive replacement is verified.
    // The unique file ID and SHA-256 must still agree. A renamed or replaced
    // download, second hard link, locked file or reparse point is left alone.
    for _ in 0..20 {
        let file = OpenOptions::new()
            .access_mode(FILE_GENERIC_READ | DELETE)
            .share_mode(
                FILE_SHARE_READ | windows_sys::Win32::Storage::FileSystem::FILE_SHARE_DELETE,
            )
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&path);
        if let Ok(file) = file {
            if identity(&file)? != id || digest(&path)? != hash {
                return Err(COULD_NOT_REMOVE);
            }
            let disposition = FILE_DISPOSITION_INFO { DeleteFile: true };
            if unsafe {
                SetFileInformationByHandle(
                    file.as_raw_handle(),
                    FileDispositionInfo,
                    (&disposition as *const FILE_DISPOSITION_INFO).cast(),
                    size_of::<FILE_DISPOSITION_INFO>() as u32,
                )
            } != 0
            {
                drop(file);
                drop(original);
                return Ok(());
            }
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(COULD_NOT_REMOVE)
}
