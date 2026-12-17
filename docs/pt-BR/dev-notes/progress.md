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

## M4 — Caixa (concluído)

- Tela de venda completa: campo de leitura sempre focado, lista de peças com − / + / remover, TOTAL gigante, botões
  coloridos das faixas, valor avulso (F2), limpar (F8), pagar (F4), aviso de venda recuperada, banner
  "Venda N registrada · Troco R$ X" com Desfazer por 10 s.
- Janela de pagamento: Dinheiro/Débito/Crédito/Pix (teclas 1–4), sugestões de cédulas, teclado numérico na tela,
  pagamento dividido, TROCO em destaque, Enter finaliza.
- Proteção do leitor (`lib/scanGuard.ts` + `hooks/useScanner.ts` + `hooks/useHotkeys.ts`): rajada fora do campo de
  leitura nunca vira valor digitado, o Enter do leitor é engolido e os atalhos de uma tecla esperam 45 ms.
- Testes de componente (jsdom + fake-indexeddb, leitor simulado por rajada de teclas): `SaleScreen.test.tsx` (11),
  `MoneyInput.test.tsx` (7), `keypad.test.ts` (9). Conferido por mutação: sem o scan guard, 3 testes falham.
- Screenshots revisados em 1366×768 e 1024×768 (`docs/screenshots/`). Corrigido na revisão: janela de pagamento
  cortada em 768 px de altura (agora só o miolo rola; título e botões sempre visíveis), botão PAGAR cortado em
  1024 px, aviso de etiqueta inválida que ficava na tela depois da venda, e o troco que não aparecia no banner
  quando a venda era finalizada direto pelo Enter no campo de dinheiro.
- Total: 296 testes passando; typecheck, lint, build e e2e (smoke + offline) verdes.

## M5 — Vendas e fechamento (concluído)

- **Vendas** (`/vendas`): seletor de caixa (o aberto por padrão; anteriores só para consulta), cartões Vendas / Peças /
  Total / Dinheiro / Débito / Crédito / Pix, lista da mais recente para a mais antiga, canceladas riscadas com o selo
  "Cancelada", detalhe da venda (peças, pagamentos, troco, situação) e cancelamento com motivo.
- **Fechar caixa** (`/fechar`): bloqueia com venda em andamento, mostra o resumo, pede a contagem da gaveta e mostra a
  diferença ao vivo (Confere! / Sobrou / Faltou, com cor + texto), observações, confirmação e aviso da verificação de
  integridade.
- **Resumo do caixa** (`/resumo/:id`): imprimível em A4, com "Imprimir resumo", "Baixar vendas (CSV)" (dois arquivos) e
  "Fazer backup agora".
- Testes: `e2e/venda-completa.spec.ts` (os 9 passos da especificação + CSV baixado + recarregar no meio do pagamento +
  bloqueio do fechamento), `exportRepo.test.ts`, `CancelSaleModal.test.tsx`.
- Medição: finalizar venda leva bem menos de 200 ms (o e2e falha se passar disso).
- Screenshots 13–20 revisados nos dois tamanhos. Corrigido na revisão: botões do Resumo ficavam abaixo da dobra em
  768 px (agora ficam ao lado do resumo).
- Total: 303 testes unitários/componentes + 5 e2e passando; typecheck, lint e build verdes.

## M6 — Etiquetas (concluído)

- **Etiquetas** (`/etiquetas`, funciona com o caixa fechado): escolher a faixa, folhas inteiras (1–20) ou avulsas
  (1–500), fila mista, "começar na etiqueta nº", modelo da folha, prévia em escala, botão Imprimir sempre visível e
  folha de teste de alinhamento (contornos + réguas de 100 mm na horizontal e na vertical).
- **Rota de impressão** (`/etiquetas/imprimir`): só as folhas, uma por página, `@page labels { size: A4; margin: 0 }`.
- **Código de barras**: `lib/code128.ts` usa o JsBarcode só como codificador; as barras são retângulos SVG em
  milímetros (`shape-rendering: crispEdges`, preto puro). Na etiqueta 63,5 × 38,1 mm: módulo 0,40 mm, 90 módulos +
  zonas de silêncio de 10 módulos, barras de 13,8 mm de altura.
- **Editor de modelos** (`TemplateEditor`, entra na tela Configurações no M7): campos numéricos, prévia ao vivo,
  aviso das medidas da embalagem e erro claro quando o código de barras não cabe.
- Testes: `code128.test.ts` (confere padrões e dígito verificador à mão), `templateForm.test.ts`,
  `e2e/etiquetas.spec.ts` (mede no navegador: módulo ≥ 0,33 mm, barras ≥ 12 mm, zona de silêncio ≥ 10 módulos, 90
  módulos, folha de 210 × 297 mm; PDF com exatamente 2 páginas A4; posição inicial; régua de 100 mm).
