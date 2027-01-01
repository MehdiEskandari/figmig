#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const {
  QUALIFICATION_KEYS,
  collectInlineSecretPaths,
  validExternalUrl,
} = require("./check_collaboration_production_preflight.js");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_MANIFEST_PATH = path.join(ROOT, "config", "collaboration-production-evidence.json");
const DEFAULT_OUTPUT_PATH = path.join(
  ROOT,
  "trash",
  "collaboration-audit",
  "production-qualification-evidence.json",
);
const TWO_DAYS_MS = 2 * 86_400_000;
const REQUIRED_MOBILE_ACTIONS = ["presence", "create", "update", "delete", "reconnect"];
const REQUIRED_EMAIL_FLOWS = [
  "comment_mention",
  "comment_reply",
  "digest",
  "password_reset",
  "document_invite",
];
const SUPPORTED_DELIVERY_SIGNALS = new Set([
  "provider_webhook",
  "provider_event_api",
  "rfc3464_dsn",
  "gmail_mailbox_observation",
  "mailbox_observation",
]);
const MAILBOX_OBSERVATION_SIGNALS = new Set([
  "gmail_mailbox_observation",
  "mailbox_observation",
]);
const PROVIDER_NATIVE_OUTCOME_SIGNALS = new Set([
  "provider_webhook",
  "provider_event_api",
  "rfc3464_dsn",
]);
const REQUIRED_RECOVERY_SERVICES = ["postgres", "redis", "nats", "objectStorage"];
const REQUIRED_TELEMETRY_QUERIES = ["latency", "errors", "connections", "durability"];

function present(value) {
  return typeof value === "string" ? value.trim().length > 0 : value != null;
}

function unique(values) {
  return [...new Set(values)];
}

function result(missing, checks) {
  const normalized = unique(missing);
  return { status: normalized.length === 0 ? "passed" : "blocked", missing: normalized, checks };
}

