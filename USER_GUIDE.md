# MoneyPilot — User Guide

MoneyPilot is an app for recording daily money activity, tracking investments and net worth, planning goals, and reviewing reports. It supports Indian financial-year reporting and multiple currencies.

> This app is a tracking and planning tool, not financial, tax, or investment advice.

## Quick start

1. Open **Menu → gear icon (Settings)** and choose your base currency, theme, and optional font.
2. Open **Settings → Accounts**. Create your bank accounts, wallets, cash wallets, and credit cards.
3. When adding an account, enter its current **opening balance** if you want its activity balance to start from the amount already present.
4. Add income, expenses, and investments from the corresponding bottom tabs.
5. Use **Today**, the **Wealth** tab (Net Worth) and **Menu → Reports** to review your progress.

### Try the app with sample data

In **Settings**, use **Load Demo Data** to replace current data with a realistic sample. The demo includes:

- Two completed Indian financial years of income, expenses, and investments (plus recent activity)
- Accounts with opening balances, budgets, goals, recurring rules, loans, transfers, and holdings
- Portfolio holdings with symbol/units, portfolio-synced Net Worth assets, 2 EPF UAN accounts, and allocation targets
- Zerodha and Groww broker assignments

Export a backup before loading demo data if you need to keep current records.

## Main navigation

### Home

Home is always about the **current month**. It answers three questions:

- **Where do I stand?** Your net worth, and how much it moved this month.
- **What should I do next?** Up to three suggestions based on your own data — a budget that is over or close to its limit, bills due in the next seven days, spending running ahead of last month, a savings goal that is behind schedule, or setup that is missing. These work without an AI key.
- **Where did the money go?** Saved, Spent and Invested for the month, spending pace against the same point last month, your top categories, and a spending trend.

Below that are upcoming bills, plans (budgets, goals, loans and lending), and recent activity.

**Saved** is income minus expenses, and the savings rate is Saved as a share of income. Money you put into investments or loan principal still counts as saved. The Home card also shows **Left after investing**: income minus expenses and investments, the cash still sitting in your accounts.

Use the ⋮ menu in the header to hide sections you don't need. To look at other periods, use the date control on Transactions and Reports; Home does not follow it.

### Transactions

Use the Transactions tab to add and review:

- **Expenses** — money spent
- **Income** — salary, freelance income, gifts, interest, and other receipts

**Refunds and cashback.** Got money back for something you bought, such as a returned item or card cashback? Add it under **Expenses** and choose **Got back (refund)** under the amount. Pick the category of the original purchase. The money goes back into the account, and that category's spending, your budget and the month's Spent all go down by that amount. It does not count as income. Refunds show with a **+** and the word "Refund" in lists. Tax refunds, deposits returned and insurance claims can still go under Income.

Each transaction can have a date, category, sub-category, account, currency, tags, note, and optional voice note. When you pick a category, the account switches to the one you last used for that category (unless you already chose an account).

**Menu → Activity and search** lists everything you recorded (entries, transfers and loan payments), newest first and grouped by day. Type in the search box to find records by note, category, tag, account, or amount; the chips filter by type, and **Filters** narrows by tag, account, date or amount.

When buying shares or ETF units, **Total paid** is the whole amount (units × price). The form shows the price per unit this works out to, and warns if it is far from today's market price.

### Investments

