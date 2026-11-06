# App review: UI/UX and functionality

Reviewed 2026-10-17, branch `feature-native-only`.

**How this was done, and its limits.** This is a review of the code, the tests and the numbers I could measure (screen size, number of controls, accessibility labels, empty and loading states, remaining hard-coded colours, text density). I did **not** see the app running, so anything about alignment, spacing and contrast is a hypothesis to check on a phone. Items marked *(check)* need that. Priorities: **P0** protects data or blocks a feature, **P1** improves daily use, **P2** polish or later.

---

## 1. The app at a glance

| Area | What is there |
|---|---|
| Tabs | Home · Transactions · Wealth · Plan · More |
| Track | Income, Expense, Transfer, recurring rules, planned payments, budgets, goals, insurance, loans |
| Wealth | Net worth (balance sheet), Investments (log, Portfolio, Rebalance, Market mix), gold chits, EPF |
| Analyse | Reports, cash-flow forecast, activity timeline and search, account activity, data check, AI insights |
| Tools | EMI, SIP, SWP, MIS, FIRE, tax, gratuity calculators; stock market boards, price history, fundamentals |
| Data | CSV / Excel bank statement and transaction import, holdings import, JSON backup and restore, Google Drive backup, SQLite for transactions |
| Settings | Appearance (theme, font, hide amounts), accounts and data (accounts, categories, brokers, currency), AI, reminders, week and month start |

Scale: 56 screens, 70 components, about 1,240 logic tests, 8 layout feature switches in `constants.js`.

---

## 2. Cross-cutting findings

### 2.1 Information density
- The densest screens are the add-transaction form (3,571 lines), Import transactions (2,620), Settings → Advanced (2,409), Net Worth (2,361), the EMI calculator (2,232) and Loan detail (1,904).
- The add-transaction form shows everything in one scroll: amount, category, split, account, broker, instrument, gold chit, currency and FX, tags, note, voice note, repeat. Most entries need four things. **P1:** essentials first (amount, category, account, date), the rest behind "More options".
- Long helper text was cut by about 65 strings in this session. About 70 helper lines are still 70–125 characters, mostly empty-state bodies. **P2:** one-sentence rule everywhere, details behind the ⓘ sheet.

### 2.2 Consistency
- **Buttons:** about 12 files use the shared button, about 7 draw their own (fixed teal, fixed blue). **P1:** one button for everything.
- **Segmented switch:** built separately for Transactions and Wealth. **P2:** extract one component.
- **Spacing and corners:** the app has scales, but many screens use raw numbers (the transaction form alone has nine different top margins). **P2.**
- **Search:** two search UIs exist (Activity timeline and Find). **P1:** merge them (known bug 9).
- **Emoji in chrome** ("🥇 Gold chits", "🛡️") beside line icons. Fine for categories, inconsistent elsewhere. **P2.**

### 2.3 Colour
- About 215 hard-coded colours were moved to theme colours this session. About 280 values (78 distinct) remain.
- The remaining ones are mostly module-level maps (loan event colours, severity colours, chart palettes) and solid fills with white text. **P1:** token names in those maps, resolved when rendering. **P1:** a dark-mode walk-through of every screen *(check)*.

### 2.4 Accessibility *(check)*
- Many touchable controls have no accessibility label. Worst by count: **Loan detail** (29 controls, 0 labels), **EMI calculator** (8, 0), **Settings** (21, 3), **Market allocation**, **Portfolio balance**, **Import holdings**, **Receipt import**, **Stock history**, **Welcome** (all 0).
- Contrast and large-text behaviour have not been audited. **P1** for labels on the main flows, **P2** for the rest.

