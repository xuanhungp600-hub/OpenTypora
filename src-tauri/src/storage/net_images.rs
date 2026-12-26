//! Explicit, user-selected image transfers only. Rendering Markdown never calls
//! this module. No browser profile, document text, shell, stored login or cookies.
use super::*;
use std::{
    ffi::c_void,
    net::{IpAddr, ToSocketAddrs},
    ptr,
    time::{Duration, Instant},
};
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::Networking::WinHttp::*,
};

struct Http(*mut c_void);
impl Http {
    fn take(handle: *mut c_void) -> Outcome<Self> {
        if handle.is_null() {
            Err(format!("无法建立图片请求。{}", io::Error::last_os_error()))
        } else {
            Ok(Self(handle))
        }
    }
}
impl Drop for Http {
    fn drop(&mut self) {
        // SAFETY: each synchronous non-null WinHTTP handle has just one owner.
        unsafe {
            let _ = WinHttpCloseHandle(self.0);
        }
    }
}
fn fail(e: windows::core::Error) -> String {
    format!("图片传输未完成。{e}")
}
fn request(
    host: &str,
    port: u16,
    path: &str,
    post: Option<&[u8]>,
    limit: usize,
) -> Outcome<Vec<u8>> {
    let started = Instant::now();
    let secure = post.is_none();
    let flags = if secure {
        WINHTTP_FLAG_SECURE
    } else {
        WINHTTP_OPEN_REQUEST_FLAGS(0)
    };
    let method = if secure { w!("GET") } else { w!("POST") };
    let headers: Vec<u16> = if secure {
        "Accept: image/avif,image/webp,image/png,image/jpeg,image/gif,image/bmp\r\n"
    } else {
        "Content-Type: application/json; charset=utf-8\r\nAccept: application/json\r\n"
    }
    .encode_utf16()
    .collect();
    let body = post.unwrap_or_default();
    let size = u32::try_from(body.len()).map_err(|_| "请求过长。")?;
    // SAFETY: synchronous API. All buffers have their declared lengths, the
    // optional body stays live until ReceiveResponse, and handles are dropped
    // in child-to-parent order. Use system certificate validation unchanged.
    unsafe {
        let session = Http::take(WinHttpOpen(
            w!("InkFold/0.4"),
            WINHTTP_ACCESS_TYPE_NO_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        ))?;
        WinHttpSetTimeouts(
            session.0,
            5000,
            6000,
            12000,
            if secure { 15000 } else { 45000 },
        )
        .map_err(fail)?;
        let connection = Http::take(WinHttpConnect(session.0, &HSTRING::from(host), port, 0))?;
        let req = Http::take(WinHttpOpenRequest(
            connection.0,
            method,
            &HSTRING::from(path),
            PCWSTR::null(),
            PCWSTR::null(),
            ptr::null(),
            flags,
        ))?;
        let disabled =
            WINHTTP_DISABLE_AUTHENTICATION | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS;
        WinHttpSetOption(
            Some(req.0),
            WINHTTP_OPTION_DISABLE_FEATURE,
            Some(&disabled.to_ne_bytes()),
        )
        .map_err(fail)?;
        WinHttpSendRequest(
            req.0,
            Some(&headers),
            post.map(|data| data.as_ptr().cast()),
            size,
            size,
            0,
        )
        .map_err(fail)?;
        WinHttpReceiveResponse(req.0, ptr::null_mut()).map_err(fail)?;
        let mut code = 0u32;
        let mut length = 4u32;
        WinHttpQueryHeaders(
            req.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some(ptr::addr_of_mut!(code).cast()),
            &mut length,
            ptr::null_mut(),
        )
        .map_err(fail)?;
        if !(200..300).contains(&code) {
            return Err(format!("图片服务返回 HTTP {code}，请检查地址或本机服务。"));
        }
        let mut result = Vec::new();
        let mut chunk = [0u8; 32768];
        loop {
            if started.elapsed() > Duration::from_secs(60) {
                return Err("图片传输超时。".into());
            }
            let mut read = 0u32;
            WinHttpReadData(
                req.0,
                chunk.as_mut_ptr().cast(),
                chunk.len() as u32,
                &mut read,
            )
            .map_err(fail)?;
            if read == 0 {
                break;
            }
            if result.len() + read as usize > limit {
                return Err("图片或服务返回内容过大。".into());
            }
            result.extend_from_slice(&chunk[..read as usize]);
        }
        Ok(result)
    }
}

fn external(raw: &str) -> Outcome<tauri::Url> {
    let url = tauri::Url::parse(raw).map_err(|_| "图片地址无效。")?;
    let host = url.domain().unwrap_or_default().trim_end_matches('.');
    if raw.len() > 8192
        || raw.chars().any(char::is_control)
        || url.scheme() != "https"
        || url.port_or_known_default() != Some(443)
        || !url.username().is_empty()
        || url.password().is_some()
        || !host.contains('.')
        || [".local", ".localhost", ".internal", ".lan", ".home.arpa"]
            .iter()
            .any(|suffix| host.ends_with(suffix))
    {
        return Err("请使用标准 HTTPS 端口的公开图片域名，不含登录信息。".into());
    }
    Ok(url)
}
fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            !v.is_loopback()
                && !v.is_private()
                && !v.is_link_local()
                && !v.is_unspecified()
                && !v.is_documentation()
                && !v.is_multicast()
                && v.octets()[0] != 0
                && v.octets()[0] < 224
                && !(v.octets()[0] == 100 && (64..128).contains(&v.octets()[1]))
        }
        IpAddr::V6(v) => {
            (v.segments()[0] & 0xe000) == 0x2000 && v.segments()[0..2] != [0x2001, 0xdb8]
        }
    }
}

