//! While an overlay is up, LuxShot and its WebView2 processes (the page, the compositor, the GPU process)
//! run above normal priority, on the processor and on the video card, so marking up stays instant when a
//! game or a render keeps both busy (owner 2026-11-29: «рисовалось моментально, вне зависимости от того,
//! насколько загружена видеокарта или процессор»). When the overlays go, every process gets back the
//! priority it had.

use std::sync::Mutex;

/// The processes raised now: pid, the CPU priority class and the video card's priority each had.
static RAISED: Mutex<Vec<(u32, u32, i32)>> = Mutex::new(Vec::new());

/// LuxShot and every process it started (WebView2 starts its browser, which starts the rest).
#[cfg(windows)]
fn family() -> Vec<u32> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    let mut procs: Vec<(u32, u32, String)> = Vec::new();
    // SAFETY: a process snapshot read into a local entry and closed.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return vec![std::process::id()] };
        let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                let n = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                procs.push((e.th32ProcessID, e.th32ParentProcessID, String::from_utf16_lossy(&e.szExeFile[..n])));
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    webview_family(std::process::id(), &procs)
}

/// `root` and the WebView2 processes below it: down only through children named msedgewebview2.exe. A program
/// started from here (a game from the shelf, the core, the hub, FFmpeg) and everything under it is left alone,
/// and so are other programs' WebView2 processes (Teams, Outlook, widgets).
pub fn webview_family(root: u32, procs: &[(u32, u32, String)]) -> Vec<u32> {
    let mut out = vec![root];
    let mut i = 0;
    while i < out.len() {
        let p = out[i];
        for (pid, parent, name) in procs {
            if *parent == p && *pid != p && name.eq_ignore_ascii_case("msedgewebview2.exe") && !out.contains(pid) {
                out.push(*pid);
            }
        }
        i += 1;
    }
    out
}

/// An export of gdi32 (d3dkmthk.h), found once.
#[cfg(windows)]
fn gdi32(name: windows::core::PCSTR) -> Option<unsafe extern "system" fn() -> isize> {
    use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
    use windows::core::w;
    // SAFETY: gdi32 is a system library, loaded for the life of the process.
    unsafe {
        let module = GetModuleHandleW(w!("gdi32.dll")).or_else(|_| LoadLibraryW(w!("gdi32.dll"))).ok()?;
        GetProcAddress(module, name)
    }
}

/// `D3DKMTSetProcessSchedulingPriorityClass`: the video card's scheduling priority of a process.
#[cfg(windows)]
fn set_gpu_priority(process: windows::Win32::Foundation::HANDLE, class: i32) -> bool {
    type SetPriority = unsafe extern "system" fn(windows::Win32::Foundation::HANDLE, i32) -> i32;
    let Some(f) = gdi32(windows::core::s!("D3DKMTSetProcessSchedulingPriorityClass")) else { return false };
    // SAFETY: the export has this signature and takes a live process handle.
    unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, SetPriority>(f)(process, class) >= 0 }
}

/// `D3DKMTGetProcessSchedulingPriorityClass`: the priority a process has now (normal when unknown).
#[cfg(windows)]
fn gpu_priority(process: windows::Win32::Foundation::HANDLE) -> i32 {
    type GetPriority = unsafe extern "system" fn(windows::Win32::Foundation::HANDLE, *mut i32) -> i32;
    let Some(f) = gdi32(windows::core::s!("D3DKMTGetProcessSchedulingPriorityClass")) else { return 2 };
    let mut class = 2;
    // SAFETY: the export has this signature; `class` is a local out-value.
    let ok = unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, GetPriority>(f)(process, &mut class) >= 0 };
    if ok { class } else { 2 }
}