- `docs/exemplo-etiquetas.pdf` gerado pelo e2e e conferido visualmente (render a 300 dpi).
- Screenshots 21–24 revisados. Corrigido na revisão: o botão Imprimir ficava fora da tela (agora é rodapé fixo).
- Total: 316 testes unitários/componentes + 8 e2e passando.

## M7 — Configurações e backup (concluído)

- **Configurações** (`/config`, com PIN no teclado da tela): Faixas de preço (tabela, nova faixa, editar, ativar/
  desativar, aviso ao mudar valor, aviso de valores de exemplo), Caixa (nome, som com botões "Ouvir"), Modelos de
  etiqueta (lista + editor do M6), Backup e PIN (troca em dois passos).
- **Backup:** "Fazer backup (arquivo .json)", "Restaurar backup" (aviso → arquivo → resumo → digitar RESTAURAR),
  "Exportar vendas (CSV)" por período, "Último backup". Aviso amarelo na barra do alto depois de mais de 7 dias.
- **Sobre** (`/sobre`): versão, data da versão, armazenamento protegido, espaço usado, conferência de todas as vendas,
  último backup e link para o guia.
- Testes: `configRepo.test.ts`, `PinPad.test.tsx`, `ConfigPage.test.tsx` e `e2e/config.spec.ts` (PIN errado/certo/
  trocado; faixa nova vende na hora; backup → mudanças → restaurar → segundo backup idêntico ao primeiro; arquivo
  inválido recusado; restauração bloqueada com venda em andamento; CSV com BOM, `;` e vírgula decimal; lembrete de
  backup).
- Screenshots 25–36 revisados nos dois tamanhos. Corrigido na revisão: botão "Salvar nome" desalinhado, "1 venda
  conferidas", item do menu quebrando em duas linhas.
- Total: 332 testes unitários/componentes + 14 e2e passando; typecheck, lint e build verdes. JS inicial: 155,6 kB
  gzip (Configurações é carregada à parte: 8,5 kB).

## M8 — Offline, atualização e acabamento (concluído)

- **Offline** (`e2e/offline.spec.ts`): depois de uma visita, sem internet: recarrega, abre o caixa, vende (dinheiro
  com troco e cartão), recarrega no meio do dia, abre todas as telas (são arquivos separados), fecha o caixa e faz o
  backup. O teste também confirma que nenhuma requisição sai para outro servidor.
- **Atualização** (`Layout.test.tsx`): com peças no carrinho o botão "Atualizar agora" fica desativado e não chama a
  atualização; com o carrinho vazio, chama.
- **Acessibilidade** (`e2e/a11y.spec.ts`): varredura em 25 telas/modais — todo controle tem nome acessível e alvo de
  clique ≥ 40 px; modal prende o foco, fecha com Esc e devolve o foco ao campo de leitura. Corrigido: links de texto
  tinham só 24 px de altura (agora 44 px); campo de arquivo escondido deixou de aparecer para leitores de tela.
- **Guia do operador** (`/guia`): lê `docs/guia-do-operador.md` (fonte única) e imprime em uma página A4
  (`e2e/guia.spec.ts` confere e gera `docs/guia-do-operador.pdf`).
- **Página não encontrada** com botão "Voltar para o caixa".
- **Medições** (`e2e/desempenho.spec.ts`, build de produção, com 300 vendas já registradas no dia, máquina de
  desenvolvimento):

  | Medida                             | Orçamento | Medido   |
  | ---------------------------------- | --------- | -------- |
  | Leitura da etiqueta → item na tela | < 100 ms  | 8–15 ms  |
  | Finalizar venda                    | < 200 ms  | ~19 ms   |
  | Abrir o app (já em cache)          | < 2 s     | ~90 ms   |
  | Abrir a lista com 301 vendas       | —         | ~240 ms  |
  | JS inicial (gzip)                  | < 250 kB  | 155,7 kB |
  | CSS (gzip)                         | —         | 6,9 kB   |
  | Tudo o que fica em cache (30 arq.) | —         | 715 KiB  |

  O computador do bazar deve ser mais lento; há folga de 5 a 10 vezes em todos os tempos.

- Total: 339 testes unitários/componentes + 19 e2e + 8 roteiros de screenshots passando; typecheck, lint e build
  verdes.

## M9 — Documentação e revisão (concluído)

- **README** em pt-BR (15 seções: rodar, testar, build, publicar no Cloudflare Pages — só documentado —, instalar
  no computador do caixa, leitor, etiquetas e calibração, backup e restauração, estrutura, onde mora cada regra,
  nova versão do banco, sincronização futura, limitações). Regra de lint que impede o domínio de importar banco,
  React ou APIs do navegador.
