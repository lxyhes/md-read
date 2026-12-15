use serde::Deserialize;
use tauri::{Emitter, Manager, WebviewBuilder, WebviewUrl};

const LABEL: &str = "link-preview";
const WEB_LABEL_PREFIX: &str = "web-preview-";
const AI_LABEL_PREFIX: &str = "ai-preview-";
static AI_SESSIONS: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn park_preview(view: &tauri::Webview) -> tauri::Result<()> {
    // Keep a retained child outside the visible window even if the platform shows it again.
    let hidden = view.hide();
    let parked = view.set_bounds(tauri::Rect {
        position: tauri::LogicalPosition::new(-1.0, -1.0).into(),
        size: tauri::LogicalSize::new(1.0, 1.0).into(),
    });
    hidden.or(parked)
}

fn web_tab_id(session: &str) -> Option<u32> {
    let id = session.strip_prefix("web-")?.parse::<u32>().ok()?;
    (id > 0 && session == format!("web-{id}")).then_some(id)
}

#[derive(Deserialize)]
pub struct Bounds { x: f64, y: f64, width: f64, height: f64 }

impl Bounds {
    fn rect(&self) -> Result<tauri::Rect, String> {
        if [self.x, self.y, self.width, self.height].iter().any(|v| !v.is_finite())
            || self.x < 0.0 || self.y < 0.0 || self.width <= 0.0 || self.height <= 0.0 {
            return Err("网页预览区域无效".into());
        }
        Ok(tauri::Rect {
            position: tauri::LogicalPosition::new(self.x, self.y).into(),
            size: tauri::LogicalSize::new(self.width, self.height).into(),
        })
    }
}

fn validate_preview_url(url: &tauri::Url, ai: bool) -> Result<(), &'static str> {
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err("预览仅支持不含账号密码的 http、https 网页");
    }
    if matches!(url.host_str(), Some("tauri.localhost" | "ipc.localhost" | "asset.localhost")) {
        return Err("不能在网页预览中打开应用内部地址");
    }
    if ai && url.scheme() != "https" {
        return Err("AI 网页及登录跳转仅支持 HTTPS");
    }
    Ok(())
}

fn preview_url(value: &str, ai: bool) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(value.trim()).map_err(|_| "网页地址无效")?;
    validate_preview_url(&url, ai)?;
    Ok(url)
}

fn ai_draft_origin(session: &str) -> Option<&'static str> {
    match session {
        "deepseek" => Some("https://chat.deepseek.com"),
        "qwen" => Some("https://chat.qwen.ai"),
        "kimi" => Some("https://www.kimi.com"),
        "doubao" => Some("https://www.doubao.com"),
        "yuanbao" => Some("https://yuanbao.tencent.com"),
        "zhipu" => Some("https://chatglm.cn"),
        "zhida" => Some("https://zhida.zhihu.com"),
        "mimo" => Some("https://aistudio.xiaomimimo.com"),
        "longcat" => Some("https://longcat.chat"),
        "chatgpt" => Some("https://chatgpt.com"),
        "claude" => Some("https://claude.ai"),
        "gemini" => Some("https://gemini.google.com"),
        "perplex" => Some("https://www.perplexity.ai"),
        _ => None,
    }
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn ai_session_root(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_local_data_dir().map(|path| path.join("ai-web-sessions"))
        .map_err(|error| error.to_string())
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn is_directory_link(metadata: &std::fs::Metadata) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        return metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0;
    }
    #[cfg(target_os = "linux")]
    metadata.file_type().is_symlink()
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn manage_ai_directory(root: &std::path::Path, session: &str, clear: bool) -> std::io::Result<u64> {
    use std::{fs, io};
    use io::ErrorKind::NotFound;

    if ai_draft_origin(session).is_none() {
        return Err(io::Error::other("未知 AI 会话"));
    }
    let mut resolved = None;
    for directory in [root.to_path_buf(), root.join(session)] {
        let metadata = match fs::symlink_metadata(&directory) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == NotFound => return Ok(0),
            Err(error) => return Err(error),
        };
        if !metadata.is_dir() || is_directory_link(&metadata) {
            return Err(io::Error::other("AI 会话目录指向其他位置"));
        }
        let verified = directory.canonicalize()?;
        if resolved.as_ref().is_some_and(|parent: &std::path::PathBuf| verified != parent.join(session)) {
            return Err(io::Error::other("AI 会话目录超出应用存储范围"));
        }
        resolved = Some(verified);
    }
    let directory = resolved.expect("verified AI session directory");
    if clear {
        fs::remove_dir_all(directory)?;
        return Ok(0);
    }
    let mut bytes = 0_u64;
    let mut folders = vec![directory];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder)? {
            let path = entry?.path();
            let metadata = match fs::symlink_metadata(&path) {
                Ok(metadata) => metadata,
                Err(error) if error.kind() == NotFound => continue,
                Err(error) => return Err(error),
            };
            if is_directory_link(&metadata) {
                continue;
            }
            if metadata.is_dir() {
                folders.push(path);
            } else if metadata.is_file() {
                bytes = bytes.saturating_add(metadata.len());
            }
        }
    }
    Ok(bytes)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiWebStorage {
    bytes: u64,
    in_use: bool,
}

