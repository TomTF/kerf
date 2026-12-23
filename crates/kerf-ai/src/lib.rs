//! One question to a language model: words in, and a photo if there is one, JSON of a given form out.
//!
//! Kerf does not depend on one provider. Three interfaces cover them all: *Messages* (Anthropic),
//! *Responses* (OpenAI, xAI) and *Chat Completions* (Google, Ollama and most other servers). What the
//! answer means, and whether it holds up, is checked in the UI (`ui/src/lib/assist`): no provider
//! is trusted to keep to the form.
//!
//! Nothing here can reach the machine, and nothing is sent unless one of these functions is called.

use reqwest::{Client, RequestBuilder, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::net::IpAddr;
use std::time::Duration;

/// Longest wait for an answer: a model on the own computer can take minutes.
const ANSWER: Duration = Duration::from_secs(300);
/// Longest wait for the list of models, which also tests the key.
const LIST: Duration = Duration::from_secs(20);
const CONNECT: Duration = Duration::from_secs(10);
/// Room for the answer and the thinking before it.
const MAX_TOKENS: u32 = 16_000;
/// The version of Anthropic's interface these requests are written for.
const ANTHROPIC_VERSION: &str = "2026-10-21";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Anthropic,
    OpenAi,
    Google,
    XAi,
    /// Another service with an OpenAI-compatible interface, at an address of its own.
    Other,
    /// A model on this computer or in the own network (Ollama, LM Studio …).
    Local,
}

impl Provider {
    /// The provider's address; `None` where the operator enters it.
    fn base(self) -> Option<&'static str> {
        match self {
            Self::Anthropic => Some("https://api.anthropic.com/v1"),
            Self::OpenAi => Some("https://api.openai.com/v1"),
            Self::Google => Some("https://generativelanguage.googleapis.com/v1beta/openai"),
            // The address in xAI's current documentation (docs.grok.com).
            Self::XAi => Some("https://api.grok.com/v1"),
            Self::Other | Self::Local => None,
        }
    }
}

/// Where to ask and with what key.
#[derive(Clone)]
pub struct Access {
    provider: Provider,
    base: String,
    key: Option<String>,
}

/// The key never ends up in a log.
impl std::fmt::Debug for Access {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Access")
            .field("provider", &self.provider)
            .field("base", &self.base)
            .field("key", &self.key.as_ref().map(|_| "…"))
            .finish()
    }
}

/// What went wrong, for the UI to put into words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// The key is missing or not accepted.
    Key,
    /// No credit left, or the spending limit set at the provider is reached.
    Credit,
    /// Too many requests in a short time.
    Busy,
    /// Nobody answers: no internet, or no server at the address.
    Offline,
    Timeout,
    /// The model declined to answer.
    Refused,
    /// The answer broke off or does not keep to the form.
    Unfinished,
    /// The provider does not know the model.
    Model,
    /// The address cannot be used.
    Address,
    /// The model does not take photos.
    Photo,
    /// Anything else the server reported.
    Server,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Error {
    pub kind: Kind,
    /// The server's own words, for the kinds where they help.
    pub detail: String,
}

impl Error {
    fn new(kind: Kind) -> Self {
        Self {
            kind,
            detail: String::new(),
        }
    }

    fn with(kind: Kind, detail: impl Into<String>) -> Self {
        let mut detail: String = detail.into();
        if let Some((end, _)) = detail.char_indices().nth(300) {
            detail.truncate(end);
            detail.push('…');
        }
        Self { kind, detail }
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}: {}", self.kind, self.detail)
    }
}

impl std::error::Error for Error {}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        // Without the address: it could carry something private.
        let e = e.without_url();
        if e.is_timeout() && !e.is_connect() {
            Self::new(Kind::Timeout)
        } else if e.is_decode() {
            Self::with(Kind::Server, e.to_string())
        } else {
            Self::new(Kind::Offline)
        }
    }
}

