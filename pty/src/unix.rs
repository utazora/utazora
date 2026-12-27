//! forkpty. The shell leads its own session; closing ends that session and everything below it.

use crate::{pump, Frames, Launch};
use libc::{c_int, pid_t};
use std::ffi::{CString, OsStr};
use std::fs::File;
use std::io::{self, Read};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::ffi::OsStrExt;
use std::ptr::{null, null_mut};
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};

/// How long programs get to finish after the hang-up signal.
const GRACE: Duration = Duration::from_millis(1500);

pub fn raw_stdout() -> File {
    // Lives as long as the program, so nothing else owns the descriptor.
    unsafe { File::from_raw_fd(1) }
}

pub struct Terminal {
    master: File,
    shell: pid_t,
}

impl Terminal {
    /// `ended` runs once the shell is gone and its exit code is on the way.
    pub fn start(
        launch: &Launch,
        frames: &Frames,
        ended: impl FnOnce() + Send + 'static,
    ) -> io::Result<Self> {
        let folder = text(&launch.folder)?;
        let args = std::iter::once(&launch.program)
            .chain(&launch.args)
            .map(|part| text(part))
            .collect::<io::Result<Vec<_>>>()?;
        let mut argv: Vec<_> = args.iter().map(|arg| arg.as_ptr()).collect();
        argv.push(null());

        // Programs that leave the shell come back to us instead of init, so closing still finds them.
        #[cfg(target_os = "linux")]
        unsafe {
            libc::prctl(libc::PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0);
        }

        let mut failure = [0 as c_int; 2];
        let mut size = winsize(launch.cols, launch.rows);
        // Linux wants a const pointer here, macOS a mutable one. This is both.
        let size: *mut libc::winsize = &mut size;
        let mut master: c_int = -1;
        let shell = unsafe {
            if libc::pipe(failure.as_mut_ptr()) != 0 {
                return Err(io::Error::last_os_error());
            }
            for end in failure {
                libc::fcntl(end, libc::F_SETFD, libc::FD_CLOEXEC);
            }
            libc::forkpty(&mut master, null_mut(), null_mut(), size)
        };
        if shell < 0 {
            return Err(io::Error::last_os_error());
        }
        if shell == 0 {
            // Only calls that are safe between fork and exec.
            unsafe {
                for signal in 1..32 {
                    libc::signal(signal, libc::SIG_DFL);
                }
                let mut none: libc::sigset_t = std::mem::zeroed();
                libc::sigemptyset(&mut none);
                libc::sigprocmask(libc::SIG_SETMASK, &none, null_mut());
                if libc::chdir(folder.as_ptr()) == 0 {
                    libc::execvp(argv[0], argv.as_ptr());
                }
                let code = io::Error::last_os_error()
                    .raw_os_error()
                    .unwrap_or(0)
                    .to_ne_bytes();
                libc::write(failure[1], code.as_ptr().cast(), code.len());
                libc::_exit(127);
            }
        }

        let master = unsafe {
            libc::close(failure[1]);
            libc::fcntl(master, libc::F_SETFD, libc::FD_CLOEXEC);
            File::from_raw_fd(master)
        };
        let mut code = [0u8; 4];
        // The pipe closes by itself once the shell runs.
        if unsafe { File::from_raw_fd(failure[0]) }
            .read_exact(&mut code)
            .is_ok()
        {
            unsafe { libc::waitpid(shell, null_mut(), 0) };
            return Err(io::Error::from_raw_os_error(i32::from_ne_bytes(code)));
        }
        // Backspace removes a whole character, not one byte of it.
        unsafe {
            let mut mode: libc::termios = std::mem::zeroed();
            if libc::tcgetattr(master.as_raw_fd(), &mut mode) == 0 {
                mode.c_iflag |= libc::IUTF8;
                libc::tcsetattr(master.as_raw_fd(), libc::TCSANOW, &mode);
            }
        }
        let _ = frames.send(b's', &(shell as u32).to_le_bytes());

        let (output, frames_out) = (master.try_clone()?, frames.clone());
        let (drained, wait_drained) = channel::<()>();
        thread::spawn(move || {
            pump(output, &frames_out);
            let _ = drained.send(());
        });
        let frames = frames.clone();
        thread::spawn(move || {
            let code = wait_for(shell);
            end_everything(shell);
            // A program that detached itself can hold the terminal open for ever.
            let _ = wait_drained.recv_timeout(Duration::from_secs(2));
            let _ = frames.send(b'e', &code.to_le_bytes());
            ended();
        });
        Ok(Self { master, shell })
    }

    pub fn keys(&mut self) -> File {
        self.master.try_clone().expect("the terminal is open")
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        let size = winsize(cols, rows);
        unsafe { libc::ioctl(self.master.as_raw_fd(), libc::TIOCSWINSZ, &size) };
    }

    pub fn close(&self) {
        end_everything(self.shell);
    }
}

