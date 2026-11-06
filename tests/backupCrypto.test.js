import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import {
  BackupCryptoError,
  decryptBackupText,
  encryptBackupText,
  fromBase64,
  isEncryptedBackup,
  passphraseProblem,
  toBase64,
} from '../lib/backupCrypto.js';

const FAST = { iterations: 2000, random: (n) => new Uint8Array(randomBytes(n)) };
const sample = JSON.stringify({ app: 'expense-tracker', schemaVersion: 9, data: { accounts: [{ label: 'HDFC ₹ ✓', accountNumber: '123456789012' }] } });

describe('base64', () => {
  it('matches the standard encoding and round-trips every length', () => {
    for (let n = 0; n < 40; n += 1) {
      const bytes = new Uint8Array(randomBytes(n));
      assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'));
      assert.deepEqual(Array.from(fromBase64(toBase64(bytes))), Array.from(bytes));
    }
  });
});

describe('passphraseProblem', () => {
  it('asks for at least eight characters', () => {
    assert.match(passphraseProblem('short'), /at least 8/);
    assert.equal(passphraseProblem('long enough!'), null);
    assert.match(passphraseProblem('        '), /spaces/);
  });
});

describe('encrypt and decrypt a backup', () => {
  it('round-trips text, including non-ASCII characters', async () => {
    const envelope = JSON.parse(await encryptBackupText(sample, 'correct horse battery', FAST));
    assert.equal(isEncryptedBackup(envelope), true);
    assert.equal(await decryptBackupText(envelope, 'correct horse battery'), sample);
  });

  it('keeps the readable backup out of the file', async () => {
    const raw = await encryptBackupText(sample, 'correct horse battery', FAST);
    assert.ok(!raw.includes('HDFC'));
    assert.ok(!raw.includes('123456789012'));
    assert.ok(raw.includes('"encrypted": true'));
  });

  it('uses a new salt and nonce every time', async () => {
    const a = JSON.parse(await encryptBackupText(sample, 'correct horse battery', FAST));
    const b = JSON.parse(await encryptBackupText(sample, 'correct horse battery', FAST));
    assert.notEqual(a.salt, b.salt);
    assert.notEqual(a.nonce, b.nonce);
    assert.notEqual(a.data, b.data);
  });

  it('rejects a wrong passphrase', async () => {
    const envelope = JSON.parse(await encryptBackupText(sample, 'correct horse battery', FAST));
    await assert.rejects(decryptBackupText(envelope, 'wrong passphrase!'), (e) => e instanceof BackupCryptoError && e.code === 'WRONG_PASSPHRASE');
  });

  it('rejects a file that was changed', async () => {
    const envelope = JSON.parse(await encryptBackupText(sample, 'correct horse battery', FAST));
    const bytes = fromBase64(envelope.data);
    bytes[5] ^= 1;
    await assert.rejects(decryptBackupText({ ...envelope, data: toBase64(bytes) }, 'correct horse battery'), /Wrong passphrase|damaged/);
  });

  it('refuses a weak passphrase and an unknown format', async () => {
    await assert.rejects(encryptBackupText(sample, 'short', FAST), (e) => e.code === 'WEAK_PASSPHRASE');
    const envelope = JSON.parse(await encryptBackupText(sample, 'correct horse battery', FAST));
    await assert.rejects(decryptBackupText({ ...envelope, format: 2 }, 'correct horse battery'), (e) => e.code === 'UNSUPPORTED');
    await assert.rejects(decryptBackupText({ ...envelope, iterations: 5 }, 'correct horse battery'), (e) => e.code === 'DAMAGED');
  });

  it('only treats real envelopes as encrypted', () => {
    assert.equal(isEncryptedBackup({ app: 'expense-tracker', schemaVersion: 9 }), false);
    assert.equal(isEncryptedBackup(null), false);
    assert.equal(isEncryptedBackup({ app: 'other', encrypted: true, data: 'x' }), false);
  });
});
