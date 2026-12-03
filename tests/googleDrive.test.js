import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  backupFileName,
  deleteAllBackups,
  deleteBackup,
  downloadBackup,
  grantedScopes,
  listBackups,
  pruneBackups,
  uploadBackup,
} from '../lib/googleDrive.js';
import { isBackupDue } from '../lib/driveBackupPrefs.js';

// A fake fetch that records calls and answers from a queue of responses.
function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected request: ${url}`);
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
      text: async () => (typeof next.body === 'string' ? next.body : JSON.stringify(next.body)),
    };
  };
  fn.calls = calls;
  return fn;
}

const tokens = () => {
  const asked = [];
  const getToken = async (force) => {
    asked.push(force);
    return force ? 'fresh' : 'old';
  };
  getToken.asked = asked;
  return getToken;
};

describe('googleDrive', () => {
  it('lists only backup files from the app data folder', async () => {
    const f = fakeFetch([{ status: 200, body: { files: [
      { id: '1', name: 'finance-backup-20260101-000000.json' },
      { id: '2', name: 'something-else.txt' },
    ] } }]);
    const files = await listBackups(tokens(), f);
    assert.deepEqual(files.map((x) => x.id), ['1']);
    assert.match(f.calls[0].url, /spaces=appDataFolder/);
    assert.equal(f.calls[0].init.headers.Authorization, 'Bearer old');
  });

  it('retries once with a refreshed token after a 401', async () => {
    const getToken = tokens();
    const f = fakeFetch([{ status: 401, body: {} }, { status: 200, body: { files: [] } }]);
    await listBackups(getToken, f);
    assert.deepEqual(getToken.asked, [false, true]);
    assert.equal(f.calls[1].init.headers.Authorization, 'Bearer fresh');
  });

  it('gives a clear error when Drive refuses and when the token stays invalid', async () => {
    await assert.rejects(
      listBackups(tokens(), fakeFetch([{ status: 401, body: {} }, { status: 401, body: {} }])),
      /sign-in expired/i,
    );
    await assert.rejects(
      listBackups(tokens(), fakeFetch([{ status: 403, body: { error: { message: 'Drive API has not been used in project' } } }])),
      /not enabled/i,
    );
  });

  it('uploads a multipart file into appDataFolder', async () => {
    const f = fakeFetch([{ status: 200, body: { id: 'new', name: 'n.json' } }]);
    const out = await uploadBackup(tokens(), { name: 'n.json', json: '{"a":1}' }, f);
    assert.equal(out.id, 'new');
    const { url, init } = f.calls[0];
    assert.match(url, /uploadType=multipart/);
    assert.equal(init.method, 'POST');
    assert.match(init.headers['Content-Type'], /^multipart\/related; boundary=/);
    assert.match(init.body, /"parents":\["appDataFolder"\]/);
    assert.match(init.body, /\{"a":1\}/);
  });

  it('downloads a backup as text', async () => {
    const f = fakeFetch([{ status: 200, body: '{"app":"expense-tracker"}' }]);
    assert.equal(await downloadBackup(tokens(), 'abc', f), '{"app":"expense-tracker"}');
    assert.match(f.calls[0].url, /files\/abc\?alt=media/);
  });

  it('prunes everything beyond the newest N and never throws', async () => {
    const files = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: `finance-backup-${id}.json` }));
    const f = fakeFetch([
      { status: 200, body: { files } },
      { status: 204, body: {} },
      { status: 204, body: {} },
    ]);
    await pruneBackups(tokens(), 2, f);
    const deletes = f.calls.filter((c) => c.init.method === 'DELETE').map((c) => c.url.split('/').pop());
    assert.deepEqual(deletes, ['c', 'd']);
    await pruneBackups(tokens(), 2, fakeFetch([{ status: 500, body: {} }]));
  });

  it('deletes one file', async () => {
    const f = fakeFetch([{ status: 204, body: {} }]);
    await deleteBackup(tokens(), 'z', f);
    assert.equal(f.calls[0].init.method, 'DELETE');
  });

  it('deletes every backup file and reports the count', async () => {
    const f = fakeFetch([
      { status: 200, body: { files: [
        { id: 'a', name: 'finance-backup-20260101-000000.json' },
        { id: 'b', name: 'finance-backup-20260102-000000.json' },
      ] } },
      { status: 204, body: {} },
      { status: 204, body: {} },
    ]);
    assert.equal(await deleteAllBackups(tokens(), f), 2);
    assert.deepEqual(
      f.calls.slice(1).map((c) => [c.init.method, c.url.split('/files/')[1]]),
      [['DELETE', 'a'], ['DELETE', 'b']],
    );
  });

  it('names files so they sort by time', () => {
    assert.equal(backupFileName(new Date(2026, 0, 2, 3, 4, 5)), 'finance-backup-20260102-030405.json');
  });
});

describe('grantedScopes', () => {
  it('lists the scopes Google reports for the token', async () => {
    const f = fakeFetch([{ status: 200, body: { scope: 'openid https://www.googleapis.com/auth/drive.appdata email' } }]);
    assert.deepEqual(await grantedScopes('tok', f), ['openid', 'https://www.googleapis.com/auth/drive.appdata', 'email']);
    assert.match(f.calls[0].url, /tokeninfo\?access_token=tok/);
  });
  it('returns null when Google cannot say', async () => {
    assert.equal(await grantedScopes('tok', fakeFetch([{ status: 400, body: {} }])), null);
    assert.equal(await grantedScopes('tok', async () => { throw new Error('offline'); }), null);
  });
});

describe('403 messages', () => {
  const fail = (message) => listBackups(tokens(), fakeFetch([{ status: 403, body: { error: { message } } }]));

  it('names a missing scope so the user can fix it', async () => {
    await assert.rejects(fail('Insufficient Permission: Request had insufficient authentication scopes.'), /permission was not granted/i);
  });

  it('names a disabled API', async () => {
    await assert.rejects(fail('Google Drive API has not been used in project 123 before or it is disabled.'), /not enabled/i);
  });

  it("shows Google's own reason for anything else", async () => {
    await assert.rejects(fail('The user does not have sufficient rights'), /refused access: The user does not have sufficient rights/);
  });
});

describe('isBackupDue', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = new Date('2026-06-10T12:00:00Z');
  const at = (ms) => new Date(now.getTime() - ms).toISOString();

  it('is never due when off, always due when never backed up', () => {
    assert.equal(isBackupDue({ enabled: false, frequency: 'daily', lastDriveBackupAt: null }, now), false);
    assert.equal(isBackupDue({ enabled: true, frequency: 'daily', lastDriveBackupAt: null }, now), true);
  });

  it('follows the chosen frequency', () => {
    const base = { enabled: true };
    assert.equal(isBackupDue({ ...base, frequency: 'daily', lastDriveBackupAt: at(2 * 60 * 60 * 1000) }, now), false);
    assert.equal(isBackupDue({ ...base, frequency: 'daily', lastDriveBackupAt: at(day + 1000) }, now), true);
    assert.equal(isBackupDue({ ...base, frequency: 'weekly', lastDriveBackupAt: at(3 * day) }, now), false);
    assert.equal(isBackupDue({ ...base, frequency: 'weekly', lastDriveBackupAt: at(7 * day) }, now), true);
  });

  it('treats a last backup in the future (bad clock) as due', () => {
    assert.equal(isBackupDue({ enabled: true, frequency: 'weekly', lastDriveBackupAt: at(-3 * day) }, now), true);
  });
});
