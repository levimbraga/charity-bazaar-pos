# Caixa do Bazar

Caixa para o bazar beneficente da **Casa Transitória** (Jundiaí-SP). É uma página que se instala no computador do
caixa e **funciona sem internet**: tudo fica guardado no próprio computador.

## 1. O que é e o que não é

**É:**

- um caixa simples para voluntários: ler a etiqueta da peça, somar, receber (dinheiro, débito, crédito, Pix ou
  dividido) e mostrar o troco;
- lista de vendas do dia, cancelamento com motivo e fechamento do caixa com conferência da gaveta;
- impressão de etiquetas com preço e código de barras em folhas A4;
- backup em arquivo e exportação das vendas para planilha (CSV).

**Não é** (de propósito, para ficar simples e confiável):

- não sincroniza com a nuvem, não tem login nem painel remoto, e não junta dois caixas;
- não fala com a maquininha e não gera QR Code do Pix — a cobrança é feita na maquininha, e o caixa só registra;
- não emite nota fiscal, não controla estoque e não guarda **nenhum dado de clientes**;
- não tem descontos, promoções nem relatórios além do fechamento e da lista de vendas.

## 2. Telas

|                                                                            |                                                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ![Venda em andamento](docs/screenshots/1366x768/04-venda-em-andamento.png) | ![Pagamento dividido com troco](docs/screenshots/1366x768/08-pagamento-dividido-troco.png) |
| Venda em andamento                                                         | Parte no Pix, parte em dinheiro, com troco                                                 |
| ![Vendas](docs/screenshots/1366x768/13-vendas.png)                         | ![Fechar caixa](docs/screenshots/1366x768/16-fechar-caixa.png)                             |
| Vendas do caixa                                                            | Fechamento com conferência da gaveta                                                       |
| ![Etiquetas](docs/screenshots/1366x768/22-etiquetas-fila-mista.png)        | ![Backup](docs/screenshots/1366x768/32-config-backup.png)                                  |
| Fila de etiquetas com prévia da folha                                      | Backup e exportação                                                                        |

Todas as telas e janelas, em 1366×768 e 1024×768, estão em [`docs/screenshots/`](docs/screenshots/). Elas são geradas
por `pnpm screenshots`.

## 3. Como rodar

