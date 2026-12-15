use super::{read_clipboard_snapshot_inner, ClipboardSnapshot};
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::process::{Command, Output};
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

const FLAG: &str = "--moyue-clipboard-snapshot";

// Run before Tauri single-instance setup. Keep clipboard data in the pipe only.
pub fn run_clipboard_child() -> Option<i32> {
    if std::env::args_os().nth(1)? != FLAG {
        return None;
    }
    let Ok(snapshot) = read_clipboard_snapshot_inner() else {
        return Some(0);
    };
    Some(if write_snapshot(snapshot, std::io::stdout().lock()).is_ok() { 0 } else { 1 })
}

fn write_snapshot(mut snapshot: ClipboardSnapshot, mut out: impl Write) -> std::io::Result<()> {
    // Send PNG bytes directly instead of expanding each byte into JSON.
    let bytes = snapshot.bytes.take().unwrap_or_default();
    serde_json::to_writer(&mut out, &snapshot)?;
    out.write_all(b"\n")?;
    out.write_all(&bytes)?;
    out.flush()
}

pub fn read() -> Result<Option<ClipboardSnapshot>, String> {
    let output = Command::new(std::env::current_exe().map_err(|e| e.to_string())?)
        .arg(FLAG)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("无法启动剪贴板读取进程：{e}"))?;
    decode(output)
}

fn decode(output: Output) -> Result<Option<ClipboardSnapshot>, String> {
    if !output.status.success() {
        // Discard even complete-looking output if the worker crashed on shutdown.
        eprintln!("剪贴板读取进程异常退出：{}", output.status);
        return Ok(None);
    }
    if output.stdout.is_empty() {
        return Ok(None);
    }
    let mut parts = output.stdout.splitn(2, |b| *b == b'\n');
    let mut snapshot: ClipboardSnapshot = serde_json::from_slice(parts.next().unwrap())
        .map_err(|_| "剪贴板数据格式错误")?;
    let bytes = parts.next().ok_or("剪贴板数据不完整")?;
    if snapshot.kind == "image" {
        snapshot.bytes = Some(bytes.to_vec());
    }
    Ok(Some(snapshot))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::process::ExitStatusExt;
    use std::process::ExitStatus;

    fn result(code: u32, stdout: Vec<u8>) -> Output {
        Output { status: ExitStatus::from_raw(code), stdout, stderr: vec![] }
    }

    #[test]
    fn ignores_heap_corruption_and_accepts_next_snapshot() {
        let mut data = vec![];
        let snapshot = ClipboardSnapshot {
            kind: "text".into(), signature: "test".into(), text: Some("墨\n阅".into()),
            html: Some("<b>墨阅</b>".into()), bytes: None, mime: None,
        };
        write_snapshot(snapshot, &mut data).unwrap();
        assert!(decode(result(0xc0000374, data.clone())).unwrap().is_none());
        let next = decode(result(0, data)).unwrap().unwrap();
        assert_eq!(next.text.as_deref(), Some("墨\n阅"));
        assert_eq!(next.html.as_deref(), Some("<b>墨阅</b>"));
    }

    #[test]
    fn preserves_binary_data() {
        let mut data = vec![];
        let snapshot = ClipboardSnapshot {
            kind: "image".into(), signature: "image".into(), text: None,
            html: None, bytes: Some(vec![0, 10, 255]), mime: Some("image/png".into()),
        };
        write_snapshot(snapshot, &mut data).unwrap();
        assert_eq!(decode(result(0, data)).unwrap().unwrap().bytes, Some(vec![0, 10, 255]));
    }
}
