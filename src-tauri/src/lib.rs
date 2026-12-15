use arboard::{Clipboard, ImageData};
#[cfg(target_os = "windows")]
mod windows_clipboard;
#[cfg(target_os = "windows")]
pub use windows_clipboard::run_clipboard_child;
mod web_preview;
pub mod diagnostics;
mod file_open;
mod file_move;
mod document_store;
#[cfg(target_os = "windows")]
pub use file_open::run_picker_child;
mod knowledge_embedding;
#[cfg(target_os = "macos")]
use objc2_app_kit::NSPasteboard;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::{Read, Write};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::Manager;
#[derive(Default)]
struct DirectoryHandles(std::sync::Mutex<std::collections::HashMap<String, std::fs::File>>);

#[tauri::command]
fn tracked_directory(path: String, marker_paths: Option<Vec<String>>, stop: bool, handles: tauri::State<DirectoryHandles>) -> Result<String, String> {
    let mut files = handles.0.lock().map_err(|error| error.to_string())?;
    if stop { files.remove(&path); return Ok(path); }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};
        if !files.contains_key(&path) {
            let tracked_path = if Path::new(&path).is_dir() { path.clone() } else { find_renamed_directory(&path, marker_paths.as_deref().unwrap_or(&[]))? };
            let directory = std::fs::OpenOptions::new().read(true)
                .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE).custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
                .open(&tracked_path).map_err(|error| error.to_string())?;
            files.insert(path.clone(), directory);
        }
        return handle_path(&files[&path]);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = marker_paths;
        Ok(path)
    }
}

#[cfg(target_os = "windows")]
fn find_renamed_directory(path: &str, marker_paths: &[String]) -> Result<String, String> {
    let parent = Path::new(path).parent().ok_or("无法确定原目录的父目录")?;
    let markers: Vec<_> = marker_paths.iter().filter_map(|marker| Path::new(marker).file_name()).collect();
    let mut candidates: Vec<(usize, PathBuf)> = std::fs::read_dir(parent).map_err(|error| error.to_string())?
        .filter_map(Result::ok).map(|entry| entry.path()).filter(|candidate| candidate.is_dir())
        .map(|candidate| (markers.iter().filter(|name| candidate.join(name).is_file()).count(), candidate))
        .filter(|(matches, _)| *matches > 0).collect();
    candidates.sort_by(|left, right| right.0.cmp(&left.0));
    match candidates.as_slice() {
        [(matches, candidate), ..] if candidates.get(1).is_none_or(|next| next.0 < *matches) => Ok(candidate.to_string_lossy().replace('\\', "/")),
        [] => Err("没有找到改名后的目录".into()),
        _ => Err("无法唯一识别改名后的目录".into()),
    }
}

#[cfg(target_os = "windows")]
fn handle_path(file: &std::fs::File) -> Result<String, String> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::GetFinalPathNameByHandleW;
        let handle = file.as_raw_handle();
        let mut buffer = vec![0u16; 32768];
        let length = unsafe { GetFinalPathNameByHandleW(handle, buffer.as_mut_ptr(), buffer.len() as u32, 0) } as usize;
        if length == 0 || length >= buffer.len() { return Err(std::io::Error::last_os_error().to_string()); }
        let resolved = String::from_utf16_lossy(&buffer[..length]);
        let resolved = if let Some(unc) = resolved.strip_prefix(r"\\?\UNC\") { format!(r"\\{unc}") }
            else { resolved.strip_prefix(r"\\?\").unwrap_or(&resolved).to_string() };
        return Ok(resolved.replace('\\', "/"));
}

#[test]
#[cfg(target_os = "windows")]
fn directory_handle_follows_external_rename() {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_BACKUP_SEMANTICS;
    let root = tempfile::tempdir().unwrap();
    let old = root.path().join("旧目录");
    let next = root.path().join("新目录");
    std::fs::create_dir(&old).unwrap();
    let file = std::fs::OpenOptions::new().read(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS).open(&old).unwrap();
    std::fs::rename(&old, &next).unwrap();
    assert_eq!(PathBuf::from(handle_path(&file).unwrap()), next);
}

#[test]
#[cfg(target_os = "windows")]
fn finds_renamed_directory_from_open_document_paths() {
    let root = tempfile::tempdir().unwrap();
    let old = root.path().join("旧目录");
    let next = root.path().join("新目录");
    std::fs::create_dir(&old).unwrap();
    let document = old.join("保留打开.md");
    std::fs::write(&document, "# 文档").unwrap();
    std::fs::rename(&old, &next).unwrap();
    assert_eq!(PathBuf::from(find_renamed_directory(old.to_str().unwrap(), &[document.to_string_lossy().to_string()]).unwrap()), next);
}
#[cfg(target_os = "windows")]
use windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber;

#[tauri::command]
fn write_markdown_checked(path: String, source: String, expected_source: Option<String>) -> Result<(), String> {
    let target = Path::new(&path);
    if !matches!(target.extension().and_then(|ext| ext.to_str()).map(str::to_ascii_lowercase).as_deref(), Some("md" | "markdown" | "qmd")) {
        return Err("只能保存 Markdown / Quarto 文件".into());
    }
    let parent = target.parent().filter(|dir| dir.is_dir()).ok_or("文档目录不存在")?;
    let check = || -> Result<(), String> {
        if let Some(expected) = &expected_source {
            let disk = std::fs::read_to_string(target).map_err(|error| format!("读取原文件失败，未覆盖：{error}"))?;
            if disk != *expected && disk != source {
                return Err("文件已被其他程序修改，未覆盖。草稿已保留，请另存副本或重新载入后合并。".into());
            }
        }
        Ok(())
    };
    check()?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent).map_err(|error| format!("创建保存临时文件失败：{error}"))?;
    temporary.write_all(source.as_bytes()).map_err(|error| format!("写入失败，原文件未改变：{error}"))?;
    temporary.as_file().sync_all().map_err(|error| format!("同步保存失败：{error}"))?;
    if let Ok(metadata) = target.metadata() {
        temporary.as_file().set_permissions(metadata.permissions()).map_err(|error| format!("无法保留文件权限：{error}"))?;
    }
    check()?;
    temporary.persist(target).map_err(|error| format!("替换文件失败，原文件未改变：{error}"))?;
    Ok(())
}

#[tauri::command]
fn remove_managed_asset(markdown_path: String, asset_path: String) -> Result<(), String> {
    let markdown = Path::new(&markdown_path);
    if !matches!(markdown.extension().and_then(|ext| ext.to_str()).map(str::to_ascii_lowercase).as_deref(), Some("md" | "markdown" | "qmd")) {
        return Err("只能管理 Markdown / Quarto 文档的媒体".into());
    }
    let document_directory = markdown.parent().ok_or("无法确定文档目录")?.canonicalize()
        .map_err(|error| format!("无法读取文档目录：{error}"))?;
    let managed_directory = document_directory.join(".moyue-assets").canonicalize()
        .map_err(|error| format!("无法读取媒体目录：{error}"))?;
    let asset = Path::new(&asset_path).canonicalize().map_err(|error| format!("媒体文件不存在：{error}"))?;
    if !managed_directory.starts_with(&document_directory) || !asset.is_file() || !asset.starts_with(&managed_directory) {
        return Err("只能删除当前文档 .moyue-assets 目录中的文件".into());
    }
    std::fs::remove_file(asset).map_err(|error| format!("删除媒体失败：{error}"))
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    diagnostics::record("exit requested");
    app.exit(0);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemDeleteResult {
    removed_images: usize,
    failed_images: usize,
}

#[tauri::command]
async fn delete_system_entry(
    path: String,
    is_directory: bool,
    expected_source: Option<String>,
    images: Vec<String>,
) -> Result<SystemDeleteResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        delete_system_path(Path::new(&path), is_directory, expected_source.as_deref(), &images)
    }).await.map_err(|error| format!("删除任务失败：{error}"))?
}

