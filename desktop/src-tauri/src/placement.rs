//! Remembers where the window was and whether it stays on top, in one small file next to WebView2's data.

use std::{path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, Window};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    x: i32,
    y: i32,
    /// Zero until the window has been placed once.
    width: u32,
    height: u32,
    maximized: bool,
    on_top: bool,
}

#[derive(Default)]
pub struct Placement(Mutex<Saved>);

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_local_data_dir().ok()?.join("window.json"))
}

/// The middle of the title bar has to be on a monitor, or the window couldn't be reached.
fn reachable(saved: &Saved, monitors: &[(PhysicalPosition<i32>, PhysicalSize<u32>)]) -> bool {
    let (x, y) = (i64::from(saved.x) + i64::from(saved.width / 2), i64::from(saved.y) + 15);
    saved.width > 0
        && saved.height > 0
        && monitors.iter().any(|(at, size)| {
            let (left, top) = (i64::from(at.x), i64::from(at.y));
            (left..left + i64::from(size.width)).contains(&x) && (top..top + i64::from(size.height)).contains(&y)
        })
}

/// Before the window is shown, so it doesn't jump.
pub fn restore(window: &WebviewWindow) {
    let text = file(window.app_handle()).and_then(|f| std::fs::read_to_string(f).ok());
    let Some(saved) = text.and_then(|t| serde_json::from_str::<Saved>(&t).ok()) else { return };
    let monitors: Vec<_> =
        window.available_monitors().unwrap_or_default().iter().map(|m| (*m.position(), *m.size())).collect();
    if reachable(&saved, &monitors) {
        // Position first: moving to a monitor with another scale changes the size.
        let _ = window.set_position(PhysicalPosition::new(saved.x, saved.y));
        let _ = window.set_size(PhysicalSize::new(saved.width, saved.height));
        if saved.maximized {
            let _ = window.maximize();
        }
    }
    if saved.on_top {
        let _ = window.set_always_on_top(true);
    }
    *window.state::<Placement>().0.lock().unwrap() = saved;
}

/// Keeps the last normal size and position, also when the window closes minimized or maximized.
pub fn track(window: &Window) {
    if window.is_minimized().unwrap_or(true) || !window.is_visible().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let (position, size) = (window.outer_position(), window.inner_size());
    let state = window.state::<Placement>();
    let mut saved = state.0.lock().unwrap();
    saved.maximized = maximized;
    if let (false, Ok(at), Ok(size)) = (maximized, position, size) {
        (saved.x, saved.y, saved.width, saved.height) = (at.x, at.y, size.width, size.height);
    }
}

pub fn save(window: &Window) {
    let saved = *window.state::<Placement>().0.lock().unwrap();
    if let (Some(file), Ok(text)) = (file(window.app_handle()), serde_json::to_string(&saved)) {
        let _ = std::fs::write(file, text);
    }
}

/// Keeps the window above the others, for playing in a window or with a second monitor. Without a
/// value it only answers whether it is on.
#[tauri::command]
pub fn on_top(window: Window, placement: State<'_, Placement>, value: Option<bool>) -> bool {
    if let Some(value) = value {
        if window.set_always_on_top(value).is_ok() {
            placement.0.lock().unwrap().on_top = value;
        }
    }
    let on_top = placement.0.lock().unwrap().on_top;
    on_top
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_a_place_that_is_no_longer_on_screen() {
        let screen = |x, y| (PhysicalPosition::new(x, y), PhysicalSize::new(1920, 1080));
        let at = |x, y| Saved { x, y, width: 440, height: 820, ..Default::default() };
        let both = [screen(0, 0), screen(-1920, 0)];
        assert!(reachable(&at(100, 100), &both));
        assert!(reachable(&at(-1900, 0), &both));
        assert!(!reachable(&at(-1900, 0), &both[..1]), "second monitor unplugged");
        assert!(!reachable(&at(-32000, -32000), &both), "where Windows puts minimized windows");
        assert!(!reachable(&at(100, 1070), &both));
        assert!(!reachable(&Saved::default(), &both));
    }

    #[test]
    fn accepts_a_file_from_another_version() {
        let saved: Saved = serde_json::from_str(r#"{"on_top":true,"other":1}"#).unwrap();
        assert_eq!(saved, Saved { on_top: true, ..Default::default() });
    }
}
