//! Lee la sesión ya abierta en el Riot Client a través de su API local.
//! No guarda nada: ni contraseña del cliente ni tokens tocan el disco.

use std::{path::PathBuf, time::Duration};

use serde::Serialize;
use serde_json::Value;

#[derive(Debug, PartialEq)]
struct Lockfile {
    port: u16,
    password: String,
}

/// Formato: nombre:pid:puerto:contraseña:protocolo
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

/// Valorant recibe su región como argumento de arranque; sin él, el juego no está abierto.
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
    // El Riot Client usa un certificado autofirmado. Este cliente solo habla con 127.0.0.1.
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

/// None si el Riot Client o Valorant están cerrados.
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
    fn lee_el_lockfile() {
        let lock = parse_lockfile("Riot Client:1234:51234:s3cr3t_-:https\n").unwrap();
        assert_eq!(lock, Lockfile { port: 51234, password: "s3cr3t_-".into() });
        assert_eq!(parse_lockfile(""), None);
        assert_eq!(parse_lockfile("a:b:no-es-puerto:c:https"), None);
    }

    #[test]
    fn obtiene_la_region_solo_de_valorant() {
        let args = |product: &str| json!({ "x": {
            "productId": product,
            "launchConfiguration": { "arguments": ["-foo", "-ares-deployment=latam"] }
        }});
        assert_eq!(parse_region(&args("valorant")).as_deref(), Some("latam"));
        assert_eq!(parse_region(&args("league_of_legends")), None);
        assert_eq!(parse_region(&json!({})), None);
    }

    #[tokio::test]
    async fn lockfile_viejo_con_el_cliente_cerrado() {
        let port = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
        assert!(read_session(Lockfile { port, password: "x".into() }).await.is_none());
    }
}
