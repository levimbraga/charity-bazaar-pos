# PLAN — Fase 2: vários terminais, nuvem, relatório mensal e tag da gráfica

## 1. Entendimento

O bazar tem **uma gaveta** e **três pessoas atendendo ao mesmo tempo**, cada uma num computador. A fase 1 era um
caixa por computador, sem servidor. A fase 2 troca a "sessão por computador" por um **dia de caixa** único
(`day-AAAA-MM-DD`), compartilhado pelos terminais, e põe a nuvem (Cloudflare Worker + D1) como fonte central,
**sem tirar o offline**: a venda é gravada no computador e aparece na hora; uma fila de envio leva para o servidor
quando há internet. O fechamento passa a ser feito no servidor, consolidando todos os terminais, com contagem
cega da gaveta, conferência da maquininha (uma ou mais), Pix opcional, sangria e reforço. A responsável ganha um
painel (`/admin`, pensado para o celular) com o dia, o mês dia a dia e a exportação para a diretoria (XLSX com
fórmulas, CSV, impressão), além da gestão das faixas oficiais (R$ 5, 10, 15, 20, 30), dos computadores e do PIN.
As faixas deixam de ser editadas no terminal. A etiquetagem principal passa a ser a **tag da gráfica** já
impressa com valor e código de barras: o app gera a arte vetorial do verso, uma página por valor. O que não muda:
dinheiro em centavos inteiros, nada se perde nem é sobrescrito, textos simples em pt-BR.

## 2. Desenho da sincronização (1 página)

**Peças.** Um único Worker serve o aplicativo (arquivos estáticos) e a API em `/api/*`, na mesma origem. O D1
guarda tudo; cada linha sincronizável recebe um `server_seq` crescente na gravação. No terminal, o Dexie v2 ganha
`outbox` (fila de envio) e `syncState` (cursor, última sincronização, erros, diferença de relógio).

**Escrita local.** Toda operação de negócio grava o registro **e** a entrada do `outbox` na mesma transação:
`day.open`, `sale.create` (a venda inteira: venda + peças + pagamentos, um registro só), `sale.cancel` e
`movement.create`. A venda fica 15 s "segurada" na fila para o Desfazer continuar apagando de verdade; depois
disso, só cancelamento.

**Push** — `POST /api/sync/push`, até **50 operações ou 256 KB** por lote, na ordem da fila. O servidor valida
cada operação com o mesmo schema do cliente e responde por item: `ok`, `rejected(motivo)` ou
`conflict(estadoAtual)`. `ok` sai da fila; `rejected`/`conflict` saem da fila e vão para a lista de problemas da
tela Sincronização (não travam o resto). Tudo é _upsert por id_: reenviar não duplica.

**Pull** — `GET /api/sync/pull?since=<server_seq>`: faixas de preço, configurações, dias de caixa recentes e as
vendas e movimentos **de todos os terminais** nesses dias (para o resumo do dia e para cancelar venda de outro
caixa). Até 500 linhas por resposta, com `hasMore`. A resposta traz a hora do servidor; o terminal guarda a
diferença e passa a usar a hora corrigida.

**Gatilhos.** Push logo depois de cada operação; ciclo push+pull a cada 10 s quando online; ao voltar a conexão e
ao voltar o foco; recuo exponencial (10 s → 5 min) em erro. Um ciclo por vez (Web Lock). Nunca bloqueia a venda.

**Por que não há conflito.** Cada terminal só cria registros próprios (ids UUID gerados nele; número da venda por
terminal, exibido `B-17`). As únicas mudanças posteriores são de mão única: venda `completed → cancelled` e dia
`open → closed`. O servidor nunca desfaz uma transição e devolve o estado atual quando recebe algo incompatível.

**Dia de caixa.** O id é a data local de São Paulo, então dois terminais offline que abrem o dia chegam ao mesmo
id. No servidor vale a primeira abertura gravada; todas as aberturas ficam em `cash_day_openings` e fundos
diferentes aparecem no fechamento. As vendas pertencem ao dia que estava aberto no terminal quando foram feitas
(`cashDayId` na venda); o relógio só serve para exibir a hora.

**Fechamento.** Só com internet, no servidor, numa transação com guarda `closed_at IS NULL`. Antes, a tela mostra
cada terminal (último contato e quantas operações ainda não enviou — o terminal informa isso em todo ciclo). Fecha
quando todos estão em dia, ou com confirmação explícita. O resumo é calculado no servidor com as mesmas funções
de `packages/domain`.