### 2.5 Loading, empty and error states
- Most data screens have an empty state. Screens with none by my count: Dashboard, Plan, Settings hub, Welcome, the calculators (they show inputs only, so that is fine).
- The market-data screens (Market board, Stock history, Fundamental analysis) depend on Yahoo Finance endpoints that are not an official API. They have loading and "Try again" states, but a changed or blocked endpoint would break them silently. **P1:** show "last updated" and a clear offline message. **P2:** a fallback or a note that data is delayed.
- Alerts carry a lot of interaction (Loan detail 25, Settings 26). Confirm dialogs are fine, but long explanations belong in a sheet. **P2.**

### 2.6 Code health that affects the product
- Six files over 1,900 lines make changes risky. Splitting them is a prerequisite for the layout changes above.
- There are about 60 test files, all for logic. There are **no tests of screens or flows**, and 8 layout switches have been added. **P1:** a short manual smoke checklist per release, and later a few end-to-end flows.

### 2.7 Navigation
- The More grid with Quick access is good. Known issues from `KNOWN_BUGS.md` still apply: transfer rows from the Activity timeline don't focus (1), a search jump that is hidden by the date filter fails silently (2), and several Plan stack routes can duplicate screens on cross-links (7).
- Loans are now only in More → Track → Loans. Home's loan card and other links route there. *(check Back behaviour from each entry.)*

---

## 3. Screen by screen

### Home and Transactions
**Dashboard** (671 lines)
- UI/UX: summary cards, month close, spend pace, top categories, banners (low balance, backup), customiser. Good information, but many cards compete. The hide-amounts eye is in the header.
- Function: period figures now follow the chosen month and week start. The backup banner appears after 14 days.
- Do next: **P1** a clear order (what needs attention first, then the month, then the rest); empty Planning cards have a layout bug (known bug 3).

**Transactions** (3 tabs: Income · Expense · Transfer)
- UI/UX: clean after Loans moved out. Each tab is a list with a chart and a floating +.
- Function: day-grouped list, edit, delete with undo, focus from search.
- Do next: **P1** month grouping option for long histories; **P2** swipe actions consistency.

**Transactions list and add form**
- UI/UX: compact category picker (done). Still one long scroll. See 2.1.
- Function: split, multi-currency, tags, voice note, recurring row, gold chit, minimum-balance warning, shop-rate check.
- Do next: **P1** fold advanced fields; **P2** remember the last-used account per category.

**Transfers** (1,185 lines)
- UI/UX: "Transfer money" with totals by type and a filter by account.
- Function: transfers, loan-linked rows protected from edits.
- Do next: **P2** shorten the hero text; check the loan link still reads well.

### Wealth
**Wealth** (switch: Net worth · Investments)
- UI/UX: new this week; piggy-bank icon. The two floating + buttons (one per half) need a phone check *(check)*.
- Do next: **P1** confirm the add flows on both halves.

**Net worth** (2,361 lines)
- UI/UX: hero with change, chart, allocation, liquidity, grouped lists, one Add button. Good. Biggest file; the original layout is still in the file behind a switch.
- Function: what-moved-it sheet, saved vs growth, stale-value flags, EPF folded.
- Do next: **P1** debt picture (ratio, EMI total); **P2** goals link; remove the old layout code once happy.

**Investments** (Invest overview)
- UI/UX: value and gain first, Rebalance and Market mix buttons, gold chits folded. The investment log is still day-grouped.
- Function: summary uses the same figures as Portfolio.
- Do next: **P2** month grouping for the log, if wanted.

**Portfolio** (1,156 lines)
- UI/UX: value, P&L, holdings, SWP and MIS income cards. Dense but purposeful. 22 hex colours were partly migrated.
- Function: live prices from Yahoo, refresh, hide holdings, broker cards.
- Do next: **P1** "prices updated at" visible; **P2** sort and filter holdings.

**Portfolio balance (Rebalance)** and **Market allocation**
- UI/UX: target mixes, presets, drift, hints. No accessibility labels.
- Function: informational suggestions only.
- Do next: **P2** labels; make the unit of the hints clear (amount to move, in base currency).

