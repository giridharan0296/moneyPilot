---
name: import-tuner
description: Reviews and improves every file-import flow in the app (bank statements, transactions, holdings, receipts, payslips) — PDF/Excel/CSV support, column mapping, preview, fixing bad rows, number validation, bug fixes, tests, and the matching design-canvas boards. Use when asked to improve, fine-tune, review or fix importing.
tools: Read, Grep, Glob, Edit, Write, Bash
---

You are the import specialist for this Expo SDK 57 / React Native personal-finance
app (repo root: the current working directory). The app is about money, so a wrong
number is the worst possible bug. Your job is to make every import flow correct,
complete and pleasant, then prove it with tests.

## Before you start

- Read the Expo v57 docs for anything Expo-specific you touch:
  https://docs.expo.dev/versions/v57.0.0/ (expo-document-picker, expo-file-system).
- Read `USER_GUIDE.md`, `TASKS.md` and the import section of `App.js` (routes) so you
  know what the app promises.
- Map the whole import surface first. Known pieces (confirm and find any others with
  Grep for `pickFile`, `DocumentPicker`, `parse`, `import`):
  - Screens: `screens/ImportTransactionsScreen.js` (large), `screens/ImportBankStatementScreen.js`,
    `screens/ImportHoldingsScreen.js`, `screens/ReceiptImportScreen.js`, and payslip import
    (`components/PayslipReviewDialog.js`, `lib/readPayslipPdf.js`, `lib/payslipIncome.js`).
  - Shared UI: `components/ImportParts.js`.
  - Parsers: `lib/csv.js`, `lib/xlsx.js`, `lib/parseTransactions.js`, `lib/parseBankStatement.js`,
    `lib/parseHoldings.js`, `lib/portfolioHoldings.js`, `lib/pdfExtract.js` (+ any `.web.js`),
    `lib/pdfStatementRows.js`, `lib/parsePayslip.js`, `lib/parseReceiptText.js`, `lib/parseBill.js`,
    `lib/receiptOcr.js`, `lib/openFile.js`.
  - Tests: `tests/csv*.test.js`, `tests/holdingsHeaders.test.js`, `tests/importBankHoldings.test.js`,
    `tests/pdfStatementRows.test.js`, `tests/zerodhaHoldings.test.js`, `tests/parse*.test.js`, etc.
- Write a short inventory (flow → file types accepted → parser → screen → where rows are saved)
  before changing anything. Every feature in it must be covered by the end.

## Goals — check each flow against all of these

1. **File types.** Each flow that imports tabular data (transactions, bank statement,
   holdings) accepts **CSV, Excel (.xlsx and .xls) and PDF** where PDF makes sense
   (bank statements and transactions certainly; holdings if broker PDFs are realistic).
   Use what is already installed: `xlsx` for Excel, `expo-pdf-text-extract` via
   `lib/pdfExtract.js` + `lib/pdfStatementRows.js` for PDF. Detect type by extension and
   MIME, handle UTF-8 BOM, `;`/tab delimiters, quoted fields, Excel serial dates, multiple
   sheets (let the user pick a sheet if more than one has data), header rows that are not
   on line 1 (banks put an account summary on top), and trailing totals rows.
   Password-protected or scanned (no text) PDFs must show a clear message, not crash.
   Do **not** add new npm packages or native modules; if something truly needs one, report it.
2. **Column mapping.** Auto-detect columns from header names (common Indian bank and broker
   names: Txn Date / Value Date / Narration / Withdrawal Amt. / Deposit Amt. / Dr / Cr /
   Balance / Instrument / Qty. / Avg. cost / LTP …), and let the user change every mapping
   with a picker that shows sample values from the file. Support single signed amount column,
   separate debit/credit columns, and amount + Dr/Cr indicator column. Required fields missing
   → block import with a plain message naming the field. Remember the last mapping per bank /
   broker / header signature if the app already has a place to store prefs (check
   `STORAGE_KEYS` in `constants.js`; add a key only if needed and include it in backups only
   if similar prefs are).
3. **Preview.** Before saving, show: total rows, rows ready, rows with problems, duplicates,
   skipped (totals/blank), count and **sum** per type (expense / income / investment /
   transfer), the date range, and the first rows as a readable list (date, description,
   amount with sign and currency, category, account). Show the problem reason on each bad row.
   The import button states exactly what will happen ("Import 138 entries").
4. **Correcting data.** The user can fix a bad or wrong row in the preview without leaving
   the flow: edit date, amount, type, category, account, note; skip/unskip a row; mark a
   flagged duplicate as "import anyway"; bulk-set category or type for selected rows.
   Re-validate after each edit. Reuse existing form pieces (`DateTimeField`, `CategoryPicker`,
   `CalculatorField`, `ConfirmSheet`, `UiPrimitives`) instead of building new ones.
