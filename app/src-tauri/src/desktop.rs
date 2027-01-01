use axum::{extract::Request, http::{header, StatusCode}, middleware::Next, response::{IntoResponse, Response}, Json};
use std::{io, path::PathBuf};

pub const PORT: u16 = 8550;
pub const URL: &str = "http://localhost:8550/";

pub fn enabled() -> bool {
    matches!(std::env::var("TELEGRAM_DRIVE_DESKTOP").as_deref(), Ok("1"))
}

pub fn configure() -> io::Result<()> {
    if !cfg!(windows) {
        return Err(io::Error::new(io::ErrorKind::Unsupported, "Desktop launcher is currently Windows-only"));
    }
    let exe = std::env::current_exe()?;
    let base = exe.parent().ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Application directory missing"))?;
    let static_dir = base.join("dist");
    if !static_dir.join("index.html").is_file() {
        return Err(io::Error::new(io::ErrorKind::NotFound, "Packaged frontend is missing; reinstall or extract the full package"));
    }
    let data = match std::env::var_os("DATA_DIR") {
        Some(path) if !path.is_empty() => PathBuf::from(path),
        _ => PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "LOCALAPPDATA not found"))?).join("TelegramDrive").join("data"),
    };
    let data = if data.is_absolute() { data } else { std::env::current_dir()?.join(data) };
    std::fs::create_dir_all(&data)?;
    std::env::set_var("DATA_DIR", &data);
    std::env::set_var("STATIC_DIR", &static_dir);
    std::env::set_var("TELEGRAM_DRIVE_DESKTOP", "1");
    Ok(())
}

pub fn open_browser() -> io::Result<()> {
    std::process::Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", URL]).spawn()?;
    Ok(())
}

fn valid_host(value: &str) -> bool {
    matches!(value, "localhost:8550" | "127.0.0.1:8550")
}
pub fn valid_origin(value: &str) -> bool {
    matches!(value, "http://localhost:8550" | "http://127.0.0.1:8550")
}

pub async fn guard(req: Request, next: Next) -> Response {
    let headers = req.headers();
    let host_ok = headers.get(header::HOST).and_then(|v| v.to_str().ok()).is_some_and(valid_host);
    let origin_ok = headers.get(header::ORIGIN).map_or(true, |v| v.to_str().ok().is_some_and(valid_origin));
    let cross_site = headers.get("sec-fetch-site").and_then(|v| v.to_str().ok()).is_some_and(|v| matches!(v, "cross-site" | "same-site"));
    let is_api = req.uri().path().starts_with("/api/");
    let client_ok = !is_api || headers.get("x-telegram-drive-client").and_then(|v| v.to_str().ok()) == Some("local");
    if !host_ok || !origin_ok || cross_site || !client_ok {
        return (StatusCode::FORBIDDEN, "Local application requests only").into_response();
    }
    next.run(req).await
}

pub async fn pick_files() -> impl IntoResponse {
    if !enabled() || !cfg!(windows) {
        return (StatusCode::NOT_IMPLEMENTED, "Native picker is available in Windows desktop mode").into_response();
    }
    let output = tokio::task::spawn_blocking(|| {
        let script = r#"$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.OpenFileDialog; $dialog.Multiselect = $true; $dialog.Title = 'Choose files to upload'; if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { ConvertTo-Json -InputObject @($dialog.FileNames) -Compress } else { '[]' }; $dialog.Dispose()"#;
        let mut command = std::process::Command::new("powershell.exe");
        command.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", script]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        command.output()
    }).await;
    match output {
        Ok(Ok(result)) if result.status.success() => {
            match serde_json::from_slice::<Vec<String>>(&result.stdout) {
                Ok(paths) => Json(paths).into_response(),
                Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "File picker returned invalid output").into_response(),
            }
        }
        _ => (StatusCode::INTERNAL_SERVER_ERROR, "Unable to open Windows file picker").into_response(),
    }
}

pub fn download_path(name: &str) -> io::Result<PathBuf> {
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', ':']) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid download file name"));
    }
    let sanitized: String = name.chars().map(|c| if c.is_control() || "<>\"|?*".contains(c) { '_' } else { c }).collect();
    let sanitized = sanitized.trim_end_matches(['.', ' ']);
    if sanitized.is_empty() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid download file name"));
    }
    let root = PathBuf::from(std::env::var_os("DATA_DIR").ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "DATA_DIR not configured"))?).join("downloads");
    std::fs::create_dir_all(&root)?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis();
    for i in 0..100 {
        let folder = root.join(format!("{stamp}-{i}"));
        match std::fs::create_dir(&folder) {
            Ok(()) => return Ok(folder.join(sanitized)),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "Download directory unavailable"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_local_origins() {
        assert!(valid_host("localhost:8550"));
        assert!(valid_origin("http://127.0.0.1:8550"));
        assert!(!valid_host("example.com:8550"));
        assert!(!valid_origin("http://localhost:8000"));
        assert!(!valid_origin("http://localhost:8550.example.com"));
    }
}
