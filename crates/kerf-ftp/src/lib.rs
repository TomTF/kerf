//! Reads folders and files from an FTP server. Nothing is ever written there.
//!
//! The way is encrypted (`AUTH TLS`) if the server can. If it cannot, that is an error of its own
//! (`Kind::Plain`) before any password went out, and only a server marked `plain` is used that way.
//! A certificate Windows does not trust is one too (`Kind::Cert`, with its fingerprint): once the
//! operator said it is theirs, exactly this one is taken, for each connection the server opens.

mod tls;

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};
use suppaftp::list::{File, ListParser};
use suppaftp::types::FileType;
use suppaftp::{FtpError, FtpResult, Mode, NativeTlsFtpStream, Status};
use tls::{Pin, Seen};

const CONNECT: Duration = Duration::from_secs(8);
/// Without a sign of the server for this long it is given up.
const SILENT: Duration = Duration::from_secs(20);
/// A list is not read beyond this (bytes), nor a file.
const LIST: u64 = 16 << 20;
const FILE: u64 = 500 << 20;
/// Servers close a connection nobody uses, the earliest after about a minute.
const FRESH: Duration = Duration::from_secs(45);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The address is none, or of a service this is not for (`sftp://`).
    Address,
    Sftp,
    /// Nothing answers there.
    Offline,
    Timeout,
    /// The server cannot encrypt. The password was not sent.
    Plain,
    /// Its certificate is not trusted; `detail` is the fingerprint. The password was not sent.
    Cert,
    /// It shows another certificate than the one the operator took.
    Changed,
    Login,
    Gone,
    Large,
    /// Called off.
    Stopped,
    Server,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub kind: Kind,
    /// The server's own words, may be empty.
    pub detail: String,
}

impl Error {
    fn new(kind: Kind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }
}

impl From<FtpError> for Error {
    fn from(e: FtpError) -> Self {
        match e {
            FtpError::ConnectionError(e) => e.into(),
            FtpError::UnexpectedResponse(r) => {
                let kind = match r.status {
                    Status::NotLoggedIn => Kind::Login,
                    Status::FileUnavailable | Status::BadFilename => Kind::Gone,
                    _ => Kind::Server,
                };
                let text = String::from_utf8_lossy(&r.body);
                Self::new(kind, text.trim().chars().take(300).collect::<String>())
            }
            e => Self::new(Kind::Server, e.to_string()),
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        use std::io::ErrorKind::{TimedOut, WouldBlock};
        let kind = match e.kind() {
            // What a socket says after its time is up, on Windows and elsewhere.
            TimedOut | WouldBlock => Kind::Timeout,
            _ => Kind::Offline,
        };
        Self::new(kind, e.to_string())
    }
}

/// How to get to a server. Its `Debug` shows no password.
#[derive(Clone, Serialize, Deserialize)]
pub struct Server {
    /// `192.168.1.20`, `ftp://nas:2121/zeichnungen`.
    pub address: String,
    /// Empty: a server for everybody.
    pub user: String,
    pub password: String,
    /// The operator agreed to go without encryption.
    #[serde(default)]
    pub plain: bool,
    /// The fingerprint of the certificate the operator took.
    #[serde(default)]
    pub cert: Option<String>,
}

impl std::fmt::Debug for Server {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        (f.debug_struct("Server"))
            .field("address", &self.address)
            .finish_non_exhaustive()
    }
}

/// Host, port and folder of an address.
fn parse(address: &str) -> Result<(String, u16, String), Error> {
    let bad = || Error::new(Kind::Address, "");
    let a = address.trim();
    let (scheme, rest) = a.split_once("://").unwrap_or(("ftp", a));
    match scheme.to_ascii_lowercase().as_str() {
        "ftp" | "ftps" | "ftpes" => {}
        "sftp" | "ssh" | "scp" => return Err(Error::new(Kind::Sftp, "")),
        _ => return Err(bad()),
    }
    let (host, path) = match rest.split_once('/') {
        Some((h, p)) => (h, p.trim_matches('/')),
        None => (rest, ""),
    };
    // A name in the address (`user@nas`) has its own field.
    let host = host.rsplit('@').next().unwrap_or(host);
    let (host, port) = if let Some(v6) = host.strip_prefix('[') {
        let (h, rest) = v6.split_once(']').ok_or_else(bad)?;
        (h, rest.strip_prefix(':'))
    } else if let Some((h, p)) = host.split_once(':').filter(|(_, p)| !p.contains(':')) {
        (h, Some(p))
    } else {
        (host, None)
    };
    let port = port.map_or(Ok(21), str::parse).map_err(|_| bad())?;
    let odd = |c: char| c.is_whitespace() || c.is_control() || c == '\\';
    if host.is_empty() || host.contains(odd) || path.contains(char::is_control) {
        return Err(bad());
    }
    let path = if path.is_empty() {
        String::new()
    } else {
        format!("/{path}")
    };
    Ok((host.into(), port, path))
}