The Wealth tab has three parts: **Net worth** (what you own and owe), **Investments** (what you hold and add) and **Health** (whether it's in good shape).

Open **Wealth → Investments**:

- **Portfolio value**: what your stocks, funds and ETFs are worth now, today's change, the total gain, and how much of the value is money you put in.
- **SIPs** and **Import**: manage your SIPs (the tile shows how many are running and the next date), or import a holdings file from your broker.
- **Holdings**: what you hold now, by broker, sorted by value, gain or name. Tap one for its details.
- **Deposits & savings**: FD, PPF, gold chits and other investments without a market price, shown as the amount you put in (interest isn't added). Tap the gold chit row to see your chits.
- **Payouts this month** (SWP, MIS), then a **Portfolio health** row that opens the Health tab.
- **Contributions**: every investment you logged, by month.

Open **Wealth → Health** to check everything in one place. The top card says how many things need a look, with one line per check; tap a line to jump to it.

- **Where it's invested**: each type of investment against the targets you set (Off target shows how much each is over or under). Switch to **By market** for stocks, funds and ETFs. The link opens Rebalance or Market mix.
- **Emergency cover**: how many months of spending the money you can reach in days would cover (cash, FDs, gold and investments you can sell). Under 3 months is Low; 6 months or more is Good.
- **Loans and cards**: EMI load and card use. Tap either to open Loans or Accounts.
- **Insurance** and **Values to update**: your premiums and next renewal, and values you keep by hand that haven't been updated in 6 months.
- **Costly loan**: any loan you owe at 20% a year or more.

To log a purchase, tap **+**. Pick the category and sub-category, search for the stock or fund, then enter the units and the total paid. The form shows the price per unit, and tells you if you already hold some. Select the account the money left and the broker.

**SIPs.** Open **SIPs** to see how much goes in every month, what is next, and what is paused (use the switch to pause or restart one). **New SIP** asks for the fund, the amount each time, how often, the start date, the broker and the account. Each instalment is added on its date; if the app wasn't opened that day, it is added the next time you open it. Leave units empty and each instalment works them out from that day's price, so a fixed amount buys fewer units when the price is high. If you've been running the SIP for a while, pick the earlier start date and turn on **Already running?** to add the past instalments.

The Portfolio screen has the full list of holdings, broker reconciliation, price settings and the import checks.

## Accounts and accounting

Open **Menu → Accounts** to manage account groups and accounts.

### Account types

Keep different places where money sits as different accounts:

- **Bank accounts** — savings and current accounts
- **Wallets** — GPay, PhonePe, Paytm, Amazon Pay, and similar balances
- **Cash** — physical cash, petty cash, or travel cash
- **Credit cards** — card spending accounts

You can create more than one account in every group.

Deleting an account that still has entries, transfers, repeating rules, planned payments, loans or goal money asks first and lists what it still has. Those records stay but show as "Deleted account", and the account's balance leaves your totals. To keep them, edit them to another account before deleting.

### Opening balance

An opening balance is the money already in an account when you begin tracking it. It is not income and does not affect budgets, reports, or savings rate.

The opening-balance date is also the account's tracking boundary. Transactions
before that date are already reflected in the opening balance, so the app does
not apply them to the account again.

The account activity balance is calculated as:

```text
Opening balance
+ Income and transfers received
- Expenses, investments, and transfers sent
= Calculated account balance
```

### Move money between your own accounts

Go to **Money → Transfer → + → Between my accounts**.

Choose:

1. **From account** — where the money leaves
2. **To account** — where the money arrives
3. Amount and date

Examples:

- HDFC Savings → Physical Cash for an ATM withdrawal
- HDFC Savings → GPay Wallet to add wallet balance
- Physical Cash → HDFC Savings for a cash deposit

Internal transfers do not count as income, expenses, budgets, investment returns, or net-worth changes. They only move the same money between your accounts.

Both accounts must use the same currency.

**Repeat a transfer:** switch on **Repeat this transfer** in the form and pick how often (for example, monthly salary → savings). The app adds it automatically on schedule, starting after the one you just saved. You can also create one under **Recurring → + → Transfer**, and pause, edit or delete it there. Repeating transfers are not counted as money in or out, and do not appear as bills.

**Top routes** on the Transfer screen lists where money moves most between your own accounts in the selected period. Tap a route to see only those transfers; tap it again to show all.

Totals on the Transfer screen are in your base currency; each transfer shows in its account's own currency.

### Bank reconciliation

To compare your app ledger with your bank:

1. Open **Settings → Accounts**
2. Tap the account to edit it
3. Enter the bank’s current balance in **Bank balance**
4. Save

The account row shows:

- **Reconciled** when the bank and calculated ledger balance match
- **Difference** when a transaction is missing, duplicated, or recorded with the wrong amount

Reconciliation never changes transactions automatically.

### Account activity report

Open **Menu → Statements**.

Choose an account and period to see:

- Opening balance
- Money in
- Money out
- Closing balance
- Recent transaction and transfer movements

Use it for bank accounts, wallets, physical cash, and credit cards.

## Budgets, goals, recurring rules, and transfers

### Budgets

Open the **Plan** tab and choose **Budgets** to set category or overall spending limits. Progress is calculated from expense transactions in the budget period.

Each budget also shows how the last period went (for example **Last month: ₹450 over**) and a **History ›** link. History lists every finished period with spent against the limit and how much over or under it was. When you change a limit, the date is recorded, so each past period is compared with the limit it had then. Periods from before limit history started use the oldest limit the app knows and are marked with *.

### Goals

Open the **Plan** tab and choose **Goals** to create:

- **Savings goals** — a target amount and an optional target date
- **Spend-cap goals** — a spending limit for selected categories between two dates

A savings goal counts money in one of two ways, chosen when you create it:

- **Money I add** (default) — the goal starts at ₹0. Tap **Add money** whenever you can and pick the account it comes from. The money stays in that account, set aside for the goal, so the account still matches your bank; Accounts shows how much of each account is set aside and how much is free. **Take out** frees money again. If an account ends up holding less than is set aside in it, the goal shows a warning.
- **Whole accounts I link** — the full balance of the accounts or assets you pick counts, and grows on its own (for example EPF and NPS for a retirement fund). Turn on **Also let me add money from other accounts** to add extra on top. An account can be linked to one goal only, and an account holding set-aside money can't be linked until that money is taken out.

**History ›** on a goal shows where its money sits, money added each month, and every add and take-out (remove one to fix a mistake). When a goal is reached, **Done** frees its set-aside money and archives it; record the purchase as a normal expense.

Goals made before this change keep counting their linked accounts.

### Recurring transactions

Open **Plan → Repeating** to schedule salary, rent, subscriptions, EMIs, or SIPs. The app creates the relevant transaction when it becomes due: when you open the app, and again whenever it comes back to the screen on a new day.

Deleting one generated transaction does not delete the recurring rule; edit or disable the rule separately if future occurrences should stop.

### Transfers with other people

The other transfer types are for informal lending and borrowing:

- **Lend** — cash leaves; a Money Lent asset is created
- **Borrow** — cash arrives; a liability is created
- **Repay received** — reduces Money Lent
- **Loan repayment** — reduces a liability; optional interest is recorded as an expense

For formal bank loans with an amortisation schedule, use **Wealth → Loans** instead.

## Reports and financial year

Open **Menu → Reports** for:

- Income, expenses, saved amount, and savings rate for the selected period
- Expense-category breakdown
- Investment by broker
- Rolling 12-month income and expense trend
- Largest expenses
- Completed Indian financial-year summary
- **Budgets** — how your monthly budgets did over the finished months of the selected period: how many were kept, total overspend, a month-by-month grid (green within, red over; tap a budget for its history) and **Limits to adjust**, which suggests raising a budget that is over most months or lowering one that is barely used. The buttons open the budget editor with the amount filled in; nothing changes until you save.

The financial-year section uses the Indian April–March definition. For example, **FY 2025-26** covers 1 April 2025 through 31 March 2026.

## Net worth, loans, and portfolio

### Net Worth (Wealth tab)

The **Wealth** tab opens on Net Worth. Switch to **Investments** at the top for your portfolio, SIPs and investment log.

Net Worth is a separate balance sheet for assets and liabilities:

- Assets: cash and bank, investments, gold, fixed deposits, property, money lent, and other assets
- Liabilities: home, car, personal, credit-card, and other debts

Maintain manually entered Net Worth items carefully to avoid duplicating the same money already represented elsewhere.

### Loans

Use Loans for formal loans. It supports:

- EMI calculation and repayment schedule
- Interest/principal breakdown
- Rate changes
- Prepayments
- Loan closure
- Net-worth liability mirroring

When an older loan is backfilled, every past EMI remains in the loan ledger so
principal, interest, and outstanding balance stay accurate. EMIs before the
selected cash account's opening-balance date are treated as historical: they do
not create account transfers or expense-report entries. EMIs on or after that
date create the normal principal transfer and loan-interest expense.

**How it's repaid.** When adding a loan, pick one:

- **Reducing EMI**: the same payment every month for a fixed number of months; interest is on what is still owed (bank home, car and personal loans).
- **Flat EMI**: the same payment every month, with interest on the full amount all through (credit card EMIs, dealer loans).
- **Interest only**: you pay interest every month and the amount owed stays the same until you pay it back, in parts or all at once (private and gold loans). Add a **Pay back by** date if the lender set one. A new **Gold Loan** starts as interest only with Pay back by set 12 months after the date taken; change it to the date on your loan slip. **Pay back part** (or **Got part back** for money you lent) lowers what is owed and the monthly interest; leave the new interest empty for the same rate on what's left, or type what the lender asked for.
- **Pay at the end**: nothing is due each month. Interest adds up day by day (simple interest) on what is owed, and you pay the loan plus the interest when you close it. This is how many gold loans work. The loan shows **To close today** (loan plus interest so far) and the total on the pay-back date. **Pay interest** clears the interest so far; **Pay back part** clears the interest first, then lowers the loan; **Close and get gold back** pays it all and closes the loan; **Renew** pays the interest so far and sets a new pay-back date. You get a reminder a week before the pay-back date.
- **Gold pledged** (Gold Loan): tick the gold you track in Net worth, or add gold that isn't there by weight and purity. The loan shows what the gold is worth and the loan as a share of it; lenders usually lend up to 75%. Pledged gold gets a **Pledged** badge in Net worth and is left out of money you can reach (it can't be sold until the loan is closed). Wealth › Health warns when the loan goes above 75% of the gold's value, or when a gold loan's pay-back date is 30 days away or has passed.

**Interest, the way your lender says it.** Pick **₹ a month**, **% a month**, **% a year** or **₹ per lakh a month**, and the form shows the others. ₹7,500 a month on ₹3,00,000 is 2.5% a month, 30% a year, or ₹2,500 per lakh.

**Only know the payment?** For a fixed-months loan, choose **What do you know? › The monthly payment**, then enter the payment and the months. The form shows what you pay in total, how much of it is interest, the flat rate and the real rate, and saves the loan with that rate.

**Change rate** takes the new interest in the same four ways. For an interest-only loan it shows the new monthly interest instead of the keep-EMI / keep-tenure choice.

**Money you lent.** Interest you mark as received is saved as income (Investment Income › Interest on Money Lent) in the account you choose, so it shows in your reports. Only payments recorded from now on are added; older ones are left as they were. The money you lent and get back is not counted as income.

**Wealth › Health** flags a loan you owe at 20% a year or more, with how much paying it back first saves each month. Tap the line to open the loan.

### Portfolio

Import holdings from supported broker exports or record investment transactions. Portfolio reports holdings, allocation, returns, broker reconciliation, and payout tracking.

**Importing holdings.** Choose your broker, then a CSV or Excel holdings file (or a tradebook, which is combined into holdings at average cost). The columns are found for you; tap one to change it, and each column shows the first values in your file. The preview shows invested value (quantity × average price), current value (quantity × price) and P&L. A holding with no price, a zero price, or a value that doesn't match quantity × price is marked **Needs a look** but still imports, so you can check it. Importing replaces that broker's holdings only. PDF files can't be imported; download the holdings as CSV or Excel.

## Imports and exports

### Bank statement import

Open **Menu → Bank statement**.

1. Choose your statement: CSV or Excel (.xlsx or .xls) downloaded from netbanking. PDF files and scanned photos can't be imported; download the CSV or Excel version instead.
2. If the Excel file has several sheets, pick the one with the transactions.
3. Check the bank and pick which of your accounts the statement is for.
4. Check the columns. Each one shows the first values from your file. The app reads any of these layouts:
   - separate **Debit** (money out) and **Credit** (money in) columns,
   - one **Amount** column where a minus sign, brackets or "Dr" mean money out,
   - an **Amount** column with a **Dr / Cr** column next to it.
5. Pick the fallback categories for money out and money in.
6. Review the preview, fix anything marked, and tap **Import**.

Account details at the top of the file and "Total" or "Closing balance" lines at the bottom are left out on their own. The app remembers your columns, so the next statement with the same layout opens ready to go.

**The preview** shows how many rows are ready, how many need a fix, how many are duplicates and how many are skipped, the total money out and money in, and the dates covered. When the statement has a running balance, the app checks that the opening balance plus money in minus money out equals the closing balance, and points at any row where it doesn't add up. The Import button says exactly how many entries will be added.

**Fixing rows.** Tap any row to change its date, amount, type (expense or income), category or note, or to skip it. Tap **Select** to pick several rows and set their category or type, or skip them, in one go. A row stays marked until it is correct; nothing is guessed:

- an amount the app can't read (for example "TBD" or "N/A") is shown with the text from your file,
- a date that doesn't exist (31/02) is marked,
- a row dated in the future is left out and can't be imported. If the date is a typo, open the row and correct it,
- a row that is already in this account, or that repeats an earlier row of the same file, is held back as a **Duplicate**. Open it and tap **Import anyway** if it is a real second payment. Importing the same statement twice adds nothing the second time.

Rows go into the account in that account's currency. If the account is in another currency and no exchange rate is saved, the rows are marked until you add one in **Settings → Currency**.

Statements don't say what a payment was for, so rows use the fallback categories; change them in the preview or later. A transfer between two of your own accounts appears once in each statement (as money out of one and money in to the other); skip one side, or record it as a transfer instead.

### Transaction import (CSV or Excel)

Use **Menu → Transactions CSV** for files from other apps or your own spreadsheets. It accepts the same files as the bank statement import, including semicolon or tab separated files saved by Excel.

- The file needs Date and Amount columns; Category, Sub-category, Account, Note, Tags, Currency and Type are optional.
- Choose **From a column** if the file mixes expenses, income, investments and transfers in one Type column. Values such as Dr / Cr or Debit / Credit work as a Type.
- A file with separate Debit and Credit columns is read as an Amount column and a Type column (Expense for money out, Income for money in) automatically.
- Amounts are read the Indian and English way (1,23,456.78 or 1,234.56). A decimal comma (1.234,56) is only accepted when the whole column is written that way; otherwise the row is marked for you to fix.
- The preview, fixing rows, **Select**, duplicates and **Import anyway** work as in the bank statement import. Amounts are saved rounded to paise, exactly as shown.
- A Type column can have any name, for example **Income/Expense** from apps such as Money Manager. When there is no To account column, transfer rows take the account the money went to from the Category column. You can change this under the columns.
- **Transfer targets.** A transfer to a name that isn't one of your accounts is listed here with its rows and total. A name that matches one of your loans imports as a **repayment of that loan**: the money leaves the account and the loan balance goes down. A repayment the loan already has, such as an EMI the app logged on about the same date, is held back as a duplicate. For any other name, tap it and choose **Import as an expense**, **Skip these rows**, **Pay a loan**, an account, or a new account. Until you choose, those rows are skipped, and your choices are remembered for the next file with the same columns.
- **Rows that look like investments.** When a row says Expense but its category is one of your investment categories, and not also an expense category, the preview suggests importing it as an investment. Tap the line to keep them as expenses instead.

### CSV export

The CSV export (from Settings, or **Export** on Reports for the period shown) includes income, expenses, investments and transfers. A transfer between your own accounts is written as Type **Transfer** with a **To Account** column, so the file imports back the same way. Lend, borrow and loan repayments are listed by their kind for reference; they are not re-created on import.

### Backup and restore

Use **Settings → Backup** to export your data before large imports, resets, or demo-data loads. Restore imports the saved app data back onto the device.

### Delete by period

**Settings → Data → Delete by period** removes entries between two dates. Pick a quick range (this month, last month, this year, last year) or set From and To, choose which kinds to include (expenses, income, investments, transfers), check the count, then confirm. Entries made by a loan or transfer, and lend, borrow and repayment transfers, are kept because other records depend on them; delete those from the loan or transfer itself. Accounts, categories, budgets and goals are never deleted. Save a backup first: this cannot be undone.

## Financial tools

Open **Menu → Calculators** for:

- **SIP Calculator** — projected value of regular investments
- **FIRE Calculator** — financial-independence corpus, timeline, SIP, step-up, Coast FIRE, and retirement assumptions
- **SWP Calculator** — withdrawal projection, sustainable income, and corpus-depletion estimate
- **MIS Calculator** — estimated monthly interest, total interest, and maturity principal for a fixed-income deposit
- **Cash flow forecast** — future balance projection from recurring rules
- **EMI Calculator** — repayments, interest, prepayments, and payoff
- **Tax Calculator** — Indian old/new regime comparison
- **Stock Fundamentals** — company valuation, quality, growth, peers, and risk research

Calculator outputs are estimates. Confirm rates, tax rules, fees, and product conditions before acting.

## AI Insights

AI Insights can review a compact summary of your finances and show actionable cards for cashflow, budgets, goals, loans, investments, and net worth.

### With an AI provider

1. Open **Settings → AI Insights**
2. Enable AI Insights
3. Choose a provider (OpenAI, Groq, OpenRouter, DeepSeek, Cursor, or custom) and model. Cursor uses a Dashboard API key and is slower because it runs a Cloud Agent.
4. Add your API key
5. Accept the privacy notice
6. Open the **Insights** tab and tap **Generate**

The app sends an aggregate financial summary to your selected provider; individual transaction rows are not sent. Results are cached until you refresh.

### Without an API key

Open **Plan → AI insights** and tap **View sample insights**. These are local example cards only. They do not analyze your finances and do not send data anywhere.

## Expense splits

When adding an expense, choose **Split this expense** after entering the receipt total. Add a category and amount for every portion. The split amounts must equal the receipt total before saving.

Each portion is recorded as a linked expense entry, so budgets, category reports, account activity, and search all use the correct category amount.

## Important current limitations

- Editing or deleting a split currently affects the selected split line only. Edit the other linked split lines separately when you need to change the whole receipt.
- A bank reconciliation entry compares the current ledger balance with the entered bank balance; it is not a historical statement checkpoint.
- Account activity uses the account currency and records assigned to that account. Ensure each transaction has the correct account selected.
- Net Worth and account activity are separate concepts. Avoid manually adding duplicate cash assets in Net Worth when you are using account balances for the same money.
