//! Bounded idempotency window for at-least-once NATS event bridges.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use uuid::Uuid;

const DEFAULT_EVENT_ID_TTL: Duration = Duration::from_secs(10 * 60);
const DEFAULT_EVENT_ID_CAPACITY: usize = 4_096;

#[derive(Debug)]
struct State {
    seen: HashMap<Uuid, Instant>,
    order: VecDeque<(Instant, Uuid)>,
}

/// Thread-safe, process-local duplicate detector shared by every NATS bridge.
///
/// The durable outbox remains at-least-once. This cache only prevents a
/// recently repeated `event_id` from applying authorization/reload/UI side
/// effects twice on one realtime pod. Capacity and age bounds prevent an
/// untrusted event stream from growing process memory without limit.
#[derive(Debug)]
pub struct RecentEventIds {
    ttl: Duration,
    capacity: usize,
    state: Mutex<State>,
}

impl Default for RecentEventIds {
    fn default() -> Self {
        Self::new(DEFAULT_EVENT_ID_TTL, DEFAULT_EVENT_ID_CAPACITY)
    }
}

impl RecentEventIds {
    #[must_use]
    pub fn new(ttl: Duration, capacity: usize) -> Self {
        Self {
            ttl,
            capacity: capacity.max(1),
            state: Mutex::new(State {
                seen: HashMap::new(),
                order: VecDeque::new(),
            }),
        }
    }

    /// Check whether a non-nil ID is inside the bounded window without
    /// recording it. Consumers deliberately call this before the side effect
    /// and [`Self::remember`] only after it completes; a task cancellation in
    /// between therefore leaves a JetStream redelivery eligible to reapply.
    pub fn contains(&self, event_id: Uuid) -> bool {
        self.contains_at(event_id, Instant::now())
    }

    fn contains_at(&self, event_id: Uuid, now: Instant) -> bool {
        if event_id.is_nil() {
            return false;
        }
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

        while let Some((seen_at, _)) = state.order.front() {
            if now.saturating_duration_since(*seen_at) <= self.ttl {
                break;
            }
            let (expired_at, expired_id) = state.order.pop_front().expect("front exists");
            if state.seen.get(&expired_id) == Some(&expired_at) {
                state.seen.remove(&expired_id);
            }
        }

        state.seen.contains_key(&event_id)
    }

    /// Record a successfully applied non-nil event ID. Nil IDs represent
    /// rolling-deploy/legacy payloads and remain processable because inventing
    /// an ID at the consumer cannot correlate their duplicates safely.
    pub fn remember(&self, event_id: Uuid) {
        self.remember_at(event_id, Instant::now());
    }

    fn remember_at(&self, event_id: Uuid, now: Instant) {
        if event_id.is_nil() {
            return;
        }
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

        while let Some((seen_at, _)) = state.order.front() {
            if now.saturating_duration_since(*seen_at) <= self.ttl {
                break;
            }
            let (expired_at, expired_id) = state.order.pop_front().expect("front exists");
            if state.seen.get(&expired_id) == Some(&expired_at) {
                state.seen.remove(&expired_id);
            }
        }

        state.seen.insert(event_id, now);
        state.order.push_back((now, event_id));
        while state.seen.len() > self.capacity {
            let Some((oldest_at, oldest_id)) = state.order.pop_front() else {
                break;
            };
            if state.seen.get(&oldest_id) == Some(&oldest_at) {
                state.seen.remove(&oldest_id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_recent_duplicates_but_accepts_legacy_nil_ids() {
        let ids = RecentEventIds::new(Duration::from_secs(60), 8);
        let event_id = Uuid::now_v7();
        assert!(!ids.contains(event_id));
        ids.remember(event_id);
        assert!(ids.contains(event_id));
        assert!(!ids.contains(Uuid::nil()));
        ids.remember(Uuid::nil());
        assert!(!ids.contains(Uuid::nil()));
    }

    #[test]
    fn expires_and_evicts_entries_with_bounded_memory() {
        let ids = RecentEventIds::new(Duration::from_secs(5), 2);
        let started = Instant::now();
        let first = Uuid::now_v7();
        let second = Uuid::now_v7();
        let third = Uuid::now_v7();

        assert!(!ids.contains_at(first, started));
        ids.remember_at(first, started);
        ids.remember_at(second, started + Duration::from_secs(1));
        ids.remember_at(third, started + Duration::from_secs(2));
        assert!(ids.contains_at(second, started + Duration::from_secs(3)));
        assert!(!ids.contains_at(first, started + Duration::from_secs(3)));
        assert!(!ids.contains_at(second, started + Duration::from_secs(7)));
    }
}
