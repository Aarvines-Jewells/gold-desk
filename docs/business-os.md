# Running Aarvines' cash-for-gold desk

Written as the operating picture for Abhay Khurana, Aarvines Jewells Pvt Ltd, Gurugram, and for any store the company opens after it. This is how the day should run once Gold Desk is the system of record for the whole business, not only the counter.

It uses the compliance and gap research in the December 2026 note (PAN and Form 97, the Rs 10,000 cash rule, no GST on purchases from individuals, 3% GST on melted-gold sales, Aadhaar last-4 only, PMLA, DPDP, Legal Metrology). That research is not repeated here. Items a chartered accountant or a lawyer still has to confirm are marked **[CA]** or **[lawyer]**.

This is not tax or legal advice.

## 1. The day, as the business actually runs

Times are India time. A store that is closed does not open a day.

### Open (before the first customer)

The manager counts the drawer and opens the day in Gold Desk. The count is compared with the cash book. A difference is written down. The first time a store is opened on these books, a count above the book is posted to capital and a count below the book is posted as cash short, so the drawer that existed before the ledger is brought on without pretending the history was typed in twice. **[CA]** should review that opening capital entry.

Rates for that store are published. Gurugram's series stays `PV/26-27/0001`. A new store uses `PV/CODE/26-27/0001`. Signed tickets never move to a later rate.

The scale's Legal Metrology certificate is checked. If it has lapsed, the day can still be opened with a note, but the counter will refuse that scale on a ticket, which is the existing rule.

The checklist for the store is created: cash, rates, scale, gold in the safe, leads due today.

### Buying

Front desk opens a ticket: name, mobile, how they found the shop (and any UTM tags from a link), PIN, why they are selling if they say, and whether they agree to later offers. A doorstep ticket still needs the visit started with a location and a photo before items are added.

KYC is unchanged in substance: legal name, date of birth (18 or over), address, PAN or another photo ID, optional Aadhaar last 4 with consent, photos, staff confirmation that the original ID was seen. A full Aadhaar number is refused. Above Rs 2,00,000 with no PAN, a photo of the signed Form 97 has to be on the ticket before either signature. That is the Rule 159 / Form 97 point from the research. **[CA]** on exactly what the bill-issuer must quote.

Two weighings are entered. If the second is missing, the form shows the error on the page. Stones are deducted. XRF readings are averaged. High-value pieces still need the density or cut test when that threshold is on.

The customer either signs to sell as-is, or signs the estimate and agrees to melting. The payout bracket (the share kept falls as pure-gold grams rise, from the 10% end toward 5%) is fixed from the counter weight, so a melt loss does not also push them into a worse bracket. A drop in pure gold past the configured limit still needs a manager or the owner before the final signature.

Payout is cash up to Rs 10,000 per person per day across tickets, otherwise UPI or bank to the customer's own account, with the name checked against the ID. An exception is owner-only and is audited. A UTR already used is refused. Exchange against new jewellery is an invoice: GST on the new piece, old gold as a credit, which matches the research.

### After the customer leaves

Custody is recorded from the sealed bag through the melter and the safe. Once any money has been paid, that trail locks. The owner can append a note. The note is audited. Nothing already written can be edited or deleted. Void remains a status with a reason. There is no delete.

Paid tickets of one store go into a lot. A lot cannot mix stores.

### Pickup and the refiner

At 09:00 a job looks at every live store except the TEST store. If the store has open lots or paid gold not yet lotted, it assigns the store's runner (or the manager, or a field executive), writes an in-app notification, and, if the URLs are set, posts an email and a WhatsApp or SMS message. A second run the same day does nothing.

The runner signs when they take the gold from the store, and signs again when they give it to the refiner or dealer. The second signature marks those lots dispatched and moves the gold, in the books, from "in hand" to "with the runner or refiner" at cost.

