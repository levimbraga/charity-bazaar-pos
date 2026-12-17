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

## Banco

- **Campo `position` em `SaleItem` e `Payment`:** o IndexedDB devolve os registros por id (UUID aleatório), então a
  ordem de entrada se perderia. `position` preserva a ordem no detalhe da venda e no desfazer.
- **Sessão aberta:** o IndexedDB não indexa `null`, então a sessão com `closedAt === null` é achada varrendo as
  sessões (são poucas: 2 ou 3 por semana). O índice `closedAt` da especificação foi mantido.
- **Seed só uma vez:** marcado com a configuração `seeded`. Não roda de novo depois de uma restauração nem se todas
  as faixas forem desativadas.
- **Modelos de etiqueta:** podem ser excluídos (não são registros de negócio), mas sempre sobra pelo menos um e
  sempre existe exatamente um modelo padrão.
- **Restauração:** o arquivo é validado de novo dentro de `restoreBackup`, antes de qualquer escrita.
- **`lastBackupAt`**: no M3 era gravado depois do download; a partir do M7 é gravado **antes** de exportar (ver
  "Configurações e backup"), para o arquivo carregar a própria data.

## Tela do caixa (M4)

- **Enter no campo "valor recebido" registra o dinheiro e finaliza na mesma tecla** quando o valor cobre o que falta:
  o troco já estava na tela enquanto a pessoa digitava. O troco continua visível no banner verde por até 60 s (ou até
  a próxima venda começar), porque é depois do Enter que a operadora entrega o troco. "Desfazer" fica 10 s.
- **Clicar numa forma de pagamento com a venda já paga troca a forma do último pagamento** (ex.: marcou Débito, a
  cliente pediu Crédito) em vez de dar erro.
- **Leitura com o foco num botão (sem janela aberta) vale como leitura normal**; o Enter do leitor não "clica" o
  botão. Com janela aberta a leitura é recusada com o aviso "Feche esta janela antes de ler etiquetas." e nada muda.
- **A proteção bloqueia qualquer rajada**, não só códigos `BZ###`: nenhum código de barras (inclusive EAN numérico de
  produto) vira valor recebido. Rajada = teclas com menos de 35 ms entre si, 3+ caracteres, Enter/Tab em até 60 ms.
- **Atalhos de uma tecla (1–4, ?) esperam 45 ms** antes de agir e são cancelados se outra tecla chegar: assim um
  código que começa com "2" não escolhe Débito. Teclas de função (F2, F4, F8) agem na hora.
- Campo de leitura com `inputMode="none"`: em tablet o teclado virtual não cobre a tela; leitor e teclado físico
  continuam funcionando.
- Janelas: título e rodapé (botões) fixos, só o miolo rola; cabem em 768 px de altura.
- Botão de desistir das confirmações chama "Voltar" (e não "Cancelar"), para não confundir com cancelar venda.

## Vendas e fechamento (M5)

- **Rascunho da venda**: a tela muda na hora e a gravação no IndexedDB termina poucos milissegundos depois (fila em
  ordem). Recarregar nesse intervalo perderia só a última tecla; uma pessoa não consegue ser tão rápida. Não foi criado
  espelho em `localStorage`: duas fontes de verdade poderiam ressuscitar uma venda já finalizada, o que é pior.
- **Cancelar venda**: uma janela só — o título é a pergunta "Cancelar a venda N de R$ X?", o corpo pede o motivo
  (4 motivos rápidos + "Outro…") e o botão vermelho confirma. Menos cliques do que motivo + confirmação separada.
- **"Baixar vendas (CSV)" baixa os dois arquivos** (vendas e itens) em sequência. Na primeira vez o Chrome pode
  perguntar se permite vários downloads; documentado no README.
- **Resumo do caixa** tem endereço próprio (`/resumo/:id`), então dá para reabrir e reimprimir o fechamento de
  qualquer sessão antiga a partir de Vendas.
- Tela Vendas: com o caixa fechado mostra a sessão mais recente (somente leitura).
- Impressão: `@page` padrão A4 com 15 mm de margem (relatórios); as folhas de etiqueta usam a página nomeada
  `labels` com margem zero.

## Etiquetas (M6)

- **Uma folha = um SVG com `viewBox` em milímetros** (210 × 297). Tudo que é desenhado usa mm como unidade, então a
  prévia é só o mesmo SVG reduzido e a impressão sai em tamanho real sem contas de pixel.
- **O preço da etiqueta vem do valor da faixa** ("R$ 10", "R$ 2,50"), não do nome livre da faixa: o que está impresso
  tem que ser o que o caixa cobra.
- **Faixa colorida na lateral esquerda** (3 mm) em vez de borda em volta: borda inteira denuncia qualquer desalinho
  da folha; a faixa lateral tolera. Em impressora P&B sai em cinza; a informação é o preço.
- **"Folhas inteiras" completa primeiro a folha em andamento** e depois acrescenta folhas cheias; assim dá para pedir
  "1 folha de R$ 10" depois de algumas avulsas sem sobrar buraco.
- **Linhas de recorte**: ligadas por padrão no modelo "para recortar" e desligadas nos demais; a operadora pode
  trocar na tela.
- A fila fica em `sessionStorage` (só ids de faixa e quantidades): sobrevive a recarregar e a ir para outra tela.
- A fila é limitada a 20 folhas por impressão.
- A janela de impressão abre sozinha ao tocar em "Imprimir" (uma vez); a rota também tem botão "Imprimir".
- O editor de modelos exige que o código de barras caiba **com** o nome do bazar ligado, para a opção poder ser
  ligada/desligada depois sem quebrar a impressão.

## Configurações e backup (M7)

- **PIN:** a tela Configurações pede o PIN toda vez que é aberta (sair da página tranca de novo). Enquanto o PIN é
  o padrão, a própria tela do PIN diz "O PIN inicial é 1234" — sem isso, a primeira pessoa a configurar ficaria
  travada. O texto "o PIN só evita mudanças sem querer, não é senha de segurança" aparece no PIN, na troca e no Sobre.
  A troca recusa voltar para 1234.
- **Faixas de exemplo:** além de editar, há o botão "Os valores já estão certos", que só tira o aviso de exemplo
  (caso os valores reais coincidam com os de exemplo). Editar o valor de uma faixa também tira a marca dela.
- **Mudar valor de faixa:** o aviso tem três saídas — Voltar, "Criar faixa nova" (a antiga fica como está) e
  "Mudar mesmo assim".
- **Faixa desativada:** some dos botões e da tela Etiquetas, mas etiquetas antigas dela continuam sendo lidas (com
  aviso), para não travar a fila por causa de uma peça antiga.
- **Nome do caixa:** vale a partir da próxima abertura (a sessão aberta guarda o nome com que foi aberta).
- **Restaurar:** dois passos — aviso + escolher arquivo; depois resumo do arquivo + digitar RESTAURAR. Bloqueado com
  venda em andamento. Arquivo inválido não altera nada. Depois de restaurar, a página recarrega do zero.
- **Data do backup dentro do arquivo:** "último backup" é gravado antes de exportar, então o arquivo carrega a própria
  data; ao restaurar num computador novo aparece a data daquele backup, não "Nunca". (Se o download falhar, a data
  volta ao valor anterior.)
- **Lembrete de backup:** conta dias inteiros; avisa a partir do 8º dia sem backup, para um bazar que faz backup uma
  vez por semana nunca ver o aviso. Sem nenhum backup, só avisa quando a primeira abertura de caixa tem mais de 7 dias.
  O aviso aparece na barra do alto (com link) e na seção Backup.
- **CSV por período:** duas datas (hoje por padrão); período sem vendas não baixa nada e avisa.
- **Sobre:** a conferência de integridade roda sobre todas as vendas do computador, não só as do caixa aberto.

## Acabamento (M8)

- **Guia do operador com fonte única:** o texto mora em `docs/guia-do-operador.md`; a tela `/guia` lê esse arquivo
  com um leitor mínimo de Markdown (títulos, listas e negrito). Assim o guia do repositório e o do aplicativo nunca
  divergem. Um teste garante que o arquivo só usa o que o leitor entende e que cabe em uma página.
- **Links de texto** têm pelo menos 44 px de altura (classe `text-link`), mesmo no meio de uma frase.
- **Teste de desempenho** faz 300 vendas pela tela de verdade antes de medir (cerca de 50 s); fica na suíte e2e.

## Revisão independente (M9)

Dois revisores (subagentes) olharam o projeto pronto: um o domínio e os dados, outro a experiência de quem opera o
caixa, usando o build de produção. Decisões tomadas a partir dos achados:

- **Ponto como separador de milhar:** `1.234,56` vira `1234,56`. Um ponto seguido de até 2 números continua sendo
  decimal (`12.50`, teclado numérico americano); com 3 números depois, ou quando vem uma vírgula, é milhar.
- **Gaveta até R$ 99.999,99:** fundo de troco e contagem do fechamento aceitam mais que o limite de uma peça
  (R$ 9.999,99).
- **Finalizar e desfazer são exclusivos:** o que for feito no carrinho enquanto a venda está sendo gravada espera e
  é aplicado depois; dois "finalizar" ao mesmo tempo são a mesma venda. Não foi criado índice único
  `[sessionId+number]` para não mexer no schema.
- **Gravação com `durability: 'strict'`:** o navegador só confirma a venda depois de gravar no disco. Custo medido:
  nenhum perceptível (finalizar continua em ~20 ms).
