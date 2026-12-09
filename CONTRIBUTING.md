# Contributing

Thanks for your interest! This project was built for one charity bazaar, but it is meant to be reusable by other
nonprofits.

## Before you start

- For anything bigger than a small fix, open an [idea issue](https://github.com/levimbraga/charity-bazaar-pos/issues/new?template=idea.yml) first, so we can
  agree on the approach.
- The user interface is in **Brazilian Portuguese** on purpose: the volunteers who use it speak Portuguese. Code,
  comments, commit messages and repository documentation are in English. Operator docs live in
  [`docs/pt-BR/`](docs/pt-BR/).
- Never commit secrets, real customer data, real names or real contact details. Use fictitious data in tests and
  screenshots.

## Development

Requirements: Node.js 22 and pnpm (the version in `package.json`, `packageManager`).

```bash
pnpm install
pnpm dev              # register + panel at http://localhost:5173, API on wrangler dev
pnpm typecheck
pnpm lint
pnpm test             # unit and integration tests (domain, API on the real Workers runtime, web)
pnpm test:e2e         # Playwright end-to-end tests (installs browsers on first run: pnpm exec playwright install)
```

## Pull requests

- Keep each pull request focused on one change, with tests for new behaviour.
- `pnpm typecheck`, `pnpm lint`, `pnpm exec prettier --check .` and `pnpm test` must pass; CI runs them on every pull
  request.
- Write commit messages in English, in the imperative, e.g. `fix(api): keep the day open when the count fails`.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
