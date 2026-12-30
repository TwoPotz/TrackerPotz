//! Requests to Riot go through Rust because its servers don't allow CORS from a web page.

use std::{collections::HashMap, time::Duration};

use reqwest::{header::HeaderMap, redirect::Policy, Method, Url};
use serde::Serialize;
use tauri::State;

pub struct Client(reqwest::Client);

impl Client {
    pub fn new() -> Self {
        // No redirects: the token can't end up on a host outside the list.
        let client = reqwest::Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(15))
            .build()
            .expect("HTTP client");
        Self(client)
    }
}

#[derive(Serialize)]
pub struct Response {
    status: u16,
    text: String,
}

/// The interface can only talk to the game servers and the public catalog.
fn allowed(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "https"
        && url.port().is_none()
        && (host == "valorant-api.com" || host.ends_with(".a.pvp.net"))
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
    let mut request = client.0.request(method, url).headers(headers);
    if let Some(body) = body {
        request = request.body(body);
    }
    // without_url: the path contains player IDs.
    let response = request.send().await.map_err(|e| e.without_url().to_string())?;
    let status = response.status().as_u16();
    let text = response.text().await.map_err(|e| e.without_url().to_string())?;
    Ok(Response { status, text })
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
}
