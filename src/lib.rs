pub mod builder;
pub mod cdp;
pub mod config;
pub mod daemon;
pub mod installer;
pub mod media;
pub mod paths;
pub mod sys;
pub mod ws;

pub type Result<T> = std::result::Result<T, String>;
