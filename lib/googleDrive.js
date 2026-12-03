// ----------------------------------------------------------------------------
// googleDrive — the few Drive calls the backup feature needs.
//
// Everything lives in the hidden "appDataFolder": a per-app area of the user's
// Drive that only this app can read, and that does not show up in the Drive
// file list. The only scope required is drive.appdata.
//
// `getToken(forceRefresh)` supplies an OAuth access token. A 401 triggers one
// retry with a refreshed token, since access tokens expire after an hour.
// ----------------------------------------------------------------------------

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const BACKUP_PREFIX = 'finance-backup-';
const KEEP_BACKUPS = 10;

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

class DriveError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'DriveError';
    this.status = status;
  }
}

async function authorized(getToken, doFetch) {
  let res = await doFetch(await getToken(false));
  if (res.status === 401) res = await doFetch(await getToken(true));
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.error?.message ?? ''; } catch { /* body not JSON */ }
    throw new DriveError(driveMessage(res.status, detail), res.status);
  }
  return res;
}

function driveMessage(status, detail) {
  if (status === 401) return 'Google sign-in expired. Sign in again.';
  if (status === 403) {
    if (/not.*enabled|has not been used|disabled/i.test(detail)) {
      return 'Google Drive API is not enabled for this app.';
    }
    if (/insufficient|scope/i.test(detail)) {
      return 'Google Drive permission was not granted. Disconnect, connect again and keep the Google Drive option ticked.';
    }
    // Show Google's own reason so the real cause is visible.
    return `Google Drive refused access${detail ? `: ${detail}` : '. Check the Drive permission.'}`;
  }
  if (status === 404) return 'That backup is no longer in Drive.';
  if (status === 429) return 'Google Drive is busy. Try again in a minute.';
  return `Google Drive error (${status})${detail ? `: ${detail}` : ''}`;
}

/**
 * Which permissions does this access token really carry? Asks Google, so the
 * answer is what Drive will enforce, not what the app hoped for. Returns the
 * scope strings, or null when Google could not say.
 */
export async function grantedScopes(accessToken, doFetch = fetch) {
  try {
    const res = await doFetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
    if (!res.ok) return null;
    const body = await res.json();
    return String(body?.scope ?? '').split(/\s+/).filter(Boolean);
  } catch {
    return null;
  }
}

/** Backups newest first: [{ id, name, modifiedTime, size }]. */
export async function listBackups(getToken, doFetch = fetch) {
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    fields: 'files(id,name,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    q: `name contains '${BACKUP_PREFIX}'`,
  });
  const res = await authorized(getToken, (token) => doFetch(`${API}/files?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  }));
  const body = await res.json();
  return (body.files ?? []).filter((f) => String(f.name).startsWith(BACKUP_PREFIX));
}

/** Uploads a new backup file and returns its metadata. */
export async function uploadBackup(getToken, { name, json }, doFetch = fetch) {
  const boundary = `backup${Date.now().toString(16)}`;
  const metadata = { name, parents: ['appDataFolder'], mimeType: 'application/json' };
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    json,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const res = await authorized(getToken, (token) => doFetch(`${UPLOAD}?uploadType=multipart&fields=id,name,modifiedTime,size`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  }));
  return res.json();
}

/** The backup's JSON text. */
export async function downloadBackup(getToken, fileId, doFetch = fetch) {
  const res = await authorized(getToken, (token) => doFetch(`${API}/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  }));
  return res.text();
}

export async function deleteBackup(getToken, fileId, doFetch = fetch) {
  await authorized(getToken, (token) => doFetch(`${API}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }));
}

/** Delete every backup this app has in Drive. Returns how many were removed. */
export async function deleteAllBackups(getToken, doFetch = fetch) {
  const files = await listBackups(getToken, doFetch);
  for (const file of files) {
    await deleteBackup(getToken, file.id, doFetch);
  }
  return files.length;
}

/** Delete everything beyond the newest `keep` backups. Never throws. */
export async function pruneBackups(getToken, keep = KEEP_BACKUPS, doFetch = fetch) {
  try {
    const files = await listBackups(getToken, doFetch);
    for (const file of files.slice(keep)) {
      await deleteBackup(getToken, file.id, doFetch);
    }
  } catch (e) {
    console.warn('Drive backup cleanup failed:', e);
  }
}

export function backupFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${BACKUP_PREFIX}${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.json`;
}