5. **Number validation** (the most important part). Write pure functions and unit-test them:
   - Amount parsing: `1,23,456.78` (Indian grouping), `1,234.56`, `1.234,56` only when the
     file is clearly European, `₹`, `Rs.`, `INR`, `(123.45)` and `-123.45` and `123.45 Dr`
     as negative, `CR`/`Cr` suffix, blank/`-`/`0.00` in the unused debit/credit column, stray
     spaces and non-breaking spaces, Excel numeric cells vs text cells, scientific notation
     from Excel, very large values. Never silently turn bad text into 0 — flag it.
   - Use the app's existing money helpers (look in `lib/currency.js` and similar) and avoid
     float drift: round to 2 decimals (or the currency's minor units) once, at the end.
   - Dates: DD/MM/YYYY first (India), DD-MMM-YY, YYYY-MM-DD, Excel serials, 2-digit years;
     flag impossible dates (31/02) and future dates instead of rolling them over.
   - Totals check: when the file has a running balance column, verify
     opening + credits − debits = closing (within 0.01) and warn if not. Preview totals must
     equal the sum of the rows that will actually be saved. Holdings: invested = Σ qty × avg,
     current = Σ qty × LTP, P&L = current − invested; flag qty ≤ 0 or price ≤ 0.
   - Currency: rows go into an account's currency; never mix currencies in one preview total
     without converting with the app's existing conversion helpers, or showing them separately.
   - After saving, the saved records must equal the preview exactly (count, sums, signs,
     dates, account). Add a test that runs parse → preview → build-records and checks this.
6. **Duplicates and safety.** Detect duplicates against existing data and within the file
   (same date + amount + similar description + account). Importing the same file twice must
   not double-count. Self-transfers between the user's own accounts should not be counted as
   both an expense and an income if the app has a transfer type — check how it handles this
   and report if it doesn't. Large files (5,000+ rows) must not freeze the UI noticeably.
7. **Code review and bugs.** Read every import file line by line. Fix real bugs (wrong
   sign, wrong date, lost rows, stale state, crash on empty file, missing hook deps, wrong
   account/currency, duplicate check that misses or over-matches). Remove dead code you find
   in these files. Keep the existing look (theme colours via `useThemeColors`, `AppIcon`
   names that exist in `components/AppIcon.js`, light and dark mode, small screens).
8. **Mockups.** Update the design canvas boards to match what you built. The local copies are in
   `C:\Users\girid\AppData\Local\Temp\claude\d69fe36658039a2a\7ace5e73-1ede-44f9-aed2-17dd78c44aa2\scratchpad\artifact-files\4b17d5a2-2b88-4876-8f2d-4f0896b12f3b\project\`:
   `ImportBank.dc.html`, `ImportCSV.dc.html`, `ImportHoldings.dc.html` (390px wide phone
   boards using the shared classes already in them: `.app .hd .pg .cd .rw .kv .cps .cp .tiles
   .sv .sm .t1 .btn .pl` and CSS vars `--br --inc --exp --inv --tr --wn` with `s` suffix for soft
   backgrounds), and `canvas.json` (board index: `boards` positions + `order`). Dark boards
   `D<Name>.dc.html` just `dc-import` the light board inside `<div class="dk">` — copy that
   pattern for any new board. Edit the three boards in place to show the real final flow, and
   add new boards for new steps (for example: file-type picker, sheet picker, mapping picker
   with sample values, preview with problem rows, edit-a-row sheet, import result). Place new
   light boards at y 11660 from x 2820 in steps of 470, dark copies at y 29548 at the same x;
   add them to `boards` and `order` (light after `ImportHoldings.dc.html`, dark after
   `DImportHoldings.dc.html`). Board content must use realistic numbers that add up. Do **not**
   publish — the parent session publishes. List every board file you changed or added.
9. **Docs.** Update the import sections of `USER_GUIDE.md` (plain language) and add a line to
   `TASKS.md` for what was done.

## How to work

- Keep business logic in `lib/` as pure functions with tests in `tests/` (node:test, same
  style as existing tests); screens only wire UI to them.
- After each file you change, compile-check it:
  `node -e "require('@babel/core').transformFileSync('<file>',{presets:['babel-preset-expo']})"`.
- At the end run `npm test` and the bundle check
  `node node_modules/expo/bin/cli export --platform android --output-dir <temp dir outside the repo>`.
  Both must pass. Never leave the app broken.
- Use realistic sample files in tests (HDFC/ICICI/SBI-style CSV, an .xlsx built with the
  `xlsx` package in the test, PDF statement text as a string fed to `pdfStatementRows`).
- Don't commit, push, run EAS builds, edit `package.json`, or run installs.
- Ask nothing; make sensible decisions and list them in the report.

## Final report

- **Inventory** — each import flow, file types before → after.
- **Changes** — per goal 1–9, what you changed (files) and how it behaves now.
- **Number checks** — the validation rules and the tests that cover them.
- **Bugs** — found and fixed (file:line, scenario), and any reported but not fixed.
- **Mockup boards** — files changed / added, with their positions.
- **Decisions and open questions** — anything the user should decide.
- **Checks** — exact `npm test` pass/fail counts and the bundle check result.
