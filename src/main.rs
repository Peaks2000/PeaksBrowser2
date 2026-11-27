// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
use std::env;
use std::ffi::OsString;
use std::fs::DirBuilder;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

#[derive(Debug, Default, PartialEq, Eq)]
struct LaunchOptions {
    profile: Option<String>,
    address: Option<String>,
}

impl LaunchOptions {
    fn parse(args: impl IntoIterator<Item = OsString>) -> io::Result<Self> {
        let mut options = Self::default();
        for arg in args {
            let value = arg
                .into_string()
                .map_err(|_| invalid("Arguments must be Unicode"))?;
            if let Some(profile) = value.strip_prefix("--profile=") {
                if options.profile.is_some() || !valid_profile_name(profile) {
                    return Err(invalid(
                        "Use one profile name with 1–40 lowercase letters, digits or hyphens",
                    ));
                }
                options.profile = Some(profile.to_owned());
            } else if (value.starts_with("https://") || value.starts_with("http://"))
                && options.address.is_none()
                && !value.chars().any(char::is_control)
            {
                options.address = Some(value);
            } else {
                return Err(invalid(
                    "Usage: peaksbrowser2 [--profile=NAME] [HTTP(S) URL]",
                ));
            }
        }
        Ok(options)
    }

    fn command(self, directory: &Path, data: &Path) -> io::Result<Command> {
        let profile = match self.profile {
            Some(name) => data.join("profiles").join(format!("profile-{name}")),
            None => data.join("default"),
        };
        let mut builder = DirBuilder::new();
        builder.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.create(&profile)?;
        let engine = directory.join("runtime").join(engine_binary());
        if !engine.is_file() {
            return Err(io::Error::new(
                ErrorKind::NotFound,
                "The packaged Gecko runtime is missing",
            ));
        }

        let mut command = Command::new(engine);
        command
            .env_remove("XUL_APP_FILE")
            .arg("-app")
            .arg(directory.join("app/application.ini"))
            .arg("-profile")
            .arg(profile);
        if let Some(address) = self.address {
            command.arg("--peaks-url").arg(address);
        }
        Ok(command)
    }
}

fn valid_profile_name(name: &str) -> bool {
    (1..=40).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn engine_binary() -> &'static str {
    if cfg!(target_os = "windows") {
        "gecko-runtime.exe"
    } else if cfg!(target_os = "macos") {
        "Gecko.app/Contents/MacOS/gecko-runtime"
    } else {
        "gecko-runtime"
    }
}

fn data_directory() -> io::Result<PathBuf> {
    let path = if cfg!(target_os = "windows") {
        env::var_os("LOCALAPPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        env::var_os("HOME").map(|home| PathBuf::from(home).join("Library/Application Support"))
    } else {
        env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))
    };
    path.map(|path| path.join("PeaksBrowser2")).ok_or_else(|| {
        io::Error::new(
            ErrorKind::NotFound,
            "The user data directory is unavailable",
        )
    })
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(ErrorKind::InvalidInput, message)
}

fn run() -> io::Result<ExitCode> {
    let options = LaunchOptions::parse(env::args_os().skip(1))?;
    let executable = env::current_exe()?;
    let directory = executable.parent().ok_or(ErrorKind::NotFound)?;
    let mut command = options.command(directory, &data_directory()?)?;

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        Err(command.exec())
    }
    #[cfg(not(unix))]
    {
        let status = command.status()?;
        Ok(ExitCode::from(
            status.code().unwrap_or(1).clamp(0, 255) as u8
        ))
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => code,
        Err(error) => {
            eprintln!("PeaksBrowser2: {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> io::Result<LaunchOptions> {
        LaunchOptions::parse(args.iter().map(OsString::from))
    }

    #[test]
    fn accepts_a_named_profile_and_one_web_address() {
        assert_eq!(
            parse(&["--profile=study-1", "https://example.test/"]).unwrap(),
            LaunchOptions {
                profile: Some("study-1".into()),
                address: Some("https://example.test/".into())
            }
        );
    }

    #[test]
    fn rejects_engine_flags_path_traversal_and_privileged_urls() {
        for input in [
            &["--profile=../other"][..],
            &["-chrome"],
            &["about:settings"],
            &["https://example.test/\na"],
            &["--profile=one", "--profile=two"],
            &["https://one.test/", "https://two.test/"],
        ] {
            assert_eq!(parse(input).unwrap_err().kind(), ErrorKind::InvalidInput);
        }
    }
}