- **Restauração tolerante:** arquivo com estrutura errada é recusado; venda com valores que não fecham é aceita com
  aviso (melhor recuperar o dia e avisar do que recusar tudo); `nextSaleNumber` e o modelo padrão são consertados.
- **Leitor que manda Enter duas vezes (CR+LF):** o segundo Enter é engolido se vier em até 150 ms, colado na
  leitura (qualquer outra tecla ou clique no meio cancela essa espera).
- **Leitor lento:** além da regra de velocidade (teclas a menos de 35 ms), uma sequência `BZ` + 3 números + Enter
  com até 300 ms entre as teclas é tratada como leitura fora do campo de leitura. Os atalhos 1–4 ignoram um número
  que venha logo depois de `BZ`. O tempo usado é o do próprio evento do teclado (`event.timeStamp`), que não
  estica quando o computador está lento. Limite conhecido: código só de números lido devagar não é reconhecido.
- **Dinheiro é lançado uma vez:** um novo valor em dinheiro substitui o anterior (antes somava, e "10" seguido de
  "100" dava troco de 110). No pagamento simples, dinheiro abaixo do total é recusado com "Falta R$ X" em vez de
  virar pagamento parcial em silêncio; para pagar o resto de outra forma existe "Dividir pagamento".
- **Teclado nas janelas:** Esc, Enter e Tab são ouvidos no documento inteiro pela janela que está na frente, e o
  foco volta para a janela se o elemento focado sumir. Antes, um clique num valor rápido deixava Enter e Esc mortos.
- **Pagamento lançado aparece fora da janela:** a tela de venda mostra "Pagamento lançado: Pix R$ 10,00 · falta
  R$ 5,00"; "Limpar venda" avisa para devolver/estornar; a janela reabre como pagamento dividido.
- **Lembrete de maquininha/Pix** em destaque, com uma linha para cada parte que não é dinheiro.
- **Avisos (toasts)** ficam sobre a barra azul do alto, no máximo dois, e não recebem clique: nunca cobrem o campo
  de leitura nem os botões de valor.
- **Leitura fora da tela Vender** mostra "Para ler etiquetas, volte para a tela Vender." (não muda de tela sozinha:
  a pessoa pode estar no meio de um cancelamento ou do fechamento).
- **Tecla perdida antes da leitura:** até 3 caracteres antes de um código válido são ignorados (`5BZ003`). Dois
  códigos colados (`BZ001BZ003`) continuam dando erro, para a pessoa ler de novo em vez de perder uma peça.
- **"?" abre a ajuda também com o cursor no campo de leitura** (o campo só recebe letras e números).
- **Botões de valor em ordem de preço**, do menor para o maior (antes, ordem de criação). Criar uma faixa com o
  mesmo valor de outra ativa mostra um aviso, mas é permitido (pode ser de propósito: cor diferente).
- **Etiquetas:** as opções da folha (modelo, começar na etiqueta nº, nome do bazar, linhas de recorte) ficam
  recolhidas em "Mudar opções" para os passos 1–3 e o botão Imprimir caberem em 768 px de altura. "Limpar fila"
  pede confirmação quando há mais de um item.
- **Textos:** "sessão" virou "caixa"/"abertura de caixa"; "Fazer backup agora" e "Baixar vendas (CSV)" têm o mesmo
  nome em todas as telas. "Toque" foi mantido (serve para mouse e para tela de toque, e o hardware é desconhecido).
- **Contraste:** texto de exemplo dos campos passou de 2,9:1 para 4,8:1; a dica "Enter" no botão verde, de 3,8:1
  para 5:1; dicas de tecla com no mínimo 13 px.

## Como a sincronização deve entrar (não implementado)

Preparação já feita: todo registro de negócio tem `id` (UUID gerado no cliente), `createdAt`, `updatedAt`
(atualizado em toda escrita) e `syncedAt: null`.

Desenho sugerido para quando houver nuvem:

1. **Fila local:** os registros a enviar são os que têm `syncedAt === null` ou `updatedAt > syncedAt`
   (tabelas `priceTiers`, `cashSessions`, `sales`, `saleItems`, `payments`). Criar um índice em `syncedAt`/`updatedAt`
   na versão 2 do schema, ou varrer só a sessão aberta e as fechadas ainda não confirmadas.
2. **Envio em lote:** quando `navigator.onLine` (e ao abrir/fechar o caixa), mandar os pendentes em lotes para um
   endpoint único. Ao receber a confirmação, gravar `syncedAt = now` em cada registro confirmado. Falhou? Tenta de
   novo depois; a venda nunca espera a rede.
3. **Servidor:** faz _upsert por `id`_ (Supabase/Postgres ou Cloudflare D1 — decisão em aberto). Como o `id` nasce
   no cliente, reenviar o mesmo lote é inofensivo (idempotente).
4. **Por que não há conflito:** cada caixa só cria registros próprios (venda, itens, pagamentos, sessão). A única
   alteração posterior é o cancelamento, que é um update idempotente ("cancelada, com motivo e data") e nunca é
   desfeito. Fechar a sessão também é um update único. Para faixas de preço, vale "o `updatedAt` mais novo ganha".
5. **Vários caixas:** cada computador teria um identificador de caixa nos registros; o painel remoto só lê.
6. **O que não muda:** o caixa continua 100% offline; a nuvem é só cópia e consulta.

---

# Fase 2

## Arquitetura

- **Cloudflare, numa conta só:** o app e a API ficam no mesmo lugar; D1 e Workers gratuitos não pausam por
  inatividade (o Supabase gratuito pausa depois de 7 dias com pouca atividade, e o bazar fecha nas festas sem
  ninguém técnico para reativar); o backend é TypeScript e usa as mesmas regras do aplicativo.
- **Um Worker só, com arquivos estáticos (`assets`), em vez de Pages + Pages Functions.** A documentação atual do
  Cloudflare recomenda esse formato para SPA + API: `assets.not_found_handling = "single-page-application"` e
  `assets.run_worker_first = ["/api/*"]`. Vantagens aqui: mesma origem (sem CORS, `connect-src 'self'`), um
  deploy só, e o `wrangler dev` serve o app e a API juntos para o e2e de 3 terminais.
- **Workspace pnpm:** `apps/web`, `apps/api`, `packages/domain`. O domínio é importado como código-fonte
  (`@caixa/domain/...`, sem etapa de build), então o cálculo do fechamento e do relatório é literalmente o mesmo
  arquivo no navegador e no servidor.
- **Validação: valibot 1.6** (e não zod). Motivo: o schema vai junto no pacote do terminal, e o valibot é modular
  (só entra no bundle o que é usado; poucos kB), contra dezenas de kB do zod. A API é equivalente para o que
  precisamos (`object`, `variant`, `pipe`, `safeParse`).

## Limites conferidos na documentação (dez/2026)

| Item                                     | Valor                                                    |
| ---------------------------------------- | -------------------------------------------------------- |
| D1 gratuito — linhas lidas               | 5 milhões/dia                                            |
| D1 gratuito — linhas gravadas            | 100 mil/dia                                              |
| D1 gratuito — armazenamento              | 5 GB no total, 500 MB por banco, 10 bancos               |
| D1 gratuito — o que acontece ao estourar | as consultas falham até 00:00 UTC; os dados ficam        |
| D1 Time Travel                           | 7 dias no plano gratuito (30 no pago)                    |
| `run_worker_first` com lista de rotas    | Wrangler ≥ 4.20                                          |
| Testes no runtime do Workers             | `@cloudflare/vitest-plugin` 1.10 (aceita Vitest 4.1 e 5) |

Orçamento estimado de gravações num dia cheio (300 vendas, 3 terminais, 8 h): ~4,5 mil linhas de vendas (venda +
peças + pagamentos + índices) e ~9 mil de "estou vivo" dos terminais (um por ciclo de 10 s). Total ~15 mil, 15%
do limite. Leituras: o painel aberto o dia inteiro, atualizando a cada 30 s, lê no pior caso ~1,5 milhão de
linhas (30% do limite). Se o servidor recusar por limite, o caixa continua vendendo e envia no dia seguinte.

## Domínio (F2-M2)

- **O dia de caixa é sempre o dia de São Paulo** (`America/Sao_Paulo`), mesmo que o computador esteja em outro
  fuso: `cashDayIdFor()` não usa o fuso do navegador.
- **`terminalCode` e `operatorName` ficam gravados na venda** (congelados na hora), para o número `B-17`, o CSV e
  os relatórios não dependerem de consultar o cadastro de terminais nem mudarem se o terminal for renomeado.
- **Dinheiro esperado pode ficar negativo** (sangria maior que o que havia na gaveta é erro de digitação, não
  motivo para travar o fechamento): o resumo mostra o número e a diferença.
- **Maquininha não informada é diferente de zero:** sem nenhuma linha de maquininha, a conferência de cartão fica
  "não informada" (sem diferença). O mesmo vale para o Pix.
- **Tardias entram nos totais do dia** (o dinheiro existiu e estava na gaveta) e são contadas à parte para o
  destaque. A diferença de caixa do dia é sempre recalculada com tudo o que chegou.
- **Contagem refeita fica registrada** (`recounts`): depois de ver o esperado, a pessoa pode recontar (erro de
  digitação acontece), mas o fechamento guarda quantas vezes isso foi feito.
- **Terminal que fechou o aplicativo com tudo enviado** conta como "em dia" no fechamento (`leftAt`), para a
  confirmação explícita aparecer só quando há dúvida de verdade (pendências ou sumiço).
