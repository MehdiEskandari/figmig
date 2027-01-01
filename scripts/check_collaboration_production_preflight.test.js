"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  QUALIFICATION_KEYS,
  evaluateProductionQualification,
  parseAdbPhysicalDeviceIds,
  parseDurationMs,
  parseXctracePhysicalMobileDeviceIds,
  validExternalUrl,
} = require("./check_collaboration_production_preflight.js");
const { psqlCandidates, resolvePsqlBinary } = require("./psql-client.cjs");

const NOW = Date.parse("2026-07-18T03:00:00Z");

function completeConfig() {
  const controlRefs = {
    failoverRef: "runbooks/failover",
    failbackRef: "runbooks/failback",
    backupRestoreRef: "runbooks/backup-restore",
  };
  return {
    schemaVersion: 1,
    environment: {
      name: "production-like-staging",
      apiBaseUrl: "https://api.staging.example.com",
      realtimeHttpBaseUrl: "https://realtime.staging.example.com",
      realtimeWsUrl: "wss://realtime.staging.example.com/ws",
      viewerBaseUrl: "https://viewer.staging.example.com",
      realtimeNodeId: "realtime-staging-use1",
      jwtIssuer: "figma-api.staging.example.com",
      realtimeAudience: "realtime",
      accountEmailEnv: "QUAL_ACCOUNT_EMAIL",
      accountPasswordEnv: "QUAL_ACCOUNT_PASSWORD",
      jwtPrivateKeyPathEnv: "QUAL_JWT_KEY_PATH",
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
      postgresReadOnlyDsnEnv: "QUAL_POSTGRES_DSN",
      natsMonitorBaseUrl: "https://nats-monitor.staging.example.com",
      realtimeRssQuery: "sum(process_resident_memory_bytes{service=\"figma-realtime\"})",
      pendingOutboxQuery: "sum(figma_realtime_outbox_pending)",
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
      candidateRealtimeNodeId: "realtime-staging-candidate",
      rollbackRef: "runbooks/rolling-deploy-rollback",
      approved: true,
      approvedBy: "release-manager@example.com",
    },
    regions: [
      {
        name: "us-east-1",
        apiBaseUrl: "https://api.use1.staging.example.com",
        realtimeWsUrl: "wss://realtime.use1.staging.example.com/ws",
      },
      {
        name: "eu-west-1",
        apiBaseUrl: "https://api.euw1.staging.example.com",
        realtimeWsUrl: "wss://realtime.euw1.staging.example.com/ws",
      },
    ],
    failover: {
      trafficShiftRef: "runbooks/traffic-shift",
      partitionRef: "runbooks/region-partition",
      failoverRef: "runbooks/region-failover",
      failbackRef: "runbooks/region-failback",
      approved: true,
      approvedBy: "release-manager@example.com",
    },
    mobile: {
      provider: "device-lab",
      credentialEnv: "QUAL_DEVICE_LAB_TOKEN",
      accountEmailEnv: "QUAL_MOBILE_EMAIL",
      accountPasswordEnv: "QUAL_MOBILE_PASSWORD",
      devices: [
        { platform: "ios", id: "ios-physical-1", physical: true, browser: "Safari" },
        { platform: "android", id: "android-physical-1", physical: true, browser: "Chrome" },
      ],
    },
    email: {
      provider: "sendgrid",
      credentialEnvNames: ["SENDGRID_API_KEY"],
      from: "collaboration-qa@example.com",
      senderVerified: true,
      testRecipients: ["delivery-qa@example.net"],
      authorized: true,
      approvedBy: "release-manager@example.com",
    },
    recovery: {
      services: {
        postgres: { replicated: true, ...controlRefs },
        redis: { replicated: true, ...controlRefs },
        nats: { replicated: true, ...controlRefs },
        objectStorage: { replicated: true, ...controlRefs },
      },
      snapshotOrphanLifecycleRef: "runbooks/snapshot-orphan-lifecycle",
      approved: true,
      approvedBy: "storage-owner@example.com",
    },
    observability: {
      prometheusBaseUrl: "https://prometheus.staging.example.com",
      otlpEndpoint: "https://otlp.staging.example.com",
      dashboardUrl: "https://grafana.staging.example.com/d/collaboration",
      queryCredentialEnv: "QUAL_TELEMETRY_TOKEN",
      retentionHours: 96,
      requiredQueries: [
        "sync p95/p99 latency",
        "API and realtime error rate",
        "active connections and reconnects",
        "outbox and broker backlog",
      ],
    },
    alerts: {
      managerUrl: "https://alertmanager.staging.example.com",
      testRoute: "collaboration-qualification",
      destination: "qa-on-call",
      ackEvidenceRef: "incident-system/test-alerts",
      credentialEnv: "QUAL_ALERT_TOKEN",
      authorized: true,
      approvedBy: "on-call-manager@example.com",
    },
    onCall: {
      rosterRef: "incident-system/rosters/collaboration",
      escalationRef: "incident-system/escalations/collaboration",
      scenarios: ["realtime pod loss", "regional partition", "database failover"],
      stopConditions: ["data loss suspected", "error budget threshold exceeded"],
      window: {
        start: "2026-07-19T12:00:00Z",
        end: "2026-07-19T14:00:00Z",
        approved: true,
        approvedBy: "on-call-manager@example.com",
      },
    },
  };
}