- **Revisor de domínio e dados:** 1 achado grave (ponto de milhar transformava `1.234,56` em `1,23`) e 9 médios —
  corrida entre finalizar/desfazer e alterações do carrinho, buracos na validação do backup, segundo Enter de
  leitores CR+LF, durabilidade da gravação, pontos cegos da conferência de integridade, troco velho ao remover um
  pagamento, limite da gaveta. Todos corrigidos com teste.
- **Revisor de experiência do operador** (rodou o build em 1024×768 e 1366×768): 2 bloqueadores (leitor lento
  virava dinheiro recebido ou finalizava a venda; ponto de milhar), 2 graves (troco errado depois de um erro de
  digitação; Enter e Esc mortos depois de clicar num valor rápido) e 10 médios (avisos cobrindo o campo de
  leitura, leitura em outra tela sem explicação, pagamento lançado invisível fora da janela, teclado numérico em
  valor sugerido, tecla perdida estragando a leitura, limite e foco do fechamento, tela Etiquetas cortada em
  1024×768, guia diferente da tela, faixas com valor repetido e fora de ordem, lembrete da maquininha pouco
  visível). Todos corrigidos; o que ficou de fora está em `notes/open-questions.md`, com o motivo.
- **Testes novos:** `e2e/leitor.spec.ts` (5 roteiros no build de produção) e 41 testes unitários/de componente
  (carrinho exclusivo, backup inválido, leitor lento, dinheiro substituído, foco das janelas, código com prefixo).
- **Screenshots finais:** 40 por tamanho em `docs/screenshots/`, regenerados e revisados depois das correções.
- **Total: 380 testes unitários/componentes + 24 e2e + 8 roteiros de screenshots passando**; typecheck, lint e
  build verdes. JS inicial 156 kB gzip; 30 arquivos em cache (723 KiB). Medições do M8 repetidas com gravação
  `strict`: sem mudança perceptível.

---

# Fase 2

## F2-M1 — Workspace (concluído)

- `docs/referencia/`: cópia local da tag atual, só para consulta (fora do git).
- Workspace pnpm: `apps/web` (o PWA da fase 1, sem mudança de comportamento), `packages/domain` (as regras puras,
  agora importadas como `@caixa/domain/...`) e `apps/api` (por enquanto só o esqueleto).
- Os construtores de teste (`factories.ts`) foram para `packages/domain/src/test/`, porque os testes do domínio e
  os do banco usam os mesmos.
- ESLint, Prettier e a verificação de caracteres invisíveis ficam na raiz e cobrem os três pacotes.
- Verificação: typecheck, lint, 380 testes (257 no domínio + 123 no app), build e 24 e2e passando. Cobertura do
  domínio: 98,9% de linhas.

## F2-M2 — Domínio novo (concluído)

- `packages/domain/src`: `types.ts` (Terminal, CashDay, CashMovement; a venda ganhou `cashDayId`, `terminalId`,
  `terminalCode`, `operatorName`, quem cancelou e `lateAfterClose`), `cashDay.ts` (abrir o dia, movimento de
  gaveta, dados do fechamento, conflito de abertura, código do terminal, dia esquecido), `closing.ts`
  (`summarizeDay`: consolidado e por terminal; dinheiro, cartão e Pix cada um com esperado × informado),
  `monthReport.ts` + `reportLayout.ts` (o layout do relatório mora num arquivo só), `sync.ts` (o contrato entre
  terminal e servidor) e `schemas.ts` (valibot, usado nos dois lados).
- Testes novos: fechamento (sangria, reforço, várias maquininhas, Pix opcional, contagem cega, tardias, por
  terminal), relatório mensal (dia a dia, mês vazio, dia sem fechamento, virada de mês), contrato de
  sincronização e schemas (negativo, float, texto no lugar de número, soma que não fecha).
- Cobertura do domínio novo: 98,8% de linhas (limite 95%).
- `packages/domain/src/v1/`: cópia temporária das regras da fase 1 que mudaram de forma. O aplicativo continua
  nelas até o F2-M4, para cada marco terminar com a verificação completa verde. Será apagada no F2-M4.
- Verificação: typecheck, lint, 493 testes (370 no domínio, contando os 79 da cópia v1, + 123 no app), build e
  24 e2e passando.

## F2-M3 — API + D1 (concluído)

- `apps/api`: um Worker (Hono) com banco D1. `migrations/0001_init.sql` (tabelas) e
  `0002_official_price_tiers.sql` (as cinco faixas oficiais, BZ001–BZ005).
- Rotas: `POST /api/pair` (código de 6 dígitos → token do terminal), `POST /api/sync/push`,
  `GET /api/sync/pull`, `POST /api/sync/bye`, `GET /api/days/:id/status`, `POST /api/days/:id/preview`,
  `POST /api/days/:id/close`; painel em `/api/admin/*` (entrar, sair, trocar senha, códigos de pareamento,
  computadores, faixas, configurações, hoje, mês, dia, backup, registro de auditoria); `GET /api/health`.