- **Observações automáticas do relatório mensal** vêm antes do que a pessoa escreveu: dia não fechado, gaveta não
  contada, tardias, fechamento forçado, sangria e reforço.
- **Backup do terminal sem restauração:** `backup.ts` ficou só com o formato do arquivo (versão 2). A validação e a
  restauração da fase 1 saem junto com a cópia `v1/` no F2-M4. Os testes de restauração da fase 1 deixam de
  existir de propósito (a regra mudou: a nuvem é a fonte).
- **Testes da fase 1 alterados de propósito no domínio:** `closing.test.ts` (resumo por sessão → por dia),
  `sales.test.ts` e `csv.test.ts` (venda com terminal/operador; número `A-3`; coluna "Após o fechamento").

## API e banco central (F2-M3)

Versões: Hono 4.13.24, Wrangler 4.171.1 (workerd 1.20261203), `@cloudflare/vitest-plugin` 1.10.4,
`@cloudflare/workers-types` 5.20261207, valibot 1.6.0. `compatibility_date` 2026-11-01.

- **Poucas idas ao banco, de tamanho fixo.** Um push faz 3 chamadas ao D1 qualquer que seja o lote (autenticar,
  ler o que as operações citam, gravar numa transação). As linhas entram por `json_each`, então são ~10 comandos
  para 1 ou para 50 vendas. Motivo: o plano gratuito limita consultas por execução e parâmetros por comando
  (100), e o tempo de CPU é curto.
- **Um número de sequência por lote** (`meta.seq`): todas as linhas gravadas num push levam o mesmo número. O
  pull pagina sem partir um lote ao meio (para antes do número da primeira linha que ficou de fora). Um lote tem
  no máximo 20 linhas e a página tem 50 (eram 50 e 500; ver "Staging").
- **Tardia decidida dentro do SQL** (`closed_at IS NOT NULL` na hora de gravar), não com o que foi lido antes:
  assim não existe janela entre "li que o dia estava aberto" e "gravei a venda".
- **Resumo do dia fechado fica guardado** (`cash_days.closing_summary`) para o relatório do mês não reler todas as
  vendas a cada abertura do painel. Qualquer registro tardio apaga esse resumo e ele é refeito na próxima
  leitura, com a mesma função do domínio. Um teste compara o guardado com o recalculado.
- **Quem participa do dia** (para a tela de fechamento): os terminais ativos que abriram o dia ou que tiveram
  contato com o servidor depois da abertura. Terminal desativado não entra (não consegue mais enviar).
- **Fechar sem contar a gaveta só vale para dia anterior a hoje** (dia esquecido aberto). O servidor recusa para
  o dia corrente (`count_required`).
- **Amanhã é tolerado na abertura** (relógio adiantado perto da meia-noite); depois disso é `future_day`.
- **Conflito de id:** mesma venda reenviada pelo mesmo terminal = `ok`; mesmo id com conteúdo diferente, ou
  vindo de outro terminal = `conflict`, e o servidor fica com o que tinha.
- **Cancelamento:** qualquer terminal pareado cancela venda de qualquer caixa; vale o primeiro, os seguintes
  respondem `ok` sem mudar nada. Todo cancelamento vai para o `audit_log`.
- **Senha do admin:** PBKDF2-SHA256 com **10.000 iterações** (era 100.000; a medição está em "Senha do painel no plano
  gratuito", abaixo). O hash fica em `settings` e nunca sai do servidor (nem no backup). É criado por script
  (`admin:set-password`, senha digitada ou por stdin, sem aparecer em arquivo) e pode ser trocado no painel; trocar
  derruba as outras sessões.
- **Cookie do admin:** `__Host-caixa_admin` (o prefixo obriga `Secure`, `Path=/` e nenhum `Domain`), `HttpOnly`,
  `SameSite=Strict`, 12 h. No ambiente local o nome é `caixa_admin` e sem `Secure`, porque o `wrangler dev` é
  http. Toda requisição do painel que altera algo exige `Origin` igual ao do próprio site (fora do local).
- **Limites de tentativa:** senha — 5 erradas por endereço e 15 na conta, em 1 hora; código de pareamento — 10 por
  endereço e 30 no total, em 15 minutos, e ao atingir o total os códigos ainda válidos são cancelados.
- **PIN de configurações:** definido no painel, guardado como SHA-256 com o mesmo sal da fase 1 e enviado aos
  terminais. Enquanto ninguém definir, cada terminal usa o padrão. (O PIN só evita mexer sem querer.)
- **Backup pelo painel em partes:** `/api/admin/backup` traz o índice (faixas, computadores, configurações e
  todos os dias) e o painel busca cada dia em `/api/admin/days/:id` para montar um arquivo só. Motivo: ler anos
  de vendas numa única execução estouraria CPU e memória do plano gratuito.
- **Ajudas de teste só no ambiente local:** `POST /api/test/reset` e o cabeçalho `x-test-now` (o e2e usa data
  fixa) só existem com `ENVIRONMENT=local` **e** `ALLOW_TEST_RESET=1`. Nos ambientes publicados a rota responde
  404 (teste automatizado).
- **O código do servidor não usa os tipos globais do D1:** `src/d1.ts` declara a parte da interface que
  usamos. Assim o mesmo código roda no D1 e no `node:sqlite` dos testes, e o `apps/web` consegue importá-lo no
  teste de propriedade sem carregar tipos do Workers.
- **pnpm:** `allowBuilds` libera os scripts de instalação do `esbuild` e do `workerd` (sem eles o Wrangler não
  roda). Uma entrada do `valibot` no lockfile precisou ser corrigida à mão (o pnpm gravou sem o peer do
  TypeScript e o link ficava quebrado).

## Cliente sincronizado (F2-M4)

- **Venda segura 15 s antes de subir (`SALE_HOLD_MS`); "Desfazer" vale 10 s.** Dentro da janela o desfazer apaga
  a venda de verdade (ninguém mais a viu). Depois disso só existe cancelamento, que fica registrado. A fila é
  estritamente em ordem: nada passa na frente de uma venda segurada.
- **Número da venda aparece como `A-17`** (letra do computador + sequência do dia naquele computador). Dois
  computadores nunca disputam o mesmo número e a voluntária sabe de onde veio a venda.
- **Fechar o dia só com internet e só no servidor.** É o servidor que junta todos os computadores; o terminal
  nunca fecha sozinho. Sem internet a tela explica e a venda continua funcionando. Contagem em branco só é
  aceita para dia esquecido (anterior a hoje).
- **Dia esquecido aberto:** a tela pede para fechar aquele dia antes. "Abrir o caixa de hoje mesmo assim" só
  aparece quando o servidor não responde, para o bazar não ficar parado por causa de internet.
- **Venda depois do fechamento:** o dia não reabre. Quem escolhe "Continuar vendendo hoje" vende no mesmo dia e
  a venda entra marcada "Após o fechamento" — na hora, no próprio computador, e de novo pelo servidor ao receber.
- **Faixas e PIN só para ver no terminal.** Quem muda é a responsável, no painel; chega a todos em até 10 s
  (`SYNC_INTERVAL_MS`). Assim uma etiqueta vale o mesmo em todo computador.
- **Lembrete semanal de backup removido; restauração removida do terminal.** A nuvem é a fonte da verdade e o
  backup completo é do painel. Ficou "Fazer cópia deste computador" (arquivo .json, sem o segredo do terminal),
  útil se um computador passou muito tempo sem internet.
- **Operador:** o nome fica guardado por computador e por dia; "Trocar" no cabeçalho troca sem fechar nada. O
  campo de nome vem preenchido com a última pessoa daquele computador.
- **Cabeçalho em telas de 1024 px:** mostra "Caixa 1 · Maria" (a palavra "Operador:" só aparece a partir de
  1280 px). O nome da pessoa vale mais que o rótulo.
- **Menu "Fechar caixa" virou "Fechar o dia":** fecha para todos os computadores de uma vez; o nome novo evita a
  ideia de que cada computador fecha o seu.
- **e2e contra o Worker de verdade** em porta e pasta de dados próprias (`8788`, `.wrangler/e2e`): os testes
  apagam o banco antes de cada caso e nunca tocam no banco do `pnpm dev`. A senha do admin usada nos testes é
  sorteada a cada teste; não existe senha em arquivo.
- **Cabeçalhos de segurança dos arquivos estáticos** em `apps/web/public/_headers` (`nosniff`, `Referrer-Policy`,
  `X-Frame-Options: DENY`, `Permissions-Policy`; `no-cache` para `index.html` e `sw.js`).
- **Sem aviso em tempo real entre computadores:** cada um pergunta ao servidor a cada 10 s (e na hora, ao
  vender, ao voltar a internet e ao voltar para a aba). Mais simples e suficiente para três caixas; WebSocket ou
  Durable Object ficariam fora do plano gratuito simples.

## Fechar o dia (F2-M5)

- **Fechamento em quatro passos, um de cada vez.** Uma tela só com tudo (computadores, contagem, maquininha,
  Pix, totais) assustava e deixava a pessoa ver número antes de contar. Em passos, cada tela tem uma pergunta e
  um botão; "Voltar" nunca perde o que foi digitado.
- **Cartão e Pix também às cegas.** Os passos 2 e 3 não mostram nenhum valor em reais: o esperado e a
  diferença só aparecem no passo 4, depois de tudo digitado. Vale a mesma lógica da contagem do dinheiro.
- **Campo em branco quer dizer "não conferi", nunca zero.** Maquininha ou Pix em branco aparecem como "Cartão:
  não foi conferido" / "Pix: não foi conferido", sem diferença calculada. Só o dinheiro é obrigatório (exceto
  em dia esquecido aberto).
