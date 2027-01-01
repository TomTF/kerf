//! TLS of Windows, with a say in which certificate is taken. suppaftp asks here for the commands
//! and again for each list and file, so all of them are held to the same one.

use crate::Error;
use sha2::{Digest, Sha256};
use std::net::TcpStream;
use std::sync::{Arc, Mutex};
use suppaftp::{FtpError, FtpResult, NativeTlsConnector, TlsConnector};

/// The fingerprint of the certificate the server showed.
pub type Seen = Arc<Mutex<Option<String>>>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Pin {
    /// What Windows trusts.
    Trusted,
    /// This one alone, trusted or not.
    Only(String),
    /// None: it is only looked at.
    Look,
}

#[derive(Debug)]
pub struct Connector {
    tls: native_tls::TlsConnector,
    pin: Pin,
    seen: Seen,
}

pub fn connector(pin: Pin, seen: Seen) -> Result<Connector, Error> {
    let own = pin != Pin::Trusted;
    let tls = native_tls::TlsConnector::builder()
        .danger_accept_invalid_certs(own)
        .danger_accept_invalid_hostnames(own)
        .build()
        .map_err(|e| Error::new(crate::Kind::Server, e.to_string()))?;
    Ok(Connector { tls, pin, seen })
}

fn fingerprint(der: &[u8]) -> String {
    let bytes = Sha256::digest(der);
    let hex: Vec<String> = bytes.iter().map(|b| format!("{b:02X}")).collect();
    hex.join(":")
}

impl TlsConnector for Connector {
    type Stream = <NativeTlsConnector as TlsConnector>::Stream;

    fn connect(&self, domain: &str, stream: TcpStream) -> FtpResult<Self::Stream> {
        let bad = |e: String| FtpError::SecureError(e);
        let tls = (self.tls.connect(domain, stream)).map_err(|e| bad(e.to_string()))?;
        let cert = (tls.peer_certificate()).and_then(|c| c.map(|c| c.to_der()).transpose());
        let cert = cert.map_err(|e| bad(e.to_string()))?;
        let now = fingerprint(&cert.ok_or_else(|| bad("no certificate".into()))?);
        let take = match &self.pin {
            Pin::Trusted => true,
            Pin::Only(cert) => *cert == now,
            Pin::Look => false,
        };
        if let Ok(mut seen) = self.seen.lock() {
            *seen = Some(now);
        }
        if take {
            Ok(tls.into())
        } else {
            Err(bad("another certificate".into()))
        }
    }
}