function completeRuntime() {
  return {
    nowMs: NOW,
    kubectlContexts: ["staging-us"],
    physicalDeviceIds: [],
    tools: {
      kubectl: true,
      adb: false,
      xctrace: true,
      psql: true,
    },
    pathExists: (candidate) => candidate === "/secure/qualification-jwt.pem",
    env: {
      QUAL_ACCOUNT_EMAIL: "qa@example.com",
      QUAL_ACCOUNT_PASSWORD: "account-super-secret",
      QUAL_JWT_KEY_PATH: "/secure/qualification-jwt.pem",
      QUAL_POSTGRES_DSN: "postgres://secret@db.example.com/figma",
      QUAL_DEVICE_LAB_TOKEN: "device-lab-super-secret",
      QUAL_MOBILE_EMAIL: "mobile@example.com",
      QUAL_MOBILE_PASSWORD: "mobile-super-secret",
      SENDGRID_API_KEY: "sendgrid-super-secret",
      QUAL_TELEMETRY_TOKEN: "telemetry-super-secret",
      QUAL_ALERT_TOKEN: "alert-super-secret",
    },
  };
}

test("duration and external URL parsing reject ambiguous, insecure, and loopback inputs", () => {
  assert.equal(parseDurationMs("2d"), 172_800_000);
  assert.equal(parseDurationMs("48h"), 172_800_000);
  assert.equal(parseDurationMs("1.5d"), null);
  assert.equal(validExternalUrl("https://api.example.com", ["https:"]), true);
  assert.equal(validExternalUrl("http://api.example.com", ["https:"]), false);
  assert.equal(validExternalUrl("https://127.0.0.1:8080", ["https:"]), false);
  assert.equal(validExternalUrl("wss://realtime.example.com/ws", ["wss:"]), true);
});

test("psql discovery supports keg-only Homebrew clients without exposing a path", () => {
  const env = { FIGMA_QUAL_PSQL_BIN: "/secure/tools/psql" };
  assert.equal(psqlCandidates(env)[0], "/secure/tools/psql");
  assert.equal(
    resolvePsqlBinary(env, (candidate) => candidate === "/opt/homebrew/opt/libpq/bin/psql"),
    "/opt/homebrew/opt/libpq/bin/psql",
  );
  assert.equal(resolvePsqlBinary({}, () => false), null);
});

test("host discovery excludes Android emulators, iOS simulators, and the host Mac", () => {
  assert.deepEqual(parseAdbPhysicalDeviceIds([
    "List of devices attached",
    "emulator-5554\tdevice",
    "RF8N1234ABC\tdevice",
    "offline-device\toffline",
  ]), ["RF8N1234ABC"]);
  assert.deepEqual(parseXctracePhysicalMobileDeviceIds([
    "== Devices ==",
    "QA Mac Studio (12345678-ABCD-4321-ABCD-0123456789AB)",
    "QA iPhone (18.7.8) (00008140-0000000000000001)",
    "QA iPad (18.5) (00008120-0012345A0C88001E)",
    "== Simulators ==",
    "iPhone 17 Pro Simulator (26.5) (FCF6715C-9CAA-4B77-AC48-72B1613B84C2)",
  ]), [
    "00008140-0000000000000001",
    "00008120-0012345A0C88001E",
  ]);
});

