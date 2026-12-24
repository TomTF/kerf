//! Onshape: the operator's documents, their Part Studios, and the shape of the parts in one.
//!
//! Only reads, only at `cad.onshape.com`, and only when asked: an Onshape account has a limited
//! number of calls a year (2,500 with a free one), so every answer says how many it took.
//! What the parts look like flat is worked out in `kerf-cam` (`solid.rs`) from the answers here.

use reqwest::{Client, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fmt;
use std::time::Duration;

/// The version of the interface this was written against (December 2026).
const BASE: &str = "https://cad.onshape.com/api/v17";
const CONNECT: Duration = Duration::from_secs(10);
/// A large Part Studio that was changed is worked out anew before Onshape answers.
const ANSWER: Duration = Duration::from_secs(90);
/// Largest answer read (bytes).
const MAX_BODY: usize = 64 << 20;
/// Documents asked for at once: the most Onshape gives.
pub const PAGE: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// The key is wrong or was deleted.
    Key,
    /// The key may not read this document, or not read documents at all.
    Access,
    /// The calls of the year are used up.
    Limit,
    Busy,
    Offline,
    Timeout,
    /// The document or tab is not there.
    Gone,
    Server,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub kind: Kind,
    /// The server's own words, may be empty.
    pub detail: String,
}

impl Error {
    fn new(kind: Kind) -> Self {
        Self {
            kind,
            detail: String::new(),
        }
    }
}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        tracing::info!(e = %e.without_url(), "Onshape did not answer");
        Self::new(Kind::Offline)
    }
}

/// An API key of Onshape: its two halves.
#[derive(Clone, PartialEq, Eq)]
pub struct Key {
    pub access: String,
    secret: String,
}

impl fmt::Debug for Key {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Key(…)")
    }
}

impl Key {
    /// Both halves as pasted. Neither holds spaces or colons.
    pub fn new(access: &str, secret: &str) -> Result<Self, Error> {
        let half = |s: &str| {
            let s = s.trim();
            let ok = !s.is_empty()
                && s.len() < 200
                && s.chars().all(|c| c.is_ascii_graphic() && c != ':');
            ok.then(|| s.to_owned()).ok_or(Error::new(Kind::Key))
        };
        Ok(Self {
            access: half(access)?,
            secret: half(secret)?,
        })
    }
    /// As one line, for the credential store.
    pub fn joined(&self) -> String {
        format!("{}:{}", self.access, self.secret)
    }
    pub fn parse(line: &str) -> Result<Self, Error> {
        let (a, s) = line.split_once(':').ok_or(Error::new(Kind::Key))?;
        Self::new(a, s)
    }
}

