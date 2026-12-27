//! ConPTY. The shell and all it starts sit in one job object that dies with this program.

use crate::{pump, Frames, Launch};
use std::ffi::{c_void, OsStr};
use std::fs::File;
use std::io;
use std::mem::{size_of, zeroed};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, RawHandle};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Console::{
    ClosePseudoConsole, CreatePseudoConsole, ResizePseudoConsole, SetConsoleCtrlHandler, COORD,
    HPCON,
};
use windows_sys::Win32::System::JobObjects::{
    CreateJobObjectW, JobObjectBasicAccountingInformation, JobObjectExtendedLimitInformation,
    QueryInformationJobObject, SetInformationJobObject, TerminateJobObject,
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows_sys::Win32::System::Pipes::CreatePipe;
use windows_sys::Win32::System::Threading::{
    CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess,
    InitializeProcThreadAttributeList, UpdateProcThreadAttribute, WaitForSingleObject,
    EXTENDED_STARTUPINFO_PRESENT, INFINITE, PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_JOB_LIST,
    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, STARTF_USESTDHANDLES, STARTUPINFOEXW,
};

/// How long programs get to finish after the window closed, as in any Windows terminal.
const GRACE: Duration = Duration::from_millis(1500);

pub fn raw_stdout() -> File {
    // Lives as long as the program, so nothing else owns the handle.
    unsafe { File::from_raw_handle(io::stdout().as_raw_handle()) }
}

/// The console handle, closed exactly once from whichever side ends first.
struct Console(AtomicIsize);

impl Console {
    fn close(&self) {
        let handle = self.0.swap(0, Ordering::SeqCst);
        if handle != 0 {
            unsafe { ClosePseudoConsole(handle as HPCON) }
        }
    }
}

pub struct Terminal {
    console: Arc<Console>,
    job: usize,
    keys: Option<File>,
}

impl Terminal {
    /// `ended` runs once the shell is gone and its exit code is on the way.
    pub fn start(
        launch: &Launch,
        frames: &Frames,
        ended: impl FnOnce() + Send + 'static,
    ) -> io::Result<Self> {
        unsafe {
            // The desktop app starts the room with Ctrl+C switched off, and children inherit that.
            SetConsoleCtrlHandler(None, 0);
            let job = kill_on_close_job()?;
            let (keys_read, keys_write) = pipe()?;
            let (output_read, output_write) = pipe()?;
            let mut handle: HPCON = 0;
            let made = CreatePseudoConsole(
                coord(launch.cols, launch.rows),
                keys_read,
                output_write,
                0,
                &mut handle,
            );
            CloseHandle(keys_read);
            CloseHandle(output_write);
            if made < 0 {
                return Err(io::Error::from_raw_os_error(made & 0xffff));
            }
            let console = Arc::new(Console(AtomicIsize::new(handle as isize)));
            let output = File::from_raw_handle(output_read as RawHandle);
            let keys = File::from_raw_handle(keys_write as RawHandle);
            let process = match spawn(launch, handle, job) {
                Ok(process) => process,
                Err(err) => {
                    drop(output);
                    console.close();
                    return Err(err);
                }
            };
            let _ = frames.send(b's', &process.dwProcessId.to_le_bytes());

            let frames_out = frames.clone();
            let reader = thread::spawn(move || pump(output, &frames_out));
            let (shell, job, frames, ending) = (
                process.hProcess as usize,
                job as usize,
                frames.clone(),
                console.clone(),
            );
            thread::spawn(move || {
                let mut code = 0u32;
                WaitForSingleObject(shell as HANDLE, INFINITE);
                GetExitCodeProcess(shell as HANDLE, &mut code);
                TerminateJobObject(job as HANDLE, 1);
                ending.close();
                let _ = reader.join();
                let _ = frames.send(b'e', &(code as i32).to_le_bytes());
                ended();
            });
            Ok(Self {
                console,
                job,
                keys: Some(keys),
            })
        }
    }

    pub fn keys(&mut self) -> File {
        self.keys.take().expect("taken once")
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        let handle = self.console.0.load(Ordering::SeqCst);
        if handle != 0 {
            unsafe { ResizePseudoConsole(handle as HPCON, coord(cols, rows)) };
        }
    }

    /// Closing the console tells its programs to end. What is still there after the grace time is stopped.
    pub fn close(&self) {
        let console = self.console.clone();
        thread::spawn(move || console.close());
        let until = Instant::now() + GRACE;
        while Instant::now() < until && running(self.job as HANDLE) > 0 {
            thread::sleep(Duration::from_millis(20));
        }
        unsafe { TerminateJobObject(self.job as HANDLE, 1) };
    }
}

fn running(job: HANDLE) -> u32 {
    unsafe {
        let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = zeroed();
        let size = size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32;
        let asked = QueryInformationJobObject(
            job,
            JobObjectBasicAccountingInformation,
            &mut info as *mut _ as *mut c_void,
            size,
            null_mut(),
        );
        if asked == 0 {
            0
        } else {
            info.ActiveProcesses
        }
    }
}

fn coord(cols: u16, rows: u16) -> COORD {
    COORD {
        X: cols as i16,
        Y: rows as i16,
    }
}

unsafe fn pipe() -> io::Result<(HANDLE, HANDLE)> {
    let (mut read, mut write): (HANDLE, HANDLE) = (null_mut(), null_mut());
    if CreatePipe(&mut read, &mut write, null(), 0) == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((read, write))
}

unsafe fn kill_on_close_job() -> io::Result<HANDLE> {
    let job = CreateJobObjectW(null(), null());
    if job.is_null() {
        return Err(io::Error::last_os_error());
    }
    let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    let size = size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
    if SetInformationJobObject(
        job,
        JobObjectExtendedLimitInformation,
        &limits as *const _ as *const c_void,
        size,
    ) == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(job)
}

unsafe fn spawn(launch: &Launch, console: HPCON, job: HANDLE) -> io::Result<PROCESS_INFORMATION> {
    let mut size = 0usize;
    InitializeProcThreadAttributeList(null_mut(), 2, 0, &mut size);
    // usize keeps the list aligned the way Windows wants it.
    let mut list = vec![0usize; size.div_ceil(size_of::<usize>())];
    let list = list.as_mut_ptr() as *mut c_void;
    if InitializeProcThreadAttributeList(list, 2, 0, &mut size) == 0 {
        return Err(io::Error::last_os_error());
    }
    let jobs = [job];
    let console_set = UpdateProcThreadAttribute(
        list,
        0,
        PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
        console as *const c_void,
        size_of::<HPCON>(),
        null_mut(),
        null(),
    );
    let job_set = UpdateProcThreadAttribute(
        list,
        0,
        PROC_THREAD_ATTRIBUTE_JOB_LIST as usize,
        jobs.as_ptr() as *const c_void,
        size_of::<HANDLE>(),
        null_mut(),
        null(),
    );
    if console_set == 0 || job_set == 0 {
        let err = io::Error::last_os_error();
        DeleteProcThreadAttributeList(list);
        return Err(err);
    }
    let mut startup: STARTUPINFOEXW = zeroed();
    startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
    startup.lpAttributeList = list;
    // Without this the shell takes over our own pipes instead of the console.
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput = INVALID_HANDLE_VALUE;
    startup.StartupInfo.hStdOutput = INVALID_HANDLE_VALUE;
    startup.StartupInfo.hStdError = INVALID_HANDLE_VALUE;

    let program = wide(&launch.program)?;
    let folder = wide(&launch.folder)?;
    let mut line = command_line(launch)?;
    let mut process: PROCESS_INFORMATION = zeroed();
    let ok = CreateProcessW(
        program.as_ptr(),
        line.as_mut_ptr(),
        null(),
        null(),
        0,
        EXTENDED_STARTUPINFO_PRESENT,
        null(),
        folder.as_ptr(),
        &startup.StartupInfo,
        &mut process,
    );
    let err = io::Error::last_os_error();
    DeleteProcThreadAttributeList(list);
    if ok == 0 {
        return Err(err);
    }
    CloseHandle(process.hThread);
    Ok(process)
}

fn wide(text: &OsStr) -> io::Result<Vec<u16>> {
    let mut units: Vec<u16> = text.encode_wide().collect();
    if units.contains(&0) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "a name holds a zero byte",
        ));
    }
    units.push(0);
    Ok(units)
}

