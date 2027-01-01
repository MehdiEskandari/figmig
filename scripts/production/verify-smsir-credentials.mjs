#!/usr/bin/env node

import { createDecipheriv, createHash } from 'node:crypto';

const material = process.env.FIGMIG_SETTINGS_MASTER_KEY || '';
const configuredBaseUrl = process.env.FIGMIG_SMSIR_BASE_URL || '';

async function readEnvelope() {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > 16 * 1024) throw new Error('credential envelope is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

function deriveKey(keyMaterial) {
  return createHash('sha256')
    .update(`figma-admin-settings:v1:${keyMaterial}`, 'utf8')
    .digest();
}

function creditEndpoint(baseUrl) {
  const parsed = new URL(baseUrl);
  if (
    parsed.protocol !== 'https:'
    || parsed.hostname !== 'api.sms.ir'
    || parsed.port
    || parsed.username
    || parsed.password
    || !['', '/'].includes(parsed.pathname)
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('staging SMS.ir base URL is not provider-bounded');
  }
  return new URL('/v1/credit', parsed);
}

async function main() {
  if (material.length < 24) throw new Error('staging settings key is unavailable');
  const endpoint = creditEndpoint(configuredBaseUrl);
  const envelope = await readEnvelope();
  if (!envelope.startsWith('v1:')) throw new Error('staging SMS credential is unavailable');

  const packed = Buffer.from(envelope.slice(3), 'base64');
  if (packed.length < 29) throw new Error('staging SMS credential envelope is invalid');
  const key = deriveKey(material);
  const nonce = packed.subarray(0, 12);
  const authenticationTag = packed.subarray(packed.length - 16);
  const ciphertext = packed.subarray(12, packed.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(Buffer.from('smsir-api-key', 'utf8'));
  decipher.setAuthTag(authenticationTag);
  const cleartext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  try {
    const response = await fetch(endpoint, {
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        'x-api-key': cleartext.toString('utf8'),
      },
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.status !== 1) {
      throw new Error('SMS.ir rejected the staging credential');
    }
    process.stdout.write('SMS.ir credential probe passed; no SMS was sent.\n');
  } finally {
    cleartext.fill(0);
    key.fill(0);
    packed.fill(0);
  }
}

main().catch(() => {
  process.stderr.write('SMS.ir credential probe failed; no SMS was sent.\n');
  process.exitCode = 1;
});
