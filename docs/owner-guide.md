# Gold Desk owner's guide

This is the day-to-day guide for Abhay and the store managers. The longer operating picture is in `docs/business-os.md`.

## What you do each morning

1. Open Gold Desk on your phone and pick the store at the top. "All stores" is the consolidated view. Opening and closing a day, and adding an expense, need one store selected.
2. Go to **Day**. Count the cash in the drawer and enter it. If it does not match the cash book, write why. Tick the scale check only if the verification certificate is still in date.
3. Confirm today's payout rates under **Payout rates**. Each store has its own published rates. Signed tickets keep the rates they were signed on.
4. Work the checklist on the Day page: cash, rates, scale, gold in the safe, leads that are due.
5. Staff tap **Check in** on Day or Staff.

## Buying gold

The counter flow is unchanged: ticket, KYC, two weighings, XRF, signature, payout.

- Above Rs 2,00,000 with no PAN, the customer cannot sign until a photo of the **signed Form 97** is on the ticket. The upload stays available after the rest of KYC is locked.
- Cash is still capped at Rs 10,000 per person per day. The rest goes to their own account.
- After any money is paid, the custody trail locks. Only you can add a note, and that note is written to the audit log. Earlier lines cannot be edited or deleted.
- A missing second weighing shows a message on the form. It does not use a browser pop-up.

## Melting, lots and the refiner

1. Melt as you do today. A large drop in pure gold still needs your approval.
2. Paid gold is lotted on **Stock and lots**, one store per lot.
3. At 9:00 IST the app creates a pickup for every store that has gold ready (open lots, or paid gold not yet in a lot). It skips the TEST store. The runner gets an in-app notification. Email and WhatsApp go out only if you have set the URLs below.
4. On the pickup, sign the hand-over when the store gives the gold to the runner, and again when the runner gives it to the refiner. The second signature marks the lots as sent.
5. When the refiner pays, record fine gold, rate, taxable value, GST, any charges they deducted, the amount received and the UTR. TDS and TCS are there for your CA. Do not file from these fields until the CA confirms them.

## Closing the day

Only you can close. Count the drawer. The app expects: opening count, minus cash paid to customers, minus cash expenses, plus any melting charge taken in cash. A difference needs a reason. The close is your sign-off and is kept.

## Books

**Books** posts a journal for each purchase, payout, melt gap, dispatch, sale, settlement and expense. Trial balance, profit, and the balance sheet are there, for one store or all of them, and you can narrow profit to a ticket id or a lot id.

- Cash book and bank book are the journal lines for those accounts.
- Paste a bank CSV (date, narration, amount or debit/credit, and a UTR column) on the Bank tab. Lines match payouts and refiner receipts by UTR.
- Download Tally XML, Zoho CSV, or a GSTR sales file for melted-gold invoices. Purchases from individuals are not in the GST file.

The first time you open a store's day, a gap between the counted cash and the book is posted to capital (if you counted more) or to cash short (if you counted less). That is how a drawer that existed before these books is brought onto the ledger. Ask your CA to look at that opening entry.

## Launching a store

**Stores → Launch a store.** You enter the code, address, GSTIN if that branch has its own, the scale (class I or II, certificate, dates), the XRF name, the first manager's email and a temporary password, and the cash in the drawer. Tick "start from Gurugram's rates" if you want a board immediately. The new store can take tickets as soon as you save. Its purchase vouchers are `PV/CODE/26-27/0001`, so they do not collide with Gurugram's `PV/26-27/0001` series. Existing Gurugram vouchers are not renumbered.

## Customers and marketing

- The public rate page can take a call-back. The link's `utm_source`, `utm_medium` and `utm_campaign` are stored.
- **Enquiries** is the pipeline: walk-in, call, WhatsApp, doorstep, and the website. Follow-ups stay on the lead.
- **Customers** groups people by mobile number: visits, value, items. Patterns (value band, item, PIN, source) are calculated from those tickets.
- **Marketing** is what you spent on a channel against enquiries and signed value. Cost per won enquiry is blank until someone is won.
- The audience CSV includes only people who ticked offers. It has phone, name, PIN, value band and source. It does not have PAN, Aadhaar or bank details.

## Staff

**Staff** shows check-in, this month's buying by person, and today's open tasks. You can mark who does the morning pickup (duty: runner) and which store they belong to.

## What you must set before the new channels work

Leave them empty and the app still runs. It writes a log line instead of sending anything. Nothing here is a password baked into the code.