- **Abrir a tela de fechamento libera as vendas em espera.** A espera de 15 s do "Desfazer" não faz sentido
  para quem já foi fechar; sem isso o próprio computador que fecha apareceria como "pendente".
- **"Fechar mesmo assim" vale para a lista de pendentes daquele momento.** Se outro computador ficar pendente
  depois de marcado, a caixa desmarca e a pessoa lê o aviso novo. No passo 4 a confirmação final repete quem
  está pendente.
- **Recontagem fica registrada.** "Contar o dinheiro de novo" apaga a contagem e volta ao passo 2; o resumo
  diz quantas vezes isso aconteceu depois de a diferença aparecer (transparência para a coordenação, sem
  impedir a correção de um erro honesto de contagem).
- **Sangria e reforço pedem confirmação** com o valor e o motivo por extenso, porque depois de gravados não se
  apagam (entram na conta do dinheiro esperado). "Corrigir" volta ao formulário com tudo preenchido.
- **Tardios no resumo:** aviso no topo ("Chegaram depois do fechamento: 1 venda (R$ 15,00)") e uma tabela com
  cada venda ou movimento tardio. Eles já entram nos totais e na diferença; nada é descartado.
- **Resumo impresso em uma folha:** na impressão as três conferências ficam lado a lado e a tabela por
  computador usa letra menor. Com muitos tardios pode passar para a segunda folha; não se corta nada.
- **Linha "Dia aberto por … às …" no cabeçalho** só a partir de 1280 px; em 1024 px fica "Aberto às 08:02".

## Painel, relatório do mês e exportações (F2-M6)

- **Excel (.xlsx) com escritor próprio sobre `fflate` 0.8.2.** Avaliadas pela documentação e pelo histórico de
  versões: SheetJS (a versão do npm está parada e a atual só sai do site deles; a edição gratuita não grava
  estilo de célula), ExcelJS (cerca de 1 MB, feita para Node, sem versão nova há anos), write-excel-file (leve,
  mas teve sete versões em três dias, uma delas gerando arquivo corrompido, trazia 38 pacotes e não grava o
  valor já calculado das fórmulas; instalar exigia abrir exceção na proteção `minimumReleaseAge`). Um .xlsx é
  um zip com meia dúzia de XML; o que o relatório precisa (título, cabeçalho, número com formato de moeda,
  data, fórmula `SUM`, duas abas, largura de coluna, congelar cabeçalho, A4 deitado) coube em ~300 linhas
  testadas. `fflate` é só o zip: sem dependências, 8 kB, estável desde 2023. Carregado sob demanda (só quando
  a pessoa toca em "Baixar Excel").
- **Fórmulas com o valor já calculado dentro** (`<f>SUM(E5:E9)</f><v>120.00</v>`) e `fullCalcOnLoad`: o Excel
  recalcula ao abrir; visualizadores que não calculam (celular, pré-visualização do e-mail) mostram o número
  certo em vez de zero. Conferido abrindo no LibreOffice (recalcula, imprime deitado em uma folha).
- **Dinheiro na planilha: centavos inteiros viram texto decimal por aritmética inteira** (`12345` → `123.45`),
  nunca divisão em ponto flutuante.
- **O modelo da planilha é do domínio (puro); gravar o arquivo é do app.** Trocar colunas mexe só em
  `reportLayout.ts`; trocar de biblioteca mexe só em `xlsx.ts`.
- **Teste do .xlsx roda em ambiente Node** (não jsdom): no jsdom um `Uint8Array` do teste não é
  `instanceof Uint8Array` para a `fflate` e o zip sai errado. O `DOMParser` vem de um `JSDOM` criado à mão.
- **O painel é outro aplicativo dentro do mesmo site.** `main.tsx` olha o endereço: `/admin` carrega o painel
  (pedaço separado do código), sem abrir o banco local, sem motor de sincronização e sem o bloqueio de aba
  única. Assim funciona no celular de quem nunca vendeu e ao lado da aba do caixa. Só funciona com internet, e
  diz isso com clareza.
- **Sessão por cookie; o painel não guarda nada no aparelho.** Resposta 401 em qualquer tela volta para a
  senha com "A sua entrada no painel venceu".
- **Celular primeiro:** barra de seções embaixo (Hoje, Mês, Dias, Faixas, Mais), ao alcance do polegar; do
  tablet para cima vira menu no alto com todas as seções. Tabela larga não cabe em 390 px: no celular o mês e o
  "por computador" viram cartões; a tabela aparece no computador e na impressão.
- **Na tabela do mês, a tela mostra "quarta"; a planilha, o CSV e a impressão mostram "quarta-feira".**
- **Exportar fica logo abaixo dos números do mês**, antes da lista de dias: num mês cheio, no celular, a
  pessoa não precisa rolar tudo para baixar a planilha.
- **Pelo painel só se fecha dia esquecido** (anterior a hoje). O dia de hoje se fecha no caixa, com a contagem
  da gaveta; o painel explica isso em vez de oferecer o botão. No dia esquecido tudo é opcional menos o nome:
  em branco entra como "não foi conferido". "Conferir" mostra as diferenças antes de "Fechar o dia", e a
  confirmação nomeia os computadores que não estão em dia.
- **Mudar valor de faixa:** o aviso oferece "Criar faixa nova" (recomendado, botão principal) e "Mudar mesmo
  assim" (vermelho). O texto cita as etiquetas impressas e as tags da gráfica com o valor antigo.
- **PIN dos computadores no painel:** digitado duas vezes; aviso enquanto ainda for o de fábrica. Chega aos
  computadores na sincronização seguinte.
- **Cópia completa montada no navegador:** o índice (faixas, computadores, dias) e depois um pedido por dia, com
  progresso na tela. Evita uma resposta gigante do servidor e reaproveita a rota do detalhe do dia. O arquivo
  não leva senha, chaves dos computadores nem o PIN.
- **Recuperação:** D1 Time Travel (7 dias no plano gratuito), passo a passo no README, "Recuperar dados".
- **`node:sqlite` pedido em tempo de execução** (`process.getBuiltinModule`) no banco de teste: os testes de
  tela rodam em navegador simulado, cujo empacotador recusa seguir um `import` de `node:sqlite`.
- **Alvo de toque mínimo de 44 px no painel** (40 px no caixa, usado com mouse). Atalhos em texto corrido
  viraram linhas próprias com altura de botão.

## Arte para a gráfica (F2-M7)

- **As contas do código de barras** (tag atual, 49,8 × 84,9 mm): "BZ010" em Code 128 = 11 × (5 + 2) + 13 = 90
  módulos; mais 10 de branco de cada lado = 110. Com módulo de 0,33 mm são 36,3 mm. A moldura antiga
  (≈ 35 × 20 mm) não comportava isso com o valor grande e barras de 10 mm; cresceu para ≈ 39 × 29 mm. Resultado:
  módulo 0,33 mm, barras de 12,5 mm, 3,3 mm de branco de cada lado, longe do furo. Em tag mais estreita o módulo
  diminui até 0,25 mm; abaixo disso a tela recusa.
- **Dois arquivos, não um.** A arte só tem páginas do tamanho da tag; a prova e as instruções ficam em outro PDF,
  em A4. Se fosse um só, a gráfica poderia imprimir a folha de instruções como se fosse tag.
- **`pdf-lib` 1.17.1 e `@pdf-lib/fontkit` 1.1.1.** Escolhidas pela documentação: desenham vetor, aceitam página de
  qualquer tamanho, cor só de tinta preta (CMYK) e operadores de baixo nível (necessários para a camada de
  guias), e rodam no navegador sem internet. jsPDF não tem camadas nem acesso tão direto; imprimir pelo
  navegador não garante a medida nem o preto puro. São grandes (≈ 500 kB comprimidas), por isso carregam só
  ao baixar, mas ficam guardadas para uso sem internet.
- **Barras em preto puro (`0 0 0 1 k`)**; azul-marinho `#134377` e azul-claro `#7fc1dd` lidos do PDF atual.
- **Letra Bebas Neue** (licença aberta SIL OFL, texto em `apps/web/src/assets/fonts/`), a da tag atual, inteira
  dentro do PDF. Os três últimos caracteres do arquivo são vazios e apontam para o fim exato; a biblioteca lia
  além do fim e falhava. O app acrescenta 16 zeros na cópia em memória; o arquivo da letra não muda.
- **Guias (furo e linha pontilhada) em uma camada do PDF** "Guias (não imprimir)", visível na tela e desligada na
  impressão, e uma opção na tela para nem colocar.
- **Símbolos dos contatos:** Simple Icons 15 (CC0). Contato em branco não sai na tag.
- **O logo não foi recriado** e a frente da tag não muda.
- **Só para testes:** `mupdf` 1.28.6 (desenha o PDF) e `@zxing/library` 0.23.0 (lê o código). A `mupdf` é AGPL: usada
  só nos testes, não vai no aplicativo. Se isso incomodar, `pdfjs-dist` faz o mesmo papel.
- **Contatos e medida ficam em "Tags", não em "Configurações"**, ao lado da prévia que eles mudam.

