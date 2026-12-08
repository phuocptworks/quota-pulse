pub mod antigravity;
pub mod claude;
pub mod codex;
pub fn limit(id: &str, used: f64, reset: Option<String>) -> Option<crate::Limit> {
    if !used.is_finite() || !(0.0..=100.0).contains(&used) {
        return None;
    }
    Some(crate::Limit {
        id: id.into(),
        percent_remaining: 100.0 - used,
        resets_at: reset,
    })
}
