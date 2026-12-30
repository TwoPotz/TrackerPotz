//! Reads the session already open in the Riot Client through its local API.
//! Stores nothing: neither the client password nor the tokens touch the disk.

use std::{path::PathBuf, sync::Mutex, time::Duration};

use reqwest::{redirect::Policy, Client};
use serde::Serialize;
use serde_json::Value;
use tauri::State;

#[derive(Clone, PartialEq)]
#[cfg_attr(test, derive(Debug))]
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

/// Launch ID and region of the open game. Valorant gets its region as a launch argument; without
/// it, the game isn't open.
fn parse_game(sessions: &Value) -> Option<(String, String)> {
    sessions.as_object()?.iter().filter(|(_, s)| s["productId"] == "valorant").find_map(|(id, s)| {
        let region = s["launchConfiguration"]["arguments"]
            .as_array()?
            .iter()
            .find_map(|a| a.as_str()?.strip_prefix("-ares-deployment="))?;
        Some((id.clone(), region.to_owned()))
    })
}

#[derive(Serialize)]
#[cfg_attr(test, derive(Debug, PartialEq))]
#[serde(tag = "state", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Reply {
    /// The Riot Client or Valorant is closed.
    Closed,
    /// The launch the interface already knows is still open.
    Same,
    Open { game_id: String, access_token: String, entitlement: String, puuid: String, region: String },
}

/// Connection to the Riot Client, kept while its lockfile doesn't change.
#[derive(Default)]
pub struct LocalApi(Mutex<Option<(Lockfile, Client)>>);

impl LocalApi {
    fn client(&self, lock: &Lockfile) -> Result<Client, String> {
        let mut cached = self.0.lock().unwrap();
        if let Some((_, client)) = cached.as_ref().filter(|(known, _)| known == lock) {
            return Ok(client.clone());
        }
        // The Riot Client uses a self-signed certificate. This client only talks to 127.0.0.1.
        let client = Client::builder()
            .danger_accept_invalid_certs(true)
            .no_proxy()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(4))
            .build()
            .map_err(|e| e.to_string())?;
        *cached = Some((lock.clone(), client.clone()));
        Ok(client)
    }
}

/// None if nothing listens on the port: the lockfile is left over from a client that crashed.
async fn get(client: &Client, lock: &Lockfile, path: &str) -> Result<Option<Value>, String> {
    let request = client.get(format!("https://127.0.0.1:{}{path}", lock.port)).basic_auth("riot", Some(&lock.password));
    let response = match request.send().await.and_then(|r| r.error_for_status()) {
        Err(e) if e.is_connect() => return Ok(None),
        other => other,
    };
    match response {
        Ok(r) => r.json().await.map(Some).map_err(|_| "Unexpected answer from the Riot Client".into()),
        Err(_) => Err("The Riot Client isn’t ready".into()),
    }
}

async fn read_session(api: &LocalApi, lock: Lockfile, known: Option<&str>) -> Result<Reply, String> {
    let client = api.client(&lock)?;
    let sessions = get(&client, &lock, "/product-session/v1/external-sessions").await?;
    let Some((game_id, region)) = sessions.as_ref().and_then(parse_game) else { return Ok(Reply::Closed) };
    if known == Some(&game_id) {
        return Ok(Reply::Same);
    }
    let Some(token) = get(&client, &lock, "/entitlements/v1/token").await? else { return Ok(Reply::Closed) };
    let field = |name: &str| {
        token[name].as_str().filter(|s| !s.is_empty()).map(str::to_owned).ok_or("The Riot Client isn’t signed in yet")
    };
    Ok(Reply::Open {
        access_token: field("accessToken")?,
        entitlement: field("token")?,
        puuid: field("subject")?,
        game_id,
        region,
    })
}

/// `known` is the launch the interface already has a session for. If it's still open, one request
/// is enough and the tokens don't travel again. An error means "try again", not "closed".
#[tauri::command]
pub async fn local_session(api: State<'_, LocalApi>, known: Option<String>) -> Result<Reply, String> {
    let lock = lockfile_path().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| parse_lockfile(&t));
    match lock {
        Some(lock) => read_session(&api, lock, known.as_deref()).await,
        None => Ok(Reply::Closed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn lock(port: u16) -> Lockfile {
        Lockfile { port, password: "x".into() }
    }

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
        assert_eq!(parse_game(&args("valorant")), Some(("x".into(), "latam".into())));
        assert_eq!(parse_game(&args("league_of_legends")), None);
        assert_eq!(parse_game(&json!({})), None);
    }

    #[test]
    fn reuses_the_connection_until_the_lockfile_changes() {
        let api = LocalApi::default();
        let port = |api: &LocalApi| api.0.lock().unwrap().as_ref().map(|(l, _)| l.port);
        api.client(&lock(1)).unwrap();
        assert_eq!(port(&api), Some(1));
        api.client(&lock(2)).unwrap();
        assert_eq!(port(&api), Some(2));
    }

    #[tokio::test]
    async fn stale_lockfile_with_the_client_closed() {
        let port = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
        assert_eq!(read_session(&LocalApi::default(), lock(port), None).await, Ok(Reply::Closed));
    }
}
