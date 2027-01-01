#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawn, spawnSync } = require("node:child_process");
const { promisify } = require("node:util");
const { resolvePsqlBinary } = require("./psql-client.cjs");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const BACKEND = path.join(ROOT, "backend");
const API_BASE = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const REALTIME_BASE = process.env.FIGMA_REALTIME_BASE || "http://127.0.0.1:8081";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const DEFAULT_NATS_MONITOR_BASE = "http://127.0.0.1:8222";
const POSTGRES_CONTAINER = process.env.FIGMA_QA_POSTGRES_CONTAINER || "figma-postgres";
const ACCOUNT = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const PRIVATE_KEY_PATH = path.resolve(
  process.env.LOAD_JWT_PRIVATE_KEY_PATH || path.join(BACKEND, "secrets", "jwt_private.pem"),
);
const ARTIFACT_DIR = path.resolve(
  process.env.FIGMA_SOAK_ARTIFACT_DIR
    || path.join(ROOT, "trash", "collaboration-audit", "long-soak"),
);
const RESULT_PATH = path.join(ARTIFACT_DIR, "result.json");
const CHECKPOINT_PATH = path.join(ARTIFACT_DIR, "checkpoint.json");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseDurationMs(value) {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(String(value).trim());
  if (!match) throw new Error(`invalid duration '${value}' (expected 250ms, 30s, 5m, 1h, or 1d)`);
  const amount = Number(match[1]);
  const multiplier = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]];
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`invalid duration '${value}'`);
  return amount * multiplier;
}