## Ajustes da fase 1 (F2-M8)

- **O que é uma leitura, em ordem de certeza** (`scanGuard.ts`): 1. etiqueta do bazar (`isTierCode`) em qualquer
  velocidade até 300 ms por tecla; 2. qualquer sequência de 3 ou mais teclas a até 35 ms; 3. sequência de 8 ou mais
  teclas com média de até 65 ms (`SCAN_GAP_MS`, "~60 ms" com folga).
- **Por que não aplicar 60 ms a tudo:** uma pessoa com pressa pode digitar "100" e Enter nessa velocidade, e o valor
  sumiria do campo. Com 8 teclas não há confusão: é mais longo que qualquer valor.
- **Média, não tecla a tecla:** uma tecla pode atrasar em computador ocupado; só uma pausa acima de 100 ms separa
  dois textos.
- **Atalhos de uma tecla (1 a 4) esperam 75 ms** (eram 45) para ter certeza de que não é o começo de um código. Não se
  percebe.
- **A nuvem é o backup enquanto o computador fala com ela.** Configurações mostra "Os dados estão guardados na nuvem
  (última sincronização: …)", ou quantos registros faltam enviar. O lembrete de fazer cópia só aparece quando as
  duas coisas são verdade: mais de 7 dias sem nuvem e mais de 7 dias sem cópia.

## Publicação (F2-M9)

- **Um comando por ambiente** (`pnpm deploy:staging`, `pnpm deploy:production`), sempre na mesma ordem: confere a
  configuração e a conta → testes → monta o aplicativo → muda o banco → publica. O banco vai antes do programa,
  então toda migration precisa manter a versão anterior funcionando.
- **Produção pede para digitar PUBLICAR** e se recusa a rodar sem uma pessoa no terminal. Sem publicação automática a
  partir do Git: ninguém técnico acompanharia uma publicação quebrada.
- **Endereço `workers.dev`.** A documentação recomenda domínio próprio para uso crítico; para o bazar o gratuito basta e o
  caixa vende sem internet. Se a instituição tiver domínio, muda-se depois; os computadores precisam ser ligados de
  novo, porque os dados do navegador pertencem ao endereço.
- **`preview_urls: false`:** sem um endereço extra por versão antiga apontando para o mesmo banco.
- **`ALLOW_TEST_RESET: "0"` escrito nos ambientes publicados.** Não seria preciso (a rota também exige
  `ENVIRONMENT=local`), mas sem isso o Wrangler avisa que "falta" a variável e sugere copiá-la, um convite ao erro.
- **`pnpm smoke <endereço>`** não cria nada e não precisa de senha. Tenta uma senha errada de propósito para saber se o
  plano gratuito aguenta o cálculo (o risco do erro 1102). Manda um `User-Agent` próprio, porque o `workers.dev`
  recusa o padrão de alguns programas (erro 1010).
- **Seed de produção é a migration 0002** (as cinco faixas oficiais): entra junto com as tabelas e só uma vez.

## Senha do painel no plano gratuito (F2-M10)

- **O limite:** 10 ms de CPU por pedido (documentação conferida em 08/12/2026). Passou disso com frequência: erro 1102. O
  `wrangler dev` não aplica o limite, nem com `limits.cpu_ms` na configuração (testado). Por isso
  `apps/api/scripts/measure-login.mjs` lê o perfilador de CPU do Worker a cada pedido e compara com os 10 ms.
- **Medido** neste computador (Ryzen 7 7735HS), 60 entradas por rodada, servidor aquecido:

  | Iterações | Entrar, mediana | p95        | Entradas acima de 10 ms |
  | --------- | --------------- | ---------- | ----------------------- |
  | 100.000   | 12,9 ms         | 15,8 ms    | 60 de 60                |
  | 20.000    | 4,5 a 4,7 ms    | 7,8–8,3 ms | 0 de 180                |
  | 10.000    | 3,5 a 4,3 ms    | 5,8–7,8 ms | 0 de 300                |

  O perfilador oscila uns 3 ms, até num pedido que não faz nada; o p95 inclui essa oscilação. Com 10.000, o cálculo da
  senha em si custa 1,2 a 1,4 ms.

- **Escolha: 10.000.** Um servidor com metade da velocidade ainda cabe. A diferença de segurança para 20.000 é pequena.
- **Primeira entrada com o servidor frio:** 11,7 a 13,1 ms no perfilador, com blocos de uns 5 ms em chamadas ao banco e à
  rede locais. Não dá para separar aqui quanto disso contaria na nuvem. Medido e corrigido depois (ver "Staging").
- **Trocar a senha são dois pedidos** (entrar com a atual, gravar a nova): nenhum pedido faz dois cálculos. A senha nova só é
  aceita até 1 minuto depois de digitar a atual.
- **O que compensa o cálculo mais leve:** 5 erros por endereço e 15 na conta, por hora (eram 5 e 50 a cada 15 minutos). Cabem
  no máximo 360 palpites por dia, contra 4.800 antes. No IPv6 conta o bloco /64, porque uma conexão tem muitos endereços.
- **A tentativa é gravada antes de conferir a senha**, em um comando só do banco. Antes, pedidos simultâneos passavam juntos
  do limite. Vale também para o código de pareamento.
- **Custo aceito:** alguém de fora pode travar a entrada no painel por até 1 hora com 15 senhas erradas. Quem já entrou
  continua, as vendas não param, e `pnpm admin:set-password` destrava na hora.
- **O que o cálculo leve não cobre:** se alguém copiar o banco inteiro, adivinhar uma senha fraca fica uns 10 vezes mais
  barato. Por isso o mínimo de 14 caracteres (eram 10) e a sugestão de usar uma frase.

## Vendas ainda não enviadas (F2-M10)

- **Aviso ao fechar a janela** com algo por enviar. A pergunta é do navegador, que não deixa escolher o texto; quem cancela
  vê logo depois a explicação do sistema.
- **Depois de 5 minutos sem enviar**, o contador do alto fica amarelo e grande, e uma faixa diz o que fazer. Sem internet, ela
  diz "Sem internet" e que pode continuar vendendo. Antes disso, só um contador discreto: 15 segundos de espera são normais.
- **O que o servidor recusou também conta como "a enviar"**, porque só existe naquele computador.
- **Armazenamento persistente:** pedido ao abrir o aplicativo e de novo pelo botão. A resposta aparece em _Sincronização_,
  _Configurações_ e _Sobre_. Ela impede o navegador de apagar sozinho, não uma pessoa de limpar; a tela diz isso.
- **Em 1024 px o aviso do alto usa menos palavras**, para os nomes do computador e de quem opera caberem.

## Revisão independente da Fase 2 (F2-M10)

Três revisores (subagentes): envio e dados, segurança da API (inclusive um computador roubado) e uso das telas. O que mudou:

**Envio e dados**

- **Servidor fora do ar não é culpa da venda.** Antes de contar uma falha contra um registro, o caixa manda um envio vazio. Se
  esse também falhar, a fila só espera.
- **O banco voltou no tempo (Time Travel):** se o servidor está atrás do que o computador conhece, o computador recebe tudo de
  novo. Se o dia não existe mais lá, a abertura é enviada de novo, uma vez, antes das vendas.
- **Data errada:** o servidor recusa dia no futuro (com 2 horas de tolerância perto da meia-noite) e com mais de 60 dias. A
  venda fica guardada no computador, na lista de problemas. Por isso, sem internet, a abertura pede para conferir a data.
- **Um dia fechado nunca reabre no computador**, mesmo que uma resposta velha chegue depois.
- **Depois do fechamento só se cancela venda feita depois dele.** As outras já foram contadas e assinadas.

**Fechamento**

- **O fechamento confere os totais que a pessoa viu.** Se entrou uma venda no meio, o servidor recusa, e a tela mostra os
  valores novos. Um dia fechado não reabre, então vale perguntar de novo.
- **Computador sem contato desde antes da abertura** não bloqueia como um atrasado, mas a pessoa precisa marcar que ninguém
  vendeu nele. Só ela sabe.
- **Mudou a contagem depois de ver a diferença?** Conta como recontagem, mesmo voltando pelos passos.
- **Sair da tela no meio pergunta antes**, porque a contagem seria perdida.
- **O dia foi fechado com uma venda na tela de outro computador:** o botão principal é "Terminar esta venda", com o mesmo
  operador. A venda entra como "após o fechamento".

**Segurança**

- **O computador do caixa só vê os últimos dias.** Dias fechados há mais de 3 dias respondem "não existe".
- **Computador retirado não volta.** Só com um código novo, que cria outra chave. O botão chama "Retirar do bazar"; "Desligar"
  se confundia com desligar o computador no fim do dia.
- **As rotas de teste exigem endereço local**, além da configuração. O corpo do pedido é cortado pelo tamanho real, não pelo
  que o pedido declara.

**Telas**

- **Fundo de troco obrigatório** (nada é 0). Em branco virava zero e aparecia como sobra no fechamento.
- **O nome do operador começa vazio a cada dia.** O de ontem ia para todas as vendas sem ninguém notar.
- **Pagamento dividido:** escolher outra forma guarda a parte que já estava digitada; antes ela sumia.
- **Cancelar e desfazer dizem o que devolver**, por forma de pagamento.
- **O botão da faixa sempre mostra o preço**; o nome, se houver, fica embaixo. Ao criar a faixa do preço novo, o painel oferece
  tirar o botão antigo. As etiquetas antigas continuam valendo.
