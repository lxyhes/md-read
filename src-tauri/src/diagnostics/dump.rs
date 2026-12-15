use super::append;
use std::{
    fs, io, mem, ptr,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::Path,
};
use windows_sys::Win32::{
    Foundation::*,
    System::{Diagnostics::{Debug::*, ToolHelp::*}, Threading::*},
};

// The command line alone must never select a process to debug.
pub(super) fn is_reader_parent(pid: u32) -> bool {
    // SAFETY: the snapshot is owned by this function and the buffers live through each call.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE { return false }
        let snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut entry: PROCESSENTRY32W = mem::zeroed();
        entry.dwSize = mem::size_of_val(&entry) as u32;
        let mut ok = Process32FirstW(snapshot.as_raw_handle(), &mut entry);
        while ok != 0 {
            if entry.th32ProcessID == std::process::id() {
                if entry.th32ParentProcessID != pid { return false }
                let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if process.is_null() { return false }
                let process = OwnedHandle::from_raw_handle(process);
                let mut path = vec![0u16; 32768];
                let mut len = path.len() as u32;
                use std::os::windows::ffi::OsStrExt;
                return QueryFullProcessImageNameW(process.as_raw_handle(), 0, path.as_mut_ptr(), &mut len) != 0
                    && std::env::current_exe().is_ok_and(|exe| exe.as_os_str().encode_wide().eq(path[..len as usize].iter().copied()));
            }
            ok = Process32NextW(snapshot.as_raw_handle(), &mut entry);
        }
        false
    }
}

pub(super) fn monitor(pid: u32, log: &Path) -> io::Result<u32> {
    // SAFETY: a single thread owns this debug session. Windows closes debug-event
    // thread/process handles on continuation of the exit event. File handles are ours.
    unsafe {
        if DebugActiveProcess(pid) == 0 { return Err(io::Error::last_os_error()) }
        let result = event_loop(pid, log);
        if result.is_err() { DebugActiveProcessStop(pid); }
        result
    }
}

unsafe fn event_loop(pid: u32, log: &Path) -> io::Result<u32> {
    if DebugSetProcessKillOnExit(0) == 0 { return Err(io::Error::last_os_error()) }
    let mut process = ptr::null_mut();
    let mut initial_break = true;
    loop {
        let mut event: DEBUG_EVENT = mem::zeroed();
        if WaitForDebugEventEx(&mut event, INFINITE) == 0 { return Err(io::Error::last_os_error()) }
        let tid = event.dwThreadId;
        let mut status = DBG_CONTINUE;
        let mut exit = None;
        match event.dwDebugEventCode {
            CREATE_PROCESS_DEBUG_EVENT => {
                let info = event.u.CreateProcessInfo;
                process = info.hProcess;
                if !info.hFile.is_null() { CloseHandle(info.hFile); }
            }
            LOAD_DLL_DEBUG_EVENT => {
                let file = event.u.LoadDll.hFile;
                if !file.is_null() { CloseHandle(file); }
            }
            EXIT_PROCESS_DEBUG_EVENT => exit = Some(event.u.ExitProcess.dwExitCode),
            EXCEPTION_DEBUG_EVENT => {
                let info = event.u.Exception;
                let code = info.ExceptionRecord.ExceptionCode;
                if initial_break && code == EXCEPTION_BREAKPOINT && info.dwFirstChance != 0 {
                    initial_break = false;
                    let _ = append(log, pid, "crash dump monitor ready");
                } else {
                    // Forward handled exceptions unchanged. Only dump on second chance.
                    status = DBG_EXCEPTION_NOT_HANDLED;
                    if info.dwFirstChance == 0 {
                        let _ = append(log, pid, &format!("unhandled exception=0x{code:08X} tid={tid}"));
                        let msg = match save(process, pid, tid, info.ExceptionRecord, log) {
                            Ok(name) => format!("crash dump saved: {name}"),
                            Err(error) => format!("crash dump failed: {error}"),
                        };
                        let _ = append(log, pid, &msg);
                    }
                }
            }
            _ => {}
        }
        if ContinueDebugEvent(pid, tid, status) == 0 { return Err(io::Error::last_os_error()) }
        if let Some(code) = exit { return Ok(code) }
    }
}