/// Something in a folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub folder: bool,
    pub size: u64,
    pub modified: Option<SystemTime>,
}

pub struct Client {
    ftp: NativeTlsFtpStream,
    home: String,
    /// The server lists with exact times (`MLSD`); not known until it was asked.
    exact: Option<bool>,
    used: Instant,
}

fn reach(host: &str, port: u16) -> Result<NativeTlsFtpStream, Error> {
    let mut last = Error::new(Kind::Offline, "");
    for at in (host, port).to_socket_addrs()?.take(4) {
        match TcpStream::connect_timeout(&at, CONNECT) {
            Ok(s) => {
                patient(&s)?;
                let mut ftp = NativeTlsFtpStream::connect_with_stream(s)?
                    .passive_stream_builder(|at| data(at).map_err(FtpError::ConnectionError));
                // The files come from where the commands go, whatever address the server gives.
                ftp.set_passive_nat_workaround(true);
                if at.is_ipv6() {
                    ftp.set_mode(Mode::ExtendedPassive);
                }
                return Ok(ftp);
            }
            Err(e) => last = e.into(),
        }
    }
    Err(last)
}

fn patient(s: &TcpStream) -> std::io::Result<()> {
    s.set_read_timeout(Some(SILENT))?;
    s.set_write_timeout(Some(SILENT))
}

fn data(at: std::net::SocketAddr) -> std::io::Result<TcpStream> {
    let s = TcpStream::connect_timeout(&at, CONNECT)?;
    patient(&s)?;
    Ok(s)
}

/// Encrypts the connection, or says why not. Nothing secret was sent yet.
fn encrypted(host: &str, port: u16, cert: Option<&str>) -> Result<NativeTlsFtpStream, Error> {
    let secure = |pin: Pin| {
        let seen: Seen = Arc::new(Mutex::new(None));
        let ftp = reach(host, port)?.into_secure(tls::connector(pin, seen.clone())?, host);
        let seen = seen.lock().map_or(None, |s| s.clone());
        Ok::<_, Error>((ftp, seen))
    };
    if let Some(cert) = cert {
        let (ftp, seen) = secure(Pin::Only(cert.into()))?;
        return match (ftp, seen) {
            (Ok(ftp), _) => Ok(ftp),
            (Err(_), Some(now)) if now != cert => Err(Error::new(Kind::Changed, now)),
            (Err(e), seen) => Err(refused(e, seen.is_some())),
        };
    }
    match secure(Pin::Trusted)? {
        (Ok(ftp), _) => Ok(ftp),
        // Not trusted, or no way to talk at all: whoever is there is asked for the certificate only.
        (Err(FtpError::SecureError(why)), _) => match secure(Pin::Look)?.1 {
            Some(now) => Err(Error::new(Kind::Cert, now)),
            None => Err(Error::new(Kind::Server, why)),
        },
        (Err(e), seen) => Err(refused(e, seen.is_some())),
    }
}

/// `inside`: the connection was encrypted already.
fn refused(e: FtpError, inside: bool) -> Error {
    match e {
        FtpError::UnexpectedResponse(r) if !inside => {
            Error::new(Kind::Plain, String::from_utf8_lossy(&r.body).trim())
        }
        e => e.into(),
    }
}

