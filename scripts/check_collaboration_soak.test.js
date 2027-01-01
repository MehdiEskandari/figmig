"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  configuredExternalFixture,
  evaluateSoak,
  loadConfig,
  parseDurationMs,
  prometheusScalar,
} = require("./check_collaboration_soak.js");

test("duration parser supports soak-scale units and rejects ambiguous values", () => {
  assert.equal(parseDurationMs("250ms"), 250);
  assert.equal(parseDurationMs("1h"), 3_600_000);
  assert.equal(parseDurationMs("1d"), 86_400_000);
  assert.throws(() => parseDurationMs("1.5h"), /invalid duration/);
  assert.throws(() => parseDurationMs("0s"), /invalid duration/);
});

test("external soak pins an existing UUIDv7 fixture and never marks it for cleanup", () => {
  const fixture = configuredExternalFixture(
    { observationMode: "external" },
    {
      FIGMA_SOAK_WORKSPACE_ID: "019f7323-8d8e-7de0-839d-9c0ae72a9a0a",
      FIGMA_SOAK_DOCUMENT_ID: "019f7323-8d9a-7771-95c9-5a736d7abe01",
    },
  );
  assert.deepEqual(fixture, {
    workspaceId: "019f7323-8d8e-7de0-839d-9c0ae72a9a0a",
    documentId: "019f7323-8d9a-7771-95c9-5a736d7abe01",
    managed: false,
  });
  assert.equal(configuredExternalFixture({ observationMode: "local" }, {}), null);
  assert.throws(
    () => configuredExternalFixture({ observationMode: "external" }, {
      FIGMA_SOAK_WORKSPACE_ID: "not-a-uuid",
      FIGMA_SOAK_DOCUMENT_ID: fixture.documentId,
    }),
    /FIGMA_SOAK_WORKSPACE_ID/,
  );
});

test("external observation config records capability booleans without serializing credentials", () => {
  const env = {
    FIGMA_SOAK_OBSERVATION_MODE: "external",
    FIGMA_SOAK_SCENARIO: "rolling",
    FIGMA_SOAK_POSTGRES_READONLY_DSN: "postgres://sensitive@example.com/figma",
    FIGMA_SOAK_PROMETHEUS_BASE: "https://prometheus.example.com",
    FIGMA_SOAK_PROMETHEUS_TOKEN: "prometheus-sensitive",
    FIGMA_SOAK_REALTIME_RSS_QUERY: "sum(process_resident_memory_bytes)",
    FIGMA_NATS_MONITOR_BASE: "https://nats.example.com",
    FIGMA_NATS_MONITOR_TOKEN: "nats-sensitive",
    FIGMA_SOAK_MIGRATION_REALTIME_NODE_ID: "candidate-eu-2",
  };
  const config = loadConfig(env);
  assert.equal(config.observationMode, "external");
  assert.equal(config.scenario, "rolling");
  assert.deepEqual(config.natsConsumerNodeIds, ["candidate-eu-2"]);
  assert.deepEqual(config.externalObservation, {
    postgresReadOnlyDsnConfigured: true,
    prometheusBaseConfigured: true,
    prometheusTokenConfigured: true,
    realtimeRssQueryConfigured: true,
    natsMonitorBaseConfigured: true,
    natsMonitorTokenConfigured: true,
  });
  const serialized = JSON.stringify(config);
  assert.equal(serialized.includes("postgres://sensitive"), false);
  assert.equal(serialized.includes("prometheus-sensitive"), false);
  assert.equal(serialized.includes("nats-sensitive"), false);
  assert.throws(
    () => loadConfig({ FIGMA_SOAK_OBSERVATION_MODE: "hybrid" }),
    /must be local or external/,
  );
  assert.throws(
    () => loadConfig({ FIGMA_SOAK_SCENARIO: "drain" }),
    /must be steady or rolling/,
  );
});

