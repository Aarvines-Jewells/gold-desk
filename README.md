# Gold Desk

Gold-buying desk for a trading name of Aarvines Jewells Pvt Ltd: live payout rates for every purity, tickets, customer signature and a verifiable slip.

## What stage 1 does

- **Public rate board** (`/`): what is paid per gram for each purity, a payout calculator, auto-refresh every 15 seconds.
- **Payout rates** (`/app/rates`, owner only): one 24K market rate, one rule for all purities, and an optional override per purity.
  - Rules: pay a percent of gold value, deduct purity points (tunch), or a fixed Rs per gram.
  - Every publish is stored as a new, unchangeable snapshot.
- **Tickets** (`/app`): customer, items (gross weight, stone weight, purity), live quote, on-screen signature, decline.
- **Slip** (PDF) with a QR code that opens a public verification page (`/v/<code>`).
- **Roles**: owner, counter, field (sees own tickets only), accountant (read-only).
- Signed and declined tickets are frozen by database triggers, not only by the screens.

Not built yet: KYC capture, payout recording, owner override PIN, lots and dealer settlement, reports, audit log, offline drafts.

## How a quote is calculated

Gold content is 99.95% for 24K and karat / 24 x 99.95 for the rest (22K is 91.62%).

A tested purity is paid under the highest listed purity at or below it (80% is paid under the 18K rule).

| Rule | Payout per gram |
|---|---|
| Percent | market rate x tested purity x percent |
| Purity points | market rate x (tested purity - points) |
| Fixed | fixed rate x tested purity / the band's gold content |

The maths lives in `lib/pricing.ts` and is covered by `npm test`.

## Run locally

```bash
cp .env.example .env.local   # set SESSION_SECRET, OWNER_EMAIL, OWNER_PASSWORD
npm install
npm run dev
```

With `DATABASE_URL` empty, data is kept in a local file database under `.data/`. The owner account is created on first start from `OWNER_EMAIL` and `OWNER_PASSWORD`.

## Production

Set `DATABASE_URL` to a Postgres database (the schema is applied on start), plus `SESSION_SECRET` and `APP_URL`. The app refuses to start in production without `DATABASE_URL`.

## Checks

```bash
npm test          # payout maths
npm run typecheck
npm run lint
npm run build
```