test("an empty host reports every external qualification blocked", () => {
  const report = evaluateProductionQualification({}, {
    nowMs: NOW,
    env: {},
    kubectlContexts: [],
    physicalDeviceIds: [],
    pathExists: () => false,
  });
  assert.equal(report.decision, "blocked");
  assert.deepEqual(report.summary, { ready: 0, blocked: 9, total: 9 });
  assert.deepEqual(Object.keys(report.qualifications), QUALIFICATION_KEYS);
  for (const value of Object.values(report.qualifications)) {
    assert.equal(value.status, "blocked");
    assert.ok(value.missing.length > 0);
  }
});

test("loopback targets and inline secret values fail closed", () => {
  const config = completeConfig();
  config.environment.apiBaseUrl = "https://localhost:8080";
  config.email.apiKey = "do-not-print-this-secret";
  const report = evaluateProductionQualification(config, completeRuntime());
  assert.equal(report.decision, "blocked");
  assert.deepEqual(report.security.inlineSecretPathsDetected, ["email.apiKey"]);
  assert.equal(report.qualifications.multiDaySoak.checks.apiEndpointExternalTls, false);
  assert.ok(report.qualifications.credentialedEmailDelivery.missing.some((item) => item.includes("inline secret")));
  assert.equal(JSON.stringify(report).includes("do-not-print-this-secret"), false);
});

test("a complete authorized external configuration becomes ready without exposing credentials", () => {
  const runtime = completeRuntime();
  const report = evaluateProductionQualification(completeConfig(), runtime);
  assert.equal(report.decision, "ready-for-authorized-external-execution");
  assert.deepEqual(report.summary, { ready: 9, blocked: 0, total: 9 });
  for (const value of Object.values(report.qualifications)) {
    assert.equal(value.status, "ready");
    assert.deepEqual(value.missing, []);
  }
  const serialized = JSON.stringify(report);
  for (const secret of Object.values(runtime.env)) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("host discovery is identifier-safe and blocks a soak when its psql observer is unavailable", () => {
  const runtime = completeRuntime();
  runtime.tools.psql = false;
  runtime.kubectlContexts = ["staging-us", "sensitive-secondary-context"];
  runtime.physicalDeviceIds = ["sensitive-physical-device-id"];
  const report = evaluateProductionQualification(completeConfig(), runtime);

  assert.equal(report.qualifications.multiDaySoak.status, "blocked");
  assert.ok(report.qualifications.multiDaySoak.missing.includes(
    "psql client for external PostgreSQL observations",
  ));
  assert.equal(report.qualifications.rollingDeployments.status, "blocked");
  assert.deepEqual(report.hostDiscovery, {
    kubectlInstalled: true,
    kubectlContextCount: 2,
    adbAvailable: false,
    xctraceAvailable: true,
    psqlAvailable: false,
    physicalDeviceCount: 1,
    configuredCredentialReferenceCount: 10,
    presentCredentialReferenceCount: 10,
  });
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("sensitive-secondary-context"), false);
  assert.equal(serialized.includes("sensitive-physical-device-id"), false);
  for (const secret of Object.values(runtime.env)) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("a referenced credential must exist in the runtime environment", () => {
  const runtime = completeRuntime();
  delete runtime.env.SENDGRID_API_KEY;
  const report = evaluateProductionQualification(completeConfig(), runtime);
  assert.equal(report.qualifications.credentialedEmailDelivery.status, "blocked");
  assert.ok(report.qualifications.credentialedEmailDelivery.missing.includes(
    "email credential environment variable SENDGRID_API_KEY",
  ));
  assert.equal(report.summary.ready, 8);
});

test("expired approval windows block the soak, rollout, and on-call drill", () => {
  const config = completeConfig();
  config.soak.approvedWindow.start = "2026-07-10T00:00:00Z";
  config.soak.approvedWindow.end = "2026-07-13T00:00:00Z";
  config.onCall.window.start = "2026-07-10T00:00:00Z";
  config.onCall.window.end = "2026-07-10T02:00:00Z";
  const report = evaluateProductionQualification(config, completeRuntime());
  assert.equal(report.qualifications.multiDaySoak.status, "blocked");
  assert.equal(report.qualifications.rollingDeployments.status, "blocked");
  assert.equal(report.qualifications.onCallDrills.status, "blocked");
});