/// Whether a host is this computer or lies in the own network. Names are not looked up.
fn is_near(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    match bare.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local()
        }
        Err(_) => {
            let h = host.to_ascii_lowercase();
            h == "localhost"
                || h.ends_with(".localhost")
                || h.ends_with(".local")
                || !h.contains('.')
        }
    }
}

impl Access {
    /// `address` is needed for [`Provider::Other`] and [`Provider::Local`] and ignored otherwise,
    /// so a key of a known provider can only ever go to that provider.
    pub fn new(
        provider: Provider,
        address: Option<&str>,
        key: Option<String>,
    ) -> Result<Self, Error> {
        let key = key.map(|k| k.trim().to_owned()).filter(|k| !k.is_empty());
        let base = match provider.base() {
            Some(b) => b.to_owned(),
            None => own_address(provider, address.unwrap_or_default())?,
        };
        // Header values take no control characters or line breaks; a key has none.
        if key
            .as_ref()
            .is_some_and(|k| k.chars().any(|c| !c.is_ascii_graphic()))
        {
            return Err(Error::new(Kind::Key));
        }
        if key.is_none() && provider.base().is_some() {
            return Err(Error::new(Kind::Key));
        }
        Ok(Self {
            provider,
            base,
            key,
        })
    }

    /// The same access at another address, for tests against a stand-in server.
    #[doc(hidden)]
    pub fn at(mut self, base: &str) -> Self {
        base.clone_into(&mut self.base);
        self
    }

    fn request(&self, client: &Client, post: bool, path: &str) -> RequestBuilder {
        let url = format!("{}/{path}", self.base);
        let r = if post {
            client.post(url)
        } else {
            client.get(url)
        };
        match (&self.key, self.provider) {
            (Some(k), Provider::Anthropic) => r
                .header("x-api-key", k)
                .header("anthropic-version", ANTHROPIC_VERSION),
            (Some(k), _) => r.bearer_auth(k),
            (None, _) => r,
        }
    }
}

/// An address the operator typed, as the base of the interface: `localhost:11434` becomes
/// `http://localhost:11434/v1`. Unencrypted only within the own network.
fn own_address(provider: Provider, typed: &str) -> Result<String, Error> {
    let bad = || Error::new(Kind::Address);
    let typed = typed.trim().trim_end_matches('/');
    if typed.is_empty() {
        return Err(bad());
    }
    let full = if typed.contains("://") {
        typed.to_owned()
    } else {
        let guess = Url::parse(&format!("http://{typed}")).map_err(|_| bad())?;
        format!(
            "{}://{typed}",
            if is_near(&guess) { "http" } else { "https" }
        )
    };
    let url = Url::parse(&full).map_err(|_| bad())?;
    let near = is_near(&url);
    let ok = match url.scheme() {
        "https" => provider == Provider::Other || near,
        "http" => near,
        _ => false,
    };
    if !ok
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
    {
        return Err(bad());
    }
    let base = url.as_str().trim_end_matches('/');
    Ok(if url.path() == "/" {
        format!("{base}/v1")
    } else {
        base.to_owned()
    })
}

/// The host a typed address leads to, by which its key is kept: a key entered for one server
/// is never sent to another.
pub fn host_of(provider: Provider, typed: &str) -> Result<String, Error> {
    let base = own_address(provider, typed)?;
    let url = Url::parse(&base).map_err(|_| Error::new(Kind::Address))?;
    Ok(url.origin().ascii_serialization())
}

fn client(timeout: Duration) -> Result<Client, Error> {
    Ok(Client::builder()
        .user_agent("Kerf")
        .connect_timeout(CONNECT)
        .timeout(timeout)
        // A redirect could carry the key to another server.
        .redirect(reqwest::redirect::Policy::none())
        .build()?)
}

/// A model as the provider lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Model {
    pub id: String,
    pub name: String,
}

