// No console window behind the game
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{webview::NewWindowResponse, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const GAME_HOST: &str = "cropxe.rwaft.live";

/// Laptops with two graphics cards otherwise give a webview the weak one. With only one card this
/// changes nothing. The rest is what Tauri passes by itself, which setting anything here replaces.
const BROWSER_ARGS: &str = "--force_high_performance_gpu --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

/// F11 or Alt+Enter for fullscreen, which a webview does not have by itself.
const SHORTCUTS: &str = r#"
addEventListener('keydown', async (event) => {
  if (event.repeat || !(event.code === 'F11' || (event.code === 'Enter' && event.altKey))) return
  event.preventDefault()
  event.stopImmediatePropagation()
  const { invoke } = window.__TAURI_INTERNALS__
  const value = !(await invoke('plugin:window|is_fullscreen', { label: 'main' }))
  await invoke('plugin:window|set_fullscreen', { label: 'main', value })
}, true)
"#;

/// The game itself, and the page in ../ui that opens it.
fn belongs_here(url: &Url) -> bool {
    matches!(url.host_str(), Some(GAME_HOST | "tauri.localhost")) || matches!(url.scheme(), "tauri" | "about" | "blob" | "data")
}

/// Opens a link in the player's own browser.
fn open_outside(url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
}

fn main() {
    tauri::Builder::default()
        // Opening it a second time brings the first one forward
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Cropxe")
                .inner_size(1280.0, 720.0)
                .min_inner_size(800.0, 450.0)
                .center()
                .maximized(true)
                .background_color(tauri::window::Color(11, 21, 38, 255))
                .additional_browser_args(BROWSER_ARGS)
                .initialization_script(SHORTCUTS)
                .on_navigation(|url| {
                    let here = belongs_here(url);
                    if !here {
                        open_outside(url);
                    }
                    here
                })
                .on_new_window(|url, _| {
                    open_outside(&url);
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("could not start Cropxe");
}