impl Client {
    pub fn connect(s: &Server) -> Result<Self, Error> {
        let (host, port, path) = parse(&s.address)?;
        let mut ftp = if s.plain {
            reach(&host, port)?
        } else {
            encrypted(&host, port, s.cert.as_deref())?
        };
        let user = s.user.trim();
        let (user, password) = if user.is_empty() {
            ("anonymous", "kerf@")
        } else {
            (user, s.password.as_str())
        };
        ftp.login(user, password).map_err(|e| match e {
            FtpError::UnexpectedResponse(_) => Error {
                kind: Kind::Login,
                ..e.into()
            },
            e => e.into(),
        })?;
        // Older ones do not know it, and talk UTF-8 or not all the same.
        match ftp.opts("UTF8", Some("ON")) {
            Ok(()) | Err(FtpError::UnexpectedResponse(_)) => {}
            Err(e) => return Err(e.into()),
        }
        ftp.transfer_type(FileType::Binary)?;
        let home = if path.is_empty() {
            ftp.pwd().unwrap_or_else(|_| "/".into())
        } else {
            path
        };
        Ok(Self {
            ftp,
            home,
            exact: None,
            used: Instant::now(),
        })
    }

    /// The folder it starts in.
    pub fn home(&self) -> &str {
        &self.home
    }

    /// Likely still open.
    pub fn fresh(&self) -> bool {
        self.used.elapsed() < FRESH
    }

    fn lines(&mut self, command: &str) -> FtpResult<Vec<String>> {
        let ready = [Status::AboutToSend, Status::AlreadyOpen];
        let (_, stream) = self.ftp.custom_data_command(command, &ready)?;
        let mut from = BufReader::new(stream.take(LIST));
        let mut lines = vec![];
        let mut line = vec![];
        while from
            .read_until(b'\n', &mut line)
            .map_err(FtpError::ConnectionError)?
            > 0
        {
            let text = String::from_utf8_lossy(&line);
            lines.push(text.trim_end_matches(['\r', '\n']).to_owned());
            line.clear();
        }
        from.into_inner().into_inner().finish()?;
        Ok(lines)
    }

    /// What is in a folder, as the server orders it.
    pub fn list(&mut self, path: &str) -> Result<Vec<Entry>, Error> {
        self.used = Instant::now();
        // From inside: some servers take a path with a space or a dash for something else.
        self.ftp.cwd(path)?;
        if self.exact != Some(false) {
            match self.lines("MLSD") {
                Ok(lines) => {
                    self.exact = Some(true);
                    return Ok(lines.iter().filter_map(|l| exact(l)).collect());
                }
                Err(FtpError::UnexpectedResponse(r)) if (500..505).contains(&r.status.code()) => {
                    self.exact = Some(false);
                }
                Err(e) => return Err(e.into()),
            }
        }
        let lines = self.lines("LIST")?;
        Ok(lines.iter().filter_map(|l| rough(l)).collect())
    }

    /// A whole file. `on` gets how much is here (bytes) and says whether to go on.
    pub fn read(&mut self, path: &str, mut on: impl FnMut(u64) -> bool) -> Result<Vec<u8>, Error> {
        self.used = Instant::now();
        let mut from = self.ftp.retr_as_stream(path)?;
        let mut all = vec![];
        let mut part = vec![0; 64 << 10];
        loop {
            let n = from.read(&mut part)?;
            if n == 0 {
                break;
            }
            all.extend_from_slice(&part[..n]);
            if all.len() as u64 > FILE {
                return Err(Error::new(Kind::Large, ""));
            }
            if !on(all.len() as u64) {
                return Err(Error::new(Kind::Stopped, ""));
            }
        }
        // Says whether that was all of it.
        from.finish()?;
        self.used = Instant::now();
        Ok(all)
    }
}

fn entry(f: &File, folder: bool) -> Option<Entry> {
    let name = f.name();
    // `.` and `..`, or a name that would lead elsewhere.
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\']) {
        return None;
    }
    Some(Entry {
        name: name.into(),
        folder,
        size: f.size() as u64,
        modified: Some(f.modified()).filter(|t| *t > SystemTime::UNIX_EPOCH),
    })
}

fn exact(line: &str) -> Option<Entry> {
    let f = ListParser::parse_mlsd(line).ok()?;
    entry(&f, f.is_directory() || leads(&f))
}

fn rough(line: &str) -> Option<Entry> {
    let f = (ListParser::parse_posix(line)).or_else(|_| ListParser::parse_dos(line));
    let f = f.ok()?;
    entry(&f, f.is_directory() || leads(&f))
}

/// A link does not say what it leads to: without an ending it is taken for a folder.
fn leads(f: &File) -> bool {
    f.is_symlink() && !f.name().contains('.')
}

#[cfg(test)]
mod tests;