The refiner's result is recorded on the lot: fine gold credited, rate, taxable value, GST, charges they deducted, TDS, TCS, amount received, date and UTR. TDS and TCS are stored and posted to holding accounts. **[CA]** before anyone treats those postings as the return. GST on this sale is 3% on the full value, not on the margin. The research is why the margin scheme is not used after melting.

Receivables are the dispatched lots not yet settled, aged 0–7, 8–14, 15–30 and over 30 days. That matches the 7–14 day refiner cycle described in the research, and makes a late payer visible.

### Settlement and the bank

Money in is a bank line with a UTR. The bank tab accepts a CSV statement and matches UTRs to customer payouts and to refiner receipts. An amount that does not match is shown as different, not forced to agree.

### Close

The owner counts the drawer. Expected cash is the morning count, minus cash payouts, minus cash expenses, plus any melting charge taken in cash. A variance needs a reason. The close stores a short picture of gold still in hand by purity band. That sign-off is the day's record.

## 2. Departments

Each line is what that desk needs on a Tuesday, and the number they should be able to answer without a spreadsheet.

### Front desk

Needs: today's rates for this store, the customer's past tickets (same mobile), KYC status, hold list, cash room left today, the quote and the melt comparison.

Watches: tickets opened, signed, declined, average payout, share that needed a red-flag review, time from ticket to signature.

### Testing and melting

Needs: scale and XRF that are in date, two weights, readings, photos, custody bag number, variance versus the estimate.

Watches: grams in, grams out, pure-gold drop versus the limit, items that failed a cut test, re-tests.

### Vault and custody

Needs: the custody trail, what is sealed, what is in the safe, what is in an open lot, what has left.

Watches: gold in hand by purity, bags without a "in the safe" line, anything paid that is not in a lot after the day you choose as the limit.

### Logistics

Needs: the morning pickup, who is the runner, the refiner's name and GSTIN, both signatures.

Watches: stores with gold and no pickup, pickups not delivered, lots in transit over 14 days.

### Finance and accounts

Needs: the journal, cash book, bank book, day book, trial balance, profit, balance sheet, expenses with categories, the bank CSV, Tally and Zoho files, the GSTR sales extract.

Watches: profit per day, per store, per lot and per ticket; cash variance; receivables ageing; GST output (sales only).

The ledger is double entry. A purchase debits gold stock and credits customer payable. A payout clears the payable to cash, bank or exchange. A melt gap posts an expense and an equal income so the gap is visible and profit is unchanged, because the customer was paid on the melt weight, not the estimate. Dispatch moves stock to transit at cost. A sale credits bullion sales and GST output, debits the refiner receivable and cost of gold, and clears transit. A receipt clears the receivable to the bank, with TDS and TCS on the side. **[CA]** on TDS, TCS, and on whether refining charges deducted by the refiner are the right expense account. An expense debits the category and credits cash or bank. A void posts the reverse. Journals are append-only.

### Compliance

Needs: the purchase register (already the police-style list), KYC, Form 97, hold list, STR log, scale certificates, the audit log.

Watches: tickets over the PAN gate without PAN or Form 97 (now blocked), cash over the daily cap (already blocked), UTR reuse (already blocked), hold-list matches.

PMLA registration, whether cash paid out counts toward the Rs 10 lakh threshold, and any Gurugram licence for a buying desk remain **[CA/lawyer]**, as in the research.

### Marketing

Needs: source and UTM on the rate board and on the ticket, spend by channel by month, consent.

Watches: cost per won enquiry, revenue per rupee of spend, conversion. The audience file is only people who agreed to offers.

### Sales / CRM

Needs: the enquiry list (walk-in, call, WhatsApp, doorstep, website), follow-ups, the customer page (visits, value, items, purity, source, reason for selling).

Watches: leads this month, won, repeat visits. Patterns such as "repeat chain sellers in 122001, above Rs 2 lakh" are calculated from tickets that exist. A group of one or two is labelled an early pattern, not a segment to buy media against.