function positiveInteger(value, label) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${label} must be positive`);
  return parsed;
}

function loadConfig(env = process.env) {
  const durationMs = parseDurationMs(env.FIGMA_SOAK_DURATION || "1h");
  const scenario = String(env.FIGMA_SOAK_SCENARIO || "steady").trim().toLowerCase();
  if (scenario !== "steady" && scenario !== "rolling") {
    throw new Error("FIGMA_SOAK_SCENARIO must be steady or rolling");
  }
  const observationMode = String(env.FIGMA_SOAK_OBSERVATION_MODE || "local").trim().toLowerCase();
  if (observationMode !== "local" && observationMode !== "external") {
    throw new Error("FIGMA_SOAK_OBSERVATION_MODE must be local or external");
  }
  const defaultConsumerNodeId = scenario === "rolling"
    ? env.FIGMA_SOAK_MIGRATION_REALTIME_NODE_ID
    : env.FIGMA_REALTIME_NODE_ID;
  const natsConsumerNodeIds = String(
    env.FIGMA_SOAK_NATS_CONSUMER_NODE_IDS || defaultConsumerNodeId || "",
  )
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return {
    durationMs,
    scenario,
    clients: positiveInteger(env.FIGMA_SOAK_CLIENTS || 40, "FIGMA_SOAK_CLIENTS"),
    editIntervalMs: parseDurationMs(env.FIGMA_SOAK_EDIT_INTERVAL || "250ms"),
    awarenessIntervalMs: parseDurationMs(env.FIGMA_SOAK_AWARENESS_INTERVAL || "500ms"),
    sampleIntervalMs: parseDurationMs(env.FIGMA_SOAK_SAMPLE_INTERVAL || "30s"),
    maxP95Ms: Number(env.FIGMA_SOAK_MAX_P95_MS || 100),
    maxP99Ms: Number(env.FIGMA_SOAK_MAX_P99_MS || 250),
    maxLatencyMs: Number(env.FIGMA_SOAK_MAX_LATENCY_MS || 2_000),
    maxReconnectP95Ms: Number(env.FIGMA_SOAK_MAX_RECONNECT_P95_MS || 2_000),
    maxReplayP95Ms: Number(env.FIGMA_SOAK_MAX_REPLAY_P95_MS || 2_000),
    maxRssGrowthBytes: Number(env.FIGMA_SOAK_MAX_RSS_GROWTH_MB || 256) * 1024 * 1024,
    natsConsumerNodeIds,
    observationMode,
    requireRssSamples: true,
    requireBrokerSamples: true,
    requireDatabaseSamples: true,
    externalObservation: observationMode === "external" ? {
      postgresReadOnlyDsnConfigured: Boolean(env.FIGMA_SOAK_POSTGRES_READONLY_DSN),
      prometheusBaseConfigured: Boolean(env.FIGMA_SOAK_PROMETHEUS_BASE),
      prometheusTokenConfigured: Boolean(env.FIGMA_SOAK_PROMETHEUS_TOKEN),
      realtimeRssQueryConfigured: Boolean(env.FIGMA_SOAK_REALTIME_RSS_QUERY),
      natsMonitorBaseConfigured: Boolean(env.FIGMA_NATS_MONITOR_BASE),
      natsMonitorTokenConfigured: Boolean(env.FIGMA_NATS_MONITOR_TOKEN),
    } : null,
  };
}

function migrationCount(client) {
  if (client?.migrations_observed != null) return Number(client.migrations_observed || 0);
  if (client?.migrate_observed_ms != null) return 1;
  return Number(client?.acks_interrupted_by_migrate || 0) > 0 ? 1 : 0;
}

function brokerConsumersForNodes(sample, nodeIds) {
  const consumers = sample?.collaborationStream?.consumers || [];
  if (!Array.isArray(nodeIds) || nodeIds.length === 0) return consumers;
  return consumers.filter((consumer) => nodeIds.some((nodeId) => (
    String(consumer.name || "").includes(`_${nodeId}_`)
  )));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 8_000);
  try {
    const response = await fetch(url, {
      method: options.method || "GET",
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body ? { "content-type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    let body = text;
    if (text) {
      try { body = JSON.parse(text); } catch { /* keep text */ }
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function api(pathname, options = {}) {
  const response = await request(`${API_BASE}${pathname}`, options);
  if (!options.allowFailure && (response.status < 200 || response.status >= 300)) {
    throw new Error(
      `${options.method || "GET"} ${pathname} -> ${response.status}: ${
        typeof response.body === "string" ? response.body : JSON.stringify(response.body)
      }`,
    );
  }
  return response.body;
}

function runSync(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || ROOT,
    env: options.env || process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} exited ${result.status}: ${String(result.stderr || result.stdout).slice(-12_000)}`,
    );
  }
  return String(result.stdout || "").trim();
}

function configuredExternalFixture(config, env = process.env) {
  if (config.observationMode !== "external") return null;
  const workspaceId = String(env.FIGMA_SOAK_WORKSPACE_ID || "");
  const documentId = String(env.FIGMA_SOAK_DOCUMENT_ID || "");
  assert.match(workspaceId, UUID_RE, "FIGMA_SOAK_WORKSPACE_ID must be an existing UUID in external mode");
  assert.match(documentId, UUID_RE, "FIGMA_SOAK_DOCUMENT_ID must be an existing UUID in external mode");
  return { workspaceId, documentId, managed: false };
}

async function createFixture(config = loadConfig(), env = process.env) {
  const login = await api("/v1/auth/password", {
    method: "POST",
    body: { email: ACCOUNT, password: PASSWORD },
  });
  const token = login.access_token;
  assert.equal(typeof token, "string", "login response omitted access token");
  const externalFixture = configuredExternalFixture(config, env);
  if (externalFixture) {
    const document = await api(`/v1/documents/${externalFixture.documentId}`, { token });
    assert.equal(
      document.workspace_id,
      externalFixture.workspaceId,
      "configured external document does not belong to the configured workspace",
    );
    return externalFixture;
  }
  const workspace = await api("/v1/workspaces", {
    method: "POST",
    token,
    body: { name: `Collaboration soak ${new Date().toISOString()}` },
  });
  const document = await api("/v1/documents", {
    method: "POST",
    token,
    body: {
      workspace_id: workspace.id,
      project_id: null,
      name: "Long-running collaboration soak sentinel",
      draft: false,
      kind: "design",
    },
  });
  return { workspaceId: workspace.id, documentId: document.id, managed: true };
}

