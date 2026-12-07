# Decisões

Cada item: decisão + motivo. As decisões sobre contradições da especificação também estão no `PLAN.md` (seção 4).

## Versões efetivamente usadas (dez/2026)

| Pacote                    | Versão                                              | Observação                                                                   |
| ------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------- |
| Node                      | 22.22                                               | ambiente de desenvolvimento                                                  |
| pnpm                      | 12.3                                                |                                                                              |
| TypeScript                | 6.0.3                                               | a 7.x ainda não é aceita pelo typescript-eslint (`< 6.1`)                    |
| Vite                      | 8.4                                                 | `@vitejs/plugin-react` 6.3                                                   |
| React / React DOM         | 19.3                                                |                                                                              |
| React Router              | 8.5                                                 | modo "data" (`createBrowserRouter`), imports de `react-router`               |
| Tailwind CSS              | 4.3                                                 | plugin `@tailwindcss/vite`, tema em CSS (`@theme`), sem `tailwind.config.js` |
| Dexie / dexie-react-hooks | 4.4 / 4.4                                           |                                                                              |
| vite-plugin-pwa           | 2.0                                                 | Workbox 7.4, `registerType: 'prompt'`                                        |
| JsBarcode                 | 3.12                                                | usado só como codificador (ver "Código de barras")                           |
| Vitest                    | 5.1                                                 | `@vitest/coverage-v8`                                                        |
| Testing Library           | react 16.3, dom 10.4, user-event 14.6, jest-dom 8.0 |                                                                              |
| jsdom / fake-indexeddb    | 31.0 / 6.2                                          |                                                                              |
| Playwright                | 1.63.0 (fixo)                                       | ver abaixo                                                                   |
| ESLint                    | 10.16                                               | typescript-eslint 8.74, react-hooks 7.1, react-refresh 0.5                   |
| Prettier                  | 3.10                                                |                                                                              |

Dependências fora da lista da especificação, e por quê:

- `workbox-window`: peer dependency obrigatória do vite-plugin-pwa (é o que registra o service worker).
- `@testing-library/dom`, `@testing-library/user-event`, `@testing-library/jest-dom`: peer/apoio do Testing Library.
- `@vitest/coverage-v8`: medir a cobertura de `src/domain` (critério do marco 2).
- `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `globals`: as "regras recomendadas" pedidas.
- `@types/*`: tipos.

## Infraestrutura

- **Pasta do repositório:** `caixa-bazar/` dentro da pasta de trabalho, branch `main`.
- **Playwright fixado em 1.63.0:** é a versão que usa o Chromium já instalado na máquina (build 1243). Evita baixar
  ~170 MB de navegador. Para atualizar: mudar a versão no `package.json` e rodar `pnpm exec playwright install chromium`.
- **Ícones do PWA sem dependência extra:** `scripts/generate-icons.mjs` renderiza `public/icons/icon.svg` em PNG
  usando o Chromium do Playwright. Os PNGs ficam versionados; só rode `pnpm icons` se mudar o SVG.
- **CSP só no build:** o servidor de desenvolvimento do Vite precisa de script inline (Fast Refresh). A meta tag é
  injetada por um plugin em `vite.config.ts` apenas no build, que é o que o e2e testa e o bazar usa.
- **Cores das faixas por classe CSS** (`tier-bg-blue`…), não por `style=""`: mantém a CSP sem `unsafe-inline`.
- **Config do Vitest dentro do `vite.config.ts`:** um arquivo a menos. Testes de domínio e banco rodam em `node`;
  testes de componente pedem jsdom com o comentário `// @vitest-environment jsdom`.
- **e2e sempre contra o build de produção** (`pnpm build && pnpm preview`): é onde existem service worker e CSP.
- **Regra de lint:** telas, componentes e hooks não podem importar `dexie` nem `db/schema` (seção 7.3).
