# Security policy

This system handles the money of a charity bazaar, so security reports are very welcome.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private vulnerability reporting instead:
[Report a vulnerability](https://github.com/levimbraga/charity-bazaar-pos/security/advisories/new)
(the **Security** tab of this repository, then **Report a vulnerability**).

Include what you found, how to reproduce it, and what an attacker could do with it. You should get a first answer
within a week. This is a volunteer project, so there is no bug bounty, but every valid report will be credited in the
fix unless you prefer otherwise.

## Scope

- The register (PWA), the admin panel and the API in this repository.
- The deployment scripts in `apps/api/scripts/`.

Out of scope: denial of service by volume, and issues in Cloudflare itself.

## What the code already does

- The admin password is stored as a PBKDF2 hash; sign-in attempts are rate limited per address.
- Each register terminal is paired with a one-time code and then uses its own random token; the server only keeps
  hashes of codes and tokens.
- Secrets live in Cloudflare (Worker secrets) and in local files that git ignores (`apps/api/.env`, `.dev.vars`,
  `wrangler.local.jsonc`). None are in this repository or its history.
- The app ships a Content Security Policy, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`.

## Supported versions

Only the latest commit on `main` is supported.