async function cleanupFixture(fixture) {
  if (!fixture?.workspaceId || fixture.managed === false) return;
  let token = null;
  try {
    token = (await api("/v1/auth/password", {
      method: "POST",
      body: { email: ACCOUNT, password: PASSWORD },
    })).access_token;
  } catch { /* retain cleanup diagnostics below */ }
  if (!token) return;
  if (fixture.documentId) {
    await api(`/v1/documents/${fixture.documentId}`, {
      method: "DELETE", token, allowFailure: true,
    });
    await api(`/v1/documents/${fixture.documentId}?purge=true`, {
      method: "DELETE", token, allowFailure: true,
    });
  }
  await api(`/v1/workspaces/${fixture.workspaceId}`, {
    method: "DELETE", token, allowFailure: true,
  });
}

async function databaseSample(fixture, config, env = process.env) {
  for (const value of [fixture.documentId, fixture.workspaceId]) {
    assert.match(value, /^[0-9a-f-]{36}$/i);
  }
  const sql = `
    SELECT json_build_object(
      'latestUpdateSeq', d.latest_update_seq,
      'pendingOutbox', (
        SELECT count(*) FROM realtime_event_outbox o
        WHERE o.workspace_id = '${fixture.workspaceId}'::uuid AND o.published_at IS NULL
      )
    )::text
    FROM documents d WHERE d.id = '${fixture.documentId}'::uuid
  `;
  let stdout;
  if (config.observationMode === "external") {
    assert.ok(
      env.FIGMA_SOAK_POSTGRES_READONLY_DSN,
      "FIGMA_SOAK_POSTGRES_READONLY_DSN is required in external observation mode",
    );
    const psqlBinary = resolvePsqlBinary(env);
    assert.ok(
      psqlBinary,
      "psql is required in external observation mode (install libpq or set FIGMA_SOAK_PSQL_BIN)",
    );
    ({ stdout } = await execFileAsync(psqlBinary, ["-tAc", sql], {
      env: {
        ...env,
        PGDATABASE: env.FIGMA_SOAK_POSTGRES_READONLY_DSN,
        PGCONNECT_TIMEOUT: env.PGCONNECT_TIMEOUT || "5",
      },
      maxBuffer: 1024 * 1024,
    }));
  } else {
    ({ stdout } = await execFileAsync("docker", [
      "exec", POSTGRES_CONTAINER,
      "psql", "-U", "figma", "-d", "figma", "-tAc", sql,
    ], { maxBuffer: 1024 * 1024 }));
  }
  const text = stdout.trim();
  return text ? JSON.parse(text) : null;
}

async function prometheusScalar(baseUrl, query, token) {
  assert.ok(baseUrl, "FIGMA_SOAK_PROMETHEUS_BASE is required in external observation mode");
  assert.ok(query, "FIGMA_SOAK_REALTIME_RSS_QUERY is required in external observation mode");
  const endpoint = new URL("api/v1/query", `${String(baseUrl).replace(/\/?$/, "/")}`);
  endpoint.searchParams.set("query", query);
  const response = await request(endpoint.toString(), { token, timeoutMs: 8_000 });
  if (response.status < 200 || response.status >= 300 || response.body?.status !== "success") {
    throw new Error(`Prometheus query failed with HTTP ${response.status}`);
  }
  const series = Array.isArray(response.body?.data?.result) ? response.body.data.result : [];
  const values = series
    .map((entry) => Number(entry?.value?.[1]))
    .filter(Number.isFinite);
  if (values.length === 0) throw new Error("Prometheus RSS query returned no numeric series");
  return values.reduce((sum, value) => sum + value, 0);
}

