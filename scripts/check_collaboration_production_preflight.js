#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { resolvePsqlBinary } = require("./psql-client.cjs");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_CONFIG_PATH = path.join(ROOT, "config", "collaboration-production-qualification.json");
const DEFAULT_OUTPUT_PATH = path.join(
  ROOT,
  "trash",
  "collaboration-audit",
  "production-qualification-readiness.json",
);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const QUALIFICATION_KEYS = Object.freeze([
  "multiDaySoak",
  "rollingDeployments",
  "multiRegionFailover",
  "physicalMobileDevices",
  "credentialedEmailDelivery",
  "replicatedRecovery",
  "telemetry",
  "alerts",
  "onCallDrills",
]);

function parseDurationMs(value) {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(String(value || "").trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const multiplier = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]];
  const duration = amount * multiplier;
  return Number.isSafeInteger(duration) && duration > 0 ? duration : null;
}

function present(value) {
  return typeof value === "string" ? value.trim().length > 0 : value != null;
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost"
    || host === "::1"
    || host === "0.0.0.0"
    || host.startsWith("127.");
}

function validExternalUrl(value, protocols) {
  try {
    const url = new URL(String(value));
    return protocols.includes(url.protocol) && !isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}

function validApprovedWindow(window, minimumDurationMs, nowMs) {
  if (!window || window.approved !== true || !present(window.approvedBy)) return false;
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  return Number.isFinite(start)
    && Number.isFinite(end)
    && end > start
    && end > nowMs
    && end - start >= minimumDurationMs;
}

function runtimeEnvHas(runtime, envName) {
  return present(envName) && present(runtime.env?.[envName]);
}

function runtimePathExists(runtime, envName) {
  if (!runtimeEnvHas(runtime, envName)) return false;
  const candidate = runtime.env[envName];
  return typeof runtime.pathExists === "function"
    ? runtime.pathExists(candidate)
    : fs.existsSync(candidate);
}

function unique(values) {
  return [...new Set(values)];
}

function result(missing, checks) {
  const normalizedMissing = unique(missing);
  return {
    status: normalizedMissing.length === 0 ? "ready" : "blocked",
    missing: normalizedMissing,
    checks,
  };
}

function collectInlineSecretPaths(value, prefix = "", found = []) {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    const current = prefix ? `${prefix}.${key}` : key;
    const normalized = key.toLowerCase();
    const isReference = normalized.endsWith("env")
      || normalized.endsWith("envnames")
      || normalized.endsWith("ref")
      || normalized.endsWith("refs");
    const looksSecret = /(password|secret|token|api.?key|private.?key|credential)/i.test(key);
    if (looksSecret && !isReference && present(child) && typeof child !== "object") {
      found.push(current);
      continue;
    }
    if (typeof child === "object") collectInlineSecretPaths(child, current, found);
  }
  return found;
}

function collectEnvironmentReferences(value, found = new Set()) {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    const normalized = key.toLowerCase();
    if (normalized.endsWith("env") && typeof child === "string" && present(child)) {
      found.add(child.trim());
    } else if (normalized.endsWith("envnames") && Array.isArray(child)) {
      child.filter((entry) => typeof entry === "string" && present(entry))
        .forEach((entry) => found.add(entry.trim()));
    }
    if (child && typeof child === "object") collectEnvironmentReferences(child, found);
  }
  return found;
}

function requireField(missing, checks, key, value, message) {
  const ok = present(value);
  checks[key] = ok;
  if (!ok) missing.push(message);
  return ok;
}

function requireExternalUrl(missing, checks, key, value, protocols, message) {
  const ok = validExternalUrl(value, protocols);
  checks[key] = ok;
  if (!ok) missing.push(message);
  return ok;
}

function requireCredentialEnv(missing, checks, key, envName, runtime, message) {
  const referenceConfigured = present(envName);
  const valuePresent = runtimeEnvHas(runtime, envName);
  checks[`${key}ReferenceConfigured`] = referenceConfigured;
  checks[`${key}Present`] = valuePresent;
  if (!referenceConfigured) missing.push(`${message}: configure an environment-variable name`);
  else if (!valuePresent) missing.push(`${message}: environment variable ${envName} is absent`);
  return valuePresent;
}

