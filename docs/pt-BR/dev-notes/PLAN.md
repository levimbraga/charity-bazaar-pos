# PLAN — Caixa do Bazar

## 1. Entendimento do problema

O bazar beneficente da Casa Transitória (Jundiaí) atende 200 a 300 pessoas por dia, soma as peças à mão e
anota as vendas num caderno. O que a responsável pediu agora: **um caixa** e **etiquetas de preço**.
A entrega é um **PWA offline-first, sem backend**, que grava tudo no IndexedDB do computador do caixa:
abrir caixa, vender (leitor USB que age como teclado, botões de valor, valor avulso), receber (dinheiro
com troco, débito, crédito, Pix, dividido), listar e cancelar vendas, fechar o caixa conferindo a gaveta,
imprimir etiquetas Code 128 em folhas A4, configurar faixas de preço, backup/restauração e CSV.
Quem opera é voluntário leigo, com fila e pressa; o hardware é desconhecido e a internet pode não existir.
Por isso: dinheiro em centavos inteiros, nada se perde (rascunho persistido, vendas só canceladas),
nenhuma requisição de rede em runtime, textos simples em pt-BR e regras de negócio em funções puras testadas.
Não há estoque, login, nuvem, nota fiscal, descontos nem integração com maquininha.

## 2. Marcos

Ao fim de cada marco: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, notas atualizadas, commit
`chore(milestone): Mx …` e relatório curto. A partir do M4, screenshots em 1366×768 e 1024×768 revisados.

### M1 — Base

- Tarefas: scaffold Vite + React + TS strict (`noUncheckedIndexedAccess`), ESLint + Prettier, Tailwind,
  Vitest, Playwright, vite-plugin-pwa (`registerType: 'prompt'`), ícones, rotas vazias com lazy load,
  `Layout` com barra superior, CSP via meta (só no build).