async function realtimeProcessSample(config, env = process.env) {
  if (config.observationMode === "external") {
    const rssBytes = await prometheusScalar(
      env.FIGMA_SOAK_PROMETHEUS_BASE,
      env.FIGMA_SOAK_REALTIME_RSS_QUERY,
      env.FIGMA_SOAK_PROMETHEUS_TOKEN,
    );
    return { pid: null, rssBytes, elapsed: null, source: "prometheus" };
  }
  const processBase = env.FIGMA_SOAK_PROCESS_BASE || REALTIME_BASE;
  const processPort = new URL(processBase).port || (processBase.startsWith("https:") ? "443" : "80");
  const { stdout: pidText } = await execFileAsync("lsof", [`-tiTCP:${processPort}`, "-sTCP:LISTEN"]);
  const pid = pidText.trim().split(/\s+/)[0];
  if (!pid) return null;
  const { stdout } = await execFileAsync("ps", ["-o", "rss=,etime=", "-p", pid]);
  const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(stdout);
  return match ? { pid: Number(pid), rssBytes: Number(match[1]) * 1024, elapsed: match[2] } : null;
}

function collaborationStream(jsz) {
  for (const account of jsz?.account_details || []) {
    for (const stream of account.stream_detail || []) {
      if (stream.name === "collaboration_events") return stream;
    }
  }
  return null;
}

function metricValue(text, name) {
  const line = String(text).split("\n").find((entry) => entry.startsWith(`${name} `));
  return line ? Number(line.trim().split(/\s+/).at(-1)) : null;
}

async function captureSample(fixture, startedAtMs, loadRunning = true, config = loadConfig(), env = process.env) {
  const natsMonitorBase = env.FIGMA_NATS_MONITOR_BASE || DEFAULT_NATS_MONITOR_BASE;
  const opsToken = env.FIGMA_SOAK_OPS_TOKEN;
  const probes = await Promise.allSettled([
    request(`${API_BASE}/healthz`, { token: opsToken }),
    request(`${API_BASE}/readyz?strict=1`, { token: opsToken }),
    request(`${REALTIME_BASE}/healthz`, { token: opsToken }),
    request(`${REALTIME_BASE}/readyz?strict=1`, { token: opsToken }),
    request(`${VIEWER_BASE}/health`),
    request(`${API_BASE}/healthz/deep`, { token: opsToken }),
    request(`${REALTIME_BASE}/metrics`, { token: opsToken }),
    request(`${natsMonitorBase}/jsz?streams=true&consumers=true`, {
      token: env.FIGMA_NATS_MONITOR_TOKEN,
    }),
    databaseSample(fixture, config, env),
    realtimeProcessSample(config, env),
  ]);
  const value = (index) => probes[index].status === "fulfilled" ? probes[index].value : null;
  const error = (index) => probes[index].status === "rejected" ? probes[index].reason?.message : null;
  const stream = collaborationStream(value(7)?.body);
  return {
    capturedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAtMs,
    loadRunning,
    services: {
      apiLive: value(0)?.status ?? null,
      apiReady: value(1)?.status ?? null,
      realtimeLive: value(2)?.status ?? null,
      realtimeReady: value(3)?.status ?? null,
      viewer: value(4)?.status ?? null,
      deepHealth: value(5)?.status ?? null,
    },
    dependencies: value(5)?.body?.dependencies || null,
    realtime: {
      activeConnections: metricValue(value(6)?.body, "realtime_active_connections"),
      process: value(9),
    },
    collaborationStream: stream ? {
      messages: stream.state?.messages ?? null,
      bytes: stream.state?.bytes ?? null,
      consumers: (stream.consumer_detail || []).map((consumer) => ({
        name: consumer.name,
        numPending: consumer.num_pending,
        numAckPending: consumer.num_ack_pending,
        numRedelivered: consumer.num_redelivered,
      })),
    } : null,
    database: value(8),
    errors: probes.map((_, index) => error(index)).filter(Boolean),
  };
}

