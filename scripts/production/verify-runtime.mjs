#!/usr/bin/env node

import { promises as fs } from 'node:fs';
import { createHash, createSign, randomBytes, randomUUID } from 'node:crypto';
import https from 'node:https';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../..');
const productionRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ROOT || '.figmig-production',
);
const artifactRoot = path.resolve(
  repositoryRoot,
  process.env.FIGMIG_PRODUCTION_ARTIFACTS || 'artifacts/production-gate',
);
const baseUrl = new URL(process.env.FIGMIG_PRODUCTION_URL || 'https://localhost:8443');
const expectedPublicOrigin = new URL(
  process.env.FIGMIG_PRODUCTION_EXPECTED_PUBLIC_ORIGIN || baseUrl.origin,
).origin;
const loopbackHostnames = new Set(['localhost', '127.0.0.1', '::1']);
const isLoopbackTarget = loopbackHostnames.has(baseUrl.hostname);
const failures = [];
const checks = [];

function runtimeEnvironmentValue(source, key) {
  const prefix = `${key}=`;
  const line = source.split(/\r?\n/u).find((entry) => entry.startsWith(prefix));
  return line ? line.slice(prefix.length) : '';
}

async function gateAccessToken() {
  const runtimeEnvironment = await fs.readFile(path.join(productionRoot, 'runtime.env'), 'utf8');
  const issuer = runtimeEnvironmentValue(runtimeEnvironment, 'FIGMIG_JWT_ISSUER');
  if (!issuer) throw new Error('FIGMIG_JWT_ISSUER is missing from runtime.env');
  const privateKey = await fs.readFile(path.join(productionRoot, 'secrets/jwt_private.pem'));
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signingInput = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    sub: randomUUID(),
    iss: issuer,
    aud: 'figmig-api',
    iat: now,
    exp: now + 120,
    jti: randomUUID(),
    sid: randomUUID(),
  })}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${signer.sign(privateKey).toString('base64url')}`;
}

const forbiddenMarkers = [
  'sourceMappingURL',
  'sourcesContent',
  'window.__viewerDebug',
  'window.__figmaViewerDebug',
  '__viewerYDoc',
  '__figmaViewerParityTrace',
  '__figmaViewerPencilPipelineTrace',
  'figmaViewerEngine',
  'figmaViewerRenderProfile',
  'auditExactTextPatch',
  'auditPlane',
  '/Users/',
  '/home/',
];

function record(name, passed, detail = '') {
  checks.push({ name, passed, detail });
  if (!passed) failures.push(detail ? `${name}: ${detail}` : name);
}

function jobAssetCookie(response) {
  const raw = response.headers['set-cookie'];
  const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const header = values.find((value) => String(value).startsWith('__Host-figmig_job_access='));
  if (!header) throw new Error('job asset session did not set its HttpOnly cookie');
  const cookie = String(header).split(';', 1)[0];
  if (!/^__Host-figmig_job_access=[A-Za-z0-9_-]{43}$/u.test(cookie)) {
    throw new Error('job asset session cookie has an unexpected shape');
  }
  return { cookie, header: String(header) };
}

function requestOnce(relativeUrl, redirects = 4, options = {}) {
  const target = new URL(relativeUrl, baseUrl);
  return new Promise((resolve, reject) => {
    const call = https.request(target, {
      method: options.method || 'GET',
      rejectUnauthorized: !isLoopbackTarget,
      headers: {
        'user-agent': 'figmig-production-gate/1.0',
        ...(options.headers || {}),
      },
      timeout: options.timeoutMs || 15_000,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('aborted', () => reject(new Error(`response aborted while requesting ${target}`)));
      response.on('error', reject);
      response.on('end', async () => {
        const body = Buffer.concat(chunks);
        const location = response.headers.location;
        if (location && [301, 302, 303, 307, 308].includes(response.statusCode) && redirects > 0) {
          try {
            resolve(await request(new URL(location, target).toString(), redirects - 1, options));
          } catch (error) {
            reject(error);
          }
          return;
        }
        resolve({
          body,
          headers: response.headers,
          status: response.statusCode || 0,
          url: target.toString(),
        });
      });
    });
    call.on('timeout', () => call.destroy(new Error(`timeout requesting ${target}`)));
    call.on('error', reject);
    call.end(options.body);
  });
}

const transientNetworkErrors = new Set([
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
]);

function retryDelay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function request(relativeUrl, redirects = 4, options = {}) {
  const configuredAttempts = Number(options.retryAttempts || (isLoopbackTarget ? 1 : 4));
  const retryAttempts = Number.isInteger(configuredAttempts) && configuredAttempts > 0
    ? configuredAttempts
    : 1;
  let lastError;

  for (let attempt = 1; attempt <= retryAttempts; attempt += 1) {
    try {
      const response = await requestOnce(relativeUrl, redirects, options);
      if (![502, 503, 504].includes(response.status) || attempt === retryAttempts) return response;
      lastError = new Error(`received transient HTTP ${response.status} while requesting ${response.url}`);
    } catch (error) {
      lastError = error;
      const code = String(error?.code || '');
      const transientMessage = /aborted|socket hang up|timeout/i.test(String(error?.message || ''));
      if ((!transientNetworkErrors.has(code) && !transientMessage) || attempt === retryAttempts) throw error;
    }
    await retryDelay(Math.min(500 * (2 ** (attempt - 1)), 4_000));
  }

  throw lastError || new Error(`request failed for ${relativeUrl}`);
}

function assertSecurityHeaders(label, response) {
  const csp = String(response.headers['content-security-policy'] || '');
  record(`${label} HSTS`, String(response.headers['strict-transport-security'] || '').includes('max-age='));
  record(`${label} nosniff`, response.headers['x-content-type-options'] === 'nosniff');
  record(`${label} referrer policy`, response.headers['referrer-policy'] === 'strict-origin-when-cross-origin');
  record(`${label} frame restriction`, response.headers['x-frame-options'] === 'SAMEORIGIN');
  record(`${label} cross-origin resource policy`, response.headers['cross-origin-resource-policy'] === 'same-origin');
  record(`${label} origin agent cluster`, response.headers['origin-agent-cluster'] === '?1');
  record(`${label} cross-domain policy`, response.headers['x-permitted-cross-domain-policies'] === 'none');
  record(
    `${label} cache policy`,
    String(response.headers['cache-control'] || '').includes('no-store'),
    String(response.headers['cache-control'] || ''),
  );
  record(`${label} CSP present`, csp.length > 0);
  record(`${label} CSP object denial`, csp.includes("object-src 'none'"));
  record(`${label} CSP inline script denial`, csp.includes("script-src-attr 'none'"));
  record(`${label} CSP frame ancestry`, csp.includes("frame-ancestors 'self'"));
  const scriptPolicy = csp.match(/(?:^|;)\s*script-src\s+([^;]+)/)?.[1] || '';
  record(`${label} CSP has no unsafe script`, !scriptPolicy.includes("'unsafe-inline'") && !scriptPolicy.includes("'unsafe-eval'"));
  for (const directive of ['img-src', 'font-src', 'media-src']) {
    const policy = csp.match(new RegExp(`(?:^|;)\\s*${directive}\\s+([^;]+)`))?.[1] || '';
    const sources = policy.trim().split(/\s+/u).filter(Boolean);
    record(
      `${label} CSP ${directive} has no scheme wildcard`,
      sources.length > 0 && !sources.some((source) => ['*', 'http:', 'https:'].includes(source)),
      policy,
    );
  }
}

async function tlsSnapshot() {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: baseUrl.hostname,
      port: Number(baseUrl.port || 443),
      rejectUnauthorized: !isLoopbackTarget,
      servername: baseUrl.hostname,
    }, () => {
      const certificate = socket.getPeerCertificate();
      const result = {
        authorized: socket.authorized,
        authorizationError: socket.authorizationError || '',
        protocol: socket.getProtocol() || '',
        subject: certificate.subject || {},
        subjectaltname: certificate.subjectaltname || '',
        validFrom: certificate.valid_from || '',
        validTo: certificate.valid_to || '',
      };
      socket.end();
      resolve(result);
    });
    socket.setTimeout(10_000, () => socket.destroy(new Error('TLS handshake timeout')));
    socket.on('error', reject);
  });
}

async function websocketUpgradeSnapshot() {
  return new Promise((resolve, reject) => {
    const websocketKey = randomBytes(16).toString('base64');
    const expectedAccept = createHash('sha1')
      .update(`${websocketKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    const socket = tls.connect({
      host: baseUrl.hostname,
      port: Number(baseUrl.port || 443),
      rejectUnauthorized: !isLoopbackTarget,
      servername: baseUrl.hostname,
    }, () => {
      socket.write([
        'GET /ws HTTP/1.1',
        `Host: ${baseUrl.host}`,
        'Connection: Upgrade',
        'Upgrade: websocket',
        `Sec-WebSocket-Key: ${websocketKey}`,
        'Sec-WebSocket-Version: 13',
        '',
        '',
      ].join('\r\n'));
    });
    let responseText = '';
    socket.setTimeout(15_000, () => socket.destroy(new Error('WebSocket upgrade timeout')));
    socket.on('data', (chunk) => {
      responseText += chunk.toString('latin1');
      if (!responseText.includes('\r\n\r\n')) return;
      const [headerBlock] = responseText.split('\r\n\r\n', 1);
      const headerLines = headerBlock.split('\r\n');
      const headers = new Map();
      for (const line of headerLines.slice(1)) {
        const separator = line.indexOf(':');
        if (separator > 0) {
          headers.set(line.slice(0, separator).toLowerCase(), line.slice(separator + 1).trim());
        }
      }
      socket.end();
      resolve({
        statusLine: headerLines[0] || '',
        accept: headers.get('sec-websocket-accept') || '',
        expectedAccept,
      });
    });
    socket.on('error', reject);
  });
}