- **"Registro" virou "venda ou anotação"** nas telas do caixa.

**Processamento por pedido** (plano gratuito, 10 ms)

Medido no `wrangler dev` com o perfilador do Worker, 44 dias fechados de 100 vendas e o dia de hoje com 300. O `wrangler dev`
não corta em 10 ms, e o computador daqui não é o da Cloudflare: os números servem para comparar, não como garantia.

| Pedido                                          | Mediana | p95     |
| ----------------------------------------------- | ------- | ------- |
| Caixa pergunta se há novidade                   | 1,7 ms  | 4,3 ms  |
| Caixa envia 1 venda                             | 1,9 ms  | 5,2 ms  |
| Caixa envia 50 vendas de 3 peças (o máximo)     | 4,3 ms  | 7,4 ms  |
| Computador novo recebe a 1ª página (100 linhas) | 5,9 ms  | 10,5 ms |
| Prévia do fechamento, 300 vendas                | 4,0 ms  | 5,5 ms  |
| Painel: hoje, 300 vendas                        | 4,2 ms  | 7,0 ms  |
| Painel: uma página de 100 vendas                | 3,4 ms  | 7,8 ms  |
| Painel: mês, totais já guardados                | 5,2 ms  | 8,8 ms  |
| Painel: mês, recalculando um dia antigo         | 3,2 ms  | 6,1 ms  |
| Envio de 250 KB (8 vendas com 200 linhas cada)  | 11,2 ms | 14,4 ms |

- **Respostas grandes saem em pedaços:** 100 linhas por leitura, 100 vendas por página do painel e um dia recalculado por
  pedido do mês (eram dois). O caixa e o painel pedem de novo sozinhos até terminar.
- **Dois casos ainda podem passar.** A primeira leitura de um computador novo passou em 2 de 25 medidas; o ponto já lido fica
  guardado e a próxima tentativa continua dali. O mês que recalcula um dia e monta o relatório no mesmo pedido teve
  mediana de 6,8 ms e máximo de 15,1 ms; o dia recalculado fica guardado.
- **O envio de 250 KB não é um caso real** (200 linhas por venda). Se o servidor recusar, o caixa reenvia a metade, até uma
  venda por vez, e nada sai da fila sem confirmação.
- **Conferido depois no staging**, com o limite de verdade: ver a próxima seção. Estes tamanhos mudaram.

## Staging no ar (F2-M11, 08/12/2026)

Conta da Cloudflare com o e-mail do bazar. O nome no endereço é `<your-account>`. Banco `caixa-bazar-staging`. A produção não
foi criada.

**Resumo do dia guardado**

- **O banco soma, o servidor só aplica as regras.** As contas do dia (`GROUP BY`) voltam em poucas linhas, com 3 ou com 300
  vendas. As regras do fechamento continuam em um lugar só, `summaryFromTotals` no domínio; `summarizeDay` (navegador) também
  passa por ela, e um teste compara os dois caminhos.
- **Fica em `cash_days.closing_summary`**, gravado ao fechar. O mês só lê os guardados. Dia sem resumo é recalculado **em lotes de
  5 dias por pedido** e guardado; enquanto falta algum, a resposta é `{ preparing: n }` e o painel pede de novo. Os lotes são
  de dias, não de vendas: com o banco somando, o número de vendas de um dia quase não pesa.
- **Dia esquecido aberto também guarda o resumo.** O dia de hoje aberto, nunca.
- **Venda atrasada:** o envio apaga o resumo do dia na mesma transação e, se o dia está fechado, refaz em seguida. Se refazer falhar,
  o envio vale do mesmo jeito e o mês refaz depois. Ela continua em destaque como "após o fechamento".

**Tamanho dos pedidos**

- **Leitura: 50 linhas por página** (eram 100). Vale para a primeira carga; se cair no meio, continua de onde parou.
- **Envio: até 20 registros** (eram 50). Com 50, 2 de 15 envios medidos passaram de 10 ms (até 13).
- **O primeiro envio de cada rodada leva 3**, depois vão os de 20. Um servidor parado é mais lento no primeiro pedido.

**Senha do painel**

- **Mínimo de 14 caracteres**, na inicial e na troca, com a dica de usar uma frase. A frase do exemplo aparece na tela, então não
  serve como senha; a tela diz para inventar outra.
- **O texto é normalizado (NFC)** antes da conta: "ó" pode vir como uma ou duas letras, conforme o aparelho.
- **A inicial é um segredo do Wrangler** (`ADMIN_PASSWORD_HASH`, só o resumo), enviado pela entrada padrão, fora da linha de
  comando. A senha trocada no painel fica no banco e vale mais que o segredo. Rodar o comando de novo apaga a do banco, as
  sessões e os erros contados.
- **A senha nova demora a valer.** Em 2 de 12 trocas, a senha certa ainda era recusada mais de 20 segundos depois.

**Servidor frio**

O primeiro pedido depois de um tempo parado (ou de uma versão nova) passava do limite. O que mudou:

- `warmUp.ts` prepara rotas, datas e validação **enquanto o programa carrega**, tempo que não entra nos 10 ms do pedido.
- `/api/admin/me`, que o painel pede ao abrir, já faz a primeira ida ao banco, antes de a pessoa digitar a senha.
- O login lê a senha guardada na mesma ida ao banco em que conta a tentativa (uma ida a menos).

| Servidor frio (ms)               | Antes                           | Depois                        |
| -------------------------------- | ------------------------------- | ----------------------------- |
| Entrar, depois de abrir o painel | 6 a 24 (2 de 5 acima de 10)     | 4 a 9 (0 de 12)               |
| Primeiro envio da fila           | 12 a 15, com 20 vendas (3 de 3) | 5 a 9, com 3 vendas (0 de 12) |
| Segundo envio, 20 vendas         | não medido                      | 5 a 11 (2 de 12 acima de 10)  |

Cada medida fria veio de uma versão nova do programa, criada pela troca da senha. A coluna "antes" do envio já tinha a mudança
do `/me` e do login, que não afeta o envio. As três mudanças do login entraram em etapas, e as amostras são poucas.

**Processamento medido na Cloudflare** (`cpuTime` do `wrangler tail`), na versão final, plano gratuito, cerca de 1.000 vendas:

| Pedido                           | Medidos | Mediana | p95 | Maior |
| -------------------------------- | ------- | ------- | --- | ----- |
| Abrir o painel                   | 1       | 2       | 2   | 2     |
| Entrar no painel, 1ª vez         | 1       | 6       | 6   | 6     |
| Entrar no painel                 | 30      | 3       | 7   | 7     |
| Criar código                     | 4       | 1       | 2   | 2     |
| Parear                           | 4       | 3       | 5   | 5     |
| Primeira carga, 1ª página        | 3       | 4       | 6   | 6     |
| Primeira carga, outras páginas   | 75      | 2       | 4   | 8     |
| Abrir o dia                      | 3       | 3       | 3   | 3     |
| Enviar 1 venda                   | 30      | 2       | 3   | 3     |
| Enviar um dia de 3 vendas        | 36      | 2       | 4   | 5     |
| Enviar 20 vendas (o máximo)      | 45      | 3       | 6   | 9     |
| Perguntar se há novidade         | 15      | 1       | 2   | 2     |
| Prévia do fechamento, 300 vendas | 15      | 2       | 6   | 6     |
| Fechar o dia, 300 vendas         | 3       | 4       | 5   | 5     |
| Fechar o dia, 3 vendas           | 36      | 3       | 5   | 6     |
| Venda após o fechamento          | 8       | 4       | 6   | 6     |
| Painel: hoje, 300 vendas         | 15      | 4       | 7   | 7     |
| Painel: uma página de vendas     | 15      | 2       | 3   | 3     |
| Mês: recalcular até 5 dias       | 9       | 4       | 6   | 6     |
| Relatório do mês                 | 40      | 3       | 5   | 6     |

- **388 pedidos, nenhum acima de 10 ms, nenhum erro.** O erro 1102 não apareceu em nenhuma medição, nem nos pedidos que
  passaram do limite: a Cloudflare tolera excesso ocasional.
- **Se um envio passar e for cortado**, nada se perde: o caixa manda a metade de novo e só tira da fila o que foi confirmado.
- **O `wrangler tail` mostra cerca de um pedido por segundo e perde os outros.** Por isso `pnpm measure:staging` espera 1,2 s
  entre pedidos e mostra quantos enviou e quantos viu.
- **`.dev.vars` é obrigatório no computador de quem desenvolve:** sem ele, o `wrangler dev` carrega o `.env` (onde está o token da
  Cloudflare) para dentro do programa local.

## Abrir o caixa durante uma sincronização (F2-M12, 09/12/2026)

**O sintoma.** Na F2-M11, "a sale in progress survives a reload" falhou uma vez ao abrir o caixa, sem rastro gravado.

**A causa (corrida no aplicativo, não no teste).** Ao clicar em "Abrir caixa", a tela pede uma sincronização e depois lê o
estado para saber se há internet. Se uma rodada já estava em curso, `request()` devolvia essa rodada e marcava outra para
depois. A seguinte começava antes de a tela ler o estado: ela via `syncing`, entendia "sem internet" e pedia para confirmar a
data ("Hoje é mesmo…"), com "✓ Sincronizado" no alto da tela. A pessoa não fica sem vender (é só marcar a caixinha), mas o
aviso é falso e assusta justamente na abertura, quando os três computadores sincronizam ao mesmo tempo.