Zoho receives name, phone, source and store, and only when consent is on. No PAN, Aadhaar or bank account is sent.

### HR / staff

Needs: who belongs to which store, who is the runner, check-in and check-out, tasks for the day, buying totals by person for the month.

This is light on purpose. Payroll, PF and attendance under the Shops Act are not in the app. **[lawyer]** if you want the check-in to stand as the statutory muster.

### Management

Needs: the Today page, per store and consolidated: grams, payout, margin (owner), melt gap, gold in hand, receivables, cash, bank, leads and conversion.

The owner sees every store. A manager, the counter, field staff and the accountant are held to their store. Field staff still see only their own tickets. Counter staff do not see owner margin or ID photos. Those rules are unchanged.

## 3. More than one store

A store has a code, legal name, address, GSTIN, state code, phone, scale, XRF, voucher prefix, opening cash and its own rates. Tickets, lots, devices, vouchers, rate snapshots, expenses, leads, attendance, pickups and the cash account are stored against a store. Bank, GST output, capital and sales are company accounts, with the journal remembering which store the entry came from so profit can be cut by store.

Gurugram (`GGN`) is created on first start if it is missing. Existing tickets, vouchers, lots, payments, invoices, devices and rate snapshots are attached to it. Frozen rows (signed tickets, settled lots, payments, invoices, vouchers, rate snapshots) are updated with the freeze trigger off, then the trigger is turned back on. The update only fills a blank store. Voucher numbers already issued stay as they are. The old "one sequence per year for the whole company" rule becomes one sequence per store per year, which is what lets a second store start at 0001.

The launch form is the whole of "open a branch": identity, GSTIN, address, scale and XRF, first manager, opening cash, and an option to copy Gurugram's latest rates. The manager can sign in and take a ticket immediately after.

TEST data exists only when `SEED_DEMO=1`, only in a store coded TEST, and the morning pickup ignores that store and any refiner whose name starts with TEST.

## 4. Integrations that make sense in India

Already the right shape, still not connected, from the research: penny-drop (Razorpay or Cashfree) before a bank payout, Protean PAN check, DigiLocker for Aadhaar offline verification with only the last 4 stored. Do not connect a vendor that returns the full Aadhaar number into this database.

Worth adding when the books are trusted:

