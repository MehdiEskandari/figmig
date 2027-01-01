#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { emailProviderCanServeIdentityFlows } from './email-provider-policy.mjs';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');
const productionRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ROOT || '.figmig-production',
);
const runtimeEnvironment = path.join(productionRoot, 'runtime.env');
const composeFile = path.join(repositoryRoot, 'deploy/production/compose.yml');
const nginxFile = path.join(repositoryRoot, 'deploy/production/nginx.conf');
const securityMapFile = path.join(repositoryRoot, 'deploy/security/staging-security-map.json');
const artifactRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ARTIFACTS || 'artifacts/production-gate',
);

function parseEnvironment(source) {
  const result = new Map();
  for (const line of source.split(/\r?\n/u)) {
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    result.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return result;
}

function serviceNetworks(service) {
  if (Array.isArray(service?.networks)) return service.networks;
  return Object.keys(service?.networks || {});
}

function publishedPorts(service) {
  return Array.isArray(service?.ports) ? service.ports : [];
}

function serviceEnvironmentValue(service, key) {
  const environment = service?.environment;
  if (Array.isArray(environment)) {
    const prefix = `${key}=`;
    return environment.find((entry) => String(entry).startsWith(prefix))?.slice(prefix.length);
  }
  return environment && typeof environment === 'object' ? environment[key] : undefined;
}

function readOnlyMountTargets(service) {
  return (service?.volumes || [])
    .filter((volume) => typeof volume === 'object' && volume.read_only === true)
    .map((volume) => String(volume.target || ''));
}

async function modeOf(target) {
  return (await fs.stat(target)).mode & 0o777;
}

async function main() {
  const checks = [];
  const failures = [];
  const record = (id, passed, detail) => {
    checks.push({ id, passed, detail });
    if (!passed) failures.push(`${id}: ${detail}`);
  };

  record(
    'state.outside-repository-root',
    productionRoot !== repositoryRoot
      && (
        productionRoot.startsWith(`${repositoryRoot}${path.sep}`)
        || ['.figmig-codex', '.figmig-staging', '.figmig-production'].includes(path.basename(productionRoot))
      ),
    'runtime state must use a dedicated .figmig-* directory',
  );

  let runtime = new Map();
  try {
    runtime = parseEnvironment(await fs.readFile(runtimeEnvironment, 'utf8'));
    record('state.runtime-exists', true, 'runtime.env exists');
  } catch (error) {
    record('state.runtime-exists', false, `cannot read runtime.env: ${error.message}`);
  }

  const expectedOrigin = process.env.FIGMIG_SECURITY_EXPECTED_ORIGIN
    || runtime.get('FIGMIG_PUBLIC_BASE_URL')
    || '';
  const expectedWsOrigin = expectedOrigin.startsWith('https://')
    ? `wss://${expectedOrigin.slice('https://'.length)}/ws`
    : '';
  const composeProject = process.env.FIGMIG_COMPOSE_PROJECT
    || runtime.get('FIGMIG_COMPOSE_PROJECT')
    || 'figmig-production-local';

  record(
    'config.https-origin',
    /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/u.test(expectedOrigin),
    'the public origin must be one exact HTTPS origin',
  );
  record(
    'config.exact-cors',
    runtime.get('CORS_ALLOWED_ORIGINS') === expectedOrigin,
    'CORS must allow only the configured public origin',
  );
  record(
    'config.realtime-origin',
    runtime.get('FIGMA_REALTIME_WS_URL') === expectedWsOrigin
      && runtime.get('FIGMA_REALTIME_PUBLIC_WS_URL') === expectedWsOrigin,
    'both realtime URLs must use the public WSS origin',
  );
  record(
    'config.signup-closed',
    runtime.get('PUBLIC_SIGNUP_ENABLED') === 'false',
    'public signup must remain disabled on staging',
  );
  record(
    'config.environment-identity',
    /^[A-Za-z0-9._-]+$/u.test(runtime.get('FIGMIG_ENVIRONMENT') || '')
      && /^[a-z0-9][a-z0-9_-]*$/u.test(composeProject),
    'environment and Compose project identities must be explicit',
  );
  record(
    'config.jwt-issuer',
    /^[A-Za-z0-9._-]+$/u.test(runtime.get('FIGMIG_JWT_ISSUER') || ''),
    'the environment must use an explicit JWT issuer',
  );
  for (const key of [
    'POSTGRES_PASSWORD',
    'REDIS_PASSWORD',
    'NATS_PASSWORD',
    'MINIO_ROOT_PASSWORD',
    'FIGMA_SETTINGS_MASTER_KEY',
    'PHONE_OTP_PEPPER',
    'FIGMIG_OPS_BEARER_TOKEN',
  ]) {
    record(
      `secret.${key.toLowerCase()}`,
      (runtime.get(key) || '').length >= 32,
      `${key} must be a generated value of at least 32 characters`,
    );
  }

  const emailProvider = runtime.get('EMAIL_PROVIDER') || 'log';
  const publicSignupEnabled = runtime.get('PUBLIC_SIGNUP_ENABLED') === 'true';
  const emailVerificationEnabled = runtime.get('EMAIL_VERIFICATION_ENABLED') === 'true';
  const smsEnabled = runtime.get('SMSIR_ENABLED') === 'true';
  const smsConfigSource = runtime.get('FIGMIG_SMS_CONFIG_SOURCE')
    || (runtime.has('SMSIR_ENABLED') ? 'environment' : 'disabled');
  record(
    'config.email-provider-supported',
    ['log', 'smtp', 'sendgrid'].includes(emailProvider),
    'EMAIL_PROVIDER must be log, smtp, or sendgrid',
  );
  record(
    'config.identity-email-delivery',
    emailProviderCanServeIdentityFlows({
      provider: emailProvider,
      publicSignupEnabled,
      emailVerificationEnabled,
    }),
    'EMAIL_PROVIDER=log is forbidden while public signup or email verification is enabled',
  );
  record(
    'config.signup-requires-email-verification',
    !publicSignupEnabled || emailVerificationEnabled,
    'public signup requires EMAIL_VERIFICATION_ENABLED=true',
  );
  record(
    'config.smtp-complete',
    emailProvider !== 'smtp'
      || ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']
        .every((key) => Boolean(runtime.get(key))),
    'SMTP deployments must provide host, user, password, and from address',
  );
  record(
    'config.sendgrid-complete',
    emailProvider !== 'sendgrid'
      || ['SENDGRID_API_KEY', 'SENDGRID_FROM'].every((key) => Boolean(runtime.get(key))),
    'SendGrid deployments must provide API key and from address',
  );
  record(
    'config.sms-source-supported',
    ['disabled', 'environment', 'database'].includes(smsConfigSource),
    'SMS configuration source must be disabled, environment, or database',
  );
  record(
    'config.sms-complete',
    smsConfigSource !== 'environment'
      || !smsEnabled
      || (Boolean(runtime.get('SMSIR_API_KEY'))
        && Number(runtime.get('SMSIR_TEMPLATE_ID')) > 0
        && Boolean(runtime.get('SMSIR_CODE_PARAMETER'))),
    'enabled SMS.ir login must provide API key, template ID, and code parameter',
  );

  try {
    const rootMode = await modeOf(productionRoot);
    const runtimeMode = await modeOf(runtimeEnvironment);
    const secretsMode = await modeOf(path.join(productionRoot, 'secrets'));
    record('state.root-permissions', (rootMode & 0o077) === 0, 'runtime root must not be accessible to group/others');
    record('state.env-permissions', (runtimeMode & 0o077) === 0, 'runtime.env must not be accessible to group/others');
    record('state.secret-directory-permissions', (secretsMode & 0o077) === 0, 'secret directory must not be accessible to group/others');
  } catch (error) {
    record('state.permissions-readable', false, `cannot verify runtime permissions: ${error.message}`);
  }

  let compose = null;
  const composeResult = spawnSync('docker', [
    'compose',
    '--project-name', composeProject,
    '--env-file', runtimeEnvironment,
    '-f', composeFile,
    'config',
    '--format', 'json',
  ], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (composeResult.status === 0) {
    try {
      compose = JSON.parse(composeResult.stdout);
      record('compose.valid', true, 'Compose configuration resolves successfully');
    } catch (error) {
      record('compose.valid', false, `Compose JSON is invalid: ${error.message}`);
    }
  } else {
    record('compose.valid', false, 'Docker Compose could not resolve the production topology');
  }

  if (compose) {
    const services = compose.services || {};
    const networks = compose.networks || {};
    record(
      'network.application-internal',
      networks.application?.internal === true,
      'the application network must be Docker-internal',
    );
    const servicesWithPorts = Object.entries(services)
      .filter(([, service]) => publishedPorts(service).length > 0)
      .map(([name]) => name);
    record(
      'network.only-edge-published',
      servicesWithPorts.length === 1 && servicesWithPorts[0] === 'web',
      'only the nginx web edge may publish a host port',
    );
    const webPorts = publishedPorts(services.web);
    record(
      'network.edge-loopback-only',
      webPorts.length === 1
        && String(webPorts[0].host_ip || '') === '127.0.0.1'
        && Number(webPorts[0].target) === 8443,
      'the HTTPS edge must bind only to 127.0.0.1 and target port 8443',
    );
    for (const serviceName of ['postgres', 'redis', 'nats', 'minio', 'minio-bootstrap', 'prometheus']) {
      const service = services[serviceName];
      record(
        `network.${serviceName}-private`,
        Boolean(service)
          && serviceNetworks(service).includes('application')
          && !serviceNetworks(service).includes('edge')
          && publishedPorts(service).length === 0,
        `${serviceName} must remain private on the application network`,
      );
    }
    for (const serviceName of ['figma-api', 'figma-realtime', 'figma-worker', 'figma-converter-web', 'prometheus', 'web']) {
      const service = services[serviceName];
      record(
        `container.${serviceName}-hardened`,
        Boolean(service)
          && service.read_only === true
          && (service.cap_drop || []).includes('ALL')
          && (service.security_opt || []).some((value) => String(value).startsWith('no-new-privileges')),
        `${serviceName} must be read-only, drop all capabilities, and forbid privilege escalation`,
      );
    }
    const apiSecretTargets = readOnlyMountTargets(services['figma-api'])
      .filter((target) => target.startsWith('/app/secrets/'))
      .sort();
    const realtimeSecretTargets = readOnlyMountTargets(services['figma-realtime'])
      .filter((target) => target.startsWith('/app/secrets/'))
      .sort();
    record(
      'secret.figma-api-minimal-key-mounts',
      apiSecretTargets.join(',')
        === '/app/secrets/jwt_private.pem,/app/secrets/jwt_public.pem',
      'figma-api must receive only its signing key and verification key as read-only file mounts',
    );
    record(
      'secret.figma-realtime-public-key-only',
      realtimeSecretTargets.join(',') === '/app/secrets/jwt_public.pem',
      'figma-realtime must receive only the public verification key',
    );
    for (const serviceName of ['migrate', 'figma-worker']) {
      const secretTargets = readOnlyMountTargets(services[serviceName])
        .filter((target) => target === '/app/secrets' || target.startsWith('/app/secrets/'));
      record(
        `secret.${serviceName}-no-key-mounts`,
        secretTargets.length === 0,
        `${serviceName} must not receive JWT or application secret mounts`,
      );
    }
    const sensitiveEnvironmentOwners = new Map([
      ['JWT_PRIVATE_KEY_PATH', ['figma-api']],
      ['FIGMA_SETTINGS_MASTER_KEY', ['figma-api']],
      ['PHONE_OTP_PEPPER', ['figma-api']],
      ['FIGMIG_OPS_BEARER_TOKEN', ['figma-api']],
      ['SMSIR_API_KEY', ['figma-api']],
      ['SMTP_PASSWORD', ['figma-api']],
      ['SENDGRID_API_KEY', ['figma-api']],
    ]);
    for (const [key, allowedOwners] of sensitiveEnvironmentOwners) {
      for (const serviceName of ['migrate', 'figma-api', 'figma-realtime', 'figma-worker']) {
        const exposed = serviceEnvironmentValue(services[serviceName], key) !== undefined;
        record(
          `secret.${key.toLowerCase()}.${serviceName}`,
          allowedOwners.includes(serviceName) ? exposed : !exposed,
          `${key} must be exposed only to ${allowedOwners.join(', ')}`,
        );
      }
    }
    for (const key of [
      'DEV_ALLOW_PLAN_OVERRIDE',
      'DEV_RETURN_RESET_TOKEN',
      'DEV_RETURN_PHONE_OTP',
    ]) {
      record(
        `config.${key.toLowerCase()}`,
        String(serviceEnvironmentValue(services['figma-api'], key)) === 'false',
        `${key} must be false in the production API container`,
      );
    }
    record(
      'config.email-provider-propagated',
      String(serviceEnvironmentValue(services['figma-api'], 'EMAIL_PROVIDER')) === emailProvider,
      'the selected email provider must reach the API container',
    );
    record(
      'config.email-verification-propagated',
      String(serviceEnvironmentValue(services['figma-api'], 'EMAIL_VERIFICATION_ENABLED'))
        === String(emailVerificationEnabled),
      'the email-verification gate must reach the API container',
    );
    record(
      'config.sms-provider-propagated',
      smsConfigSource !== 'environment'
        ? String(serviceEnvironmentValue(services['figma-api'], 'SMSIR_ENABLED') || '') === ''
        : String(serviceEnvironmentValue(services['figma-api'], 'SMSIR_ENABLED')) === String(smsEnabled),
      'the selected SMS provider state must reach the API container',
    );
    record(
      'config.ops-bearer-propagated',
      String(serviceEnvironmentValue(services['figma-api'], 'FIGMIG_OPS_BEARER_TOKEN'))
        === String(runtime.get('FIGMIG_OPS_BEARER_TOKEN')),
      'the generated operations bearer must reach only the API validator',
    );
    record(
      'config.secure-session-cookies',
      String(serviceEnvironmentValue(services['figma-api'], 'FIGMIG_SECURE_SESSION_COOKIES'))
        === 'true',
      'the production API must keep browser session credentials in Secure HttpOnly cookies',
    );
    record(
      'config.converter-admin-api-base',
      String(serviceEnvironmentValue(services['figma-converter-web'], 'FIGMA_API_BASE'))
        === 'http://figma-api:8080',
      'the converter must validate Admin corpus sessions against figma-api on the private network',
    );
  }

  try {
    const nginx = await fs.readFile(nginxFile, 'utf8');
    for (const [id, marker] of [
      ['edge.source-map-404', '\\.map$'],
      ['edge.no-sniff', 'X-Content-Type-Options'],
      ['edge.csp', 'Content-Security-Policy'],
      ['edge.hsts', 'Strict-Transport-Security'],
      ['edge.no-autoindex', 'autoindex off'],
      ['edge.header-inheritance', 'add_header_inherit merge'],
      ['edge.document-no-store', '$figmig_document_cache_control'],
      ['edge.cross-origin-resource-policy', 'Cross-Origin-Resource-Policy'],
      ['edge.origin-agent-cluster', 'Origin-Agent-Cluster'],
      ['edge.cross-domain-policy', 'X-Permitted-Cross-Domain-Policies'],
      ['edge.canonical-client-ip', 'CF-Connecting-IP ""'],
      ['edge.upload-streaming', 'proxy_request_buffering off'],
      ['edge.converter-auth', 'auth_request /_figmig/auth/verify'],
      ['edge.converter-auth-internal', 'location = /_figmig/auth/verify'],
      ['edge.admin-catalog-auth', 'auth_request /_figmig/admin-auth/verify'],
      ['edge.admin-catalog-auth-internal', 'location = /_figmig/admin-auth/verify'],
      ['edge.admin-catalog-private', 'location = /admin/product-maturity.json'],
      ['edge.admin-corpus-private-proxy', 'location ^~ /api/admin/parity-corpus'],
      ['edge.admin-corpus-upload-envelope', 'client_max_body_size 751m'],
      ['edge.admin-corpus-session-forwarded', 'proxy_set_header X-Figma-Admin-Session $http_x_figma_admin_session'],
      ['edge.ops-auth', 'auth_request /_figmig/ops-auth/verify'],
      ['edge.ops-auth-internal', 'location = /_figmig/ops-auth/verify'],
      ['edge.ops-token-stripped', 'proxy_set_header Authorization ""'],
      ['edge.prometheus-private-proxy', 'location ^~ /ops/prometheus/'],
      ['edge.nats-private-proxy', 'location ^~ /ops/nats/'],
      ['edge.realtime-ops-private-proxy', 'location = /ops/realtime/metrics'],
      ['edge.converter-rate-limit', 'limit_req_zone $figmig_client_ip'],
      ['edge.converter-token-stripped', 'proxy_set_header Authorization ""'],
    ]) {
      record(id, nginx.includes(marker), `nginx must contain ${marker}`);
    }
  } catch (error) {
    record('edge.nginx-readable', false, `cannot read nginx policy: ${error.message}`);
  }

  try {
    const [adminLogin, adminApp, adminIndex, adminBackend] = await Promise.all([
      fs.readFile(path.join(repositoryRoot, 'apps/admin_app/admin-login.js'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/admin_app/admin.js'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/admin_app/index.html'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'backend/crates/figma-api/src/app_admin.rs'), 'utf8'),
    ]);
    const adminBrowserSource = `${adminLogin}\n${adminApp}\n${adminIndex}`;
    record(
      'client.admin-no-persistent-token-write',
      !/localStorage\.setItem\(\s*ADMIN_SESSION_STORAGE_KEY/u.test(adminBrowserSource)
        && !/localStorage\.setItem\(\s*['"]figma\.admin_(?:session|token)['"]/u.test(adminBrowserSource),
      'Admin browser code must never persist an owner session credential in localStorage',
    );
    record(
      'client.admin-cookie-credentials',
      adminLogin.includes("credentials: 'include'")
        && adminApp.includes("credentials: 'include'"),
      'Admin login and API calls must include the HttpOnly session cookie',
    );
    record(
      'server.admin-cookie-hardening',
      adminBackend.includes('HttpOnly; SameSite=Strict')
        && adminBackend.includes('FIGMIG_SECURE_SESSION_COOKIES')
        && adminBackend.includes('SET_COOKIE'),
      'Admin session cookies must be HttpOnly, SameSite=Strict, and Secure in production',
    );
  } catch (error) {
    record('client.admin-auth-readable', false, `cannot verify Admin auth storage: ${error.message}`);
  }

  try {
    const [loginStorage, loginPage, entrySession, entryHandoffs, filesApi, filesSession, filesRepository, filesIndex, viewerGate, viewerLoader, cookieBackend] = await Promise.all([
      fs.readFile(path.join(repositoryRoot, 'apps/login_app/src/platform/session.ts'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/login_app/src/platform/api.ts'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/login_app/src/platform/session-client.ts'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/login_app/src/features/account-entry/handoffs.ts'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/files_app/modules/infra/api.js'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/files_app/src/features/session/service.ts'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/files_app/src/features/session/repository.ts'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/files_app/index.html'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/viewer_app/auth-gate.js'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'apps/viewer_app/viewer-loader.js'), 'utf8'),
      fs.readFile(path.join(repositoryRoot, 'backend/crates/figma-api/src/session_cookies.rs'), 'utf8'),
    ]);
    const userBrowserSource = [loginStorage, loginPage, entrySession, entryHandoffs, filesApi, filesSession, filesRepository, filesIndex, viewerGate, viewerLoader].join('\n');
    record(
      'client.user-no-persistent-token-write',
      !/(?:localStorage|persistent|persistentStorage)\.setItem\(\s*(?:AUTH_STORAGE_KEY|ACCOUNTS_STORAGE_KEY|['"]figma\.(?:auth|accounts)['"])/u
        .test(userBrowserSource),
      'User browser code must never persist access or refresh credentials in localStorage',
    );
    record(
      'client.user-refresh-cookie-only',
      filesSession.includes("credentials: 'include'")
        && viewerLoader.includes("credentials: 'include'")
        && entrySession.includes("credentials: 'include'")
        && !/body:\s*JSON\.stringify\(\{\s*refresh_token:/u.test(`${filesApi}\n${filesSession}\n${viewerLoader}\n${entrySession}`),
      'Browser refresh calls must rotate only through the HttpOnly cookie',
    );
    record(
      'client.login-receives-cookie',
      loginPage.includes("credentials: 'include'") && loginPage.includes('export function createAuthApi'),
      'Every login flow that issues a session must accept the refresh cookie',
    );
    record(
      'server.user-cookie-hardening',
      cookieBackend.includes('HttpOnly; SameSite=Strict')
        && cookieBackend.includes('Path=/v1/auth')
        && cookieBackend.includes('FIGMIG_SECURE_SESSION_COOKIES'),
      'User refresh cookies must be HttpOnly, SameSite=Strict, narrowly scoped, and Secure in production',
    );
  } catch (error) {
    record('client.user-auth-readable', false, `cannot verify user auth storage: ${error.message}`);
  }

  try {
    const securityMap = JSON.parse(await fs.readFile(securityMapFile, 'utf8'));
    const controlIds = new Set((securityMap.controls || []).map((control) => control.id));
    for (const id of [
      'SEC-INGRESS-01',
      'SEC-NETWORK-01',
      'SEC-ARTIFACT-01',
      'SEC-SECRETS-01',
      'SEC-DEPLOY-01',
      'SEC-KILL-01',
      'SEC-CONVERTER-01',
      'SEC-OBSERVABILITY-01',
    ]) {
      record(`map.${id.toLowerCase()}`, controlIds.has(id), `security map must define ${id}`);
    }
  } catch (error) {
    record('map.readable', false, `cannot read the security map: ${error.message}`);
  }

  try {
    const gitignore = await fs.readFile(path.join(repositoryRoot, '.gitignore'), 'utf8');
    record('state.codex-ignored', gitignore.includes('/.figmig-codex/'), '.figmig-codex must be ignored by Git');
    record('state.staging-ignored', gitignore.includes('/.figmig-staging/'), '.figmig-staging must be ignored by Git');
  } catch (error) {
    record('state.gitignore-readable', false, `cannot read .gitignore: ${error.message}`);
  }

  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    status: failures.length ? 'failed' : 'passed',
    environment: runtime.get('FIGMIG_ENVIRONMENT') || null,
    composeProject,
    publicOrigin: expectedOrigin || null,
    checks,
    failures,
  };
  await fs.mkdir(artifactRoot, { recursive: true });
  await fs.writeFile(
    path.join(artifactRoot, 'security-boundary.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  );

  if (failures.length) {
    process.stderr.write(`Security-boundary verification failed (${failures.length}):\n`);
    for (const failure of failures) process.stderr.write(`- ${failure}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Security-boundary verification passed (${checks.length} checks).\n`);
}

await main();