**A correção.**

- `syncEngine.request()` responde com uma rodada que **começou depois da chamada** e devolve como ela terminou. Quem pede
  durante uma rodada espera a próxima, que é uma só para todos que pediram nesse meio tempo.
- `AbrirCaixaPage` pergunta `workedSince(momento do clique)`: alguma rodada deu certo desde o clique? O estado do momento
  não é usado. Continua valendo o limite de 4 s: sem resposta, pede a data.
- `SincronizacaoPage` ("Sincronizar agora") tinha a mesma leitura atrasada e passou a usar a resposta de `request()`.
- Testes: `engine.test.ts` (rodada nova, rodada compartilhada, falha) e, em `abrir-caixa.spec.ts`, os três computadores
  abrindo juntos, com e sem internet lenta (0,2 a 0,9 s por resposta, cada um clica num momento aleatório).

**Como foi achada.** Só a repetição não mostrou nada: com o servidor local respondendo em milissegundos, a corrida não
aparece.

| Loop, versão antiga                                              | Resultado           |
| ---------------------------------------------------------------- | ------------------- |
| Teste original, 200 vezes, normal e com CPU 4× mais lenta        | 400 de 400 passaram |
| Três computadores abrindo juntos, 200 vezes, normal e com CPU 4× | 400 de 400 passaram |
| Um computador, cada resposta demorando 0,7 s                     | 3 de 3 falharam     |
| Três computadores, internet lenta, clique em momento aleatório   | 49 de 123 falharam  |

Das 49 falhas, 48 pararam no aviso falso. Uma terminou em "Entrar no caixa" sem o campo de leitura: o rastro mostra o aviso
falso 0,8 s depois do clique, sumindo quando chegou o dia aberto por outro computador. Era a mesma corrida. A falha da
F2-M11 combina com essa causa (ela aconteceu com a medição rodando no mesmo computador, que deixa tudo mais lento), mas, sem
o rastro dela, não dá para provar que foi a mesma.

| Loop, com a correção                                             | Resultado           |
| ---------------------------------------------------------------- | ------------------- |
| Três computadores, internet lenta, 240 vezes (metade com CPU 4×) | 240 de 240 passaram |
| Teste original, 200 vezes, normal e com CPU 4×                   | 400 de 400 passaram |
| Três computadores abrindo juntos, 200 vezes, normal e com CPU 4× | 400 de 400 passaram |

`E2E_TRACE=1` guarda vídeo e rastro só das falhas; `E2E_CPU=4` deixa o processador 4 vezes mais lento; `E2E_PORT` usa outro
servidor e outro banco local, para rodar vários loops ao mesmo tempo.

## Teste de um dia inteiro no staging (F2-M12)

- **`pnpm test:staging`, fora do `pnpm test` e do `pnpm test:e2e`.** Usa o endereço publicado e o banco do staging.
  `parseStaging` recusa qualquer outro endereço, e o teste confere que `/api/health` responde `staging`.
- **Não se mistura com um ensaio.** Antes de criar qualquer coisa, recusa se já houver dia de caixa de hoje ou computador usado
  na última hora. O dia é um só para todos: o teste fecharia o dia do ensaio.
- **A senha** vem de `STAGING_ADMIN_PASSWORD`, fica na memória e nunca é impressa. Senha errada para na primeira tentativa: com
  5 erros o painel bloqueia por até uma hora. O rastro do Playwright fica desligado, porque guardaria os pedidos com as chaves
  em arquivo.
- **A API não apaga nada** (de propósito: dia, venda e computador retirado ficam no histórico). Por isso existe
  `pnpm clean:staging`:
  - apaga só os computadores com nome começando em "Teste automático" e o que eles fizeram (vendas, movimentos, aberturas, o
    dia que abriram, códigos usados e o histórico deles);
  - um dia aberto pelo teste em que outra pessoa entrou não é apagado, só perde o resumo guardado;
  - o ambiente está escrito no script (`--env staging`), ele não aceita argumentos e para se staging e produção estiverem com o
    mesmo banco em `wrangler.jsonc`. Para a produção, o comando não existe;
  - o histórico mantém o login no painel e a criação dos códigos: são o registro de que o teste rodou;
  - no fim, sobe o número de versão da configuração, para os outros computadores receberem a lista sem os de teste.
- **Antes e depois.** O teardown roda mesmo se o teste falhar ou for interrompido. Ele limpa e compara faixas, computadores e
  dias com a foto tirada antes. Se algo sobrou de um teste morto à força, o próximo limpa antes de começar.

**Primeira rodada no staging (09/12).** Processamento por pedido lido do `wrangler tail` (gravados 240 e 91 pedidos, todos
`ok`, nenhum erro 1102):

| Pedido                 | Medidos | Mediana | Maior |
| ---------------------- | ------- | ------- | ----- |
| Parear                 | 6       | 5,5     | 14    |
| Fechar o dia, 5 vendas | 1       | 11      | 11    |
| Prévia do fechamento   | 1       | 8       | 8     |
| Entrar no painel       | 6       | 6,5     | 7     |
| Enviar (`push`)        | 19      | 3       | 7     |
| Perguntar novidades    | 159     | 1       | 7     |
| Situação do dia        | 53      | 2       | 4     |
| Painel: hoje           | 10      | 3       | 6     |
| Painel: vendas do dia  | 56      | 1       | 3     |

Dois pedidos passaram de 10 ms: o primeiro pareamento de uma rodada (14; os outros cinco, de 4 a 7) e o fechamento (11; na
F2-M11, de 3 a 6). Os dois terminaram normalmente. Não foi mudado nada: anotado em `notes/open-questions.md`.

## Kit do ensaio (F2-M12)

- `pnpm kit` gera `docs/kit-ensaio/` a partir de `apps/web/kit/` (HTML impresso pelo Chromium) e das funções das tags.
- **Prova das tags:** a mesma de Etiquetas, todas as faixas na mesma folha, tamanho real.
- **Tags para recortar:** A4 deitada, 2 de cada valor, com linhas de corte e uma régua de 10 cm para conferir a escala.
- Os códigos de barras de todos os PDFs são lidos de volta (`@zxing/library`) a cada geração.

## Fechar o dia e parear à prova de corte e de repetição (F2-M13, 09/12/2026)

**O problema.** No staging, parear chegou a 14 ms e fechar o dia a 11 ms (limite de 10). Se a Cloudflare corta o pedido
(erro 1102) ou a resposta se perde, o caixa precisa terminar num de dois estados: feito certo, ou como antes.

- **Fechar o dia já gravava numa transação só** (o dia, o resumo e o registro no histórico, no mesmo `batch`). O que faltava era
  a repetição: depois de um corte com o dia já fechado, tentar de novo dava `already_closed`. Agora cada "Fechar o dia" leva um
  `requestId` (criado no navegador, o mesmo em todas as tentativas daquele clique), gravado em `cash_days.closing_request_id`
  (migration `0003`). O mesmo pedido de novo responde 200 com o fechamento que já foi feito; outro pedido continua recebendo
  `already_closed`.
- **Parear gravava em duas idas ao banco:** primeiro gastava o código, depois criava o computador. Um corte entre as duas
  deixava o código gasto e nenhum computador. Agora tudo vai num `batch` só (gastar o código, criar o computador, subir a
  versão da configuração, o histórico e devolver a tentativa), e cada comando depois do primeiro só age se o primeiro pegou o
  código (`EXISTS ... used_by_terminal_id`).
- **O token do computador é criado pelo próprio computador** (256 bits, `crypto.getRandomValues`) e vai junto com o código. O
  servidor guarda só o resumo, como antes. O mesmo código com o mesmo token de novo devolve o mesmo computador; com outro token,
  `invalid_code`. Sem token (versão antiga do aplicativo), o servidor cria um, como antes, sem a garantia da repetição.
- **Letra repetida por dois pareamentos ao mesmo tempo:** a regra `UNIQUE` desfaz o `batch` inteiro, o código continua sem uso
  e a nova tentativa escolhe outra letra.
- **A tela tenta de novo sozinha** quando o servidor responde 5xx: até 3 vezes, esperando 1, 2 e 4 s, com "Tentando de novo…"
  no botão. Recusa (4xx) e falta de internet aparecem na hora, como antes. Vale para parear, fechar no caixa e fechar pelo
  painel (`sync/retry.ts`).

**Menos idas ao banco.** O fechamento lia o dia, depois os computadores e as aberturas, depois os totais: três idas antes de
gravar. Agora é uma só (`loadDay` com `along`), e os computadores do dia vêm por subconsulta (`participantsOfDayStatement`). A
prévia também ficou com uma ida. Parear passou de quatro idas para duas (a tentativa e a leitura juntas, depois a gravação).
O resumo guardado não serve aqui: o dia ainda está aberto, e o total que a pessoa viu na prévia vem do navegador. Por isso
ele só é conferido (`seen`), não usado.

**Testes** (`apps/api/test/suite-cut.ts`, nos dois ambientes, Workers + D1 e Node + SQLite): um banco que para na n-ésima ida
(antes de ela chegar ao banco, ou depois de rodar e com a resposta perdida), para cada ida do pedido. Em todos os pontos o dia
fica aberto como antes ou fechado inteiro (com resumo e um registro só), e duas repetições respondem 200 com os mesmos totais,
sem segundo registro. O mesmo para parear (código sem uso ou computador inteiro; o token funciona depois). No aplicativo,
`apps/web/src/sync/retry.test.ts`: a regra das tentativas e o servidor de verdade com a resposta cortada na volta.

