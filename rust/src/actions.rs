//! Action names/aliases — mirrors lib/actions.js in the Node build.

pub const CANONICAL_ACTIONS: &[&str] = &[
    "shutdown",
    "reboot",
    "halt",
    "suspend",
    "hibernate",
    "hybrid-sleep",
    "logoff",
    "lock",
    "awake",
    "abort",
    "status",
];

pub fn normalize_action(input: &str) -> Result<&'static str, String> {
    Ok(match input.trim().to_ascii_lowercase().as_str() {
        "shutdown" | "off" | "poweroff" | "power-off" | "power_off" => "shutdown",
        "reboot" | "restart" => "reboot",
        "halt" => "halt",
        "suspend" | "sleep" | "standby" => "suspend",
        "hibernate" => "hibernate",
        "hybrid-sleep" | "hybrid_sleep" | "hybridsleep" => "hybrid-sleep",
        "logoff" | "logout" | "log-out" | "signout" | "sign-out" => "logoff",
        "lock" => "lock",
        "awake" | "caffeine" | "keep-awake" | "keepawake" | "stay-awake" => "awake",
        "abort" | "cancel" | "stop" => "abort",
        "status" | "timer" | "timers" | "check" => "status",
        _ => {
            return Err(format!(
                "Unknown action \"{}\". Use one of: {} (aliases: off, poweroff, restart, sleep, caffeine, logout, cancel, timer)",
                input,
                CANONICAL_ACTIONS.join(", ")
            ))
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aliases() {
        assert_eq!(normalize_action("off").unwrap(), "shutdown");
        assert_eq!(normalize_action("PowerOff").unwrap(), "shutdown");
        assert_eq!(normalize_action("caffeine").unwrap(), "awake");
        assert_eq!(normalize_action("timer").unwrap(), "status");
        assert_eq!(normalize_action("timers").unwrap(), "status");
        assert_eq!(normalize_action("check").unwrap(), "status");
        assert_eq!(normalize_action("keep-awake").unwrap(), "awake");
        assert_eq!(normalize_action("restart").unwrap(), "reboot");
        assert!(normalize_action("explode").is_err());
    }
}