- Arquivos: `package.json`, `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `.prettierrc`,
  `playwright.config.ts`, `index.html`, `public/icons/*`, `scripts/generate-icons.mjs`,
  `src/main.tsx`, `src/app/{App,routes,Layout,providers}.tsx`, `src/styles/index.css`, `e2e/smoke.spec.ts`.
- Aceite: `pnpm build` gera o service worker; e2e trivial passa; o app abre offline após a primeira visita.

### M2 — Domínio

- Tarefas: `money`, `cart`, `payment`, `closing`, `barcode`, `csv`, `labels`, `backup`, `types`, `errors`,
  todos puros, com `now`/ids recebidos por parâmetro, e os testes unitários da seção 20.
- Arquivos: `src/domain/*.ts` + `*.test.ts`.
- Aceite: testes passam; cobertura de linhas de `src/domain` ≥ 95% (threshold no Vitest).

### M3 — Banco

- Tarefas: schema Dexie v1, repositórios (`tiers`, `sessions`, `sales`, `draft`, `settings`, `backup`,
  `labelTemplates`), seed, verificação de integridade, `navigator.storage.persist()`, testes de
  integração com fake-indexeddb e simulação de 50 vendas com seed fixa.
- Arquivos: `src/db/schema.ts`, `src/db/seed.ts`, `src/db/repo/*.ts`, `src/db/repo.test.ts`,
  `src/db/simulation.test.ts`.
- Aceite: integração e simulação passam; fechamento da simulação bate com cálculo independente.

### M4 — Caixa

- Tarefas: componentes base (Button, Modal, MoneyInput, NumericKeypad, Toast, ConfirmDialog, EmptyState),
  abrir caixa, tela de venda, `useScanner` (campo sempre focado + detector de rajada global), bipes,
  botões de faixa, avulso, modal de pagamento completo, finalizar, desfazer, rascunho persistido,
  atalhos, `useSingleTab`, painel DEV de leitura simulada.
- Arquivos: `src/components/*`, `src/hooks/*`, `src/lib/*`, `src/features/caixa/*`, `src/features/sessao/*`.
- Aceite: testes de componentes passam (scanner, MoneyInput, teclado); venda ponta a ponta pela UI;
  screenshots revisados.

### M5 — Vendas e fechamento

- Tarefas: lista de vendas por sessão, cards de totais, detalhe, cancelamento com motivo, fechar caixa
  com diferença ao vivo, resumo imprimível, CSV da sessão.
- Arquivos: `src/features/vendas/*`, `src/features/sessao/{FecharCaixaPage,ResumoPage}.tsx`,
  `e2e/venda-completa.spec.ts`.
- Aceite: `venda-completa.spec.ts` passa.

### M6 — Etiquetas

- Tarefas: modelos + editor com pré-visualização, `layoutLabels`, código de barras em mm (JsBarcode só
  como codificador; SVG próprio), fila mista, começar na etiqueta N, folha de teste com régua, rota de
  impressão com `@page`.
- Arquivos: `src/features/etiquetas/*`, `e2e/etiquetas.spec.ts`, `docs/exemplo-etiquetas.pdf`.
- Aceite: PDF de exemplo gerado e conferido (medidas); testes de layout passam.

### M7 — Configurações e backup

- Tarefas: PIN (SHA-256 + sal), faixas com aviso de mudança de preço, nome do caixa, som, backup e
  restauração com dupla confirmação, CSV por período, alerta de backup antigo, tela Sobre.
- Arquivos: `src/features/config/*`, `src/features/sobre/*`, `src/components/PinPad.tsx`.
- Aceite: teste do ciclo de backup passa; screenshots revisados.

### M8 — Offline, atualização e acabamento

- Tarefas: aviso "Nova versão disponível" bloqueado com carrinho, `e2e/offline.spec.ts`, revisão de
  textos, estados vazios, acessibilidade (foco, aria-live, foco preso em modais), medição de desempenho.
- Aceite: todos os e2e passam; bundle e tempo de finalizar venda registrados em `notes/progress.md`.

### M9 — Documentação e revisão

- Tarefas: README, guia do operador (+ rota `/guia` imprimível), screenshots finais, dois revisores
  independentes (domínio/dados e UX de caixa), correções.
- Aceite: definição de pronto (seção 27 da especificação) toda marcada.

**Situação em 07/12/2026:** M1 a M9 concluídos. Detalhes em `notes/progress.md`; o que depende do equipamento do
bazar e das respostas da responsável está em `notes/open-questions.md`.

## 3. Riscos técnicos e mitigação

| Risco                                                                                         | Mitigação                                                                                                                                                         |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leitura de etiqueta cair num campo de modal (virar "valor recebido" ou disparar Enter/atalho) | Detector global de rajada em fase de captura: bloqueia o Enter, restaura o valor do campo e ignora atalhos numéricos durante a rajada. Teste de componente e e2e. |
| Código de barras ilegível por escala px→mm do navegador                                       | SVG próprio com `viewBox` em módulos e `width`/`height` em mm; módulo ≥ 0,33 mm; zona quieta ≥ 10 módulos; folha de teste com régua de 100 mm; PDF conferido.     |
| Layout de teclado do leitor (EUA × ABNT2)                                                     | Códigos só com letras e dígitos (`BZ001`); `normalizeScan` aceita minúsculas.                                                                                     |
| Atualização do PWA recarregar no meio da venda                                                | `registerType: 'prompt'`; botão só habilita com carrinho vazio.                                                                                                   |
| Perda de dados (quota, aba fechada, navegador limpando storage)                               | Transações "tudo ou nada"; falha nunca limpa o carrinho; rascunho salvo a cada alteração; `storage.persist()`; lembrete de backup.                                |
| CSP quebrar o app ou a impressão                                                              | CSP só no build; sem `style=""` em HTML (React usa CSSOM); SVG do código de barras sem estilos inline; e2e roda no build com CSP.                                 |
| Majors recentes das libs (Vite 8, Router 8, Vitest 5, ESLint 10, Tailwind 4, PWA 2)           | Configuração feita a partir da documentação atual (Context7), versões registradas em `notes/decisions.md`.                                                        |
| Duas abas vendendo ao mesmo tempo                                                             | Web Locks (com reserva em BroadcastChannel); a segunda aba bloqueia.                                                                                              |
| Fuso horário em filtros e CSV                                                                 | Guardar UTC, exibir/filtrar no fuso local; testes com `America/Sao_Paulo` perto da meia-noite.                                                                    |

## 4. Contradições e lacunas da especificação — decisões

1. **Formato do código:** a seção 6 mostra `'BZ10'`; as seções 7.7 e 9.1 pedem `BZ` + 3 dígitos. Vale `BZ001`.
2. **Pasta do repositório:** criado em `caixa-bazar/` dentro da pasta de trabalho, com branch `main`.
3. **TypeScript:** a versão estável mais nova (7.x) ainda não é aceita pelo typescript-eslint (`< 6.1`). Uso a 6.0.x.
4. **Funções puras × ids:** `domain/` não gera ids nem lê o relógio; `lineId`/`now` chegam por parâmetro.
5. **`cashSuggestions`:** "próximo múltiplo de R$ 5 acima, se diferente" = arredondar para cima ao múltiplo de 5
   (bate com o exemplo R$ 37 → 40). Para R$ 250 só existe a sugestão do valor exato.
6. **Tab como sufixo do leitor × navegação por teclado:** Tab só processa leitura se o campo tiver texto.
7. **Rajada em modal:** bloqueio mais amplo que o pedido — qualquer rajada (≥ 3 teclas com < 35 ms entre elas,
   terminando em Enter/Tab) fora do campo de leitura é descartada, não só as que batem com `isTierCode`.
8. **Enter no pagamento em dinheiro:** com valor digitado que cobre o restante, um único Enter registra o
   pagamento e finaliza (o troco já aparece ao vivo antes). Menos teclas na fila.
9. **Desfazer com carrinho já ocupado:** bloqueado ("Termine ou limpe a venda atual antes de desfazer"), para
   nunca misturar itens de duas clientes. O repositório aceita o desfazer até 15 s (10 s da UI + folga).
10. **CSP no modo dev:** o Vite injeta script inline no dev; a CSP entra só no build (que é o que é servido e testado no e2e).
11. **Teclado virtual em tablet:** o campo de leitura usa `inputmode="none"` para o teclado da tela não cobrir a venda.
12. **Alerta de backup antigo sem nenhum backup feito:** conta a partir da abertura da primeira sessão.
13. **Rota de impressão de etiquetas:** `/etiquetas/imprimir` (a especificação só diz "a rota de impressão").
14. **PIN padrão:** `1234` (implícito na seção 11.7).
