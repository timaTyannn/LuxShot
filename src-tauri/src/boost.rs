//! While an overlay is up, LuxShot and its WebView2 processes (the page, the compositor, the GPU process)
//! run above normal priority, on the processor and on the video card, so marking up stays instant when a
//! game or a render keeps both busy (owner 2026-11-29: «рисовалось моментально, вне зависимости от того,
//! насколько загружена видеокарта или процессор»). When the overlays go, every process gets back the
//! priority it had.

use std::sync::Mutex;

/// The processes raised now: pid and the CPU priority class each had.
static RAISED: Mutex<Vec<(u32, u32)>> = Mutex::new(Vec::new());

/// LuxShot and every process it started (WebView2 starts its browser, which starts the rest).
#[cfg(windows)]
fn family() -> Vec<u32> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    let mut pairs: Vec<(u32, u32)> = Vec::new();
    // SAFETY: a process snapshot read into a local entry and closed.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return vec![std::process::id()] };
        let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                pairs.push((e.th32ProcessID, e.th32ParentProcessID));
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    descendants(std::process::id(), &pairs)
}

/// `root` and everything below it in (pid, parent) pairs.
pub fn descendants(root: u32, pairs: &[(u32, u32)]) -> Vec<u32> {
    let mut out = vec![root];
    let mut i = 0;
    while i < out.len() {
        let p = out[i];
        for &(pid, parent) in pairs {
            if parent == p && pid != p && !out.contains(&pid) {
                out.push(pid);
            }
        }
        i += 1;
    }
    out
}

/// `D3DKMTSetProcessSchedulingPriorityClass` from gdi32: the video card's scheduling priority of a process.
#[cfg(windows)]
fn set_gpu_priority(process: windows::Win32::Foundation::HANDLE, class: i32) -> bool {
    use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
    use windows::core::{s, w};
    type SetPriority = unsafe extern "system" fn(windows::Win32::Foundation::HANDLE, i32) -> i32;
    // SAFETY: gdi32 is a system library; the export has this signature (d3dkmthk.h) and takes a live handle.
    unsafe {
        let module = GetModuleHandleW(w!("gdi32.dll")).or_else(|_| LoadLibraryW(w!("gdi32.dll")));
        let Ok(module) = module else { return false };
        let Some(f) = GetProcAddress(module, s!("D3DKMTSetProcessSchedulingPriorityClass")) else { return false };
        let f: SetPriority = std::mem::transmute(f);
        f(process, class) >= 0
    }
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
            if old != 0 && SetPriorityClass(h, ABOVE_NORMAL_PRIORITY_CLASS).is_ok() {
                raised.push((pid, old));
            }
            // D3DKMT_SCHEDULINGPRIORITYCLASS_ABOVE_NORMAL
            gpu += usize::from(set_gpu_priority(h, 3));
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
    for (pid, old) in raised.drain(..) {
        // SAFETY: as in `raise`.
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { continue };
            let _ = SetPriorityClass(h, PROCESS_CREATION_FLAGS(old));
            // D3DKMT_SCHEDULINGPRIORITYCLASS_NORMAL
            set_gpu_priority(h, 2);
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
    fn the_family_is_everything_below() {
        // 10 ← 11 ← 12, 10 ← 13; 20 is someone else's
        let pairs = [(11, 10), (12, 11), (13, 10), (20, 1), (10, 1)];
        let mut f = descendants(10, &pairs);
        f.sort();
        assert_eq!(f, vec![10, 11, 12, 13]);
        assert_eq!(descendants(99, &pairs), vec![99]);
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
        // above normal is allowed without administrator rights; back to normal
        assert!(set_gpu_priority(h, 3), "D3DKMTSetProcessSchedulingPriorityClass above normal");
        assert!(set_gpu_priority(h, 2));
    }
}