- Segurança: token do terminal e sessão do admin guardados só como hash; senha do admin em PBKDF2 (100 mil
  iterações), definida por `pnpm --filter @caixa/api admin:set-password`; cookie `__Host-`, `HttpOnly`, `Secure`,
  `SameSite=Strict`; conferência de origem; limite de tentativas de senha e de código; `audit_log`.
- `testing/sqliteD1.ts`: o mesmo servidor rodando no Node sobre `node:sqlite` (para o teste de propriedade dos
  terminais no F2-M4). As mesmas suítes rodam nos dois ambientes.
- Ajustes no domínio: `summarizeDay` não precisa mais das peças (usa `sale.itemCount`); a configuração só vem no
  pull quando mudou (`PullResponse.config`); o PIN voltou a ter 4 dígitos, como na fase 1.
- Conferido com o `wrangler dev` de verdade: o app abre em qualquer rota, a API responde em `/api/*`, o script de
  senha grava no banco local e o login funciona.
- Verificação: typecheck, lint, 602 testes (370 domínio + 109 API, sendo 53 no runtime do Workers com D1 local e
  56 no Node + 123 app), cobertura do domínio 98,8%, build e 24 e2e passando.

## F2-M4 — Cliente sincronizado (concluído)

- Banco local v2 (Dexie) com migração da fase 1 testada: nada é apagado; as tabelas antigas ficam guardadas e
  entram na "cópia deste computador".
- Pareamento (`/parear`): código de 6 números + nome do computador. Sem parear, o app só mostra essa tela, o
  guia e o "Sobre".
- Fila de envio (`outbox`) gravada na mesma transação da venda; motor de sincronização (`sync/engine.ts`) com
  envio em ordem, espera de 15 s na venda (o "Desfazer" apaga de verdade), repetição com intervalo crescente,
  lista de "registros que precisam de atenção" e bloqueio quando o computador é removido no painel.
- Estado do caixa por computador: fechado → abrir (nome + fundo de troco) / entrar (só o nome) / dia já
  fechado (ver resumo ou continuar vendendo, marcado como "após o fechamento") / dia esquecido aberto.
- Telas novas ou refeitas: cabeçalho (computador, operador, "Trocar", sincronização), Vender (venda `A-1`,
  F9 "Movimentar gaveta"), Vendas (filtro por dia e por computador, movimentos, cancelar venda de outro
  computador), Fechar o dia (situação dos computadores, contagem cega; versão mínima, o passo a passo completo
  é o F2-M5), Resumo do dia (consolidado e por computador), Sincronização, Configurações (faixas só para ver,
  "Este computador", "Cópia e planilhas").
- `packages/domain/src/v1/` apagada: o app usa só o domínio novo.
- Testes: propriedade com semente fixa (3 terminais, 300 operações, rede hostil) contra o servidor de verdade
  em `node:sqlite`; migração v1→v2; repositórios; motor de sincronização; telas. e2e agora roda contra o
  Worker de verdade (`wrangler dev` na porta 8788 com um D1 só dos testes), incluindo
  `tres-terminais.spec.ts`: três navegadores, vendas ao mesmo tempo, cancelamento vindo de outro computador,
  sangria, um fechamento só, venda após o fechamento, e dois computadores abrindo o dia no mesmo instante.
- Screenshots refeitos (49 por tamanho, 1366×768 e 1024×768) e conferidos; os da fase 1 saíram do repositório.
- Achados ao olhar as telas e corrigidos: nome do operador cortado em 1024 px; "Caixa fechado" no cabeçalho
  com o dia aberto em outro computador; botões pequenos no cabeçalho; aviso do PIN padrão que não sumia
  sozinho; venda após o fechamento só aparecia marcada depois de chegar ao servidor.

## F2-M5 — Fechar o dia (concluído)

- Fechamento em 4 passos (`/fechar/:dia`): 1. os computadores enviaram tudo? (situação de cada um, atualizada
  a cada 5 s; pendente só passa marcando "Fechar mesmo assim…") → 2. contagem cega do dinheiro → 3. total da
  maquininha ("+ outra maquininha") e Pix conferido (opcional) → 4. conferência (esperado × informado com as
  mesmas cores para dinheiro, cartão e Pix), totais do dia, tabela por computador, observações e "Fechar o dia".
- "Contar o dinheiro de novo" volta ao passo 2 e o resumo registra quantas recontagens houve.
- Resumo do dia refeito: conferência dos três meios, "Chegou depois do fechamento" (vendas e movimentos
  tardios, destacados), abertura em mais de um computador, tabela por computador (vendas, peças, dinheiro,
  débito, crédito, Pix, total, canceladas, sangrias, reforços) e linha "Todos". Imprime em uma folha A4.
