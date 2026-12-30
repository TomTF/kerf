//! Against a server of our own: it knows one folder and keeps what was said to it.

use super::*;
use native_tls::{Identity, TlsAcceptor};
use std::io::Write;
use std::net::TcpListener;
use std::thread;

#[derive(Clone, Copy, Default)]
struct How {
    /// Encrypts, with a certificate of its own making.
    tls: bool,
    /// Knows `MLSD`.
    exact: bool,
}

type Said = Arc<Mutex<Vec<String>>>;

const DXF: &[u8] = b"0\r\nSECTION\r\n";

/// Made for this test alone (`openssl req -x509`): it is nobody's.
fn identity() -> TlsAcceptor {
    let own = Identity::from_pkcs12(include_bytes!("../tests-data/self-signed.p12"), "kerf");
    TlsAcceptor::new(own.unwrap()).unwrap()
}

trait Both: Read + Write + Send {}
impl<T: Read + Write + Send> Both for T {}

fn serve(how: How) -> (String, Said) {
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = door.local_addr().unwrap().to_string();
    let said = Said::default();
    let heard = said.clone();
    thread::spawn(move || {
        for s in door.incoming() {
            let heard = heard.clone();
            thread::spawn(move || talk(s.unwrap(), how, &heard));
        }
    });
    (at, said)
}

/// A command, byte by byte: what follows may be encrypted.
fn hear(s: &mut dyn Both) -> Option<String> {
    let mut line = vec![];
    let mut b = [0];
    while s.read(&mut b).ok()? == 1 {
        if b[0] == b'\n' {
            return Some(String::from_utf8(line).unwrap().trim_end().to_owned());
        }
        line.push(b[0]);
    }
    None
}

fn talk(s: TcpStream, how: How, heard: &Said) -> Option<()> {
    let mut data: Option<TcpListener> = None;
    let mut dir = String::from("/teile");
    let mut inside = false;
    let raw = s.try_clone().unwrap();
    let mut s: Box<dyn Both> = Box::new(s);
    s.write_all(b"220-Guten Tag\r\n220 bereit\r\n").ok()?;
    while let Some(line) = hear(&mut *s) {
        heard.lock().unwrap().push(line.clone());
        let (word, rest) = line.split_once(' ').unwrap_or((&line, ""));
        let send: Option<Vec<u8>> = match word {
            "MLSD" if how.exact => Some(
                "type=cdir;modify=20261230101500; .\r\n\
                 type=dir;modify=20261228080000; Türen und Tore\r\n\
                 Type=file;Size=12;Modify=20261221093000; lochleiste.dxf\r\n\
                 type=file;size=1; ../boese.dxf\r\n"
                    .into(),
            ),
            "LIST" => Some(
                "total 8\r\n\
                 drwxr-xr-x    2 1000     1000         4096 Dec 28 08:00 alt und neu\r\n\
                 -rw-r--r--    1 1000     1000           12 Dec 21  2025 loch leiste.dxf\r\n"
                    .into(),
            ),
            "RETR" if rest == "/teile/lochleiste.dxf" => Some(DXF.into()),
            "RETR" if rest == "/teile/gross.step" => Some(vec![b'x'; 4 << 20]),
            _ => None,
        };
        if let Some(bytes) = send {
            let (mut to, _) = data.take()?.accept().ok()?;
            s.write_all(b"125 los\r\n").ok()?;
            let sent = if inside {
                identity().accept(to).ok().and_then(|mut t| {
                    t.write_all(&bytes).ok()?;
                    t.shutdown().ok()
                })
            } else {
                to.write_all(&bytes).ok()
            };
            let end: &[u8] = match sent {
                Some(()) => b"226 fertig\r\n",
                None => b"426 weg\r\n",
            };
            s.write_all(end).ok()?;
            continue;
        }
        let answer = match word {
            "AUTH" if how.tls => {
                s.write_all(b"234 los\r\n").ok()?;
                s = Box::new(identity().accept(raw.try_clone().unwrap()).ok()?);
                inside = true;
                continue;
            }
            "PBSZ" | "PROT" | "TYPE" => "200 gut".into(),
            "USER" => "331 Passwort".into(),
            "PASS" if rest == "geheim" => "230 angemeldet".into(),
            "PASS" => "530 falsch".into(),
            "PWD" => format!("257 \"{dir}\" ist es"),
            "CWD" if rest.starts_with("/teile") => {
                dir = rest.into();
                "250 gut".into()
            }
            "CWD" | "RETR" => "550 gibt es nicht".into(),
            "PASV" => {
                let l = TcpListener::bind("127.0.0.1:0").unwrap();
                let p = l.local_addr().unwrap().port();
                data = Some(l);
                // An address that leads nowhere: the one of the commands counts.
                format!("227 hier (10,0,0,1,{},{})", p >> 8, p & 255)
            }
            _ => "500 kenne ich nicht".into(),
        };
        s.write_all(format!("{answer}\r\n").as_bytes()).ok()?;
    }
    None
}