function evaluateProductionQualification(config = {}, runtime = {}) {
  const nowMs = runtime.nowMs ?? Date.now();
  const environment = config.environment || {};
  const soak = config.soak || {};
  const deployment = config.deployment || {};
  const failover = config.failover || {};
  const mobile = config.mobile || {};
  const email = config.email || {};
  const recovery = config.recovery || {};
  const observability = config.observability || {};
  const alerts = config.alerts || {};
  const onCall = config.onCall || {};
  const durationMs = parseDurationMs(soak.duration);
  const qualifications = {};

  {
    const missing = [];
    const checks = {};
    requireExternalUrl(missing, checks, "apiEndpointExternalTls", environment.apiBaseUrl, ["https:"], "external HTTPS API endpoint");
    requireExternalUrl(missing, checks, "realtimeHttpEndpointExternalTls", environment.realtimeHttpBaseUrl, ["https:"], "external HTTPS realtime endpoint");
    requireExternalUrl(missing, checks, "realtimeWsEndpointExternalTls", environment.realtimeWsUrl, ["wss:"], "external WSS realtime endpoint");
    requireExternalUrl(missing, checks, "viewerEndpointExternalTls", environment.viewerBaseUrl, ["https:"], "external HTTPS viewer endpoint");
    requireField(missing, checks, "realtimeNodeIdConfigured", environment.realtimeNodeId, "external realtime node ID accepted by the load-signing key");
    requireField(missing, checks, "jwtIssuerConfigured", environment.jwtIssuer, "external realtime JWT issuer");
    requireField(missing, checks, "realtimeAudienceConfigured", environment.realtimeAudience, "external realtime JWT audience");
    requireCredentialEnv(missing, checks, "accountEmail", environment.accountEmailEnv, runtime, "staging test-account email");
    requireCredentialEnv(missing, checks, "accountPassword", environment.accountPasswordEnv, runtime, "staging test-account password");
    requireCredentialEnv(missing, checks, "jwtKeyPath", environment.jwtPrivateKeyPathEnv, runtime, "realtime load-signing key path");
    const keyPathExists = runtimePathExists(runtime, environment.jwtPrivateKeyPathEnv);
    checks.jwtKeyPathExists = keyPathExists;
    if (runtimeEnvHas(runtime, environment.jwtPrivateKeyPathEnv) && !keyPathExists) {
      missing.push(`realtime load-signing key file referenced by ${environment.jwtPrivateKeyPathEnv} does not exist`);
    }
    const workspaceValid = UUID_RE.test(String(environment.workspaceId || ""));
    const documentValid = UUID_RE.test(String(environment.documentId || ""));
    checks.workspaceIdValid = workspaceValid;
    checks.documentIdValid = documentValid;
    if (!workspaceValid) missing.push("existing external workspace UUID for load traffic");
    if (!documentValid) missing.push("existing external document UUID for load traffic");
    const multiDay = durationMs != null && durationMs >= 2 * 86_400_000;
    checks.durationAtLeastTwoDays = multiDay;
    if (!multiDay) missing.push("soak duration of at least 2d");
    const clientsValid = Number.isSafeInteger(soak.clients) && soak.clients > 0;
    checks.clientCountValid = clientsValid;
    if (!clientsValid) missing.push("positive soak client count");
    requireField(missing, checks, "artifactDirectoryConfigured", soak.artifactDir, "dedicated external-soak artifact directory");
    const thresholds = soak.thresholds || {};
    for (const [key, label] of [
      ["maxP95Ms", "maximum sync p95 threshold"],
      ["maxP99Ms", "maximum sync p99 threshold"],
      ["maxLatencyMs", "maximum individual sync-latency threshold"],
      ["maxRssGrowthMb", "maximum realtime RSS-growth threshold"],
      ["maxReconnectP95Ms", "maximum rolling reconnect p95 threshold"],
      ["maxReplayP95Ms", "maximum full-state replay p95 threshold"],
    ]) {
      const valid = Number.isFinite(Number(thresholds[key])) && Number(thresholds[key]) > 0;
      checks[`${key}Valid`] = valid;
      if (!valid) missing.push(label);
    }
    const approvedWindow = validApprovedWindow(soak.approvedWindow, durationMs || 2 * 86_400_000, nowMs);
    checks.approvedWindowCoversRun = approvedWindow;
    if (!approvedWindow) missing.push("approved, unexpired soak window covering the full duration");
    requireCredentialEnv(missing, checks, "postgresReadOnlyDsn", soak.postgresReadOnlyDsnEnv, runtime, "read-only external PostgreSQL telemetry DSN");
    const psqlClientAvailable = runtime.tools?.psql === true;
    checks.psqlClientAvailable = psqlClientAvailable;
    if (!psqlClientAvailable) missing.push("psql client for external PostgreSQL observations");
    requireExternalUrl(missing, checks, "natsMonitorExternal", soak.natsMonitorBaseUrl, ["https:"], "external HTTPS NATS monitor endpoint");
    if (present(soak.natsMonitorCredentialEnv)) {
      requireCredentialEnv(missing, checks, "natsMonitorCredential", soak.natsMonitorCredentialEnv, runtime, "NATS monitor credential");
    } else {
      checks.natsMonitorCredentialReferenceConfigured = false;
      checks.natsMonitorCredentialPresent = false;
    }
    requireExternalUrl(missing, checks, "prometheusExternal", observability.prometheusBaseUrl, ["https:"], "external HTTPS Prometheus endpoint for soak observations");
    requireCredentialEnv(missing, checks, "prometheusQueryCredential", observability.queryCredentialEnv, runtime, "Prometheus query credential for soak observations");
    requireField(missing, checks, "realtimeRssQueryConfigured", soak.realtimeRssQuery, "Prometheus query for realtime resident memory");
    // The external soak always executes its built-in, read-only SQL probe for
    // latest document durability and pending workspace outbox rows. Do not ask
    // an operator for a second query that the runner would not execute.
    checks.pendingOutboxProbeBuiltIn = true;
    qualifications.multiDaySoak = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    const contextConfigured = present(deployment.kubeContext);
    const contextAvailable = contextConfigured && (runtime.kubectlContexts || []).includes(deployment.kubeContext);
    checks.kubeContextConfigured = contextConfigured;
    checks.kubeContextAvailable = contextAvailable;
    if (!contextConfigured) missing.push("deployment Kubernetes context");
    else if (!contextAvailable) missing.push(`available kubectl context ${deployment.kubeContext}`);
    for (const [key, label] of [
      ["namespace", "deployment namespace"],
      ["apiDeployment", "API deployment name"],
      ["realtimeDeployment", "realtime deployment name"],
      ["baselineVersion", "baseline release version"],
      ["candidateVersion", "candidate release version"],
      ["rollbackRef", "reviewed rollback runbook or command reference"],
    ]) requireField(missing, checks, `${key}Configured`, deployment[key], label);
    requireExternalUrl(
      missing,
      checks,
      "candidateRealtimeHttpExternalTls",
      deployment.candidateRealtimeHttpBaseUrl,
      ["https:"],
      "external candidate realtime HTTPS endpoint",
    );
    requireExternalUrl(
      missing,
      checks,
      "candidateRealtimeWsExternalTls",
      deployment.candidateRealtimeWsUrl,
      ["wss:"],
      "external candidate realtime WSS endpoint",
    );
    requireField(
      missing,
      checks,
      "candidateRealtimeNodeIdConfigured",
      deployment.candidateRealtimeNodeId,
      "candidate realtime node ID",
    );
    const approved = deployment.approved === true && present(deployment.approvedBy);
    checks.authorized = approved;
    if (!approved) missing.push("explicit rolling-deployment authorization and approver");
    checks.multiDaySoakReady = qualifications.multiDaySoak.status === "ready";
    if (!checks.multiDaySoakReady) missing.push("ready multi-day soak configuration to observe during rollout");
    qualifications.rollingDeployments = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    const regions = Array.isArray(config.regions) ? config.regions : [];
    const namedRegions = regions.filter((region) => present(region?.name));
    const names = namedRegions.map((region) => region.name.trim().toLowerCase());
    const distinctNames = new Set(names).size;
    const validRegionEndpoints = namedRegions.filter((region) => (
      validExternalUrl(region.apiBaseUrl, ["https:"])
      && validExternalUrl(region.realtimeWsUrl, ["wss:"])
    ));
    checks.twoDistinctRegions = distinctNames >= 2;
    checks.twoRegionsHaveTlsEndpoints = validRegionEndpoints.length >= 2;
    if (!checks.twoDistinctRegions) missing.push("at least two distinctly named real regions");
    if (!checks.twoRegionsHaveTlsEndpoints) missing.push("external HTTPS API and WSS realtime endpoints for two regions");
    for (const [key, label] of [
      ["trafficShiftRef", "traffic-shift control or runbook reference"],
      ["partitionRef", "regional partition/fault-injection reference"],
      ["failoverRef", "regional failover control reference"],
      ["failbackRef", "regional failback control reference"],
    ]) requireField(missing, checks, `${key}Configured`, failover[key], label);
    const approved = failover.approved === true && present(failover.approvedBy);
    checks.authorized = approved;
    if (!approved) missing.push("explicit multi-region fault/failover authorization and approver");
    qualifications.multiRegionFailover = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    const devices = Array.isArray(mobile.devices) ? mobile.devices : [];
    const ios = devices.filter((device) => String(device.platform).toLowerCase() === "ios" && device.physical === true);
    const android = devices.filter((device) => String(device.platform).toLowerCase() === "android" && device.physical === true);
    checks.physicalIosDeclared = ios.length > 0;
    checks.physicalAndroidDeclared = android.length > 0;
    if (!checks.physicalIosDeclared) missing.push("at least one physical iOS device declaration");
    if (!checks.physicalAndroidDeclared) missing.push("at least one physical Android device declaration");
    const provider = String(mobile.provider || "").toLowerCase();
    checks.providerConfigured = provider === "local" || provider === "device-lab";
    if (!checks.providerConfigured) missing.push("mobile provider set to local or device-lab");
    if (provider === "device-lab") {
      requireCredentialEnv(missing, checks, "deviceLabCredential", mobile.credentialEnv, runtime, "device-lab credential");
    } else if (provider === "local") {
      const discoveredIds = new Set(runtime.physicalDeviceIds || []);
      const declaredIds = [...ios, ...android].map((device) => device.id).filter(present);
      checks.allDeclaredDevicesConnected = declaredIds.length >= 2 && declaredIds.every((id) => discoveredIds.has(id));
      if (!checks.allDeclaredDevicesConnected) missing.push("connected physical iOS and Android device IDs");
    }
    requireCredentialEnv(missing, checks, "mobileAccountEmail", mobile.accountEmailEnv, runtime, "physical-device test-account email");
    requireCredentialEnv(missing, checks, "mobileAccountPassword", mobile.accountPasswordEnv, runtime, "physical-device test-account password");
    qualifications.physicalMobileDevices = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    const provider = String(email.provider || "").toLowerCase();
    checks.supportedProvider = provider === "smtp" || provider === "sendgrid";
    if (!checks.supportedProvider) missing.push("email provider set to smtp or sendgrid");
    const credentialNames = Array.isArray(email.credentialEnvNames) ? email.credentialEnvNames : [];
    checks.credentialReferencesConfigured = credentialNames.length > 0;
    checks.credentialsPresent = credentialNames.length > 0 && credentialNames.every((name) => runtimeEnvHas(runtime, name));
    if (!checks.credentialReferencesConfigured) missing.push("email provider credential environment-variable names");
    else {
      for (const name of credentialNames) {
        if (!runtimeEnvHas(runtime, name)) missing.push(`email credential environment variable ${name}`);
      }
    }
    requireField(missing, checks, "senderConfigured", email.from, "verified sender address");
    checks.senderVerified = email.senderVerified === true;
    if (!checks.senderVerified) missing.push("verified sender/domain confirmation");
    const recipients = Array.isArray(email.testRecipients) ? email.testRecipients.filter(present) : [];
    checks.testRecipientConfigured = recipients.length > 0;
    if (!checks.testRecipientConfigured) missing.push("at least one test recipient inbox");
    const authorized = email.authorized === true && present(email.approvedBy);
    checks.authorized = authorized;
    if (!authorized) missing.push("authorization to send and inspect external test mail");
    qualifications.credentialedEmailDelivery = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    const services = recovery.services || {};
    for (const [key, label] of [
      ["postgres", "PostgreSQL"],
      ["redis", "Redis"],
      ["nats", "NATS"],
      ["objectStorage", "object storage"],
    ]) {
      const service = services[key] || {};
      const replicated = service.replicated === true;
      const controls = [service.failoverRef, service.failbackRef, service.backupRestoreRef].every(present);
      checks[`${key}Replicated`] = replicated;
      checks[`${key}ControlsConfigured`] = controls;
      if (!replicated) missing.push(`replicated ${label} target`);
      if (!controls) missing.push(`${label} failover, failback, and backup/restore references`);
    }
    requireField(missing, checks, "snapshotOrphanLifecycleConfigured", recovery.snapshotOrphanLifecycleRef, "snapshot-prefix orphan lifecycle rule reference");
    const approved = recovery.approved === true && present(recovery.approvedBy);
    checks.authorized = approved;
    if (!approved) missing.push("authorization for replicated recovery and failback drills");
    qualifications.replicatedRecovery = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    const prometheus = validExternalUrl(observability.prometheusBaseUrl, ["https:"]);
    const otlp = validExternalUrl(observability.otlpEndpoint, ["https:", "grpcs:"]);
    checks.prometheusOrOtlpConfigured = prometheus || otlp;
    if (!checks.prometheusOrOtlpConfigured) missing.push("external HTTPS Prometheus or OTLP telemetry sink");
    requireExternalUrl(missing, checks, "dashboardExternalTls", observability.dashboardUrl, ["https:"], "external HTTPS collaboration dashboard");
    requireCredentialEnv(missing, checks, "telemetryQueryCredential", observability.queryCredentialEnv, runtime, "telemetry query credential");
    const retentionHours = Number(observability.retentionHours);
    const requiredHours = durationMs ? Math.ceil(durationMs / 3_600_000) + 24 : 72;
    checks.retentionCoversRunAndReview = Number.isFinite(retentionHours) && retentionHours >= requiredHours;
    if (!checks.retentionCoversRunAndReview) missing.push(`telemetry retention of at least ${requiredHours} hours`);
    const queries = Array.isArray(observability.requiredQueries) ? observability.requiredQueries.filter(present) : [];
    checks.requiredQueriesConfigured = queries.length >= 4;
    if (!checks.requiredQueriesConfigured) missing.push("queries for latency, errors, connections, and durability/backlog");
    qualifications.telemetry = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    requireExternalUrl(missing, checks, "alertManagerExternalTls", alerts.managerUrl, ["https:"], "external HTTPS alert manager or routing endpoint");
    requireField(missing, checks, "testRouteConfigured", alerts.testRoute, "authorized test-alert route");
    requireField(missing, checks, "destinationConfigured", alerts.destination, "alert destination");
    requireField(missing, checks, "ackEvidenceConfigured", alerts.ackEvidenceRef, "alert acknowledgement evidence destination");
    requireCredentialEnv(missing, checks, "alertCredential", alerts.credentialEnv, runtime, "alert-routing credential");
    const approved = alerts.authorized === true && present(alerts.approvedBy);
    checks.authorized = approved;
    if (!approved) missing.push("authorization to fire and acknowledge test alerts");
    checks.telemetryReady = qualifications.telemetry.status === "ready";
    if (!checks.telemetryReady) missing.push("ready telemetry configuration for alert validation");
    qualifications.alerts = result(missing, checks);
  }

  {
    const missing = [];
    const checks = {};
    requireField(missing, checks, "rosterConfigured", onCall.rosterRef, "on-call roster reference");
    requireField(missing, checks, "escalationConfigured", onCall.escalationRef, "escalation-path reference");
    const scenarios = Array.isArray(onCall.scenarios) ? onCall.scenarios.filter(present) : [];
    const stopConditions = Array.isArray(onCall.stopConditions) ? onCall.stopConditions.filter(present) : [];
    checks.scenariosConfigured = scenarios.length > 0;
    checks.stopConditionsConfigured = stopConditions.length > 0;
    if (!checks.scenariosConfigured) missing.push("approved incident drill scenarios");
    if (!checks.stopConditionsConfigured) missing.push("explicit drill stop conditions");
    const windowReady = validApprovedWindow(onCall.window, 60 * 60 * 1000, nowMs);
    checks.approvedWindow = windowReady;
    if (!windowReady) missing.push("approved, unexpired on-call drill window of at least one hour");
    checks.alertsReady = qualifications.alerts.status === "ready";
    if (!checks.alertsReady) missing.push("ready alert-routing configuration");
    qualifications.onCallDrills = result(missing, checks);
  }

  const inlineSecretPaths = collectInlineSecretPaths(config);
  if (inlineSecretPaths.length > 0) {
    for (const key of QUALIFICATION_KEYS) {
      const entry = qualifications[key];
      entry.missing = unique([
        ...entry.missing,
        "remove inline secret values and use environment-variable references",
      ]);
      entry.status = "blocked";
    }
  }

  const ready = QUALIFICATION_KEYS.filter((key) => qualifications[key].status === "ready").length;
  const blocked = QUALIFICATION_KEYS.length - ready;
  const environmentReferences = [...collectEnvironmentReferences(config)];
  const presentEnvironmentReferences = environmentReferences.filter((envName) => runtimeEnvHas(runtime, envName));
  return {
    schemaVersion: 1,
    evaluatedAt: new Date(nowMs).toISOString(),
    scope: "External production qualification for multiplayer collaboration",
    decision: blocked === 0 ? "ready-for-authorized-external-execution" : "blocked",
    safetyBoundary: "This preflight proves configuration and authority only. Qualification passes only after the external drills run and their evidence is evaluated.",
    summary: { ready, blocked, total: QUALIFICATION_KEYS.length },
    hostDiscovery: {
      kubectlInstalled: runtime.tools?.kubectl === true,
      kubectlContextCount: (runtime.kubectlContexts || []).length,
      adbAvailable: runtime.tools?.adb === true,
      xctraceAvailable: runtime.tools?.xctrace === true,
      psqlAvailable: runtime.tools?.psql === true,
      physicalDeviceCount: (runtime.physicalDeviceIds || []).length,
      configuredCredentialReferenceCount: environmentReferences.length,
      presentCredentialReferenceCount: presentEnvironmentReferences.length,
    },
    security: {
      inlineSecretValuesAccepted: false,
      inlineSecretPathsDetected: inlineSecretPaths,
      secretValuesIncludedInOutput: false,
    },
    qualifications,
  };
}