| Variable | What it does |
|---|---|
| `CRON_SECRET` | Vercel calls `/api/cron/pickup` at 09:00 IST with `Authorization: Bearer` this value. Without it the job refuses to run. |
| `OUTBOUND_EMAIL_URL` | Where to POST `{to, subject, text}` for pickup emails. |
| `OUTBOUND_EMAIL_TOKEN` | Optional bearer token for that URL. |
| `OUTBOUND_WHATSAPP_URL` | Where to POST `{to, text}` for WhatsApp or SMS. |
| `OUTBOUND_WHATSAPP_TOKEN` | Optional bearer token for that URL. |
| `ZOHO_CRM_WEBHOOK_URL` | Where to POST `{name, phone, source, store}` when someone agrees to offers. |
| `ZOHO_CRM_TOKEN` | Optional bearer token for Zoho. |
| `SEED_DEMO` | Set to `1` only on a test database. Creates a store called **TEST — Demo Store**. It is never mixed into Gurugram. Do not set this in production. |

## Stolen gold

Open **Settings** and look at **Stolen-gold checks**. An ordinary seller is melted the same day, in front of them, and that gold can go into a lot straight away. A flagged ticket waits before melting and before a lot. The wait defaults to 7 days. That number is your setting, not a law. Only you can shorten it, and you must write why. The reason is kept in the audit log. "Hold every ticket" is off. Turn it on only if you want the wait on every purchase again. The counter is told that melt is not available today. It is not told why, and the customer's voucher is not told either.

A seller who comes back often, pays cash just under Rs 10,000 on more than one day, or brings many tiny pieces is stopped from taking cash. A manager writes what they checked, then you pay their own bank account or you decline. The customer voucher does not say that this happened.

**Police** (you and managers) is where a written police request is logged. Search by name, phone, ID or ticket, download the records pack, and if they take gold, record the seizure memo. Choose whether the books show a loss or money the seller may owe. If the gold comes back, you reverse it. The cash book still balances.

**STR drafts** is yours alone. Do not mention it to the seller. Saving a draft does not send it to anyone.

**What to do** is the short version of the two procedures below.

### At the counter

Ordinary gold is melted the same day, in front of the seller. If the screen says melt is not available today, call the manager and do not explain why. Stop and call the manager if the seller will not say where the gold came from, is in a hurry, or does not care about the price. Look for a snapped clasp, fresh cuts, stones just removed, new tags, or a recent hallmark with no bill. Many small pieces, a return inside 30 days, or a question about how much cash they can take is recorded by the app. Do not help them stay under Rs 10,000. The photo on the ID must be this person. A different name on the bank account stops the payout. Under 18, or someone outside pressing them: do not buy. If they want cash only and refuse a bank payout in their own name, offer the bank payout or decline. Say nothing accusatory. Tick the red flags. Note the camera. You decide whether to call the police.

### When the police arrive

Be polite. Ask for the officer's name, rank, station, and the FIR or notice number, and for the request in writing. Call you. One person deals with them. Do not argue, do not hide a record, and do not contact the seller. Search **Police** and download the records pack. Find the CCTV for that time. Hand gold over only against a seizure memo that lists the weight, purity and bag number, and record that memo in the enquiry so the books take the gold out of stock. If it was already melted or sent to a refiner, say so and give the lot number. Do not hand over other gold as a substitute without a written order and a call to your lawyer. Put the person on the hold list with source Police, the FIR and the station. Keep the file for at least 8 years, or longer if your CA says so.

## Preview database

Do not let a Vercel preview share the production database while this release is unmerged. On the Preview environment only, point `STORAGE_DATABASE_URL` and `STORAGE_POSTGRES_URL` (and `DATABASE_URL` or `POSTGRES_URL` if those are set) at a separate empty database. Leave Production as it is until you say the new tables may be created there. The app applies its schema on the first request, so opening a preview that still uses production would change the live shop data. Never set `SEED_DEMO=1` on Preview or Production.

## What this release does not do

Gold-loan / pledge release is not in this release.

Penny-drop, PAN verification and bank payouts run in test mode until the provider keys in `.env.example` are set. Live IBJA/MCX sync is optional; a manual 24K rate can still be saved and pushed to branches. DigiLocker is not connected. The books are an operational ledger for the desk, not a filed return. GST on the margin scheme, RCM on business sellers, TDS, TCS and e-invoicing stay with your CA. See the questions at the end of `docs/business-os.md`.

## Multi-branch desk

- **Treasury**: cash float min/max, HQ top-up request → approval → disbursement, inter-branch cash/gold vouchers (dispatch, in transit, receive), hub lots and transit manifests.
- **Approvals**: payouts and top-ups above the maker's rupee limit wait for a different person.
- **Radar / Alerts / Hedge**: branch matrix, stale rates and calibration reminders, unhedged gold.
- **Security**: optional store IP allowlist and geofence, TOTP, session revoke.
- Close the day only after two people have signed the vault handover.
