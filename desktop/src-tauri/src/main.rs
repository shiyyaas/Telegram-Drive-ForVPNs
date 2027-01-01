#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, io::{BufRead, BufReader}, net::{SocketAddr, TcpStream}, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::{mpsc, Mutex}, thread, time::{Duration, Instant}};
use std::os::windows::process::CommandExt;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent, DragDropEvent, RunEvent, menu::{Menu, MenuItem}, tray::TrayIconBuilder, webview::{NewWindowResponse, PageLoadEvent}};

const APP_URL: &str = "http://localhost:8550/";
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct Backend(Option<Child>);
impl Backend {
    fn stop(&mut self) {
        if let Some(mut child) = self.0.take() {
            drop(child.stdin.take());
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline {
                if matches!(child.try_wait(), Ok(Some(_))) { return; }
                thread::sleep(Duration::from_millis(100));
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
impl Drop for Backend {
    fn drop(&mut self) { self.stop(); }
}
fn local_dir() -> std::io::Result<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
        .map(|p| p.join("TelegramDrive"))
        .ok_or_else(|| std::io::Error::other("LOCALAPPDATA is unavailable"))
}
fn log_dir() -> std::io::Result<PathBuf> {
    let path = local_dir()?.join("logs");
    fs::create_dir_all(&path)?;
    Ok(path)
}
fn start_backend(payload: &Path) -> Result<Backend, Box<dyn std::error::Error>> {
    for port in [8550, 14201] {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
            return Err(format!("Port {port} is already in use. Close the existing Telegram Drive server or other application and retry.").into());
        }
    }
    let logs = log_dir()?;
    let data = match std::env::var_os("DATA_DIR") {
        Some(p) if !p.is_empty() => {
            let path = PathBuf::from(p);
            if path.is_absolute() { path } else { std::env::current_dir()?.join(path) }
        }
        _ => local_dir()?.join("data"),
    };
    let child = Command::new(payload.join("TelegramDriveBackend.exe"))
        .args(["--desktop", "--no-browser", "--parent-stdin"])
        .current_dir(payload)
        .env("DATA_DIR", data)
        .env("RUST_LOG", "error")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::from(fs::File::create(logs.join("backend-error.log"))?))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()?;
    let mut backend = Backend(Some(child));
    let stdout = backend.0.as_mut().unwrap().stdout.take().ok_or("Backend stdout unavailable")?;
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line == "TAURI_BACKEND_READY" { let _ = tx.send(()); }
        }
    });
    rx.recv_timeout(Duration::from_secs(25)).map_err(|_| "Backend failed to start. See local logs in TelegramDrive/logs.")?;
    if backend.0.as_mut().unwrap().try_wait()?.is_some() {
        return Err("Backend exited during startup".into());
    }
    Ok(backend)
}

fn local_url(url: &tauri::Url) -> bool {
    url.scheme() == "http" && url.host_str() == Some("localhost") && url.port() == Some(8550) && url.username().is_empty() && url.password().is_none()
}

fn open_https(url: &tauri::Url) {
    if url.scheme() == "https" && url.username().is_empty() && url.password().is_none() {
        let _ = Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", url.as_str()])
            .creation_flags(CREATE_NO_WINDOW).spawn();
    }
}

#[link(name = "user32")]
extern "system" { fn MessageBoxW(hwnd: isize, text: *const u16, caption: *const u16, kind: u32) -> i32; }
fn report_error(message: &str) {
    let text: Vec<u16> = message.encode_utf16().chain([0]).collect();
    let title: Vec<u16> = "Telegram Drive".encode_utf16().chain([0]).collect();
    unsafe { MessageBoxW(0, text.as_ptr(), title.as_ptr(), 0x10); }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let smoke = std::env::var_os("TD_SMOKE_MARKER").map(PathBuf::from);
    let app = tauri::Builder::default()
        .setup(move |app| {
            let payload = app.path().resource_dir()?.join("payload");
            let backend = start_backend(&payload)?;
            app.manage(Mutex::new(backend));
            let marker = smoke.clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(APP_URL.parse()?))
                .title("Telegram Drive")
                .inner_size(1150.0, 720.0)
                .min_inner_size(800.0, 540.0)
                .center()
                .data_directory(local_dir()?.join("webview"))
                .on_navigation(|url| {
                    if local_url(url) { true } else { open_https(url); false }
                })
                .on_new_window(|url, _| { open_https(&url); NewWindowResponse::Deny })
                .on_page_load(move |_, event| {
                    if event.event() == PageLoadEvent::Finished && local_url(event.url()) {
                        if let Some(path) = &marker { let _ = fs::write(path, "webview-loaded"); }
                    }
                })
                .build()?;
            let win = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                    if win.url().is_ok_and(|url| local_url(&url)) {
                        let files: Vec<String> = paths.iter().filter(|p| p.is_file()).map(|p| p.to_string_lossy().into_owned()).collect();
                        if !files.is_empty() {
                            if let Ok(json) = serde_json::to_string(&files) {
                                let _ = win.eval(format!("window.dispatchEvent(new CustomEvent('td-native-drop', {{detail:{json}}}));"));
                            }
                        }
                    }
                }
            });
            let show = MenuItem::with_id(app, "show", "Show Telegram Drive", true, None::<&str>)?;
            let hide = MenuItem::with_id(app, "hide", "Hide window", true, None::<&str>)?;
            let updates = MenuItem::with_id(app, "updates", "Check for updates", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &hide, &updates, &quit])?;
            let mut tray = TrayIconBuilder::new().menu(&menu).tooltip("Telegram Drive");
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            tray.on_menu_event(|app, event| match event.id.as_ref() {
                "show" => { if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.unminimize(); let _ = w.set_focus(); } },
                "hide" => { if let Some(w) = app.get_webview_window("main") { let _ = w.hide(); } },
                "updates" => { if let Ok(u) = "https://github.com/shiyyaas/Telegram-Drive-ForVPNs/releases".parse() { open_https(&u); } },
                "quit" => app.exit(0),
                _ => {}
            }).build(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())?;
    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(state) = handle.try_state::<Mutex<Backend>>() {
                if let Ok(mut backend) = state.lock() { backend.stop(); }
            }
        }
    });
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        let message = format!("Telegram Drive could not start: {error}");
        if let Ok(dir) = log_dir() { let _ = fs::write(dir.join("launcher-error.log"), &message); }
        if std::env::var_os("TD_SMOKE_MARKER").is_none() { report_error(&message); }
        std::process::exit(1);
    }
}