/// Parts of names of models that do not answer in words.
const NOT_FOR_TEXT: &[&str] = &[
    "embed",
    "whisper",
    "tts",
    "dall-e",
    "image",
    "imagen",
    "imagine",
    "veo",
    "sora",
    "lyria",
    "audio",
    "realtime",
    "transcribe",
    "moderation",
    "video",
    "speech",
    "live",
    "aqa",
];

/// The models the key may use, newest first where the provider says when they came. Also the test
/// whether the key is accepted; it costs nothing.
pub async fn models(access: &Access) -> Result<Vec<Model>, Error> {
    let path = if access.provider == Provider::Anthropic {
        "models?limit=1000"
    } else {
        "models"
    };
    let res = access.request(&client(LIST)?, false, path).send().await?;
    let status = res.status();
    let body = text_of(res).await?;
    if !status.is_success() {
        let e = failure(status, &body);
        // The list needs nothing but the key and the address.
        return Err(match e.kind {
            Kind::Model => Error::new(Kind::Address),
            Kind::Server if status == StatusCode::BAD_REQUEST && access.key.is_some() => {
                Error::new(Kind::Key)
            }
            _ => e,
        });
    }
    let v: Value = serde_json::from_str(&body).map_err(|_| Error::new(Kind::Address))?;
    let list = v["data"].as_array().ok_or(Error::new(Kind::Address))?;
    let mut out: Vec<(i64, Model)> = list
        .iter()
        .filter(|m| m["lifecycle"].as_str() != Some("retired"))
        .filter_map(|m| {
            let id = m["id"].as_str()?;
            let id = id.strip_prefix("models/").unwrap_or(id);
            let low = id.to_ascii_lowercase();
            if NOT_FOR_TEXT.iter().any(|x| low.contains(x)) {
                return None;
            }
            let name = m["display_name"].as_str().unwrap_or(id);
            Some((
                m["created"].as_i64().unwrap_or(0),
                Model {
                    id: id.to_owned(),
                    name: name.to_owned(),
                },
            ))
        })
        .collect();
    out.sort_by_key(|(created, _)| -created);
    Ok(out.into_iter().map(|(_, m)| m).collect())
}

/// What is asked: the rules, the words of the operator, and the form of the answer.
#[derive(Debug, Clone, Deserialize)]
pub struct Question {
    pub model: String,
    pub system: String,
    pub text: String,
    /// JSON schema; every property required, no other ones, so that every provider takes it.
    pub schema: Value,
    /// A photo that goes along: a JPEG, base64.
    #[serde(default)]
    pub photo: Option<String>,
}

/// Largest photo taken (base64 characters). The UI makes them far smaller; Anthropic takes 10 MB.
const MAX_PHOTO: usize = 8 << 20;

/// The photo as an address of its own, as the OpenAI interfaces take it.
fn data_url(photo: &str) -> String {
    format!("data:image/jpeg;base64,{photo}")
}

/// Asks once and returns the text of the answer, which should be JSON of the form asked for.
pub async fn ask(access: &Access, q: &Question) -> Result<String, Error> {
    if q.photo.as_ref().is_some_and(|p| p.len() > MAX_PHOTO) {
        return Err(Error::with(Kind::Server, "the photo is too large"));
    }
    let client = client(ANSWER)?;
    let answer = match access.provider {
        Provider::Anthropic => messages(access, &client, q).await,
        Provider::OpenAi | Provider::XAi => responses(access, &client, q).await,
        Provider::Google | Provider::Other | Provider::Local => chat(access, &client, q).await,
    };
    match answer {
        Err(e) if q.photo.is_some() && e.kind == Kind::Server && mentions_photo(&e.detail) => {
            Err(Error::with(Kind::Photo, e.detail))
        }
        r => r,
    }
}

/// Whether a server that was sent a photo complains about that: "does not support image input",
/// "missing mmproj", "content must be a string".
fn mentions_photo(detail: &str) -> bool {
    let d = detail.to_ascii_lowercase();
    [
        "image",
        "vision",
        "multimodal",
        "multi-modal",
        "mmproj",
        "content must be a string",
    ]
    .iter()
    .any(|w| d.contains(w))
}