fn delete_system_path(
    target: &Path,
    is_directory: bool,
    expected_source: Option<&str>,
    images: &[String],
) -> Result<SystemDeleteResult, String> {
    use std::fs;

    if !target.is_absolute() || target.parent().is_none() || target.components().any(|part| matches!(part, std::path::Component::ParentDir)) {
        return Err("只能删除具有绝对路径的非根目录文件或文件夹".into());
    }
    let target = target.components().collect::<PathBuf>();
    let metadata = fs::symlink_metadata(&target).map_err(|error| format!("无法读取删除目标：{error}"))?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("无法删除重解析点或目录链接".into());
        }
    }
    if (is_directory && !metadata.is_dir()) || (!is_directory && !metadata.is_file()) {
        return Err("删除目标的类型已变化，请刷新后重试".into());
    }
    let resolved = target.canonicalize().map_err(|error| format!("无法解析删除路径：{error}"))?;
    let parent = resolved.parent().ok_or("不能删除系统根目录")?;
    let cleanup = !images.is_empty() && !is_directory && expected_source.is_some()
        && matches!(resolved.extension().and_then(|ext| ext.to_str()).map(str::to_ascii_lowercase).as_deref(), Some("md" | "markdown" | "qmd"));
    if cleanup && fs::read_to_string(&resolved).ok().as_deref() != expected_source {
        return Err("文档在确认后发生了修改，请重新检查并确认删除".into());
    }

    if is_directory { fs::remove_dir_all(&target) } else { fs::remove_file(&target) }
        .map_err(|error| format!("系统删除失败：{error}"))?;
    let mut result = SystemDeleteResult { removed_images: 0, failed_images: 0 };
    if cleanup {
        let directory = parent.join(".moyue-assets");
        for name in images {
            let asset = directory.join(name);
            let direct_child = Path::new(name).file_name().is_some_and(|file_name| file_name == std::ffi::OsStr::new(name));
            let allowed = direct_child && name.starts_with("download-") && (is_image(&asset)
                || matches!(asset.extension().and_then(|ext| ext.to_str()), Some("jif" | "jiff" | "jfif")))
                && asset.canonicalize().ok().as_ref() == Some(&asset);
            if allowed && fs::remove_file(asset).is_ok() { result.removed_images += 1; }
            else { result.failed_images += 1; }
        }
    }
    Ok(result)
}

fn is_image(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref(),
        Some("avif" | "bmp" | "gif" | "jpg" | "jpeg" | "png" | "svg" | "webp")
    )
}

#[tauri::command]
fn read_local_image(path: String) -> Result<tauri::ipc::Response, String> {
    let image = Path::new(&path);
    if !image.is_file() || !is_image(image) {
        return Err(format!("图片不存在或格式不受支持：{path}"));
    }
    std::fs::read(image)
        .map(tauri::ipc::Response::new)
        .map_err(|error| format!("读取图片失败：{error}"))
}

#[derive(Serialize)]
struct ClipboardImage {
    bytes: Vec<u8>,
    mime: String,
}

#[derive(Serialize, Deserialize)]
struct ClipboardSnapshot {
    kind: String,
    signature: String,
    text: Option<String>,
    html: Option<String>,
    bytes: Option<Vec<u8>>,
    mime: Option<String>,
}

#[derive(Serialize)]
struct ClipboardSignature {
    kind: String,
    signature: String,
}

fn clipboard_signature<T: Hash>(value: &T) -> String {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn text_clipboard_signature(text: &str) -> String {
    let head: String = text.chars().take(256).collect();
    let tail: String = text.chars().rev().take(256).collect::<String>().chars().rev().collect();
    clipboard_signature(&(text.len(), head, tail))
}

fn image_clipboard_signature(width: usize, height: usize, bytes: &[u8]) -> String {
    let head = &bytes[..bytes.len().min(4096)];
    let tail_start = bytes.len().saturating_sub(4096);
    clipboard_signature(&(width, height, bytes.len(), head, &bytes[tail_start..]))
}

#[cfg(target_os = "macos")]
fn platform_clipboard_marker() -> Option<String> {
    Some(format!("macos-change:{}", NSPasteboard::generalPasteboard().changeCount()))
}

#[cfg(target_os = "windows")]
fn platform_clipboard_marker() -> Option<String> {
    Some(format!("windows-sequence:{}", unsafe { GetClipboardSequenceNumber() }))
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn platform_clipboard_marker() -> Option<String> {
    None
}

fn read_clipboard_snapshot_inner() -> Result<ClipboardSnapshot, String> {
    let mut clipboard = Clipboard::new().map_err(|error| format!("连接系统剪贴板失败：{error}"))?;
    if let Ok(text) = clipboard.get_text() {
        if !text.is_empty() {
            let html = clipboard.get().html().ok();
            return Ok(ClipboardSnapshot {
                signature: format!("text:{}", clipboard_signature(&(&text, &html))),
                kind: "text".into(),
                text: Some(text),
                html,
                bytes: None,
                mime: None,
            });
        }
    }

    let image = clipboard.get_image().map_err(|error| format!("读取系统剪贴板失败：{error}"))?;
    let signature = image_clipboard_signature(image.width, image.height, &image.bytes);
    Ok(ClipboardSnapshot {
        signature: format!("image:{signature}"),
        kind: "image".into(),
        text: None,
        html: None,
        bytes: Some(encode_clipboard_image(image)?),
        mime: Some("image/png".into()),
    })
}

fn encode_clipboard_image(image: ImageData<'_>) -> Result<Vec<u8>, String> {
    if image.bytes.is_empty() || image.width == 0 || image.height == 0 {
        return Err("剪贴板里没有可读取的内容".into());
    }
    let rgba = image::RgbaImage::from_raw(image.width as u32, image.height as u32, image.bytes.into_owned())
        .ok_or_else(|| "剪贴板图片格式无效".to_string())?;
    let mut encoded = Vec::new();
    image::DynamicImage::ImageRgba8(rgba)
        .write_to(&mut std::io::Cursor::new(&mut encoded), image::ImageFormat::Png)
        .map_err(|error| format!("编码剪贴板图片失败：{error}"))?;
    Ok(encoded)
}

fn read_clipboard_signature_inner() -> Result<Option<ClipboardSignature>, String> {
    if let Some(marker) = platform_clipboard_marker() {
        return Ok(Some(ClipboardSignature {
            kind: "system".into(),
            signature: marker,
        }));
    }

    let mut clipboard = Clipboard::new().map_err(|error| format!("连接系统剪贴板失败：{error}"))?;
    if let Ok(text) = clipboard.get_text() {
        if !text.is_empty() {
            return Ok(Some(ClipboardSignature {
                kind: "text".into(),
                signature: format!("text:{}", text_clipboard_signature(&text)),
            }));
        }
    }

    let image = match clipboard.get_image() {
        Ok(image) => image,
        Err(_) => return Ok(None),
    };
    let bytes = image.bytes.into_owned();
    if bytes.is_empty() || image.width == 0 || image.height == 0 {
        return Ok(None);
    }
    Ok(Some(ClipboardSignature {
        kind: "image".into(),
        signature: format!("image:{}", image_clipboard_signature(image.width, image.height, &bytes)),
    }))
}

#[tauri::command]
async fn read_clipboard_snapshot() -> Result<Option<ClipboardSnapshot>, String> {
    #[cfg(target_os = "windows")]
    return tauri::async_runtime::spawn_blocking(windows_clipboard::read)
        .await.map_err(|error| error.to_string())?;
    #[cfg(not(target_os = "windows"))]
    Ok(read_clipboard_snapshot_inner().ok())
}

#[derive(Serialize)]
struct ClipboardRichText {
    text: String,
    html: String,
}

#[tauri::command]
fn read_clipboard_rich_text() -> Result<ClipboardRichText, String> {
    let before = platform_clipboard_marker();
    let mut clipboard = Clipboard::new().map_err(|error| format!("连接系统剪贴板失败：{error}"))?;
    let text = clipboard.get_text().unwrap_or_default();
    let html = clipboard.get().html().unwrap_or_default();
    if before != platform_clipboard_marker() {
        return Err("剪贴板内容已变化，请重新粘贴".into());
    }
    Ok(ClipboardRichText { text, html })
}

#[tauri::command]
fn read_clipboard_signature() -> Result<Option<ClipboardSignature>, String> {
    read_clipboard_signature_inner()
}

#[tauri::command]
fn read_clipboard_image() -> Result<ClipboardImage, String> {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSPasteboardTypePNG;

        // arboard's macOS image reader requests TIFF, but some apps publish PNG only.
        let data = unsafe { NSPasteboard::generalPasteboard().dataForType(NSPasteboardTypePNG) };
        if let Some(bytes) = data.map(|data| data.to_vec()).filter(|bytes| bytes.starts_with(b"\x89PNG\r\n\x1a\n")) {
            return Ok(ClipboardImage { bytes, mime: "image/png".into() });
        }
    }
    let mut clipboard = Clipboard::new().map_err(|error| format!("连接系统剪贴板失败：{error}"))?;
    let image = clipboard.get_image().map_err(|error| format!("读取系统剪贴板失败：{error}"))?;
    Ok(ClipboardImage {
        bytes: encode_clipboard_image(image)?,
        mime: "image/png".into(),
    })
}

#[tauri::command]
fn write_clipboard_snapshot(kind: String, text: Option<String>, html: Option<String>, bytes: Option<Vec<u8>>) -> Result<(), String> {
    let mut clipboard = Clipboard::new().map_err(|error| format!("连接系统剪贴板失败：{error}"))?;
    match kind.as_str() {
        "text" => {
            let text = text.unwrap_or_default();
            match html.filter(|value| !value.is_empty()) {
                Some(html) => clipboard.set_html(html, Some(text)),
                None => clipboard.set_text(text),
            }.map_err(|error| format!("写入系统剪贴板失败：{error}"))
        }
        "image" => {
            let encoded = bytes.ok_or_else(|| "剪贴板图片数据为空".to_string())?;
            let rgba = image::load_from_memory(&encoded)
                .map_err(|error| format!("解析剪贴板图片失败：{error}"))?
                .to_rgba8();
            let (width, height) = rgba.dimensions();
            clipboard
                .set_image(ImageData { width: width as usize, height: height as usize, bytes: Cow::Owned(rgba.into_raw()) })
                .map_err(|error| format!("写入系统剪贴板失败：{error}"))
        }
        _ => Err("不支持的剪贴板内容类型".into()),
    }
}

#[tauri::command]
fn allow_asset_directory(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let directory = Path::new(&path);
    if !directory.is_dir() {
        return Err(format!("图片目录不存在：{path}"));
    }

    app.asset_protocol_scope()
        .allow_directory(directory, true)
        .map_err(|error| format!("授权图片目录失败：{error}"))
}

#[derive(Serialize)]
struct RemoteImage {
    bytes: Vec<u8>,
    mime: String,
}

fn image_mime_from_bytes(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("image/png");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"BM") {
        return Some("image/bmp");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if brand == b"avif" || brand == b"avis" {
            return Some("image/avif");
        }
        if brand == b"heic" || brand == b"heix" || brand == b"mif1" {
            return Some("image/heic");
        }
    }
    if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) {
        return Some("image/x-icon");
    }
    None
}

