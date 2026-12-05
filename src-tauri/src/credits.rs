//! Plan credit weights and the extra usage state that Claude Code caches in
//! `~/.claude.json`.
//!
//! Claude Code keeps a copy of its remote feature flags in that file. One of
//! them, `tengu_amber_tally`, holds a 5-hour credit budget per plan tier and
//! a credits-per-million-tokens weight per model, for example:
//!
//! ```json
//! "tengu_amber_tally": {
//!   "minPercent": 5,
//!   "fiveHourCredits": { "default_claude_max_5x": 50000, "default_claude_max_20x": 200000 },
//!   "creditsPerMillionTokens": { "claude-opus-5-5": 1867, "claude-sonnet-5-5": 1283 }
//! }
//! ```
//!
//! It is undocumented and can change or vanish with any Claude Code release,
//! so it is read live (never copied into this code), found wherever it sits
//! in the file, and every caller falls back to the dollar estimate without it.
//!
//! What the weights apply to isn't stated. The working assumption, which
//! matches the published reverse-engineering of plan limits (cache reads are
//! free on a plan, cache writes count as input, output counts five times
//! input, as on every API price list), is:
//!
//! credits = weight x (input + cache writes + 5 x output) / 1,000,000
//!
//! With that, Max 5x's 50,000 credits on Opus 4.6 (weight 5,000) come to
//! about $50 of API-priced input, the same figure that work arrived at.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use serde::Serialize;
use serde_json::Value;

use crate::claude_code::UsageEvent;

pub const FLAG: &str = "tengu_amber_tally";

/// How much one output token counts against input. See the module notes.
pub const OUTPUT_WEIGHT: f64 = 5.0;
/// Cache reads are taken as free on a plan. See the module notes.
pub const CACHE_READ_WEIGHT: f64 = 0.0;

#[derive(Debug, Clone, PartialEq)]
pub struct CreditTable {
    /// Plan tier key (e.g. `default_claude_max_5x`) to its 5-hour budget.
    pub five_hour: BTreeMap<String, f64>,
    /// Model id to credits per million weighted tokens.
    pub per_million: BTreeMap<String, f64>,
    /// The signed-in account's tier, `oauthAccount.organizationRateLimitTier`
    /// in the same file (e.g. `default_claude_max_5x`), used when no plan is
    /// chosen in Settings. The only other value read from the file.
    pub detected_tier: Option<String>,
}

