# Charity Bazaar POS

**Offline-first point of sale and barcode price tags for a children's shelter charity bazaar**

Three volunteers, one cash drawer, no reliable internet: this system lets a charity bazaar in Jundiaí, Brazil, sell
with barcodes, close the day in minutes and get its monthly report without retyping anything.

[![CI](https://github.com/levimbraga/charity-bazaar-pos/actions/workflows/ci.yml/badge.svg)](https://github.com/levimbraga/charity-bazaar-pos/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Cloudflare Workers + D1](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-f38020)
![PWA](https://img.shields.io/badge/PWA-offline--first-5a0fc8)

![The register in the middle of a sale: three items scanned, total and payment buttons](docs/screenshots/01-register-sale.png)

> The user interface is in Brazilian Portuguese, the language of the volunteers who use it. Everything else in this
> repository is in English, except the operator documentation in [`docs/pt-BR/`](docs/pt-BR/).

## Contents

[The organization](#the-organization) · [The problem](#the-problem) · [The solution](#the-solution) ·
[Expected impact](#expected-impact) · [Who it helps](#who-it-helps) · [Screenshots](#screenshots) ·
[Architecture](#architecture) · [Engineering highlights](#engineering-highlights) ·
[Getting started](#getting-started) · [Deploying for another nonprofit](#deploying-for-another-nonprofit) ·
[Security & privacy](#security--privacy) · [Status & roadmap](#status--roadmap) · [Author](#author)

## The organization

**Casa Transitória Nossa Senhora Aparecida** is a nonprofit in Jundiaí (São Paulo, Brazil), founded in 1982. It
shelters children and adolescents, from newborns to 17 years and 11 months old, who are in vulnerable situations and
are referred by the Conselho Tutelar (the child protection council) or by the Vara da Infância (the children's court).

It is funded by an agreement with the Prefeitura de Jundiaí (the city government) and by donations from the public and
from companies. Its **charity bazaar**, which sells donated items, is one of those sources of funding: every sale at the
register goes to the shelter.

## The problem

The bazaar is a store of about 300 m² that serves 200 to 300 customers on a busy day. Before this project:

- **Pricing was by hand.** About 300 donated items a day got a handwritten price tag attached with a tag gun.
- **Three volunteers shared one cash drawer**, each adding up sales on paper, so nobody could say which sale was whose.
- **Totals lived in a notebook.** Closing the day meant adding everything up by hand and hoping it matched the drawer.
- **The month was typed twice.** The coordinator retyped the notebook into a spreadsheet to report to the shelter.
- **Off-the-shelf point-of-sale systems did not fit.** They all assume an inventory with one product per item. Donated
  items are unique, arrive by the bag and are priced on the spot, so registering each one would take longer than the
  sale itself.

## The solution

- **Price tiers instead of inventory.** Every item goes into one of five price tiers (R$ 5, 10, 15, 20 and 30), and each
  tier has one barcode (`BZ001` … `BZ005`). There is no product catalogue: scanning the tag is enough to know the price.
- **Tags made by a print shop.** The system generates the print-ready art of each tier's tag (price, barcode and the
  bazaar's contacts), so tags are ordered by the thousand and reused, instead of written one by one. Plain A4 label sheets
  are a fallback for a home printer.
- **Three terminals, one cash day.** Up to three computers sell at the same time against a single shared day, with one
  drawer, cash withdrawals and top-ups, operator changes and cancellations with a reason.
- **Offline-first.** Every sale is saved on the computer first and synced in the background. The register keeps selling
  when the internet drops, and nothing is lost when it comes back.
- **One consolidated closing with a blind count.** At the end of the day, someone counts the cash, the card machine
  total and the Pix (instant payment) total _before_ seeing what the system expected, then sees the difference for each
  method and each computer.
- **Monthly report in Excel.** Day by day, by payment method, with the previous month for comparison: no retyping.
- **Admin panel on the phone.** The coordinator follows the day live, closes a day someone forgot open, changes price
  tiers and pairs new computers, from a mobile browser.

## Expected impact

The system is ready for its pilot at the bazaar. What we expect it to change:

| Today                                         | With the system                                    |
| --------------------------------------------- | -------------------------------------------------- |
| ~300 handwritten tags a day                   | Pre-printed tags, one design per price tier        |
| Sales added up in a notebook, by three people | Every sale recorded with time, terminal and method |
| Closing by hand, differences hard to explain  | Blind count with the difference per method         |
| Monthly spreadsheet typed from the notebook   | Excel file downloaded from the panel               |
| No record when the internet fails             | Sales continue offline and sync later              |

### How we will measure it

We will compare a few weeks before and after the pilot, and publish the results here afterwards:

- **Time per sale:** median time from the first scan to the recorded sale (from the sales' own timestamps), and the
  length of the queue at peak hours (observed).
- **Closing accuracy:** the difference between counted and expected cash per day, and the time it takes to close.
- **Pricing effort:** volunteer hours spent tagging items per day.
- **Reporting effort:** hours the coordinator spends on the monthly report.
- **Reliability:** sales recorded while offline, and any sale lost or duplicated (the target is zero).
- **Volunteer feedback:** a short questionnaire to the people at the register.

## Who it helps

- **The volunteers at the register:** one screen, big buttons, and the scanner does the adding up.
- **The bazaar's coordinator,** who gets the day's numbers on a phone and the month in Excel.
- **The customers,** with shorter lines.
- **The shelter,** which gets a clear, auditable record of what the bazaar raises.
- **Other nonprofits** with a donation store: the system is generic, and the name, contacts and prices are set in the
  panel.

## Screenshots

All screenshots come from a local database with fictitious data (`pnpm screenshots`).

|                                                                                                                             |                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| ![Register with three items in the cart and the total](docs/screenshots/01-register-sale.png)                               | ![Sale recorded, showing the change to give back and an undo button](docs/screenshots/02-change.png)                      |
| **Sale.** Scan the tag; the price comes from the tier.                                                                      | **Change.** Shown big after the sale, with an undo.                                                                       |
| ![Payment split between Pix and cash](docs/screenshots/03-split-payment.png)                                                | ![Warning shown when a tag is scanned while the payment window is open](docs/screenshots/04-scan-warning-window-open.png) |
| **Split payment.** Part Pix, part cash, with change.                                                                        | **Scan guard.** A scan with a window open never becomes a typed amount.                                                   |
| ![Closing step 1: the state of each computer](docs/screenshots/05-closing-1-computers.png)                                  | ![Closing step 2: counting the cash](docs/screenshots/06-closing-2-cash.png)                                              |
| **Closing, step 1.** Every computer has sent its sales.                                                                     | **Step 2.** Count the cash, blind.                                                                                        |
| ![Closing step 3: card machine and Pix totals](docs/screenshots/07-closing-3-card-and-pix.png)                              | ![Closing step 4: expected versus counted, per method](docs/screenshots/08-closing-4-check.png)                           |
| **Step 3.** Card machine and Pix totals.                                                                                    | **Step 4.** Expected versus counted.                                                                                      |
| ![Printable summary of the day](docs/screenshots/09-day-summary.png)                                                        | ![Admin panel on a phone: today](docs/screenshots/10-panel-today-mobile.png)                                              |
| **Day summary,** ready to print.                                                                                            | **Admin panel, phone:** today.                                                                                            |
| ![Admin panel on a phone: the month](docs/screenshots/11-panel-month-mobile.png)                                            | ![Monthly report on a computer](docs/screenshots/12-monthly-report.png)                                                   |
| **Admin panel, phone:** the month.                                                                                          | **Monthly report,** exported to Excel or CSV.                                                                             |
| ![Print-shop tag art with fictitious contacts](docs/screenshots/13-tag-art.png)                                             | ![Pairing a new computer with a six-digit code](docs/screenshots/14-pairing.png)                                          |
| **Tag art** for the print shop (fictitious contacts).                                                                       | **Pairing** a computer with a one-time code.                                                                              |
| ![Register offline: the header shows three sales waiting to be sent for 12 minutes](docs/screenshots/15-sync-indicator.png) |                                                                                                                           |
| **Offline:** selling goes on; the header counts what is not sent yet.                                                       |                                                                                                                           |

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
Dexie over IndexedDB, Workbox service worker). The API is a [Hono](https://hono.dev) app on a Cloudflare Worker with a D1
(SQLite) database; the same Worker serves the static app, so there is one origin and no CORS. Business rules live in
`packages/domain`, a pure TypeScript package with no browser or database code, validated with Valibot and shared by
both sides. PDFs are made in the browser with pdf-lib; the Excel file is written by hand as Office Open XML and zipped
with fflate. Tests use Vitest (including `@cloudflare/vitest-plugin`, which runs the API inside the real Workers
runtime) and Playwright.

**Why offline-first.** Internet access at the bazaar cannot be guaranteed, and a queue of customers cannot wait for
it. So the terminal never asks the server for permission to sell: the sale is committed
locally, in the same IndexedDB transaction as its entry in an outbox, and the outbox syncs when it can. Only closing the
day needs the server, because it is the moment when all three terminals must agree.

**Why Cloudflare.** The free plan covers the bazaar's volume with no server to maintain, nothing to pay and automatic
HTTPS, which matters for a project that volunteers will have to keep running.
The cost is a hard limit of 10 ms of CPU per request on the free plan, which shaped the code (see below).

**Data model.** `price_tiers` (code, price, colour), `terminals` (paired computers, with a hashed token),
`cash_days` (one per calendar day in São Paulo, shared by every terminal, with the closing and its summary),
`cash_day_openings` (who opened, with how much change, on which terminal), `sales` → `sale_items` and `payments`,
`cash_movements` (withdrawals and top-ups), `settings`, and the operational tables `pairing_codes`, `admin_sessions`,
`login_attempts` and an append-only `audit_log`. Money is always an integer number of cents. There is no customer data
at all.

**Sync protocol.** Each terminal records operations (`sale.create`, `sale.cancel`, `movement.create`, `day.open`, …)
with a client-generated id and pushes them in batches. The server applies each operation idempotently, so a retry
never duplicates a sale, and never silently drops one: anything it refuses (a sale dated in the future, for example)
comes back as a problem that stays visible on the terminal's sync screen. Terminals pull changes with a cursor over a
global sequence number kept in the same transaction as every write, so a pull never misses a concurrent change. A new
sale waits 15 seconds before being sent, so "undo" can remove it for real. The day is closed on the server in a single
transaction, and the server refuses the closing if the totals changed since the person checked them on screen.

## Engineering highlights

- **A property test of the whole sync.** Three simulated terminals run 300 random operations against the real server
  code (over `node:sqlite`), through a network that drops requests, loses responses and delivers them twice. The
  property: in the end every terminal and the server agree on every sale, and the money adds up.
- **Finding a race that only appeared on slow networks.** Three terminals opening the day at the same moment sometimes
  showed a false "no connection" warning. Repeating the test 400 times locally never failed: the local server answered too
  fast. Adding random latency (0.2–0.9 s per response) and random click timing made **49 of 123** runs fail, which
  pointed at the cause: the screen read the sync state from before the click. After the fix, **1,040 of 1,040** runs
  passed (including runs with the CPU slowed down 4×).
- **Living within 10 ms of CPU per request.** The free plan stops a Worker after 10 ms of CPU. Every route was measured
  on staging with `wrangler tail` (most take 1–7 ms); the admin password hash was tuned to about 4 ms with rate limiting
  to compensate; large responses are paginated; and the two routes that came close (pairing and closing) were reduced
  to fewer database round trips and made safe to cut at any point and repeat. Tests cut each request before and after
  every database trip and check that the result is either untouched or complete.
- **Barcodes verified from the PDF.** The tag art and label PDFs are rendered back to pixels in the tests and every
  barcode is decoded with ZXing, so a layout change cannot silently produce a tag the scanner cannot read.
- **Independent review.** At the end of each phase, separate AI reviewer agents with a fresh context reviewed the data
  flow, the API's security (including a stolen terminal) and the usability; their findings and what was fixed or
  deliberately left are recorded in the [development notes](docs/pt-BR/dev-notes/).
- **Tested where it runs.** The API's integration suites run twice: inside the real Workers runtime with a local D1, and
  on Node over SQLite, and must agree. The end-to-end tests drive three browsers against `wrangler dev`.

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

1. **Create a Cloudflare account** with the organization's email (not a volunteer's personal one), and turn on two-factor
   authentication. The free plan is enough.
2. **Create an API token** (template _Edit Cloudflare Workers_, plus _Account → D1 → Edit_) and save it with the account
   id in `apps/api/.env`, which git ignores:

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
6. **Production** is the same with `caixa-bazar` and `pnpm deploy:production`, which asks for confirmation.

The full step-by-step guide, written for non-programmers, is in Portuguese in
[`docs/pt-BR/README.md`](docs/pt-BR/README.md#6-publicar-passo-a-passo-para-leigos), including the rehearsal with three
computers and how to restore data.

## Security & privacy

- No customer data is collected: a sale is items, amounts and payment methods.
- Terminals pair with a one-time code and then use a random 256-bit token; the server stores only hashes. The admin
  password is a PBKDF2 hash, and sign-in attempts are rate limited.
- Secrets (API token, password hash) live in Cloudflare and in files that git ignores. This repository and its history
  contain no secrets, no account ids and no personal data; every screenshot and test uses fictitious data.

Please report vulnerabilities privately, as described in [`SECURITY.md`](SECURITY.md).

## Status & roadmap

**Status:** feature-complete for the pilot. Staging is deployed and tested; production and the in-store rehearsal with the
bazaar's own scanners, printer and print-shop tags are next.

**Next:** run the pilot and publish the measurements above; re-measure the CPU time of pairing and closing on staging;
tune the tag art with the first print-shop proof.

**Out of scope, on purpose:** inventory control, fiscal receipts (nota fiscal) and integration with the card machine
(the payment is taken on the machine; the register only records it). Keeping these out is what keeps the system simple
enough for volunteers.

## Documentation in Portuguese

- [`docs/pt-BR/README.md`](docs/pt-BR/README.md): the complete manual (running, testing, deploying, the scanner,
  labels, the bazaar day, data recovery, known limitations).
- [`docs/pt-BR/guia-do-operador.md`](docs/pt-BR/guia-do-operador.md): the one-page guide for volunteers at the register.
- [`docs/pt-BR/compras.md`](docs/pt-BR/compras.md): what to buy (scanner, printer, labels).
- [`docs/pt-BR/dev-notes/`](docs/pt-BR/dev-notes/): plans, progress log, design decisions and open questions.

## Author

Built pro bono by **Levi Braga** ([@levimbraga](https://github.com/levimbraga)), a volunteer and Computer Science student.

Thanks to Casa Transitória Nossa Senhora Aparecida and to the bazaar's team of volunteers for their time and trust.

Built with the help of AI coding assistants (Claude Code).

## License

[MIT](LICENSE) © 2026 Levi Braga

## Sources

Information about the organization comes from:

- Tribuna de Jundiaí, [Trabalhos em prol da Casa Transitória de Jundiaí no Espaço Maxi Comunidade](https://tribunadejundiai.com.br/cidades/jundiai/trabalhos-em-prol-da-casa-transitoria-de-jundiai-no-espaco-maxi-comunidade/)
- Tribuna de Jundiaí, [Amarela Ilustra e Saci Tintas: projeto de renovação da Casa Transitória de Jundiaí](https://tribunadejundiai.com.br/cidades/jundiai/amarela-ilustra-e-saci-tintas-projeto-de-renovacao-da-casa-transitoria-de-jundiai/)