/// What was asked for and how many calls it took.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Answer<T> {
    pub calls: u32,
    pub value: T,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Document {
    pub id: String,
    pub name: String,
    /// The workspace it opens in.
    pub workspace: String,
    /// ISO date, may be empty.
    pub modified: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Page {
    pub documents: Vec<Document>,
    pub more: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tab {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tabs {
    /// The document's name, if it had to be asked for.
    pub document: Option<String>,
    /// The state the tabs belong to.
    pub at: State,
    pub tabs: Vec<Tab>,
}

/// A state of a document: `w` workspace, `v` version or `m` microversion, and its id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct State {
    pub kind: String,
    pub id: String,
}

/// An id of Onshape goes into the address, so nothing else may.
fn id(s: &str) -> Result<&str, Error> {
    let ok = s.len() == 24 && s.bytes().all(|b| b.is_ascii_hexdigit());
    ok.then_some(s).ok_or(Error::new(Kind::Gone))
}

impl State {
    fn path(&self) -> Result<String, Error> {
        if !matches!(self.kind.as_str(), "w" | "v" | "m") {
            return Err(Error::new(Kind::Gone));
        }
        Ok(format!("{}/{}", self.kind, id(&self.id)?))
    }
}

pub struct Onshape {
    client: Client,
    base: String,
    key: Key,
}

impl Onshape {
    pub fn new(key: Key) -> Result<Self, Error> {
        Ok(Self {
            client: Client::builder()
                .user_agent("Kerf")
                .connect_timeout(CONNECT)
                .timeout(ANSWER)
                // A redirect could carry the key to another server.
                .redirect(reqwest::redirect::Policy::none())
                .build()?,
            base: BASE.into(),
            key,
        })
    }

    /// The same against a stand-in, for tests.
    pub fn at(mut self, base: &str) -> Self {
        self.base = base.into();
        self
    }

    async fn get(&self, path: &str, query: &[(&str, &str)]) -> Result<Value, Error> {
        let mut url =
            Url::parse(&format!("{}/{path}", self.base)).map_err(|_| Error::new(Kind::Gone))?;
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let ask = (self.client.get(url))
            .basic_auth(&self.key.access, Some(&self.key.secret))
            .header("accept", "application/json;charset=UTF-8; qs=0.09")
            .send();
        let res = ask.await.map_err(late)?;
        let status = res.status();
        let body = text_of(res).await?;
        if !status.is_success() {
            return Err(failure(status, &body));
        }
        serde_json::from_slice(&body).map_err(|_| Error::new(Kind::Server))
    }

    /// The operator's documents whose name holds `find`, the last changed first.
    pub async fn documents(&self, find: &str, from: usize) -> Result<Answer<Page>, Error> {
        let (limit, offset) = (PAGE.to_string(), from.to_string());
        let mut query = vec![
            ("filter", "0"),
            ("sortColumn", "modifiedAt"),
            ("sortOrder", "desc"),
            ("limit", limit.as_str()),
            ("offset", offset.as_str()),
        ];
        let find = find.trim();
        if !find.is_empty() {
            query.push(("q", find));
        }
        let v = self.get("documents", &query).await?;
        let items = v["items"].as_array().ok_or(Error::new(Kind::Server))?;
        Ok(Answer {
            calls: 1,
            value: Page {
                // Folders and the like have no workspace.
                documents: items.iter().filter_map(document).collect(),
                more: v["next"].as_str().is_some_and(|n| !n.is_empty()),
            },
        })
    }

    /// The Part Studios of a document; without a state those of the workspace it opens in.
    pub async fn tabs(&self, document_id: &str, at: Option<State>) -> Result<Answer<Tabs>, Error> {
        let did = id(document_id)?;
        let (mut calls, mut name) = (1, None);
        let at = match at {
            Some(at) => at,
            None => {
                calls += 1;
                let d = document(&self.get(&format!("documents/{did}"), &[]).await?)
                    .ok_or(Error::new(Kind::Gone))?;
                name = Some(d.name);
                State {
                    kind: "w".into(),
                    id: d.workspace,
                }
            }
        };
        let path = format!("documents/d/{did}/{}/elements", at.path()?);
        let v = self.get(&path, &[("elementType", "PARTSTUDIO")]).await?;
        let tabs = (v.as_array().ok_or(Error::new(Kind::Server))?.iter())
            .filter(|e| e["elementType"] == "PARTSTUDIO")
            .filter_map(|e| {
                Some(Tab {
                    id: id(e["id"].as_str()?).ok()?.to_owned(),
                    name: e["name"].as_str()?.to_owned(),
                })
            })
            .collect();
        Ok(Answer {
            calls,
            value: Tabs {
                document: name,
                at,
                tabs,
            },
        })
    }

    /// Everything `kerf_cam::solid` needs of a Part Studio: `{ parts, bodies, flat }`.
    pub async fn studio(
        &self,
        document_id: &str,
        at: &State,
        tab: &str,
    ) -> Result<Answer<Value>, Error> {
        let place = format!("d/{}/{}/e/{}", id(document_id)?, at.path()?, id(tab)?);
        let details = format!("partstudios/{place}/bodydetails");
        let parts = self
            .get(&format!("parts/{place}"), &[("includeFlatParts", "true")])
            .await?;
        let bodies = self.get(&details, &[]).await?;
        let mut calls = 2;
        let there: Vec<&str> = (bodies["bodies"].as_array().into_iter().flatten())
            .filter_map(|b| b["id"].as_str())
            .collect();
        let patterns: Vec<(&str, &str)> = (parts.as_array().into_iter().flatten())
            .filter(|p| p["isFlattenedBody"] == true)
            .filter_map(|p| p["partId"].as_str())
            .filter(|p| !there.contains(p))
            .map(|p| ("partIds", p))
            .collect();
        let mut flat = Value::Null;
        if !patterns.is_empty() {
            let mut query = patterns;
            query.push(("includeSurfaces", "true"));
            // Without them the other parts are still of use.
            match self.get(&details, &query).await {
                Ok(v) => {
                    calls += 1;
                    flat = v;
                }
                Err(e) if matches!(e.kind, Kind::Server | Kind::Gone) => {
                    tracing::info!(e = e.detail, "Onshape gives no flat patterns");
                }
                Err(e) => return Err(e),
            }
        }
        Ok(Answer {
            calls,
            value: serde_json::json!({ "parts": parts, "bodies": bodies, "flat": flat }),
        })
    }
}

fn document(v: &Value) -> Option<Document> {
    Some(Document {
        id: id(v["id"].as_str()?).ok()?.to_owned(),
        name: v["name"].as_str()?.to_owned(),
        workspace: id(v["defaultWorkspace"]["id"].as_str()?).ok()?.to_owned(),
        modified: v["modifiedAt"].as_str().unwrap_or_default().to_owned(),
    })
}

fn late(e: reqwest::Error) -> Error {
    if e.is_timeout() && !e.is_connect() {
        Error::new(Kind::Timeout)
    } else {
        e.into()
    }
}

async fn text_of(mut res: Response) -> Result<Vec<u8>, Error> {
    let mut out = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(late)? {
        if out.len() + chunk.len() > MAX_BODY {
            return Err(Error::new(Kind::Server));
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

fn failure(status: StatusCode, body: &[u8]) -> Error {
    let kind = match status.as_u16() {
        401 => Kind::Key,
        402 => Kind::Limit,
        403 => Kind::Access,
        404 => Kind::Gone,
        408 | 504 => Kind::Timeout,
        429 => Kind::Busy,
        _ => Kind::Server,
    };
    let v: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
    let detail = match v["message"].as_str() {
        Some(m) if !m.is_empty() => m.chars().take(300).collect(),
        _ => format!("HTTP {}", status.as_u16()),
    };
    Error { kind, detail }
}
