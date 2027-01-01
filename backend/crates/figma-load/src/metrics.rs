//! `/metrics` scraping + before/after diffing.
//!
//! Run summary includes the **counter deltas** between two
//! Prometheus scrapes (one at the start of the run, one at the
//! end). This is the cheapest way to confirm domain metrics fire
//! consistently under load without a Prometheus instance to query.
//!
//! Diff semantics:
//! - For counters (lines starting with `# TYPE … counter`), the
//!   delta is `end - start`.
//! - For gauges, the delta isn't meaningful between two arbitrary
//!   snapshots; we report the end value as-is.
//! - Lines we can't classify are forwarded raw so the operator
//!   can eyeball them.

use std::collections::HashMap;
use std::time::Duration;

use anyhow::Context;
use serde::Serialize;

/// Snapshot of a `/metrics` exposition: keyed by the
/// `metric_name{labels}` fingerprint (the line up to the first
/// space), value is the parsed `f64` sample.
#[derive(Debug, Default, Clone)]
pub struct MetricsSnapshot {
    pub samples: HashMap<String, f64>,
    /// `# TYPE foo counter|gauge|histogram` → kind, keyed by base
    /// metric name. Used by the diff to know whether to subtract
    /// or report-as-is.
    pub types: HashMap<String, String>,
}

/// Pull `GET {base_url}/metrics` and parse the body.
pub async fn scrape(
    http: &reqwest::Client,
    base_url: &str,
    bearer_token: Option<&str>,
) -> anyhow::Result<MetricsSnapshot> {
    let url = format!("{}/metrics", base_url.trim_end_matches('/'));
    let mut request = http.get(&url);
    if let Some(token) = bearer_token.filter(|value| !value.is_empty()) {
        request = request.bearer_auth(token);
    }
    let body = request
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .with_context(|| format!("GET {url}"))?
        .error_for_status()
        .with_context(|| format!("{url} returned non-2xx"))?
        .text()
        .await
        .context("read body")?;
    Ok(parse(&body))
}

fn parse(body: &str) -> MetricsSnapshot {
    let mut snap = MetricsSnapshot::default();
    for line in body.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("# TYPE ") {
            // "# TYPE foo counter"
            let mut parts = rest.splitn(2, ' ');
            if let (Some(name), Some(kind)) = (parts.next(), parts.next()) {
                snap.types.insert(name.to_owned(), kind.trim().to_owned());
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        // Sample line: `metric_name{labels} value [timestamp]`.
        let mut split = line.rsplitn(2, ' ');
        let (Some(value_str), Some(key)) = (split.next(), split.next()) else {
            continue;
        };
        if let Ok(value) = value_str.parse::<f64>() {
            snap.samples.insert(key.to_owned(), value);
        }
    }
    snap
}

/// `metric_name` for a sample key like `metric_name{label="x"}`.
fn base_name(key: &str) -> &str {
    key.split_once('{').map_or(key, |(n, _)| n)
}

/// Build a JSON-serializable diff between two scrapes.
#[must_use]
pub fn diff(start: &MetricsSnapshot, end: &MetricsSnapshot) -> MetricsDiff {
    let mut counters = HashMap::new();
    let mut gauges = HashMap::new();
    for (key, end_val) in &end.samples {
        let base = base_name(key);
        let kind = end
            .types
            .get(base)
            .or_else(|| start.types.get(base))
            .map(String::as_str);
        let start_val = start.samples.get(key).copied().unwrap_or(0.0);
        match kind {
            Some("counter") => {
                let delta = end_val - start_val;
                // Counters should never go backwards. A negative
                // diff means the recorder restarted (process
                // bounced mid-run) — flag it so the report can
                // call that out.
                counters.insert(
                    key.clone(),
                    CounterDiff {
                        delta,
                        end: *end_val,
                        regressed: delta < 0.0,
                    },
                );
            }
            Some("gauge") => {
                gauges.insert(key.clone(), *end_val);
            }
            _ => {
                // Histograms get exposed as a fan of _bucket /
                // _sum / _count series. Treat the _count line as a
                // counter delta; the rest pass through as gauges.
                if key.ends_with("_count") || base.ends_with("_count") {
                    let delta = end_val - start_val;
                    counters.insert(
                        key.clone(),
                        CounterDiff {
                            delta,
                            end: *end_val,
                            regressed: delta < 0.0,
                        },
                    );
                } else {
                    gauges.insert(key.clone(), *end_val);
                }
            }
        }
    }
    MetricsDiff { counters, gauges }
}

#[derive(Debug, Clone, Serialize)]
pub struct MetricsDiff {
    pub counters: HashMap<String, CounterDiff>,
    pub gauges: HashMap<String, f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CounterDiff {
    /// `end - start`. Negative means the recorder rolled back —
    /// surfaces as `regressed: true`.
    pub delta: f64,
    /// Absolute value at the end of the run.
    pub end: f64,
    pub regressed: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_extracts_counters_and_gauges() {
        // `r#"…"#` lets the embedded `"` in label values stay
        // unescaped — the raw string delimiter is `#"…"#`.
        let body = r#"# TYPE http_requests_total counter
http_requests_total{method="GET",status="200"} 42
# TYPE realtime_active_connections gauge
realtime_active_connections 7
# HELP foo blah
"#;
        let snap = parse(body);
        assert_eq!(snap.types.get("http_requests_total").unwrap(), "counter");
        assert_eq!(
            snap.types.get("realtime_active_connections").unwrap(),
            "gauge"
        );
        assert_eq!(snap.samples.len(), 2);
    }

    #[test]
    fn diff_treats_counters_as_delta() {
        let mut start = MetricsSnapshot::default();
        start.types.insert("foo".into(), "counter".into());
        start.samples.insert("foo{x=\"1\"}".into(), 10.0);

        let mut end = MetricsSnapshot::default();
        end.types.insert("foo".into(), "counter".into());
        end.samples.insert("foo{x=\"1\"}".into(), 25.0);

        let d = diff(&start, &end);
        let c = d.counters.get("foo{x=\"1\"}").expect("present");
        assert!((c.delta - 15.0).abs() < 1e-9);
        assert!(!c.regressed);
    }

    #[test]
    fn diff_flags_regression_when_counter_drops() {
        let mut start = MetricsSnapshot::default();
        start.types.insert("foo".into(), "counter".into());
        start.samples.insert("foo".into(), 100.0);

        let mut end = MetricsSnapshot::default();
        end.types.insert("foo".into(), "counter".into());
        end.samples.insert("foo".into(), 5.0);

        let d = diff(&start, &end);
        assert!(d.counters.get("foo").unwrap().regressed);
    }
}
