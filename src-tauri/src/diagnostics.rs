use std::{fs, io::Write, path::{Path, PathBuf}, sync::OnceLock};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

static LOG: OnceLock<PathBuf> = OnceLock::new();

#[cfg(windows)]
mod dump;

fn append(path: &Path, pid: u32, event: &str) -> std::io::Result<()> {
    let now = OffsetDateTime::now_utc().format(&Rfc3339).unwrap_or_default();
    let line = format!("{now} pid={pid} {event}\n");
    fs::OpenOptions::new().create(true).append(true).open(path)?.write_all(line.as_bytes())
}

pub(crate) fn record(event: &str) {
    if let Some(path) = LOG.get() {
        let _ = append(path, std::process::id(), event);
    }
}

#[cfg(windows)]
fn directory() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("com.moyue.reader").join("logs"))
}

pub(crate) fn install(_app: &tauri::App) {
    #[cfg(windows)]
    let dir = directory();
    #[cfg(not(windows))]
    let dir = tauri::Manager::path(_app).app_log_dir().ok();
    let Some(dir) = dir else { return };
    if fs::create_dir_all(&dir).is_err() { return }
    let path = dir.join("reader.log");
    if fs::metadata(&path).is_ok_and(|m| m.len() >= 2 * 1024 * 1024) {
        let _ = fs::rename(&path, dir.join("reader.previous.log"));
    }
    if LOG.set(path).is_err() { return }
    record(concat!("started version=", env!("CARGO_PKG_VERSION")));
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(loc) = info.location() {
            let file = loc.file().rsplit(['/', '\\']).next().unwrap_or("unknown");
            record(&format!("rust panic {file}:{}:{}", loc.line(), loc.column()));
        } else {
            record("rust panic");
        }
        previous(info);
    }));
    #[cfg(windows)]
    {
        use std::{os::windows::process::CommandExt, process::{Command, Stdio}};
        use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;
        let result = std::env::current_exe().and_then(|exe| Command::new(exe)
            .arg("--monitor-reader-exit").arg(std::process::id().to_string())
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW).spawn());
        if result.is_err() { record("exit monitor spawn failed"); }
    }
}

#[cfg(windows)]
pub fn run_monitor() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new("--monitor-reader-exit")) { return false }
    let Some(pid) = args.next().and_then(|s| s.to_str()?.parse::<u32>().ok()) else { return true };
    let Some(dir) = directory() else { return true };
    let path = dir.join("reader.log");
    if !dump::is_reader_parent(pid) { return true }
    match dump::monitor(pid, &path).or_else(|error| {
        let _ = append(&path, pid, &format!("dump monitor unavailable: {error}; exit codes only"));
        wait_for_exit(pid).ok_or(error)
    }).ok() {
        Some(code) => {
            let status = if code == 0 { "normal" } else { "abnormal" };
            let _ = append(&path, pid, &format!("{status} exit code=0x{code:08X}"));
        }
        None => { let _ = append(&path, pid, "exit monitor failed"); }
    }
    true
}

#[cfg(windows)]
fn wait_for_exit(pid: u32) -> Option<u32> {
    use windows_sys::Win32::{Foundation::{CloseHandle, WAIT_OBJECT_0}, System::Threading::*};
    if pid == std::process::id() { return None }
    // SAFETY: own the process handle until the wait and exit-code query complete.
    unsafe {
        let process = OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return None }
        let mut code = 0;
        let ok = WaitForSingleObject(process, INFINITE) == WAIT_OBJECT_0
            && GetExitCodeProcess(process, &mut code) != 0;
        CloseHandle(process);
        ok.then_some(code)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_prior_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("reader.log");
        append(&path, 123, "started").unwrap();
        append(&path, 123, "webview web-1 reload failed").unwrap();
        let log = fs::read_to_string(path).unwrap();
        assert_eq!(log.lines().count(), 2);
        assert!(log.contains("Z pid=123 started\n"));
        assert!(log.ends_with("pid=123 webview web-1 reload failed\n"));
    }

    #[cfg(windows)]
    #[test]
    fn captures_native_exit_code() {
        let mut child = std::process::Command::new("cmd.exe")
            .args(["/d", "/c", "exit -1073741819"]).spawn().unwrap();
        assert_eq!(wait_for_exit(child.id()), Some(0xc0000005));
        child.wait().unwrap();
    }
}
