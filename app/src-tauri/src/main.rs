use std::sync::Arc;
use std::io::{Read, Write};
use app_lib::{create_router, init_telegram_state, bandwidth::BandwidthManager, server, commands::try_auto_login, desktop};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let desktop_mode = args.iter().any(|arg| arg == "--desktop");
    let no_browser = args.iter().any(|arg| arg == "--no-browser");
    let parent_stdin = args.iter().any(|arg| arg == "--parent-stdin");
    if desktop_mode {
        desktop::configure()?;
    }
    env_logger::init();
    tokio::runtime::Builder::new_multi_thread().enable_all().build()?.block_on(run(desktop_mode, no_browser, parent_stdin))
}

async fn run(desktop_mode: bool, no_browser: bool, parent_stdin: bool) -> Result<(), Box<dyn std::error::Error>> {
    let telegram_state = init_telegram_state();
    let bw_manager = Arc::new(BandwidthManager::new());
    let port = if desktop_mode { desktop::PORT } else {
        std::env::var("PORT").ok().and_then(|p| p.parse::<u16>().ok()).unwrap_or(8550)
    };
    // Loopback by default. Containers and reverse proxies that must accept
    // remote clients opt in explicitly with HOST=0.0.0.0.
    let host = if desktop_mode {
        "127.0.0.1".to_string()
    } else {
        std::env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_string())
    };
    let addr = format!("{host}:{port}");
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    let state_for_actix = Arc::new(telegram_state.clone());
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        actix_rt::System::new().block_on(async move {
            match server::start_server(state_for_actix, server::STREAMING_PORT).await {
                Ok(server) => {
                    let _ = ready_tx.send(Ok(()));
                    let _ = server.await;
                }
                Err(e) => { let _ = ready_tx.send(Err(e)); }
            }
        });
    });
    tokio::time::timeout(std::time::Duration::from_secs(15), ready_rx).await???;
    let state_for_auto_login = telegram_state.clone();
    tokio::spawn(async move {
        if let Err(e) = try_auto_login(&state_for_auto_login).await {
            log::warn!("Startup auto-login attempt finished with error: {}", e);
        }
    });
    let app = create_router(telegram_state, bw_manager);
    println!("Telegram Drive running at http://{addr}. Close this console or press Ctrl+C to stop.");
    if parent_stdin {
        println!("TAURI_BACKEND_READY");
        std::io::stdout().flush()?;
    }
    if desktop_mode && !no_browser {
        if let Err(e) = desktop::open_browser() { eprintln!("Could not open browser: {e}. Open {}", desktop::URL); }
    }
    axum::serve(listener, app).with_graceful_shutdown(async move {
        if parent_stdin {
            let (closed_tx, closed_rx) = tokio::sync::oneshot::channel();
            std::thread::spawn(move || {
                let mut byte = [0u8; 1];
                let mut stdin = std::io::stdin().lock();
                while matches!(stdin.read(&mut byte), Ok(1)) {}
                let _ = closed_tx.send(());
            });
            tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = closed_rx => {} }
        } else {
            let _ = tokio::signal::ctrl_c().await;
        }
    }).await?;
    Ok(())
}