## Repositório público (09/12/2026)

**Dados sensíveis fora do repositório e do histórico.**

- Auditoria de todos os commits e arquivos, inclusive PDFs e imagens: gitleaks (imagem Docker oficial) no histórico e
  na árvore, mais buscas manuais em conteúdo, mensagens, autores e texto extraído dos PDFs. Os dois alertas que restam
  são senhas de exemplo de um teste: estão em `.gitleaksignore`.
- O histórico local foi reescrito com `git filter-repo` (antes de qualquer envio, com backup em bundle conferido antes e
  depois):
  - saíram a arte original da tag, os PDFs gerados e as capturas antigas, que tinham os contatos reais;
  - nome da responsável, contatos reais, endereço e subdomínio do staging e o número do banco viraram texto fictício ou
    placeholder;
  - o e-mail dos commits virou o endereço `noreply` do GitHub, também no `git config` local.
- **O nome do bazar é configuração do painel** (_Configurações → Nome do bazar_), com o nome atual como padrão. Etiquetas,
  resumo do dia, relatório do mês e arquivos da gráfica leem dele. A tela de entrada do painel mostra o último nome que o
  aparelho recebeu. Se a instituição pedir para o nome não aparecer, troca-se no painel, sem mexer no código.
- **Contatos da tag:** o padrão agora é fictício ("(11) 90000-0000", "Seu Bazar", "seu.bazar"); os reais são
  preenchidos no painel (_Tags_).
- **Configuração da Cloudflare:** `wrangler.jsonc` tem só o ambiente local. Staging e produção ficam em
  `wrangler.local.jsonc` (ignorado), feito a partir de `wrangler.example.jsonc`. Publicar, limpar o staging, medir e
  definir a senha passam `--config wrangler.local.jsonc`. Um teste confere que o modelo tem o mesmo ambiente local que
  `wrangler.jsonc` e nenhum número real.
- **Endereço do staging** vem de `STAGING_URL` (teste do staging e kit do ensaio), sem padrão no código.
- **Arquivos locais:** `docs/referencia/` (arte original) e `docs/kit-ensaio/` (leva o endereço do staging, inclusive em
  QR Code) ficam fora do Git.

**Documentação.** README em inglês para quem chega ao repositório; o manual em português foi para `docs/pt-BR/`.
`notes/` e os `PLAN*.md` foram **movidos** para `docs/pt-BR/dev-notes/`, sem tradução: são registros de trabalho, longos
(cerca de 1.600 linhas), e traduzir arriscaria mudar o que foi decidido. Pacotes renomeados para
`@charity-bazaar-pos/*`; o Worker e os bancos da Cloudflare mantêm os nomes (`caixa-bazar`, `caixa-bazar-staging`).

**Capturas.** `pnpm screenshots` grava todas as telas em `docs/screenshots/todas/` (fora do Git) e copia as 15 do README
para `docs/screenshots/`, todas de um banco local com dados fictícios.

## Nome da produção (17/12/2026)

- **Programa `caixa`, endereço `https://caixa.<your-account>.workers.dev`.** É o endereço que as voluntárias digitam e
  que fica no ícone dos computadores: curto e sem "bazar" repetido. O staging continua `caixa-bazar-staging`.
- **Banco `caixa-bazar-production`** (era `caixa-bazar` no modelo). Fica igual ao do staging com outro final, e o script
  de publicar acha os dois pela mesma regra (`caixa-bazar-<ambiente>`): um nome nunca é prefixo do outro.
- Só registrado em `wrangler.example.jsonc`, no script de publicar, nos testes e nos manuais. **Nada foi criado na
  Cloudflare e a produção não foi publicada.** Mudar o nome depois de publicar obriga a ligar os computadores de novo
  (os dados do navegador pertencem ao endereço); por isso a decisão vem antes.

## Suporte técnico e plano B (17/12/2026)

- **Contato no painel** (_Configurações → Suporte técnico_): nome, WhatsApp, horário (opcional) e "mostrar ligação"
  (padrão: não). Guardado em `settings` (chave `support`) e enviado aos caixas na sincronização, como o nome do bazar.
  Padrão vazio; nada no código, nos seeds nem nos testes além do contato fictício "(11) 90000-0000".
- **Tela "?" e guia impresso (`/guia`) usam o mesmo bloco** (`TroubleBlock`), com o plano B em ordem: leitor → botões de
  valor; sem internet → continuar vendendo; computador travado → outros caixas; nada funciona → caderno; não resolveu →
  **Chamar no WhatsApp** (`wa.me`, mensagem "Bazar – problema no {nome do caixa}: "). Ligação (`tel:`) só como segunda
  opção e só se ligada no painel. Sem contato: "Fale com a coordenação do bazar."
- **O texto do plano B fica em `packages/domain/src/support.ts`** e o `docs/pt-BR/guia-do-operador.md` repete o mesmo; um
  teste compara os dois. No `/guia`, a seção "Algo deu errado?" do .md é desenhada pelo `TroubleBlock`, com o contato.
- **Número para o WhatsApp:** só os números, com 55 na frente quando vier com DDD (10 ou 11 dígitos). O painel recusa um
  número que não dá para usar.
- **Linha no painel:** _Computadores_ diz onde configurar o contato; _Mais_ cita o suporte em Configurações.

## Limite diário de gravações do D1 (17/12/2026)

**O aviso.** No dia 8, durante os testes no staging, a conta chegou a 82% das 100 mil linhas gravadas por dia do plano
gratuito. O limite é **por conta**: staging e produção dividem o mesmo.

**Medido** (`apps/api/test/suite-writes.ts`, D1 do runtime do Workers, `meta.rows_written` de cada consulta, índices
incluídos):

| O quê                                    |      Antes | Agora |
| ---------------------------------------- | ---------: | ----: |
| Venda típica (5 peças, 1 pagamento)      |         18 |    11 |
| Cancelamento                             |          8 |     6 |
| Ciclo de sync sem novidade               |          1 |     0 |
| Abrir o dia / outro caixa entrar         | não medido |  11/7 |
| Fechar o dia (prévia + fechar)           | não medido |     5 |
| Caixa informando contato, alguém olhando |          — |     1 |

Dia do bazar (300 vendas, 3 caixas, 7 h de sync a cada 10 s, 5 cancelamentos, fechamento aberto 10 min e painel aberto
1 h): **cerca de 4.400 linhas, 4,4% do limite** (antes, cerca de 13 mil, quase tudo de "estou vivo" e de peças). As
colunas "antes" vêm do mesmo teste com as tabelas antigas (venda: 17), mais a linha do contato que todo pedido gravava e,
no cancelamento, o índice `idx_audit_at`.

**O que mudou.**

- **Ciclo sem novidade não grava nada.** Antes, todo pedido de um caixa gravava `last_seen_at` (uns 7.500 por dia). Agora
  o caixa só grava o contato dentro da **janela de contato**: aberta por quem olha como os computadores estão (tela de
  fechamento, situação do dia, painel _Hoje_ e _Computadores_), dura 2 minutos depois do último olhar e, nela, cada caixa
  grava no máximo a cada 15 s. Abrir a janela grava 2 linhas (`meta.contact_since`/`contact_until`), mantê-la, 1 por
  minuto. Um envio que grava algo também anota o contato, no máximo a cada 5 minutos (na mesma linha do
  `pending_count`).
- **"Conferindo":** logo que a janela abre, um caixa que ainda não respondeu aparece como _conferindo se está em dia…_
  por até 25 s, e não como "sem contato". Ele impede o fechamento simples, como "sem contato", até responder (um ciclo,
  10 s). Quem fechou o aplicativo direitinho não fica conferindo. O caixa que está olhando conta como em contato.
- **Índices** (cada um conta como mais uma linha gravada): `idx_audit_at` saiu, porque nenhuma consulta filtra ou ordena
  o histórico por data (o painel pagina por `id`). `sale_items` e `payments` viraram `WITHOUT ROWID`: a chave
  `(sale_id, position)` era um índice escondido ao lado da tabela, e cada peça gravava duas linhas. As leituras usam a
  mesma chave (conferido com `EXPLAIN QUERY PLAN`: puxar peças e pagamentos e os totais do dia buscam pela chave). Os
  outros índices ficam: todos são usados (`day_key` no mês e no pull, `server_seq` no pull, `cash_day_id` nos totais e
  nas aberturas, `login_attempts (kind, at)` no limite de tentativas).
- **Migration `0004`**, que mantém a versão anterior funcionando (mesmas colunas).
- **Limite atingido:** o servidor responde `503 daily_limit` (a documentação não traz o texto exato do erro do D1; o
  servidor procura "exceeded", "quota" ou "daily limit"). O caixa continua vendendo, não culpa nenhuma venda e mostra
  "● Os dados vão ser enviados mais tarde", com a cor de "sem internet", nunca o aviso vermelho. Testado em
  `testing/dailyLimit.node.test.ts` (servidor) e `e2e/limite-diario.spec.ts` (caixa).
- **Staging leve:** `pnpm test:staging` tem 5 vendas. `pnpm measure:staging` (cerca de 1.000 vendas, ~15 mil linhas) pede
  para digitar `MEDIR` e não roda sem uma pessoa no terminal. **Não rode testes pesados no staging em dia de
  funcionamento do bazar, porque o limite diário é compartilhado com a produção.**
