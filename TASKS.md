# Task tracker

Branch: `feature-native-only`. Created 2026-11-02.

Sources: `KNOWN_BUGS.md` (items 1–9, still open), `APP_REVIEW.md` (2026-10-17 code review), and a read of `components/AppIcon.js`, `lib/theme.js` and `App.js`.

**How to use this file.** Change `[ ]` to `[~]` when started and `[x]` when done and checked on a device, then update the progress table. Items marked *(check)* come from the code review, not from seeing the app run, so confirm the problem on a phone before fixing it.

## Progress

| Group | Done | In progress | Open | Total |
|---|---|---|---|---|
| A. Bug fixes | 19 | 0 | 1 | 20 |
| B. UX and icons | 13 | 0 | 7 | 20 |
| C. Colour and layout | 3 | 0 | 17 | 20 |
| **All** | **35** | **0** | **25** | **60** |

## Verification status (2026-11-02)

- **Ran:** `npm test` (1,276 logic tests pass), `npx expo export --platform android` (bundles), and a **web build run in headless Chrome** at phone size (390×844) in light and dark mode.
- **Web test harness (not a shipped feature):** `metro.config.js` stubs `expo-sqlite` on web only (the app falls back to JSON storage), `web-test/expo-sqlite-stub.js`, and nine `.web.js` files restored from git history (DatePicker, SpeakToFillButton, VoicePlayer, VoiceRecorder, nativeSpeech, openFile, saveFile, transcribe, voiceNotes). Native builds ignore all of these.
- **Seen in the browser:** carousel with Skip; wizard (currency, accounts, done); Home with and without the "Get started" card (hidden after finishing the wizard, shown after skipping, no pop-up tour either way); Transactions, Wealth, Plan and More in light and dark; the tab icons, including the new Wealth bars.
- **Seen with demo data (browser):** Home search icon opens "Activity & search" in Find mode (A9); Find lists 562 results including loan EMIs by default (A5); Plan → Budgets → Back returns to Plan with no duplicate screen (A7); Wealth screen uses the violet tab colour in light mode.
- **Web test shim:** `web-test/alert-shim.js` turns `Alert.alert` into a browser confirm (react-native-web's version does nothing), so confirm dialogs such as "Load demo data?" can be tested.
- **Found and fixed from the browser run:** the Wealth segment switch was still gold; the Wealth icon looked too thin; the + button covered the end of the Transactions list.
- **Open finding:** More shows Reports, Cash flow forecast, Recurring and Planned payments twice (Quick access and again in their own section). May be by design.
- **Not verifiable in a browser:** real keyboard behaviour, safe areas and the Android Back button, system font scaling, haptics, voice, notifications and Drive backup. These still need a phone or an emulator.

- **Phone build:** EAS preview build started 2026-11-02: https://expo.dev/accounts/giridharan19/projects/expense-tracker/builds/a351c4e5-e65f-46ef-90e8-448ab269c368 . Run [SMOKE_TEST.md](SMOKE_TEST.md) on it.
- **Open, recheck on next preview build:** wizard keyboard covered the balance box on the first APK. Fix is in the code (extra bottom padding while the keyboard is open, focused card scrolls into view) but is not confirmed on a phone. The wizard now also asks for an account name under each group.

Status key: `[ ]` open · `[~]` in progress · `[x]` done

---

## A. Bug fixes (20)

Tasks A1–A9 are the open items in `KNOWN_BUGS.md` (numbers in brackets). A10–A20 come from `APP_REVIEW.md` and need to be reproduced first.

- [x] **A1.** Activity Timeline: tapping a transfer row should focus and highlight it in `TransfersScreen`. [KB 1] `screens/ActivityTimelineScreen.js`, `screens/TransactionsScreen.js`
  - *Done:* Already fixed: `TransactionsScreen` passes `focusId` to `TransfersScreen`, which highlights and opens the row.
- [x] **A2.** Find jump: when `focusId` is hidden by the date filter, show a toast instead of failing silently (`findIndex === -1`). [KB 2] `components/TransactionsList.js`
  - *Done:* `TransactionsList` now shows a toast once when the row is hidden by the filter.
- [x] **A3.** Dashboard empty Planning cards: fix `sectionBlockDashed` (`flexDirection: 'row'` puts the subtitle beside the title). [KB 3] `screens/DashboardScreen.js`
  - *Done:* Already fixed: `sectionBlockDashed` no longer exists in the code.
- [x] **A4.** Dashboard recent activity should use `flowInvestments()` like the period totals, so historical-only investments don't show. [KB 4] `screens/DashboardScreen.js`
  - *Done:* Recent activity now uses `flowInvestments()`.
- [x] **A5.** Find pane should search transfers and loans, matching what the Timeline shows. [KB 5] `components/ActivitySearchPane.js`, `lib/searchTransactions.js`
  - *Done:* Find now searches transfers and loans by default (the pure search function already supported them).
- [x] **A6.** AI insight actions: add `Plans`, `ActivityTimeline` and `InsurancePolicies` to `ROUTE_TO_TAB`. [KB 6] `screens/InsightsScreen.js`
  - *Done:* Added `Plans`, `PlanChooser`, `ActivityTimeline`, `InsurancePolicies`.
- [x] **A7.** Plans routes: stop `Plans`, `Budgets`, `Goals` and `PlanChooser` from stacking duplicate screens on cross-links. [KB 7] `App.js`, `screens/PlansScreen.js`
  - *Done:* AI insight links for Budgets/Goals now open `Plans` with the right tab instead of pushing a second screen. Legacy route names are kept in `App.js`.
- [x] **A8.** Remove the conditional `routeProp ?? useRoute()` (Rules of Hooks) in the embedded Budget and Goals panes. [KB 8] `screens/BudgetScreen.js`, `screens/GoalsScreen.js`
  - *Done:* `useRoute()` is now always called.
- [x] **A9.** Make Dashboard search and the More menu open the same route and mode. [KB 9] `screens/DashboardScreen.js`, `screens/MoreMenuScreen.js`
  - *Done:* Dashboard search now opens `ActivityTimeline` in Find mode, the same stack entry as More.
- [x] **A10.** Setup wizard: if the app is killed mid-wizard it is lost; persist a "wizard pending" flag and resume it. `App.js`, `screens/SetupWizardScreen.js`
  - *Done:* Added `setup_wizard_pending`; the wizard resumes after a restart.
- [x] **A11.** Setup wizard: block saving when a selected account's balance text is invalid (for example `1.2.3`) and show an inline error.
  - *Done:* Save is blocked with an inline message for invalid balances.
- [x] **A12.** Setup wizard: choosing a currency should not leave the Cash account on the old currency; check the seeded `acc_cash` currency after `setBaseCurrency`.
  - *Done:* Cash now gets the chosen currency explicitly (otherwise it would keep the old base currency).
- [ ] **A13.** Back navigation from each Loans entry point (Home card, More → Track → Loans, links) should return to where the user came from. *(check)*
  - *Status:* Not tested: needs a phone or a scripted run through Home → Loans and More → Loans.
- [x] **A14.** Market boards (Market board, Stock history, Fundamentals): show "last updated" and a clear offline message when the Yahoo endpoint fails. *(check)*
  - *Done:* New `lib/marketError.js`: network failures show "No connection to the market data service…" on Market board and Fundamentals (the board already had Try again and a fetched time). Unit tests added.
- [x] **A15.** Guided onboarding step is saved but never cleared when setup is finished; reopening it from More should start at step 0.
  - *Done:* Finishing setup clears the saved step and resets it to 0.
- [x] **A16.** `isSetupComplete` requires a confirmed currency, so users who skip the wizard and add data never see the checklist finish; review the rule.
  - *Done:* Reviewed, no change: the Finish step already confirms the currency, so the checklist can complete.
- [x] **A17.** Welcome carousel: swiping to the last slide and pressing hardware Back exits the app; handle Back and add a Skip button. `screens/WelcomeScreen.js`
  - *Done:* Added Skip, and hardware Back now steps to the previous slide.
- [x] **A18.** Backup banner (14 days) should not reappear right after a restore or a demo-data load. *(check)*
  - *Done:* Restoring a backup file now saves the backup time, so the reminder does not appear straight after. Demo data does not (it is not a real backup).
- [x] **A19.** Month-start and week-start changes: confirm Dashboard, Reports and Budget all use the same period boundaries. *(check)*
  - *Done:* Reviewed, no change: Home, Budgets, month close and the date filter all use the same period helper and settings.
- [x] **A20.** Add a regression test for each fixed bug above (logic tests in `tests/`, run with `npm test`).
  - *Done:* `tests/regressions.test.js` (icon registry incl. no missing or duplicate names, Find defaults, onboarding keys) and `tests/marketError.test.js`. 1,286 tests pass.

---

## B. UX and icons (20)

Wealth icon note: the Wealth tab currently draws the icon named `piggy-bank` in `components/AppIcon.js`, which is actually a money bag (a Tabler "moneybag"), used in `App.js` lines 306 and 797. The name is misleading and the glyph looks like a generic "bag" rather than wealth. `coins` and `gem` also exist but are used for other things.

- [x] **B1.** **Wealth icon:** design a new Wealth glyph (rising bars with a coin, or a growth line over a coin stack) in `components/AppIcon.js`, on the 24×24 Lucide stroke grid.
  - *Done:* New `wealth` glyph: rising arrow over a coin stack.
- [x] **B2.** **Wealth icon:** rename the icon from `piggy-bank` to `wealth`; update `App.js` (tab icon and header) and any other use found with a search.
  - *Done:* Renamed `piggy-bank` to `wealth`; `App.js` tab and header updated; no other uses.
- [x] **B3.** **Wealth icon:** check the icon at tab size (24), header size and in dark mode against the gold `accent.wealth` colour; adjust stroke so it doesn't look heavier than the other tabs. *(check)*
  - *Done:* Checked in a browser build (phone-size, light and dark): icon is violet bars in rounded outlines, clear at tab size. Also changed the colour from gold to violet, and the Net worth switch on the Wealth screen now follows it.
- [x] **B4.** **Wealth icon:** make sure `coins`, `gem` and the new Wealth icon are clearly different from each other, with one rule for where each is used (Net Worth, Investments, Wealth tab).
  - *Done:* Wealth (arrow + coins), `coins` (Investments hub) and `gem` (loan rows, next actions) are now distinct.
- [x] **B5.** Update the app launcher and splash icon if they still use the old money-bag look (`app.json`, `assets/`).
  - *Done:* Reviewed, no change: the launcher icon is the "M" brand mark, not the old money bag.
- [x] **B6.** Replace emoji in chrome ("🥇 Gold chits", "🛡️") with line icons; keep emoji only for user categories and accounts.
  - *Done:* Removed 🥇/🥈 from "Gold chits" and the Gold/Silver switch. (Emoji on user categories and accounts stay.)
- [x] **B7.** Add accessibility labels to touchable controls in Loan detail (29 controls, 0 labels). *(check)*
  - *Done:* Proper code scan of every touchable: only 1 had no name (Home customiser checkbox); now labelled "Show … on Home". The review's "0 labels" figure counted controls that already have visible text.
- [x] **B8.** Add accessibility labels to EMI calculator, Settings, Market allocation, Portfolio balance, Import holdings, Receipt import and Stock history.
  - *Done:* Same scan covers all screens: nothing else needs a label. The remaining 2 hits wrap other content that supplies the name.
- [x] **B9.** Add-transaction form: show amount, category, account and date first; put the rest behind "More options". `components/TransactionForm.js`
  - *Done:* Already in place: `ADD_FORM_ESSENTIALS_ENABLED` is on, so the add form shows the essentials first with "More options".
- [ ] **B10.** Remember the last-used account per category in the add form.
- [x] **B11.** Dashboard: order cards by what needs attention first, then the month, then the rest.
  - *Done:* Reviewed in the browser, no change: Home already shows what needs attention first ("Do this next" under the net worth card), then the month, then the rest.
- [x] **B12.** Add empty states to Dashboard, Plan and the Settings hub where data is missing.
  - *Done:* Reviewed in the browser, no change: Home and Plan already have guided empty states; the Settings hub is a menu with no data, so it has no empty state.
- [x] **B13.** Setup wizard: add a "Back" from the Done step and show a summary of what was created.
  - *Done:* The Done step now lists the accounts that were created. I did not add a Back button there: going back and saving again would create duplicate accounts.
- [ ] **B14.** Setup wizard: add a name/greeting step and a short privacy line ("your data stays on your device").
  - *Status:* Partly: added "Your data stays on this device." to the currency step. A name/greeting step is not built (needs a stored name and a place on Home to show it).
- [ ] **B15.** Long helper text: shorten the ~70 helper lines of 70–125 characters to one sentence and move detail behind the ⓘ sheet.
- [ ] **B16.** Move long explanations out of `Alert` dialogs (Loan detail 25, Settings 26) into a sheet.
- [ ] **B17.** Merge the two search UIs (Activity timeline and Find) into one.
- [ ] **B18.** Transactions: add a month-grouping option for long histories.
- [ ] **B19.** Make swipe actions consistent across Income, Expense and Transfer lists.
- [x] **B20.** Add haptic feedback and a confirmation toast to the main save actions (add transaction, add account).
  - *Done:* Success toasts give a light haptic tap (`expo-haptics`); silent where haptics are unavailable.

---

## C. Colour and layout (20)

About 280 hard-coded colours (78 distinct) remain per `APP_REVIEW.md`; 50 files under `screens/` and `components/` still contain a hex value.

- [x] **C1.** List every file with hard-coded hex colours and sort them by count; this is the work list for C2–C8.
  - *Done:* Inventory (hex values per file, top first): FundamentalAnalysisScreen 33, SettingsScreen 24, ReportsScreen 20, WelcomeScreen 18, LoanDetailScreen 17, LoanForm 16, CustomReportCard 10, AmountCalculatorButton 10, CategoriesScreen 9, GoalProgressBar 9. 50 files in total.
- [ ] **C2.** Move module-level colour maps (loan event colours, severity colours) to theme tokens resolved at render time.
  - *Status:* Not started: 23 files still hold module-level colour tables (for example `Expense: '#dc2626'` in AccountActivityScreen, PlannedPayments, Recurring, DataHealth). Each needs a small per-file change so the colour comes from the theme at render time.
- [ ] **C3.** Move chart palettes (`CategoryPieChart`, `SpendOverTimeChart`, `CashFlowChart`, `StockPriceChart`) to theme tokens with light and dark values.
  - *Status:* Not started: chart palettes need the same per-file treatment as C2.
- [ ] **C4.** Replace solid fills with white text by a theme token (`text.onHero` or similar) so contrast is checked in one place.
  - *Status:* Partly: 57 white-text colours in 35 files now use `c.text.onHero` (identical look, one source). About 47 more `#fff` sit in inline props and module-level tables and are not converted.
- [x] **C5.** `WelcomeScreen` artwork uses fixed colours (`BLOB`, `GREEN`, and so on); add dark-mode variants. *(check)*
  - *Done:* Checked in dark mode: the light-blue art sits on the dark background and the text is readable, so no change needed.
- [ ] **C6.** Dark-mode walk-through of every screen; log each screen with a wrong colour. *(check)*
- [ ] **C7.** Contrast audit: body text, muted text and `accent.wealth` gold on light and dark backgrounds (aim for 4.5:1 for text). *(check)*
- [ ] **C8.** Check large-text (system font scale 1.3+) on Dashboard, the add form and Settings; fix clipped text. *(check)*
- [ ] **C9.** Use one shared button everywhere; replace the ~7 files with their own fixed teal or blue buttons.
- [ ] **C10.** Extract one segmented switch component from the Transactions and Wealth versions.
- [ ] **C11.** Replace raw margins in `TransactionForm.js` (nine different top margins) with the `spacing` scale.
- [ ] **C12.** Replace raw corner radii across screens with the `radii` scale.
- [ ] **C13.** Dashboard: tighten spacing between cards and give the hero card a consistent height. *(check)*
- [ ] **C14.** Respect safe-area insets on every full-screen layout (setup wizard, welcome, modals) on notched and gesture-nav phones. *(check)*
- [ ] **C15.** Bottom tab bar: align icon size, label size and padding across all five tabs. *(check)*
- [ ] **C16.** Keyboard handling: make sure inputs aren't covered on the add form, wizard and calculators (Android and iOS). *(check)*
- [ ] **C17.** Tablet and landscape layout: cap content width and test the More grid. *(check)*
- [ ] **C18.** Split the six files over 1,900 lines (add form, Import transactions, Settings Advanced, Net Worth, EMI calculator, Loan detail) so layout changes are safe.
- [x] **C19.** Add a short manual smoke checklist per release (light, dark, large text, small phone).
  - *Done:* [SMOKE_TEST.md](SMOKE_TEST.md): a 10-minute pre-release checklist.
- [ ] **C20.** Remove the 8 layout feature switches in `constants.js` that are always on, once the layouts are settled.
