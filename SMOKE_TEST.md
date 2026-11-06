# Release smoke test

Run before each release build, on a phone (Android first). About 10 minutes. Do the whole list once in light mode, then repeat steps 2, 3 and 8 in dark mode and with the system font size at its largest.

Automatic checks to run first: `npm test`, then `npx expo export --platform android` (must finish with no error).

## 1. First run (clear app data first)
- [ ] Intro slides swipe; Skip works; Android Back goes to the previous slide.
- [ ] Setup wizard: pick a currency; type a bad balance like `1.2.3` and see the error; save two accounts.
- [ ] Done step lists the accounts you made; "Go to Home" opens Home.
- [ ] Home shows no "Get started" card and no pop-up tour after finishing; after "Skip setup" it shows the card but no pop-up.
- [ ] Close the app in the middle of the wizard and reopen: the wizard resumes.

## 2. Tabs and icons
- [ ] Home, Transactions, Wealth, Plan and More all open; every tab icon is visible (no blank dots).
- [ ] Wealth tab and header use the violet bars icon; the Net worth switch is violet.

## 3. Add and edit
- [ ] Add an expense: amount, category, account, date; "More options" opens the rest; saving gives a tap and a toast.
- [ ] Add income, a transfer and an investment. Edit one, delete one, undo the delete.
- [ ] Keyboard never covers the field you are typing in (add form, wizard balance, a calculator).

## 4. Search and navigation
- [ ] Home search icon opens Activity & search in Find mode; a loan EMI and a transfer both appear in results.
- [ ] Open a result hidden by the date filter: a message explains why nothing jumped.
- [ ] Plan → Budgets → Back returns to Plan; same for Goals.
- [ ] More → Loans → open a loan → Back returns to the Loans list; the Home loan card does the same.

## 5. Wealth
- [ ] Net worth, Investments segment, add an asset, add a holding.

## 6. Data
- [ ] Export a backup, restore it: no backup reminder appears straight after.
- [ ] Load demo data from the Home card (confirm dialog appears) and check Home fills in.

## 7. Offline
- [ ] Airplane mode: Market board and Fundamental analysis show "No connection…" with Try again.

## 8. Look
- [ ] Dark mode: Home, Transactions, Wealth, Plan, More, Settings, Loan detail, Reports have readable text and no white blocks.
- [ ] Large system font: Home, the add form and Settings show no clipped text.
- [ ] Gesture-navigation phone: the tab bar and wizard buttons are not under the system bar.