- Email and WhatsApp are pluggable URLs (`OUTBOUND_EMAIL_URL`, `OUTBOUND_WHATSAPP_URL`) plus optional bearer tokens. If the URL is empty, the app writes a log line and continues. The morning pickup uses that. Secrets are not written into the log.
- Zoho CRM by webhook, consent only.
- Tally XML and Zoho Books CSV for the journal. The CA's tool remains the filer.
- GSTR-ready sales extract for bullion invoices (HSN 7108, GST on the full value). E-invoicing above the turnover threshold is **[CA]**.
- Bank CSV import. A live bank feed (Account Aggregator or the bank's statement API) can replace the paste later. **[CA]** on which account is the bullion account.
- Vercel Cron for the 09:00 IST pickup. It refuses to run without `CRON_SECRET`.

Not worth building yet: a live MCX feed (the owner still publishes the rate, which is the control), in-app UPI payout (maker-checker and the bank's API, after penny-drop), and e-way bill generation (Chapter 71 treatment in Haryana is **[CA]**).

## 5. What was already in the app, and what this adds

The December research described an earlier gap (no KYC, no vouchers, no register). The app on the branch this was built from had already closed most of that. This section is the honest list.

### Already there, and left in place

- Tickets, items, tiered payout by pure-gold grams, rate snapshots that never change.
- KYC with PAN, optional Aadhaar last 4, Form 97 as an ID type, photos, 18+ check, consent.
- Two weighings, scale and XRF register, extra tests, melt versus estimate, variance approval.
- Signature, purchase voucher `PV/yy-yy/nnnn`, slip PDF, public verification.
- Cash cap per person per day, own-account check, UTR reuse block, exchange invoices.
- Lots, dispatch fields, settlement fields, bullion and exchange invoices, GST split.
- Purchase register, hold list, STR log, disputes, doorstep visit, rate hold.
- Roles, audit log, void with reason, frozen rows in the database.
- Reports: purchases, payments, margin for the owner, realised profit once a lot is settled.
- Mobile shell: bottom tabs and a More sheet.

### Added here

- Store, store switcher, launch wizard, existing rows moved to Gurugram without renumbering vouchers.
- Day open, checklist, day close with owner sign-off and gold-in-hand by purity.
- Refiner and dealer master, pickup job, hand-over signatures, settlement with TDS/TCS/UTR, receivables ageing.
- Double-entry ledger and the books pages, expense void-by-reversal, bank CSV match, Tally, Zoho, GSTR extract.
- Enquiries, follow-ups, public call-back with UTM, customer page, personas from real tickets, channel ROI, consent-only audience file, optional Zoho push.
- Today page for the owner and managers.
- Staff store, runner duty, check-in, month buying totals.
- Form 97 file required before signing when there is no PAN above the gate.
- Custody locked after payment, owner notes only, audited.
- Second weighing error on the form, not a browser pop-up.
- Rate publish bar and signature images adjusted so a 320px-wide phone does not scroll sideways or hide the last fields.

### Still not in the app

- Penny-drop, PAN API, DigiLocker, MCX/IBJA feed, bank payout API.
- Payroll, statutory attendance, PF.
- E-invoice IRN, e-way bill, filed GSTR.
- Automatic posting of historical journals is done when the server starts and when the books are opened, but the opening cash alignment happens when someone opens the day, not by inventing a drawer balance. **[CA]** should sign off the opening capital.
- A handling fee on refusal after melt is already recordable. Whether it is enforceable is **[lawyer]**, as in the research.

## 6. Questions still for a CA or a lawyer

These are the open points from the research. Nothing in this build answers them.

1. **[CA]** Does a purchase from an unregistered business (not an individual) still attract reverse charge, given the later narrowing of section 9(4)?
2. **[lawyer]** Does a buying desk in Gurugram need a municipal or police licence on top of the seller register?
3. **[CA/lawyer]** Does the PMLA Rs 10 lakh cash threshold count cash paid out to sellers?
4. **[CA]** What must the purchase voucher quote under Rule 159: the seller's PAN, Form 97, or both the bill-issuer's and the seller's?
5. **[CA]** Is any Rule 6DD-style exception still available for a seller with no bank account?
6. **[lawyer]** Can a melting charge on a refusal be enforced because it was in the signed estimate?
7. **[lawyer]** How do you reconcile eight-year book retention with DPDP minimisation when the fiduciary duties start?
8. **[CA]** Confirm TDS and TCS on a bullion sale to a refiner, and the account they should hit. The app posts them so the figures are not lost. It does not decide the section.
9. **[CA]** Confirm Haryana's e-way bill position for Chapter 71, and whether e-invoicing applies at Aarvines' turnover.
10. **[CA]** Review the opening capital entry created the first time a store's counted cash is brought onto these books.

## 7. Stolen-gold compliance

These checks sit on top of the rules that were already there: KYC is mandatory, Aadhaar is optional and only the last 4 digits are stored, PAN or Form 97 is required at Rs 2 lakh, cash is at most Rs 10,000 per person per day, payout goes only to the customer's own account, and purchases from individuals are not put on a GST invoice.

### Repeat sellers and structuring

The cash cap is still one day. On top of it, the app looks across days and stores for the same person. A person matches on phone, ID number, PAN, bank account, UPI, name plus date of birth, address, or the same customer-photo hash. There is no face-recognition model. Staff compare earlier photos by eye.

The owner sets the thresholds under Settings. The defaults are a shop choice, not a statute: 2 sales in 30 days, 3 in 90 days, cash on 2 days inside 7 days, cash at 90% of the daily cap twice, or 8 pieces of 3 grams or less. A match forces a manager to write what they checked before anyone signs, and it blocks cash. Pay by bank or UPI, or decline. Rolling cash for 7 and 30 days is kept with that decision. Declined tickets and sellers who leave are on the purchase register, with the reason.

### Holding period

Ordinary, unflagged purchases are melted the same day, in front of the customer, and the gold can join a refiner lot straight away. A flagged ticket waits before melting and before a lot. Flagged means a velocity or repeat-seller rule, cash just under the cap, many small pieces, a fuzzy identity match, a match on the police hold list, or a red flag ticked by staff. The quote and the purchase can still go ahead after a manager reviews them. The wait is `holdDays`, default 7, a shop setting rather than a law. Only the owner can cut it short, and the reason is written to the audit log. Settings has `holdAll`, off by default, which puts the wait back on every ticket.

The counter sees "Melt not available today, manager review". The voucher and the customer never see the flag or the reason. A flag added after the gold has already been melted is written to the audit log and does not start a new wait. Tickets that were given a wait date while unflagged are treated as ready: the date is ignored rather than deleted.

### Police

Owner and managers open a police enquiry: date, station, officer, rank, FIR or notice number, a photo of the notice, and what was asked for. They can search tickets and see whether gold is in a lot. The records pack is a PDF for a written request to produce documents. A seizure records the memo number and a photo, marks the ticket seized, takes it out of an open lot, and posts a journal: either a loss (expense against stock) or an amount due from the seller. Recovery is a later receipt. If the gold is returned, the owner reverses the write-off. The trial balance stays equal because every one of those entries is balanced.

A police hold needs the FIR and the station. Saving it searches past tickets and lots. A new ticket is checked against the hold list with the same identity match, not only an exact ID.

### Records the customer sees, and records they do not

The voucher states where the gold came from, prints a hallmark number when one was entered, and includes a declaration that the gold is not stolen. It does not mention risk flags, holds, or suspicious-transaction drafts. Those drafts are an owner-only page. Nothing on that page is sent to the seller. Exporting a draft does not file it with anyone.

Books are kept 8 years by default and the shorter PMLA-style set 5 years. Both are settings for the CA to confirm. Anonymising old rows needs the owner to type PURGE. Rows on a legal hold or a seizure are skipped. Aadhaar stays the last 4 digits.

Counter staff see masked ID numbers. ID photographs, police notices and seizure memos open only for the owner and managers, and each view is audited. The in-app page **What to do** has the counter checklist. The police checklist on that page is for the owner and managers.

### Preview database

Vercel preview deployments currently use the same `STORAGE_DATABASE_URL` and `STORAGE_POSTGRES_URL` as production. Do not point a preview at that database if the preview is running schema that production has not been asked to take. Give the Preview environment its own empty database and set, on Preview only:

- `STORAGE_DATABASE_URL`
- `STORAGE_POSTGRES_URL`
- `DATABASE_URL` and `POSTGRES_URL` if those are also set on the project

Leave Production unchanged until Abhay says the migration may run there. The schema is applied when the app starts, so the first request to a preview that still shares production would change the live database. Do not set `SEED_DEMO=1` on Preview or Production.

### Still open for a lawyer or a CA

11. **[lawyer]** How many days should gold sit before it is melted or sent to a refiner? 7 is only a suggested setting.
12. **[CA]** Confirm 8 years for the books and 5 years for the PMLA-style records, and whether cash paid out counts toward the Rs 5 lakh and Rs 10 lakh monthly reminders.
13. **[lawyer]** Is there a Haryana or Gurugram police order that changes the register, the holding period, or what must be produced?
14. **[lawyer/CA]** Does PMLA apply to this desk, and if it does, who files a suspicious transaction report and on what clock?
15. **[lawyer]** DigiLocker and an Aadhaar QR check are not connected. Identity strength is the documents and the photo the staff take.