/// The overlays are up: LuxShot's family goes above normal (CPU and GPU). Twice in a row does nothing more.
#[cfg(windows)]
pub fn raise() {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{ABOVE_NORMAL_PRIORITY_CLASS, GetPriorityClass, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, SetPriorityClass};
    let Ok(mut raised) = RAISED.lock() else { return };
    if !raised.is_empty() {
        return;
    }
    let mut gpu = 0;
    for pid in family() {
        // SAFETY: our own processes, opened with the two rights needed and closed.
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { continue };
            let old = GetPriorityClass(h);
            let old_gpu = gpu_priority(h);
            let cpu_ok = old != 0 && SetPriorityClass(h, ABOVE_NORMAL_PRIORITY_CLASS).is_ok();
            // D3DKMT_SCHEDULINGPRIORITYCLASS_ABOVE_NORMAL, never lower than it was
            let gpu_ok = old_gpu < 3 && set_gpu_priority(h, 3);
            gpu += usize::from(gpu_ok);
            if cpu_ok || gpu_ok {
                raised.push((pid, if cpu_ok { old } else { 0 }, if gpu_ok { old_gpu } else { -1 }));
            }
            let _ = CloseHandle(h);
        }
    }
    log::info!("overlay up: {} processes above normal (video card: {gpu})", raised.len());
}

/// The overlays are gone: each process back to its own priority.
#[cfg(windows)]
pub fn lower() {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_CREATION_FLAGS, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, SetPriorityClass};
    let Ok(mut raised) = RAISED.lock() else { return };
    for (pid, old, old_gpu) in raised.drain(..) {
        // SAFETY: as in `raise`.
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { continue };
            // exactly what each had, not «normal»
            if old != 0 {
                let _ = SetPriorityClass(h, PROCESS_CREATION_FLAGS(old));
            }
            if old_gpu >= 0 {
                set_gpu_priority(h, old_gpu);
            }
            let _ = CloseHandle(h);
        }
    }
}

#[cfg(not(windows))]
pub fn raise() {}

#[cfg(not(windows))]
pub fn lower() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_webview2_is_raised() {
        let p = |pid: u32, parent: u32, name: &str| (pid, parent, name.to_owned());
        let procs = [
            p(10, 1, "app.exe"),
            // our WebView2: the browser and its GPU process and page
            p(11, 10, "msedgewebview2.exe"),
            p(12, 11, "msedgewebview2.exe"),
            p(13, 11, "MSEdgeWebView2.exe"),
            // a game started from here, and a WebView2 of its own
            p(14, 10, "game.exe"),
            p(15, 14, "msedgewebview2.exe"),
            // the core and its child
            p(16, 10, "python.exe"),
            p(17, 16, "msedgewebview2.exe"),
            // someone else's WebView2 (Teams)
            p(20, 1, "ms-teams.exe"),
            p(21, 20, "msedgewebview2.exe"),
        ];
        let mut f = webview_family(10, &procs);
        f.sort();
        assert_eq!(f, vec![10, 11, 12, 13]);
        assert_eq!(webview_family(99, &procs), vec![99]);
    }

    #[cfg(windows)]
    #[test]
    fn raised_and_back() {
        use windows::Win32::System::Threading::{ABOVE_NORMAL_PRIORITY_CLASS, GetCurrentProcess, GetPriorityClass};
        let _turn = crate::testing::serial();
        // SAFETY: the pseudo handle of this process.
        let before = unsafe { GetPriorityClass(GetCurrentProcess()) };
        raise();
        raise();
        // SAFETY: as above.
        assert_eq!(unsafe { GetPriorityClass(GetCurrentProcess()) }, ABOVE_NORMAL_PRIORITY_CLASS.0, "this process is raised");
        lower();
        // SAFETY: as above.
        assert_eq!(unsafe { GetPriorityClass(GetCurrentProcess()) }, before, "and back to what it was");
        lower();
    }

    #[cfg(windows)]
    #[test]
    fn the_video_card_takes_the_priority() {
        use windows::Win32::System::Threading::GetCurrentProcess;
        // SAFETY: the pseudo handle of this process.
        let h = unsafe { GetCurrentProcess() };
        // above normal is allowed without administrator rights, and read back; then back to what it was
        let before = gpu_priority(h);
        assert!(set_gpu_priority(h, 3), "D3DKMTSetProcessSchedulingPriorityClass above normal");
        assert_eq!(gpu_priority(h), 3);
        assert!(set_gpu_priority(h, before));
        assert_eq!(gpu_priority(h), before);
    }
}