async function verifyConverterRoundTrip() {
  const probeMode = String(
    process.env.FIGMIG_PRODUCTION_CONVERTER_PROBE_MODE || 'round-trip',
  ).trim().toLowerCase();
  if (!['round-trip', 'transport'].includes(probeMode)) {
    record('converter probe mode', false, `unsupported mode ${probeMode}`);
    return;
  }
  const boundary = 'figmig-production-gate-boundary';
  const probeBody = Buffer.from(
    `--${boundary}\r\n`
    + 'Content-Disposition: form-data; name="file"; filename="probe.fig"\r\n'
    + 'Content-Type: application/octet-stream\r\n\r\nprobe\r\n'
    + `--${boundary}--\r\n`,
    'utf8',
  );
  const uploadHeaders = (body, authorization = '') => ({
    'content-length': String(body.length),
    'content-type': `multipart/form-data; boundary=${boundary}`,
    ...(authorization ? { authorization } : {}),
  });

  const anonymousProbe = await request('/api/convert', 0, {
    method: 'POST',
    headers: uploadHeaders(probeBody),
    body: probeBody,
  });
  record(
    'converter rejects anonymous upload',
    [401, 403].includes(anonymousProbe.status),
    `received ${anonymousProbe.status}`,
  );
  const invalidTokenProbe = await request('/api/convert', 0, {
    method: 'POST',
    headers: uploadHeaders(probeBody, 'Bearer invalid-production-gate-token'),
    body: probeBody,
  });
  record(
    'converter rejects invalid bearer',
    [401, 403].includes(invalidTokenProbe.status),
    `received ${invalidTokenProbe.status}`,
  );

  let accessToken;
  try {
    accessToken = await gateAccessToken();
    record('converter gate token minted privately', true);
  } catch (error) {
    record('converter gate token minted privately', false, error.message);
    return;
  }

  // The local gate owns the expensive full decode/manifest round trip. A
  // public tunnel can impose a request-duration ceiling below nginx's own
  // converter timeout, so the public gate uses a deliberately invalid file
  // to prove authenticated edge routing and a converter-native JSON error
  // without turning a valid long decode into a Cloudflare 502.
  if (probeMode === 'transport') {
    let authenticatedProbe;
    try {
      authenticatedProbe = await request('/api/convert', 0, {
        method: 'POST',
        headers: uploadHeaders(probeBody, `Bearer ${accessToken}`),
        body: probeBody,
        timeoutMs: 30_000,
      });
    } catch (error) {
      record('converter authenticated transport reachable', false, error.message);
      return;
    }
    record(
      'converter authenticated transport reaches decoder',
      authenticatedProbe.status === 500,
      `expected converter-native 500, received ${authenticatedProbe.status}`,
    );
    let probePayload = null;
    try {
      probePayload = JSON.parse(authenticatedProbe.body.toString('utf8'));
      record('converter authenticated transport returns JSON', true);
    } catch (error) {
      record('converter authenticated transport returns JSON', false, error.message);
      return;
    }
    record(
      'converter authenticated transport fails closed',
      probePayload?.ok === false
        && /unsupported \.fig file format/i.test(String(probePayload?.error || '')),
      String(probePayload?.error || 'missing converter error'),
    );
    return;
  }

  const fixtureRelativePath = process.env.FIGMIG_PRODUCTION_FIXTURE || 'AntDesignsystem.fig';
  const fixturePath = path.resolve(repositoryRoot, fixtureRelativePath);
  if (!fixturePath.startsWith(`${repositoryRoot}${path.sep}`)) {
    record('converter fixture path', false, 'fixture must be inside the repository');
    return;
  }
  const fixtureName = path.basename(fixturePath);
  const fixture = await fs.readFile(fixturePath);
  const multipartBody = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\n`
      + `Content-Disposition: form-data; name="file"; filename="${fixtureName}"\r\n`
      + 'Content-Type: application/octet-stream\r\n\r\n',
      'utf8',
    ),
    fixture,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ]);

  let upload;
  try {
    upload = await request('/api/convert', 0, {
      method: 'POST',
      headers: uploadHeaders(multipartBody, `Bearer ${accessToken}`),
      body: multipartBody,
      timeoutMs: Number(process.env.FIGMIG_PRODUCTION_UPLOAD_TIMEOUT_MS || 600_000),
    });
  } catch (error) {
    record('converter upload reachable', false, error.message);
    return;
  }

  record('converter upload status', upload.status === 201, `received ${upload.status}`);
  let creation;
  try {
    creation = JSON.parse(upload.body.toString('utf8'));
    record('converter response JSON', true);
  } catch (error) {
    record('converter response JSON', false, error.message);
    return;
  }

  const manifestUrlValue = String(creation.manifestUrl || '');
  let manifestUrl;
  try {
    manifestUrl = new URL(manifestUrlValue);
    record('converter manifest URL valid', true);
  } catch {
    record('converter manifest URL valid', false, manifestUrlValue || 'missing manifestUrl');
    return;
  }
  record(
    'converter manifest URL uses public origin',
    manifestUrl.origin === expectedPublicOrigin,
    manifestUrl.origin,
  );
  record(
    'converter manifest URL uses isolated job path',
    /^\/jobs\/[a-f0-9]{32}\/manifest\.json$/.test(manifestUrl.pathname),
    manifestUrl.pathname,
  );

  const jobPath = manifestUrl.pathname.replace(/\/manifest\.json$/, '');
  for (const privateJobPath of [
    `${jobPath}/input/${fixtureName}`,
    `${jobPath}/summary.json`,
    `${jobPath}/error.txt`,
  ]) {
    const privateResponse = await request(privateJobPath, 0);
    record(
      `${privateJobPath} denied`,
      [401, 403, 404].includes(privateResponse.status),
      `received ${privateResponse.status}`,
    );
  }

  try {
    const manifestTransportUrl = manifestUrl.origin === baseUrl.origin
      ? manifestUrl.toString()
      : new URL(`${manifestUrl.pathname}${manifestUrl.search}`, baseUrl).toString();
    const anonymousManifest = await request(manifestTransportUrl, 0, { timeoutMs: 30_000 });
    record(
      'converter manifest rejects an anonymous reader',
      [401, 403].includes(anonymousManifest.status),
      `received ${anonymousManifest.status}`,
    );

    const jobId = jobPath.split('/').filter(Boolean).at(-1) || '';
    const claimBody = Buffer.from(JSON.stringify({ job_id: jobId }), 'utf8');
    const claimResponse = await request('/v1/auth/job-assets/claim', 0, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-length': String(claimBody.length),
        'content-type': 'application/json',
      },
      body: claimBody,
    });
    record(
      'converter job is bound to its authenticated uploader',
      claimResponse.status === 204,
      `received ${claimResponse.status}`,
    );

    const sessionResponse = await request('/v1/auth/job-assets/session', 0, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    record(
      'converter owner asset session minted',
      sessionResponse.status === 204,
      `received ${sessionResponse.status}`,
    );
    const { cookie, header: cookieAttributes } = jobAssetCookie(sessionResponse);
    record(
      'converter asset cookie is hardened',
      /; Path=\/;/u.test(cookieAttributes)
        && /; HttpOnly;/u.test(cookieAttributes)
        && /; Secure;/u.test(cookieAttributes)
        && /; SameSite=Strict(?:;|$)/u.test(cookieAttributes),
      cookieAttributes.replace(/=[^;]+/u, '=<redacted>'),
    );

    const manifestResponse = await request(manifestTransportUrl, 0, {
      headers: { cookie },
      timeoutMs: 30_000,
    });
    record('converter manifest reachable', manifestResponse.status === 200, `received ${manifestResponse.status}`);
    record(
      'converter manifest is private and non-cacheable',
      String(manifestResponse.headers['cache-control'] || '').includes('private')
        && String(manifestResponse.headers['cache-control'] || '').includes('no-store'),
      String(manifestResponse.headers['cache-control'] || ''),
    );
    record(
      'converter manifest is excluded from indexing',
      String(manifestResponse.headers['x-robots-tag'] || '').includes('noindex'),
      String(manifestResponse.headers['x-robots-tag'] || ''),
    );
    const manifest = JSON.parse(manifestResponse.body.toString('utf8'));
    record('converter manifest schema', manifest.schemaVersion === 1, String(manifest.schemaVersion));
    record('converter manifest source', manifest.sourceFile === fixtureName, String(manifest.sourceFile));
    record('converter manifest pages', Number(manifest.stats?.pageCount) > 0, String(manifest.stats?.pageCount));
    record('converter manifest nodes', Number(manifest.stats?.nodeCount) > 0, String(manifest.stats?.nodeCount));
  } catch (error) {
    record('converter manifest round trip', false, error.message);
  }
}

async function main() {
  await fs.mkdir(artifactRoot, { recursive: true });

  const routes = [
    '/',
    '/files/',
    '/login/',
    '/admin/',
    '/admin/login/',
    '/invite/',
    '/share/local-test-token',
    '/board/local-test-document',
    '/plugins/',
    '/design/',
    '/proto/',
  ];
  for (const route of routes) {
    try {
      const response = await request(route);
      record(`${route} status`, response.status === 200, `expected 200, received ${response.status}`);
      record(`${route} HTML type`, String(response.headers['content-type'] || '').includes('text/html'));
      assertSecurityHeaders(route, response);
      const html = response.body.toString('utf8');
      record(`${route} no executable inline script`, !/<script\b(?![^>]*\bsrc=)(?![^>]*type=["'](?:importmap|application\/json)["'])[^>]*>\s*\S/isu.test(html));
      record(`${route} no inline event handler`, !/\son[a-z]+\s*=/iu.test(html));
      record(`${route} no javascript URL`, !/(?:href|src)\s*=\s*["']\s*javascript:/iu.test(html));
    } catch (error) {
      record(`${route} reachable`, false, error.message);
    }
  }

  // ZAP's passive HTML-attribute heuristic used to match the static
  // `name="files-view-mode" value="grid"` radio button to a same-named query
  // parameter. Prove at the edge that an active attribute-breaking payload is
  // not reflected and cannot alter the static files shell.
  const filesShell = await request('/files/', 0);
  const filesViewModePayload = '\"><svg/onload=globalThis.__figmigXssProbe=1>';
  const filesShellProbe = await request(
    `/files/?files-view-mode=${encodeURIComponent(filesViewModePayload)}`,
    0,
  );
  record(
    'files view-mode query probe succeeds',
    filesShell.status === 200 && filesShellProbe.status === 200,
    `base=${filesShell.status}, probe=${filesShellProbe.status}`,
  );
  record(
    'files view-mode query is not reflected',
    filesShell.body.equals(filesShellProbe.body)
      && !filesShellProbe.body.toString('utf8').includes(filesViewModePayload),
    'the static files shell must be byte-identical for an attribute-breaking query payload',
  );

  const deniedPaths = [
    '/design/viewer-app.js.map',
    '/design/viewer-app.js.d.ts',
    '/design/viewer-app.test.js',
    '/design/SYSTEM_CONTEXT.md',
    '/design/engine/src/lib.rs',
    '/proto/viewer-app.js.map',
    '/proto/viewer-app.js.d.ts',
    '/proto/viewer-app.test.js',
    '/proto/SYSTEM_CONTEXT.md',
    '/proto/engine/src/lib.rs',
    '/.env',
    '/package.json',
  ];
  for (const deniedPath of deniedPaths) {
    const response = await request(deniedPath);
    record(`${deniedPath} denied`, response.status === 404, `expected 404, received ${response.status}`);
    record(`${deniedPath} no SPA leak`, !String(response.headers['content-type'] || '').includes('text/html'));
  }

  const protectedCatalogResponse = await request('/admin/product-maturity.json', 0);
  record(
    '/admin/product-maturity.json requires an admin session',
    protectedCatalogResponse.status === 401 || protectedCatalogResponse.status === 403,
    `expected 401 or 403, received ${protectedCatalogResponse.status}`,
  );
  record(
    '/admin/product-maturity.json does not leak catalog content',
    !protectedCatalogResponse.body.toString('utf8').includes('capabilityOwners'),
  );

  await verifyConverterRoundTrip();

  const designResponse = await request('/design/');
  const designHtml = designResponse.body.toString('utf8');
  const scriptUrls = new Set(['/runtime-config.js']);
  for (const match of designHtml.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const source = match[1];
    if (!/^(?:https?:)?\/\//i.test(source)) scriptUrls.add(new URL(source, new URL('/design/', baseUrl)).pathname);
  }
  for (const scriptUrl of scriptUrls) {
    const response = await request(scriptUrl);
    const text = response.body.toString('utf8');
    record(`${scriptUrl} available`, response.status === 200, `received ${response.status}`);
    record(`${scriptUrl} JavaScript type`, /(?:javascript|ecmascript)/i.test(String(response.headers['content-type'] || '')));
    for (const marker of forbiddenMarkers) {
      record(`${scriptUrl} excludes ${marker}`, !text.includes(marker));
    }
    record(
      `${scriptUrl} excludes double-underscore diagnostics`,
      !/(?:window|globalThis)\.__[A-Za-z0-9_]+/u.test(text),
    );
    const mapResponse = await request(`${scriptUrl}.map`);
    record(`${scriptUrl}.map denied`, mapResponse.status === 404, `received ${mapResponse.status}`);
  }

  const wasm = await request('/design/engine/pkg/figma_viewer_engine_bg.wasm');
  record('WASM available', wasm.status === 200, `received ${wasm.status}`);
  record('WASM MIME', String(wasm.headers['content-type'] || '').includes('application/wasm'));
  const wasmText = wasm.body.toString('latin1');
  for (const marker of ['/Users/', '/home/', '.cargo/registry', '.rustup/']) {
    record(`WASM excludes ${marker}`, !wasmText.includes(marker));
  }

  const api = await request('/v1/me');
  record('API proxy requires authentication', [401, 403].includes(api.status), `received ${api.status}`);
  record('API does not allow wildcard CORS', api.headers['access-control-allow-origin'] !== '*');
  const missingStorageObject = await request(
    `/storage/figmig-assets/gate-missing-${randomUUID()}.png`,
    0,
  );
  record(
    'same-origin storage read reaches private MinIO boundary',
    [403, 404].includes(missingStorageObject.status)
      && /(?:AccessDenied|NoSuchKey|NoSuchBucket)/u.test(missingStorageObject.body.toString('utf8')),
    `received ${missingStorageObject.status}`,
  );
  const blockedStorageWrite = await request('/storage/figmig-assets/gate-write-probe', 0, {
    method: 'POST',
    headers: { 'content-length': '5', 'content-type': 'text/plain' },
    body: Buffer.from('probe'),
  });
  record(
    'same-origin storage proxy rejects browser writes',
    [403, 405].includes(blockedStorageWrite.status),
    `received ${blockedStorageWrite.status}`,
  );
  const authVerifyProbe = await request('/v1/auth/verify');
  record(
    'edge auth verifier requires a bearer',
    [401, 403].includes(authVerifyProbe.status),
    `received ${authVerifyProbe.status}`,
  );

  const signupProbeBody = Buffer.from(JSON.stringify({
    email: '',
    password: '',
    display_name: '',
  }));
  const signupProbe = await request('/v1/auth/signup', 0, {
    method: 'POST',
    headers: {
      'content-length': String(signupProbeBody.length),
      'content-type': 'application/json',
    },
    body: signupProbeBody,
  });
  record(
    'public signup disabled',
    signupProbe.status === 403,
    `expected 403, received ${signupProbe.status}`,
  );

  const allowedPreflight = await request('/v1/me', 0, {
    method: 'OPTIONS',
    headers: {
      origin: expectedPublicOrigin,
      'access-control-request-method': 'GET',
    },
  });
  record(
    'CORS allows only the configured staging origin',
    allowedPreflight.headers['access-control-allow-origin'] === expectedPublicOrigin,
    String(allowedPreflight.headers['access-control-allow-origin'] || 'missing'),
  );
  const deniedPreflight = await request('/v1/me', 0, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://attacker.invalid',
      'access-control-request-method': 'GET',
    },
  });
  record(
    'CORS rejects an untrusted origin',
    deniedPreflight.headers['access-control-allow-origin'] === undefined,
    String(deniedPreflight.headers['access-control-allow-origin'] || ''),
  );

  try {
    const websocket = await websocketUpgradeSnapshot();
    record(
      'WebSocket upgrade reaches realtime service',
      /^HTTP\/1\.[01] 101\b/.test(websocket.statusLine),
      websocket.statusLine,
    );
    record(
      'WebSocket upgrade accept is valid',
      websocket.accept === websocket.expectedAccept,
      websocket.accept || 'missing Sec-WebSocket-Accept',
    );
  } catch (error) {
    record('WebSocket upgrade', false, error.message);
  }

  try {
    const tlsInfo = await tlsSnapshot();
    record('TLS protocol', ['TLSv1.2', 'TLSv1.3'].includes(tlsInfo.protocol), tlsInfo.protocol);
    if (isLoopbackTarget) {
      record('TLS localhost SAN', String(tlsInfo.subjectaltname).includes('DNS:localhost'), tlsInfo.subjectaltname);
    } else {
      record('TLS certificate trusted', tlsInfo.authorized, tlsInfo.authorizationError);
      record(
        'TLS public hostname SAN',
        tls.checkServerIdentity(baseUrl.hostname, {
          subjectaltname: tlsInfo.subjectaltname,
          subject: tlsInfo.subject,
        }) === undefined,
        tlsInfo.subjectaltname,
      );
    }
    record('TLS certificate not expired', Date.parse(tlsInfo.validTo) > Date.now(), tlsInfo.validTo);
    checks.push({ name: 'TLS snapshot', passed: true, detail: JSON.stringify(tlsInfo) });
  } catch (error) {
    record('TLS handshake', false, error.message);
  }

  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    baseUrl: baseUrl.toString(),
    expectedPublicOrigin,
    status: failures.length ? 'failed' : 'passed',
    failures,
    checks,
  };
  await fs.writeFile(
    path.join(artifactRoot, 'runtime-verification.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  );
  if (failures.length) {
    process.stderr.write(`Production runtime verification failed (${failures.length}):\n`);
    for (const failure of failures) process.stderr.write(`- ${failure}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Production runtime verification passed (${checks.length} checks).\n`);
}

await main();