async fn messages(access: &Access, client: &Client, q: &Question) -> Result<String, Error> {
    let content = match &q.photo {
        None => json!(q.text),
        // The photo first: Anthropic's models read it better that way.
        Some(p) => json!([
            { "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": p } },
            { "type": "text", "text": q.text },
        ]),
    };
    let body = json!({
        "model": q.model,
        "max_tokens": MAX_TOKENS,
        "system": q.system,
        "messages": [{ "role": "user", "content": content }],
        "output_config": { "format": { "type": "json_schema", "schema": q.schema } },
    });
    let v = post(access, client, "messages", &body).await?;
    match v["stop_reason"].as_str() {
        Some("refusal") => return Err(Error::new(Kind::Refused)),
        Some("end_turn" | "stop_sequence") => {}
        _ => return Err(Error::new(Kind::Unfinished)),
    }
    v["content"]
        .as_array()
        .and_then(|c| c.iter().rev().find(|b| b["type"] == "text"))
        .and_then(|b| b["text"].as_str())
        .map(str::to_owned)
        .ok_or(Error::new(Kind::Unfinished))
}

async fn responses(access: &Access, client: &Client, q: &Question) -> Result<String, Error> {
    let mut content = vec![json!({ "type": "input_text", "text": q.text })];
    if let Some(p) = &q.photo {
        // Fine enough to read figures written by hand.
        content.push(json!({ "type": "input_image", "image_url": data_url(p), "detail": "high" }));
    }
    let body = json!({
        "model": q.model,
        "instructions": q.system,
        "input": [{ "role": "user", "content": content }],
        "max_output_tokens": MAX_TOKENS,
        // Not kept at the provider for later calls.
        "store": false,
        "text": { "format": { "type": "json_schema", "name": "part", "strict": true, "schema": q.schema } },
    });
    let v = post(access, client, "responses", &body).await?;
    let parts = || {
        v["output"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|o| o["type"] == "message")
            .flat_map(|o| o["content"].as_array().into_iter().flatten())
    };
    if parts().any(|c| c["type"] == "refusal") {
        return Err(Error::new(Kind::Refused));
    }
    if v["status"].as_str().is_some_and(|s| s != "completed") {
        return Err(Error::new(Kind::Unfinished));
    }
    let text: String = parts()
        .filter(|c| c["type"] == "output_text")
        .filter_map(|c| c["text"].as_str())
        .collect();
    if text.is_empty() {
        Err(Error::new(Kind::Unfinished))
    } else {
        Ok(text)
    }
}

async fn chat(access: &Access, client: &Client, q: &Question) -> Result<String, Error> {
    let content = match &q.photo {
        // A plain text without a photo: some servers take nothing else.
        None => json!(q.text),
        Some(p) => json!([
            { "type": "text", "text": q.text },
            { "type": "image_url", "image_url": { "url": data_url(p) } },
        ]),
    };
    let mut body = json!({
        "model": q.model,
        "messages": [
            { "role": "system", "content": q.system },
            { "role": "user", "content": content },
        ],
        "response_format": { "type": "json_schema", "json_schema": { "name": "part", "strict": true, "schema": q.schema } },
    });
    let v = match post(access, client, "chat/completions", &body).await {
        // A server that cannot bind the answer to a form: the rules describe it too.
        Err(e) if e.kind == Kind::Server && mentions_form(&e.detail) => {
            tracing::info!("the server takes no answer format, asking without");
            body.as_object_mut().map(|b| b.remove("response_format"));
            post(access, client, "chat/completions", &body).await?
        }
        r => r?,
    };
    let choice = &v["choices"][0];
    let message = &choice["message"];
    if message["refusal"].as_str().is_some_and(|r| !r.is_empty())
        || choice["finish_reason"] == "content_filter"
    {
        return Err(Error::new(Kind::Refused));
    }
    if choice["finish_reason"] == "length" {
        return Err(Error::new(Kind::Unfinished));
    }
    message["content"]
        .as_str()
        .filter(|t| !t.trim().is_empty())
        .map(str::to_owned)
        .ok_or(Error::new(Kind::Unfinished))
}