test("broker lag qualification scopes checks to the active realtime node", () => {
  const samples = [healthySample(10_000), healthySample(60_000)];
  for (const sample of samples) {
    sample.collaborationStream.consumers = [
      { name: "rt_v1_retired-node_deadbeef_members", numPending: 9, numAckPending: 0 },
      { name: "rt_v1_candidate-node_cafebabe_members", numPending: 0, numAckPending: 0 },
    ];
  }
  const config = { ...qualificationConfig(), natsConsumerNodeIds: ["candidate-node"] };
  const result = evaluateSoak(healthyLoadReport(), samples, config);
  assert.equal(result.passed, true);
});

function healthySample(elapsedMs, rssBytes = 100 * 1024 * 1024) {
  return {
    elapsedMs,
    loadRunning: true,
    services: {
      apiLive: 200, apiReady: 200, realtimeLive: 200,
      realtimeReady: 200, viewer: 200, deepHealth: 200,
    },
    errors: [],
    realtime: { activeConnections: 40, process: { rssBytes } },
    collaborationStream: {
      consumers: [{ numPending: 0, numAckPending: 0 }],
    },
    database: { pendingOutbox: 0 },
  };
}

function reportClient(idx, acknowledgements) {
  return {
    idx,
    session_mode: "edit",
    edits_sent: 10,
    acks_received: acknowledgements,
    ack_timeouts: 10 - acknowledgements,
    acks_interrupted_by_migrate: 0,
    frames_dropped: 0,
  };
}

function healthyLoadReport() {
  const clients = Array.from({ length: 40 }, (_, index) => reportClient(index + 1, 10));
  return {
    scenario: "steady",
    clients: 40,
    elapsed_seconds: 60,
    per_client: clients,
    latencies: [{
      label: "sync_update_rtt",
      count: 400,
      p95_ms: 5,
      p99_ms: 8,
      max_ms: 20,
    }],
    metrics_diff: { counters: {} },
  };
}

function qualificationConfig() {
  return {
    clients: 40,
    durationMs: 60_000,
    maxP95Ms: 100,
    maxP99Ms: 250,
    maxLatencyMs: 2_000,
    maxRssGrowthBytes: 256 * 1024 * 1024,
    requireRssSamples: true,
    requireBrokerSamples: true,
    requireDatabaseSamples: true,
  };
}

test("qualification requires RSS, broker, and database observations instead of silently passing gaps", () => {
  const samples = [healthySample(10_000), healthySample(60_000)];
  for (const sample of samples) {
    sample.realtime.process = null;
    sample.collaborationStream = null;
    sample.database = null;
  }
  const result = evaluateSoak(healthyLoadReport(), samples, qualificationConfig());
  assert.equal(result.passed, false);
  assert.ok(result.failures.includes("fewer than two realtime RSS samples were available"));
  assert.ok(result.failures.includes("fewer than two NATS collaboration-stream samples were available"));
  assert.ok(result.failures.includes("fewer than two PostgreSQL outbox samples were available"));
});

test("healthy external-style observations satisfy the strengthened qualification", () => {
  const result = evaluateSoak(
    healthyLoadReport(),
    [healthySample(10_000), healthySample(60_000, 101 * 1024 * 1024)],
    qualificationConfig(),
  );
  assert.equal(result.passed, true);
  assert.deepEqual(result.failures, []);
});

function rollingLoadReport() {
  const clients = Array.from({ length: 40 }, (_, index) => ({
    ...reportClient(index + 1, 9),
    ack_timeouts: 0,
    acks_interrupted_by_migrate: 1,
    migrations_observed: 1,
    reconnects_completed: 1,
    replay_updates_sent: 1,
    replay_acks_received: 1,
    replay_ack_timeouts: 0,
    replays_interrupted_by_migrate: 0,
  }));
  return {
    scenario: "rolling",
    clients: 40,
    elapsed_seconds: 60,
    per_client: clients,
    latencies: [
      { label: "sync_update_rtt", count: 360, p95_ms: 5, p99_ms: 8, max_ms: 20 },
      { label: "full_state_replay_rtt", count: 40, p95_ms: 20, p99_ms: 30, max_ms: 40 },
      { label: "handshake_reconnect", count: 40, p95_ms: 50, p99_ms: 70, max_ms: 90 },
    ],
    metrics_diff: { counters: {} },
  };
}

