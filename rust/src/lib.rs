//! shutpc — schedule shutdown/sleep/caffeine from the terminal (Rust port, std-only).

pub const VERSION: &str = "0.3.5";

pub mod actions;
pub mod capability;
pub mod cli;
pub mod completions;
pub mod doctor;
pub mod formats;
pub mod platforms;
pub mod status;
pub mod times;
pub mod update_check;