- "Movimentar gaveta" agora pede confirmação ("Retirar R$ 100,00 da gaveta?") antes de gravar.
- Testes: `closingText.test.ts` (textos de situação e leitura dos campos), `fechamento.spec.ts` (passo a passo
  com duas maquininhas, Pix, recontagem, PDF de uma página e CSV; nada conferido em cartão/Pix; computador
  offline no fechamento → fechado de propósito → venda tardia aceita e destacada), e os e2e antigos adaptados.
- Screenshots refeitos (56 por tamanho) e conferidos. Achados corrigidos: resumo impresso ocupava duas folhas
  e cortava a tabela por computador; aviso "Pronto: este computador…" aparecia por cima de algumas capturas.
- Verificação: typecheck, lint, 561 testes (292 domínio + 109 API + 160 app), build e 29 e2e passando.

## F2-M6 — Painel da responsável, relatório do mês e exportações (concluído)

- `/admin`: um aplicativo à parte (carregado só nesse endereço, fora do banco local e do bloqueio de aba
  única), que funciona no celular (390×844) e no computador. Entrar com senha (mensagens de senha errada,
  tentativas restantes, espera de 15 minutos, entrada vencida), sair, trocar a senha.
- **Hoje:** dia aberto/fechado, total até agora, por forma de pagamento, vendas e peças, por computador,
  situação de cada computador; atualiza sozinho a cada 30 s; aviso de dia esquecido aberto.
- **Mês:** seletor de mês, quatro números (total, média por dia aberto, melhor dia, mês anterior com a
  comparação), tabela dia a dia no computador e cartões no celular, linha de total. Exporta Excel (.xlsx), CSV
  e imprime em uma folha A4 deitada.
- **Dias:** lista do mês e detalhe do dia (totais, conferência do fechamento, por computador, vendas, sangrias
  e reforços). Dia esquecido aberto pode ser fechado pelo painel, com tudo opcional menos o nome.
- **Faixas de preço:** criar, editar, ativar/desativar, com os avisos da fase 1 e o novo "As tags da gráfica
  desta faixa mostram R$ …". **Computadores:** código de 6 números, mudar o nome, desligar/ligar de novo.
  **Configurações:** PIN dos computadores e senha do painel. **Cópia de segurança:** cópia completa em JSON.
- Planilha: modelo puro em `packages/domain/src/monthWorkbook.ts` (fórmulas `SUM`, valores como número, segunda
  aba por forma de pagamento) e escritor próprio de .xlsx em `apps/web/src/admin/export/xlsx.ts` sobre `fflate`.
- Testes: `monthWorkbook.test.ts` (7), `xlsx.test.ts` (13, lê o arquivo de volta), `adminText.test.ts` (9),
  `admin.test.tsx` (6, telas contra o servidor de verdade: senha errada e bloqueio, entrada vencida, aviso de
  mudança de valor, fechar dia esquecido), `admin.spec.ts` (3 e2e em 390×844: roteiro completo com um caixa
  vendendo em outra janela, XLSX e CSV baixados e lidos de volta, alvos de toque ≥ 44 px, nada rola para o lado,
  bloqueio após 5 senhas erradas, mês em uma folha A4 deitada).
- Screenshots do painel em `docs/screenshots/painel-390x844/` e `painel-1366x768/` (19 telas cada, mais o PDF
  do mês) e conferidos. Achados corrigidos: "Dezembro De 2026" e "Segunda-Feira" com maiúsculas a mais;
  botões de exportar ficavam depois de uma lista longa no celular; dia da semana quebrava linha na tabela;
  título "Mês" sobrava na impressão; atalhos em texto corrido pequenos demais para o dedo.
- Segurança achada no teste: a cópia completa levava o PIN embaralhado dos computadores (4 números se
  adivinham em instantes a partir do embaralhado). O servidor não manda mais o PIN na cópia.

## F2-M7 — Arte para a gráfica (concluído)

- **Etiquetas → "Arte para a gráfica"** (caixa) e **Tags** (painel): a mesma tela. Escolher os valores, ver a
  prévia da tag e baixar dois PDF vetoriais: a arte (uma página por valor, 49,8 × 84,9 mm) e, em A4, a prova para
  aprovar mais as instruções para a gráfica. Funciona sem internet no caixa.
- **Painel → Tags → "Contatos e medida da tag"**: WhatsApp, Facebook, Instagram, largura e altura. A tela recusa
  medida em que o código de barras não caiba e diz o mínimo. Chega aos computadores na sincronização.
- Código: geometria pura em `packages/domain/src/tagArt.ts` (e medidas da letra em `tagFont.ts`); PDF em
  `apps/web/src/tagArt/tagPdf.ts`; prévia em `TagPreview.tsx` a partir da mesma lista de formas.
- Exemplos: `docs/exemplo-arte-grafica.pdf` e `docs/exemplo-prova-e-instrucoes.pdf` (gerados pelo próprio app em
  `pnpm screenshots`).
