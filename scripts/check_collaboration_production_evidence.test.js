"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { evaluateProductionEvidence } = require("./check_collaboration_production_evidence.js");

const AT = "2026-07-20T00:00:00Z";

function writeJson(directory, name, body) {
  const file = path.join(directory, name);
  fs.writeFileSync(file, JSON.stringify(body));
  return name;
}

function passingSoak(scenario) {
  return {
    status: "passed",
    qualification: { passed: true, failures: [] },
    config: {
      observationMode: "external",
      scenario,
      durationMs: scenario === "steady" ? 2 * 86_400_000 : 3_600_000,
    },
    loadReport: {
      scenario,
      elapsed_seconds: scenario === "steady" ? 2 * 86_400 : 3_600,
      per_client: scenario === "rolling" ? [{
        migrations_observed: 1,
        reconnects_completed: 1,
        replay_updates_sent: 1,
        replay_acks_received: 1,
        replay_ack_timeouts: 0,
        replays_interrupted_by_migrate: 0,
      }] : [],
    },
  };
}

function fullManifest(directory) {
  const refs = Array.from({ length: 12 }, (_, index) => {
    const name = `evidence-${index + 1}.txt`;
    fs.writeFileSync(path.join(directory, name), `receipt ${index + 1}`);
    return name;
  });
  const steady = writeJson(directory, "steady.json", passingSoak("steady"));
  const rolling = writeJson(directory, "rolling.json", passingSoak("rolling"));
  const service = () => ({
    passed: true,
    lostWrites: 0,
    observedRpoSeconds: 1,
    maxRpoSeconds: 5,
    observedRtoSeconds: 10,
    maxRtoSeconds: 30,
    evidenceRefs: refs.slice(0, 3),
  });
  return {
    multiDaySoak: { resultPath: steady },
    rollingDeployments: { resultPath: rolling, evidenceRefs: refs.slice(0, 2) },
    multiRegionFailover: {
      passed: true,
      executedBy: "release-manager@example.com",
      executedAt: AT,
      sourceRegion: "us-east-1",
      targetRegion: "eu-west-1",
      startedAt: "2026-07-19T20:00:00Z",
      failedOverAt: "2026-07-19T20:05:00Z",
      failedBackAt: "2026-07-19T20:20:00Z",
      completedAt: "2026-07-19T20:25:00Z",
      lostUpdates: 0,
      durabilityHeadBefore: 10_000,
      durabilityHeadAfter: 10_250,
      evidenceRefs: refs.slice(0, 3),
    },
    physicalMobileDevices: {
      passed: true,
      executedBy: "mobile-qa@example.com",
      executedAt: AT,
      devices: ["ios", "android"].map((platform, index) => ({
        platform,
        deviceId: `${platform}-physical-01`,
        physical: true,
        passed: true,
        actions: ["presence", "create", "update", "delete", "reconnect"],
        evidenceRef: refs[index],
      })),
    },
    credentialedEmailDelivery: {
      passed: true,
      executedBy: "email-qa@example.com",
      executedAt: AT,
      provider: "sendgrid",
      deliverySignal: "provider_webhook",
      deliveries: [
        "comment_mention",
        "comment_reply",
        "digest",
        "password_reset",
        "document_invite",
      ].map((flow, index) => ({
        flow,
        status: "delivered",
        providerMessageId: `provider-${index + 1}`,
        acceptedAt: "2026-07-19T21:00:00Z",
        deliveredAt: "2026-07-19T21:00:05Z",
        evidenceRef: refs[index],
      })),
      bounceProbe: {
        status: "bounced",
        providerMessageId: "provider-bounce-1",
        recipientDomain: "controlled-bounce.example",
        signal: "provider_webhook",
        acceptedAt: "2026-07-19T21:10:00Z",
        bouncedAt: "2026-07-19T21:10:08Z",
        evidenceRef: refs[5],
      },
    },
    replicatedRecovery: {
      passed: true,
      executedBy: "storage-qa@example.com",
      executedAt: AT,
      services: {
        postgres: service(),
        redis: service(),
        nats: service(),
        objectStorage: service(),
      },
      snapshotOrphanLifecycle: { verified: true, evidenceRef: refs[3] },
    },
    telemetry: {
      passed: true,
      executedBy: "observability-qa@example.com",
      executedAt: AT,
      noCollectionGaps: true,
      coverageHours: 72,
      requiredCoverageHours: 72,
      queries: ["latency", "errors", "connections", "durability"].map((kind, index) => ({
        kind,
        passed: true,
        evidenceRef: refs[index],
      })),
    },
    alerts: {
      passed: true,
      executedBy: "on-call-manager@example.com",
      executedAt: AT,
      cases: ["realtime unavailable", "sync latency", "durability backlog"].map((name, index) => ({
        name,
        destination: "qa-on-call",
        passed: true,
        firedAt: "2026-07-19T22:00:00Z",
        routedAt: "2026-07-19T22:00:02Z",
        acknowledgedAt: "2026-07-19T22:00:20Z",
        resolvedAt: "2026-07-19T22:05:00Z",
        evidenceRef: refs[index],
      })),
    },
    onCallDrills: {
      passed: true,
      executedBy: "incident-commander@example.com",
      executedAt: AT,
      drills: [{
        scenario: "regional collaboration outage",
        responders: ["primary", "secondary"],
        passed: true,
        alertedAt: "2026-07-19T23:00:00Z",
        acknowledgedAt: "2026-07-19T23:01:00Z",
        mitigatedAt: "2026-07-19T23:08:00Z",
        resolvedAt: "2026-07-19T23:15:00Z",
        retrospectiveRef: refs[4],
        evidenceRefs: refs.slice(5, 7),
      }],
    },
  };
}

