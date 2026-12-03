// readImportFile decodes the file's bytes itself (see lib/importValues.js
// decodeTextBytes). On the phone the native UTF-8 text read failed for
// Excel's Windows-1252 and UTF-16 exports with "isn't plain text".
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as XLSX from 'xlsx';

import { readImportFile } from '../lib/importFile.js';
import { base64ToBytes, decodeTextBytes } from '../lib/importValues.js';

function picked(name, buf, mimeType = null) {
  return {
    name,
    mimeType,
    readBase64: async () => Buffer.from(buf).toString('base64'),
    readText: async () => { throw new Error('readText must not be used'); },
  };
}

describe('file bytes → text', () => {
  it('base64ToBytes matches Buffer for every byte value and length', () => {
    const all = Buffer.from([...Array(256).keys(), 0, 1, 2]);
    for (let n = 0; n <= all.length; n += 7) {
      const b = all.subarray(0, n);
      assert.deepEqual(Buffer.from(base64ToBytes(b.toString('base64'))), b);
    }
  });

  it('detects UTF-8, UTF-8 with BOM, UTF-16 and Windows-1252', () => {
    assert.deepEqual(decodeTextBytes(Buffer.from('Date,Note\n1,Café ₹', 'utf8')), { text: 'Date,Note\n1,Café ₹', encoding: 'utf-8' });
    assert.equal(decodeTextBytes(Buffer.from('﻿A,B', 'utf8')).text, 'A,B');
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('A\tB\n1\t2', 'utf16le')]);
    assert.deepEqual(decodeTextBytes(le), { text: 'A\tB\n1\t2', encoding: 'utf-16le' });
    assert.equal(decodeTextBytes(Buffer.from('A\tB', 'utf16le')).encoding, 'utf-16le');
    // "Café – €5" in Windows-1252.
    const ansi = Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x96, 0x20, 0x80, 0x35]);
    assert.deepEqual(decodeTextBytes(ansi), { text: 'Café – €5', encoding: 'windows-1252' });
  });
});

describe('readImportFile trusts the bytes over the name', () => {
  it('reads a Windows-1252 CSV', async () => {
    const r = await readImportFile(picked('bank.csv', Buffer.from([...Buffer.from('Date,Amount,Note\n01/11/2026,250,Caf'), 0xe9, 0x0a])));
    assert.equal(r.ok, true);
    assert.deepEqual(r.sheets[0].rawRows[1], ['01/11/2026', '250', 'Café']);
    assert.match(r.note, /Windows/);
  });

  it('reads an Excel "Unicode Text" (UTF-16, tab-separated) file', async () => {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Date\tAmount\r\n01/11/2026\t1,250.00\r\n', 'utf16le')]);
    const r = await readImportFile(picked('export.txt', buf));
    assert.equal(r.ok, true);
    assert.deepEqual(r.sheets[0].rawRows[1], ['01/11/2026', '1,250.00']);
  });

  it('opens an Excel file that was named .csv, and with no name or type', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Date', 'Amount'], ['01/11/2026', 250]]), 'Txns');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    for (const name of ['statement.csv', 'statement']) {
      const r = await readImportFile(picked(name, buf, 'text/plain'));
      assert.equal(r.ok, true, name);
      assert.equal(r.kind, 'xlsx');
      assert.equal(String(r.sheets[0].rawRows[1][1]), '250');
    }
  });

  it('reads tab-separated text that a bank named .xls', async () => {
    const r = await readImportFile(picked('statement.xls', Buffer.from('Date\tAmount\n01/11/2026\t250\n')));
    assert.equal(r.ok, true);
    assert.deepEqual(r.sheets[0].rawRows[1], ['01/11/2026', '250']);
  });

  it('turns away a PDF even when it is named .csv', async () => {
    const r = await readImportFile(picked('statement.csv', Buffer.from('%PDF-1.4 ...')));
    assert.equal(r.ok, false);
    assert.match(r.title, /PDF/);
  });

  it('a file the phone cannot open says so, with the reason', async () => {
    const r = await readImportFile({ name: 'a.csv', readBase64: async () => { throw new Error('permission denied'); } });
    assert.equal(r.ok, false);
    assert.match(r.message, /could not open this file/);
    assert.match(r.message, /permission denied/);
  });
});