- **Leitura automática:** `apps/web/src/test/readBarcodes.ts` desenha a página do PDF como imagem e lê o Code 128.
  Tags lidas em 600, 300 e 203 dpi, na menor largura aceita (38,1 mm) e na prova; as 34 etiquetas A4 do exemplo
  lidas em 300 dpi. Também conferidos: tamanho da página em pontos, nenhuma imagem dentro do PDF, guias em
  camada que não imprime, larguras da letra iguais às do arquivo da fonte.
- Achados ao olhar o PDF e corrigidos: a vírgula de "R$ 999,50" encostava nas barras (o leitor lia mesmo assim);
  setas da prévia com 40 px de largura, também na tela Etiquetas.
- Não testado: impressão em gráfica de verdade e leitura com o leitor do bazar. Depende da prova impressa.
- Verificação: typecheck, lint, 624 testes (319 domínio + 109 API + 196 app), build, 35 e2e e 10 sequências de capturas.

## F2-M8 — Ajustes da fase 1 (concluído)

- **Leitor lento:** filtro aceita até cerca de 60 ms entre teclas, com `isTierCode` como primeiro critério. Testes com
  os tempos das teclas fixados (`scanGuard.test.ts`) e no navegador (etiqueta a 37, 45 e 53 ms; código de produto a
  55 ms, com a janela de pagamento aberta).
- **README, "Configurar o leitor":** passo a passo genérico (teclado EUA, Enter, atraso 0) e teste.
- **Nuvem como backup:** mensagem com a última sincronização em Configurações → Cópia e planilhas; lembrete de cópia
  só quando o computador está há mais de uma semana sem nuvem e sem cópia.
- **`docs/compras.md`:** lista mínima, com características e sem marcas nem preços.
- **Desempenho medido** (versão de produção, dia com 300 vendas já gravadas, Chromium do Playwright, máquina de
  desenvolvimento; `desempenho.spec.ts` repete a medição e falha se passar do limite):

  | Medida                       | Normal | CPU 4× mais lenta | Limite  |
  | ---------------------------- | ------ | ----------------- | ------- |
  | Abrir o caixa (já instalado) | 88 ms  | 243 ms            | 2000 ms |
  | Leitura → peça na tela       | 6,5 ms | 21 ms             | 100 ms  |
  | F4 → janela de pagamento     | 7,5 ms | 19 ms             | 300 ms  |
  | Finalizar → venda gravada    | 19 ms  | 116 ms            | 200 ms  |
  | Abrir a lista de vendas      | 157 ms | 546 ms            | 2000 ms |

- Verificação: typecheck, lint, 641 testes (319 domínio + 109 API + 213 app), build, 36 e2e e 10 sequências de capturas.
  A medição da tabela variou nas repetições (finalizar com CPU 4× mais lenta: 50 a 116 ms), sempre dentro do limite.

## F2-M9 — Publicação preparada (aguardando autorização)

- `wrangler.jsonc` com local, staging e production; `pnpm cloudflare:login`, `deploy:staging`, `deploy:production`,
  `admin:set-password` e `smoke`.
- README, "Publicar (passo a passo para leigos)": conta com o e-mail do bazar, banco, publicação, senha, conferência,
  ligar os computadores, versão nova, voltar atrás.
- Testes dos scripts (`publish.node.test.ts`). Ensaio sem publicar (`wrangler deploy --dry-run`) nos dois ambientes e
  `pnpm smoke` contra o servidor local.
- **Não foi feito:** conta, banco na nuvem e publicação. Dependem da autorização no chat.
- Verificação: typecheck, lint, 647 testes (1 pulado), build e 36 testes de ponta a ponta passando.

## F2-M10 — Revisão independente, senha no plano gratuito e documentos (concluído; nada publicado)

- **Senha do painel:** PBKDF2 com 10.000 voltas, medido em cerca de 4 ms de processamento (eram 13). Compensação: limite de
  erros por endereço e por conta, com bloqueio temporário. Números em `notes/decisions.md`.
- **Vendas por enviar:** o navegador pergunta antes de fechar, o contador fica em destaque depois de 5 minutos, e a tela
  Sincronização mostra se o armazenamento está protegido.
- **Revisão independente** com três subagentes. Corrigido o que era relevante no envio, no fechamento, na segurança e nas
  telas (lista em `notes/decisions.md`). O que ficou está em `notes/open-questions.md`.
- **Processamento por pedido** medido nas rotas do caixa e do painel; respostas grandes saem em pedaços. Dois casos raros
  ainda podem passar de 10 ms: conferir no staging.
- **Documentos:** guia do operador (uma folha A4), README com o ensaio para três computadores, "Publicar" com a conta do bazar.
- **Teste instável corrigido:** "a computer that has been a long time without the cloud" falhava em 4 de 60 repetições por uma
  corrida no próprio teste; depois da correção, 120 de 120.
