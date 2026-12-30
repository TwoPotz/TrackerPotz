//! Requests to Riot go through Rust because its servers don't allow CORS from a web page.

use std::{collections::HashMap, time::Duration};

use reqwest::{header::{HeaderMap, RETRY_AFTER}, redirect::Policy, Method, Url};
use serde::Serialize;
use tauri::State;

pub struct Client(reqwest::Client);

impl Client {
    pub fn new() -> Self {
        // No redirects: the token can't end up on a host outside the list.
        let client = reqwest::Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(15))
            .connect_timeout(Duration::from_secs(5))
            .build()
            .expect("HTTP client");
        Self(client)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Response {
    status: u16,
    text: String,
    /// The Retry-After header as it came, usually with a 429; the interface reads it.
    retry_after: Option<String>,
}

/// The interface can only talk to the game servers and the public catalog.
fn allowed(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "https"
        && url.port().is_none()
        && (host == "valorant-api.com" || host.ends_with(".a.pvp.net"))
}

/// Only the headers the app needs, and tokens never go to the catalog.
fn headers_allowed(url: &Url, headers: &HeaderMap) -> bool {
    let riot = url.host_str().is_some_and(|h| h.ends_with(".a.pvp.net"));
    headers.keys().all(|name| match name.as_str() {
        "content-type" => true,
        "authorization" | "x-riot-entitlements-jwt" | "x-riot-clientversion" | "x-riot-clientplatform" => riot,
        _ => false,
    })
}

#[tauri::command]
pub async fn http_request(
    client: State<'_, Client>,
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<Response, String> {
    let url = Url::parse(&url).map_err(|_| "Invalid URL")?;
    if !allowed(&url) {
        return Err("Host not allowed".into());
    }
    let method = match method.as_str() {
        "GET" => Method::GET,
        // Riot uses PUT to read names; it's the only path that needs it.
        "PUT" if url.path() == "/name-service/v2/players" => Method::PUT,
        _ => return Err("Method not allowed".into()),
    };
    let headers: HeaderMap = (&headers).try_into().map_err(|_| "Invalid headers")?;
    if !headers_allowed(&url, &headers) {
        return Err("Header not allowed".into());
    }
    let mut request = client.0.request(method, url).headers(headers);
    if let Some(body) = body {
        request = request.body(body);
    }
    // without_url: the path contains player IDs.
    let response = request.send().await.map_err(|e| e.without_url().to_string())?;
    let status = response.status().as_u16();
    let retry_after = response.headers().get(RETRY_AFTER).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let text = response.text().await.map_err(|e| e.without_url().to_string())?;
    Ok(Response { status, text, retry_after })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_allows_listed_hosts() {
        let ok = |u: &str| allowed(&Url::parse(u).unwrap());
        assert!(ok("https://glz-latam-1.na.a.pvp.net/core-game/v1/players/x"));
        assert!(ok("https://valorant-api.com/v1/version"));
        assert!(!ok("http://pd.na.a.pvp.net/x"));
        assert!(!ok("https://a.pvp.net.evil.io/x"));
        assert!(!ok("https://evila.pvp.net/x"));
        assert!(!ok("https://pd.na.a.pvp.net:8443/x"));
        assert!(!ok("https://pd.na.a.pvp.net@evil.io/x"));
        assert!(!ok("https://127.0.0.1/x"));
    }
    #[test]
    fn sends_tokens_only_to_riot() {
        let ok = |u: &str, name: &'static str| {
            headers_allowed(&Url::parse(u).unwrap(), &HeaderMap::from_iter([(name.parse().unwrap(), "x".parse().unwrap())]))
        };
        let (riot, catalog) = ("https://pd.na.a.pvp.net/x", "https://valorant-api.com/v1/version");
        assert!(ok(riot, "Authorization") && ok(riot, "X-Riot-Entitlements-JWT") && ok(riot, "Content-Type"));
        assert!(!ok(catalog, "Authorization") && !ok(catalog, "X-Riot-Entitlements-JWT"));
        assert!(!ok(riot, "Host") && !ok(riot, "Cookie"));
    }
}