// The debug event keeps all reader threads suspended until ContinueDebugEvent.
unsafe fn save(process: HANDLE, pid: u32, tid: u32, mut record: EXCEPTION_RECORD, log: &Path) -> io::Result<String> {
    let thread = OpenThread(THREAD_GET_CONTEXT, 0, tid);
    if thread.is_null() { return Err(io::Error::last_os_error()) }
    let thread = OwnedHandle::from_raw_handle(thread);
    // Win64 requires a 16-byte aligned CONTEXT even when bindings use 8.
    #[repr(align(16))]
    struct Aligned(CONTEXT);
    let mut storage = Aligned(mem::zeroed());
    let context = &mut storage.0;
    #[cfg(target_arch = "x86_64")]
    { context.ContextFlags = CONTEXT_FULL_AMD64; }
    #[cfg(target_arch = "x86")]
    { context.ContextFlags = CONTEXT_FULL_X86; }
    #[cfg(target_arch = "aarch64")]
    { context.ContextFlags = CONTEXT_FULL_ARM64; }
    if GetThreadContext(thread.as_raw_handle(), context) == 0 {
        return Err(io::Error::other(format!("GetThreadContext: {}", io::Error::last_os_error())));
    }
    // The nested record, if present, points into the reader, not the monitor.
    record.ExceptionRecord = ptr::null_mut();
    let mut pointers = EXCEPTION_POINTERS { ExceptionRecord: &mut record, ContextRecord: context };
    let exception = MINIDUMP_EXCEPTION_INFORMATION { ThreadId: tid, ExceptionPointers: &mut pointers, ClientPointers: 0 };
    let dir = log.with_file_name("crashes");
    fs::create_dir_all(&dir)?;
    let now = time::OffsetDateTime::now_utc().unix_timestamp_nanos();
    let name = format!("reader-{now}-{pid}-{:08X}.dmp", record.ExceptionCode);
    let file = tempfile::NamedTempFile::new_in(&dir)?;
    if MiniDumpWriteDump(process, pid, file.as_file().as_raw_handle(), MiniDumpNormal,
        &exception, ptr::null(), ptr::null()) == 0 {
        return Err(io::Error::other(format!("MiniDumpWriteDump: {}", io::Error::last_os_error())));
    }
    file.as_file().sync_all()?;
    file.persist_noclobber(dir.join(&name))?;
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{process::Command, time::Duration};

    fn wait_until(check: impl Fn() -> bool) {
        for _ in 0..200 {
            if check() { return }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("monitor timeout");
    }

    #[test]
    fn captures_fail_fast_stack() {
        let mut child = Command::new(std::env::current_exe().unwrap());
        child.args(["--exact", "diagnostics::dump::tests::captures_fail_fast_stack", "--nocapture"]);
        if let Some(dir) = std::env::var_os("MOYUE_TEST_DUMP_DIR") {
            let log = Path::new(&dir).join("reader.log");
            if let Ok(pid) = std::env::var("MOYUE_TEST_PARENT") {
                let pid = pid.parse().unwrap();
                assert!(is_reader_parent(pid));
                let code = monitor(pid, &log).unwrap();
                append(&log, pid, &format!("exit {code:08X}")).unwrap();
                return;
            }
            let _monitor = child.env("MOYUE_TEST_PARENT", std::process::id().to_string()).spawn().unwrap();
            wait_until(|| fs::read_to_string(&log).unwrap_or_default().contains("monitor ready"));
            // Only this disposable subprocess fails. Bypass in-process exception handlers.
            unsafe { RaiseFailFastException(ptr::null(), ptr::null(), 0) }
            unreachable!();
        }

        let dir = tempfile::tempdir().unwrap();
        let status = child.env("MOYUE_TEST_DUMP_DIR", dir.path()).status().unwrap();
        let log = || fs::read_to_string(dir.path().join("reader.log")).unwrap_or_default();
        assert_eq!(status.code().unwrap() as u32, 0xC0000602, "{}", log());
        wait_until(|| log().contains("exit C0000602"));
        assert!(log().contains("crash dump saved"), "{}", log());
        let path = fs::read_dir(dir.path().join("crashes")).unwrap().next().unwrap().unwrap().path();
        let data = fs::read(path).unwrap();
        assert_eq!(&data[..4], b"MDMP");
        // MINIDUMP_HEADER -> stream directory -> exception and thread list.
        let word = |i: usize| u32::from_le_bytes(data[i..i+4].try_into().unwrap()) as usize;
        let stream = |kind| {
            let entry = (0..word(8)).map(|i| word(12) + 12*i).find(|&i| word(i) == kind).unwrap();
            word(entry + 8)
        };
        let exception = stream(6);
        assert_eq!(word(exception + 8), 0xC0000602);
        assert!(word(exception + 160) > 0);
        let threads = stream(3);
        let thread = (0..word(threads)).map(|i| threads + 4 + i*48)
            .find(|&i| word(i) == word(exception)).unwrap();
        let size = word(thread + 32);
        let offset = word(thread + 36);
        assert!(size > 0 && offset + size <= data.len());
        assert!(data[offset..offset+size].iter().any(|&b| b != 0));
    }
}