fn command_line(launch: &Launch) -> io::Result<Vec<u16>> {
    // cmd reads its line in its own way, so that one arrives as the room wrote it.
    let raw = std::path::Path::new(&launch.program)
        .file_stem()
        .is_some_and(|name| name.eq_ignore_ascii_case("cmd"));
    let mut line = Vec::new();
    for part in std::iter::once(&launch.program).chain(&launch.args) {
        if !line.is_empty() {
            line.push(b' ' as u16);
        }
        let mut units = wide(part)?;
        units.pop();
        if raw && !line.is_empty() {
            line.extend_from_slice(&units);
        } else {
            quote(&units, &mut line);
        }
    }
    line.push(0);
    Ok(line)
}

/// The rules every Windows program reads its arguments by.
fn quote(units: &[u16], line: &mut Vec<u16>) {
    let plain = !units.is_empty()
        && !units
            .iter()
            .any(|&u| u == b' ' as u16 || u == b'\t' as u16 || u == b'"' as u16);
    if plain {
        line.extend_from_slice(units);
        return;
    }
    line.push(b'"' as u16);
    let mut slashes = 0;
    for &unit in units {
        if unit == b'\\' as u16 {
            slashes += 1;
        } else {
            if unit == b'"' as u16 {
                line.extend(std::iter::repeat_n(b'\\' as u16, slashes + 1));
            }
            slashes = 0;
        }
        line.push(unit);
    }
    line.extend(std::iter::repeat_n(b'\\' as u16, slashes));
    line.push(b'"' as u16);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cmd_gets_its_command_as_written() {
        let line = |program: &str, args: &[&str]| {
            let launch = Launch {
                cols: 80,
                rows: 24,
                folder: "C:\\".into(),
                program: program.into(),
                args: args.iter().map(Into::into).collect(),
            };
            let mut line = command_line(&launch).unwrap();
            line.pop();
            String::from_utf16(&line).unwrap()
        };
        let command = r##""npm run dev && echo "it works"""##;
        assert_eq!(
            line(r"C:\Windows\System32\cmd.exe", &["/d", "/s", "/c", command]),
            format!(r"C:\Windows\System32\cmd.exe /d /s /c {command}"),
        );
        assert_eq!(
            line("pwsh.exe", &["-Command", "npm run dev"]),
            r#"pwsh.exe -Command "npm run dev""#,
        );
    }

    #[test]
    fn arguments_are_quoted_the_windows_way() {
        let quoted = |text: &str| {
            let mut line = Vec::new();
            quote(&text.encode_utf16().collect::<Vec<_>>(), &mut line);
            String::from_utf16(&line).unwrap()
        };
        assert_eq!(quoted("-NoLogo"), "-NoLogo");
        assert_eq!(quoted(""), "\"\"");
        assert_eq!(quoted(r"C:\Program Files\x"), r#""C:\Program Files\x""#);
        assert_eq!(quoted(r"end in slash \"), r#""end in slash \\""#);
        assert_eq!(quoted(r#"say "hi""#), r#""say \"hi\"""#);
        assert_eq!(quoted(r#"a\"b c"#), r#""a\\\"b c""#);
    }
}