function rollingQualificationConfig() {
  return {
    ...qualificationConfig(),
    scenario: "rolling",
    maxReplayP95Ms: 500,
    maxReconnectP95Ms: 1_000,
  };
}

test("rolling qualification accepts interrupted edit ACKs only with reconnect and full-state replay ACKs", () => {
  const result = evaluateSoak(
    rollingLoadReport(),
    [healthySample(10_000), healthySample(60_000)],
    rollingQualificationConfig(),
  );
  assert.equal(result.passed, true);
  assert.equal(result.totals.migrations, 40);
  assert.deepEqual(result.rolling, {
    clientsMissingMigrate: 0,
    clientsMissingReconnect: 0,
    clientsMissingReplay: 0,
    replaySent: 40,
    replayAcks: 40,
    replayTimeouts: 0,
    replayInterruptions: 0,
    replayLatency: { label: "full_state_replay_rtt", count: 40, p95_ms: 20, p99_ms: 30, max_ms: 40 },
    reconnectLatency: { label: "handshake_reconnect", count: 40, p95_ms: 50, p99_ms: 70, max_ms: 90 },
  });
});

test("rolling qualification fails closed when one client misses reconnect or replay ACK", () => {
  const report = rollingLoadReport();
  report.per_client[7].reconnects_completed = 0;
  report.per_client[7].replay_acks_received = 0;
  report.latencies.find((entry) => entry.label === "full_state_replay_rtt").count = 39;
  const result = evaluateSoak(
    report,
    [healthySample(10_000), healthySample(60_000)],
    rollingQualificationConfig(),
  );
  assert.equal(result.passed, false);
  assert.ok(result.failures.includes("1 rolling clients did not complete every reconnect"));
  assert.ok(result.failures.includes("full-state replay ACK accounting was 39/40"));
});

test("Prometheus RSS sampling accepts a vector and sums its numeric series", async () => {
  const originalFetch = global.fetch;
  let authorization = null;
  global.fetch = async (_url, options) => {
    authorization = options.headers.authorization;
    return new Response(JSON.stringify({
      status: "success",
      data: {
        result: [
          { value: [1, "104857600"] },
          { value: [1, "52428800"] },
        ],
      },
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const value = await prometheusScalar(
      "https://prometheus.example.com",
      "sum(process_resident_memory_bytes)",
      "query-token",
    );
    assert.equal(value, 157_286_400);
    assert.equal(authorization, "Bearer query-token");
  } finally {
    global.fetch = originalFetch;
  }
});

test("qualification detects a per-client ACK failure even when global traffic exists", () => {
  const clients = Array.from({ length: 40 }, (_, index) => reportClient(index + 1, 10));
  clients[17] = reportClient(18, 0);
  const totalAcks = clients.reduce((sum, client) => sum + client.acks_received, 0);
  const report = {
    scenario: "steady",
    clients: 40,
    elapsed_seconds: 60,
    per_client: clients,
    latencies: [{
      label: "sync_update_rtt", count: totalAcks,
      p95_ms: 5, p99_ms: 8, max_ms: 20,
    }],
    metrics_diff: { counters: {} },
  };
  const result = evaluateSoak(report, [healthySample(10_000), healthySample(60_000)], {
    clients: 40,
    durationMs: 60_000,
    maxP95Ms: 100,
    maxP99Ms: 250,
    maxLatencyMs: 2_000,
    maxRssGrowthBytes: 256 * 1024 * 1024,
  });
  assert.equal(result.passed, false);
  assert.ok(result.failures.some((failure) => failure.includes("10 updates timed out")));
  assert.ok(result.failures.some((failure) => failure.includes("zero ACKs")));
});