impl CreditTable {
    /// Finds the flag anywhere in a parsed `~/.claude.json`. None when it is
    /// missing or has no usable numbers.
    pub fn from_config(root: &Value) -> Option<Self> {
        let flag = find_key(root, FLAG)?;
        let numbers = |name: &str| -> BTreeMap<String, f64> {
            flag.get(name)
                .and_then(Value::as_object)
                .map(|m| {
                    m.iter()
                        .filter_map(|(k, v)| {
                            v.as_f64()
                                .filter(|x| x.is_finite() && *x > 0.0)
                                .map(|x| (k.clone(), x))
                        })
                        .collect()
                })
                .unwrap_or_default()
        };
        let t = CreditTable {
            five_hour: numbers("fiveHourCredits"),
            per_million: numbers("creditsPerMillionTokens"),
            detected_tier: root
                .get("oauthAccount")
                .and_then(|a| a.get("organizationRateLimitTier"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from),
        };
        (!t.five_hour.is_empty() && !t.per_million.is_empty()).then_some(t)
    }

    /// The weight for a model id. An exact match wins; otherwise the longest
    /// listed id that the model starts with (so a dated id such as
    /// `claude-opus-5-5-20261101` finds `claude-opus-5-5`, not `claude-opus-5`).
    pub fn weight(&self, model: &str) -> Option<f64> {
        if let Some(w) = self.per_million.get(model) {
            return Some(*w);
        }
        self.per_million
            .iter()
            .filter(|(k, _)| model.strip_prefix(k.as_str()).is_some_and(is_id_suffix))
            .max_by_key(|(k, _)| k.len())
            .map(|(_, w)| *w)
    }

    /// The plans to choose from: every listed tier, plus Pro when the table
    /// has no Pro tier of its own. Pro's budget is DERIVED, not read: the
    /// listed Max tiers scale with their multiplier (5x = 50,000, 20x =
    /// 200,000, both 10,000 per 1x), so Pro is taken as one multiple. If the
    /// table ever lists Pro, its own figure is used instead.
    pub fn plans(&self) -> Vec<PlanBudget> {
        let mut out: Vec<PlanBudget> = self
            .five_hour
            .iter()
            .map(|(k, v)| PlanBudget {
                key: k.clone(),
                credits: *v,
                derived: false,
            })
            .collect();
        let has_pro = self.five_hour.keys().any(|k| k.ends_with("claude_pro"));
        let per_multiple = self
            .five_hour
            .iter()
            .find_map(|(k, v)| multiplier(k).map(|m| v / m));
        if let (false, Some(credits)) = (has_pro, per_multiple) {
            out.insert(
                0,
                PlanBudget {
                    key: DERIVED_PRO.into(),
                    credits,
                    derived: true,
                },
            );
        }
        out
    }

    pub fn credits(&self, e: &UsageEvent) -> Option<f64> {
        let w = self.weight(&e.model)?;
        Some(w * weighted_tokens(e) / 1_000_000.0)
    }
}

/// The key used for the derived Pro budget. See [`CreditTable::plans`].
pub const DERIVED_PRO: &str = "default_claude_pro";

/// `default_claude_max_5x` -> 5.0: the number before a trailing `x`.
fn multiplier(key: &str) -> Option<f64> {
    let tail = key.rsplit('_').next()?.strip_suffix('x')?;
    tail.parse::<f64>().ok().filter(|m| *m > 0.0)
}

/// What may follow a listed id in a model id: a `-YYYYMMDD` date, a
/// `[...]` tag such as `[1m]`, or a date then a tag. Ids use `-` for the
/// version too, so anything else (`claude-opus-5` + `-5`) is another model.
fn is_id_suffix(rest: &str) -> bool {
    let rest = match rest.strip_prefix('-') {
        Some(r) if r.len() >= 8 && r.as_bytes()[..8].iter().all(u8::is_ascii_digit) => &r[8..],
        Some(_) => return false,
        None => rest,
    };
    rest.is_empty() || (rest.starts_with('[') && rest.ends_with(']'))
}

pub fn weighted_tokens(e: &UsageEvent) -> f64 {
    (e.input + e.cache_write_5m + e.cache_write_1h) as f64
        + e.output as f64 * OUTPUT_WEIGHT
        + e.cache_read as f64 * CACHE_READ_WEIGHT
}

fn find_key<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    match v {
        Value::Object(m) => m
            .get(key)
            .or_else(|| m.values().find_map(|c| find_key(c, key))),
        Value::Array(a) => a.iter().find_map(|c| find_key(c, key)),
        _ => None,
    }
}

/// Claude Code's own settings file: `$CLAUDE_CONFIG_DIR/.claude.json`, else
/// `~/.claude.json` (on Windows, `%USERPROFILE%\.claude.json`).
pub fn config_path() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(dir).join(".claude.json"));
    }
    dirs::home_dir().map(|h| h.join(".claude.json"))
}

/// The table as last read, or why there isn't one.
#[derive(Debug, Clone, PartialEq)]
pub enum Loaded {
    Table(CreditTable),
    Missing(String),
}

type Cache = Option<(PathBuf, Option<SystemTime>, u64, Loaded, ExtraUsage)>;
static CACHE: Mutex<Cache> = Mutex::new(None);

/// Reads the credit table and the extra usage state from `path`, re-reading
/// only when the file changes. The file can be several megabytes, and Claude
/// Code rewrites it often.
pub fn load_all(path: &Path) -> (Loaded, ExtraUsage) {
    let mut cache = CACHE.lock().expect("credits cache");
    let meta = match std::fs::metadata(path) {
        Ok(m) => m,
        // Briefly missing (a save by rename, say): keep the last reading of
        // this file, as for a half-written one, so nothing flickers or
        // re-alerts. Missing with nothing read yet: say so.
        Err(_) => {
            return match cache.as_ref() {
                Some((p, _, _, loaded, extra)) if p == path => (loaded.clone(), extra.clone()),
                _ => (
                    Loaded::Missing(format!("{} not found", path.display())),
                    ExtraUsage::default(),
                ),
            };
        }
    };
    let stamp = (meta.modified().ok(), meta.len());
    if let Some((p, m, l, loaded, extra)) = cache.as_ref()
        && p == path
        && (*m, *l) == stamp
    {
        return (loaded.clone(), extra.clone());
    }
    let (loaded, extra) = match read(path) {
        Ok(both) => both,
        // A half-written file fails to parse: keep the last good reading rather
        // than flicker to dollars. A file that parses without the block clears
        // it, so a flag that is removed or renamed is noticed straight away.
        Err(why) => match cache.as_ref() {
            Some((p, _, _, prev @ Loaded::Table(_), extra)) if p == path => {
                return (prev.clone(), extra.clone());
            }
            Some((p, _, _, _, extra)) if p == path => (Loaded::Missing(why), extra.clone()),
            _ => (Loaded::Missing(why), ExtraUsage::default()),
        },
    };
    *cache = Some((
        path.to_path_buf(),
        stamp.0,
        stamp.1,
        loaded.clone(),
        extra.clone(),
    ));
    (loaded, extra)
}

