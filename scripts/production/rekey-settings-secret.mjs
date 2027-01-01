#!/usr/bin/env node

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const sourceMaterial = process.env.FIGMIG_SOURCE_SETTINGS_KEY || '';
const targetMaterial = process.env.FIGMIG_TARGET_SETTINGS_KEY || '';
const label = process.env.FIGMIG_SETTINGS_SECRET_LABEL || '';

if (sourceMaterial.length < 24 || targetMaterial.length < 24 || !label) {
  throw new Error('source key, target key, and secret label are required');
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const encoded = Buffer.concat(chunks).toString('utf8').trim();
if (!encoded.startsWith('v1:')) {
  throw new Error('unsupported settings secret envelope');
}

function deriveKey(material) {
  return createHash('sha256')
    .update(`figma-admin-settings:v1:${material}`, 'utf8')
    .digest();
}

function decryptEnvelope(envelope, material, aad) {
  const bytes = Buffer.from(envelope.slice(3), 'base64');
  if (bytes.length < 29) throw new Error('invalid settings secret envelope');
  const nonce = bytes.subarray(0, 12);
  const authenticationTag = bytes.subarray(bytes.length - 16);
  const ciphertext = bytes.subarray(12, bytes.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(material), nonce);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(authenticationTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function encryptEnvelope(cleartext, material, aad) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(material), nonce);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(cleartext), cipher.final()]);
  return `v1:${Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64')}`;
}

const cleartext = decryptEnvelope(encoded, sourceMaterial, label);
try {
  process.stdout.write(encryptEnvelope(cleartext, targetMaterial, label));
} finally {
  cleartext.fill(0);
}
