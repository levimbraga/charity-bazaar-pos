# Progresso

## M1 — Base (concluído)

- Scaffold Vite 8 + React 19 + TypeScript 6 strict (`noUncheckedIndexedAccess`), ESLint 10 + Prettier, Tailwind 4,
  Vitest 5, Playwright, vite-plugin-pwa 2 (`registerType: 'prompt'`), ícones, rotas com lazy load, barra superior, CSP.
- Verificação: typecheck, lint, test e build passam. `e2e/smoke.spec.ts` passa: o app abre, registra o service
  worker e abre de novo com a rede desligada (inclusive uma rota lazy).
- Medição: JS inicial 101 KB gzip (limite ~250 KB).
