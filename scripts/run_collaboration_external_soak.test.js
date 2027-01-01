"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildExternalSoakEnv,
  redactedExecutionSummary,
} = require("./run_collaboration_external_soak.js");

const NOW = Date.parse("2026-07-18T03:00:00Z");

function config() {
  return {
    environment: {
      name: "staging",
      apiBaseUrl: "https://api.staging.example.com",
      realtimeHttpBaseUrl: "https://realtime.staging.example.com",
      realtimeWsUrl: "wss://realtime.staging.example.com/ws",
      viewerBaseUrl: "https://viewer.staging.example.com",
      realtimeNodeId: "realtime-use1",
      jwtIssuer: "figma-api.staging.example.com",
      realtimeAudience: "realtime",
      accountEmailEnv: "ACCOUNT_EMAIL",
      accountPasswordEnv: "ACCOUNT_PASSWORD",
      jwtPrivateKeyPathEnv: "JWT_KEY_PATH",
      workspaceId: "2ee6df42-814a-4e8f-90df-f331b04018fc",
      documentId: "3c4c940d-06c5-428a-8252-2f860c6ac8a8",
    },
    soak: {
      duration: "2d",
      clients: 40,
      artifactDir: "trash/collaboration-audit/external-soak",
      thresholds: {
        maxP95Ms: 100,
        maxP99Ms: 250,
        maxLatencyMs: 2000,
        maxRssGrowthMb: 256,
        maxReconnectP95Ms: 2000,
        maxReplayP95Ms: 2000,
      },
      approvedWindow: {
        start: "2026-07-19T00:00:00Z",
        end: "2026-07-22T00:00:00Z",
        approved: true,
        approvedBy: "release-manager@example.com",
      },
      postgresReadOnlyDsnEnv: "POSTGRES_DSN",
      natsMonitorBaseUrl: "https://nats.staging.example.com",
      natsMonitorCredentialEnv: "NATS_TOKEN",
      realtimeRssQuery: "sum(process_resident_memory_bytes)",
      pendingOutboxQuery: "sum(figma_realtime_outbox_pending)",
    },
    observability: {
      prometheusBaseUrl: "https://prometheus.staging.example.com",
      queryCredentialEnv: "PROMETHEUS_TOKEN",
      otlpEndpoint: "https://otlp.staging.example.com",
      dashboardUrl: "https://grafana.staging.example.com/d/collaboration",
      retentionHours: 96,
      requiredQueries: ["latency", "errors", "connections", "durability"],
    },
    deployment: {
      kubeContext: "staging-us",
      namespace: "figma-staging",
      apiDeployment: "figma-api",
      realtimeDeployment: "figma-realtime",
      baselineVersion: "2026.07.17",
      candidateVersion: "2026.07.18",
      candidateRealtimeHttpBaseUrl: "https://realtime-candidate.staging.example.com",
      candidateRealtimeWsUrl: "wss://realtime-candidate.staging.example.com/ws",
      candidateRealtimeNodeId: "realtime-candidate",
      rollbackRef: "runbooks/rollback",
      approved: true,
      approvedBy: "release-manager@example.com",
    },
  };
}

function sourceEnv() {
  return {
    ACCOUNT_EMAIL: "qa@example.com",
    ACCOUNT_PASSWORD: "account-secret",
    JWT_KEY_PATH: "/secure/jwt.pem",
    POSTGRES_DSN: "postgres://secret@db/figma",
    NATS_TOKEN: "nats-secret",
    PROMETHEUS_TOKEN: "prometheus-secret",
  };
}

