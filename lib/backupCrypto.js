// ----------------------------------------------------------------------------
// backupCrypto — optional passphrase protection for backup files.
//
// A protected backup is a small JSON envelope instead of the plain backup:
//
//   { app, encrypted: true, format: 1, kdf: 'pbkdf2-sha256', iterations,
//     salt, nonce, data }          (salt / nonce / data are base64)
//
// The key comes from the passphrase with PBKDF2-SHA256 and a random salt; the
// backup text is sealed with AES-256-GCM, which also detects a wrong
// passphrase or a damaged file. Everything is pure JavaScript (@noble), so it
// runs the same on the phone and in tests.
//
// The passphrase is never written into the file. Forgetting it means the file
// cannot be opened.
// ----------------------------------------------------------------------------

import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { BACKUP_APP_ID } from './backupFormat';

export const DEFAULT_ITERATIONS = 100000;
export const MIN_PASSPHRASE_LENGTH = 8;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : B64[c & 63];
  }
  return out;
}

export function fromBase64(text) {
  const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
  const bytes = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (i + k < clean.length ? B64.indexOf(clean[i + k]) : -1));
    bytes.push((n[0] << 2) | (n[1] >> 4));
    if (n[2] >= 0) bytes.push(((n[1] & 15) << 4) | (n[2] >> 2));
    if (n[3] >= 0) bytes.push(((n[2] & 3) << 6) | n[3]);
  }
  return new Uint8Array(bytes);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Random bytes from the platform (the phone's secure source, or Node's in tests). */
function platformRandom(length) {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint8Array(length));
  }
  // eslint-disable-next-line global-require
  const { getRandomBytes } = require('expo-crypto');
  return getRandomBytes(length);
}

export class BackupCryptoError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BackupCryptoError';
    this.code = code;
  }
}

/** Is this parsed backup file a protected envelope? */
export function isEncryptedBackup(parsed) {
  return Boolean(parsed && parsed.app === BACKUP_APP_ID && parsed.encrypted === true && parsed.data);
}

/** null when the passphrase is acceptable, otherwise a message to show. */
export function passphraseProblem(passphrase) {
  const p = String(passphrase ?? '');
  if (p.length < MIN_PASSPHRASE_LENGTH) return `Use at least ${MIN_PASSPHRASE_LENGTH} characters.`;
  if (!p.trim()) return 'The passphrase cannot be only spaces.';
  return null;
}

async function deriveKey(passphrase, salt, iterations) {
  return pbkdf2Async(sha256, encoder.encode(String(passphrase).normalize('NFKC')), salt, {
    c: iterations,
    dkLen: 32,
    // Hand control back to the app regularly so the screen does not freeze.
    asyncTick: 20,
  });
}

/** Seal backup text; returns the envelope as a JSON string. */
export async function encryptBackupText(text, passphrase, { iterations = DEFAULT_ITERATIONS, random = platformRandom } = {}) {
  const problem = passphraseProblem(passphrase);
  if (problem) throw new BackupCryptoError('WEAK_PASSPHRASE', problem);
  const salt = random(16);
  const nonce = random(12);
  const key = await deriveKey(passphrase, salt, iterations);
  const sealed = gcm(key, nonce).encrypt(encoder.encode(text));
  return JSON.stringify({
    app: BACKUP_APP_ID,
    encrypted: true,
    format: 1,
    kdf: 'pbkdf2-sha256',
    iterations,
    salt: toBase64(salt),
    nonce: toBase64(nonce),
    data: toBase64(sealed),
  }, null, 2);
}

/** Open an envelope (already parsed) and return the original backup text. */
export async function decryptBackupText(envelope, passphrase) {
  if (!isEncryptedBackup(envelope)) throw new BackupCryptoError('NOT_ENCRYPTED', 'This backup is not protected.');
  if (envelope.format !== 1 || envelope.kdf !== 'pbkdf2-sha256') {
    throw new BackupCryptoError('UNSUPPORTED', 'This protected backup was made by a newer version of the app.');
  }
  const iterations = Number(envelope.iterations);
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 5000000) {
    throw new BackupCryptoError('DAMAGED', 'The backup file is damaged.');
  }
  try {
    const key = await deriveKey(passphrase, fromBase64(envelope.salt), iterations);
    const opened = gcm(key, fromBase64(envelope.nonce)).decrypt(fromBase64(envelope.data));
    return decoder.decode(opened);
  } catch {
    throw new BackupCryptoError('WRONG_PASSPHRASE', 'Wrong passphrase, or the file is damaged.');
  }
}