function timestamp(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function ordered(values) {
  const parsed = values.map(timestamp);
  return parsed.every(Number.isFinite)
    && parsed.every((value, index) => index === 0 || value >= parsed[index - 1]);
}

function resolveArtifact(candidate, baseDir) {
  if (!present(candidate)) return null;
  if (validExternalUrl(candidate, ["https:"])) return { kind: "external", path: candidate };
  const resolved = path.isAbsolute(candidate) ? candidate : path.resolve(baseDir, candidate);
  return { kind: "local", path: resolved };
}

function evidenceRefExists(candidate, baseDir, runtime) {
  const resolved = resolveArtifact(candidate, baseDir);
  if (!resolved) return false;
  if (resolved.kind === "external") return true;
  return (runtime.pathExists || fs.existsSync)(resolved.path);
}

function requireEvidenceRefs(missing, checks, entry, minimum, baseDir, runtime, label) {
  const refs = unique(Array.isArray(entry?.evidenceRefs) ? entry.evidenceRefs.filter(present) : []);
  const existing = refs.filter((ref) => evidenceRefExists(ref, baseDir, runtime));
  checks[`${label}EvidenceCount`] = existing.length;
  checks[`${label}EvidenceRefsResolve`] = refs.length === existing.length;
  if (existing.length < minimum) missing.push(`${label} requires at least ${minimum} resolving evidence reference(s)`);
  if (refs.length !== existing.length) missing.push(`${label} contains a missing, loopback, or invalid evidence reference`);
}

function readResultArtifact(candidate, baseDir, runtime) {
  const resolved = resolveArtifact(candidate, baseDir);
  if (!resolved || resolved.kind !== "local") return null;
  if (!(runtime.pathExists || fs.existsSync)(resolved.path)) return null;
  try {
    const readFile = runtime.readFile || ((file) => fs.readFileSync(file, "utf8"));
    return { path: resolved.path, body: JSON.parse(readFile(resolved.path)) };
  } catch {
    return null;
  }
}

function attestationChecks(entry, missing, checks, label) {
  checks.attestedPassed = entry?.passed === true;
  checks.executedByPresent = present(entry?.executedBy);
  checks.executedAtValid = timestamp(entry?.executedAt) != null;
  if (!checks.attestedPassed) missing.push(`${label} did not attest a passing execution`);
  if (!checks.executedByPresent) missing.push(`${label} executor identity`);
  if (!checks.executedAtValid) missing.push(`${label} execution timestamp`);
}

function evaluateSoakEvidence(entry, baseDir, runtime, scenario) {
  const missing = [];
  const checks = {};
  const artifact = readResultArtifact(entry?.resultPath, baseDir, runtime);
  checks.resultArtifactReadable = Boolean(artifact);
  if (!artifact) return result([`${scenario} resultPath must resolve to readable JSON`], checks);
  const body = artifact.body;
  checks.resultPassed = body.status === "passed" && body.qualification?.passed === true;
  checks.externalObservation = body.config?.observationMode === "external";
  checks.scenarioMatches = body.config?.scenario === scenario && body.loadReport?.scenario === scenario;
  checks.noQualificationFailures = Array.isArray(body.qualification?.failures)
    && body.qualification.failures.length === 0;
  if (!checks.resultPassed) missing.push(`${scenario} result did not pass its evaluator`);
  if (!checks.externalObservation) missing.push(`${scenario} result was not captured in external observation mode`);
  if (!checks.scenarioMatches) missing.push(`${scenario} result scenario mismatch`);
  if (!checks.noQualificationFailures) missing.push(`${scenario} result retained qualification failures`);
  const elapsedMs = Number(body.loadReport?.elapsed_seconds || 0) * 1000;
  if (scenario === "steady") {
    checks.durationAtLeastTwoDays = Number(body.config?.durationMs) >= TWO_DAYS_MS
      && elapsedMs >= TWO_DAYS_MS * 0.98;
    if (!checks.durationAtLeastTwoDays) missing.push("multi-day soak did not run for at least two days");
  } else {
    const clients = Array.isArray(body.loadReport?.per_client) ? body.loadReport.per_client : [];
    checks.everyClientMigrated = clients.length > 0
      && clients.every((client) => Number(client.migrations_observed || 0) >= 1);
    checks.everyClientReconnected = clients.length > 0
      && clients.every((client) => (
        Number(client.reconnects_completed || 0) >= Number(client.migrations_observed || 0)
      ));
    checks.everyReplayAcked = clients.length > 0
      && clients.every((client) => (
        Number(client.replay_updates_sent || 0) >= Number(client.migrations_observed || 0)
        && Number(client.replay_acks_received || 0) === Number(client.replay_updates_sent || 0)
        && Number(client.replay_ack_timeouts || 0) === 0
        && Number(client.replays_interrupted_by_migrate || 0) === 0
      ));
    if (!checks.everyClientMigrated) missing.push("rolling result did not migrate every client");
    if (!checks.everyClientReconnected) missing.push("rolling result did not reconnect every client");
    if (!checks.everyReplayAcked) missing.push("rolling result did not ACK every full-state replay");
    requireEvidenceRefs(missing, checks, entry, 2, baseDir, runtime, "rollingControl");
  }
  return result(missing, checks);
}

function evaluateProductionEvidence(manifest = {}, runtime = {}) {
  const baseDir = runtime.baseDir || ROOT;
  const qualifications = {};

  qualifications.multiDaySoak = evaluateSoakEvidence(manifest.multiDaySoak, baseDir, runtime, "steady");
  qualifications.rollingDeployments = evaluateSoakEvidence(
    manifest.rollingDeployments,
    baseDir,
    runtime,
    "rolling",
  );

  {
    const entry = manifest.multiRegionFailover || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "multi-region failover");
    checks.distinctRegions = present(entry.sourceRegion)
      && present(entry.targetRegion)
      && entry.sourceRegion !== entry.targetRegion;
    checks.lifecycleOrdered = ordered([
      entry.startedAt,
      entry.failedOverAt,
      entry.failedBackAt,
      entry.completedAt,
    ]);
    checks.zeroLostUpdates = Number(entry.lostUpdates) === 0;
    checks.durabilityNonRegressing = Number.isFinite(Number(entry.durabilityHeadBefore))
      && Number(entry.durabilityHeadAfter) >= Number(entry.durabilityHeadBefore);
    if (!checks.distinctRegions) missing.push("two distinct source/target regions");
    if (!checks.lifecycleOrdered) missing.push("ordered start, failover, failback, and completion timestamps");
    if (!checks.zeroLostUpdates) missing.push("zero lost updates during regional failover");
    if (!checks.durabilityNonRegressing) missing.push("non-regressing durability head across regional failover");
    requireEvidenceRefs(missing, checks, entry, 3, baseDir, runtime, "multiRegion");
    qualifications.multiRegionFailover = result(missing, checks);
  }

  {
    const entry = manifest.physicalMobileDevices || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "physical mobile device run");
    const devices = Array.isArray(entry.devices) ? entry.devices : [];
    for (const platform of ["ios", "android"]) {
      const device = devices.find((item) => String(item.platform).toLowerCase() === platform);
      const actions = new Set(device?.actions || []);
      const complete = device?.physical === true
        && device?.passed === true
        && present(device?.deviceId)
        && REQUIRED_MOBILE_ACTIONS.every((action) => actions.has(action))
        && evidenceRefExists(device?.evidenceRef, baseDir, runtime);
      checks[`${platform}PhysicalPass`] = complete;
      if (!complete) missing.push(`physical ${platform} pass with device ID, all collaboration actions, and evidence`);
    }
    qualifications.physicalMobileDevices = result(missing, checks);
  }

  {
    const entry = manifest.credentialedEmailDelivery || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "credentialed email delivery");
    checks.providerSupported = ["smtp", "sendgrid"].includes(String(entry.provider || "").toLowerCase());
    if (!checks.providerSupported) missing.push("SMTP or SendGrid provider receipt evidence");
    const deliverySignal = String(entry.deliverySignal || "").toLowerCase();
    checks.deliverySignalSupported = SUPPORTED_DELIVERY_SIGNALS.has(deliverySignal);
    if (!checks.deliverySignalSupported) {
      missing.push("explicit provider, DSN, or mailbox-observation delivery signal");
    }
    checks.mailboxObservationBoundaryDocumented = !MAILBOX_OBSERVATION_SIGNALS.has(deliverySignal)
      || present(entry.deliverySignalNote);
    if (!checks.mailboxObservationBoundaryDocumented) {
      missing.push("mailbox-observation signal note distinguishing it from provider-native delivery");
    }
    const deliveries = Array.isArray(entry.deliveries) ? entry.deliveries : [];
    for (const flow of REQUIRED_EMAIL_FLOWS) {
      const delivery = deliveries.find((item) => item.flow === flow);
      const complete = delivery?.status === "delivered"
        && present(delivery?.providerMessageId)
        && ordered([delivery?.acceptedAt, delivery?.deliveredAt])
        && evidenceRefExists(delivery?.evidenceRef, baseDir, runtime);
      checks[`${flow}Delivered`] = complete;
      if (!complete) missing.push(`${flow} provider acceptance and delivery receipt`);
    }
    const bounce = entry.bounceProbe || {};
    const bounceSignal = String(bounce.signal || "").toLowerCase();
    checks.providerNativeBounceReceipt = bounce.status === "bounced"
      && present(bounce.providerMessageId)
      && present(bounce.recipientDomain)
      && PROVIDER_NATIVE_OUTCOME_SIGNALS.has(bounceSignal)
      && ordered([bounce.acceptedAt, bounce.bouncedAt])
      && evidenceRefExists(bounce.evidenceRef, baseDir, runtime);
    if (!checks.providerNativeBounceReceipt) {
      missing.push("provider webhook/event API or RFC 3464 DSN bounce receipt for a controlled test address");
    }
    qualifications.credentialedEmailDelivery = result(missing, checks);
  }

  {
    const entry = manifest.replicatedRecovery || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "replicated recovery");
    const services = entry.services || {};
    for (const name of REQUIRED_RECOVERY_SERVICES) {
      const service = services[name] || {};
      const complete = service.passed === true
        && Number(service.lostWrites) === 0
        && Number.isFinite(Number(service.observedRpoSeconds))
        && Number(service.observedRpoSeconds) <= Number(service.maxRpoSeconds)
        && Number.isFinite(Number(service.observedRtoSeconds))
        && Number(service.observedRtoSeconds) <= Number(service.maxRtoSeconds);
      checks[`${name}RecoveryPass`] = complete;
      if (!complete) missing.push(`${name} replicated failover/failback within RPO/RTO and zero lost writes`);
      requireEvidenceRefs(missing, checks, service, 3, baseDir, runtime, `${name}Recovery`);
    }
    checks.snapshotOrphanLifecycleVerified = entry.snapshotOrphanLifecycle?.verified === true
      && evidenceRefExists(entry.snapshotOrphanLifecycle?.evidenceRef, baseDir, runtime);
    if (!checks.snapshotOrphanLifecycleVerified) missing.push("verified snapshot-orphan lifecycle evidence");
    qualifications.replicatedRecovery = result(missing, checks);
  }

  {
    const entry = manifest.telemetry || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "telemetry validation");
    checks.noCollectionGaps = entry.noCollectionGaps === true;
    checks.retentionCoversSoak = Number(entry.coverageHours) >= Number(entry.requiredCoverageHours)
      && Number(entry.requiredCoverageHours) >= 72;
    if (!checks.noCollectionGaps) missing.push("gap-free telemetry collection");
    if (!checks.retentionCoversSoak) missing.push("telemetry coverage/retention spanning soak plus review");
    const queries = Array.isArray(entry.queries) ? entry.queries : [];
    for (const kind of REQUIRED_TELEMETRY_QUERIES) {
      const query = queries.find((item) => item.kind === kind);
      const complete = query?.passed === true && evidenceRefExists(query?.evidenceRef, baseDir, runtime);
      checks[`${kind}QueryPass`] = complete;
      if (!complete) missing.push(`${kind} telemetry query result evidence`);
    }
    qualifications.telemetry = result(missing, checks);
  }

  {
    const entry = manifest.alerts || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "alert-routing validation");
    const alerts = Array.isArray(entry.cases) ? entry.cases : [];
    checks.alertCaseCount = alerts.length;
    if (alerts.length < 3) missing.push("at least three collaboration alert cases");
    alerts.forEach((alert, index) => {
      const complete = alert.passed === true
        && present(alert.name)
        && present(alert.destination)
        && ordered([alert.firedAt, alert.routedAt, alert.acknowledgedAt, alert.resolvedAt])
        && evidenceRefExists(alert.evidenceRef, baseDir, runtime);
      checks[`alertCase${index + 1}Pass`] = complete;
      if (!complete) missing.push(`alert case ${index + 1} route/ack/resolve evidence`);
    });
    qualifications.alerts = result(missing, checks);
  }

  {
    const entry = manifest.onCallDrills || {};
    const missing = [];
    const checks = {};
    attestationChecks(entry, missing, checks, "on-call drill");
    const drills = Array.isArray(entry.drills) ? entry.drills : [];
    checks.drillCount = drills.length;
    if (drills.length === 0) missing.push("at least one completed on-call drill");
    drills.forEach((drill, index) => {
      const complete = drill.passed === true
        && present(drill.scenario)
        && Array.isArray(drill.responders)
        && drill.responders.length > 0
        && ordered([drill.alertedAt, drill.acknowledgedAt, drill.mitigatedAt, drill.resolvedAt])
        && evidenceRefExists(drill.retrospectiveRef, baseDir, runtime);
      checks[`drill${index + 1}Pass`] = complete;
      if (!complete) missing.push(`on-call drill ${index + 1} response timeline and retrospective evidence`);
      requireEvidenceRefs(missing, checks, drill, 2, baseDir, runtime, `onCallDrill${index + 1}`);
    });
    qualifications.onCallDrills = result(missing, checks);
  }

  const inlineSecretPaths = collectInlineSecretPaths(manifest);
  if (inlineSecretPaths.length) {
    for (const key of QUALIFICATION_KEYS) {
      qualifications[key].status = "blocked";
      qualifications[key].missing = unique([
        ...qualifications[key].missing,
        "remove inline secret values from the evidence manifest",
      ]);
    }
  }
  const passed = QUALIFICATION_KEYS.filter((key) => qualifications[key].status === "passed").length;
  return {
    schemaVersion: 1,
    evaluatedAt: new Date(runtime.nowMs ?? Date.now()).toISOString(),
    scope: "Executed external production qualification evidence for multiplayer collaboration",
    decision: passed === QUALIFICATION_KEYS.length ? "qualified" : "blocked",
    summary: { passed, blocked: QUALIFICATION_KEYS.length - passed, total: QUALIFICATION_KEYS.length },
    security: {
      inlineSecretValuesAccepted: false,
      inlineSecretPathsDetected: inlineSecretPaths,
      secretValuesIncludedInOutput: false,
    },
    qualifications,
  };
}

