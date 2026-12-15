#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(windows)]
    if moyue_reader_lib::diagnostics::run_monitor() {
        return;
    }
    #[cfg(target_os = "windows")]
    if let Some(status) = moyue_reader_lib::run_clipboard_child() {
        std::process::exit(status);
    }
    #[cfg(target_os = "windows")]
    if let Some(status) = moyue_reader_lib::run_picker_child() {
        std::process::exit(status);
    }
    moyue_reader_lib::run();
}