#[tauri::command]
pub async fn fetch_picture(url: String) -> Outcome<String> {
    background(move || {
        let url = external(&url)?;
        let host = url.host_str().ok_or("缺少图片域名。")?;
        let ips: Vec<_> = (host, 443)
            .to_socket_addrs()
            .map_err(|_| "无法解析图片域名。")?
            .collect();
        if ips.is_empty() || ips.iter().any(|a| !public_ip(a.ip())) {
            return Err("不下载内网地址的图片。".into());
        }
        let mut object = url.path().to_owned();
        if let Some(query) = url.query() {
            object.push('?');
            object.push_str(query)
        }
        let bytes = request(host, 443, &object, None, IMAGE_LIMIT)?;
        let (ext, mime) = image_type(&bytes)?;
        if ext == "svg" {
            return Err("仅下载位图，不接收网络 SVG。".into());
        }
        Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
    })
    .await
}

fn picgo(doc: &Path, src: &str, port: u16) -> Outcome<String> {
    check_local(doc)?;
    check_path(doc)?;
    if !is_doc(doc) || !doc.is_file() {
        return Err("请先保存文档。".into());
    }
    let relative = decode_url_path(src)?;
    if relative.is_absolute() || relative.has_root() {
        return Err("仅发送文档目录下的相对路径图片。".into());
    }
    let file = image_path(src, Some(doc))?;
    let (ext, _) = image_type(&read_limited(&file, IMAGE_LIMIT)?)?;
    let suffix = extension(&file);
    if ext == "svg" || !(ext == suffix || (ext == "jpg" && suffix == "jpeg")) {
        return Err("仅允许类型和扩展名一致的本地位图。".into());
    }
    let data = serde_json::to_vec(&serde_json::json!({"list":[path_string(&file)?]}))
        .map_err(|e| e.to_string())?;
    let response = request("127.0.0.1", port, "/upload", Some(&data), MIB)?;
    let json: serde_json::Value =
        serde_json::from_slice(&response).map_err(|_| "PicGo 未返回 JSON。")?;
    if json["success"] != true {
        return Err("PicGo 报告失败，请检查本机图床配置。".into());
    }
    let url = json["result"][0]
        .as_str()
        .ok_or("PicGo 没有返回图片地址。")?;
    Ok(external(url)?.to_string())
}
#[tauri::command]
pub async fn send_picture(path: String, src: String) -> Outcome<String> {
    background(move || picgo(Path::new(&path), &src, 36677)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn check_picture_destinations_without_network() {
        for name in [
            "file:///C:/note.png",
            "https://localhost/a",
            "https://user:pass@server.test/a",
            "http://server.test/a",
            "https://example.test:8080/pic",
            "https://127.0.0.1/a",
            "https://a.local/pic",
            "https://[::1]/a",
        ] {
            assert!(external(name).is_err())
        }
        assert!(external("https://img.example.test/a.png?q=1").is_ok());
        for ip in [
            "127.0.0.1",
            "10.0.0.1",
            "192.168.0.1",
            "169.254.169.254",
            "::1",
            "::ffff:127.0.0.1",
            "fd00::1",
            "fe80::1",
        ] {
            assert!(!public_ip(ip.parse().unwrap()));
        }
    }
    #[test]
    fn picgo_loopback_uses_one_local_sample_only() {
        let temp = tempfile::tempdir().unwrap();
        let doc = temp.path().join("note.md");
        fs::write(&doc, "DO NOT SEND").unwrap();
        let image = temp.path().join("图 一.png");
        fs::write(&image, b"\x89PNG\r\n\x1A\nsample").unwrap();
        let expected = path_string(&fs::canonicalize(&image).unwrap()).unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let service = std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut input = BufReader::new(&mut stream);
            let mut length = 0;
            let mut header = String::new();
            loop {
                let mut line = String::new();
                assert!(input.read_line(&mut line).unwrap() > 0);
                if line == "\r\n" {
                    break;
                }
                if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = n.trim().parse().unwrap()
                }
                header += &line
            }
            assert!(header.starts_with("POST /upload HTTP/"));
            assert!(length > 0 && length < 65536);
            let mut body = vec![0; length];
            input.read_exact(&mut body).unwrap();
            assert_eq!(
                serde_json::from_slice::<serde_json::Value>(&body).unwrap(),
                serde_json::json!({"list":[expected]})
            );
            let result = r#"{"success":true,"result":["https://img.example.test/item.png"]}"#;
            write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",result.len(),result).unwrap();
        });
        assert_eq!(
            picgo(&doc, "图%20一.png", port).unwrap(),
            "https://img.example.test/item.png"
        );
        service.join().unwrap();
    }
}