function commandLines(command, args) {
  const probe = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 5_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (probe.error || probe.status !== 0) return [];
  return String(probe.stdout || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function commandAvailable(command, args) {
  const probe = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 5_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return !probe.error && probe.status === 0;
}

function parseAdbPhysicalDeviceIds(lines) {
  const ids = [];
  for (const line of lines || []) {
    const match = /^(\S+)\s+device$/.exec(String(line).trim());
    if (!match || /^emulator-/i.test(match[1])) continue;
    ids.push(match[1]);
  }
  return unique(ids);
}

function parseXctracePhysicalMobileDeviceIds(lines) {
  const ids = [];
  let section = "";
  for (const rawLine of lines || []) {
    const line = String(rawLine).trim();
    if (/^==\s*Devices\s*==$/i.test(line)) {
      section = "devices";
      continue;
    }
    if (/^==\s*Simulators\s*==$/i.test(line)) {
      section = "simulators";
      continue;
    }
    if (section === "simulators" || /Simulator/i.test(line)) continue;
    if (section && section !== "devices") continue;
    // xctrace's Devices section includes the host Mac. Only iPhone/iPad/iPod
    // rows are physical iOS/iPadOS mobile targets for this qualification.
    if (!/\b(iPhone|iPad|iPod)\b/i.test(line)) continue;
    const match = /\(([0-9a-f-]{8,})\)\s*$/i.exec(line);
    if (match) ids.push(match[1]);
  }
  return unique(ids);
}

function discoverRuntime(env = process.env) {
  const physicalDeviceIds = new Set();
  for (const id of parseAdbPhysicalDeviceIds(commandLines("adb", ["devices"]))) {
    physicalDeviceIds.add(id);
  }
  for (const id of parseXctracePhysicalMobileDeviceIds(
    commandLines("xcrun", ["xctrace", "list", "devices"]),
  )) {
    physicalDeviceIds.add(id);
  }
  return {
    env,
    kubectlContexts: commandLines("kubectl", ["config", "get-contexts", "-o", "name"]),
    physicalDeviceIds: [...physicalDeviceIds],
    tools: {
      kubectl: commandAvailable("kubectl", ["version", "--client"]),
      adb: commandAvailable("adb", ["version"]),
      xctrace: commandAvailable("xcrun", ["--find", "xctrace"]),
      // Homebrew keeps libpq keg-only, so a correctly installed client may
      // not be in PATH. Share the same resolver as the external soak runner
      // instead of reporting a false host blocker.
      psql: Boolean(resolvePsqlBinary(env)),
    },
    pathExists: fs.existsSync,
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
    config: process.env.FIGMA_PRODUCTION_QUALIFICATION_CONFIG || DEFAULT_CONFIG_PATH,
    output: process.env.FIGMA_PRODUCTION_QUALIFICATION_OUTPUT || DEFAULT_OUTPUT_PATH,
    allowBlocked: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--config") args.config = argv[++index];
    else if (arg === "--output") args.output = argv[++index];
    else if (arg === "--allow-blocked") args.allowBlocked = true;
    else if (arg === "--help") args.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!present(args.config)) throw new Error("--config requires a path");
  if (!present(args.output)) throw new Error("--output requires a path");
  return args;
}

function usage() {
  return [
    "Usage: node scripts/check_collaboration_production_preflight.js [options]",
    "",
    "Options:",
    "  --config PATH     qualification config (default: config/collaboration-production-qualification.json)",
    "  --output PATH     redacted JSON result path (default: trash/collaboration-audit/production-qualification-readiness.json)",
    "  --allow-blocked   return exit code 0 while still reporting blocked qualifications",
    "  --help            show this help",
  ].join("\n");
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  const configPath = path.resolve(args.config);
  const config = fs.existsSync(configPath)
    ? JSON.parse(fs.readFileSync(configPath, "utf8"))
    : {};
  const report = evaluateProductionQualification(config, discoverRuntime());
  report.configuration = {
    path: configPath,
    filePresent: fs.existsSync(configPath),
  };
  atomicWrite(path.resolve(args.output), report);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.decision === "ready-for-authorized-external-execution" || args.allowBlocked ? 0 : 2;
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
  QUALIFICATION_KEYS,
  collectEnvironmentReferences,
  collectInlineSecretPaths,
  discoverRuntime,
  evaluateProductionQualification,
  isLoopbackHost,
  parseAdbPhysicalDeviceIds,
  parseArgs,
  parseDurationMs,
  parseXctracePhysicalMobileDeviceIds,
  validApprovedWindow,
  validExternalUrl,
};
