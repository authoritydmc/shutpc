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
    assert_eq!(run(&[]).0, 2);
    assert_eq!(run(&["explode"]).0, 2);
    let (code, _, err) = run(&["shutdown", "--in", "90m", "--no-sudo"]);
    assert_eq!(code, 2);
    assert!(err.contains("refusing to run a power action"), "{err}");
}
