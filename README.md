# Charity Bazaar POS

**Offline-first point of sale and barcode price tags for a children's shelter charity bazaar**

Three people at the register, one cash drawer, internet that can drop: this system lets a charity bazaar in Jundiaí,
Brazil, sell with barcodes, and it is designed to close the day in minutes and produce the monthly report without
retyping anything.

[![CI](https://github.com/levimbraga/charity-bazaar-pos/actions/workflows/ci.yml/badge.svg)](https://github.com/levimbraga/charity-bazaar-pos/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Cloudflare Workers + D1](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-f38020)
![PWA](https://img.shields.io/badge/PWA-offline--first-5a0fc8)

![The register in the middle of a sale: three items scanned, total and payment buttons](docs/screenshots/01-register-sale.png)

> The user interface is in Brazilian Portuguese, the language of the people who use it. Everything else in this
> repository is in English, except the operator documentation in [`docs/pt-BR/`](docs/pt-BR/).

## Contents

[The organization](#the-organization) · [How this started](#how-this-started) · [The problem](#the-problem) ·
[The solution](#the-solution) · [What it does](#what-it-does) · [Screenshots](#screenshots) ·
[Architecture](#architecture) · [Engineering highlights](#engineering-highlights) · [Testing](#testing) ·
[Impact](#impact) · [Getting started](#getting-started) ·
[Deploying for another nonprofit](#deploying-for-another-nonprofit) · [Security & privacy](#security--privacy) ·
[Status & roadmap](#status--roadmap) · [Documentation in Portuguese](#documentation-in-portuguese) ·
[Support the organization](#support-the-organization) · [Author](#author) · [License](#license) · [Sources](#sources)

## The organization

**Casa Transitória Nossa Senhora Aparecida** is a nonprofit in Jundiaí (São Paulo, Brazil), founded in 1982. It
shelters children and adolescents, from newborns to 17 years and 11 months old, who are in vulnerable situations and
are referred by the Conselho Tutelar (the child protection council) or by the Vara da Infância (the children's court).

It is funded by an agreement with the Prefeitura de Jundiaí (the city government) and by donations from the public and
from companies. Its **charity bazaar** sells donated items, and the bazaar's proceeds help fund the shelter.

## How this started

I contacted nonprofits in Jundiaí offering to build software for free. The shelter's bazaar answered: its coordination
had wanted a barcode register for years, but off-the-shelf systems did not fit. They described how pricing, sales and
closing work today, and the system was designed around that, starting from the two things they called essential: a
fast register and printed price tags.

## The problem

The bazaar is a store of about 300 m² that serves 200 to 300 customers a day. Today:

- **Pricing is by hand.** Around 300 donated items a day are priced by hand, written on the back of a pre-printed paper
  tag and attached with a tag gun.
- **Up to three people serve customers at the same time from one shared cash drawer.** Each sale is added up by hand
  and written in a shared notebook, split into cash and card.
- **Closing is manual.** Closing the day means adding up the notebook by hand: the cash column must match the drawer
  (minus the change float), and the card column must match the card machine's total.
- **The month is typed twice.** The coordination retypes the notebook into a spreadsheet to report to the shelter's
  board.
- **Off-the-shelf point-of-sale systems did not fit:** they require registering every item in an inventory, and the
  bazaar sells thousands of different donated items, from clothes and shoes to electronics and home goods.

## The solution

- **Price tiers instead of inventory.** Every item goes into one of five price tiers (R$ 5, 10, 15, 20 and 30, in
  Brazilian reais), and each tier has one barcode (`BZ001` … `BZ005`). There is no product catalogue: scanning the tag
  is enough to know the price.
- **Tags made by a print shop.** The system generates the print-ready art of each tier's tag (price, barcode and the
  bazaar's contacts), so tags can be ordered in bulk from a print shop, already printed with the price and barcode,
  instead of written by hand one by one. This is the plan: the print shop still has to confirm the files and print a
  proof. Plain A4 label sheets are a fallback for an ordinary printer.
- **Three terminals, one cash day.** Up to three computers sell at the same time against a single shared day, with one
  drawer, cash withdrawals and top-ups, operator changes and cancellations with a reason.
- **Offline-first.** Every sale is saved on the computer first and synced in the background. The register keeps
  selling when the internet drops, and nothing is lost when it comes back.
- **One consolidated closing with a blind count.** At the end of the day, someone counts the cash, the card machine
  total and the Pix (instant payment) total _before_ seeing what the system expected, then sees the difference for each
  payment method and each computer.
- **Monthly report in Excel.** Day by day, by payment method, with the previous month for comparison: no retyping.
- **Admin panel on the phone.** The coordination follows the day live, closes a day someone forgot open, changes price
  tiers and pairs new computers, from a mobile browser.

## What it does

**At the register**

- Opening the day: the first terminal sets the change float; the others join the same day.
- Selling by scanner, by the tier buttons or with a custom price.
- Payments in cash with change, debit, credit, Pix, or split between them.
- Undo of the last sale for 10 seconds; cancelling any sale with a reason, from any terminal.
- Changing the operator; cash withdrawals and top-ups with a reason.
- An offline indicator and a counter of sales not sent yet.
- Printing A4 label sheets for a price tier, as a fallback to the print-shop tags.

**Closing the day** (one closing for all terminals, in four steps)

1. Every computer has sent its sales (a computer that is offline can be left out on purpose, and the closing says so).
2. Blind count of the cash in the drawer.
3. The total of one or more card machines, and the Pix total (optional).
4. The check: expected versus counted, per payment method and per computer, with a recount if needed.

Sales that arrive after the closing (from a computer that was offline) enter the day marked as late. They are never
lost.

**Admin panel** (`/admin`, on a phone or a computer)

- **Today:** the day live, per payment method and per computer.
- **Month:** day by day, with the previous month; export to Excel, CSV or print.
- **Days:** any past day, including closing a day that was forgotten open.
- **Price tiers:** create, change the price, name and colour, switch off.
- **Computers:** pair a new one with a one-time code; take a lost computer out of the bazaar.
- **Tags:** the contacts and size of the tag, and the files for the print shop.
- **Settings:** the bazaar's name, the PIN of the terminals and the panel password.
- **Backup:** a full copy of the data.

## Screenshots

All screenshots come from a local database with fictitious data (`pnpm screenshots`).

|                                                                                                                             |                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Register with three items in the cart and the total](docs/screenshots/01-register-sale.png)                               | ![Sale recorded, showing the change to give back and an undo button](docs/screenshots/02-change.png)                                          |
| **Sale.** Scan the tag; the price comes from the tier.                                                                      | **Change.** Shown big after the sale, with an undo.                                                                                           |
| ![Payment split between Pix and cash](docs/screenshots/03-split-payment.png)                                                | ![Warning shown when a tag is scanned while the payment window is open](docs/screenshots/04-scan-warning-window-open.png)                     |
| **Split payment.** Part Pix, part cash, with change.                                                                        | **Scan guard.** A scan with a window open never becomes a typed amount.                                                                       |
| ![Closing step 1: the state of each computer](docs/screenshots/05-closing-1-computers.png)                                  | ![Closing step 2: counting the cash](docs/screenshots/06-closing-2-cash.png)                                                                  |
| **Closing, step 1.** Every computer has sent its sales.                                                                     | **Step 2.** Count the cash, blind.                                                                                                            |
| ![Closing step 3: card machine and Pix totals](docs/screenshots/07-closing-3-card-and-pix.png)                              | ![Closing step 4: expected versus counted, per method](docs/screenshots/08-closing-4-check.png)                                               |
| **Step 3.** Card machine and Pix totals.                                                                                    | **Step 4.** Expected versus counted.                                                                                                          |
| ![Printable summary of the day](docs/screenshots/09-day-summary.png)                                                        | ![Admin panel on a phone: today](docs/screenshots/10-panel-today-mobile.png)                                                                  |
| **Day summary,** ready to print.                                                                                            | **Admin panel, phone:** today.                                                                                                                |
| ![Admin panel on a phone: the month](docs/screenshots/11-panel-month-mobile.png)                                            | ![Monthly report on a computer](docs/screenshots/12-monthly-report.png)                                                                       |
| **Admin panel, phone:** the month.                                                                                          | **Monthly report,** exported to Excel or CSV.                                                                                                 |
| ![Print-shop tag art with fictitious contacts](docs/screenshots/13-tag-art.png)                                             | ![Pairing a new computer with a six-digit code](docs/screenshots/14-pairing.png)                                                              |
| **Tag art** for the print shop (fictitious contacts).                                                                       | **Pairing** a computer with a one-time code.                                                                                                  |
| ![Register offline: the header shows three sales waiting to be sent for 12 minutes](docs/screenshots/15-sync-indicator.png) | ![Help screen: what to do when something goes wrong, and the support contact](docs/screenshots/16-something-went-wrong.png)                   |
| **Offline:** selling goes on; the header counts what is not sent yet.                                                       | **Plan B:** value buttons, keep selling offline, other registers, the notebook; then WhatsApp the contact set in the panel (fictitious here). |

## Architecture

```mermaid
flowchart LR
  subgraph Bazaar["Bazaar (may be offline)"]
    direction TB
    T1["Terminal 1<br/>PWA + IndexedDB"]
    T2["Terminal 2<br/>PWA + IndexedDB"]
    T3["Terminal 3<br/>PWA + IndexedDB"]
  end
  Phone["Admin panel<br/>(phone browser)"]
  subgraph Cloudflare
    W["Worker (Hono)<br/>API + static app"]
    D[("D1<br/>SQLite")]
  end
  T1 & T2 & T3 -- "outbox: push ops /<br/>pull changes" --> W
  Phone -- "HTTPS, session cookie" --> W
  W --> D
```

**Stack.** TypeScript everywhere (strict). The register and the panel are one React 19 + Vite PWA (Tailwind CSS,
Dexie over IndexedDB, Workbox service worker). The API is a [Hono](https://hono.dev) app on a Cloudflare Worker with a
D1 (SQLite) database; the same Worker serves the static app, so there is one origin and no CORS. Business rules live in
`packages/domain`, a pure TypeScript package with no browser or database code, validated with Valibot and shared by
both sides: the closing and the monthly report are computed by the same file in the browser and on the server. PDFs
are made in the browser with pdf-lib; the Excel file is written as Office Open XML and zipped with fflate. Tests use
Vitest (including `@cloudflare/vitest-plugin`, which runs the API inside the real Workers runtime) and Playwright.

**Why offline-first.** Internet access at the bazaar cannot be guaranteed, and a queue of customers cannot wait for
it. So the terminal never asks the server for permission to sell: the sale is committed locally, in the same IndexedDB
transaction as its entry in an outbox, and the outbox syncs when it can. Only closing the day needs the server,
because it is the moment when all terminals must agree.

**Why Cloudflare.** The free plan covers the bazaar's volume with no server to maintain and nothing to pay, and it does
not pause a project for inactivity (the bazaar closes on holidays). The cost is a hard limit of 10 ms of CPU per
request, which shaped the code (see [Engineering highlights](#engineering-highlights)).

**Data model.** `price_tiers` (code, price, colour), `terminals` (paired computers, with a hashed token),
`cash_days` (one per calendar day in São Paulo, shared by every terminal, with the closing and its summary),
`cash_day_openings` (who opened, with how much change, on which terminal), `sales` → `sale_items` and `payments`,
`cash_movements` (withdrawals and top-ups), `settings`, and the operational tables `pairing_codes`, `admin_sessions`,
`login_attempts` and an append-only `audit_log`. Money is always an integer number of cents. There is no customer data
at all.

**Sync protocol.** Each terminal records operations (`sale.create`, `sale.cancel`, `movement.create`, `day.open`, …)
with a client-generated id and pushes them in batches. The server applies each operation idempotently, so a retry
never duplicates a sale, and it never silently drops one: anything it refuses (a sale dated in the future, for
example) comes back as a problem that stays visible on the terminal's sync screen. Terminals pull changes with a cursor
over a global sequence number written in the same transaction as every change, so a pull never misses one. Undo is
available for 10 seconds; sending waits 15 seconds, so an undone sale is never sent. If the sale has already left
(opening the closing screen releases the wait), an undo is recorded as an ordinary cancellation instead.

### A sale while offline

```mermaid
sequenceDiagram
  autonumber
  participant P as Person at the register
  participant T as Terminal (PWA)
  participant DB as IndexedDB
  participant W as Worker API
  participant D as D1
  participant O as Other terminals
  P->>T: Scan tags, take payment
  T->>DB: One transaction: sale + outbox entry
  T-->>P: Sale recorded, change on screen
  Note over T,W: Internet is down: the outbox waits, selling goes on
  T->>W: Internet back: push a batch of operations
  W->>D: Apply each operation idempotently, in one transaction
  W-->>T: Accepted, with the new sequence number
  T->>DB: Clear the sent outbox entries
  O->>W: Pull changes since their cursor
  W-->>O: The new sale
```

### Closing the day

```mermaid
sequenceDiagram
  autonumber
  participant P as Person closing
  participant T as Terminal or panel
  participant W as Worker API
  participant D as D1
  participant O as Other terminals
  T->>W: Has every terminal sent everything?
  W-->>T: Status of each terminal
  P->>T: Blind count of the cash
  P->>T: Card machine totals and Pix (optional)
  T->>W: Preview with the counts
  W-->>T: Expected vs counted, per method and per computer
  P->>T: Confirm the closing
  T->>W: Close, with a closing id and the totals the person saw
  W->>D: One transaction: recompute, compare with the totals seen, close
  W-->>T: Closed (a retry with the same closing id gets the same answer)
  O->>W: Pull changes
  W-->>O: The day is closed: later sales are marked as late
```

### Repository layout

```text
apps/web/            The PWA: the register and the admin panel (/admin)
  src/db/            IndexedDB (Dexie): schema, migrations and repositories
  src/sync/          Outbox, sync engine and retries
  src/features/      One folder per register screen
  src/admin/         The admin panel
  src/tagArt/        Print-shop tag art: PDF and preview
  e2e/               Playwright end-to-end tests and the screenshot generator
  e2e-staging/       A full day against the deployed staging environment
apps/api/            The Cloudflare Worker (Hono) and the D1 migrations
  test/              Integration suites, run in the Workers runtime
  testing/           The same suites on Node + SQLite, and the script tests
  scripts/           Deploy, smoke check, password, CPU measurement, staging clean-up
packages/domain/     Pure business rules shared by the app and the API
docs/                Screenshots and the Portuguese documentation (docs/pt-BR/)
```

### Key design decisions

The reasons come from the [design notes](docs/pt-BR/dev-notes/decisions.md) (in Portuguese).

| Decision                                      | Why                                                                                                                               | Trade-off                                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Price tiers instead of inventory              | Donated items are all different; registering each one does not fit the bazaar                                                     | No per-item data: reports show tiers and amounts, not products                             |
| Offline-first with an outbox                  | A sale never waits for the network                                                                                                | A sale not sent yet exists only on that computer until it syncs                            |
| One shared cash day per date, with a fixed id | Terminals that open the same day offline get the same day (the id is the date in São Paulo)                                       | One closing per date; a day forgotten open has to be closed later in the panel             |
| Money in integer cents                        | No floating-point errors in totals, change or exports                                                                             | Every input and output converts between "12,50" and 1250                                   |
| Client-generated ids, idempotent operations   | Retries after a lost response never duplicate a sale                                                                              | The server keeps every operation id                                                        |
| One-way state transitions                     | A sale can be cancelled but never un-cancelled; a closed day never reopens; a sale counted in a closing cannot be cancelled later | Mistakes are fixed with a new record, not by editing the old one                           |
| Blind count                                   | The person counts the drawer before seeing the expected amount                                                                    | One more step; a recount is allowed and recorded                                           |
| Server-side closing in one transaction        | Includes every terminal's sales and refuses if the totals changed since the person checked them                                   | Closing needs the internet (selling does not)                                              |
| Cloudflare free plan                          | No server to maintain, nothing to pay, no pausing for inactivity                                                                  | 10 ms of CPU per request: cheaper password hashing with rate limiting, paginated responses |
| No customer data                              | Nothing personal to protect or leak                                                                                               | No receipts by email and no customer history                                               |

## Engineering highlights

- **A property test of the whole sync.** Three simulated terminals run 300 random operations against the real server
  code (over `node:sqlite`), through a network that drops requests, loses responses after the server did the work,
  delivers them twice and returns error pages, while terminals go offline. It runs with 9 fixed seeds. The property: in
  the end every sale exists on the server exactly once, nothing cancelled comes back, the three terminals and the
  server show the same day to the cent, and nothing is left in any outbox.
- **Finding a race that only appeared on slow networks.** Three terminals opening the day at the same moment sometimes
  showed a false "no connection" warning. Before the fix, the existing tests repeated without added latency passed
  **800 of 800** times: the local server answered too fast. Adding random latency (0.2–0.9 s per response) and random
  click timing made **49 of 123** runs fail, which pointed at the cause: the screen read the sync state from before the
  click. After the fix, **1,040 of 1,040** runs passed (including runs with the CPU slowed down 4×).
- **Living within 10 ms of CPU per request.** The free plan stops a Worker after 10 ms of CPU. Every route was measured
  on staging with `wrangler tail` (most routes had medians of 1–6.5 ms); the admin password hash was tuned to about 4 ms with rate limiting
  to compensate; large responses are paginated. The two routes that exceeded it once each in staging measurements
  (14 ms and 11 ms), pairing and closing, were reduced to fewer database round trips and made safe to cut at any point
  and repeat. Tests cut each request before and after every database trip and check that the result is either
  untouched or complete.
- **Barcodes verified from the PDF.** The tag art and label PDFs are rendered back to pixels in the tests (at 300 and
  600 dpi) and every barcode is decoded with ZXing, so a layout change cannot silently produce a tag the scanner cannot
  read.
- **Independent review.** At the end of each phase, separate AI reviewer agents with a fresh context reviewed the data
  flow, the API's security (including a stolen terminal) and the usability; their findings and what was fixed or
  deliberately left are recorded in the [development notes](docs/pt-BR/dev-notes/).
- **Tested where it runs.** The API's integration suites run twice: inside the real Workers runtime with a local D1, and
  on Node over SQLite, and must agree. The end-to-end tests drive three browsers against `wrangler dev`.

## Testing

Counted on 9 December 2026 with `pnpm test` and `playwright test --list`.

| Level                    | Tool                                                  | What it covers                                                                                 | Tests            |
| ------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------- |
| Domain unit tests        | Vitest                                                | Money, cart, payments, closing, cash day, reports, labels, tag art, schemas                    | 320              |
| API integration          | Vitest in the Workers runtime + D1, and Node + SQLite | Pairing, sync, closing, admin panel, security, cut-and-retry; the same suites in both runtimes | 153 (77 + 76)    |
| Deployment scripts       | Vitest on Node                                        | Deploy, staging clean-up, password script, warm-up                                             | 22               |
| Web logic                | Vitest + fake IndexedDB                               | Repositories, migrations, sync engine, retries, Excel export, scan guard, tag PDFs             | 172 (1 skipped)  |
| Web components           | Vitest + Testing Library (jsdom)                      | Sale screen and scanner, payment window, admin panel, configuration, cancel dialog             | 73               |
| Property-based sync test | Vitest against the real server code                   | 3 terminals, 300 random operations, hostile network, 9 seeds                                   | 10               |
| End-to-end               | Playwright (Chromium) against `wrangler dev`          | Full flows with up to three browsers at once, offline, closing, panel, labels, accessibility   | 42 (in 14 files) |
| Staging end-to-end       | Playwright against the deployed staging               | A whole day with three computers on the real infrastructure, cleaned up afterwards             | 1 (run by hand)  |

The skipped test only saves a sample spreadsheet for manual inspection.

### Scenarios we test

- **Money:** parsing amounts like "1.234,56"; change; split payments; amounts as integer cents, never floats.
- **Register:** scanning the same tag twice gives quantity 2; a scan with the payment window open never becomes an
  amount or finishes the sale; slow scanners; unknown codes; a switched-off tier still reads; undo; a sale in progress
  survives a page reload.
- **Sync:** 3 terminals, 300 random operations, dropped requests, lost responses, duplicated deliveries; a terminal
  goes offline and comes back; a sale cancelled from another terminal; selling after the closing.
- **Closing:** blind count; more than one card machine; Pix optional; withdrawals and top-ups; a terminal still offline
  at closing; late sales after the closing; a sale arriving during the check; a closing cut mid-request and retried; a
  forgotten day.
- **Security:** a pairing code works once and expires after 10 minutes; a switched-off terminal is refused at once; a
  terminal token does not open the admin panel; the panel locks after repeated wrong passwords; input validation
  (negative amounts, fractional quantities, payments that do not add up).
- **Exports and tags:** the Excel file read back, with `SUM` formulas and real dates; CSV in Brazilian format
  (semicolons, decimal comma, BOM); tag PDFs in real size; barcodes decoded from the rendered PDF.
- **Performance:** CPU time per route measured on staging (`pnpm measure:staging`); the register stays within its time
  budget after a full day of sales, also with the CPU slowed down 4×.

### How to run them

```bash
pnpm test                                   # domain, API (both runtimes), web
pnpm test:e2e                               # Playwright end-to-end (pnpm exec playwright install, the first time)
STAGING_URL=https://caixa-bazar-staging.<your-account>.workers.dev pnpm test:staging   # needs the staging panel password
```

`pnpm test:staging` is deliberately light (5 sales). `pnpm measure:staging` is heavy (about 1,000 sales) and asks you to
type `MEDIR` first. **Do not run heavy tests on staging on a day the bazaar is open: the daily D1 limit is per account
and shared with production.**

## Impact

The system is ready for its pilot at the bazaar. The impact below is expected, not measured yet.

| Today                                         | With the system                                                 |
| --------------------------------------------- | --------------------------------------------------------------- |
| ~300 handwritten tags a day                   | Pre-printed tags, one design per price tier                     |
| Sales added up in a notebook, by three people | Every sale recorded with time, terminal and method              |
| Closing by hand                               | Blind count with the difference per method                      |
| Monthly spreadsheet typed from the notebook   | Excel file downloaded from the panel                            |
| Monthly totals depend on a notebook           | Every day's totals saved in the cloud and exported in one click |

### How we will measure it

We will compare a few weeks before and after the pilot, and publish the results here afterwards:

- **Time per sale:** median time from the first scan to the recorded sale (from the sales' own timestamps), and the
  length of the queue at peak hours (observed).
- **Closing accuracy:** the difference between counted and expected cash per day, and the time it takes to close.
- **Pricing effort:** hours spent tagging items per day.
- **Reporting effort:** hours spent on the monthly report.
- **Reliability:** sales recorded while offline, and any sale lost or duplicated (the target is zero).
- **Feedback:** a short questionnaire to the people at the register.

### Who it helps

- **The people at the register:** one screen, big buttons, and the scanner does the adding up.
- **The bazaar's coordination,** which gets the day's numbers on a phone and the month in Excel.
- **The customers,** with shorter lines.
- **The shelter,** which gets a clear, auditable record of what the bazaar raises.
- **Other nonprofits** with a donation store: the name, contacts and prices are set in the panel.
- Indirectly, the children and adolescents at the shelter, since the bazaar is one of its sources of funding.

### Cost

- **Infrastructure: zero**, on the Cloudflare free plan. D1 allows 100,000 rows written a day **per account**, so
  staging and production share it. Rows written as D1 reports them (`meta.rows_written`, indexes included), measured
  by `apps/api/test/suite-writes.ts` on the Workers runtime:

  | Action                                     | Rows written |
  | ------------------------------------------ | -----------: |
  | A typical sale (5 items, 1 payment)        |           11 |
  | Cancelling a sale                          |            6 |
  | A sync cycle with nothing new              |            0 |
  | Opening the day / another register joining |       11 / 7 |
  | Closing the day (preview + close)          |            5 |
  | A register reporting while someone looks¹  |            1 |

  A bazaar day (300 sales, 3 registers, 7 hours of sync every 10 s, 5 cancellations, the closing screen open 10 minutes
  and the panel open for an hour) comes to **about 4,400 rows, 4.4% of the daily limit**. Before December 2026 every
  sync cycle wrote the register's "last seen" time and each item wrote two rows (about 13,000 a day); a test now fails
  if an empty cycle writes anything.

  ¹ Registers record their contact only while someone looks at how they stand (closing screen, panel), at most every
  15 s.

  Reads: at most about 1.5 million rows with the panel open all day, 30% of the limit of 5 million. Storage on the free
  plan is 500 MB per database. If a limit is ever reached, the registers keep selling and say "Os dados vão ser enviados
  mais tarde" ("the data will be sent later"); everything goes once the limit resets at 00:00 UTC. **Do not run heavy
  tests on staging on a day the bazaar is open**: the daily limit is shared with production. Limits from the Cloudflare
  documentation ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
  [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
  [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)), checked in December 2026.

- **Hardware:** one USB barcode scanner per register computer. A printer is optional (A4 label sheets and the day
  summary). See [`docs/pt-BR/compras.md`](docs/pt-BR/compras.md).

### Sustainability

- The Cloudflare account belongs to the institution's email, not to a volunteer's.
- There is no server to maintain or update.
- Step-by-step documentation for non-programmers, in Portuguese.
- The name, contacts, tag size, price tiers and PIN are set in the panel, without touching the code.
- Open source, so another volunteer can continue the work.

## Getting started

Requirements: [Node.js](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io). Everything runs locally; no cloud
account is needed.

```bash
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # local server variables (keeps apps/api/.env out of wrangler dev)
pnpm --filter @charity-bazaar-pos/api db:migrate:local
pnpm admin:set-password                            # choose the admin panel password (14+ characters)
pnpm build
pnpm --filter @charity-bazaar-pos/api dev
```

- Register: <http://localhost:8787>
- Admin panel: <http://localhost:8787/admin>

To pair a terminal, open the panel, go to _Computadores → Adicionar computador do caixa_, and type the six-digit code
on the register. To try three terminals on one computer, use three Chrome profiles. For live reload while editing, keep
the server above running and run `pnpm dev` (<http://localhost:5173>); the register then shows a panel that simulates
the barcode scanner.

| Command            | What it does                                                               |
| ------------------ | -------------------------------------------------------------------------- |
| `pnpm typecheck`   | TypeScript, every package                                                  |
| `pnpm lint`        | ESLint (including architecture rules) and a check for invisible characters |
| `pnpm test`        | Unit and integration tests (domain, API in two runtimes, web)              |
| `pnpm test:e2e`    | Playwright end-to-end tests against `wrangler dev`                         |
| `pnpm screenshots` | Regenerates the screenshots in `docs/screenshots/`                         |

## Deploying for another nonprofit

The system is not tied to this bazaar: its name, the contacts printed on the tags, the tag size and the price tiers are
all set in the admin panel. To run your own:

1. **Create a Cloudflare account** with the organization's email (not a volunteer's personal one), and turn on
   two-factor authentication. The free plan is enough.
2. **Create an API token** (template _Edit Cloudflare Workers_, plus _Account → D1 → Edit_) and save it with the
   account id in `apps/api/.env`, which git ignores:

   ```
   CLOUDFLARE_API_TOKEN=
   CLOUDFLARE_ACCOUNT_ID=
   ```

3. **Create the databases and your local deployment config.** The ids of your account stay in
   `apps/api/wrangler.local.jsonc`, which git ignores:

   ```bash
   cp apps/api/wrangler.example.jsonc apps/api/wrangler.local.jsonc
   pnpm --filter @charity-bazaar-pos/api exec wrangler d1 create caixa-bazar-staging
   # paste the database_id into wrangler.local.jsonc, replacing <your-staging-d1-database-id>
   ```

4. **Publish to staging, set the panel password and check it:**

   ```bash
   pnpm deploy:staging                          # typecheck, tests, build, migrations, deploy
   pnpm admin:set-password --env staging
   pnpm smoke https://caixa-bazar-staging.<your-account>.workers.dev
   ```

5. **Set up the panel** at `https://caixa-bazar-staging.<your-account>.workers.dev/admin`: your bazaar's name
   (_Configurações_), the contacts and size of your tags (_Tags_), your price tiers (_Faixas_) and the PIN of the
   terminals; then pair each register computer.
6. **Production** is the same steps with the Worker `caixa` and the database `caixa-bazar-production`
   (`wrangler d1 create caixa-bazar-production`, id in `wrangler.local.jsonc`), then `pnpm deploy:production`, which
   asks for confirmation. The register computers use `https://caixa.<your-account>.workers.dev`.

The full step-by-step guide, written for non-programmers, is in Portuguese in
[`docs/pt-BR/README.md`](docs/pt-BR/README.md#6-publicar-passo-a-passo-para-leigos), including the rehearsal with three
computers and how to restore data.

## Security & privacy

- No customer data is collected: a sale is items, amounts and payment methods.
- Terminals pair with a one-time code and then use a random 256-bit token; the server stores only hashes. The admin
  password is a PBKDF2 hash, and sign-in attempts are rate limited.
- Secrets (API token, password hash) live in Cloudflare and in files that git ignores. This repository and its history
  contain no secrets, no account ids and no personal data of customers, staff or volunteers; every screenshot and test
  uses fictitious data.

Please report vulnerabilities privately, as described in [`SECURITY.md`](SECURITY.md).

## Status & roadmap

**Status:** feature-complete for the pilot. Staging is deployed and tested; production and the in-store rehearsal with
the bazaar's own scanners, printer and print-shop tags are next.

**Next:** run the pilot and publish the measurements above; re-measure the CPU time of pairing and closing on staging;
tune the tag art with the first print-shop proof.

**Out of scope, on purpose:** inventory control, fiscal receipts (nota fiscal) and integration with the card machine
(the payment is taken on the machine; the register only records it). Keeping these out is what keeps the system simple
enough for the people at the register.

## Documentation in Portuguese

- [`docs/pt-BR/README.md`](docs/pt-BR/README.md): the complete manual (running, testing, deploying, the scanner,
  labels, the bazaar day, data recovery, known limitations).
- [`docs/pt-BR/guia-do-operador.md`](docs/pt-BR/guia-do-operador.md): the one-page guide for the people at the
  register.
- [`docs/pt-BR/compras.md`](docs/pt-BR/compras.md): what to buy (scanner, printer, labels).
- [`docs/pt-BR/dev-notes/`](docs/pt-BR/dev-notes/): plans, progress log, design decisions and open questions.

## Support the organization

If you would like to help the shelter directly, you can donate items to the bazaar or contact the institution:

- Casa Transitória Nossa Senhora Aparecida, Avenida Carlos Sales Block, 845 – Anhangabaú, Jundiaí – SP, Brazil
- Phone: +55 11 4586-7940
- Bazaar on Instagram: [@bazar.casatransitoria](https://www.instagram.com/bazar.casatransitoria/)

This project is independent volunteer work and does not collect donations.

## Author

Built pro bono by **Levi Braga** ([@levimbraga](https://github.com/levimbraga)), a volunteer and Computer Science
student.

Thanks to Casa Transitória Nossa Senhora Aparecida and to the bazaar's team of volunteers for their time and trust.

Built with the help of AI coding assistants (Claude Code).

## License

[MIT](LICENSE) © 2026 Levi Braga

## Sources

Information about the organization comes from:

- Tribuna de Jundiaí, [Trabalhos em prol da Casa Transitória de Jundiaí no Espaço Maxi Comunidade](https://tribunadejundiai.com.br/cidades/jundiai/trabalhos-em-prol-da-casa-transitoria-de-jundiai-no-espaco-maxi-comunidade/)
- Tribuna de Jundiaí, [Amarela Ilustra e Saci Tintas: projeto de renovação da Casa Transitória de Jundiaí](https://tribunadejundiai.com.br/cidades/jundiai/amarela-ilustra-e-saci-tintas-projeto-de-renovacao-da-casa-transitoria-de-jundiai/)
- Tribuna de Jundiaí, [Ajude as crianças da Casa Transitória na volta às aulas](https://tribunadejundiai.com.br/educacao/ajude-as-criancas-da-casa-transitoria-na-volta-as-aulas/) (address)
- Tribuna de Jundiaí, [Família Acolhedora: crianças e adolescentes em Jundiaí](https://tribunadejundiai.com.br/cidades/jundiai/familia-acolhedora-criancas-e-adolescentes-em-jundiai/) (phone)