#[tauri::command]
pub async fn ai_web_storage(app: tauri::AppHandle, webview: tauri::Webview, session: String, clear: bool) -> Result<Option<AiWebStorage>, String> {
    if webview.label() != "main" || ai_draft_origin(&session).is_none() {
        return Err("仅阅读器可管理内置 AI 网页数据".into());
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let root = ai_session_root(&app)?;
        tauri::async_runtime::spawn_blocking(move || {
            let _guard = if clear { Some(AI_SESSIONS.lock().map_err(|error| error.to_string())?) } else { None };
            let in_use = app.get_webview(&format!("{AI_LABEL_PREFIX}{session}")).is_some();
            if clear && in_use {
                return Err("该网页会话仍在运行。请重启墨阅后，先清理，再打开此 AI 网页。".into());
            }
            let bytes = manage_ai_directory(&root, &session, clear).map_err(|error| format!("无法处理 AI 网页数据：{error}"))?;
            Ok(Some(AiWebStorage { bytes, in_use }))
        }).await.map_err(|error| error.to_string())?
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (app, clear);
        Ok(None)
    }
}

#[tauri::command]
pub async fn web_preview(app: tauri::AppHandle, webview: tauri::Webview, action: String, url: Option<String>, bounds: Option<Bounds>, session: String, zoom: Option<f64>, draft: Option<String>) -> Result<Option<String>, String> {
    // Remote pages must never be able to control the reader or create other webviews.
    if webview.label() != "main" { return Err("仅阅读器可控制网页预览".into()); }
    let ai = ai_draft_origin(&session).is_some();
    let label = match session.as_str() {
        "" => LABEL.to_owned(),
        session if ai => format!("{AI_LABEL_PREFIX}{session}"),
        session if web_tab_id(session).is_some() => format!("{WEB_LABEL_PREFIX}{session}"),
        _ => return Err("未知网页会话".into()),
    };
    let operation = match action.as_str() {
        "open" | "resume" | "close" | "park" | "hide-all" | "reload" | "back" | "forward" |
        "zoom" | "resize" | "fill-draft" | "address" => action.as_str(),
        _ => return Err("未知网页预览操作".into()),
    };
    let trace = format!("webview {label} {operation}");
    if !matches!(operation, "resize" | "fill-draft" | "address") {
        crate::diagnostics::record(&trace);
    }
    let outcome = async {
    let result = match operation {
        "fill-draft" => {
            let origin = ai_draft_origin(&session).ok_or("仅支持内置 AI 网页")?;
            let text = draft.filter(|text| !text.trim().is_empty()).ok_or("缺少选中文字")?;
            let Some(view) = app.get_webview(&label) else { return Ok(Some("waiting".into())); };
            if !view.url().is_ok_and(|url| url.origin().ascii_serialization() == origin) {
                return Ok(Some("waiting".into()));
            }
            // Pass the selection as data and check the live origin again in case navigation raced with eval.
            let script = format!("({})({origin:?}, {})", include_str!("ai_web_draft.js"),
                serde_json::to_string(&text).map_err(|error| error.to_string())?);
            let (sender, mut receiver) = tauri::async_runtime::channel(1);
            view.eval_with_callback(script, move |value| {
                let _ = sender.try_send(serde_json::from_str::<String>(&value).ok());
            }).map_err(|error| error.to_string())?;
            return Ok(receiver.recv().await.flatten());
        }
        "address" => {
            let url = app.get_webview(&label).ok_or("网页预览未打开")?.url().map_err(|error| error.to_string())?;
            validate_preview_url(&url, ai)?;
            return Ok(Some(url.into()));
        }
        "park" => app.get_webview(&label).as_ref().map(park_preview).unwrap_or(Ok(())),
        "close" => app.get_webview(&label).map(|child| {
            let parked = park_preview(&child);
            if ai { parked } else { child.close() }
        }).unwrap_or(Ok(())),
        "hide-all" => {
            let mut result = Ok(());
            for child in webview.window().webviews() {
                if child.label() == LABEL || child.label().starts_with(AI_LABEL_PREFIX) || child.label().starts_with(WEB_LABEL_PREFIX) {
                    result = park_preview(&child).and(result);
                }
            }
            result
        }
        "resize" => {
            let rect = bounds.ok_or("缺少网页预览区域")?.rect()?;
            app.get_webview(&label).map(|view| view.set_bounds(rect)).unwrap_or(Ok(()))
        }
        "back" | "forward" | "reload" => {
            let view = app.get_webview(&label).ok_or("网页预览未打开")?;
            let script = match action.as_str() {
                "back" => "history.back()",
                "forward" => "history.forward()",
                _ => "location.reload()",
            };
            view.eval(script)
        }
        "zoom" => {
            let scale = zoom.filter(|scale| (0.6..=1.5).contains(scale)).ok_or("网页缩放比例无效")?;
            app.get_webview(&label).ok_or("网页预览未打开")?.set_zoom(scale)
        }
        "open" | "resume" => {
            let target = preview_url(url.as_deref().ok_or("缺少网页地址")?, ai)?;
            let rect = bounds.ok_or("缺少网页预览区域")?.rect()?;
            let _guard = if ai { Some(AI_SESSIONS.lock().map_err(|error| error.to_string())?) } else { None };
            if let Some(view) = app.get_webview(&label) {
                view.set_bounds(rect).map_err(|error| error.to_string())?;
                if action == "resume" && !session.is_empty() {
                    if let Ok(url) = view.url() {
                        let _ = app.emit_to("main", "web-preview-update", serde_json::json!({
                            "session": session, "url": url.as_str(), "loading": false
                        }));
                    }
                    view.show()
                } else {
                    view.navigate(target).and_then(|()| view.show())
                }
            } else {
                let title_app = app.clone();
                let load_app = app.clone();
                let popup_app = app.clone();
                let title_session = session.clone();
                let load_session = session.clone();
                let builder = WebviewBuilder::new(label, WebviewUrl::External(target))
                    .incognito(false)
                    .devtools(false)
                    .general_autofill_enabled(false);
                #[cfg(any(target_os = "windows", target_os = "linux"))]
                let builder = if ai {
                    let directory = ai_session_root(&app)?.join(&session);
                    #[cfg(target_os = "linux")]
                    {
                        use std::os::unix::fs::DirBuilderExt;
                        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(&directory)
                            .map_err(|error| format!("无法创建 AI 会话目录：{error}"))?;
                    }
                    builder.data_directory(directory)
                } else {
                    builder
                };
                #[cfg(target_os = "macos")]
                let builder = if ai {
                    // WKWebView uses a stable per-service data store on macOS 14 and later.
                    let mut identifier = *b"moyue-ai\0\0\0\0\0\0\0\0";
                    identifier[8..8 + session.len()].copy_from_slice(session.as_bytes());
                    builder.data_store_identifier(identifier)
                } else {
                    builder
                };
                let builder = builder
                    .on_navigation(move |url| validate_preview_url(url, ai).is_ok())
                    .on_document_title_changed(move |_, title| {
                        let _ = title_app.emit_to("main", "web-preview-update", serde_json::json!({"session": title_session, "title": title}));
                    })
                    .on_page_load(move |_, payload| {
                        let loading = matches!(payload.event(), tauri::webview::PageLoadEvent::Started);
                        let _ = load_app.emit_to("main", "web-preview-update", serde_json::json!({"session": load_session, "url": payload.url().as_str(), "loading": loading}));
                    })
                    .on_new_window(move |url, _| {
                        if validate_preview_url(&url, ai).is_ok() {
                            let _ = popup_app.emit_to("main", "web-preview-popup", serde_json::json!({"session": session, "url": url.as_str()}));
                        }
                        tauri::webview::NewWindowResponse::Deny
                    });
                app.get_window("main").ok_or("阅读器窗口未打开")?
                    .add_child(builder, rect.position, rect.size).map(|_| ())
            }
        }
        _ => return Err("未知网页预览操作".into()),
    };
    result.map(|()| None).map_err(|error| format!("网页预览失败：{error}"))
    }.await;
    if outcome.is_err() {
        crate::diagnostics::record(&format!("{trace} failed"));
    }
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_canonical_browser_tab_ids() {
        assert_eq!(web_tab_id("web-42"), Some(42));
        for invalid in ["", "claude", "web-0", "web-01", "web-+1", "web-../1", "web-4294967296"] {
            assert_eq!(web_tab_id(invalid), None);
        }
    }
    #[test]
    fn preserves_video_timestamps_and_rejects_privileged_schemes() {
        let url = "https://b.quark.cn/apps/course?debug=0&fid=example#?seek_t=3778";
        assert_eq!(preview_url(url, false).unwrap().as_str(), url);
        for invalid in ["file:///C:/secret.txt", "javascript:alert(1)", "tauri://localhost", "https://user:pass@example.com/",
            "http://tauri.localhost", "https://asset.localhost/document.md", "http://ipc.localhost/"] {
            assert!(preview_url(invalid, false).is_err());
        }
    }
    #[test]
    fn keeps_ai_login_on_https_without_blocking_external_login_providers() {
        assert!(preview_url("https://chat.deepseek.com/", true).is_ok());
        assert!(preview_url("https://accounts.google.com/", true).is_ok());
        assert!(preview_url("http://chat.deepseek.com/", true).is_err());
        assert!(preview_url("http://localhost:3000/", false).is_ok());
    }
    #[test]
    fn validates_native_view_bounds() {
        assert!(Bounds { x: 600.0, y: 90.0, width: 600.0, height: 720.0 }.rect().is_ok());
        assert!(Bounds { x: 0.0, y: 0.0, width: f64::NAN, height: 1.0 }.rect().is_err());
        assert!(Bounds { x: 0.0, y: 0.0, width: 0.0, height: 1.0 }.rect().is_err());
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    #[test]
    fn clearing_one_ai_profile_preserves_other_profiles_and_app_data() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("ai-web-sessions");
        for session in ["deepseek", "kimi"] {
            let data = root.join(session).join("nested");
            std::fs::create_dir_all(&data).unwrap();
            std::fs::write(data.join("test"), b"test").unwrap();
        }
        let database = temp.path().join("moyue.db");
        std::fs::write(&database, b"keep").unwrap();
        assert_eq!(manage_ai_directory(&root, "deepseek", false).unwrap(), 4);
        assert!(manage_ai_directory(&root, "../moyue.db", true).is_err());
        assert_eq!(manage_ai_directory(&root, "deepseek", true).unwrap(), 0);
        assert_eq!(manage_ai_directory(&root, "deepseek", true).unwrap(), 0);
        assert!(!root.join("deepseek").exists());
        assert_eq!(manage_ai_directory(&root, "kimi", false).unwrap(), 4);
        assert_eq!(std::fs::read(database).unwrap(), b"keep");
    }
}