fn is_safe_remote_image_url(url: &reqwest::Url) -> bool {
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = url.host_str() else { return false };
    if host.eq_ignore_ascii_case("localhost") || host.ends_with(".local") {
        return false;
    }
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => !(ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_unspecified()),
        Ok(IpAddr::V6(ip)) => !(ip.is_loopback() || ip.is_unspecified() || ip.is_unique_local()),
        Err(_) => true,
    }
}

#[tauri::command]
async fn download_remote_image(url: String) -> Result<RemoteImage, String> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|error| format!("图片地址无效：{error}"))?;
    if !is_safe_remote_image_url(&parsed) {
        return Err("只允许下载公开 HTTP 或 HTTPS 图片".into());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if is_safe_remote_image_url(attempt.url()) { attempt.follow() } else { attempt.stop() }
        }))
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("Mozilla/5.0 MoyueReader/0.1")
        .build()
        .map_err(|error| format!("创建图片请求失败：{error}"))?;
    let response = client.get(parsed).send().await.map_err(|error| format!("下载图片失败：{error}"))?;
    if !response.status().is_success() {
        return Err(format!("图片服务器返回 {}", response.status()));
    }
    if response.content_length().unwrap_or(0) > 20 * 1024 * 1024 {
        return Err("图片超过 20 MB，已跳过下载".into());
    }
    let declared_mime = response.headers().get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok()).and_then(|value| value.split(';').next())
        .unwrap_or("").to_string();
    let bytes = response.bytes().await.map_err(|error| format!("读取图片失败：{error}"))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("图片超过 20 MB，已跳过下载".into());
    }
    let mime = if declared_mime.starts_with("image/") {
        declared_mime
    } else {
        image_mime_from_bytes(&bytes).unwrap_or("").to_string()
    };
    if !mime.starts_with("image/") {
        return Err("远程地址没有返回图片".into());
    }
    Ok(RemoteImage { bytes: bytes.to_vec(), mime })
}

#[tauri::command]
async fn upload_piclist_image(path: String, endpoint: String, key: Option<String>) -> Result<String, String> {
    let image = Path::new(&path);
    if !image.is_file() || !is_image(image) {
        return Err("请选择受支持的图片文件".into());
    }
    let mut url = reqwest::Url::parse(endpoint.trim()).map_err(|error| format!("PicList 地址无效：{error}"))?;
    let host = url.host_str().unwrap_or_default();
    if !matches!(url.scheme(), "http" | "https") || !matches!(host, "127.0.0.1" | "localhost" | "::1") {
        return Err("PicList 服务地址必须指向本机".into());
    }
    if let Some(value) = key.filter(|value| !value.trim().is_empty()) {
        url.query_pairs_mut().append_pair("key", value.trim());
    }
    let bytes = std::fs::read(image).map_err(|error| format!("读取图片失败：{error}"))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("图片超过 20 MB，已取消上传".into());
    }
    let filename = image.file_name().and_then(|value| value.to_str()).unwrap_or("image.png");
    let boundary = format!("moyue-{}", clipboard_signature(&(filename, bytes.len())));
    let mut body = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{filename}\"\r\nContent-Type: application/octet-stream\r\n\r\n").into_bytes();
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let response = reqwest::Client::builder().timeout(std::time::Duration::from_secs(60)).build()
        .map_err(|error| format!("创建 PicList 请求失败：{error}"))?
        .post(url).header(reqwest::header::CONTENT_TYPE, format!("multipart/form-data; boundary={boundary}"))
        .body(body).send().await.map_err(|error| format!("连接 PicList 失败：{error}"))?;
    if !response.status().is_success() {
        return Err(format!("PicList 返回 {}", response.status()));
    }
    let response_text = response.text().await.map_err(|error| format!("读取 PicList 响应失败：{error}"))?;
    let payload: serde_json::Value = serde_json::from_str(&response_text).map_err(|error| format!("PicList 响应无效：{error}"))?;
    payload.get("result").and_then(|value| value.as_array()).and_then(|items| items.first()).and_then(|value| value.as_str())
        .map(str::to_string).ok_or_else(|| payload.get("message").and_then(|value| value.as_str()).unwrap_or("PicList 没有返回图片地址").to_string())
}

