// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

use std::net::{IpAddr, Ipv6Addr};

const ABI_VERSION: u32 = 1;

#[derive(Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
enum Surface {
    Web = 1,
    Internal = 2,
}

#[derive(Clone, Copy)]
#[repr(u32)]
enum Command {
    LoadWeb = 1,
    Back = 2,
    Forward = 3,
    Reload = 4,
    Find = 5,
    FindNext = 6,
    FindPrevious = 7,
    Focus = 8,
    OpenSettings = 9,
    OpenDownloads = 10,
}

impl Command {
    fn from_raw(value: u32) -> Option<Self> {
        Some(match value {
            1 => Self::LoadWeb,
            2 => Self::Back,
            3 => Self::Forward,
            4 => Self::Reload,
            5 => Self::Find,
            6 => Self::FindNext,
            7 => Self::FindPrevious,
            8 => Self::Focus,
            9 => Self::OpenSettings,
            10 => Self::OpenDownloads,
            _ => return None,
        })
    }

    fn allowed(self, surface: u32, has_value: bool) -> bool {
        match self {
            Self::LoadWeb | Self::Find | Self::FindNext | Self::FindPrevious => {
                surface == Surface::Web as u32 && has_value
            }
            Self::Back | Self::Forward | Self::Reload | Self::Focus => {
                surface == Surface::Web as u32
            }
            Self::OpenSettings | Self::OpenDownloads => surface == Surface::Internal as u32,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
enum AddressPlan {
    Reject = 0,
    Exact = 1,
    AddHttp = 2,
}

fn web_scheme(scheme: &str) -> bool {
    scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https")
}

fn uri_scheme_syntax(scheme: &str) -> bool {
    let mut characters = scheme.bytes();
    characters
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic())
        && characters.all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'-' | b'.'))
}

fn address_plan(input: &str, infer_scheme: bool) -> AddressPlan {
    let input = input.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
    if input.is_empty() || input.chars().any(|c| c.is_ascii_control()) {
        return AddressPlan::Reject;
    }
    if let Some((scheme, _)) = input
        .split_once("://")
        .filter(|(scheme, _)| uri_scheme_syntax(scheme))
    {
        return if web_scheme(scheme) {
            AddressPlan::Exact
        } else {
            AddressPlan::Reject
        };
    }

    let scheme = input.split_once(':').map_or("", |(scheme, _)| scheme);
    if !infer_scheme {
        return if web_scheme(scheme) {
            AddressPlan::Exact
        } else {
            AddressPlan::Reject
        };
    }
    const INTERNAL_SCHEMES: [&str; 8] = [
        "javascript",
        "data",
        "file",
        "chrome",
        "resource",
        "about",
        "moz-extension",
        "view-source",
    ];
    if INTERNAL_SCHEMES
        .iter()
        .any(|blocked| scheme.eq_ignore_ascii_case(blocked))
    {
        return AddressPlan::Reject;
    }
    AddressPlan::AddHttp
}

fn is_local_literal(host: &str) -> bool {
    if host.eq_ignore_ascii_case("localhost") {
        return true;
    }
    let unbracketed = host
        .strip_prefix('[')
        .and_then(|value| value.strip_suffix(']'))
        .unwrap_or(host);
    match unbracketed.parse::<IpAddr>() {
        Ok(IpAddr::V4(address)) => address.is_loopback() || address.is_private(),
        Ok(IpAddr::V6(address)) => {
            if let Some(v4) = address.to_ipv4_mapped() {
                return v4.is_loopback() || v4.is_private();
            }
            address == Ipv6Addr::LOCALHOST
                || address.is_unique_local()
                || address.is_unicast_link_local()
        }
        Err(_) => false,
    }
}

fn connection_label(scheme: u32, host: &str, secure: bool) -> u32 {
    match scheme {
        1 if is_local_literal(host) => 2,
        1 => 1,
        2 if secure => 3,
        _ => 0,
    }
}

unsafe fn check_text(data: *const u16, length: usize, check: impl FnOnce(&str) -> u32) -> u32 {
    if data.is_null() || length > isize::MAX as usize / size_of::<u16>() {
        return 0;
    }
    // The shell owns a pinned, initialized UTF-16 buffer for this call. No pointer
    // or reference crosses the return boundary.
    let units = unsafe { std::slice::from_raw_parts(data, length) };
    String::from_utf16(units).map_or(0, |value| check(&value))
}

#[unsafe(no_mangle)]
pub extern "C" fn peaks_gecko_abi_version() -> u32 {
    ABI_VERSION
}

/// # Safety
/// The caller must supply a readable UTF-16 buffer of length code units.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn peaks_gecko_address_plan(
    data: *const u16,
    length: usize,
    infer_scheme: u32,
) -> u32 {
    unsafe {
        check_text(data, length, |input| {
            address_plan(input, infer_scheme != 0) as u32
        })
    }
}

/// # Safety
/// The caller must supply a readable UTF-16 buffer of length code units.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn peaks_gecko_web_scheme(
    data: *const u16,
    length: usize,
    has_credentials: u32,
) -> u32 {
    unsafe {
        check_text(data, length, |scheme| {
            u32::from(has_credentials == 0 && web_scheme(scheme))
        })
    }
}

