use std::process::{Command, Stdio};

fn run(args: &[&str]) -> (i32, String, String) {
    let out = Command::new(env!("CARGO_BIN_EXE_shutpc"))
        .args(args)
        .stdin(Stdio::null())
        .output()
        .expect("run shutpc");
    (
        out.status.code().unwrap_or(-1),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

#[test]
fn help_and_version() {
    let (code, out, _) = run(&["--help"]);
    assert_eq!(code, 0);
    assert!(out.contains("shutpc 90m"), "{out}");
    let (code, out, _) = run(&["--version"]);
    assert_eq!(code, 0);
    assert!(out.starts_with("shutpc "), "{out}");
}

#[test]
fn bare_and_explicit_forms() {
    for args in [
        vec!["90m"],
        vec!["--in", "90m"],
        vec!["shutdown", "--in", "90m"],
        vec!["in", "90m"],
        vec!["1.5h"],
    ] {
        let mut full: Vec<&str> = args.clone();
        full.extend(["--dry-run", "--no-sudo"]);
        let (code, out, err) = run(&full);
        assert_eq!(code, 0, "{args:?}: {out} {err}");
        assert!(out.contains("in 1h 30m"), "{args:?}: {out}");
    }
    let (code, out, _) = run(&["3400s", "--dry-run", "--no-sudo"]);
    assert_eq!(code, 0);
    assert!(out.contains("in 56m 40s"), "{out}");
}

#[test]
fn json_awake_and_aliases() {
    let (code, out, err) = run(&[
        "shutdown",
        "--in",
        "90m",
        "--dry-run",
        "--no-sudo",
        "--json",
    ]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("\"action\":\"shutdown\""), "{out}");
    assert!(out.contains("\"delaySec\":5400"), "{out}");
    assert!(out.contains("\"formattedDelay\":\"1h 30m\""), "{out}");

    for name in ["awake", "caffeine"] {
        let (code, out, _) = run(&[name, "--in", "2h", "--dry-run"]);
        assert_eq!(code, 0);
        assert!(out.contains("awake — keep awake for 2h"), "{name}: {out}");
    }
}

#[test]
fn timed_awake_releases() {
    // Real 1-second hold (harmless on every OS), countdown forced on.
    let (code, out, err) = run(&["awake", "--in", "1s", "--countdown"]);
    assert_eq!(code, 0, "{out} {err}");
    assert!(out.contains("left — awake until"), "{out}");
}

#[test]
fn timer_alias_shows_status_and_sets_timer() {
    for name in ["timer", "check"] {
        let (code, out, err) = run(&[name, "--dry-run", "--no-sudo"]);
        assert_eq!(code, 0, "{name}: {out} {err}");
        assert!(out.contains("▶ status"), "{name}: {out}");
    }
    let (code, out, err) = run(&["timer", "90m", "--dry-run", "--no-sudo"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("shutdown — in 1h 30m"), "{out}");
    // status --countdown is a watch mode now (not a usage error)
    let (code, _, err) = run(&["status", "--countdown", "--dry-run", "--no-sudo"]);
    assert_eq!(code, 0, "{err}");
}

#[cfg(unix)]
#[test]
fn ctrl_c_cancels_non_detach_countdown() {
    use std::process::Stdio;
    use std::time::Duration;
    let child = Command::new(env!("CARGO_BIN_EXE_shutpc"))
        .args(["lock", "--in", "60s", "--countdown", "--yes"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn shutpc");
    std::thread::sleep(Duration::from_millis(700));
    let pid = child.id().to_string();
    let _ = Command::new("kill").args(["-INT", &pid]).status();
    let out = child.wait_with_output().expect("wait shutpc");
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(out.status.code(), Some(130), "{text}");
    assert!(text.contains("Countdown cancelled"), "{text}");
}

#[test]
fn doctor_completions_and_errors() {
    let (code, out, _) = run(&["doctor", "--json"]);
    assert!(code == 0 || code == 1);
    assert!(out.contains("\"tool\":\"shutpc\""), "{out}");

    for (shell, marker) in [
        ("bash", "complete -F _shutpc"),
        ("zsh", "#compdef shutpc"),
        ("fish", "complete -c $cmd"),
        ("powershell", "Register-ArgumentCompleter"),
    ] {
        let (code, out, err) = run(&["completions", shell]);
        assert_eq!(code, 0, "{shell}: {err}");
        assert!(out.contains(marker), "{shell} marker missing");
    }
    assert_eq!(run(&["completions", "tcsh"]).0, 2);
    // Bare invocation: 2 (no action) normally, 0 (status) when a timer is
    // already active on this machine — 0.3.4 default behaviour.
    let bare = run(&[]).0;
    assert!(bare == 0 || bare == 2, "bare exit {bare}");
    assert_eq!(run(&["explode"]).0, 2);
    let (code, _, err) = run(&["shutdown", "--in", "90m", "--no-sudo"]);
    assert_eq!(code, 2);
    assert!(err.contains("refusing to run a power action"), "{err}");
}