#[derive(Deserialize)]
struct AiChatMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct AiChatRequest {
    provider: String,
    base_url: String,
    model: String,
    api_key: Option<String>,
    messages: Vec<AiChatMessage>,
    reasoning: Option<serde_json::Value>,
    temperature: Option<f64>,
    format: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct AiChatResponse {
    text: String,
    model: String,
    provider: String,
}

fn parse_ollama_models(body: &str) -> Result<Vec<String>, String> {
    let payload: serde_json::Value = serde_json::from_str(body).map_err(|error| format!("Ollama 响应不是有效 JSON：{error}"))?;
    Ok(payload.get("models").and_then(serde_json::Value::as_array).ok_or("Ollama 没有返回模型列表")?
        .iter().filter_map(|model| model.get("name").and_then(serde_json::Value::as_str))
        .map(str::trim).filter(|name| !name.is_empty()).map(str::to_string).collect())
}

fn ollama_metadata_endpoint(base_url: &str, endpoint: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(base_url.trim()).map_err(|error| format!("Ollama 服务地址无效：{error}"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() || !url.username().is_empty() {
        return Err("Ollama 服务地址必须是 HTTP 或 HTTPS 地址，且不能包含用户名密码".into());
    }
    let base_path = url.path().trim_end_matches('/').trim_end_matches("/api/chat").trim_end_matches("/api/tags");
    url.set_path(&format!("{base_path}/api/{endpoint}"));
    Ok(url)
}

#[tauri::command]
async fn ollama_models(base_url: String) -> Result<Vec<String>, String> {
    let url = ollama_metadata_endpoint(&base_url, "tags")?;
    let response = reqwest::Client::builder().timeout(std::time::Duration::from_secs(10)).build()
        .map_err(|error| format!("创建 Ollama 请求失败：{error}"))?
        .get(url).send().await.map_err(|error| format!("连接 Ollama 失败：{error}"))?;
    let status = response.status();
    let body = response.text().await.map_err(|error| format!("读取 Ollama 响应失败：{error}"))?;
    if !status.is_success() { return Err(format!("Ollama 服务返回 {status}")); }
    parse_ollama_models(&body)
}

#[tauri::command]
async fn openai_models(base_url: String, api_key: String) -> Result<Vec<String>, String> {
    let mut url = reqwest::Url::parse(base_url.trim()).map_err(|_| "AI 服务地址无效")?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() {
        return Err("AI 服务地址必须是 HTTP 或 HTTPS 地址，且不能包含用户名密码".into());
    }
    let path = url.path().trim_end_matches('/');
    let base_path = if path.to_ascii_lowercase().ends_with("/chat/completions") {
        &path[..path.len() - "/chat/completions".len()]
    } else {
        path
    };
    url.set_path(&format!("{base_path}/models"));
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none()).build().map_err(|error| error.to_string())?;
    let request = client.get(url);
    let request = if api_key.trim().is_empty() { request } else { request.bearer_auth(api_key.trim()) };
    let response = request.send().await.map_err(|_| "无法连接 AI 服务")?;
    if !response.status().is_success() {
        return Err(format!("AI 服务返回 {}", response.status()));
    }
    let payload: serde_json::Value = response.json().await.map_err(|_| "模型列表不是有效 JSON")?;
    let models = payload.get("data").and_then(serde_json::Value::as_array).ok_or("AI 服务没有返回模型列表")?;
    Ok(models.iter().filter_map(|model| model.get("id").and_then(serde_json::Value::as_str))
        .map(str::trim).filter(|id| !id.is_empty()).map(str::to_string).collect())
}

#[tauri::command]
async fn ollama_model_thinking(base_url: String, model: String) -> Result<serde_json::Value, String> {
    let url = ollama_metadata_endpoint(&base_url, "show")?;
    let response = reqwest::Client::builder().timeout(std::time::Duration::from_secs(10)).build()
        .map_err(|error| format!("创建 Ollama 请求失败：{error}"))?
        .post(url).json(&serde_json::json!({ "model": model.trim() })).send().await
        .and_then(|response| response.error_for_status())
        .map_err(|error| format!("无法读取 Ollama 模型能力：{error}"))?;
    let payload: serde_json::Value = response.json().await.map_err(|error| format!("Ollama 响应不是有效 JSON：{error}"))?;
    Ok(serde_json::json!({ "thinking": payload.get("thinking") }))
}

#[tauri::command]
fn prepare_knowledge_voice(webview: tauri::Webview) -> Result<(), String> {
    if webview.label() != "main" { return Err("仅阅读器可使用实时语音".into()); }
    #[cfg(target_os = "macos")]
    if !media_permission::ready() { return Err("当前 WebKit 未能隔离网页预览的麦克风权限。".into()); }
    Ok(())
}

#[tauri::command]
async fn start_knowledge_voice(webview: tauri::Webview, api_key: String, sdp: String) -> Result<String, String> {
    use reqwest::multipart::{Form, Part};
    prepare_knowledge_voice(webview)?;
    if api_key.trim().is_empty() || !sdp.starts_with("v=0") || sdp.len() > 100_000 {
        return Err("实时语音连接参数无效".into());
    }
    let session = serde_json::json!({
        "type": "realtime", "model": "gpt-realtime", "output_modalities": ["audio"],
        "audio": {
            "input": {
                "transcription": { "model": "gpt-4o-mini-transcribe", "language": "zh" },
                "turn_detection": { "type": "server_vad", "create_response": false, "interrupt_response": true }
            },
            "output": { "voice": "marin" }
        }
    });
    let offer = Part::text(sdp).mime_str("application/sdp").map_err(|error| error.to_string())?;
    let config = Part::text(session.to_string()).mime_str("application/json").map_err(|error| error.to_string())?;
    let response = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(20)).build().map_err(|error| error.to_string())?
        .post("https://api.openai.com/v1/realtime/calls").bearer_auth(api_key.trim())
        .multipart(Form::new().part("sdp", offer).part("session", config))
        .send().await.map_err(|error| format!("无法连接实时语音服务：{error}"))?;
    let status = response.status();
    if !status.is_success() { return Err(format!("实时语音服务返回 {status}")); }
    let answer = response.text().await.map_err(|error| format!("无法读取语音连接响应：{error}"))?;
    if !answer.starts_with("v=0") { return Err("实时语音服务未返回有效的 SDP".into()); }
    Ok(answer)
}

#[tauri::command]
async fn ai_chat(request: AiChatRequest) -> Result<AiChatResponse, String> {
    let provider = request.provider.trim().to_ascii_lowercase();
    if !matches!(provider.as_str(), "ollama" | "openai-compatible") {
        return Err("不支持的 AI 服务类型".into());
    }
    let model = request.model.trim().to_string();
    if model.is_empty() || request.messages.is_empty() {
        return Err("AI 模型和消息不能为空".into());
    }
    let mut url = reqwest::Url::parse(request.base_url.trim()).map_err(|error| format!("AI 服务地址无效：{error}"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() || !url.username().is_empty() {
        return Err("AI 服务地址必须是 HTTP 或 HTTPS 地址，且不能包含用户名密码".into());
    }
    let base_path = url.path().trim_end_matches('/');
    let endpoint = if provider == "ollama" {
        if base_path.ends_with("/api/chat") { url } else { url.set_path(&format!("{base_path}/api/chat")); url }
    } else if base_path.ends_with("/chat/completions") {
        url
    } else {
        url.set_path(&format!("{base_path}/chat/completions"));
        url
    };
    let messages: Vec<serde_json::Value> = request.messages.into_iter().map(|message| serde_json::json!({
        "role": message.role,
        "content": message.content,
    })).collect();
    let mut payload = serde_json::json!({ "model": &model, "messages": messages, "stream": false });
    if provider == "ollama" {
        payload["options"] = serde_json::json!({ "temperature": request.temperature.unwrap_or(0.2) });
        if let Some(format) = request.format {
            payload["format"] = format;
        }
        if let Some(value) = request.reasoning.filter(|value| value.is_boolean() || value.is_string()) {
            payload["think"] = value;
        }
    } else {
        if let Some(value) = request.reasoning.filter(|value| matches!(value.as_str(), Some("low" | "medium" | "high"))) {
            payload["reasoning_effort"] = value;
        } else if let Some(temperature) = request.temperature {
            payload["temperature"] = serde_json::json!(temperature);
        }
    }
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(120)).build()
        .map_err(|error| format!("创建 AI 请求失败：{error}"))?;
    let mut builder = client.post(endpoint).json(&payload);
    if provider == "openai-compatible" {
        if let Some(key) = request.api_key.filter(|value| !value.trim().is_empty()) {
            builder = builder.bearer_auth(key.trim());
        }
    }
    let response = builder.send().await.map_err(|error| {
        if error.is_timeout() { "等待 AI 服务回复超时（120 秒）".into() }
        else { format!("连接 AI 服务失败：{error}") }
    })?;
    let status = response.status();
    let body = response.text().await.map_err(|error| {
        if error.is_timeout() { "等待 AI 服务回复超时（120 秒）".into() }
        else { format!("读取 AI 响应失败：{error}") }
    })?;
    if !status.is_success() {
        let detail = body.chars().take(600).collect::<String>();
        return Err(if detail.is_empty() { format!("AI 服务返回 {status}") } else { format!("AI 服务返回 {status}：{detail}") });
    }
    let payload: serde_json::Value = serde_json::from_str(&body).map_err(|error| format!("AI 响应不是有效 JSON：{error}"))?;
    let text = if provider == "ollama" {
        payload.get("message").and_then(|message| message.get("content")).and_then(serde_json::Value::as_str)
    } else {
        payload.get("choices").and_then(serde_json::Value::as_array).and_then(|choices| choices.first()).and_then(|choice| choice.get("message")).and_then(|message| message.get("content")).and_then(serde_json::Value::as_str)
    }.unwrap_or("").trim().to_string();
    if text.is_empty() { return Err("AI 服务没有返回文本内容".into()); }
    Ok(AiChatResponse { text, model, provider })
}

// 知识库工具：抓取公开 http/https 文本内容，供「网页抓取 / 联网检索」工具使用。
// 与下载远程图片共用同一套 SSRF 防护，拒绝内网与环回地址。
#[tauri::command]
async fn tool_fetch(url: String) -> Result<String, String> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|error| format!("地址无效：{error}"))?;
    if !is_safe_remote_image_url(&parsed) {
        return Err("只允许访问公开的 HTTP 或 HTTPS 地址".into());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if is_safe_remote_image_url(attempt.url()) { attempt.follow() } else { attempt.stop() }
        }))
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("Mozilla/5.0 MoyueReader/0.1")
        .build()
        .map_err(|error| format!("创建请求失败：{error}"))?;
    let response = client.get(parsed).send().await.map_err(|error| format!("请求失败：{error}"))?;
    if !response.status().is_success() {
        return Err(format!("服务返回 {}", response.status()));
    }
    let bytes = response.bytes().await.map_err(|error| format!("读取响应失败：{error}"))?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("响应内容超过 2 MB，已跳过".into());
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn remote_image_referer(url: &reqwest::Url) -> Option<&'static str> {
    let host = url.host_str()?.to_ascii_lowercase();
    if host == "mmbiz.qpic.cn" {
        return Some("https://mp.weixin.qq.com/");
    }
    if host.ends_with(".xhscdn.com") || host == "ci.xiaohongshu.com" {
        return Some("https://www.xiaohongshu.com/");
    }
    if is_quark_image_url(url) {
        return Some("https://pan.quark.cn/");
    }
    None
}