- **Não foi feito:** conta da Cloudflare, banco na nuvem e publicação. Aguardam o aviso de que a conta do bazar está pronta.
- Verificação: typecheck, lint, 699 testes (1 pulado), build, 39 testes de ponta a ponta e 12 roteiros de capturas passando.

## F2-M11 — Staging no ar e processamento medido na Cloudflare (concluído; produção não publicada)

- **Conta do bazar** em uso pelo token em `apps/api/.env` (fora do Git). `.dev.vars` local criado e documentado.
- **Staging:** <https://<your-worker>.workers.dev>, com banco, migrations e as cinco faixas oficiais.
- **Antes de publicar:** resumo do dia guardado e somado pelo banco, primeira carga em páginas de 50, senha de 14 caracteres.
- **Corrigido por causa das medições:** envio de 50 para 20 registros, primeiro envio pequeno, preparo do código ao carregar e
  login com uma ida a menos ao banco. Números em `notes/decisions.md`.
- **Conferido no endereço do staging, na versão final:** `pnpm smoke` (9 itens) e, pelo navegador, painel, login, parear, abrir o dia,
  venda, sincronização, venda no painel e Excel do mês.
- Verificação: typecheck, lint, 716 testes (1 pulado) e 39 de ponta a ponta. Numa das rodadas, "a sale in progress survives a
  reload" falhou ao abrir o caixa, com a medição rodando no mesmo computador. Não se repetiu em 55 repetições do mesmo
  teste nem na suíte completa seguinte; a causa não foi encontrada.
- **Falta:** ensaio com os três computadores do bazar e autorização para a produção.

## F2-M12 — Abertura sem aviso falso, teste no staging e kit do ensaio (produção não publicada)

- **Teste instável:** a causa era uma corrida ao abrir o caixa durante uma sincronização, que mostrava o aviso de "sem
  internet" com a internet funcionando. Corrigida no aplicativo (`syncEngine.request()` e `workedSince`). Números em
  `notes/decisions.md`.
- **`pnpm test:staging`:** três navegadores fazem um dia inteiro no staging e o teste apaga tudo o que criou. `pnpm clean:staging`
  limpa à mão, só no staging.
- **`docs/kit-ensaio/`:** lista do ensaio, guia do operador, prova das tags, tags para recortar e "Como ligar este computador".
- Verificação: typecheck, lint, formatação, 725 testes (1 pulado), build, 41 de ponta a ponta e `pnpm kit` (5) passando.
  Numa primeira rodada, `desempenho.spec.ts` passou do limite ao finalizar com o processador 4× mais lento (248 ms; sozinho, 62 a
  84 ms em 5 repetições). Anotado em `notes/open-questions.md`.
- **Staging (09/12):** correção publicada só no staging (`e7076755`). `pnpm test:staging` falhou na 1ª rodada por causa do teste:
  um computador do ensaio manual de 08/12 estava sem contato, e o fechamento pedia, com razão, que alguém dissesse que ele não foi
  usado. O teste passou a responder isso (`notUsed`). 2ª rodada: **passou em 57,8 s**. Depois, `pnpm clean:staging` e, com
  autorização, o computador "Teste1" e o dia 08/12 do ensaio manual foram apagados: o staging tem só as 5 faixas, sem
  computadores, dias, vendas ou códigos.

## F2-M13 — Fechar o dia e parear à prova de corte e de repetição (09/12/2026)

- **Servidor:** fechar o dia grava tudo num `batch` e aceita repetir o mesmo pedido (`requestId`, coluna
  `closing_request_id`, migration `0003`); parear grava tudo num `batch` só, com o token criado pelo computador, e o mesmo
  código com o mesmo token devolve o mesmo computador. Fechamento com uma ida ao banco antes de gravar (eram três); parear
  com duas (eram quatro).
- **Tela:** parear, fechar no caixa e fechar pelo painel tentam de novo sozinhos em erro 5xx (até 3 vezes, 1, 2 e 4 s), com
  "Tentando de novo…". O erro só aparece se as tentativas falharem.
- **Testes:** `apps/api/test/suite-cut.ts` corta o pedido em cada ida ao banco (antes e depois) e repete, nos dois
  ambientes; `apps/web/src/sync/retry.test.ts` (regra das tentativas e servidor de verdade com a resposta cortada).
- Verificação: typecheck, lint, formatação, 747 testes (1 pulado: 320 domínio + 174 API + 253 app) e 42 de ponta a ponta.

## Repositório público: limpeza e documentação em inglês (09/12/2026)

- **Auditoria e histórico:** backup em bundle; gitleaks e buscas manuais em todos os commits, mensagens, autores e PDFs;
  limpeza do estado atual; histórico reescrito com `git filter-repo`; nova varredura sem achados (os 2 falsos positivos
  de teste estão em `.gitleaksignore`). O backup antigo continua íntegro (`git bundle verify`).