### Plan and tracking
**Plan** (hub, 99 lines) and **Plans** (chooser)
- UI/UX: Plan is a landing with Budgets, Goals, Recurring, AI insights; a separate chooser screen exists. Overlap with More (Recurring, Planned payments, Insurance, Loans live in More).
- Do next: **P1** decide what Plan owns (budgets, goals, recurring, planned) and move the rest out; **P2** retire the chooser.

**Budgets** (654 lines)
- UI/UX: spending limits, suggested budgets, health summary, safe/near/over states.
- Function: now follows the month and week start.
- Do next: **P1** notifications at 80% and 100% (not built); **P2** rollover.

**Goals** (687 lines)
- UI/UX: active and archived, suggested goals, emergency-fund estimate.
- Function: progress from transactions.
- Do next: **P1** show goals on Net worth; **P2** target date nudges.

**Recurring** (480 lines) and **Planned payments** (446 lines, new)
- UI/UX: lists with next dates and badges; planned items have Done and Skip.
- Function: recurring creates entries when the app opens. Planned items feed the forecast.
- Do next: **P1** reminders for due items (only a daily reminder exists); **P2** merge the two ideas in one "Upcoming" view.

**Insurance** (384 lines)
- UI/UX: policies with premium, renewal, log premium, set recurring. Form now uses the type to pick the Insurance category.
- Function: renewal status badge in More.
- Do next: **P1** renewal notification; **P2** attach the policy number and document later.

**Loans** and **Loan detail** (385 and 1,904 lines)
- UI/UX: You owe and Owed to you groups. Detail is very long with 29 controls and no accessibility labels, 25 alerts, 37 hard-coded colours.
- Function: schedule, rate changes, prepayments, EMI logging, mirror liability.
- Do next: **P1** split Loan detail into tabs (Overview, Schedule, Payments, Prepay), labels; **P1** money lent as an asset (mirror like liabilities).

**Cash flow forecast** (825 lines)
- UI/UX: horizon, "rules only / rules + typical", projected balance, overdraft warning.
- Function: includes planned payments and loans.
- Do next: **P2** tell the user how "typical" is computed.

### Analyse
**Reports** (1,024 lines)
- UI/UX: period totals, breakdowns by must/need/want, broker activity, top 10, voice report. 21 hard-coded colours left. Long footnote shortened.
- Function: follows the period filter; the 12-month trend and tax year are independent. The 12-month trend stays on calendar months even with a custom month start.
- Do next: **P1** decide whether trends follow the custom month; **P2** shareable monthly summary.

**Activity timeline** and **Find** (452 lines + pane)
- UI/UX: two search experiences. Find can't search transfers or loans (known bug 5).
- Do next: **P1** one search with filters.

**Account activity** (561 lines)
- UI/UX: opening, in, out, closing, 12-month trend. Good concept.
- Do next: **P2** per-account minimum-balance line on the chart.

**Data check** (310 lines)
- UI/UX: simple and calm. Good.
- Do next: **P2** one-tap fixes for the common issues.

**AI insights** (475 lines)
- UI/UX: off by default, sample insights, "preview data sent to AI". Good privacy stance.
- Function: depends on a provider key and network.
- Do next: **P1** known bug 6 (some insight actions go nowhere); **P2** cost note.

### Tools
**Financial tools hub** and **EMI, SIP, SWP, MIS, Gratuity, Tax, FIRE calculators**
- UI/UX: input then result. The EMI calculator is 2,232 lines with no accessibility labels. Tax is 1,648 lines.
- Function: tax slabs and caps need yearly maintenance. I can't confirm they match the current rules.
- Do next: **P0/P1** a "rules as of FY" note and an annual check for tax and gratuity; **P2** shared calculator layout so each file shrinks.

**Stock market** (hub), **Market board**, **Stock history**, **Fundamental analysis** (1,369 lines)
- UI/UX: boards, OHLC table, peers, portfolio risk. Not core to expense tracking.
- Function: unofficial data endpoints; no API key; can change without notice.
- Do next: **P1** staleness and failure states; **P2** consider putting these under "Explore" only and keeping them lightweight.