fn is_quark_image_host(host: &str) -> bool {
    let Some(prefix) = host.strip_suffix(".drive.quark.cn") else { return false };
    prefix == "img-view"
        || prefix.strip_prefix("img-view-").is_some_and(|suffix| {
            !suffix.is_empty() && suffix.chars().all(|character| character.is_ascii_alphanumeric() || character == '-')
        })
}

fn is_quark_image_url(url: &reqwest::Url) -> bool {
    url.host_str().is_some_and(|host| is_quark_image_host(&host.to_ascii_lowercase()))
}

fn is_supported_remote_image(url: &reqwest::Url) -> bool {
    let Some(host) = url.host_str() else { return false };
    let host = host.to_ascii_lowercase();
    host == "mmbiz.qpic.cn"
        || host.ends_with(".xhscdn.com")
        || host == "ci.xiaohongshu.com"
        || is_quark_image_host(&host)
}

#[tauri::command]
async fn read_remote_image(url: String) -> Result<RemoteImage, String> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|error| format!("图片地址无效：{error}"))?;
    if !matches!(parsed.scheme(), "http" | "https") || !is_supported_remote_image(&parsed) {
        return Err("只允许通过 HTTP 或 HTTPS 读取图片".into());
    }
    let referer = remote_image_referer(&parsed);
    let is_quark = is_quark_image_url(&parsed);
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if is_supported_remote_image(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("Mozilla/5.0 MoyueReader/0.1")
        .build()
        .map_err(|error| format!("创建图片请求失败：{error}"))?;
    let mut request = client
        .get(parsed)
        .header(reqwest::header::ACCEPT, "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8");
    if let Some(referer) = referer {
        request = request.header(reqwest::header::REFERER, referer);
    }
    if is_quark {
        request = request
            .header(reqwest::header::ORIGIN, "https://pan.quark.cn")
            .header("sec-fetch-site", "same-site")
            .header("sec-fetch-mode", "no-cors")
            .header("sec-fetch-dest", "image");
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("下载图片失败：{error}"))?;
    if !response.status().is_success() {
        if matches!(response.status(), reqwest::StatusCode::UNAUTHORIZED | reqwest::StatusCode::FORBIDDEN) {
            return Err(format!("远程图片链接已过期或无权访问（HTTP {}）", response.status().as_u16()));
        }
        return Err(format!("图片服务器返回 {}", response.status()));
    }
    if response.content_length().unwrap_or(0) > 20 * 1024 * 1024 {
        return Err("图片超过 20 MB，已跳过下载".into());
    }
    let declared_mime = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .map(str::to_string);
    let bytes = response.bytes().await.map_err(|error| format!("读取图片失败：{error}"))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("图片超过 20 MB，已跳过下载".into());
    }
    let mime = match declared_mime {
        Some(value) if value.starts_with("image/") => value,
        _ => image_mime_from_bytes(&bytes).unwrap_or("").to_string(),
    };
    if !mime.starts_with("image/") {
        return Err("远程地址没有返回图片".into());
    }
    Ok(RemoteImage { bytes: bytes.to_vec(), mime })
}

#[tauri::command]
fn open_directory(path: String) -> Result<(), String> {
    let directory = Path::new(&path);
    if !directory.is_dir() {
        return Err(format!("目录不存在：{path}"));
    }

    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe").arg(path.replace('/', "\\")).spawn();
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(directory).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(directory).spawn();

    result.map(|_| ()).map_err(|error| format!("打开目录失败：{error}"))
}

#[tauri::command]
fn reveal_file(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let path = path.replace('/', "\\");
    let file = Path::new(&path);
    if !file.is_absolute() || !file.is_file() {
        return Err(format!("找不到可定位的文件：{path}"));
    }

    #[cfg(target_os = "windows")]
    let result = {
        use std::os::windows::process::CommandExt;
        Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{path}\""))
            .spawn()
    };
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg("-R").arg(file).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open")
        .arg(file.parent().ok_or("文件没有可用的上级目录")?)
        .spawn();

    result.map(|_| ()).map_err(|error| format!("定位文件失败：{error}"))
}

fn is_allowed_external_url(url: &str) -> bool {
    let normalized = url.trim().to_ascii_lowercase();
    !normalized.contains('\0') && (normalized.starts_with("https://")
        || normalized.starts_with("http://")
        || normalized.starts_with("mailto:")
        || normalized.starts_with("tel:")
        || normalized.starts_with("//"))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let value = url.trim();
    if !is_allowed_external_url(value) {
        return Err("仅支持 http、https、mailto、tel 链接".into());
    }

    let target = if value.starts_with("//") { format!("https:{value}") } else { value.to_owned() };
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        let wide: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
        // Explorer parses URLs as file-manager arguments; use the registered protocol handler instead.
        let status = unsafe { ShellExecuteW(std::ptr::null_mut(), std::ptr::null(), wide.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) } as isize;
        if status <= 32 { return Err(format!("打开链接失败：系统错误 {status}")); }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let result = Command::new("open").arg(&target).spawn();
        #[cfg(all(unix, not(target_os = "macos")))]
        let result = Command::new("xdg-open").arg(&target).spawn();
        result.map(|_| ()).map_err(|error| format!("打开链接失败：{error}"))
    }
}

fn pandoc_import_extension(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref(),
        Some("docx" | "odt" | "rtf" | "epub" | "tex" | "latex" | "ltx" | "rst" | "rest" | "org" | "wiki" | "dokuwiki" | "textile" | "opml")
    )
}

