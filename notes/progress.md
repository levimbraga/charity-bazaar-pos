# Progresso

## M1 — Base (concluído)

- Scaffold Vite 8 + React 19 + TypeScript 6 strict (`noUncheckedIndexedAccess`), ESLint 10 + Prettier, Tailwind 4,
  Vitest 5, Playwright, vite-plugin-pwa 2 (`registerType: 'prompt'`), ícones, rotas com lazy load, barra superior, CSP.
- Verificação: typecheck, lint, test e build passam. `e2e/smoke.spec.ts` passa: o app abre, registra o service
  worker e abre de novo com a rede desligada (inclusive uma rota lazy).
- Medição: JS inicial 101 KB gzip (limite ~250 KB).

## M2 — Domínio (concluído)

- `src/domain/`: `money`, `cart`, `payment`, `sales` (monta os registros da venda, cancelar, desfazer), `closing`
  (resumo + verificação de integridade), `barcode`, `tiers`, `dates`, `csv`, `labels`, `backup`, `errors`, `types`.
  Tudo puro: `now` e ids chegam por parâmetro.
- 238 testes unitários. Cobertura de `src/domain`: 98,6% de linhas (limite 95%, verificado por `pnpm test:coverage`).
- `pnpm lint` também roda `scripts/check-invisible-chars.mjs`, que barra NBSP/BOM digitados literalmente no código.

## M3 — Banco (concluído)

- `src/db/schema.ts` (Dexie v1, com o passo a passo da versão 2 no topo), repositórios `tiers`, `sessions`, `sales`,
  `draft`, `settings`, `labelTemplates`, `backup`, `seed.ts` e `init.ts` (abre o banco, semeia, pede armazenamento
  persistente).
- 30 testes de integração (`repo.test.ts`, fake-indexeddb): abrir/fechar sessão, venda sequencial, falha no meio da
  transação não grava nada e mantém o rascunho, cancelar, desfazer, faixas, PIN, modelos, ciclo completo do backup
  (exportar → apagar o banco → importar → idêntico), restauração inválida ou interrompida não mexe em nada.
- `simulation.test.ts`: 50 vendas aleatórias (seed fixa 20261215), todos os cenários de pagamento, 3 cancelamentos;
  o fechamento bate centavo a centavo com a contabilidade paralela do teste e a diferença é zero.
- Total: 269 testes passando.