**Depois do fechamento.** Venda, movimento ou cancelamento que chega para um dia fechado é **aceito** e marcado
`lateAfterClose`; aparece destacado no dia e no mês e entra nos totais (o dinheiro existiu). Nada é descartado.

**Segurança.** Terminal: token aleatório (o servidor guarda só o hash), obtido com um código de 6 dígitos válido
por 10 min e de uso único. O token só permite sincronizar, ver o estado do dia e fechá-lo. Admin: senha (PBKDF2)
e cookie de sessão `HttpOnly; Secure; SameSite=Strict`. Desativar um terminal revoga o token na hora.

**Testes.** O servidor é um app Hono cuja lógica fala com o banco pela interface do D1; nos testes de propriedade
ela roda no Node sobre `node:sqlite` com o **cliente de verdade** (Dexie + fila) em três instâncias, com rede que
perde pedidos, perde respostas, repete e entrega lotes antigos. Os testes de integração rodam no runtime do
Workers com D1 local; o e2e usa três contextos de navegador contra `wrangler dev`.

## 3. Marcos

Ao fim de cada um: `pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm test:e2e`, notas, commit e
relatório de até 5 linhas.

### M1 — Workspace

- Copiar a tag de referência para `docs/referencia/tag-atual.pdf` (commit próprio).
- `pnpm-workspace.yaml`; mover o PWA para `apps/web/` (`src`, `e2e`, `public`, `scripts`, configs); mover
  `src/domain` para `packages/domain/src`; criar `apps/api/` vazio (Worker "hello" + config).
- Arquivos: `package.json` (raiz, scripts que delegam), `apps/web/*`, `packages/domain/package.json`,
  `eslint.config.js` (raiz), `tsconfig.base.json`.
- Aceite: os 380 testes e os 24 e2e passam na estrutura nova, sem mudança de comportamento.

### M2 — Domínio novo

- `types.ts` (Terminal, CashDay, CashMovement, venda com `terminalId`/`cashDayId`/`operatorName`/
  `lateAfterClose`), `cashDay.ts` (id do dia, abertura), `dayClosing.ts` (resumo consolidado e por terminal,
  esperado com sangria/reforço, maquininhas, Pix, tardias), `monthReport.ts` + `reportLayout.ts` (configuração
  única do layout), `sync.ts` (operações, resultados, transições), `schemas.ts` (valibot, compartilhado).
- Aceite: testes unitários; cobertura do domínio ≥ 95%.

### M3 — API + D1

- `apps/api`: migrations, Hono, autenticação (terminal e admin), pareamento, push/pull, estado do dia, prévia e
  fechamento, relatórios, faixas, terminais, configurações, backup, `audit_log`, limite de tentativas.
- Aceite: testes de integração no runtime do Workers com D1 local.

### M4 — Cliente sincronizado

- Dexie v2 + migração (dados da fase 1 viram `legacy`), repositórios novos (`cashDaysRepo`, `movementsRepo`,
  `terminalRepo`, `outboxRepo`), motor de sincronização, indicador, tela de pareamento, abrir/entrar no dia,
  cancelar venda de outro caixa, trocar operador, movimentar gaveta, Vendas do dia com filtro e aba Movimentos.
- Aceite: teste de propriedade (3 terminais, 300 operações) e e2e de 3 terminais.

### M5 — Fechar o dia

- Tela em passos: terminais → contagem cega → maquininha(s) e Pix → conferência → fechar. Resumo imprimível e
  CSV consolidados.
- Aceite: e2e com terminal offline no fechamento + envio tardio destacado; screenshots revisados.

### M6 — Painel admin e relatório mensal

- `/admin`: entrar, Hoje, Mês, Dias, Faixas, Computadores, Configurações, Backup. XLSX, CSV e impressão.
- Aceite: e2e do admin em 390×844; XLSX lido de volta no teste (fórmulas e números).

### M7 — Arte para a gráfica

- PDF vetorial do verso da tag, prova, instruções; decodificação automática do código (gráfica e A4).
- Aceite: `docs/exemplo-arte-grafica.pdf` gerado; testes de decodificação passam.

### M8 — Ajustes

- Leitor (rajada até ~60 ms, `isTierCode` como filtro principal), mensagem de backup, `docs/compras.md`,
  desempenho com CPU 4×.

### M9 — Deploy preparado → **parar e perguntar**

