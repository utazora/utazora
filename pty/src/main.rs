//! One shell in a pseudo terminal, for the room.
//!
//! Usage: `agent-hub-pty <cols> <rows> <folder> <program> [arguments]`
//!
//! Both directions carry frames: one type byte, the length as a little-endian u32, then that many bytes.
//! From the room: `d` keys, `r` new size (cols and rows as u16), `k` close.
//! To the room: `s` started (process id as u32), `d` output, `e` ended (exit code as i32), `f` why it did not start.
//!
//! Everything the shell started ends with it, and also when the room closes our stdin or dies.

use std::ffi::OsString;
use std::io::{self, Read, Write};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

#[cfg(unix)]
#[path = "unix.rs"]
mod pty;
#[cfg(windows)]
#[path = "windows.rs"]
mod pty;

/// More than any paste the room lets through.
const MAX_FRAME: usize = 16 * 1024 * 1024;

pub struct Launch {
    pub cols: u16,
    pub rows: u16,
    pub folder: OsString,
    pub program: OsString,
    pub args: Vec<OsString>,
}

/// Writes whole frames, so output and the exit code never mix.
#[derive(Clone)]
pub struct Frames(Arc<Mutex<Box<dyn Write + Send>>>);

impl Frames {
    fn new(out: Box<dyn Write + Send>) -> Self {
        Self(Arc::new(Mutex::new(out)))
    }

    pub fn send(&self, kind: u8, payload: &[u8]) -> io::Result<()> {
        let mut frame = Vec::with_capacity(payload.len() + 5);
        frame.push(kind);
        frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        frame.extend_from_slice(payload);
        let mut out = self.0.lock().unwrap_or_else(|held| held.into_inner());
        out.write_all(&frame)?;
        out.flush()
    }
}

fn read_frame(from: &mut impl Read) -> io::Result<(u8, Vec<u8>)> {
    let mut head = [0u8; 5];
    from.read_exact(&mut head)?;
    let len = u32::from_le_bytes([head[1], head[2], head[3], head[4]]) as usize;
    if len > MAX_FRAME {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "frame too long"));
    }
    let mut payload = vec![0u8; len];
    from.read_exact(&mut payload)?;
    Ok((head[0], payload))
}

fn size_from(payload: &[u8]) -> Option<(u16, u16)> {
    let [c0, c1, r0, r1] = *payload else {
        return None;
    };
    let size = (u16::from_le_bytes([c0, c1]), u16::from_le_bytes([r0, r1]));
    (valid(size.0) && valid(size.1)).then_some(size)
}

fn valid(cells: u16) -> bool {
    (1..=1000).contains(&cells)
}

fn parse(mut args: impl Iterator<Item = OsString>) -> Option<Launch> {
    let mut cells = || {
        args.next()?
            .to_str()?
            .parse::<u16>()
            .ok()
            .filter(|n| valid(*n))
    };
    let (cols, rows) = (cells()?, cells()?);
    Some(Launch {
        cols,
        rows,
        folder: args.next()?,
        program: args.next()?,
        args: args.collect(),
    })
}

/// Keys go through their own thread: a program that does not read its input must not hold up "close".
fn feed(mut keys: impl Write + Send + 'static) -> Sender<Vec<u8>> {
    let (send, receive) = channel::<Vec<u8>>();
    thread::spawn(move || {
        for bytes in receive {
            if keys.write_all(&bytes).is_err() {
                break;
            }
        }
    });
    send
}

/// Passes output on until the terminal ends. Once the room stops listening the rest is read and dropped,
/// because a terminal nobody empties never closes.
pub fn pump(mut output: impl Read, frames: &Frames) {
    let mut chunk = vec![0u8; 64 * 1024];
    let mut listening = true;
    loop {
        match output.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => listening = listening && frames.send(b'd', &chunk[..n]).is_ok(),
            Err(err) if err.kind() == io::ErrorKind::Interrupted => {}
            Err(_) => break,
        }
    }
}

fn main() {
    let frames = Frames::new(Box::new(pty::raw_stdout()));
    let Some(launch) = parse(std::env::args_os().skip(1)) else {
        eprintln!("usage: agent-hub-pty <cols> <rows> <folder> <program> [arguments]");
        std::process::exit(2);
    };
    let mut terminal = match pty::Terminal::start(&launch, &frames, || std::process::exit(0)) {
        Ok(terminal) => terminal,
        Err(err) => {
            let _ = frames.send(b'f', err.to_string().as_bytes());
            std::process::exit(1);
        }
    };
    let keys = feed(terminal.keys());
    let mut stdin = io::stdin().lock();
    loop {
        match read_frame(&mut stdin) {
            Ok((b'd', bytes)) => {
                let _ = keys.send(bytes);
            }
            Ok((b'r', payload)) => {
                if let Some((cols, rows)) = size_from(&payload) {
                    terminal.resize(cols, rows);
                }
            }
            Ok((b'k', _)) | Err(_) => break,
            Ok(_) => {}
        }
    }
    terminal.close();
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_survive_the_way_there_and_back() {
        let sent = Arc::new(Mutex::new(Vec::new()));
        struct Shared(Arc<Mutex<Vec<u8>>>);
        impl Write for Shared {
            fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(bytes);
                Ok(bytes.len())
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let frames = Frames::new(Box::new(Shared(sent.clone())));
        frames.send(b'd', b"hello").unwrap();
        frames.send(b'e', &(-3i32).to_le_bytes()).unwrap();
        let bytes = sent.lock().unwrap().clone();
        let mut from = bytes.as_slice();
        assert_eq!(read_frame(&mut from).unwrap(), (b'd', b"hello".to_vec()));
        assert_eq!(
            read_frame(&mut from).unwrap(),
            (b'e', (-3i32).to_le_bytes().to_vec())
        );
        assert!(read_frame(&mut from).is_err());
    }

    #[test]
    fn a_frame_that_claims_too_much_is_refused() {
        let mut from: &[u8] = &[b'd', 0xff, 0xff, 0xff, 0xff];
        assert_eq!(
            read_frame(&mut from).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
    }

    #[test]
    fn sizes_outside_the_limits_are_ignored() {
        assert_eq!(size_from(&[80, 0, 24, 0]), Some((80, 24)));
        assert_eq!(size_from(&[0, 0, 24, 0]), None);
        assert_eq!(size_from(&[0xff, 0xff, 24, 0]), None);
        assert_eq!(size_from(&[80, 0, 24]), None);
    }

    #[test]
    fn arguments_need_a_size_a_folder_and_a_program() {
        let args = |list: &[&str]| {
            parse(
                list.iter()
                    .map(OsString::from)
                    .collect::<Vec<_>>()
                    .into_iter(),
            )
        };
        let launch = args(&["80", "24", "/work", "sh", "-l"]).unwrap();
        assert_eq!((launch.cols, launch.rows), (80, 24));
        assert_eq!(
            (launch.program.to_str(), launch.args.len()),
            (Some("sh"), 1)
        );
        assert!(args(&["80", "24", "/work"]).is_none());
        assert!(args(&["0", "24", "/work", "sh"]).is_none());
    }
}