function atomicWrite(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`);
  fs.renameSync(temporary, file);
}

function evaluateSoak(loadReport, samples, config) {
  const failures = [];
  const clients = Array.isArray(loadReport?.per_client) ? loadReport.per_client : [];
  const expectedScenario = config.scenario || "steady";
  if (loadReport?.scenario !== expectedScenario) {
    failures.push(`load report scenario was not ${expectedScenario}`);
  }
  if (loadReport?.clients !== config.clients) failures.push("load report client count drifted");
  if (clients.length !== config.clients) failures.push(`only ${clients.length}/${config.clients} client reports returned`);
  if ((loadReport?.elapsed_seconds || 0) * 1000 < config.durationMs * 0.98) {
    failures.push("load process ended before 98% of the requested duration");
  }

  const nonEditors = clients.filter((client) => client.session_mode !== "edit");
  if (nonEditors.length) failures.push(`${nonEditors.length} clients were not admitted as editors`);
  const dropped = clients.reduce((sum, client) => sum + Number(client.frames_dropped || 0), 0);
  const timeouts = clients.reduce((sum, client) => sum + Number(client.ack_timeouts || 0), 0);
  const migrations = clients.reduce((sum, client) => sum + migrationCount(client), 0);
  const interruptedEditAcks = clients.reduce((sum, client) => (
    sum + Number(client.acks_interrupted_by_migrate || 0)
  ), 0);
  if (dropped) failures.push(`${dropped} frames were dropped`);
  if (timeouts) failures.push(`${timeouts} updates timed out`);
  if (expectedScenario === "steady" && migrations) {
    failures.push(`${migrations} unexpected migrations were observed`);
  }
  if (expectedScenario === "steady" && interruptedEditAcks) {
    failures.push(`${interruptedEditAcks} ACKs were interrupted by unexpected migration`);
  }

  const accountingFailures = clients.filter((client) => (
    Number(client.edits_sent || 0) !== Number(client.acks_received || 0)
      + Number(client.ack_timeouts || 0)
      + Number(client.acks_interrupted_by_migrate || 0)
  ));
  if (accountingFailures.length) failures.push(`${accountingFailures.length} clients failed exact edit/ACK accounting`);
  if (clients.some((client) => Number(client.edits_sent || 0) > 0 && Number(client.acks_received || 0) === 0)) {
    failures.push("at least one editing client received zero ACKs");
  }

  let rolling = null;
  if (expectedScenario === "rolling") {
    const missingMigrate = clients.filter((client) => migrationCount(client) < 1);
    const missingReconnect = clients.filter((client) => (
      Number(client.reconnects_completed || 0) < Number(client.migrations_observed || 0)
    ));
    const insufficientReplay = clients.filter((client) => (
      Number(client.replay_updates_sent || 0) < Number(client.migrations_observed || 0)
    ));
    const replaySent = clients.reduce((sum, client) => sum + Number(client.replay_updates_sent || 0), 0);
    const replayAcks = clients.reduce((sum, client) => sum + Number(client.replay_acks_received || 0), 0);
    const replayTimeouts = clients.reduce((sum, client) => sum + Number(client.replay_ack_timeouts || 0), 0);
    const replayInterruptions = clients.reduce((sum, client) => (
      sum + Number(client.replays_interrupted_by_migrate || 0)
    ), 0);
    if (missingMigrate.length) failures.push(`${missingMigrate.length} rolling clients never observed MIGRATE`);
    if (missingReconnect.length) failures.push(`${missingReconnect.length} rolling clients did not complete every reconnect`);
    if (insufficientReplay.length) failures.push(`${insufficientReplay.length} rolling clients did not publish one full-state replay per migration`);
    if (replayAcks !== replaySent) failures.push(`full-state replay ACK accounting was ${replayAcks}/${replaySent}`);
    if (replayTimeouts) failures.push(`${replayTimeouts} full-state replays timed out`);
    if (replayInterruptions) failures.push(`${replayInterruptions} full-state replays were interrupted by another migration`);

    const replayLatency = loadReport?.latencies?.find((entry) => entry.label === "full_state_replay_rtt");
    const reconnectLatency = loadReport?.latencies?.find((entry) => entry.label === "handshake_reconnect");
    if (!replayLatency || replayLatency.count !== replayAcks) {
      failures.push("full-state replay latency count did not equal replay ACK total");
    }
    if (!reconnectLatency || reconnectLatency.count < clients.length) {
      failures.push("reconnect handshake latency did not cover every rolling client");
    }
    if (replayLatency?.p95_ms > config.maxReplayP95Ms) {
      failures.push(`full-state replay p95 ${replayLatency.p95_ms} ms exceeded ${config.maxReplayP95Ms} ms`);
    }
    if (reconnectLatency?.p95_ms > config.maxReconnectP95Ms) {
      failures.push(`reconnect p95 ${reconnectLatency.p95_ms} ms exceeded ${config.maxReconnectP95Ms} ms`);
    }
    rolling = {
      clientsMissingMigrate: missingMigrate.length,
      clientsMissingReconnect: missingReconnect.length,
      clientsMissingReplay: insufficientReplay.length,
      replaySent,
      replayAcks,
      replayTimeouts,
      replayInterruptions,
      replayLatency: replayLatency || null,
      reconnectLatency: reconnectLatency || null,
    };
  }

  const syncLatency = loadReport?.latencies?.find((entry) => entry.label === "sync_update_rtt");
  const totalAcks = clients.reduce((sum, client) => sum + Number(client.acks_received || 0), 0);
  if (!syncLatency || syncLatency.count !== totalAcks) failures.push("global latency count did not equal per-client ACK total");
  if (syncLatency?.p95_ms > config.maxP95Ms) failures.push(`sync p95 ${syncLatency.p95_ms} ms exceeded ${config.maxP95Ms} ms`);
  if (syncLatency?.p99_ms > config.maxP99Ms) failures.push(`sync p99 ${syncLatency.p99_ms} ms exceeded ${config.maxP99Ms} ms`);
  if (syncLatency?.max_ms > config.maxLatencyMs) failures.push(`sync max ${syncLatency.max_ms} ms exceeded ${config.maxLatencyMs} ms`);

  const unhealthySamples = samples.filter((sample) => (
    Object.values(sample.services || {}).some((status) => status !== 200)
    || (sample.errors || []).length > 0
  ));
  if (unhealthySamples.length) failures.push(`${unhealthySamples.length}/${samples.length} checkpoint samples were unhealthy`);
  const warmupMs = config.clients * 20 + 5_000;
  const latestMigrationMs = expectedScenario === "rolling"
    ? Math.max(0, ...clients.map((client) => Number(client.migrate_observed_ms || 0)))
    : 0;
  // REALTIME_BASE points at the candidate during rolling qualification, so
  // zero candidate connections before MIGRATE are expected. Start the
  // connection-count gate after every client has seen cutover plus the
  // configured reconnect budget. The explicit reconnect/replay checks above
  // still fail closed when a handoff is slow or lost.
  const connectionGateStartsAtMs = expectedScenario === "rolling"
    ? Math.max(warmupMs, latestMigrationMs + Number(config.maxReconnectP95Ms || 0))
    : warmupMs;
  const underconnected = samples.filter((sample) => (
    sample.loadRunning !== false
    && sample.elapsedMs >= connectionGateStartsAtMs
    && Number(sample.realtime?.activeConnections || 0) < config.clients
  ));
  if (underconnected.length) failures.push(`${underconnected.length} post-warmup samples had fewer than ${config.clients} connections`);

  const rss = samples
    .filter((sample) => sample.elapsedMs >= warmupMs)
    .map((sample) => sample.realtime?.process?.rssBytes)
    .filter(Number.isFinite);
  if (config.requireRssSamples && rss.length < 2) {
    failures.push("fewer than two realtime RSS samples were available");
  }
  const rssGrowthBytes = rss.length > 1 ? rss.at(-1) - rss[0] : null;
  if (rssGrowthBytes != null && rssGrowthBytes > config.maxRssGrowthBytes) {
    failures.push(`realtime RSS grew by ${(rssGrowthBytes / 1024 / 1024).toFixed(1)} MiB`);
  }
  const scopedBrokerSamples = samples
    .map((sample) => ({
      sample,
      consumers: brokerConsumersForNodes(sample, config.natsConsumerNodeIds),
    }))
    .filter(({ sample, consumers }) => sample.collaborationStream != null && consumers.length > 0);
  const pendingBrokerSamples = scopedBrokerSamples.filter(({ consumers }) => (
    consumers.some((consumer) => (
      Number(consumer.numPending || 0) > 0 || Number(consumer.numAckPending || 0) > 0
    ))
  ));
  if (config.requireBrokerSamples && scopedBrokerSamples.length < 2) {
    const scope = config.natsConsumerNodeIds?.length
      ? ` for node(s) ${config.natsConsumerNodeIds.join(", ")}`
      : "";
    failures.push(`fewer than two NATS collaboration-stream samples were available${scope}`);
  }
  if (pendingBrokerSamples.length) failures.push(`${pendingBrokerSamples.length} samples observed collaboration consumer lag`);
  const databaseSamples = samples.filter((sample) => sample.database != null);
  if (config.requireDatabaseSamples && databaseSamples.length < 2) {
    failures.push("fewer than two PostgreSQL outbox samples were available");
  }
  if (samples.at(-1)?.database?.pendingOutbox !== 0) failures.push("fixture workspace retained pending outbox rows");

  const regressedCounters = Object.values(loadReport?.metrics_diff?.counters || {})
    .filter((counter) => counter.regressed).length;
  if (regressedCounters) failures.push(`${regressedCounters} realtime counters regressed during the run`);

  return {
    passed: failures.length === 0,
    failures,
    totals: {
      editsSent: clients.reduce((sum, client) => sum + client.edits_sent, 0),
      totalAcks,
      dropped,
      timeouts,
      migrations,
      interruptedEditAcks,
    },
    latency: syncLatency || null,
    rolling,
    rssGrowthBytes,
    checkpointSamples: samples.length,
  };
}

function spawnLoad(fixture, config) {
  const child = spawn(path.join(BACKEND, "target", "debug", "figma-load"), [
    config.scenario,
    "--clients", String(config.clients),
    "--duration", `${config.durationMs}ms`,
    "--edit-interval", `${config.editIntervalMs}ms`,
    "--awareness-interval", `${config.awarenessIntervalMs}ms`,
  ], {
    cwd: BACKEND,
    env: {
      ...process.env,
      RUST_LOG: process.env.RUST_LOG || "warn",
      LOAD_API_URL: API_BASE,
      LOAD_REALTIME_WS_URL: process.env.FIGMA_SOAK_INITIAL_REALTIME_WS_URL
        || `${REALTIME_BASE.replace(/^http/, "ws").replace(/\/$/, "")}/ws`,
      LOAD_REALTIME_HTTP_URL: REALTIME_BASE,
      LOAD_REALTIME_NODE_ID: process.env.FIGMA_REALTIME_NODE_ID || "realtime-local",
      LOAD_JWT_ISSUER: process.env.JWT_ISSUER || "figma-api.local",
      LOAD_JWT_AUDIENCE: process.env.JWT_AUDIENCE_REALTIME || "realtime",
      LOAD_JWT_PRIVATE_KEY_PATH: PRIVATE_KEY_PATH,
      LOAD_DOC_ID: fixture.documentId,
      LOAD_WORKSPACE_ID: fixture.workspaceId,
      ...(config.scenario === "rolling" ? {
        LOAD_MIGRATION_REALTIME_WS_URL: process.env.FIGMA_SOAK_MIGRATION_REALTIME_WS_URL || "",
        LOAD_MIGRATION_REALTIME_NODE_ID: process.env.FIGMA_SOAK_MIGRATION_REALTIME_NODE_ID || "",
        LOAD_MAX_MIGRATIONS_PER_CLIENT: process.env.FIGMA_SOAK_MAX_MIGRATIONS_PER_CLIENT || "1",
      } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  const stderrLines = [];
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => {
    stderrLines.push(...String(chunk).split("\n").filter(Boolean));
    if (stderrLines.length > 500) stderrLines.splice(0, stderrLines.length - 500);
  });
  const completion = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, stdout, stderrLines }));
  });
  return { child, completion };
}

async function main() {
  const config = loadConfig();
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  assert.ok(fs.existsSync(PRIVATE_KEY_PATH), `missing realtime private key: ${PRIVATE_KEY_PATH}`);
  runSync("cargo", ["build", "-p", "figma-load"], { cwd: BACKEND });

  let fixture = null;
  let load = null;
  const samples = [];
  const startedAt = new Date().toISOString();
  const startedAtMs = Date.now();
  let completion = null;
  let finalError = null;
  try {
    fixture = await createFixture(config);
    load = spawnLoad(fixture, config);
    let settled = false;
    completion = load.completion.then((result) => { settled = true; return result; });

    while (!settled) {
      const sample = await captureSample(fixture, startedAtMs, true, config).catch((error) => ({
        capturedAt: new Date().toISOString(),
        elapsedMs: Date.now() - startedAtMs,
        services: {},
        errors: [error.message],
      }));
      samples.push(sample);
      atomicWrite(CHECKPOINT_PATH, {
        schemaVersion: 1,
        status: "running",
        startedAt,
        updatedAt: sample.capturedAt,
        config,
        fixture,
        samples,
      });
      await Promise.race([completion, wait(config.sampleIntervalMs)]);
    }

    const childResult = await completion;
    if (childResult.code !== 0) {
      throw new Error(`figma-load exited ${childResult.code ?? childResult.signal}: ${childResult.stderrLines.slice(-40).join("\n")}`);
    }
    const loadReport = JSON.parse(childResult.stdout);
    samples.push(await captureSample(fixture, startedAtMs, false, config));
    const qualification = evaluateSoak(loadReport, samples, config);
    const result = {
      schemaVersion: 1,
      status: qualification.passed ? "passed" : "failed",
      startedAt,
      completedAt: new Date().toISOString(),
      config,
      fixture,
      qualification,
      samples,
      loadReport,
      stderrTail: childResult.stderrLines,
    };
    atomicWrite(RESULT_PATH, result);
    atomicWrite(CHECKPOINT_PATH, { ...result, status: result.status });
    if (!qualification.passed) {
      finalError = new Error(qualification.failures.join("; "));
    } else {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    }
  } catch (error) {
    finalError = error;
    if (load?.child && load.child.exitCode == null) load.child.kill("SIGINT");
    atomicWrite(RESULT_PATH, {
      schemaVersion: 1,
      status: "failed",
      startedAt,
      completedAt: new Date().toISOString(),
      config,
      fixture,
      samples,
      error: error.stack || error.message,
    });
  } finally {
    await cleanupFixture(fixture).catch((error) => {
      finalError ||= new Error(`fixture cleanup failed: ${error.message}`);
    });
  }
  if (finalError) throw finalError;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  evaluateSoak,
  configuredExternalFixture,
  loadConfig,
  main,
  parseDurationMs,
  prometheusScalar,
};