fn mentions_form(detail: &str) -> bool {
    let d = detail.to_ascii_lowercase();
    [
        "response_format",
        "json_schema",
        "schema",
        "response format",
    ]
    .iter()
    .any(|w| d.contains(w))
}

async fn post(access: &Access, client: &Client, path: &str, body: &Value) -> Result<Value, Error> {
    let res = access.request(client, true, path).json(body).send().await?;
    let status = res.status();
    let text = text_of(res).await?;
    if !status.is_success() {
        return Err(failure(status, &text));
    }
    serde_json::from_str(&text).map_err(|_| Error::new(Kind::Unfinished))
}

/// Largest answer read (bytes); a part takes a few kilobytes.
const MAX_BODY: usize = 8 << 20;

async fn text_of(mut res: Response) -> Result<String, Error> {
    let mut out = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        if out.len() + chunk.len() > MAX_BODY {
            return Err(Error::new(Kind::Unfinished));
        }
        out.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&out).into_owned())
}

/// Puts a refusal of the server into one of the kinds. The providers disagree on status codes (a
/// wrong key is 401 at most, 400 at Google and xAI), so the words count too.
fn failure(status: StatusCode, body: &str) -> Error {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    // Google's interface answers with a list of one error at times.
    let v = if v.is_array() { v[0].clone() } else { v };
    let e = &v["error"];
    let message = e["message"]
        .as_str()
        .or(e.as_str())
        .or(v["message"].as_str())
        .unwrap_or_default();
    let words = format!("{message} {} {} {}", e["code"], e["type"], v["code"]).to_ascii_lowercase();
    let any = |list: &[&str]| list.iter().any(|w| words.contains(w));
    let kind = if status == StatusCode::PAYMENT_REQUIRED
        || any(&[
            "insufficient_quota",
            "credit balance",
            "credit_balance",
            "billing_error",
            "payment_required",
            "spend limit",
            "spending limit",
            "spend_limit",
        ]) {
        Kind::Credit
    } else if matches!(status.as_u16(), 401 | 403)
        || (status == StatusCode::BAD_REQUEST && any(&["api key", "api_key", "x-api-key"]))
    {
        // Without the server's words: some repeat parts of the key.
        return Error::new(Kind::Key);
    } else if status == StatusCode::TOO_MANY_REQUESTS || status.as_u16() == 529 {
        Kind::Busy
    } else if status == StatusCode::NOT_FOUND || any(&["model_not_found"]) {
        Kind::Model
    } else if matches!(status.as_u16(), 408 | 504) {
        Kind::Timeout
    } else {
        Kind::Server
    };
    let detail = if message.is_empty() {
        format!("HTTP {}", status.as_u16())
    } else {
        message.to_owned()
    };
    Error::with(kind, detail)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn addr(p: Provider, a: &str) -> Result<String, Kind> {
        Access::new(p, Some(a), None)
            .map(|x| x.base)
            .map_err(|e| e.kind)
    }

    #[test]
    fn typed_addresses_become_the_base_of_the_interface() {
        for (typed, want) in [
            ("localhost:11434", "http://localhost:11434/v1"),
            ("http://localhost:11434/", "http://localhost:11434/v1"),
            (
                "http://192.168.0.20:1234/v1/",
                "http://192.168.0.20:1234/v1",
            ),
            ("werkstatt-pc:11434", "http://werkstatt-pc:11434/v1"),
            ("http://[::1]:11434", "http://[::1]:11434/v1"),
        ] {
            assert_eq!(addr(Provider::Local, typed).as_deref(), Ok(want), "{typed}");
        }
        assert_eq!(
            addr(Provider::Other, "api.example.com").as_deref(),
            Ok("https://api.example.com/v1")
        );
        assert_eq!(
            addr(Provider::Other, "https://api.example.com/openai/v1").as_deref(),
            Ok("https://api.example.com/openai/v1")
        );
    }

    #[test]
    fn unencrypted_only_in_the_own_network_and_the_own_computer_is_no_service() {
        for (p, typed) in [
            (Provider::Other, "http://api.example.com/v1"),
            (Provider::Other, "ftp://api.example.com"),
            (Provider::Other, "https://user:secret@api.example.com"),
            (Provider::Other, "https://api.example.com/v1?key=1"),
            (Provider::Other, ""),
            (Provider::Local, "https://api.example.com/v1"),
            (Provider::Local, "8.8.8.8:80"),
        ] {
            assert_eq!(addr(p, typed), Err(Kind::Address), "{typed}");
        }
    }

    #[test]
    fn a_key_of_a_known_provider_only_goes_there() {
        let a = Access::new(
            Provider::OpenAi,
            Some("https://elsewhere.example"),
            Some(" sk-1 \n".into()),
        )
        .unwrap();
        assert_eq!(a.base, "https://api.openai.com/v1");
        assert_eq!(a.key.as_deref(), Some("sk-1"));
        assert!(!format!("{a:?}").contains("sk-1"));
        assert_eq!(
            Access::new(Provider::OpenAi, None, None).unwrap_err().kind,
            Kind::Key
        );
        assert_eq!(
            Access::new(Provider::OpenAi, None, Some("a b".into()))
                .unwrap_err()
                .kind,
            Kind::Key
        );
        assert_eq!(
            host_of(Provider::Other, "api.example.com/x/v1").unwrap(),
            "https://api.example.com"
        );
    }

    /// Answers as the providers gave them to an invalid key on 23.12.2026, and as they document the rest.
    #[test]
    fn refusals_of_the_providers_fall_into_the_right_kind() {
        for (status, body, want) in [
            (
                401,
                r#"{"error":{"message":"Incorrect API key provided: sk-12.","type":"invalid_request_error","code":"invalid_api_key"}}"#,
                Kind::Key,
            ),
            (
                400,
                r#"{"code":"invalid-argument","error":"Incorrect API key provided. You can obtain an API key from https://console.x.ai."}"#,
                Kind::Key,
            ),
            (
                400,
                r#"{"error":{"code":400,"message":"Please pass a valid API key","status":"INVALID_ARGUMENT"}}"#,
                Kind::Key,
            ),
            (
                401,
                r#"{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}"#,
                Kind::Key,
            ),
            (
                429,
                r#"{"error":{"message":"You exceeded your current quota","type":"insufficient_quota","code":"insufficient_quota"}}"#,
                Kind::Credit,
            ),
            (
                429,
                r#"{"error":{"message":"x","type":"insufficient_quota","code":"credit_balance_exhausted"}}"#,
                Kind::Credit,
            ),
            (
                402,
                r#"{"type":"error","error":{"type":"billing_error","message":"x"}}"#,
                Kind::Credit,
            ),
            (
                400,
                r#"{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low"}}"#,
                Kind::Credit,
            ),
            (
                429,
                r#"{"type":"error","error":{"type":"rate_limit_error","message":"x"}}"#,
                Kind::Busy,
            ),
            (
                529,
                r#"{"type":"error","error":{"type":"overloaded_error","message":"x"}}"#,
                Kind::Busy,
            ),
            (
                404,
                r#"{"error":{"message":"model 'x' not found"}}"#,
                Kind::Model,
            ),
            (500, "<html>", Kind::Server),
        ] {
            let e = failure(StatusCode::from_u16(status).unwrap(), body);
            assert_eq!(e.kind, want, "{body}");
            assert!(!e.detail.contains("sk-12"));
        }
    }
}