test("empty executed-evidence manifest blocks all nine qualifications", () => {
  const report = evaluateProductionEvidence({}, { nowMs: Date.parse(AT) });
  assert.equal(report.decision, "blocked");
  assert.deepEqual(report.summary, { passed: 0, blocked: 9, total: 9 });
});

test("complete externally observed artifacts and drill receipts pass all nine qualifications", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "figma-prod-evidence-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const report = evaluateProductionEvidence(fullManifest(directory), {
    baseDir: directory,
    nowMs: Date.parse(AT),
  });
  assert.equal(report.decision, "qualified");
  assert.deepEqual(report.summary, { passed: 9, blocked: 0, total: 9 });
});

test("a short or locally observed soak cannot qualify as multi-day production evidence", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "figma-prod-evidence-short-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manifest = fullManifest(directory);
  const short = passingSoak("steady");
  short.config.durationMs = 3_600_000;
  short.loadReport.elapsed_seconds = 3_600;
  short.config.observationMode = "local";
  writeJson(directory, "steady.json", short);
  const report = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(report.qualifications.multiDaySoak.status, "blocked");
  assert.ok(report.qualifications.multiDaySoak.missing.includes(
    "steady result was not captured in external observation mode",
  ));
  assert.ok(report.qualifications.multiDaySoak.missing.includes(
    "multi-day soak did not run for at least two days",
  ));
});

test("credentialed email evidence requires reset and document-invite delivery", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "figma-prod-evidence-email-flows-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manifest = fullManifest(directory);
  manifest.credentialedEmailDelivery.deliveries = manifest.credentialedEmailDelivery.deliveries
    .filter((delivery) => !["password_reset", "document_invite"].includes(delivery.flow));
  const report = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(report.qualifications.credentialedEmailDelivery.status, "blocked");
  assert.ok(report.qualifications.credentialedEmailDelivery.missing.includes(
    "password_reset provider acceptance and delivery receipt",
  ));
  assert.ok(report.qualifications.credentialedEmailDelivery.missing.includes(
    "document_invite provider acceptance and delivery receipt",
  ));
});

test("mailbox-observation email evidence must state the provider-event boundary", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "figma-prod-evidence-mailbox-signal-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manifest = fullManifest(directory);
  manifest.credentialedEmailDelivery.deliverySignal = "gmail_mailbox_observation";
  const blocked = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(blocked.qualifications.credentialedEmailDelivery.status, "blocked");
  assert.ok(blocked.qualifications.credentialedEmailDelivery.missing.includes(
    "mailbox-observation signal note distinguishing it from provider-native delivery",
  ));

  manifest.credentialedEmailDelivery.deliverySignalNote =
    "Gmail mailbox observation; no provider-native webhook or event API was available.";
  const passed = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(passed.qualifications.credentialedEmailDelivery.status, "passed");
});

test("mailbox delivery cannot replace a provider-native or DSN bounce receipt", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "figma-prod-evidence-bounce-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manifest = fullManifest(directory);
  delete manifest.credentialedEmailDelivery.bounceProbe;
  const missing = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(missing.qualifications.credentialedEmailDelivery.status, "blocked");
  assert.ok(missing.qualifications.credentialedEmailDelivery.missing.includes(
    "provider webhook/event API or RFC 3464 DSN bounce receipt for a controlled test address",
  ));

  manifest.credentialedEmailDelivery.bounceProbe = {
    status: "bounced",
    providerMessageId: "mailbox-is-not-a-bounce",
    recipientDomain: "example.test",
    signal: "mailbox_observation",
    acceptedAt: "2026-07-19T21:10:00Z",
    bouncedAt: "2026-07-19T21:10:08Z",
    evidenceRef: "evidence-1.txt",
  };
  const invalidSignal = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(invalidSignal.qualifications.credentialedEmailDelivery.status, "blocked");
  assert.equal(
    invalidSignal.qualifications.credentialedEmailDelivery.checks.providerNativeBounceReceipt,
    false,
  );
});

test("inline credentials block every evidence category without entering report output", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "figma-prod-evidence-secret-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manifest = fullManifest(directory);
  manifest.alerts.apiToken = "never-serialize-this-secret";
  const report = evaluateProductionEvidence(manifest, { baseDir: directory });
  assert.equal(report.summary.passed, 0);
  assert.deepEqual(report.security.inlineSecretPathsDetected, ["alerts.apiToken"]);
  assert.equal(JSON.stringify(report).includes("never-serialize-this-secret"), false);
});