- Config dos ambientes, scripts `deploy:staging`/`deploy:production`, setup da senha, seed, README "Publicar".

### M10 — Revisão independente e documentação

- Três revisores (sincronização/dados, segurança da API, UX), correções, guia do operador, definição de pronto.

## 4. Riscos e mitigação

| Risco                                                                 | Mitigação                                                                                                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Venda perdida ou duplicada na sincronização                           | Registro + fila na mesma transação; upsert por id; teste de propriedade com rede hostil; nada sai da fila sem resposta do servidor |
| Limites do plano gratuito do D1 (100 mil linhas gravadas/dia)         | Orçamento estimado em `notes/decisions.md` (~15 mil/dia no pior caso); o caixa continua vendendo mesmo se o servidor recusar       |
| Relógio errado no computador                                          | O dia vem do `cashDayId`; o terminal corrige a hora pela do servidor; `receivedAt` gravado no servidor                             |
| Terminal roubado                                                      | Token só sincroniza e vê o dia; desativar no painel revoga na hora; sem acesso a meses, faixas ou pareamento                       |
| Migração do banco local quebrar dados da fase 1                       | Teste que abre um banco v1 com dados e confere o v2; nada é apagado                                                                |
| Código de barras da tag ilegível                                      | Contas de módulo/zona quieta documentadas; decodificação automática do PDF no teste; instrução de testar 1 tag antes do lote       |
| Majors novos (Wrangler 4, plugin de testes do Workers, Hono, valibot) | Configuração a partir da documentação atual; versões e limites registrados em `notes/decisions.md`                                 |

## 5. Contradições e lacunas da especificação — decisões

1. **"Pages + Workers" × documentação atual.** A doc do Cloudflare hoje recomenda um Worker com arquivos
   estáticos (`assets`) para SPA + API. Uso **um Worker só**: mesma origem sem CORS, um deploy, e o
   `wrangler dev` serve app + API para o e2e. Continua tudo numa conta Cloudflare, sem custo.
2. **Nome do arquivo da tag.** Em Downloads ele se chama `arquivo-original.pdf` (com espaços, não `_`). Usei esse.
3. **"Cada linha tem `server_seq`".** Peças e pagamentos são filhos imutáveis da venda e viajam junto com ela;
   o `server_seq` fica na venda, no movimento, no dia, na faixa e na configuração.
4. **Dia esquecido × fechamento só com internet × "nunca bloquear o caixa".** Com internet, o sistema pede para
   fechar o dia anterior antes de abrir o de hoje. Sem internet não dá para fechar; nesse caso (e só nele) a
   tela oferece "Abrir o dia de hoje mesmo assim" e o dia antigo fica pendente, com aviso, até alguém fechar.
5. **Dia já fechado e ainda há cliente.** Não existe reabrir (a transição é de mão única). A tela "Caixa
   fechado" oferece "Continuar vendendo hoje": as vendas entram no dia como "após o fechamento", destacadas.
6. **Cancelamento que chega depois do fechamento** (terminal estava offline): aceito e destacado, pelo mesmo
   motivo da venda tardia. A tela só deixa cancelar venda de dia aberto.
7. **Desfazer (10 s) × envio imediato.** A venda espera 15 s na fila antes de ser enviada; se já tiver ido, o
   Desfazer vira cancelamento.
8. **Restaurar backup no terminal.** Com a nuvem como fonte, restaurar um arquivo antigo por cima de um terminal
   sincronizado poderia repetir números e ressuscitar vendas. A restauração sai do terminal; "Fazer backup"
   continua (cópia local) e o painel ganha o backup completo.
9. **Tabelas além da lista:** `pairing_codes`, `login_attempts` e `cash_day_openings`.
10. **Senha do admin:** o hash fica no D1 (definido por script de setup, nunca no código), para a responsável
    poder trocar a senha pelo painel sem depender de alguém técnico. Não entra no backup.
11. **PIN do terminal:** passa a ser definido no painel e chega aos terminais pela sincronização.
12. **Testes da fase 1.** Todo o e2e passa a rodar contra `wrangler dev` (app + API + D1 local), com um
    endpoint de limpeza que só existe no ambiente `local`. Testes que falavam de "sessão", de editar faixa no
    terminal, de restaurar backup e de ver o esperado antes de contar mudam de propósito (registrado nas notas).
13. **Operador:** o nome é pedido ao entrar no dia e pode ser trocado a qualquer momento; fica gravado em cada
    venda, movimento e cancelamento.