/// Err for a file that can't be read or parsed; Ok(Missing, ..) for one that
/// parses but has no usable block.
fn read(path: &Path) -> Result<(Loaded, ExtraUsage), String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let json: Value =
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    let loaded = match CreditTable::from_config(&json) {
        Some(t) => Loaded::Table(t),
        None => Loaded::Missing(format!("No {FLAG} block in {}", path.display())),
    };
    Ok((loaded, ExtraUsage::from_config(&json)))
}

/// Whether paid extra usage is switched on, and whether Claude Code has
/// recorded a reason it can't be used right now. Both come from the same
/// `~/.claude.json`:
///
/// - `oauthAccount.hasExtraUsageEnabled`: extra usage is switched on.
/// - `cachedExtraUsageDisabledReason`: why it is unavailable, for example
///   `out_of_credits`. Absent or null when it is usable.
///
/// Neither is documented, so either may be missing; a missing value is None
/// and the app shows nothing rather than guess.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtraUsage {
    pub enabled: Option<bool>,
    pub disabled_reason: Option<String>,
}

/// The reason Claude Code records when extra usage has no credit left.
pub const OUT_OF_CREDITS: &str = "out_of_credits";

impl ExtraUsage {
    pub fn from_config(root: &Value) -> Self {
        let account = root.get("oauthAccount");
        let enabled = account
            .and_then(|a| a.get("hasExtraUsageEnabled"))
            .or_else(|| root.get("hasExtraUsageEnabled"))
            .and_then(Value::as_bool);
        let disabled_reason = root
            .get("cachedExtraUsageDisabledReason")
            .or_else(|| account.and_then(|a| a.get("cachedExtraUsageDisabledReason")))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        ExtraUsage {
            enabled,
            disabled_reason,
        }
    }

    /// Switched on, but Claude Code says it can't be used: when the 5-hour
    /// block runs out, work stops instead of carrying on at extra usage rates.
    pub fn blocked(&self) -> bool {
        self.enabled == Some(true) && self.disabled_reason.is_some()
    }

    /// Known to be usable, or knowingly switched off: the only readings that
    /// clear a warning. A missing key is unknown, not usable.
    pub fn clear(&self) -> bool {
        match self.enabled {
            Some(false) => true,
            Some(true) => self.disabled_reason.is_none(),
            None => false,
        }
    }

    /// [`blocked`](Self::blocked) because the credit has run out.
    pub fn out_of_credits(&self) -> bool {
        self.blocked() && self.disabled_reason.as_deref() == Some(OUT_OF_CREDITS)
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanBudget {
    pub key: String,
    pub credits: f64,
    /// Worked out by this app rather than listed by Claude Code (Pro).
    pub derived: bool,
}

/// What the UI needs to know about the table.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CreditInfo {
    /// The file read.
    pub source: Option<String>,
    /// Whether the table was found.
    pub found: bool,
    /// Why not, when it wasn't.
    pub note: Option<String>,
    /// Plan tiers the table lists, to choose from in Settings.
    pub plans: Vec<PlanBudget>,
    /// The account's tier as Claude Code records it, when found.
    pub detected_tier: Option<String>,
    /// The tier in use: the one chosen in Settings, else the detected one.
    pub tier: Option<String>,
    /// That tier's 5-hour budget, when it is listed.
    pub block_budget: Option<f64>,
    /// Models used in the last day that the table has no weight for.
    pub unweighted_models: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table() -> CreditTable {
        let json: Value = serde_json::from_str(
            r#"{ "numStartups": 3, "oauthAccount": { "organizationRateLimitTier": "default_claude_max_5x" },
                 "cachedGrowthBookFeatures": { "other": 1, "tengu_amber_tally": {
                 "minPercent": 5,
                 "fiveHourCredits": { "default_claude_max_5x": 50000, "default_claude_max_20x": 200000 },
                 "creditsPerMillionTokens": { "claude-opus-5-5": 1867, "claude-opus-5": 2333,
                                              "claude-opus-4-6": 5000, "claude-haiku-4-5": 833 } } } }"#,
        )
        .unwrap();
        CreditTable::from_config(&json).unwrap()
    }

