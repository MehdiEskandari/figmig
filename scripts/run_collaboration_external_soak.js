#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const {
  discoverRuntime,
  evaluateProductionQualification,
} = require("./check_collaboration_production_preflight.js");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_CONFIG_PATH = path.join(ROOT, "config", "collaboration-production-qualification.json");

function present(value) {
  return typeof value === "string" ? value.trim().length > 0 : value != null;
}

function parseArgs(argv) {
  const args = {
    config: process.env.FIGMA_PRODUCTION_QUALIFICATION_CONFIG || DEFAULT_CONFIG_PATH,
    dryRun: false,
    rolling: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--config") args.config = argv[++index];
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--rolling") args.rolling = true;
    else if (arg === "--help") args.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!present(args.config)) throw new Error("--config requires a path");
  return args;
}

function usage() {
  return [
    "Usage: node scripts/run_collaboration_external_soak.js [options]",
    "",
    "Options:",
    "  --config PATH  production qualification config",
    "  --dry-run      validate and print a redacted execution summary",
    "  --rolling      use migration-aware rolling-deployment workload",
    "  --help         show this help",
  ].join("\n");
}

function referencedValue(sourceEnv, envName, label) {
  if (!present(envName) || !present(sourceEnv[envName])) {
    throw new Error(`${label} is not available through its configured environment-variable reference`);
  }
  return sourceEnv[envName];
}

function buildExternalSoakEnv(config, sourceEnv = process.env, runtime = {}) {
  const qualification = evaluateProductionQualification(config, {
    env: sourceEnv,
    nowMs: runtime.nowMs ?? Date.now(),
    pathExists: runtime.pathExists || fs.existsSync,
    kubectlContexts: runtime.kubectlContexts || [],
    physicalDeviceIds: runtime.physicalDeviceIds || [],
    tools: runtime.tools || {},
  });
  const readinessKey = runtime.rolling ? "rollingDeployments" : "multiDaySoak";
  const readiness = qualification.qualifications[readinessKey];
  if (readiness.status !== "ready") {
    throw new Error(`external ${runtime.rolling ? "rolling" : "soak"} preflight blocked: ${readiness.missing.join("; ")}`);
  }

  const environment = config.environment;
  const soak = config.soak;
  const observability = config.observability;
  const thresholds = soak.thresholds;
  const target = { ...sourceEnv };
  target.FIGMA_SOAK_OBSERVATION_MODE = "external";
  target.FIGMA_SOAK_SCENARIO = runtime.rolling ? "rolling" : "steady";
  target.FIGMA_API_BASE = environment.apiBaseUrl;
  target.FIGMA_REALTIME_BASE = runtime.rolling
    ? config.deployment.candidateRealtimeHttpBaseUrl
    : environment.realtimeHttpBaseUrl;
  target.FIGMA_VIEWER_BASE = environment.viewerBaseUrl;
  target.FIGMA_REALTIME_NODE_ID = environment.realtimeNodeId;
  target.FIGMA_SOAK_INITIAL_REALTIME_WS_URL = environment.realtimeWsUrl;
  target.FIGMA_SOAK_WORKSPACE_ID = environment.workspaceId;
  target.FIGMA_SOAK_DOCUMENT_ID = environment.documentId;
  target.JWT_ISSUER = environment.jwtIssuer;
  target.JWT_AUDIENCE_REALTIME = environment.realtimeAudience;
  target.FIGMA_QA_ACCOUNT_A = referencedValue(
    sourceEnv,
    environment.accountEmailEnv,
    "external soak account email",
  );
  target.FIGMA_QA_PASSWORD = referencedValue(
    sourceEnv,
    environment.accountPasswordEnv,
    "external soak account password",
  );
  target.LOAD_JWT_PRIVATE_KEY_PATH = referencedValue(
    sourceEnv,
    environment.jwtPrivateKeyPathEnv,
    "external soak JWT private-key path",
  );
  target.FIGMA_SOAK_POSTGRES_READONLY_DSN = referencedValue(
    sourceEnv,
    soak.postgresReadOnlyDsnEnv,
    "external soak PostgreSQL DSN",
  );
  target.FIGMA_SOAK_PROMETHEUS_BASE = observability.prometheusBaseUrl;
  const telemetryToken = referencedValue(
    sourceEnv,
    observability.queryCredentialEnv,
    "external soak Prometheus credential",
  );
  target.FIGMA_SOAK_PROMETHEUS_TOKEN = telemetryToken;
  // The staging edge uses the same operator credential to protect raw
  // health/metrics probes. Keep it environment-only: both the JS checkpoint
  // sampler and Rust load client consume it, but neither serializes it.
  target.FIGMA_SOAK_OPS_TOKEN = telemetryToken;
  target.LOAD_METRICS_BEARER_TOKEN = telemetryToken;
  target.FIGMA_SOAK_REALTIME_RSS_QUERY = soak.realtimeRssQuery;
  target.FIGMA_NATS_MONITOR_BASE = soak.natsMonitorBaseUrl;
  if (present(soak.natsMonitorCredentialEnv)) {
    target.FIGMA_NATS_MONITOR_TOKEN = referencedValue(
      sourceEnv,
      soak.natsMonitorCredentialEnv,
      "external soak NATS monitor credential",
    );
  } else {
    delete target.FIGMA_NATS_MONITOR_TOKEN;
  }
  target.FIGMA_SOAK_DURATION = soak.duration;
  target.FIGMA_SOAK_CLIENTS = String(soak.clients);
  target.FIGMA_SOAK_EDIT_INTERVAL = soak.editInterval || "250ms";
  target.FIGMA_SOAK_AWARENESS_INTERVAL = soak.awarenessInterval || "500ms";
  target.FIGMA_SOAK_SAMPLE_INTERVAL = soak.sampleInterval || "30s";
  target.FIGMA_SOAK_MAX_P95_MS = String(thresholds.maxP95Ms);
  target.FIGMA_SOAK_MAX_P99_MS = String(thresholds.maxP99Ms);
  target.FIGMA_SOAK_MAX_LATENCY_MS = String(thresholds.maxLatencyMs);
  target.FIGMA_SOAK_MAX_RSS_GROWTH_MB = String(thresholds.maxRssGrowthMb);
  target.FIGMA_SOAK_MAX_RECONNECT_P95_MS = String(thresholds.maxReconnectP95Ms || 2_000);
  target.FIGMA_SOAK_MAX_REPLAY_P95_MS = String(thresholds.maxReplayP95Ms || 2_000);
  if (runtime.rolling) {
    target.FIGMA_SOAK_MIGRATION_REALTIME_WS_URL = config.deployment.candidateRealtimeWsUrl;
    target.FIGMA_SOAK_MIGRATION_REALTIME_NODE_ID = config.deployment.candidateRealtimeNodeId;
    target.FIGMA_SOAK_MAX_MIGRATIONS_PER_CLIENT = String(
      config.deployment.maxMigrationsPerClient || 1,
    );
    target.FIGMA_SOAK_NATS_CONSUMER_NODE_IDS = config.deployment.candidateRealtimeNodeId;
  } else {
    delete target.FIGMA_SOAK_MIGRATION_REALTIME_WS_URL;
    delete target.FIGMA_SOAK_MIGRATION_REALTIME_NODE_ID;
    delete target.FIGMA_SOAK_MAX_MIGRATIONS_PER_CLIENT;
    target.FIGMA_SOAK_NATS_CONSUMER_NODE_IDS = environment.realtimeNodeId;
  }
  target.FIGMA_SOAK_ARTIFACT_DIR = path.isAbsolute(soak.artifactDir)
    ? soak.artifactDir
    : path.resolve(ROOT, soak.artifactDir);
  return target;
}