function atomicWrite(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`);
  fs.renameSync(temporary, file);
}

function parseArgs(argv) {
  const args = {
    manifest: process.env.FIGMA_PRODUCTION_EVIDENCE_MANIFEST || DEFAULT_MANIFEST_PATH,
    output: process.env.FIGMA_PRODUCTION_EVIDENCE_OUTPUT || DEFAULT_OUTPUT_PATH,
    allowBlocked: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--manifest") args.manifest = argv[++index];
    else if (arg === "--output") args.output = argv[++index];
    else if (arg === "--allow-blocked") args.allowBlocked = true;
    else if (arg === "--help") args.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return args;
}

function usage() {
  return [
    "Usage: node scripts/check_collaboration_production_evidence.js [options]",
    "",
    "Options:",
    "  --manifest PATH  executed-evidence manifest",
    "  --output PATH    redacted qualification result",
    "  --allow-blocked  exit 0 while reporting incomplete evidence",
    "  --help           show this help",
  ].join("\n");
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  const manifestPath = path.resolve(args.manifest);
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    : {};
  const report = evaluateProductionEvidence(manifest, { baseDir: path.dirname(manifestPath) });
  report.manifest = { path: manifestPath, filePresent: fs.existsSync(manifestPath) };
  atomicWrite(path.resolve(args.output), report);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.decision === "qualified" || args.allowBlocked ? 0 : 2;
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  }
}

module.exports = {
  evaluateProductionEvidence,
  ordered,
  parseArgs,
  resolveArtifact,
};
