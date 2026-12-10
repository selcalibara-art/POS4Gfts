import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CLOUD_API_URL,
  IDLE_AUTO_SYNC_DELAY_MS,
  isCloudConfigured,
  resolveCloudApiUrl,
  shouldRunIdleAutoSync,
} from './cloudSync';

test('DEFAULT_CLOUD_API_URL is pre-configured to the store Google Apps Script Web App URL', () => {
  assert.equal(
    DEFAULT_CLOUD_API_URL,
    'https://script.google.com/macros/s/AKfycbyk91b0sGwZ9d1cs7Qx0S1ZPO_dQnJuaACAvTnr5fn_TBx0UZZj2qIMKi2-L8SBU5uX-g/exec'
  );
  assert.equal(isCloudConfigured(), true);
});

test('resolveCloudApiUrl auto-connects new devices, respects custom URLs, and honors explicit Local Mode', () => {
  // Brand-new device with empty localStorage gets the built-in store URL automatically
  assert.equal(resolveCloudApiUrl(null, null, false), DEFAULT_CLOUD_API_URL);
  assert.equal(resolveCloudApiUrl('', '', false), DEFAULT_CLOUD_API_URL);

  // Explicit custom URL overrides the built-in default
  const custom = 'https://script.google.com/macros/s/CUSTOM_DEPLOYMENT/exec';
  assert.equal(resolveCloudApiUrl(custom, null, false), custom);

  // Legacy webhook URL is migrated when primary is empty
  const legacy = 'https://script.google.com/macros/s/LEGACY_DEPLOYMENT/exec';
  assert.equal(resolveCloudApiUrl(null, legacy, false), legacy);

  // Explicit Local Mode disables cloud sync even if default exists
  assert.equal(resolveCloudApiUrl(null, null, true), '');
  assert.equal(resolveCloudApiUrl(custom, legacy, true), '');
});

test('shouldRunIdleAutoSync fires after 2.5 minutes untouched and repeats every 2.5 minutes without interrupting active use', () => {
  assert.equal(IDLE_AUTO_SYNC_DELAY_MS, 150_000);
  const t0 = 1_700_000_000_000;

  // User interacted 30 seconds ago -> do not interrupt
  assert.equal(
    shouldRunIdleAutoSync({
      now: t0 + 30_000,
      lastActivityAt: t0,
      lastSyncAt: t0 - 600_000,
    }),
    false
  );

  // User untouched for 2m 29s (149s) -> not yet
  assert.equal(
    shouldRunIdleAutoSync({
      now: t0 + 149_000,
      lastActivityAt: t0,
      lastSyncAt: t0,
    }),
    false
  );

  // User untouched for exactly 2.5 minutes (150s) and last sync was at t0 -> trigger!
  assert.equal(
    shouldRunIdleAutoSync({
      now: t0 + 150_000,
      lastActivityAt: t0,
      lastSyncAt: t0,
    }),
    true
  );

  // 30 seconds after that idle sync (still untouched) -> wait until next 2.5-min interval
  assert.equal(
    shouldRunIdleAutoSync({
      now: t0 + 180_000,
      lastActivityAt: t0,
      lastSyncAt: t0 + 150_000,
    }),
    false
  );

  // At 5 minutes untouched (2.5 minutes after previous idle sync) -> trigger again!
  assert.equal(
    shouldRunIdleAutoSync({
      now: t0 + 300_000,
      lastActivityAt: t0,
      lastSyncAt: t0 + 150_000,
    }),
    true
  );

  // User touches the screen at t0 + 290s -> timer resets, do NOT sync at t0 + 300s
  assert.equal(
    shouldRunIdleAutoSync({
      now: t0 + 300_000,
      lastActivityAt: t0 + 290_000,
      lastSyncAt: t0 + 150_000,
    }),
    false
  );
});