function redactedExecutionSummary(config, mappedEnv) {
  return {
    schemaVersion: 1,
    status: "ready",
    safetyBoundary: "Dry-run only: no external traffic, deployment, fault, email, alert, or device action was performed.",
    target: {
      environment: config.environment.name,
      apiBaseUrl: config.environment.apiBaseUrl,
      realtimeHttpBaseUrl: config.environment.realtimeHttpBaseUrl,
      realtimeWsUrl: config.environment.realtimeWsUrl,
      viewerBaseUrl: config.environment.viewerBaseUrl,
      realtimeNodeId: config.environment.realtimeNodeId,
      candidateRealtimeHttpBaseUrl: config.deployment?.candidateRealtimeHttpBaseUrl || null,
      candidateRealtimeWsUrl: config.deployment?.candidateRealtimeWsUrl || null,
      candidateRealtimeNodeId: config.deployment?.candidateRealtimeNodeId || null,
      workspaceId: config.environment.workspaceId,
      documentId: config.environment.documentId,
    },
    run: {
      duration: mappedEnv.FIGMA_SOAK_DURATION,
      clients: Number(mappedEnv.FIGMA_SOAK_CLIENTS),
      sampleInterval: mappedEnv.FIGMA_SOAK_SAMPLE_INTERVAL,
      artifactDir: mappedEnv.FIGMA_SOAK_ARTIFACT_DIR,
      observationMode: mappedEnv.FIGMA_SOAK_OBSERVATION_MODE,
      scenario: mappedEnv.FIGMA_SOAK_SCENARIO,
      observedRealtimeHttpBaseUrl: mappedEnv.FIGMA_REALTIME_BASE,
      initialRealtimeWsUrl: mappedEnv.FIGMA_SOAK_INITIAL_REALTIME_WS_URL,
      natsConsumerNodeIds: mappedEnv.FIGMA_SOAK_NATS_CONSUMER_NODE_IDS,
    },
    observations: {
      postgresReadOnlyDsnPresent: Boolean(mappedEnv.FIGMA_SOAK_POSTGRES_READONLY_DSN),
      prometheusCredentialPresent: Boolean(mappedEnv.FIGMA_SOAK_PROMETHEUS_TOKEN),
      opsCredentialPresent: Boolean(mappedEnv.FIGMA_SOAK_OPS_TOKEN),
      natsMonitorCredentialPresent: Boolean(mappedEnv.FIGMA_NATS_MONITOR_TOKEN),
      realtimeRssQueryPresent: Boolean(mappedEnv.FIGMA_SOAK_REALTIME_RSS_QUERY),
    },
    secretsIncluded: false,
  };
}

async function main(argv = process.argv.slice(2), sourceEnv = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const configPath = path.resolve(args.config);
  if (!fs.existsSync(configPath)) throw new Error(`qualification config not found: ${configPath}`);
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const runtime = discoverRuntime(sourceEnv);
  runtime.rolling = args.rolling;
  const mappedEnv = buildExternalSoakEnv(config, sourceEnv, runtime);
  if (args.dryRun) {
    process.stdout.write(`${JSON.stringify(redactedExecutionSummary(config, mappedEnv), null, 2)}\n`);
    return;
  }
  Object.assign(process.env, mappedEnv);
  // Load after environment mapping because the soak module resolves endpoint
  // and account constants at module initialization.
  const { main: runSoak } = require("./check_collaboration_soak.js");
  await runSoak();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  buildExternalSoakEnv,
  parseArgs,
  redactedExecutionSummary,
};