fn pandoc_export_format(format: &str) -> Option<(&'static str, &'static str)> {
    match format {
        "docx" => Some(("docx", "docx")),
        "epub" => Some(("epub3", "epub")),
        "latex" => Some(("latex", "tex")),
        "odt" => Some(("odt", "odt")),
        "rtf" => Some(("rtf", "rtf")),
        "mediawiki" => Some(("mediawiki", "wiki")),
        _ => None,
    }
}

fn pandoc_error(error: std::io::Error) -> String {
    if error.kind() == std::io::ErrorKind::NotFound {
        "未检测到 Pandoc。请安装 Pandoc 后重试；墨阅不会自动安装系统软件。".into()
    } else {
        format!("启动 Pandoc 失败：{error}")
    }
}

fn pandoc_command() -> Command {
    // GUI processes may inherit an old PATH after a per-user Pandoc installation.
    #[cfg(target_os = "windows")]
    for candidate in [
        std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Pandoc/pandoc.exe")),
        std::env::var_os("ProgramFiles").map(|root| PathBuf::from(root).join("Pandoc/pandoc.exe")),
    ].into_iter().flatten() {
        if candidate.is_file() { return Command::new(candidate); }
    }
    Command::new("pandoc")
}

fn pandoc_failure(output: std::process::Output) -> Result<(), String> {
    if output.status.success() {
        return Ok(());
    }
    let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Err(if detail.is_empty() { "Pandoc 转换失败".into() } else { format!("Pandoc 转换失败：{detail}") })
}

#[tauri::command]
fn pandoc_import_document(source_path: String, target_path: String) -> Result<(), String> {
    let source = Path::new(&source_path);
    let target = Path::new(&target_path);
    if !source.is_file() || !pandoc_import_extension(source) {
        return Err("请选择受支持的 DOCX、ODT、RTF、EPUB、LaTeX 或其他 Pandoc 文档".into());
    }
    if !matches!(target.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref(), Some("md" | "markdown")) {
        return Err("导入目标必须是 Markdown 文件".into());
    }
    let parent = target.parent().filter(|path| path.is_dir()).ok_or("目标目录不存在")?;
    let target_name = target.file_name().ok_or("目标文件名无效")?;
    let stem = target.file_stem().and_then(|value| value.to_str()).unwrap_or("document");
    let media_directory = format!(".moyue-assets/{stem}-media");
    std::fs::create_dir_all(parent.join(".moyue-assets")).map_err(|error| format!("创建媒体目录失败：{error}"))?;

    let output = pandoc_command()
        .current_dir(parent)
        .arg(source)
        .args(["--to", "gfm+footnotes+task_lists", "--wrap=none", "--extract-media"])
        .arg(media_directory)
        .arg("--output")
        .arg(target_name)
        .output()
        .map_err(pandoc_error)?;
    pandoc_failure(output)
}

#[tauri::command]
fn pandoc_export_document(source: String, target_path: String, format: String, resource_path: Option<String>, css: Option<String>, reference_docx: Option<String>, chapter_depth: Option<u8>, title: Option<String>) -> Result<(), String> {
    let (writer, extension) = pandoc_export_format(&format).ok_or("不支持的 Pandoc 导出格式")?;
    let target = Path::new(&target_path);
    if target.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref() != Some(extension) {
        return Err(format!("导出目标必须使用 .{extension} 扩展名"));
    }
    let parent = target.parent().filter(|path| path.is_dir()).ok_or("目标目录不存在")?;
    let working_directory = resource_path.as_deref().map(Path::new).filter(|path| path.is_dir()).unwrap_or(parent);
    let temporary = tempfile::Builder::new().suffix(&format!(".{extension}")).tempfile_in(parent).map_err(|error| format!("创建导出临时文件失败：{error}"))?;
    let mut command = pandoc_command();
    command.current_dir(working_directory)
        .args(["--from", "gfm+footnotes+task_lists+tex_math_dollars+raw_html", "--to", writer, "--wrap=none", "--standalone", "--fail-if-warnings", "--output"])
        .arg(temporary.path());
    if format == "epub" {
        if let Some(title) = title { command.arg("--metadata").arg(format!("title={title}")); }
    }
    if format == "docx" {
        if let Some(reference) = reference_docx {
            let path = Path::new(&reference);
            if !path.is_file() || path.extension().and_then(|ext| ext.to_str()).map(str::to_ascii_lowercase).as_deref() != Some("docx") { return Err("Word 样式模板必须是存在的 .docx 文件".into()); }
            command.arg("--reference-doc").arg(path);
        }
    }
    let mut stylesheet = None;
    if format == "epub" {
        command.arg("--mathml").arg("--toc").arg(format!("--toc-depth={}", chapter_depth.unwrap_or(3).clamp(1, 6)));
        if let Some(css) = css {
            let mut file = tempfile::Builder::new().suffix(".css").tempfile().map_err(|error| format!("创建导出样式失败：{error}"))?;
            file.write_all(css.as_bytes()).map_err(|error| format!("写入导出样式失败：{error}"))?;
            command.arg("--css").arg(file.path());
            stylesheet = Some(file);
        }
    }
    let mut latex_media = None;
    if format == "latex" {
        command.args(["--variable", "documentclass=ctexart"]);
        let stem = target.file_stem().and_then(|value| value.to_str()).unwrap_or("document");
        let directory = tempfile::Builder::new().prefix(&format!("{stem}-assets-")).tempdir_in(parent).map_err(|error| format!("创建 LaTeX 媒体目录失败：{error}"))?;
        command.arg("--extract-media").arg(directory.path());
        latex_media = Some(directory);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(pandoc_error)?;
    child.stdin.take().ok_or("无法向 Pandoc 写入文档")?.write_all(source.as_bytes()).map_err(|error| format!("写入 Pandoc 失败：{error}"))?;
    pandoc_failure(child.wait_with_output().map_err(|error| format!("等待 Pandoc 失败：{error}"))?)?;
    drop(stylesheet);
    if let Some(directory) = &latex_media {
        let absolute = directory.path().to_string_lossy().replace('\\', "/");
        let relative = directory.path().file_name().and_then(|name| name.to_str()).ok_or("媒体目录名称无效")?;
        let latex = std::fs::read_to_string(temporary.path()).map_err(|error| format!("读取 LaTeX 导出失败：{error}"))?;
        std::fs::write(temporary.path(), latex.replace(&absolute, relative)).map_err(|error| format!("写入 LaTeX 资源引用失败：{error}"))?;
    }
    temporary.as_file().sync_all().map_err(|error| format!("同步导出失败：{error}"))?;
    temporary.persist(target).map_err(|error| format!("保存导出失败，原文件未覆盖：{error}"))?;
    if let Some(directory) = latex_media {
        if std::fs::read_dir(directory.path()).map(|mut entries| entries.next().is_some()).unwrap_or(false) { let _ = directory.keep(); }
    }
    Ok(())
}

fn pdf_browser() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = [
        std::env::var_os("ProgramFiles").map(|root| PathBuf::from(root).join("Google/Chrome/Application/chrome.exe")),
        std::env::var_os("ProgramFiles(x86)").map(|root| PathBuf::from(root).join("Microsoft/Edge/Application/msedge.exe")),
        std::env::var_os("LOCALAPPDATA").map(|root| PathBuf::from(root).join("Google/Chrome/Application/chrome.exe")),
    ];
    #[cfg(target_os = "macos")]
    let candidates = [
        Some(PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")),
        Some(PathBuf::from("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")),
    ];
    #[cfg(all(unix, not(target_os = "macos")))]
    let candidates = [
        Some(PathBuf::from("/usr/bin/google-chrome")),
        Some(PathBuf::from("/usr/bin/chromium")),
        Some(PathBuf::from("/usr/bin/microsoft-edge")),
    ];
    candidates.into_iter().flatten().find(|path| path.is_file()).or_else(|| {
        ["google-chrome", "chromium", "msedge", "chrome"].into_iter().find_map(|name| {
            Command::new(name).arg("--version").output().ok().filter(|output| output.status.success()).map(|_| PathBuf::from(name))
        })
    })
}

#[tauri::command]
fn export_html_to_pdf(source: String, path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref() != Some("pdf") {
        return Err("PDF 导出目标必须使用 .pdf 扩展名".into());
    }
    let parent = target.parent().filter(|value| value.is_dir()).ok_or("PDF 目标目录不存在")?;
    let browser = pdf_browser().ok_or("未找到 Chrome 或 Edge，无法直接导出 PDF；可使用打印并选择“另存为 PDF”")?;
    let profile = tempfile::tempdir().map_err(|error| format!("创建 PDF 引擎临时目录失败：{error}"))?;
    let mut html = tempfile::Builder::new().suffix(".html").tempfile_in(profile.path()).map_err(|error| format!("创建 PDF 临时页面失败：{error}"))?;
    html.write_all(source.as_bytes()).map_err(|error| format!("写入 PDF 临时页面失败：{error}"))?;
    html.as_file().sync_all().map_err(|error| format!("同步 PDF 临时页面失败：{error}"))?;
    // Chromium opens its output exclusively on Windows; release the handle while keeping automatic path cleanup.
    let temporary = tempfile::Builder::new().suffix(".pdf").tempfile_in(parent).map_err(|error| format!("创建 PDF 临时文件失败：{error}"))?.into_temp_path();
    let file_url = reqwest::Url::from_file_path(html.path()).map_err(|_| "PDF 临时页面路径无效")?;
    let output_path = format!("--print-to-pdf={}", temporary.to_string_lossy());
    let profile_path = format!("--user-data-dir={}", profile.path().to_string_lossy());
    let result = Command::new(browser)
        .args(["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--run-all-compositor-stages-before-draw", "--virtual-time-budget=1000", &profile_path, &output_path, file_url.as_str()])
        .output();
    let output = result.map_err(|error| format!("启动浏览器 PDF 引擎失败：{error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if detail.is_empty() { "浏览器 PDF 导出失败".into() } else { format!("浏览器 PDF 导出失败：{detail}") });
    }
    let mut signature = [0u8; 5];
    std::fs::File::open(&temporary).and_then(|mut file| file.read_exact(&mut signature)).map_err(|error| format!("PDF 引擎没有生成完整文件，原文件未覆盖：{error}；{}", String::from_utf8_lossy(&output.stderr).trim()))?;
    if &signature != b"%PDF-" { return Err("PDF 引擎输出无效，原文件未覆盖".into()); }
    std::fs::OpenOptions::new().write(true).open(&temporary).and_then(|file| file.sync_all()).map_err(|error| format!("同步 PDF 失败：{error}"))?;
    temporary.persist(target).map_err(|error| format!("保存 PDF 失败，原文件未覆盖：{error}"))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(file_open::PendingFileOpens::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            file_open::queue_files(app, file_open::markdown_paths(args.into_iter().skip(1), Path::new(&cwd)));
            file_open::focus_main_window(app);
        }))
        .setup(|app| {
            diagnostics::install(app);
            #[cfg(target_os = "macos")]
            media_permission::install(app);
            let cwd = std::env::current_dir()?;
            file_open::queue_files(app.handle(), file_open::markdown_paths(std::env::args().skip(1), &cwd));
            Ok(())
        })
        .manage(DirectoryHandles::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![document_store::change_document, file_open::take_open_files, file_open::pick_markdown_files, file_move::move_path_without_overwrite, file_move::move_markdown_with_assets, knowledge_embedding::knowledge_embedding_digest, knowledge_embedding::knowledge_embed, tracked_directory, write_markdown_checked, remove_managed_asset, delete_system_entry, exit_app, allow_asset_directory, read_local_image, read_clipboard_image, read_clipboard_snapshot, read_clipboard_rich_text, read_clipboard_signature, write_clipboard_snapshot, read_remote_image, download_remote_image, upload_piclist_image, ollama_models, openai_models, ollama_model_thinking, prepare_knowledge_voice, start_knowledge_voice, ai_chat, tool_fetch, open_directory, reveal_file, open_external_url, web_preview::web_preview, web_preview::ai_web_storage, pandoc_import_document, pandoc_export_document, export_html_to_pdf])
        .build(tauri::generate_context!())
        .expect("error while building Moyue application")
        .run(|_app, _event| {
            match &_event {
                tauri::RunEvent::Exit => diagnostics::record("event loop exited"),
                tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { .. }, .. }
                    if label == "main" => diagnostics::record("main window close requested"),
                _ => {}
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls.into_iter().filter_map(|url| url.to_file_path().ok())
                    .map(|path| path.to_string_lossy().into_owned());
                file_open::queue_files(_app, file_open::markdown_paths(paths, Path::new("/")));
                file_open::focus_main_window(_app);
            }
        });
}