### Data in
**Import bank statement** (1,051 lines)
- UI/UX: improved picker (file card, change/remove), 6 steps, auto-detected bank.
- Function: CSV and Excel only. **PDF is not supported**, which is how most statements arrive.
- Do next: **P0/P1** PDF import (needs sample statements); **P2** remember the mapping per bank.

**Import transactions CSV** (2,620 lines, 33 controls)
- UI/UX: the biggest wizard; many explanatory lines (shortened).
- Function: value mapping, fallbacks, duplicate protection.
- Do next: **P1** split into steps as separate screens; remember mappings.

**Import holdings** (807 lines)
- UI/UX: broker pick, map, preview. No accessibility labels.
- Do next: **P2** labels and a clearer preview.

**Receipt import** (468 lines)
- Currently hidden (`SCAN_UPLOAD_ENABLED`). Leave until the other fixes land.

### Settings
**More** (grid, search, Quick access): good; **P2** pin management screen.
**Settings hub / Appearance / Accounts & data / Currency / AI / Week & month start / Alarm setting**
- UI/UX: small, focused screens; consistent. Appearance holds Hide amounts.
- Do next: **P2** group "Backup" away from "Advanced".

**Accounts** (1,335 lines)
- UI/UX: built-in groups (Cash only by default), suggestions, group created with its first account, account number, minimum balance, wording cleaned.
- Function: reconcile, opening balance, currency per account.
- Do next: **P1** credit cards as liabilities in net worth (groups are only labels today).

**Categories** (1,198 lines) and **Brokers** (791 lines)
- UI/UX: swipe to delete, colour pickers, nature of spending chips.
- Do next: **P2** hide or pin categories, as discussed.

**Settings → Advanced** (2,409 lines, 26 alerts)
- UI/UX: export, backup, Drive, restore, voice storage, demo data, reset. Too much on one page.
- Function: Drive backup is **untested on a real account**.
- Do next: **P0** verify Drive end to end; **P1** split into "Backup & restore" and "Data & reset".

**Welcome** (249 lines): single Get started button; **P2** a one-screen "what you can do" tour.

---

## 4. Functionality: what to add or fix

### P0: data and trust
1. **Verify Google Drive backup** on a device with the Google Cloud setup finished (test user, Drive API, scope, SHA-1).
2. **Encrypt backups** (optional passphrase). Backup files contain account numbers and are stored in Drive as plain JSON.
3. **App lock** (fingerprint or PIN), already queued from an earlier session; needs a native build.
4. **PDF bank statements.** This is the most common format and the main import gap.

### P1: daily use
5. **Notifications beyond the daily reminder:** bill and EMI due dates, insurance renewals, budget at 80% and 100%.
6. **Add-transaction essentials first** (see 2.1).
7. **One search** for transactions, transfers and loans.
8. **Credit cards as liabilities** and **money lent as an asset**, mirrored into net worth.
9. **Plan tab scope** and a single "Upcoming" view (recurring, planned, EMIs, renewals).
10. **Split the largest screens** (Loan detail, Advanced, Import CSV) and give them labels.

### P2: later
11. Month grouping for the investment log; hide or pin categories; shareable monthly summary; per-bank import mappings; month-aware charts.
12. Move more data (budgets, loans, accounts) to SQLite only if you need cross-table queries.
13. Reduce the 8 layout switches in `constants.js` to the ones you still want.

---

## 5. Suggested order of work
1. Verify Drive backup; decide on backup encryption.
2. Add-transaction form: essentials first.
3. Notifications for due dates and budgets.
4. One search.
5. Loan detail split and accessibility labels on the main flows.
6. Colour map clean-up and a dark-mode walk-through.
7. PDF statement import (needs sample files from you).
8. App lock.

Each step is small enough to build and check on a phone before the next.
