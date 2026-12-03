// ----------------------------------------------------------------------------
// importFile.js — read a picked file (lib/openFile.js#pickFile) into raw
// grids, whatever its type: CSV / TSV / semicolon text or Excel .xlsx / .xls.
// PDFs are not imported: they are turned away with a plain message. Every
// importer calls this, so they all accept the same files and messages.
//
//   readImportFile(picked)
//     → { ok: true, kind, sheets: [{ name, rawRows }], warnings, note }
//     | { ok: false, title, message }
// ----------------------------------------------------------------------------

import { csvWarnings, parseCSVRaw } from './csv';
import { parseXLSXRaw } from './xlsx';
import { base64ToBytes, decodeTextBytes, describeSpreadsheetError, detectFileKind, sniffBase64 } from './importValues';

export const IMPORT_MIME_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/tab-separated-values',
  'application/csv',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  '*/*',
];

const ENCODING_NAMES = { 'utf-16le': 'UTF-16', 'utf-16be': 'UTF-16', 'windows-1252': 'Windows (ANSI)' };
const DELIMITER_NAMES = { ';': 'semicolon-separated', '\t': 'tab-separated', '|': 'pipe-separated' };

const PDF_REFUSED = {
  ok: false,
  title: "PDF files can't be imported",
  message: 'Download the statement from your bank or broker as CSV or Excel, then import that file.',
};

export async function readImportFile(picked) {
  const named = detectFileKind(picked);
  if (named === 'pdf') return PDF_REFUSED;
  let step = 'open';
  try {
    // Read the bytes once and trust them over the name: banks send Excel
    // files named ".csv", text named ".xls", and Android often reports no
    // useful type at all.
    const base64 = await picked.readBase64();
    step = 'read';
    const sniff = sniffBase64(base64);
    if (sniff === 'pdf') return PDF_REFUSED;
    if (sniff === 'zip' || sniff === 'ole' || ((named === 'xlsx' || named === 'xls') && sniff === 'html')) {
      let parsed;
      try {
        parsed = parseXLSXRaw(base64);
      } catch (e) {
        return { ok: false, title: 'Could not open this file', message: describeSpreadsheetError(e) };
      }
      const sheets = parsed.sheets.filter((sh) => sh.rawRows.some((r) => r.some((c) => String(c ?? '').trim())));
      if (sheets.length === 0) return { ok: false, title: 'Empty file', message: 'No readable rows found in this file.' };
      return { ok: true, kind: sniff === 'ole' ? 'xls' : 'xlsx', sheets, warnings: [], note: null };
    }
    const { text, encoding } = decodeTextBytes(base64ToBytes(base64));
    const diag = {};
    const rawRows = parseCSVRaw(text, diag);
    if (!rawRows.some((r) => r.some((c) => String(c ?? '').trim()))) {
      return { ok: false, title: 'Empty file', message: 'No readable rows found in this file.' };
    }
    const notes = [];
    if (DELIMITER_NAMES[diag.delimiter]) notes.push(`Read as ${DELIMITER_NAMES[diag.delimiter]} text`);
    if (encoding !== 'utf-8') notes.push(`${ENCODING_NAMES[encoding]} text`);
    return {
      ok: true,
      kind: 'csv',
      sheets: [{ name: 'Sheet1', rawRows }],
      warnings: csvWarnings(diag),
      note: notes.length ? notes.join(' · ') : null,
    };
  } catch (e) {
    const detail = e?.message ? `\n\nDetails: ${e.message}` : '';
    return {
      ok: false,
      title: 'Could not read the file',
      message: step === 'open'
        ? `The app could not open this file. Pick it again; if it is in Google Drive or a chat app, save it to the phone first.${detail}`
        : `This file could not be read as CSV or Excel. Save it again as CSV or .xlsx and import that.${detail}`,
    };
  }
}