fn text(part: &OsStr) -> io::Result<CString> {
    CString::new(part.as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "a name holds a zero byte"))
}

fn winsize(cols: u16, rows: u16) -> libc::winsize {
    libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}

/// Also collects programs the shell left behind, which end up as our children.
fn wait_for(shell: pid_t) -> i32 {
    loop {
        let mut status: c_int = 0;
        let ended = unsafe { libc::waitpid(-1, &mut status, 0) };
        if ended == shell {
            return if libc::WIFEXITED(status) {
                libc::WEXITSTATUS(status)
            } else {
                128 + libc::WTERMSIG(status)
            };
        }
        if ended < 0 && io::Error::last_os_error().raw_os_error() != Some(libc::EINTR) {
            return 0;
        }
    }
}

/// Hangs up first, as a closed terminal window does, then stops what stayed.
fn end_everything(shell: pid_t) {
    let send = |signals: &[c_int]| {
        for pid in family(shell) {
            for &signal in signals {
                unsafe { libc::kill(pid, signal) };
            }
        }
    };
    send(&[libc::SIGHUP, libc::SIGCONT]);
    let until = Instant::now() + GRACE;
    while Instant::now() < until {
        if family(shell).is_empty() {
            return;
        }
        thread::sleep(Duration::from_millis(20));
    }
    // Twice, for a program that started another one in between.
    for _ in 0..2 {
        send(&[libc::SIGKILL]);
        thread::sleep(Duration::from_millis(20));
    }
}

struct Process {
    pid: pid_t,
    parent: pid_t,
    session: pid_t,
}

/// Everything in the shell's session, and everything that descends from us.
fn family(shell: pid_t) -> Vec<pid_t> {
    let all = processes();
    let us = std::process::id() as pid_t;
    let ours = |start: &Process| {
        let mut at = start.pid;
        for _ in 0..64 {
            let Some(process) = all.iter().find(|p| p.pid == at) else {
                return false;
            };
            if process.session == shell || process.parent == us {
                return true;
            }
            at = process.parent;
        }
        false
    };
    all.iter()
        .filter(|p| p.pid != us && ours(p))
        .map(|p| p.pid)
        .collect()
}

/// Processes that still run. One that ended but was not collected yet does not count.
#[cfg(any(target_os = "linux", target_os = "android"))]
fn processes() -> Vec<Process> {
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let pid = entry.file_name().to_str()?.parse().ok()?;
            let stat = std::fs::read(entry.path().join("stat")).ok()?;
            let stat = String::from_utf8_lossy(&stat).into_owned();
            // The name comes in brackets and may hold spaces and brackets itself.
            let mut rest = stat[stat.rfind(')')? + 1..].split_whitespace();
            if matches!(rest.next()?, "Z" | "X") {
                return None;
            }
            let parent = rest.next()?.parse().ok()?;
            let session = rest.nth(1)?.parse().ok()?;
            Some(Process {
                pid,
                parent,
                session,
            })
        })
        .collect()
}

#[cfg(target_vendor = "apple")]
fn processes() -> Vec<Process> {
    let room = unsafe { libc::proc_listallpids(null_mut(), 0) }.max(0) as usize + 64;
    let mut pids: Vec<pid_t> = vec![0; room];
    let size = (room * std::mem::size_of::<pid_t>()) as c_int;
    let found = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), size) }.max(0) as usize;
    pids.truncate(found);
    pids.into_iter()
        .filter(|&pid| pid > 0)
        .filter_map(|pid| unsafe {
            let mut info: libc::proc_bsdinfo = std::mem::zeroed();
            let size = std::mem::size_of::<libc::proc_bsdinfo>() as c_int;
            let read = libc::proc_pidinfo(
                pid,
                libc::PROC_PIDTBSDINFO,
                0,
                (&mut info as *mut libc::proc_bsdinfo).cast(),
                size,
            );
            if read != size || info.pbi_status == libc::SZOMB {
                return None;
            }
            Some(Process {
                pid,
                parent: info.pbi_ppid as pid_t,
                session: libc::getsid(pid),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn closing_also_ends_what_left_the_shell() {
        let frames = Frames::new(Box::new(io::sink()));
        let launch = Launch {
            cols: 80,
            rows: 24,
            folder: "/".into(),
            program: "/bin/sh".into(),
            args: vec!["-c".into(), "trap '' HUP; sleep 300 & sleep 300".into()],
        };
        let terminal = Terminal::start(&launch, &frames, || {}).unwrap();
        let until = Instant::now() + Duration::from_secs(5);
        while family(terminal.shell).len() < 3 && Instant::now() < until {
            thread::sleep(Duration::from_millis(20));
        }
        assert!(family(terminal.shell).len() >= 3);
        terminal.close();
        assert_eq!(family(terminal.shell), Vec::<pid_t>::new());
    }
}
