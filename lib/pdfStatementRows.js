// ----------------------------------------------------------------------------
// pdfStatementRows — turn the text of a bank-statement PDF into table rows.
//
// The rows have the same shape as a CSV read by parseCSVRaw (an array of
// arrays of strings), so the existing column-mapping, preview and import
// steps work unchanged.
//
// Statements differ a lot between banks, so this reads them by pattern, not by
// bank layout:
//   * a transaction line starts with a date (12/03/2026, 12-03-26, 12 Mar 2026)
//   * it ends with one or two amounts: the transaction and, usually, the
//     running balance
//   * text lines in between belong to the previous transaction (long narrations)
//
// A PDF has no "debit" and "credit" columns once its text is extracted, so the
// direction comes from the running balance: if the balance went down by the
// amount it was a debit, if it went up it was a credit. Without a balance it
// falls back to Cr/Dr markers, then to words like "salary" or "refund".
// `stats.guessed` counts the rows decided by that last, weaker step.
// ----------------------------------------------------------------------------

export const PDF_HEADER = ['Date', 'Description', 'Debit', 'Credit', 'Balance'];

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';
const DATE_RE = new RegExp(
  `^(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2}[ -](?:${MONTHS})[a-z]*[ -,]*\\d{2,4})(?=\\s|$)`,
  'i',
);
const AMOUNT_RE = /^\(?-?[\d,]*\d\.\d{2}\)?(?:\s?(?:cr|dr))?$/i;

const CREDIT_WORDS = /\b(salary|credit|refund|interest|deposit|cashback|reversal|received|neft cr|imps cr|upi cr)\b|\bby (transfer|clg|cash)\b/i;
const DEBIT_WORDS = /\b(debit|withdrawal|atm|pos|charges?|fee|purchase|emi|paid|sent|neft dr|imps dr|upi dr)\b|\bto (transfer|self)\b/i;
const NOISE = /^(page\s+\d|statement\b|opening balance|closing balance|total\b|date\b.*(narration|description|particulars)|account (no|number|statement)|branch\b|ifsc|customer|generated|this is a computer)/i;

function toNumber(token) {
  const negative = /^\(|^-/.test(token);
  const n = Number(token.replace(/[^\d.]/g, ''));
  return negative ? -n : n;
}

function markerOf(token) {
  const m = /(cr|dr)$/i.exec(token.trim());
  return m ? m[1].toLowerCase() : null;
}

// Split "narration text 1,200.00 54,300.50 Cr" into text and trailing amounts.
function splitTrailingAmounts(line) {
  const parts = line.trim().split(/\s+/);
  const amounts = [];
  // A "Cr"/"Dr" can be its own token after the number.
  let end = parts.length;
  while (end > 0 && amounts.length < 3) {
    let token = parts[end - 1];
    let skip = 1;
    if (/^(cr|dr)$/i.test(token) && end >= 2) {
      token = `${parts[end - 2]} ${token}`;
      skip = 2;
    }
    if (!AMOUNT_RE.test(token)) break;
    amounts.unshift(token);
    end -= skip;
  }
  return { text: parts.slice(0, end).join(' '), amounts };
}

function money(n) {
  return Math.abs(n).toFixed(2);
}

/**
 * @param {string} text  text extracted from the PDF
 * @returns {{ rawRows: string[][], stats: { rows: number, guessed: number } }}
 */
export function pdfTextToRawRows(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const entries = []; // { date, desc, amount, balance, marker }
  let openingBalance = null;
  let last = null;

  for (const line of lines) {
    const dm = DATE_RE.exec(line);
    if (!dm) {
      if (/^opening balance/i.test(line)) {
        const { amounts } = splitTrailingAmounts(line);
        if (amounts.length) openingBalance = Math.abs(toNumber(amounts[amounts.length - 1]));
        continue;
      }
      // A narration that wrapped onto the next line.
      if (last && !NOISE.test(line)) {
        const { text: t, amounts } = splitTrailingAmounts(line);
        if (amounts.length === 0 && last.desc.length < 160) last.desc = `${last.desc} ${t}`.trim();
      }
      continue;
    }

    let rest = line.slice(dm[0].length).trim();
    // Some banks print a second (value) date straight after the first.
    const vd = DATE_RE.exec(rest);
    if (vd) rest = rest.slice(vd[0].length).trim();

    const { text: desc, amounts } = splitTrailingAmounts(rest);
    if (amounts.length === 0) {
      // A date with no amount: start of a multi-line row, amounts follow later.
      last = { date: dm[1], desc: desc, amount: null, balance: null, marker: null, pending: true };
      entries.push(last);
      continue;
    }
    let amount;
    let balance = null;
    let marker = null;
    if (amounts.length === 1) {
      amount = amounts[0];
    } else if (amounts.length === 2) {
      [amount, balance] = amounts;
    } else {
      // debit, credit, balance: one of the first two is zero or blank
      const [a, b, bal] = amounts;
      amount = toNumber(a) !== 0 ? a : b;
      balance = bal;
    }
    marker = markerOf(amount);
    const row = { date: dm[1], desc, amount: Math.abs(toNumber(amount)), balance: balance == null ? null : Math.abs(toNumber(balance)), marker };
    if (last && last.pending) {
      Object.assign(last, row, { desc: `${last.desc} ${desc}`.trim(), pending: false });
    } else {
      last = row;
      entries.push(row);
    }
  }

  // Direction of each row.
  let prevBalance = openingBalance;
  let guessed = 0;
  const rows = [];
  for (const e of entries) {
    if (e.amount == null || e.pending) continue;
    let direction = null;
    if (prevBalance != null && e.balance != null) {
      if (Math.abs(prevBalance - e.amount - e.balance) < 0.011) direction = 'debit';
      else if (Math.abs(prevBalance + e.amount - e.balance) < 0.011) direction = 'credit';
    }
    if (!direction && e.marker) direction = e.marker === 'cr' ? 'credit' : 'debit';
    if (!direction) {
      guessed += 1;
      if (CREDIT_WORDS.test(e.desc) && !DEBIT_WORDS.test(e.desc)) direction = 'credit';
      else direction = 'debit';
    }
    if (e.balance != null) prevBalance = e.balance;
    rows.push([
      e.date,
      e.desc,
      direction === 'debit' ? money(e.amount) : '',
      direction === 'credit' ? money(e.amount) : '',
      e.balance == null ? '' : money(e.balance),
    ]);
  }

  return { rawRows: rows.length ? [PDF_HEADER, ...rows] : [], stats: { rows: rows.length, guessed } };
}
