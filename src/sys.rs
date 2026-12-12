use crate::Result;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};

static SHUTDOWN_REF: std::sync::OnceLock<&'static AtomicBool> = std::sync::OnceLock::new();

#[cfg(windows)]
pub fn is_pid_alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    if pid == 0 {
        return false;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code);
        CloseHandle(handle);
        ok != 0 && exit_code == STILL_ACTIVE as u32
    }
}

#[cfg(not(windows))]
pub fn is_pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    Command::new("kill")
        .args(["-0", &pid.to_string()])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(windows)]
pub fn terminate_pid(pid: u32) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, TerminateProcess, PROCESS_TERMINATE,
    };
    if pid == 0 {
        return;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if !handle.is_null() {
            let _ = TerminateProcess(handle, 0);
            CloseHandle(handle);
        }
    }
}

#[cfg(not(windows))]
pub fn terminate_pid(pid: u32) {
    if pid == 0 {
        return;
    }
    let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).status();
}

#[cfg(windows)]
pub fn spawn_detached(exe: &Path, args: &[String], cwd: &Path) -> Result<u32> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const DETACHED_PROCESS: u32 = 0x0000_0008;

    let child = Command::new(exe)
        .args(args)
        .current_dir(cwd)
        .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
        .spawn()
        .map_err(|e| format!("Failed spawning {}: {e}", exe.display()))?;
    Ok(child.id())
}

#[cfg(not(windows))]
pub fn spawn_detached(exe: &Path, args: &[String], cwd: &Path) -> Result<u32> {
    let child = Command::new(exe)
        .args(args)
        .current_dir(cwd)
        .spawn()
        .map_err(|e| format!("Failed spawning {}: {e}", exe.display()))?;
    Ok(child.id())
}

#[cfg(windows)]
pub fn trim_working_set() {
    use windows_sys::Win32::System::ProcessStatus::K32EmptyWorkingSet;
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    unsafe {
        let _ = K32EmptyWorkingSet(GetCurrentProcess());
    }
}

#[cfg(not(windows))]
pub fn trim_working_set() {}

#[cfg(windows)]
pub fn process_rss_kb(pid: u32) -> Option<u64> {
    use std::mem::size_of;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
        if h.is_null() {
            return None;
        }
        let mut pmc: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        pmc.cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        let ok = K32GetProcessMemoryInfo(h, &mut pmc, pmc.cb);
        CloseHandle(h);
        if ok != 0 {
            Some((pmc.WorkingSetSize / 1024) as u64)
        } else {
            None
        }
    }
}

#[cfg(not(windows))]
pub fn process_rss_kb(_pid: u32) -> Option<u64> {
    None
}

#[cfg(windows)]
unsafe extern "system" fn ctrl_handler(_ctrl_type: u32) -> i32 {
    if let Some(flag) = SHUTDOWN_REF.get() {
        flag.store(true, Ordering::SeqCst);
    }
    1
}

pub fn register_shutdown_flag(flag: &'static AtomicBool) {
    let _ = SHUTDOWN_REF.set(flag);
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Console::SetConsoleCtrlHandler;
        let _ = SetConsoleCtrlHandler(Some(ctrl_handler), 1);
    }
}