#[cfg(target_os = "macos")]
mod media_permission;

#[cfg(test)]
mod tests {
    #[test]
    fn system_delete_removes_the_selected_entry_and_only_managed_downloads() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("note.md");
        let directory = root.path().join(".moyue-assets");
        let download = "download-01234567-89ab-cdef-0123-456789abcdef-1.png";
        std::fs::create_dir(&directory).unwrap();
        std::fs::write(&target, "# Note").unwrap();
        std::fs::write(directory.join(download), "image").unwrap();
        std::fs::write(directory.join("keep.png"), "image").unwrap();

        let images = [download.into(), "keep.png".into()];
        assert!(super::delete_system_path(&target, false, Some("old note"), &images).is_err());
        assert!(target.is_file());
        let result = super::delete_system_path(&target, false, Some("# Note"), &images).unwrap();
        assert_eq!((result.removed_images, result.failed_images), (1, 1));
        assert!(!target.exists());
        assert!(directory.join("keep.png").is_file());

        let folder = root.path().join("folder");
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(folder.join("child.md"), "child").unwrap();
        assert!(super::delete_system_path(&folder, false, None, &[]).is_err());
        super::delete_system_path(&folder, true, None, &[]).unwrap();
        assert!(!folder.exists());
        assert!(directory.is_dir());
    }
    use super::{is_allowed_external_url, is_image, is_safe_remote_image_url, is_supported_remote_image, pandoc_export_format, pandoc_import_extension, parse_ollama_models, remote_image_referer, remove_managed_asset};

    #[test]
    fn only_deletes_assets_managed_by_the_current_document() {
        let root = tempfile::tempdir().unwrap();
        let markdown = root.path().join("note.md");
        let managed = root.path().join(".moyue-assets");
        let outside = root.path().join("outside.png");
        std::fs::write(&markdown, "![image](.moyue-assets/image.png)").unwrap();
        std::fs::create_dir(&managed).unwrap();
        let image = managed.join("image.png");
        std::fs::write(&image, b"image").unwrap();
        std::fs::write(&outside, b"outside").unwrap();

        assert!(remove_managed_asset(markdown.to_string_lossy().into(), outside.to_string_lossy().into()).is_err());
        assert!(outside.exists());
        remove_managed_asset(markdown.to_string_lossy().into(), image.to_string_lossy().into()).unwrap();
        assert!(!image.exists());
    }

    #[test]
    fn reads_ollama_model_names() {
        assert_eq!(parse_ollama_models(r#"{"models":[{"name":"qwen2.5:7b"},{"name":"llama3.2:latest"}]}"#).unwrap(), vec!["qwen2.5:7b", "llama3.2:latest"]);
        assert!(parse_ollama_models(r#"{"error":"offline"}"#).is_err());
    }
    use std::path::Path;

    #[test]
    fn checked_save_preserves_external_changes_and_handles_unicode() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("中文文档.md");
        std::fs::write(&path, "原文\r\n").unwrap();
        super::write_markdown_checked(path.to_string_lossy().into(), "新内容\r\n".into(), Some("原文\r\n".into())).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "新内容\r\n");
        assert!(super::write_markdown_checked(path.to_string_lossy().into(), "旧草稿".into(), Some("原文\r\n".into())).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "新内容\r\n");
        assert!(super::write_markdown_checked(path.to_string_lossy().into(), "新内容\r\n".into(), Some("原文\r\n".into())).is_ok());
    }

    #[test]
    fn checked_save_never_recreates_a_deleted_original() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("missing.md");
        assert!(super::write_markdown_checked(path.to_string_lossy().into(), "draft".into(), Some("base".into())).is_err());
        assert!(!path.exists());
    }

    #[test]
    fn only_reads_images() {
        assert!(is_image(Path::new("cover.PNG")));
        assert!(!is_image(Path::new("notes.md")));
    }

    #[test]
    fn detects_image_mime_from_magic_bytes() {
        use super::image_mime_from_bytes;
        assert_eq!(image_mime_from_bytes(&[0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F']), Some("image/jpeg"));
        assert_eq!(image_mime_from_bytes(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]), Some("image/png"));
        assert_eq!(image_mime_from_bytes(b"GIF89a......"), Some("image/gif"));
        assert_eq!(image_mime_from_bytes(b"RIFF----WEBPVP8 "), Some("image/webp"));
        assert_eq!(image_mime_from_bytes(b"BM............"), Some("image/bmp"));
        assert_eq!(image_mime_from_bytes(&[0x00, 0x00, 0x00, 0x20, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f']), Some("image/avif"));
        assert_eq!(image_mime_from_bytes(&[0x00, 0x00, 0x01, 0x00]), Some("image/x-icon"));
        assert_eq!(image_mime_from_bytes(b"not an image at all"), None);
        assert_eq!(image_mime_from_bytes(b""), None);
    }

    #[test]
    fn only_opens_safe_external_urls() {
        assert!(is_allowed_external_url("https://example.com/read"));
        assert!(is_allowed_external_url("https://b.quark.cn/apps/5AZ7aRopS/routes/Gj8VNtRtS?debug=0&fid=6b6b109cff1b410399f9d99df58a7b93#?seek_t=3778"));
        assert!(is_allowed_external_url("mailto:hello@example.com"));
        assert!(is_allowed_external_url("//example.com/read#chapter"));
        assert!(!is_allowed_external_url("javascript:alert(1)"));
        assert!(!is_allowed_external_url("C:/notes/readme.md"));
        assert!(!is_allowed_external_url("https://example.com\0file:///C:/"));
        assert!(!is_allowed_external_url("file:///C:/notes/readme.md"));
    }

    #[test]
    fn only_uses_platform_referers_for_remote_images() {
        assert_eq!(remote_image_referer(&reqwest::Url::parse("https://mmbiz.qpic.cn/a.png").unwrap()), Some("https://mp.weixin.qq.com/"));
        assert_eq!(remote_image_referer(&reqwest::Url::parse("https://sns-img-qc.xhscdn.com/a.png").unwrap()), Some("https://www.xiaohongshu.com/"));
        assert!(is_supported_remote_image(&reqwest::Url::parse("https://img-view-c-sz.drive.quark.cn/a.png").unwrap()));
        assert!(!is_supported_remote_image(&reqwest::Url::parse("https://img-view.evil.drive.quark.cn/a.png").unwrap()));
        assert_eq!(remote_image_referer(&reqwest::Url::parse("https://img-view-c-sz.drive.quark.cn/a.png").unwrap()), Some("https://pan.quark.cn/"));
        assert_eq!(remote_image_referer(&reqwest::Url::parse("https://example.com/a.png").unwrap()), None);
    }

    #[test]
    fn remote_image_download_rejects_local_networks() {
        assert!(is_safe_remote_image_url(&reqwest::Url::parse("https://example.com/a.png").unwrap()));
        assert!(!is_safe_remote_image_url(&reqwest::Url::parse("http://127.0.0.1/a.png").unwrap()));
        assert!(!is_safe_remote_image_url(&reqwest::Url::parse("http://192.168.1.2/a.png").unwrap()));
    }

    #[test]
    fn pandoc_import_only_accepts_document_formats() {
        assert!(pandoc_import_extension(Path::new("book.EPUB")));
        assert!(pandoc_import_extension(Path::new("draft.docx")));
        assert!(!pandoc_import_extension(Path::new("script.exe")));
    }

    #[test]
    fn pandoc_export_formats_are_fixed() {
        assert_eq!(pandoc_export_format("mediawiki"), Some(("mediawiki", "wiki")));
        assert_eq!(pandoc_export_format("odt"), Some(("odt", "odt")));
        assert_eq!(pandoc_export_format("docx"), Some(("docx", "docx")));
        assert_eq!(pandoc_export_format("epub"), Some(("epub3", "epub")));
        assert_eq!(pandoc_export_format("latex"), Some(("latex", "tex")));
        assert_eq!(pandoc_export_format("html"), None);
    }

    #[test]
    #[ignore = "requires installed Chrome or Edge; run explicitly for PDF acceptance"]
    fn pdf_export_creates_a_valid_document_in_unicode_paths() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("草稿 中文 # 1.pdf");
        std::fs::write(&path, "original").unwrap();
        let html = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><style>@page{size:A4;margin:15mm}</style></head><body><h1>当前草稿</h1><p>公式、表格与图片的打印页面</p><img alt=\"验收\" src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=\"></body></html>";
        super::export_html_to_pdf(html.into(), path.to_string_lossy().into()).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert!(bytes.starts_with(b"%PDF-"));
        assert!(bytes.len() > 1000);
        assert!(super::export_html_to_pdf(html.into(), directory.path().join("未创建/草稿.pdf").to_string_lossy().into()).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }

    #[test]
    #[ignore = "requires installed Pandoc; run explicitly for export acceptance"]
    fn pandoc_exports_preserve_equations_notes_and_links() {
        let directory = tempfile::tempdir().unwrap();
        let source = "# 导出验收\n\n公式 $x^2+\\frac{a}{b}$，以及[链接](https://example.com)[^n]。\n\n[^n]: 真实脚注\n\n| A | B |\n| --- | --- |\n| **粗体** | $y^2$ |\n";
        for format in ["docx", "epub", "latex"] {
            let (_, extension) = pandoc_export_format(format).unwrap();
            let path = directory.path().join(format!("中文导出.{extension}"));
            super::pandoc_export_document(source.into(), path.to_string_lossy().into(), format.into(), None, Some("body{color:#234}".into()), None, Some(2), Some("导出验收".into())).unwrap();
            assert!(path.metadata().unwrap().len() > 200);
            let output = super::pandoc_command().arg(&path).args(["--to", "json"]).output().unwrap();
            assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
            let ast = String::from_utf8(output.stdout).unwrap();
            assert!(ast.contains("\"Math\""), "{format} lost equations");
            assert!(ast.contains("\"Note\""), "{format} lost footnotes");
            assert!(ast.contains("https://example.com"), "{format} lost links");
            assert!(ast.contains("真实脚注"), "{format} lost note content");
        }
        let target = directory.path().join("原文件.docx");
        std::fs::write(&target, "unchanged").unwrap();
        assert!(super::pandoc_export_document(source.into(), target.to_string_lossy().into(), "docx".into(), None, None, Some(directory.path().join("missing.docx").to_string_lossy().into()), None, None).is_err());
        assert_eq!(std::fs::read_to_string(target).unwrap(), "unchanged");
        let image_source = "# 图表\n\n![图](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=)";
        let image_docx = directory.path().join("含图片.docx");
        let reference = directory.path().join("中文导出.docx");
        super::pandoc_export_document(image_source.into(), image_docx.to_string_lossy().into(), "docx".into(), None, None, Some(reference.to_string_lossy().into()), None, None).unwrap();
        let output = super::pandoc_command().arg(&image_docx).args(["--to", "json"]).output().unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        assert!(String::from_utf8_lossy(&output.stdout).contains("\"Image\""), "DOCX lost its image while using a reference template");
        let output_directory = directory.path().join("输出 含中文");
        std::fs::create_dir(&output_directory).unwrap();
        let latex_path = output_directory.join("图表.tex");
        super::pandoc_export_document(image_source.into(), latex_path.to_string_lossy().into(), "latex".into(), None, None, None, None, None).unwrap();
        let latex = std::fs::read_to_string(&latex_path).unwrap();
        assert!(!latex.contains("data:image"), "{latex}");
        assert!(!latex.contains("C:/") && !latex.contains("C:\\"), "{latex}");
        assert!(latex.contains("图表-assets-"), "{latex}");
        assert!(std::fs::read_dir(output_directory).unwrap().count() >= 2);
    }
}
