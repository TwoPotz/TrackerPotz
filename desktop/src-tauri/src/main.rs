#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod http;
mod riot_client;

use tauri::{Emitter, WindowEvent};

fn main() {
    tauri::Builder::default()
        .manage(http::Client::new())
        .on_window_event(|window, event| {
            // Minimizar también llega como Resized. La interfaz deja de consultar mientras dure.
            if let WindowEvent::Resized(_) = event {
                let _ = window.emit("minimized", window.is_minimized().unwrap_or(false));
            }
        })
        .invoke_handler(tauri::generate_handler![http::http_request, riot_client::local_session])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar TrackerPotz");
}