test("external soak mapping translates references and runtime controls", () => {
  const mapped = buildExternalSoakEnv(config(), sourceEnv(), {
    nowMs: NOW,
    pathExists: (candidate) => candidate === "/secure/jwt.pem",
    tools: { psql: true },
  });
  assert.equal(mapped.FIGMA_SOAK_OBSERVATION_MODE, "external");
  assert.equal(mapped.FIGMA_API_BASE, "https://api.staging.example.com");
  assert.equal(mapped.FIGMA_REALTIME_BASE, "https://realtime.staging.example.com");
  assert.equal(mapped.FIGMA_SOAK_INITIAL_REALTIME_WS_URL, "wss://realtime.staging.example.com/ws");
  assert.equal(mapped.FIGMA_SOAK_WORKSPACE_ID, "2ee6df42-814a-4e8f-90df-f331b04018fc");
  assert.equal(mapped.FIGMA_SOAK_DOCUMENT_ID, "3c4c940d-06c5-428a-8252-2f860c6ac8a8");
  assert.equal(mapped.FIGMA_SOAK_NATS_CONSUMER_NODE_IDS, "realtime-use1");
  assert.equal(mapped.FIGMA_REALTIME_NODE_ID, "realtime-use1");
  assert.equal(mapped.FIGMA_SOAK_DURATION, "2d");
  assert.equal(mapped.FIGMA_SOAK_CLIENTS, "40");
  assert.equal(mapped.FIGMA_SOAK_POSTGRES_READONLY_DSN, "postgres://secret@db/figma");
  assert.equal(mapped.FIGMA_SOAK_PROMETHEUS_TOKEN, "prometheus-secret");
  assert.equal(mapped.FIGMA_SOAK_OPS_TOKEN, "prometheus-secret");
  assert.equal(mapped.LOAD_METRICS_BEARER_TOKEN, "prometheus-secret");
  assert.equal(mapped.FIGMA_NATS_MONITOR_TOKEN, "nats-secret");
  assert.match(mapped.FIGMA_SOAK_ARTIFACT_DIR, /trash\/collaboration-audit\/external-soak$/);
});

test("dry-run summary is useful but excludes every referenced secret", () => {
  const mapped = buildExternalSoakEnv(config(), sourceEnv(), {
    nowMs: NOW,
    pathExists: () => true,
    tools: { psql: true },
  });
  const summary = redactedExecutionSummary(config(), mapped);
  const serialized = JSON.stringify(summary);
  assert.equal(summary.status, "ready");
  assert.equal(summary.run.observationMode, "external");
  assert.equal(summary.observations.postgresReadOnlyDsnPresent, true);
  assert.equal(summary.observations.opsCredentialPresent, true);
  assert.equal(summary.secretsIncluded, false);
  for (const secret of Object.values(sourceEnv())) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("rolling mode maps the candidate route only after deployment readiness passes", () => {
  const mapped = buildExternalSoakEnv(config(), sourceEnv(), {
    nowMs: NOW,
    pathExists: () => true,
    kubectlContexts: ["staging-us"],
    tools: { psql: true },
    rolling: true,
  });
  assert.equal(mapped.FIGMA_SOAK_SCENARIO, "rolling");
  assert.equal(mapped.FIGMA_REALTIME_BASE, "https://realtime-candidate.staging.example.com");
  assert.equal(
    mapped.FIGMA_SOAK_MIGRATION_REALTIME_WS_URL,
    "wss://realtime-candidate.staging.example.com/ws",
  );
  assert.equal(mapped.FIGMA_SOAK_MIGRATION_REALTIME_NODE_ID, "realtime-candidate");
  assert.equal(mapped.FIGMA_SOAK_NATS_CONSUMER_NODE_IDS, "realtime-candidate");
  assert.equal(mapped.FIGMA_SOAK_MAX_MIGRATIONS_PER_CLIENT, "1");
});

test("missing external observations stop before any soak traffic starts", () => {
  const env = sourceEnv();
  delete env.PROMETHEUS_TOKEN;
  assert.throws(
    () => buildExternalSoakEnv(config(), env, {
      nowMs: NOW,
      pathExists: () => true,
      tools: { psql: true },
    }),
    /external soak preflight blocked:.*PROMETHEUS_TOKEN/,
  );
});