    fn event(
        model: &str,
        input: i64,
        output: i64,
        cache_read: i64,
        cache_write: i64,
    ) -> UsageEvent {
        UsageEvent {
            message_id: "m".into(),
            request_id: "r".into(),
            ts_ms: 0,
            model: model.into(),
            project: "p".into(),
            session_id: "s".into(),
            input,
            output,
            cache_read,
            cache_write_5m: cache_write,
            cache_write_1h: 0,
        }
    }

    #[test]
    fn finds_the_flag_wherever_it_sits() {
        let t = table();
        assert_eq!(t.detected_tier.as_deref(), Some("default_claude_max_5x"));
        assert_eq!(t.five_hour["default_claude_max_5x"], 50_000.0);
        assert_eq!(t.per_million.len(), 4);
    }

    #[test]
    fn missing_or_empty_flag_gives_none() {
        let none: Value = serde_json::from_str(r#"{ "a": { "b": 1 } }"#).unwrap();
        assert!(CreditTable::from_config(&none).is_none());
        let empty: Value =
            serde_json::from_str(r#"{ "tengu_amber_tally": { "fiveHourCredits": {} } }"#).unwrap();
        assert!(CreditTable::from_config(&empty).is_none());
    }

    #[test]
    fn longest_listed_id_wins() {
        let t = table();
        assert_eq!(t.weight("claude-opus-5-5"), Some(1867.0));
        assert_eq!(t.weight("claude-opus-5-5-20261101"), Some(1867.0));
        assert_eq!(t.weight("claude-opus-5-20260601"), Some(2333.0));
        assert_eq!(t.weight("claude-opus-4-6[1m]"), Some(5000.0));
        assert_eq!(t.weight("claude-sonnet-5-5"), None);
        assert_eq!(
            t.weight("claude-opus-55"),
            None,
            "a different id, not a longer form of one"
        );
        assert_eq!(t.weight("claude-opus-5-5-2026"), None, "not a full date");
    }

    #[test]
    fn a_shorter_listed_id_never_stands_in_for_another_version() {
        let mut t = table();
        t.per_million.remove("claude-opus-5-5");
        assert_eq!(t.weight("claude-opus-5-5"), None, "Opus 5.5 is not Opus 5");
        assert_eq!(t.weight("claude-opus-5-5-20261101"), None);
        assert_eq!(t.weight("claude-opus-5-20260601[1m]"), Some(2333.0));
    }

    #[test]
    fn credits_count_output_five_times_and_skip_cache_reads() {
        let t = table();
        // 1M input-equivalent tokens on Opus 4.6: 200k input + 100k cache
        // write + 140k output (x5 = 700k), plus 10M cache reads that are free.
        let e = event("claude-opus-4-6", 200_000, 140_000, 10_000_000, 100_000);
        assert!((t.credits(&e).unwrap() - 5000.0).abs() < 1e-9);
        assert_eq!(t.credits(&event("claude-unknown", 1, 1, 0, 0)), None);
    }

    #[test]
    fn pro_is_derived_from_the_max_multipliers_unless_listed() {
        let plans = table().plans();
        assert_eq!(
            plans[0],
            PlanBudget {
                key: DERIVED_PRO.into(),
                credits: 10_000.0,
                derived: true
            }
        );
        assert_eq!(plans.len(), 3);
        assert!(!plans[1].derived);

        let mut t = table();
        t.five_hour.insert("enterprise_promo".into(), 1.0);
        assert!(
            t.plans().iter().any(|p| p.derived),
            "other tiers with 'pro' in them don't count"
        );
        let mut t = table();
        t.five_hour.insert("default_claude_pro".into(), 12_000.0);
        let plans = t.plans();
        assert_eq!(plans.len(), 3, "no derived entry beside a listed one");
        assert!(plans.iter().all(|p| !p.derived));
        assert_eq!(multiplier("default_claude_max_20x"), Some(20.0));
        assert_eq!(multiplier("enterprise"), None);
    }

    #[test]
    fn extra_usage_is_read_where_claude_code_keeps_it() {
        let json: Value = serde_json::from_str(
            r#"{ "cachedExtraUsageDisabledReason": "out_of_credits",
                 "oauthAccount": { "hasExtraUsageEnabled": true, "emailAddress": "x" } }"#,
        )
        .unwrap();
        let e = ExtraUsage::from_config(&json);
        assert_eq!(e.enabled, Some(true));
        assert_eq!(e.disabled_reason.as_deref(), Some(OUT_OF_CREDITS));
        assert!(e.blocked() && e.out_of_credits());

        // Another reason still blocks, but isn't called a lack of credit.
        let json: Value = serde_json::from_str(
            r#"{ "cachedExtraUsageDisabledReason": "org_disabled", "oauthAccount": { "hasExtraUsageEnabled": true } }"#,
        )
        .unwrap();
        let e = ExtraUsage::from_config(&json);
        assert!(e.blocked() && !e.out_of_credits());
    }

    #[test]
    fn extra_usage_without_both_keys_warns_of_nothing() {
        for text in [
            r#"{}"#,
            r#"{ "oauthAccount": { "hasExtraUsageEnabled": true } }"#,
            r#"{ "oauthAccount": { "hasExtraUsageEnabled": true }, "cachedExtraUsageDisabledReason": null }"#,
            r#"{ "oauthAccount": { "hasExtraUsageEnabled": true }, "cachedExtraUsageDisabledReason": " " }"#,
            r#"{ "oauthAccount": { "hasExtraUsageEnabled": false }, "cachedExtraUsageDisabledReason": "out_of_credits" }"#,
            r#"{ "cachedExtraUsageDisabledReason": "out_of_credits" }"#,
            r#"{ "oauthAccount": { "hasExtraUsageEnabled": "yes" }, "cachedExtraUsageDisabledReason": 3 }"#,
        ] {
            let e = ExtraUsage::from_config(&serde_json::from_str(text).unwrap());
            assert!(!e.blocked(), "{text}");
        }
    }

    #[test]
    fn load_reads_the_file_and_reports_a_missing_one() {
        let dir = std::env::temp_dir().join(format!("co-credits-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(".claude.json");
        assert!(matches!(load_all(&path).0, Loaded::Missing(_)));
        std::fs::write(
            &path,
            r#"{"x":{"tengu_amber_tally":{"fiveHourCredits":{"p":1},"creditsPerMillionTokens":{"m":2}}}}"#,
        )
        .unwrap();
        let Loaded::Table(t) = load_all(&path).0 else {
            panic!("table expected")
        };
        assert_eq!(t.weight("m"), Some(2.0));

        // Half-written: the last good table is kept.
        std::fs::write(&path, r#"{"x":{"tengu_amber_tally":{"fiveHou"#).unwrap();
        assert!(matches!(load_all(&path).0, Loaded::Table(_)));

        // Parses, but the block is gone: noticed straight away.
        std::fs::write(&path, r#"{"x":{"other_flag":true},"numStartups":12}"#).unwrap();
        assert!(matches!(load_all(&path).0, Loaded::Missing(_)));

        // Extra usage comes from the same read, and survives a half-written file.
        std::fs::write(
            &path,
            r#"{"cachedExtraUsageDisabledReason":"out_of_credits","oauthAccount":{"hasExtraUsageEnabled":true}}"#,
        )
        .unwrap();
        assert!(load_all(&path).1.out_of_credits());
        std::fs::write(&path, r#"{"cachedExtraUsageDisa"#).unwrap();
        assert!(load_all(&path).1.out_of_credits());
        // Briefly missing: the last reading stands.
        std::fs::remove_file(&path).unwrap();
        assert!(load_all(&path).1.out_of_credits());
        // Another path never read before: nothing known.
        assert_eq!(load_all(&dir.join("other.json")).1, ExtraUsage::default());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
