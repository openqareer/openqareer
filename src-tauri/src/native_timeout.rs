//! How long a native request may take. A model-written letter needs 20–25 s (B847),
//! so the cabinet may ask for more; the app still caps what it is asked.

use std::time::Duration;

const DEFAULT_MS: u64 = 20_000;
const MAX_MS: u64 = 60_000;

pub fn of(asked_ms: Option<u64>) -> Duration {
    Duration::from_millis(asked_ms.unwrap_or(DEFAULT_MS).clamp(DEFAULT_MS, MAX_MS))
}

#[cfg(test)]
mod tests {
    use super::of;
    use std::time::Duration;

    #[test]
    fn ordinary_requests_keep_twenty_seconds_and_a_long_one_is_capped() {
        assert_eq!(of(None), Duration::from_secs(20));
        assert_eq!(of(Some(45_000)), Duration::from_secs(45));
        assert_eq!(of(Some(1)), Duration::from_secs(20));
        assert_eq!(of(Some(u64::MAX)), Duration::from_secs(60));
    }
}