fn server(address: &str) -> Server {
    Server {
        address: address.into(),
        user: "werkstatt".into(),
        password: "geheim".into(),
        plain: false,
        cert: None,
    }
}

fn kind<T>(r: Result<T, Error>) -> Kind {
    r.err().unwrap().kind
}

fn passwords(said: &Said) -> usize {
    let said = said.lock().unwrap();
    said.iter().filter(|l| l.starts_with("PASS")).count()
}

#[test]
fn an_address_as_people_write_it() {
    let p = |a: &str| parse(a).unwrap();
    assert_eq!(p(" 192.168.1.20 "), ("192.168.1.20".into(), 21, "".into()));
    assert_eq!(
        p("ftp://nas:2121/werk/zeich nungen/"),
        ("nas".into(), 2121, "/werk/zeich nungen".into())
    );
    assert_eq!(p("FTP://ich@nas"), ("nas".into(), 21, "".into()));
    assert_eq!(p("[fe80::1]:2121"), ("fe80::1".into(), 2121, "".into()));
    assert_eq!(p("fe80::1"), ("fe80::1".into(), 21, "".into()));
    assert_eq!(kind(parse("sftp://nas")), Kind::Sftp);
    for bad in ["", "http://nas", "nas:x", "mein nas", "ftp:///x", "n\\as"] {
        assert_eq!(kind(parse(bad)), Kind::Address, "{bad}");
    }
}

#[test]
fn without_encryption_only_once_that_was_agreed() {
    let (at, said) = serve(How {
        exact: true,
        ..How::default()
    });
    let mut s = server(&at);
    assert_eq!(kind(Client::connect(&s)), Kind::Plain);
    assert_eq!(passwords(&said), 0);
    s.plain = true;
    let mut c = Client::connect(&s).unwrap();
    assert_eq!(c.home(), "/teile");
    let all = c.list("/teile").unwrap();
    let names: Vec<_> = all.iter().map(|e| (e.name.as_str(), e.folder)).collect();
    // Neither the folder itself nor a name that leads out of it.
    assert_eq!(names, [("Türen und Tore", true), ("lochleiste.dxf", false)]);
    assert_eq!(all[1].size, 12);
    assert!(all[1].modified.is_some());
    let mut seen = 0;
    let read = c.read("/teile/lochleiste.dxf", |n| {
        seen = n;
        true
    });
    assert_eq!(read.unwrap(), DXF);
    assert_eq!(seen, DXF.len() as u64);
    // The connection goes on after something that is not there.
    assert_eq!(kind(c.read("/teile/weg.dxf", |_| true)), Kind::Gone);
    assert_eq!(kind(c.list("/weg")), Kind::Gone);
    assert_eq!(c.list("/teile").unwrap().len(), 2);
    assert_eq!(
        kind(c.read("/teile/gross.step", |n| n < 100_000)),
        Kind::Stopped
    );
}

#[test]
fn a_certificate_of_its_own_is_asked_about_and_then_held_to() {
    let (at, said) = serve(How {
        tls: true,
        exact: true,
    });
    let mut s = server(&at);
    let e = Client::connect(&s).err().unwrap();
    assert_eq!((e.kind, e.detail.len()), (Kind::Cert, 95));
    assert_eq!(passwords(&said), 0);
    s.cert = Some("00".into());
    let other = Client::connect(&s).err().unwrap();
    assert_eq!((other.kind, &other.detail), (Kind::Changed, &e.detail));
    assert_eq!(passwords(&said), 0);
    s.cert = Some(e.detail);
    let mut c = Client::connect(&s).unwrap();
    assert_eq!(c.list("/teile").unwrap().len(), 2);
    assert_eq!(c.read("/teile/lochleiste.dxf", |_| true).unwrap(), DXF);
    assert!(said.lock().unwrap().contains(&"PROT P".to_owned()));
}

#[test]
fn an_old_server_lists_its_own_way() {
    let (at, _) = serve(How::default());
    let mut c = Client::connect(&Server {
        plain: true,
        ..server(&at)
    })
    .unwrap();
    for _ in 0..2 {
        let all = c.list("/teile").unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!((all[0].name.as_str(), all[0].folder), ("alt und neu", true));
        assert_eq!(all[1].name, "loch leiste.dxf");
    }
}

#[test]
fn what_goes_wrong_is_told_apart() {
    let (at, _) = serve(How::default());
    let s = Server {
        password: "falsch".into(),
        plain: true,
        ..server(&at)
    };
    assert_eq!(kind(Client::connect(&s)), Kind::Login);
    assert!(!format!("{s:?}").contains("falsch"));
    let nobody = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = nobody.local_addr().unwrap().to_string();
    drop(nobody);
    assert_eq!(kind(Client::connect(&server(&at))), Kind::Offline);
}
