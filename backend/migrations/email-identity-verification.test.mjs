import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(
  new URL('./0071_email_identity_verification.sql', import.meta.url),
  'utf8',
);

test('0071 adds nullable verification state without trusting existing users', () => {
  assert.match(
    migration,
    /ADD\s+COLUMN\s+email_verified_at\s+TIMESTAMPTZ\s*;/iu,
  );
  assert.doesNotMatch(migration, /email_verified_at[^;]*(?:NOT\s+NULL|DEFAULT)/iu);
  assert.doesNotMatch(migration, /\bUPDATE\s+users\b/iu);
});
