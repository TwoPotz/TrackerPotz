#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod http;
mod low_impact;
mod placement;
mod riot_client;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{Emitter, Manager, Window, WindowEvent};

static MINIMIZED: AtomicBool = AtomicBool::new(false);

/// Minimizing also arrives as Resized, and so does every step of dragging a border: only changes count.
fn follow_minimize(window: &Window) {
    let minimized = window.is_minimized().unwrap_or(false);
    if MINIMIZED.swap(minimized, Ordering::Relaxed) == minimized {
        return;
    }
    low_impact::rest(window, minimized);
    // The interface stops polling while it lasts.
    let _ = window.emit("minimized", minimized);
}

fn main() {
    low_impact::yield_to_the_game();
    // Tauri would start one thread per processor. Two are plenty for a handful of requests.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("async runtime");
    tauri::async_runtime::set(runtime.handle().clone());

    tauri::Builder::default()
        .manage(http::Client::new())
        .manage(riot_client::LocalApi::default())
        .manage(placement::Placement::default())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                placement::restore(&window);
                window.show()?;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Resized(_) = event {
                follow_minimize(window);
            }
            match event {
                WindowEvent::Resized(_) | WindowEvent::Moved(_) => placement::track(window),
                WindowEvent::CloseRequested { .. } => placement::save(window),
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            http::http_request,
            riot_client::local_session,
            placement::on_top
        ])
        .run(tauri::generate_context!())
        .expect("could not start TrackerPotz");
}
