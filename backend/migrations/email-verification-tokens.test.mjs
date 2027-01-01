import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(
  new URL('./0072_email_verification_tokens.sql', import.meta.url),
  'utf8',
);
const [handlers, verificationModule] = await Promise.all([
  readFile(new URL('../crates/figma-api/src/handlers.rs', import.meta.url), 'utf8'),
  readFile(new URL('../crates/figma-api/src/email_verification.rs', import.meta.url), 'utf8'),
]);

test('0072 stores only hashed, expiring, one-shot verification credentials', () => {
  assert.match(migration, /CREATE\s+TABLE\s+email_verification_tokens/iu);
  assert.match(migration, /token_hash\s+TEXT\s+NOT\s+NULL\s+UNIQUE/iu);
  assert.match(migration, /token_hash\s*~\s*'\^\[0-9a-f\]\{64\}\$'/iu);
  assert.match(migration, /expires_at\s+TIMESTAMPTZ\s+NOT\s+NULL/iu);
  assert.match(migration, /used_at\s+TIMESTAMPTZ/iu);
  assert.match(
    migration,
    /CREATE\s+UNIQUE\s+INDEX\s+email_verification_tokens_one_active_per_user_idx[\s\S]*WHERE\s+used_at\s+IS\s+NULL/iu,
  );
  assert.match(migration, /email\s+CITEXT\s+NOT\s+NULL/iu);
  assert.doesNotMatch(migration, /raw_token|verification_url|recipient_local/iu);
});

test('0072 extends the redacted delivery ledger for verification mail', () => {
  assert.match(migration, /DROP\s+CONSTRAINT\s+email_delivery_receipts_flow_check/iu);
  assert.match(migration, /'email_verification'/u);
});

test('signup preflights verification and delivers without verifying the inserted user', () => {
  const start = handlers.indexOf('pub async fn signup(');
  const end = handlers.indexOf('/// `POST /v1/auth/password-reset/request`', start);
  const signup = handlers.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(
    signup.indexOf('email_verification::ensure_issuance_ready()')
      < signup.indexOf('users::insert('),
  );
  assert.match(signup, /users::insert\([\s\S]*?display_name,\s*None,/u);
  assert.match(signup, /email_verification::issue_for_signup\(&state, user_id\)\.await/u);
  assert.doesNotMatch(signup, /email_verified_at\s*=\s*(?:now|Some)/u);
});

test('verification links use a fragment and provider failures retire raw credentials', () => {
  assert.match(
    verificationModule,
    /"\{base\}\/invite\/#verify-email=\{\}"/u,
  );
  assert.match(
    verificationModule,
    /DELETE FROM email_verification_tokens[\s\S]*WHERE id = \$1 AND used_at IS NULL/u,
  );
  assert.doesNotMatch(verificationModule, /console\.|println!|dbg!/u);
});