Precisa de [Node.js](https://nodejs.org) 22 ou mais novo e do [pnpm](https://pnpm.io). Tudo roda neste computador, sem
conta na nuvem.

Na primeira vez, instale, crie o banco local e escolha uma senha para o painel (10 caracteres ou mais):

```bash
pnpm i
```

```bash
pnpm --filter @caixa/api db:migrate:local
```

```bash
pnpm admin:set-password
```

Depois, monte o aplicativo e ligue o servidor:

```bash
pnpm build
```

```bash
pnpm --filter @caixa/api dev
```

- Caixa: <http://localhost:8787>
- Painel da responsável: <http://localhost:8787/admin>

### Testar com três computadores em um só

Cada "computador" precisa guardar os próprios dados. Use **três perfis diferentes do Chrome** (foto do perfil →
_Adicionar_), um para cada caixa; duas abas do mesmo perfil contam como o mesmo computador.

1. Entre no painel e abra _Computadores → Adicionar computador do caixa_. Aparece um código.
2. No primeiro perfil, abra o endereço do caixa, digite o código e o nome "Caixa 1".
3. Repita para "Caixa 2" e "Caixa 3", com um código novo para cada um.
4. Venda nos três e acompanhe pelo painel. Para simular a falta de internet em um deles, use as ferramentas do
   desenvolvedor do Chrome (F12 → _Network_ → _Offline_).

### Mexer no código

Com o servidor acima ligado, rode `pnpm dev` em outro terminal e abra <http://localhost:5173>. As mudanças aparecem na
hora, e a tela do caixa mostra um painel que simula o leitor.

## 4. Testes

```bash
pnpm test
```

Testes de unidade, de componentes e de banco (Vitest, com IndexedDB simulado).

```bash
pnpm test:e2e
```

Testes de ponta a ponta no navegador (Playwright) sobre a versão de produção: venda completa, recarregar no meio do
pagamento, etiquetas e tags medidas em milímetros e com o código de barras lido de volta, configurações, backup e restauração, funcionamento sem internet,
acessibilidade e desempenho com 300 vendas. Na primeira vez, instale o navegador de teste com
`pnpm exec playwright install chromium`.

```bash
pnpm typecheck
```

```bash
pnpm lint
```

```bash
pnpm screenshots
```

## 5. Gerar a versão de produção

```bash
pnpm build
```

O resultado fica na pasta `dist/` (só arquivos estáticos, cerca de 800 kB). Para conferir no próprio computador:

```bash
pnpm preview
```

## 6. Publicar (passo a passo para leigos)

O sistema fica em um serviço da Cloudflare: o aplicativo, o servidor e o banco de dados juntos, em um endereço só. O
plano gratuito basta para o bazar (as contas estão em [`notes/decisions.md`](notes/decisions.md)). **Nada foi publicado
ainda: não há conta, endereço nem banco na nuvem.**

São dois ambientes separados, cada um com o seu banco:

- **staging**: para testar. Pode errar à vontade.
- **production**: o que o bazar usa.

Faça tudo primeiro no staging. Precisa de um computador com [Node.js](https://nodejs.org) 22 ou mais novo, o
[pnpm](https://pnpm.io) e esta pasta. Os comandos são digitados no terminal, dentro da pasta, um de cada vez.

### Passo 1. Criar a conta (uma vez só)

1. Use **o e-mail do bazar**, não o de um voluntário. Assim o sistema continua com a instituição quando as pessoas mudam.
2. Crie a conta em <https://dash.cloudflare.com/sign-up> e confirme o e-mail. Não precisa de cartão de crédito.
3. Ligue a verificação em duas etapas em _My Profile → Authentication_ e guarde os códigos de recuperação com a
   coordenação.
4. No menu _Workers & Pages_, escolha o nome da conta que vai aparecer no endereço (por exemplo `<your-account>`).

### Passo 2. Entrar na conta pelo computador

```bash
pnpm i
```

```bash
pnpm cloudflare:login
```

O navegador abre e pergunta se pode autorizar. Confira se a conta é a do bazar antes de aceitar.

### Passo 3. Criar o banco de dados (uma vez por ambiente)

```bash
pnpm --filter @caixa/api exec wrangler d1 create caixa-bazar-staging
```

Aparece um número comprido (`database_id`). Se o comando perguntar se pode alterar o arquivo de configuração, responda
**não**. Abra [`apps/api/wrangler.jsonc`](apps/api/wrangler.jsonc) e cole o número no lugar de
`PREENCHER-COM-O-ID-DO-BANCO-DE-STAGING`. Esse número não é segredo.

### Passo 4. Publicar

```bash
pnpm deploy:staging
```

O comando mostra a conta que será usada, roda os testes, monta o aplicativo, cria as tabelas e as cinco faixas de preço
oficiais (R$ 5, 10, 15, 20 e 30) e publica. No fim aparece o endereço, parecido com
`https://<your-worker>.workers.dev`. Ele pode levar alguns minutos para funcionar na primeira vez.

### Passo 5. Definir a senha do painel

```bash
pnpm admin:set-password --env staging
```

Digite a senha duas vezes (ela não aparece na tela). Use pelo menos 10 letras ou números; uma frase curta é boa. A senha
não fica escrita em nenhum arquivo. **Esqueceu a senha?** Rode o mesmo comando de novo. Enquanto ninguém fizer este
passo, o painel não deixa ninguém entrar.

### Passo 6. Conferir

```bash
pnpm smoke https://<your-worker>.workers.dev
```

Troque pelo endereço que apareceu no passo 4. Tem que terminar com "Tudo certo". Se aparecer "o plano gratuito não teve
processamento para a senha (1102)", repita; se continuar, veja "Problemas" abaixo.

### Passo 7. Ligar os computadores do caixa

1. No celular ou no computador da responsável, abra o endereço com `/admin` no fim e entre com a senha.
2. Em _Configurações_, troque o PIN dos computadores (o de fábrica é 1234).
3. Em _Computadores → Adicionar computador do caixa_ aparece um código de 6 números, que vale por pouco tempo.
4. No computador do caixa, abra o endereço (sem `/admin`), digite o código e um nome ("Caixa 1"). Repita para cada um.
5. Instale o aplicativo em cada computador (seção 7).

### Passo 8. Publicar de verdade

Testou no staging com os três computadores? Repita os passos 3 a 7 para o ambiente **production**:

```bash
pnpm --filter @caixa/api exec wrangler d1 create caixa-bazar
```

```bash
pnpm deploy:production
```

```bash
pnpm admin:set-password --env production
```

O `deploy:production` pede para digitar `PUBLICAR`. O banco começa sem nenhuma venda: o que foi testado no staging não
vai junto.

### Publicar uma versão nova depois

Rode `pnpm deploy:staging`, teste, e depois `pnpm deploy:production` **com o caixa fechado**. Os computadores mostram
"Nova versão disponível"; a troca só acontece quando alguém toca em "Atualizar agora", nunca no meio de uma venda.

Deu errado? Este comando volta o programa para a versão anterior (o banco de dados não muda):

```bash
pnpm --filter @caixa/api exec wrangler rollback --env production
```

### Problemas

- **"Ninguém entrou na conta":** repita o passo 2.
- **"Falta o número do banco de dados":** repita o passo 3 e confira se o número foi colado no ambiente certo.
- **Erro 1102 ao entrar no painel:** o plano gratuito dá pouco tempo de processamento por pedido, e conferir a senha usa
  mais do que o resto do sistema. Isso ainda não foi medido na nuvem. Se acontecer com frequência, a saída simples é o
  plano pago do Workers. As vendas não são afetadas.
- **A Cloudflare fora do ar ou limite do dia atingido:** os caixas continuam vendendo e enviam depois.

## 7. Instalar no computador do caixa

1. Com internet, abra o endereço do aplicativo no **Google Chrome** (ou Microsoft Edge) e ligue o computador ao bazar com
   o código do painel (seção 6, passo 7).
2. Espere a tela aparecer por completo. Nesse momento o aplicativo inteiro é guardado no computador.
3. Na barra de endereço, clique no ícone **Instalar** (um monitor com uma seta) e confirme. Em alguns computadores a
   opção fica no menu ⋮ → "Transmitir, salvar e compartilhar" → "Instalar página como app".
4. O Chrome cria um atalho **Caixa do Bazar** na área de trabalho. Use sempre esse atalho.
5. Abra _Ajuda (?)_ → _Sobre o sistema_ e confira se "Armazenamento protegido" diz **Sim**. Se disser Não, instale o
   aplicativo como no passo 3 e abra de novo.
6. Teste desligando a internet: o aplicativo tem que abrir normalmente.

Cuidados:

- **Não use janela anônima** e não mande "limpar dados de navegação" desse computador: isso apaga as vendas que ainda não
  foram enviadas e desliga o computador do bazar.
- Use sempre o mesmo navegador e o mesmo usuário do Windows; os dados ficam ligados a eles.
- O caixa só funciona em uma aba por vez. Se abrir outra, ela avisa e não deixa vender.

## 8. Leitor de código de barras

Qualquer leitor USB do tipo "teclado" que leia Code 128 serve: ele digita o código e aperta Enter. O que exigir na
compra está em [`docs/compras.md`](docs/compras.md).

### Configurar o leitor

O leitor se configura **lendo códigos especiais do manual dele**. Faça isto uma vez em cada leitor, antes do bazar:

1. **Ligue** o leitor na entrada USB e espere o bipe.
2. Procure no manual e leia, nesta ordem (os nomes mudam de um modelo para outro):

   | O que ajustar                 | Como costuma aparecer no manual                      | Valor certo                  |
   | ----------------------------- | ---------------------------------------------------- | ---------------------------- |
   | Voltar ao padrão de fábrica   | "Factory default", "Restaurar padrão"                | Ler uma vez, no começo       |
   | Modo de ligação               | "USB HID", "USB keyboard", "Teclado USB"             | Teclado                      |
   | Idioma do teclado             | "Keyboard layout", "Country", "Language"             | **EUA** ("US", "English")    |
   | O que mandar depois do código | "Suffix", "Terminator", "Add CR", "Sufixo"           | **Enter** ("CR")             |
   | Espera entre as letras        | "Inter-character delay", "Keystroke delay", "Atraso" | **0** (nenhum)               |
   | Code 128                      | "Enable Code 128"                                    | Ligado (quase sempre já vem) |

3. **Teste no Bloco de Notas:** leia uma etiqueta. Tem que aparecer algo como `BZ003` e o cursor tem que pular para a
   linha de baixo. Não pulou: falta o Enter. Letras trocadas: o idioma do teclado está errado.
4. **Teste no caixa:** na tela Vender, leia três etiquetas seguidas. As três peças têm que aparecer.

Perdeu o manual? Procure na internet o modelo escrito embaixo do leitor, com a palavra "manual".

### Como o caixa trata a leitura

- Os códigos do bazar usam **só letras de A a Z sem acento e números**, que saem iguais no teclado brasileiro e no
  americano. Maiúsculas e minúsculas não importam (Caps Lock ligado não atrapalha).
- Não é preciso clicar em nada antes de ler. Uma leitura feita com uma janela aberta (pagamento, por exemplo) é
  ignorada de propósito, para não virar "valor recebido". Fora da tela Vender aparece "Para ler etiquetas, volte para a
  tela Vender".
- **Leitor lento:** as etiquetas do bazar são reconhecidas em qualquer velocidade até 0,3 s por letra. Códigos de outros
  produtos (8 números ou mais) são reconhecidos até cerca de 60 ms por número. Os limites estão no começo de
  `apps/web/src/lib/scanGuard.ts`.
- Uma tecla apertada sem querer antes da leitura (ex.: `5BZ003`) não atrapalha.
- Etiqueta amassada ou que não lê: use os botões coloridos com o valor, ou "Valor avulso".

## 9. Etiquetas

Tela **Etiquetas** (funciona com o caixa fechado):

1. Escolha o valor, diga quantas folhas ou quantas etiquetas e toque em "Adicionar à fila". Dá para misturar valores
   na mesma folha.
2. Se a folha já foi usada em parte, informe em "Começar na etiqueta nº" a primeira posição livre.
3. Toque em "Imprimir". Na janela de impressão do navegador use **Escala 100%** (ou "Tamanho real") e **desligue
   "Ajustar à página"**. Se a impressora reduzir a página, o código de barras sai menor e as etiquetas saem fora do
   lugar.

Os modelos que vêm prontos são a folha A4 de 21 etiquetas de 63,5 × 38,1 mm (3 × 7) e papel comum A4 para recortar
(24 por folha, com linhas de corte).

**Calibrar um modelo novo** (outra marca ou tamanho de folha):

1. Em _Configurações → Modelos de etiqueta_, toque em "Novo modelo" e digite as medidas que vêm na embalagem
   (largura e altura da etiqueta, margens, espaço entre etiquetas, colunas e linhas). A prévia mostra o resultado.
2. Em _Etiquetas_, escolha o modelo e toque em "Imprimir folha de teste de alinhamento" — em **papel comum**.
3. Coloque a folha impressa por cima de uma folha de etiquetas, contra a luz. Os contornos têm que coincidir.
4. Confira a régua impressa: ela tem que medir **100 mm** com uma régua de verdade. Se medir menos, a impressão não
   está em 100%.
5. Se tudo estiver deslocado para um lado, corrija em "Ajuste fino" (milímetros) e repita.

O código de barras é Code 128, com módulo de 0,40 mm e 13,8 mm de altura na etiqueta padrão, em preto puro — funciona
em impressora preto e branco. Há um PDF de exemplo em [`docs/exemplo-etiquetas.pdf`](docs/exemplo-etiquetas.pdf).

### Tag da gráfica

Tela **Etiquetas → Arte para a gráfica** (no caixa, mesmo sem internet) ou **Tags** (no painel). Gera o **verso** da tag
com o valor grande e o código de barras, seguindo a tag atual ([`docs/referencia/tag-atual.pdf`](docs/referencia/tag-atual.pdf)).
A frente continua a mesma.

1. Marque os valores e toque em "Baixar a arte": um PDF vetorial, uma página por valor, no tamanho real
   (49,8 × 84,9 mm).
2. Toque em "Baixar prova e instruções": um PDF em A4 com todas as tags em tamanho real, para a responsável conferir e
   assinar, e uma folha com o que a gráfica precisa saber.
3. Imprima a prova em **escala 100%** e leia cada código com o leitor do caixa.
4. Mande os dois arquivos para a gráfica e peça **uma tag de cada valor** para testar antes do lote.

Os contatos impressos e a medida da tag se mudam no painel, em **Tags**. As linhas vermelhas (furo e margem) ficam em
uma camada do PDF que a gráfica desliga. Exemplos:
[`docs/exemplo-arte-grafica.pdf`](docs/exemplo-arte-grafica.pdf) e
[`docs/exemplo-prova-e-instrucoes.pdf`](docs/exemplo-prova-e-instrucoes.pdf).

Medidas do código de barras na tag atual: Code 128, módulo de 0,33 mm, barras de 12,5 mm, 3,3 mm de branco de cada
lado, só tinta preta. As contas estão no começo de `packages/domain/src/tagArt.ts`.

**Mudou o valor de uma faixa?** As tags já impressas continuam com o valor antigo escrito. Crie uma faixa nova e mande
fazer tags novas. A folha A4 de etiquetas continua como plano B, por exemplo enquanto a gráfica não entrega.

## 10. Backup e restauração

Os dados existem **só no computador do caixa**. Se o computador quebrar ou alguém limpar o navegador, o que não
estiver em backup se perde.

- **Fazer backup:** ao fechar o caixa (botão "Fazer backup agora") ou em _Configurações → Backup → Fazer backup
  agora_. O arquivo `bazar-backup-AAAA-MM-DD-HHMM.json` vai para a pasta Downloads. Copie para um pen drive
  ou mande por e-mail para a responsável.
- **Lembrete:** depois de mais de 7 dias sem backup aparece um aviso amarelo no alto da tela.
- **Restaurar:** _Configurações → Backup → Restaurar backup_, escolha o arquivo, confira o resumo ("1 abertura de caixa,
  812 vendas…") e digite `RESTAURAR`. **Restaurar apaga o que está no computador e coloca o conteúdo do arquivo.** Um
  arquivo inválido é recusado sem alterar nada.
- **Planilha:** _Configurações → Backup → Baixar vendas (CSV)_ gera dois arquivos (vendas e itens) do período
  escolhido, prontos para o Excel em português (separador `;`, vírgula decimal). Na primeira vez o Chrome pode
  perguntar se o site pode baixar vários arquivos: responda "Permitir".
- O PIN das Configurações (inicial: 1234) **só evita mudanças sem querer**. Não é proteção de segurança: quem usa o
  computador consegue ver e alterar os dados.

### Painel da responsável: cópia completa e planilha do mês

No painel (`/admin`, com a senha):

- **Mês → Baixar Excel (.xlsx) / Baixar CSV / Imprimir ou salvar em PDF:** o relatório do mês, dia a dia. A
  planilha do Excel tem os valores como números, a linha de total com fórmulas `SUM` e uma segunda aba com o
  resumo por forma de pagamento. As colunas ficam em `packages/domain/src/reportLayout.ts` (um arquivo só, para
  ajustar quando a diretoria mostrar a planilha que já usa).
- **Mais → Cópia de segurança → Baixar cópia completa:** um arquivo `copia-completa-bazar-….json` com faixas,
  computadores, todos os dias, vendas, peças, pagamentos, sangrias e reforços. Não leva senha, PIN nem as
  chaves dos computadores. Vale baixar uma vez por mês e guardar fora do computador.

### Recuperar dados

As vendas ficam no banco de dados da nuvem (Cloudflare D1), que guarda sozinho o histórico: dá para voltar o
banco a **qualquer minuto dos últimos 7 dias** no plano gratuito (30 dias no plano pago). Não precisa ligar
nada; chama-se Time Travel. Quem faz é a pessoa que instalou o sistema, no computador que tem o Wrangler:

```bash
# 1. Anote o ponto atual (serve para desfazer a volta, se for preciso)
pnpm --filter @caixa/api exec wrangler d1 time-travel info caixa-bazar --env production

# 2. Volte o banco para um instante (horário em UTC: Brasília + 3 horas)
pnpm --filter @caixa/api exec wrangler d1 time-travel restore caixa-bazar --env production --timestamp=2026-12-15T17:30:00Z
```

**Voltar o banco troca tudo o que está lá pelo que havia naquele instante.** O que foi vendido depois some do
banco da nuvem; por isso, antes, baixe a cópia completa pelo painel. Os computadores do caixa continuam com as
vendas deles guardadas e mandam de novo o que o servidor não tiver. O comando mostra o ponto anterior
("previous bookmark"): `time-travel restore … --bookmark=<esse código>` desfaz a volta. Para algo mais antigo
que 7 dias, só a cópia completa baixada pelo painel.

## 11. Estrutura do código e onde mora cada regra

```
src/
  domain/     Regras puras, sem navegador nem banco (tudo testado)
  db/         Banco local (Dexie/IndexedDB): schema, dados iniciais e repositórios
  lib/        Utilidades do navegador: leitor, som, download, PIN, Code 128
  hooks/      Leitura reativa do banco e atalhos de teclado
  components/ Peças de interface reutilizáveis (botão, janela, campo de dinheiro…)
  features/   Uma pasta por tela: caixa, sessao, vendas, etiquetas, config, sobre, guia
  app/        Rotas, barra do alto, carrinho, atualização do aplicativo
e2e/          Testes de ponta a ponta e gerador de screenshots (Playwright)
docs/         Guia do operador, exemplo de etiquetas e screenshots
notes/        Progresso, decisões e perguntas em aberto
```

| Regra                                                            | Onde                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------ |
| Dinheiro em centavos inteiros, ler e escrever "12,50"            | `src/domain/money.ts`                                  |
| Carrinho (somar, juntar peças iguais, valor avulso)              | `src/domain/cart.ts`                                   |
| Pagamento, divisão e troco                                       | `src/domain/payment.ts`                                |
| Montar a venda, cancelar, desfazer (10 s)                        | `src/domain/sales.ts`                                  |
| Fechamento: dinheiro esperado, diferença, conferência das vendas | `src/domain/closing.ts`                                |
| Códigos das faixas (BZ001…) e leitura da etiqueta                | `src/domain/barcode.ts`, `src/domain/tiers.ts`         |
| Medidas das etiquetas e do código de barras                      | `src/domain/labels.ts`, `src/lib/code128.ts`           |
| CSV para Excel                                                   | `src/domain/csv.ts`                                    |
| Formato e validação do backup                                    | `src/domain/backup.ts`                                 |
| Dia local (America/Sao_Paulo) e nomes de arquivo                 | `src/domain/dates.ts`                                  |
| Gravar a venda "tudo ou nada", numeração, cancelamento           | `src/db/repo/salesRepo.ts`                             |
| Abrir e fechar caixa (um aberto por vez)                         | `src/db/repo/sessionsRepo.ts`                          |
| Rascunho da venda em andamento                                   | `src/db/repo/draftRepo.ts`, `src/app/CartProvider.tsx` |
| Reconhecer a leitura do leitor e proteger as janelas             | `src/lib/scanGuard.ts`, `src/hooks/useScanner.ts`      |
| Atualização que nunca interrompe uma venda                       | `src/app/pwa.tsx`, `src/app/Layout.tsx`                |
| Textos de erro em português                                      | `src/lib/errorMessages.ts`                             |

Duas regras de arquitetura são verificadas pelo lint: as telas não acessam o banco direto (só pelos repositórios em
`src/db/repo/`), e nada em `src/domain/` depende do navegador.

## 12. Como criar uma nova versão do banco

O passo a passo completo está no topo de [`src/db/schema.ts`](src/db/schema.ts). Em resumo:

1. **Nunca edite** o bloco `version(1)`. Acrescente um `this.version(2).stores({...}).upgrade(...)` logo abaixo,
   preenchendo os campos novos nos registros antigos.
2. Aumente `DB_SCHEMA_VERSION` (em `src/db/schema.ts`) e `BACKUP_SCHEMA_VERSION` (em `src/domain/backup.ts`) para o
   mesmo número — um teste confere que são iguais.
3. Ensine `validateBackup` a aceitar arquivos da versão 1 e convertê-los, para que backups antigos continuem
   funcionando. Arquivo de versão mais nova que o aplicativo é sempre recusado.
4. Atualize os tipos em `src/domain/types.ts` e escreva um teste que abre um banco da versão 1 e confere o resultado.

## 13. Sincronização com a nuvem (futuro)

Não está implementada, mas os dados já nascem preparados: todo registro tem `id` (UUID criado no próprio caixa),
`createdAt`, `updatedAt` e `syncedAt` (hoje sempre `null`). A ideia, detalhada em
[`notes/decisions.md`](notes/decisions.md):

- o caixa continua funcionando 100% sem internet; a nuvem seria só cópia e consulta;
- quando houver internet, enviar em lote os registros com `syncedAt` vazio ou mais antigo que `updatedAt`;
- o servidor grava por `id` (reenviar o mesmo lote não duplica nada);
- não há conflito, porque cada caixa só cria os próprios registros e o cancelamento é uma marcação que nunca volta
  atrás.

## 14. Limitações conhecidas

- **Um computador, um navegador.** Os dados não passam de um computador para outro sozinhos (só por backup).
- **Sem backup, sem recuperação.** Limpar os dados do navegador ou trocar o computador apaga tudo.
- **Dois caixas ao mesmo tempo** funcionam separados: cada um com a sua numeração, o seu fechamento e o seu backup.
- **O relógio do computador manda.** Datas e horários das vendas vêm dele; confira se está certo.
- **O PIN não é segurança**, é só uma trava contra toques sem querer.
- **Cartão e Pix não são conferidos**: o caixa registra o que o operador informou.
- **Impressão depende do navegador**: precisa imprimir em escala 100%; cada impressora tem margens um pouco
  diferentes (por isso existe a folha de teste e o ajuste fino).
- Testado no Chromium (Chrome/Edge). Firefox e Safari não foram testados e não instalam o aplicativo do mesmo jeito.
- Os valores das faixas que vêm no aplicativo são **exemplos**; os reais precisam ser cadastrados em Configurações.
- Não foi testado com o leitor e a impressora de verdade do bazar — veja o roteiro em
  [`notes/open-questions.md`](notes/open-questions.md).

Para quem opera o caixa há um guia de uma página: [`docs/guia-do-operador.md`](docs/guia-do-operador.md)
([PDF para imprimir](docs/guia-do-operador.pdf), também disponível dentro do aplicativo em _Ajuda → Guia do
operador_).

## 15. Licença

[MIT](LICENSE).
