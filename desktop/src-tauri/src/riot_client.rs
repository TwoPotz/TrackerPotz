//! Reads the session already open in the Riot Client through its local API.
//! Stores nothing: neither the client password nor the tokens touch the disk.

use std::{path::PathBuf, time::Duration};

use serde::Serialize;
use serde_json::Value;

#[derive(Debug, PartialEq)]
struct Lockfile {
    port: u16,
    password: String,
}

/// Format: name:pid:port:password:protocol
fn parse_lockfile(text: &str) -> Option<Lockfile> {
    let parts: Vec<&str> = text.trim().split(':').collect();
    match parts[..] {
        [_, _, port, password, _] => Some(Lockfile { port: port.parse().ok()?, password: password.into() }),
        _ => None,
    }
}

fn lockfile_path() -> Option<PathBuf> {
    let base = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    Some(base.join("Riot Games").join("Riot Client").join("Config").join("lockfile"))
}

/// Valorant gets its region as a launch argument; without it, the game isn't open.
fn parse_region(sessions: &Value) -> Option<String> {
    sessions
        .as_object()?
        .values()
        .filter(|s| s["productId"] == "valorant")
        .flat_map(|s| s["launchConfiguration"]["arguments"].as_array().into_iter().flatten())
        .find_map(|a| a.as_str()?.strip_prefix("-ares-deployment=").map(str::to_owned))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSession {
    access_token: String,
    entitlement: String,
    puuid: String,
    region: String,
}

async fn read_session(lock: Lockfile) -> Option<LocalSession> {
    // The Riot Client uses a self-signed certificate. This client only talks to 127.0.0.1.
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(4))
        .build()
        .ok()?;
    let get = |path: &str| {
        let request = client
            .get(format!("https://127.0.0.1:{}{path}", lock.port))
            .basic_auth("riot", Some(&lock.password));
        async move { request.send().await.ok()?.error_for_status().ok()?.json::<Value>().await.ok() }
    };
    let region = parse_region(&get("/product-session/v1/external-sessions").await?)?;
    let token = get("/entitlements/v1/token").await?;
    let field = |name: &str| token[name].as_str().filter(|s| !s.is_empty()).map(str::to_owned);
    Some(LocalSession {
        access_token: field("accessToken")?,
        entitlement: field("token")?,
        puuid: field("subject")?,
        region,
    })
}

/// None if the Riot Client or Valorant is closed.
#[tauri::command]
pub async fn local_session() -> Option<LocalSession> {
    let text = std::fs::read_to_string(lockfile_path()?).ok()?;
    read_session(parse_lockfile(&text)?).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_lockfile() {
        let lock = parse_lockfile("Riot Client:1234:51234:s3cr3t_-:https\n").unwrap();
        assert_eq!(lock, Lockfile { port: 51234, password: "s3cr3t_-".into() });
        assert_eq!(parse_lockfile(""), None);
        assert_eq!(parse_lockfile("a:b:not-a-port:c:https"), None);
    }

    #[test]
    fn gets_the_region_only_from_valorant() {
        let args = |product: &str| json!({ "x": {
            "productId": product,
            "launchConfiguration": { "arguments": ["-foo", "-ares-deployment=latam"] }
        }});
        assert_eq!(parse_region(&args("valorant")).as_deref(), Some("latam"));
        assert_eq!(parse_region(&args("league_of_legends")), None);
        assert_eq!(parse_region(&json!({})), None);
    }

    #[tokio::test]
    async fn stale_lockfile_with_the_client_closed() {
        let port = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
        assert!(read_session(Lockfile { port, password: "x".into() }).await.is_none());
    }
}
