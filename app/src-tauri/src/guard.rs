//! Request guard for the REST API when it is not running under the desktop shell.
//!
//! The browser build binds the REST server locally but may be reached by other
//! hosts (containers, LAN). The guard rejects cross-site browser requests so a
//! page on another origin cannot drive file operations against a running
//! instance. Native clients and same-origin pages are unaffected.

use axum::{
    extract::Request,
    http::{header, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};

fn authority(value: &str) -> &str {
    value.split("://").nth(1).unwrap_or(value).split('/').next().unwrap_or(value)
}

fn hostname(value: &str) -> &str {
    let authority = authority(value);
    if let Some(rest) = authority.strip_prefix('[') {
        return rest.split(']').next().unwrap_or(rest);
    }
    authority.rsplit_once(':').map(|(host, _)| host).unwrap_or(authority)
}

fn is_loopback(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1" || host == "0.0.0.0"
}

/// Decides whether a request may reach the API.
///
/// `origin` is the `Origin` header, `host` the `Host` header and `site` the
/// `Sec-Fetch-Site` value supplied by browsers.
pub fn permits(origin: Option<&str>, host: Option<&str>, site: Option<&str>, is_api: bool) -> bool {
    if !is_api {
        return true;
    }
    if site.is_some_and(|value| value.eq_ignore_ascii_case("cross-site")) {
        return false;
    }
    let Some(origin) = origin else {
        return true;
    };
    let origin_host = hostname(origin);
    if is_loopback(origin_host) {
        return true;
    }
    host.is_some_and(|host| origin_host.eq_ignore_ascii_case(hostname(host)))
}

pub fn cross_site_allowed() -> bool {
    matches!(std::env::var("ALLOW_CROSS_SITE"), Ok(value) if value == "1")
}

pub async fn local_only(request: Request, next: Next) -> Response {
    if !cross_site_allowed() {
        let headers = request.headers();
        let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
        let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
        let site = headers.get("sec-fetch-site").and_then(|v| v.to_str().ok());
        let is_api = request.uri().path().starts_with("/api/");
        if !permits(origin, host, site, is_api) {
            log::warn!(
                "Blocked cross-site API request from origin {:?} to host {:?}",
                origin,
                host
            );
            return (
                StatusCode::FORBIDDEN,
                "Cross-site requests are not permitted",
            )
                .into_response();
        }
    }
    next.run(request).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_cross_site_browser_requests() {
        assert!(!permits(
            Some("https://evil.example"),
            Some("localhost:8550"),
            Some("cross-site"),
            true
        ));
        assert!(!permits(
            Some("https://evil.example"),
            Some("localhost:8550"),
            None,
            true
        ));
        assert!(!permits(
            Some("https://evil.example"),
            Some("192.168.1.5:8550"),
            None,
            true
        ));
    }

    #[test]
    fn allows_local_development_same_origin_and_native_clients() {
        assert!(permits(
            Some("http://localhost:1420"),
            Some("localhost:8550"),
            Some("same-site"),
            true
        ));
        assert!(permits(
            Some("http://example.internal:8550"),
            Some("example.internal:8550"),
            Some("same-origin"),
            true
        ));
        assert!(permits(None, Some("localhost:8550"), None, true));
        assert!(permits(
            Some("https://evil.example"),
            Some("localhost:8550"),
            Some("cross-site"),
            false
        ));
    }
}
