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

## Domínio

- **Arquivos além dos listados na especificação:** `sales.ts` (monta os registros de uma venda a partir do carrinho,
  cancelamento e regra do desfazer), `tiers.ts` (paleta e label padrão), `dates.ts` (dia local, formatação) e
  `errors.ts`. A verificação de integridade (7.6) fica em `closing.ts`.
- **`parseBRL`:** além dos exemplos, `"1,500.00"` (formato americano) e `"1.5,0"` são recusados. Há também
  `parseBRLDetailed`, que diz o motivo (`empty`, `invalid`, `too_large`) para a tela explicar.
- **Mesma faixa com preço diferente no carrinho:** se o preço da faixa mudar no meio de uma venda, a próxima leitura
  cria outra linha em vez de somar na linha antiga (cada linha guarda o preço congelado).
- **`cashSuggestions`:** "próximo múltiplo de R$ 5" = arredondar para cima. R$ 250 → só `[250]` (não há cédula maior).
- **Itens da venda são gravados na ordem em que entraram** (o carrinho mostra o mais novo em cima).
- **Desfazer:** a tela mostra o botão por 10 s; o repositório aceita até 15 s (folga para um clique no último instante).
- **CSV — proteção contra fórmula:** textos digitados (operador, motivo, descrição do avulso) que começam com
  `=`, `+`, `-` ou `@` ganham um apóstrofo na frente, para o Excel não interpretar como fórmula.
- **CSV — data e hora:** `DD/MM/AAAA` e `HH:MM`, no fuso local.
- **Backup:** a validação devolve uma cópia só com os campos conhecidos (campos estranhos são descartados) e também
  recusa: ids duplicados, códigos de faixa duplicados, mais de uma sessão aberta e modelo de etiqueta impossível.
- **Modelo "Papel comum A4 — 24 etiquetas":** 3 × 8 de 66 × 35,5 mm com margem de 6 / 6,5 mm. A especificação pede
  "sem margem de folha adesiva"; a margem pequena existe porque impressoras comuns não imprimem até a borda do papel.

## Código de barras (contas)

- Formato: Code 128, conjunto B, para `BZ001` (5 caracteres).
- Módulos das barras: `11 × (5 dados + 1 início + 1 verificador) + 13 (parada) = 90`.
- Zona quieta: 10 módulos de cada lado → símbolo completo com `90 + 20 = 110` módulos.
- Largura do módulo: `min(0,40 mm; largura útil ÷ 110)`, arredondado para baixo em 0,01 mm, nunca menor que 0,33 mm.
  Largura útil = largura da etiqueta − faixa colorida (3 mm) − 2 × margem interna (1,5 mm).
  - Etiqueta de 63,5 mm: útil 57,5 mm → módulo 0,40 mm → símbolo de **44,0 mm** (barras 36,0 mm + 2 × 4,0 mm).
  - Etiqueta de 66 mm: útil 60 mm → módulo 0,40 mm → 44,0 mm.
  - Largura mínima de etiqueta: `110 × 0,33 + 6 = 42,3 mm`. Abaixo disso o editor mostra erro.
- Altura das barras: o que sobra da altura da etiqueta depois de nome da loja (3,2 mm), preço (35% da altura),
  código legível (3 mm), margens e espaços; mínimo 12 mm, máximo 16 mm.
  - 38,1 mm de altura → barras de 14,4 mm. 35,5 mm → 12,7 mm.
- O SVG é desenhado pelo app (JsBarcode só fornece a sequência de barras): `viewBox` em módulos e `width`/`height`
  em mm, `shape-rendering: crispEdges`, preto `#000` sobre branco. Não depende da conversão px→mm do navegador.