/// # Safety
/// The caller must supply a readable UTF-16 buffer of length code units.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn peaks_gecko_remote_type(data: *const u16, length: usize) -> u32 {
    unsafe {
        check_text(data, length, |remote_type| {
            u32::from(remote_type.starts_with("web"))
        })
    }
}

/// # Safety
/// The caller must supply a readable UTF-16 buffer of length code units.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn peaks_gecko_connection(
    data: *const u16,
    length: usize,
    scheme: u32,
    secure: u32,
) -> u32 {
    unsafe {
        check_text(data, length, |host| {
            connection_label(scheme, host, secure != 0)
        })
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn peaks_gecko_dispatch(
    command: u32,
    surface: u32,
    has_value: u32,
    invoke_gecko: Option<extern "C" fn(u32) -> u32>,
) -> u32 {
    let (Some(command), Some(invoke_gecko)) = (Command::from_raw(command), invoke_gecko) else {
        return 0;
    };
    if !command.allowed(surface, has_value != 0) {
        return 0;
    }
    u32::from(invoke_gecko(command as u32) != 0)
}

const NOTIFY_NAVIGATION: u32 = 1;
const STORE_LOCATION: u32 = 2;
const NOTIFY_TITLE: u32 = 4;
const SAVE_SESSION: u32 = 8;

#[unsafe(no_mangle)]
pub extern "C" fn peaks_gecko_progress(event: u32, top_level: u32, web_location: u32) -> u32 {
    match event {
        1 if top_level != 0 => {
            NOTIFY_NAVIGATION | SAVE_SESSION | if web_location != 0 { STORE_LOCATION } else { 0 }
        }
        2 => NOTIFY_NAVIGATION,
        3 if top_level != 0 => NOTIFY_NAVIGATION | NOTIFY_TITLE,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn address_plans_allow_web_navigation_and_reject_privileged_schemes() {
        assert_eq!(
            address_plan("example.test/https://site.test", true),
            AddressPlan::AddHttp
        );
        assert_eq!(
            address_plan(" https://example.test ", true),
            AddressPlan::Exact
        );
        assert_eq!(address_plan("localhost:8000", true), AddressPlan::AddHttp);
        assert_eq!(address_plan("[::1]:8000", true), AddressPlan::AddHttp);
        assert_eq!(address_plan("example.test", false), AddressPlan::Reject);
        assert_eq!(
            address_plan("https://exa\nmple.test", true),
            AddressPlan::Reject
        );
        for input in [
            "about:settings",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "chrome://peaks/content/shell.xhtml",
        ] {
            assert_eq!(address_plan(input, true), AddressPlan::Reject);
        }
    }

    #[test]
    fn commands_are_routed_to_their_own_surface() {
        extern "C" fn echo(command: u32) -> u32 {
            command
        }
        assert_eq!(
            peaks_gecko_dispatch(
                Command::LoadWeb as u32,
                Surface::Internal as u32,
                1,
                Some(echo)
            ),
            0
        );
        assert_eq!(
            peaks_gecko_dispatch(Command::LoadWeb as u32, Surface::Web as u32, 0, Some(echo)),
            0
        );
        assert_eq!(
            peaks_gecko_dispatch(Command::LoadWeb as u32, Surface::Web as u32, 1, Some(echo)),
            1
        );
        assert_eq!(
            peaks_gecko_dispatch(
                Command::OpenSettings as u32,
                Surface::Web as u32,
                0,
                Some(echo)
            ),
            0
        );
        assert_eq!(
            peaks_gecko_dispatch(
                Command::OpenSettings as u32,
                Surface::Internal as u32,
                0,
                Some(echo)
            ),
            1
        );
        assert_eq!(
            peaks_gecko_dispatch(99, Surface::Web as u32, 1, Some(echo)),
            0
        );
    }

    #[test]
    fn connection_labels_do_not_treat_hostnames_as_local_or_untrusted_tls_as_secure() {
        for host in [
            "127.0.0.1",
            "localhost",
            "172.16.0.1",
            "[::1]",
            "fd00::1",
            "::ffff:192.168.1.1",
        ] {
            assert_eq!(connection_label(1, host, false), 2, "{host}");
        }
        for host in ["172.32.0.1", "192.168.1.1.example.test", "some.local"] {
            assert_eq!(connection_label(1, host, false), 1, "{host}");
        }
        assert_eq!(connection_label(2, "example.test", false), 0);
        assert_eq!(connection_label(2, "example.test", true), 3);
    }

    #[test]
    fn progress_does_not_promote_subframes_to_tab_navigation() {
        assert_eq!(peaks_gecko_progress(1, 0, 1), 0);
        assert_eq!(
            peaks_gecko_progress(1, 1, 0),
            NOTIFY_NAVIGATION | SAVE_SESSION
        );
        assert_eq!(
            peaks_gecko_progress(1, 1, 1),
            NOTIFY_NAVIGATION | STORE_LOCATION | SAVE_SESSION
        );
        assert_eq!(
            peaks_gecko_progress(3, 1, 0),
            NOTIFY_NAVIGATION | NOTIFY_TITLE
        );
    }
}
