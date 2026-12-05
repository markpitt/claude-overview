//! Shared network and file safety rules.
//!
//! - The `CLAUDE_OVERVIEW_*_BASE` and `CLAUDE_OVERVIEW_UPDATE_URL` test
//!   overrides only work in debug builds, or in a release build made with
//!   the `test-overrides` feature. Shipped installers ignore them.
//! - Clients that carry a key or token refuse plain `http` and never follow
//!   a redirect, so a key can only reach the host it was sent to.
//! - The app's data folder and the files in it are private to the user.

use std::path::Path;
use std::time::Duration;

/// Whether test overrides are honoured in this build.
pub const OVERRIDES: bool = cfg!(any(debug_assertions, feature = "test-overrides"));

/// The value of a test override, when this build honours them and it is set.
pub fn override_var(name: &str) -> Option<String> {
    if !OVERRIDES {
        return None;
    }
    std::env::var(name).ok().filter(|s| !s.is_empty())
}

fn user_agent() -> &'static str {
    concat!("claude-overview/", env!("CARGO_PKG_VERSION"))
}

/// A client for requests that carry a key or token: `https` only (unless test
/// overrides are on) and no redirects.
pub fn keyed_client(timeout: Duration) -> reqwest::Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(user_agent())
        .timeout(timeout)
        .https_only(!OVERRIDES)
        .redirect(reqwest::redirect::Policy::none())
        .build()
}

/// A client for keyless requests (the status feed): `https` only (unless test
/// overrides are on), with reqwest's usual redirect handling.
pub fn public_client(timeout: Duration) -> reqwest::Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(user_agent())
        .timeout(timeout)
        .https_only(!OVERRIDES)
        .build()
}

/// Only `https` links (and `http`, which the opener upgrades or the browser
/// handles) may be opened from data that came off the network.
pub fn web_url(url: &str) -> Option<String> {
    let lower = url.trim().to_ascii_lowercase();
    (lower.starts_with("https://") || lower.starts_with("http://")).then(|| url.trim().to_string())
}

/// Creates `dir` (and its parents) and makes it readable by the user only.
pub fn private_dir(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    restrict(dir, 0o700)
}

/// Makes an existing file readable and writable by the user only.
pub fn private_file(path: &Path) -> std::io::Result<()> {
    restrict(path, 0o600)
}

/// Writes `bytes` to a new file that only the user can read.
pub fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path)?;
    f.write_all(bytes)?;
    // `mode` only applies when the file is created; tighten an older one too.
    restrict(path, 0o600)
}

#[cfg(unix)]
fn restrict(path: &Path, mode: u32) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
}

#[cfg(not(unix))]
fn restrict(_path: &Path, _mode: u32) -> std::io::Result<()> {
    // Windows keeps per-user app data under the user's own profile.
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_links_pass() {
        assert_eq!(web_url("https://github.com/a/b/pull/1").as_deref(), Some("https://github.com/a/b/pull/1"));
        assert_eq!(web_url(" HTTP://stspg.io/x ").as_deref(), Some("HTTP://stspg.io/x"));
        assert_eq!(web_url("file:///etc/passwd"), None);
        assert_eq!(web_url("javascript:alert(1)"), None);
        assert_eq!(web_url("smb://host/share"), None);
        assert_eq!(web_url(""), None);
    }

    #[test]
    fn unset_overrides_fall_back() {
        assert_eq!(override_var("CLAUDE_OVERVIEW_SURELY_UNSET_VAR"), None);
    }

    #[cfg(unix)]
    #[test]
    fn private_files_and_folders_are_user_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("co-net-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        private_dir(&dir.join("inner")).unwrap();
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&dir.join("inner")), 0o700);
        let f = dir.join("inner").join("m.json");
        write_private(&f, b"{}").unwrap();
        assert_eq!(mode(&f), 0o600);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