- **Código:** nome do bazar configurável no painel; contatos de exemplo na tag; `wrangler.local.jsonc` ignorado com
  `wrangler.example.jsonc`; `STAGING_URL` obrigatório no teste do staging e no kit; pacotes `@charity-bazaar-pos/*`.
- **Documentação:** README em inglês com 15 capturas de dados fictícios; manual e notas em `docs/pt-BR/`; `LICENSE`,
  `SECURITY.md`, `CONTRIBUTING.md`, modelos de issue e CI (typecheck, lint, formatação e testes, sem segredos nem deploy).
- Verificação: typecheck, lint, formatação, 750 testes (1 pulado), build e 42 de ponta a ponta; capturas (12 roteiros).

## Produção nomeada, suporte técnico e limite do D1 (17/12/2026)

- **Nome da produção (só registrado):** programa `caixa` (`https://caixa.<your-account>.workers.dev`) e banco
  `caixa-bazar-production`, em `wrangler.example.jsonc`, no script de publicar, nos testes e nos manuais. Nada foi criado na
  Cloudflare e a produção não foi publicada.
- **Suporte técnico:** _Configurações → Suporte técnico_ no painel (nome, WhatsApp, horário, mostrar ligação), sincronizado
  para os caixas. A tela **?** e o `/guia` mostram "Algo deu errado?" com o plano B (botões de valor, continuar sem
  internet, outros caixas, caderno) e **Chamar no WhatsApp** com a mensagem "Bazar – problema no {caixa}: ". Sem contato:
  "Fale com a coordenação do bazar". _Computadores_ diz onde configurar. Guia do operador com o plano B do caderno.
- **Limite do D1 (82% no dia 8, no staging):** medido por `apps/api/test/suite-writes.ts`. Venda típica 18 → 11 linhas,
  ciclo de sync sem novidade 1 → **0**, dia do bazar ~13 mil → **~4.400 linhas (4,4% do limite)**. Janela de contato no
  lugar do "estou vivo" a cada ciclo; `idx_audit_at` removido; `sale_items` e `payments` `WITHOUT ROWID` (migration
  `0004`). Limite atingido: o caixa continua vendendo e mostra "Os dados vão ser enviados mais tarde".
- **Staging leve:** `pnpm test:staging` com 5 vendas; `pnpm measure:staging` pede para digitar `MEDIR`. Aviso no README e no
  manual: não rodar testes pesados no staging em dia de bazar.
- Verificação: format, lint, typecheck, 767 testes (1 pulado: 328 domínio + 182 API + 257 app), 45 de ponta a ponta
  (novos: `suporte.spec.ts`, `limite-diario.spec.ts`) e build. Capturas refeitas com contato fictício; nova no README:
  `16-something-went-wrong.png`. Guia impresso continua em uma folha A4 (saíram duas dúvidas menores para caber).

## Estado atual (17/12/2026)

- **Repositório público** em <https://github.com/levimbraga/charity-bazaar-pos>, com varredura de segredos, proteção
  contra envio de segredos e relato privado de vulnerabilidades ativos. O CI passa na `main`.
- **README ampliado:** como o projeto começou, o que o sistema faz, diagramas da venda offline e do fechamento,
  decisões de projeto, testes (contagem de 09/12), impacto esperado, custo, sustentabilidade e como apoiar a
  instituição.
- **Correção achada pelo CI:** o "Gerado em" da planilha do mês usava o fuso do computador. Agora usa o horário de São
  Paulo, como o resto do sistema (testado em UTC, São Paulo e Tóquio).
- **Staging na versão atual**, publicado com `wrangler.local.jsonc`; `pnpm smoke` passou nos 9 itens. O smoke não testa
  parear nem fechar o dia: isso é do `pnpm test:staging`, que precisa da senha do painel.
- **Backup** com o histórico antigo em `../caixa-bazar-backup-2026-12-09.bundle`, fora do repositório e nunca enviado:
  ele ainda tem os dados que saíram do histórico.

### Próximos passos

1. **Ensaio com o leitor:** testar o leitor de código de barras de verdade nas tags de prova e nas etiquetas A4.
2. **Planilha da coordenação:** ver a planilha mensal usada hoje e ajustar o relatório do mês a ela
   (`open-questions.md`).
3. **Prova da gráfica:** mandar a arte, receber a prova impressa e conferir medidas e leitura dos códigos.
4. **Ensaio no bazar:** os três computadores no staging, com o kit impresso (`pnpm kit` com `STAGING_URL`).
5. **Produção:** criar o banco `caixa-bazar-production`, publicar o programa `caixa`, definir a senha, ligar os
   computadores, trocar o PIN e preencher o suporte técnico no painel (manual, seção 6).
