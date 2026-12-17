# Caixa do Bazar

> Manual completo em português. A apresentação do projeto, em inglês, está no [README principal](../../README.md).

Caixa para o bazar beneficente da **Casa Transitória** (Jundiaí-SP). Até três computadores vendem ao mesmo tempo, com uma
gaveta só, e **continuam vendendo sem internet**. A responsável acompanha tudo pelo celular.

## 1. O que é e o que não é

**É:**

- um caixa simples para voluntários: ler a etiqueta da peça, somar, receber (dinheiro, débito, crédito, Pix ou dividido)
  e mostrar o troco;
- **um dia de caixa para todos os computadores**: cada venda fica gravada no computador na hora e vai para a nuvem sozinha
  quando há internet;
- retirada e reforço de dinheiro da gaveta, troca de operador, cancelamento com motivo e **um fechamento só**, com contagem
  do dinheiro, da maquininha e do Pix;
- um **painel da responsável**, no celular ou no computador: o dia, o mês (Excel, CSV e impressão), as faixas de preço e os
  computadores;
- a arte da tag para a gráfica, com valor e código de barras, e etiquetas em folha A4 como plano B.

**Não é** (de propósito, para ficar simples e confiável):

- não fala com a maquininha e não gera QR Code do Pix: a cobrança é feita na maquininha, e o caixa só registra;
- não emite nota fiscal, não controla estoque e não guarda **nenhum dado de clientes**;
- não tem descontos, promoções nem troca de peça em outro dia.

## 2. Telas

|                                                                 |                                                                      |
| --------------------------------------------------------------- | -------------------------------------------------------------------- |
| ![Venda em andamento](../screenshots/01-register-sale.png)      | ![Pagamento dividido com troco](../screenshots/03-split-payment.png) |
| Venda em andamento                                              | Parte no Pix, parte em dinheiro, com troco                           |
| ![Fechar o dia: dinheiro](../screenshots/06-closing-2-cash.png) | ![Fechar o dia: conferência](../screenshots/08-closing-4-check.png)  |
| Fechar o dia: contagem do dinheiro                              | Fechar o dia, com a conferência                                      |
| ![Arte para a gráfica](../screenshots/13-tag-art.png)           | ![Relatório do mês](../screenshots/12-monthly-report.png)            |
| Arte da tag para a gráfica (contatos fictícios)                 | Painel da responsável: o mês                                         |

As telas principais estão em [`docs/screenshots/`](../screenshots/). `pnpm screenshots` gera todas as telas (o caixa em
1366×768 e 1024×768, o painel no celular e no computador) em `docs/screenshots/todas/`, uma pasta local fora do Git, e
copia as principais para `docs/screenshots/`.

## 3. Como rodar

Precisa de [Node.js](https://nodejs.org) 22 ou mais novo e do [pnpm](https://pnpm.io). Tudo roda neste computador, sem
conta na nuvem.

Na primeira vez, instale, crie o banco local e escolha uma senha para o painel (14 caracteres ou mais):

```bash
pnpm i
```

```bash
cp apps/api/.dev.vars.example apps/api/.dev.vars
```

```bash
pnpm --filter @charity-bazaar-pos/api db:migrate:local
```

```bash
pnpm admin:set-password
```

**Não pule o `.dev.vars`.** Ele guarda as variáveis do servidor local. Sem ele, o `wrangler dev` pega o `apps/api/.env`, onde
fica o token da Cloudflare (seção 6), e o leva para dentro do programa local. Com ele, o `.env` fica de fora. Nenhum dos dois
vai para o Git.

Depois, monte o aplicativo e ligue o servidor:

```bash
pnpm build
```

```bash
pnpm --filter @charity-bazaar-pos/api dev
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

Testes das regras, do servidor (no ambiente da Cloudflare, local) e das telas. Um deles simula três computadores com a rede
falhando e confere que nenhuma venda se perde nem se repete.

```bash
pnpm test:e2e
```

Testes de ponta a ponta no navegador (Playwright) sobre a versão de produção e o servidor local: venda completa, recarregar no meio do
pagamento, três computadores vendendo ao mesmo tempo, fechamento com computador atrasado, painel no celular, etiquetas e tags
medidas em milímetros e com o código de barras lido de volta, funcionamento sem internet, acessibilidade e desempenho com
300 vendas. Na primeira vez, instale o navegador de teste com
`pnpm exec playwright install chromium`.

### Um dia inteiro no staging de verdade

Fora dos testes acima, porque usa a internet e o banco do staging (seção 6). Três navegadores ligam três caixas, abrem o dia
juntos, vendem, um deles fica sem internet e volta, um cancela a venda do outro e o dia é fechado. No fim, o teste apaga o
que criou e confere que o staging voltou ao que era.

O endereço do staging também vem de uma variável do terminal (troque pelo seu):

```bash
export STAGING_URL=https://caixa-bazar-staging.<your-account>.workers.dev
```

A senha do painel do staging vem de outra variável. Digite este comando, a senha (ela não aparece) e Enter:

```bash
read -rs STAGING_ADMIN_PASSWORD && export STAGING_ADMIN_PASSWORD
```

```bash
pnpm test:staging
```

A senha vale só naquele terminal e não fica em arquivo nem no histórico. O teste se recusa a começar se já houver um dia de
caixa de hoje no staging ou um computador em uso na última hora: ele não se mistura com um ensaio.

O teste é leve de propósito (5 vendas, poucas centenas de linhas gravadas). **Não rode testes pesados no staging em dia de
funcionamento do bazar, porque o limite diário é compartilhado com a produção** (100 mil linhas gravadas por dia, para a
conta inteira).

Foi interrompido à força (queda de luz, janela fechada)? O próximo teste limpa o que sobrou. Para limpar na hora:

```bash
pnpm clean:staging
```

Ele apaga só os computadores chamados "Teste automático" e o que eles fizeram. Não aceita outro ambiente: para a produção,
esse comando não existe.

### Repetir um teste que falha de vez em quando

`E2E_TRACE=1` guarda vídeo e rastro só das falhas (em `apps/web/test-results`) e `E2E_CPU=4` deixa o processador 4 vezes mais
lento:

```bash
E2E_TRACE=1 E2E_CPU=4 pnpm --filter @charity-bazaar-pos/web exec playwright test --project=e2e abrir-caixa --repeat-each=200
```

### Conferir o código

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

O resultado fica em `apps/web/dist/`. O servidor (`apps/api`) entrega esses arquivos e a API no mesmo endereço. Para
conferir no próprio computador, veja "Como rodar" (seção 3).

## 6. Publicar (passo a passo para leigos)

O sistema fica em um serviço da Cloudflare: o aplicativo, o servidor e o banco de dados juntos, em um endereço só. O
plano gratuito basta para o bazar (as contas estão em [`docs/pt-BR/dev-notes/decisions.md`](dev-notes/decisions.md)). Hoje só o
**staging** está no ar, para testes: <https://<your-worker>.workers.dev> (painel em `/admin`). A
produção ainda não existe; quando for publicada, fica em `https://caixa.<your-account>.workers.dev`.

São dois ambientes separados, cada um com o seu banco:

- **staging**: para testar. Pode errar à vontade. Programa `caixa-bazar-staging`, banco `caixa-bazar-staging`.
- **production**: o que o bazar usa. Programa `caixa` (endereço `https://caixa.<your-account>.workers.dev`), banco
  `caixa-bazar-production`.

Os dois dividem o mesmo limite diário gratuito de gravações do banco (é por conta, não por banco). **Não rode testes
pesados no staging em dia de funcionamento do bazar, porque o limite diário é compartilhado com a produção.**

Faça tudo primeiro no staging. Precisa de um computador com [Node.js](https://nodejs.org) 22 ou mais novo, o
[pnpm](https://pnpm.io) e esta pasta. Os comandos são digitados no terminal, dentro da pasta, um de cada vez.

### Passo 1. Criar a conta (uma vez só)

1. Use **o e-mail do bazar**, nunca o pessoal de um voluntário ou de quem programou. Assim o sistema continua com a
   instituição quando as pessoas mudam.
2. Crie a conta em <https://dash.cloudflare.com/sign-up> e confirme o e-mail. Não precisa de cartão de crédito.
3. Ligue a verificação em duas etapas em _My Profile → Authentication_ e guarde os códigos de recuperação com a
   coordenação.
4. No menu _Workers & Pages_, escolha o nome da conta que vai aparecer no endereço (por exemplo `<your-account>`).

### Passo 2. Guardar o token da conta neste computador

O token é uma chave que deixa este computador publicar na conta do bazar, sem a senha da conta.

1. Na Cloudflare, com o e-mail do bazar, abra _My Profile → API Tokens → Create Token_ e use o modelo
   **Edit Cloudflare Workers**. Acrescente a permissão _Account → D1 → Edit_. Em _Account Resources_, escolha só a conta do bazar.
2. Copie o token (ele aparece uma vez só) e o _Account ID_ (está em _Workers & Pages_, à direita).
3. Crie o arquivo `apps/api/.env`, com estas duas linhas e os seus valores depois do `=`:

   ```
   CLOUDFLARE_API_TOKEN=
   CLOUDFLARE_ACCOUNT_ID=
   ```

**Esse arquivo é como a chave da casa.** Ele não vai para o Git. Não mande por mensagem nem cole o token em comando, conversa
ou captura de tela. Todos os comandos daqui para baixo leem o arquivo sozinhos. Instale o programa e confira de quem é a conta:

```bash
pnpm i
```

```bash
pnpm --filter @charity-bazaar-pos/api exec wrangler whoami
```

Tem que aparecer **o e-mail do bazar**. Apareceu outro? Pare e confira o arquivo.

**Trocar o token** (uma vez por ano, ou quando alguém que o conhecia sair): em _My Profile → API Tokens_, abra o menu do token
e escolha _Roll_. Copie o valor novo para o `apps/api/.env`. O valor antigo para de funcionar na hora.

**Revogar o token** (computador perdido ou token visto por alguém): no mesmo menu, escolha _Delete_, **na hora**, e depois crie
outro. O sistema publicado continua funcionando: o token só serve para publicar e mexer na conta.

### Passo 3. Criar o banco de dados (uma vez por ambiente)

```bash
pnpm --filter @charity-bazaar-pos/api exec wrangler d1 create caixa-bazar-staging
```

Aparece um número comprido (`database_id`). Se o comando perguntar se pode alterar o arquivo de configuração, responda
**não**. Na primeira vez, copie o modelo da configuração de publicação:

```bash
cp apps/api/wrangler.example.jsonc apps/api/wrangler.local.jsonc
```

Abra `apps/api/wrangler.local.jsonc` e cole o número no lugar de `<your-staging-d1-database-id>`. Esse arquivo fica só
neste computador (o Git ignora): os números da conta não vão para o repositório. Todos os comandos de publicar, limpar o
staging, medir e definir a senha leem dele.

### Passo 4. Publicar

```bash
pnpm deploy:staging
```

O comando mostra a conta que será usada: **confira que é a do bazar** e, se não for, aperte Ctrl+C. Depois ele roda os
testes, monta o aplicativo, cria as tabelas e as cinco faixas de preço oficiais (R$ 5, 10, 15, 20 e 30) e publica. No fim aparece o endereço, parecido com
`https://<your-worker>.workers.dev`. Ele pode levar alguns minutos para funcionar na primeira vez.

### Passo 5. Definir a senha do painel

```bash
pnpm admin:set-password --env staging
```

Digite a senha duas vezes (ela não aparece na tela). São pelo menos 14 caracteres: use uma frase, por exemplo
'bazar casa transitória 2027'. Invente a sua, não use o exemplo. A senha não fica escrita em nenhum arquivo: a Cloudflare guarda
só um resumo embaralhado dela, como segredo do programa. A responsável pode trocá-la no painel, em _Configurações_.

A senha nova pode levar cerca de um minuto para valer. Até lá, o painel pode dizer que ela está errada: espere antes de
tentar de novo, porque cada erro conta.

**Esqueceu a senha?** Rode o mesmo comando de novo; ele vale mais que a senha trocada no painel. Enquanto ninguém fizer este
passo, o painel não deixa ninguém entrar.

### Passo 6. Conferir

```bash
pnpm smoke https://<your-worker>.workers.dev
```

Troque pelo endereço que apareceu no passo 4. Tem que terminar com "Tudo certo". Se aparecer "o plano gratuito não teve
processamento para a senha (1102)", repita; se continuar, veja "Problemas" abaixo.

**Medir o processamento** (opcional, só no staging, uns 10 minutos): `pnpm measure:staging <endereço>` mostra quantos
milissegundos cada tipo de pedido gasta. O plano gratuito dá 10 por pedido. Ele pede a senha do painel, **cria cerca de
1.000 vendas de teste e fecha dias, inclusive o de hoje**: não rode no meio de um ensaio. É pesada (cerca de 15 mil
linhas gravadas) e pede para digitar `MEDIR` antes de começar. Não rode em dia de funcionamento do bazar.

### Passo 7. Ligar os computadores do caixa

1. No celular ou no computador da responsável, abra o endereço com `/admin` no fim e entre com a senha.
2. Em _Configurações_, troque o PIN dos computadores (o de fábrica é 1234).
3. Em _Computadores → Adicionar computador do caixa_ aparece um código de 6 números, que vale por pouco tempo.
4. No computador do caixa, abra o endereço (sem `/admin`), digite o código e um nome ("Caixa 1"). Repita para cada um.
5. Instale o aplicativo em cada computador (seção 7).

### Ensaio no bazar, com os três computadores (antes do passo 8)

**Leve impresso**, tudo em papel A4 comum e **escala 100%**. Os arquivos saem de `pnpm kit` em `docs/kit-ensaio/`, uma
pasta local fora do Git, porque levam o endereço do staging (também em QR Code). Antes, diga qual é o endereço:
`STAGING_URL=https://caixa-bazar-staging.<your-account>.workers.dev pnpm kit`.

| Folha                                                                                     | Cópias                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------- |
| Lista para marcar (`1-checklist-do-ensaio.pdf`) (este roteiro, com espaço para anotar)    | 1, frente e verso                  |
| Como ligar este computador ao bazar (`2-como-ligar-o-computador.pdf`), para a responsável | 1                                  |
| Guia do operador (`3-guia-do-operador.pdf`)                                               | 3, uma por computador              |
| Prova das tags (`4-prova-das-tags.pdf`), para a responsável aprovar                       | 1                                  |
| Tags para recortar (`5-tags-para-recortar.pdf`) e testar no leitor                        | 2 (cada folha tem 2 de cada valor) |

`pnpm kit` refaz os PDFs e lê de volta todos os códigos de barras.

No endereço de teste (staging), com o leitor e uma etiqueta de cada valor:

1. Um computador abre o caixa; os outros dois entram. Cada um faz 3 vendas: dinheiro com troco, cartão e Pix.
2. Os três vendem ao mesmo tempo. Compare o total com o painel no celular.
3. Desligue a internet de um deles, faça 2 vendas e ligue de novo. As duas têm que aparecer no painel, uma vez só.
4. Com vendas por enviar, tente fechar a janela: o navegador tem que perguntar antes.
5. Cancele uma venda, troque o operador e registre uma retirada em **Movimentar gaveta**.
6. Feche o dia com um computador sem internet. Ligue-o depois: as vendas dele entram como "após o fechamento".
7. No painel, abra o mês e baixe a planilha.

### Passo 8. Publicar de verdade

Só depois do ensaio acima e com a autorização de quem responde pelo sistema. O token é o mesmo do staging. Crie o banco:

```bash
pnpm --filter @charity-bazaar-pos/api exec wrangler d1 create caixa-bazar-production
```

Cole o número em `apps/api/wrangler.local.jsonc`, no lugar de `<your-production-d1-database-id>`.
Depois publique, defina uma senha **diferente** da do staging e confira com `pnpm smoke` e o endereço novo,
`https://caixa.<your-account>.workers.dev`:

```bash
pnpm deploy:production
```

```bash
pnpm admin:set-password --env production
```

Por fim, ligue os computadores no endereço novo (passo 7) e troque o PIN. O `deploy:production` pede para digitar
`PUBLICAR`. O banco começa sem nenhuma venda: o que foi testado no staging não vai junto.

### Publicar uma versão nova depois

Rode `pnpm deploy:staging`, teste, e depois `pnpm deploy:production` **com o caixa fechado**. Os computadores mostram
"Nova versão disponível"; a troca só acontece quando alguém toca em "Atualizar agora", nunca no meio de uma venda.

Deu errado? Este comando volta o programa para a versão anterior (o banco de dados não muda):

```bash
pnpm --filter @charity-bazaar-pos/api exec wrangler rollback --env production
```

### Problemas

- **"Sem acesso à conta" ou "Authentication error":** o token falta, venceu ou foi revogado. Repita o passo 2.
- **"Falta o número do banco de dados":** repita o passo 3 e confira se o número foi colado no ambiente certo.
- **"Muitas tentativas com a senha errada":** depois de 5 erros no mesmo lugar, ou 15 no total, o painel espera até 1
  hora. Para destravar na hora, rode de novo o comando do passo 5. As vendas não param.
- **Erro 1102 ao entrar no painel:** o plano gratuito dá pouco processamento por pedido. Não apareceu nas medições no
  staging ([`docs/pt-BR/dev-notes/decisions.md`](dev-notes/decisions.md)). Se aparecer, tente de novo; se for frequente, avise quem cuida do
  programa. As vendas não são afetadas.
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

- **Nunca limpe os dados do navegador deste computador.** Isso apaga as vendas que ainda não foram enviadas e desliga o
  computador do bazar. Também não use janela anônima, nem programas de "limpeza" que mexam no Chrome.
- O "armazenamento protegido" impede o **navegador** de apagar os dados sozinho quando falta espaço. Não impede uma pessoa
  de limpar.
- Use sempre o mesmo navegador e o mesmo usuário do Windows; os dados ficam ligados a eles.
- O caixa só funciona em uma aba por vez. Se abrir outra, ela avisa e não deixa vender.
- Ao fechar a janela com vendas por enviar, o navegador pergunta antes. Depois de 5 minutos sem enviar, aparece o contador
  amarelo no alto da tela.

## 8. Leitor de código de barras

Qualquer leitor USB do tipo "teclado" que leia Code 128 serve: ele digita o código e aperta Enter. O que exigir na
compra está em [`docs/pt-BR/compras.md`](compras.md).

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
em impressora preto e branco. Há um PDF de exemplo em [`docs/pt-BR/exemplo-etiquetas.pdf`](exemplo-etiquetas.pdf).

### Tag da gráfica

Tela **Etiquetas → Arte para a gráfica** (no caixa, mesmo sem internet) ou **Tags** (no painel). Gera o **verso** da tag
com o valor grande e o código de barras, seguindo a tag atual (a arte original fica só na cópia local, em `docs/referencia/`).
A frente continua a mesma.

1. Marque os valores e toque em "Baixar a arte": um PDF vetorial, uma página por valor, no tamanho real
   (49,8 × 84,9 mm).
2. Toque em "Baixar prova e instruções": um PDF em A4 com todas as tags em tamanho real, para a responsável conferir e
   assinar, e uma folha com o que a gráfica precisa saber.
3. Imprima a prova em **escala 100%** e leia cada código com o leitor do caixa.
4. Mande os dois arquivos para a gráfica e peça **uma tag de cada valor** para testar antes do lote.

Os contatos impressos e a medida da tag se mudam no painel, em **Tags**. As linhas vermelhas (furo e margem) ficam em
uma camada do PDF que a gráfica desliga. Exemplos:
[`docs/pt-BR/exemplo-arte-grafica.pdf`](exemplo-arte-grafica.pdf) e
[`docs/pt-BR/exemplo-prova-e-instrucoes.pdf`](exemplo-prova-e-instrucoes.pdf).

Medidas do código de barras na tag atual: Code 128, módulo de 0,33 mm, barras de 12,5 mm, 3,3 mm de branco de cada
lado, só tinta preta. As contas estão no começo de `packages/domain/src/tagArt.ts`.

**Mudou o valor de uma faixa?** As tags já impressas continuam com o valor antigo escrito. Crie uma faixa nova e mande
fazer tags novas. A folha A4 de etiquetas continua como plano B, por exemplo enquanto a gráfica não entrega.

## 10. Dia do bazar, painel e cópias

### Um dia com três computadores

1. Um computador toca em **Abrir caixa**, confere a data e diz quanto dinheiro há na gaveta (nada é 0). Os outros tocam em **Entrar no caixa** e só dizem o nome.
2. Todos vendem ao mesmo tempo. As vendas do primeiro computador são A-1, A-2…; as do segundo, B-1, B-2…
3. Outra pessoa assumiu? **Trocar**, no alto da tela. O caixa continua aberto.
4. Entrou ou saiu dinheiro da gaveta sem ser venda? **Movimentar gaveta** (F9).
5. No fim, **uma** pessoa toca em **Fechar o dia** (precisa de internet): avisa os outros caixas para pararem de vender,
   confere se todos enviaram as vendas, conta o dinheiro sem ver o valor esperado, digita o total de cada maquininha e, se quiser, o do Pix, e vê o que sobrou ou faltou.
6. Um computador ficou sem internet e não dá para esperar? Dá para fechar mesmo assim. As vendas dele entram depois,
   destacadas no resumo do dia. Quem estava com uma venda na tela toca em **Terminar esta venda**.
7. Um computador não fez contato no dia? O fechamento pergunta se alguém vendeu nele.

Depois de fechado, o dia não reabre, e só se cancela venda feita depois do fechamento.

O passo a passo para deixar ao lado do caixa está no [guia do operador](guia-do-operador.md)
([PDF para imprimir](guia-do-operador.pdf)), também dentro do aplicativo em _Ajuda (?) → Guia do operador_.

### Painel da responsável

No celular ou no computador, abra o endereço do sistema com `/admin` no fim e digite a senha. A entrada vale 12 horas.

| Parte                              | Para quê                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Hoje**                           | Total até agora, por forma de pagamento e por computador, e se algum computador está atrasado.                |
| **Mês**                            | Dia a dia, com total e comparação com o mês anterior. Baixa Excel (`.xlsx`) e CSV, e imprime em uma folha.    |
| **Dias**                           | Cada dia com as vendas, a conferência e os movimentos da gaveta. Fecha um dia que ficou esquecido aberto.     |
| **Faixas**                         | Criar, mudar e desativar faixas de preço. Os computadores recebem sozinhos. O código da tag nunca é repetido. |
| **Tags** (em _Mais_)               | Arte para a gráfica, contatos e medida da tag.                                                                |
| **Computadores** (em _Mais_)       | Código para ligar um computador, mudar o nome e **retirar do bazar** um computador perdido ou roubado.        |
| **Configurações** (em _Mais_)      | Nome do bazar, suporte técnico (aparece na tela “?” dos caixas), PIN dos computadores e senha do painel.      |
| **Cópia de segurança** (em _Mais_) | Baixar tudo em um arquivo.                                                                                    |

- **Computador perdido ou roubado:** primeiro, e na hora, retire-o em _Computadores → Retirar do bazar_. Se alguém já
  entrou no painel por ele, troque também a senha do painel. Um computador retirado só volta com um código novo; as
  vendas que ficaram nele vão junto.
- As colunas do relatório do mês ficam em `packages/domain/src/reportLayout.ts` (um arquivo só, para ajustar quando a
  diretoria mostrar a planilha que já usa).
- O PIN das Configurações do caixa (inicial: 1234) **só evita mudanças sem querer**. Não é proteção de segurança.

### Cópias

- **A nuvem é a cópia principal.** Em _Configurações → Cópia e planilhas_, o caixa diz quando enviou pela última vez.
- **Uma vez por mês**, baixe a cópia completa no painel (_Mais → Cópia de segurança_) e guarde fora do computador. Ela leva
  faixas, computadores, dias, vendas, peças, pagamentos e movimentos da gaveta. Não leva senha, PIN nem as chaves dos
  computadores.
- **Computador que ficou muito tempo sem internet:** _Configurações → Cópia e planilhas → Fazer cópia deste computador_
  salva um arquivo na pasta Downloads, com o que ainda não foi enviado. É uma garantia: para usar o arquivo é preciso a ajuda
  de quem cuida do programa. O aviso para fazer a cópia aparece depois de uma semana sem nuvem.
- **Planilha de um período:** na mesma tela, "Baixar vendas (CSV)" gera dois arquivos (vendas e itens) para o Excel em
  português. Na primeira vez o Chrome pode perguntar se o site pode baixar vários arquivos: responda "Permitir".

### Recuperar dados

As vendas ficam no banco de dados da nuvem (Cloudflare D1), que guarda sozinho o histórico: dá para voltar o
banco a **qualquer minuto dos últimos 7 dias** no plano gratuito (30 dias no plano pago). Não precisa ligar
nada; chama-se Time Travel. Quem faz é a pessoa que instalou o sistema, no computador que tem o Wrangler:

```bash
# 1. Anote o ponto atual (serve para desfazer a volta, se for preciso)
pnpm --filter @charity-bazaar-pos/api exec wrangler d1 time-travel info caixa-bazar-production --env production

# 2. Volte o banco para um instante (horário em UTC: Brasília + 3 horas)
pnpm --filter @charity-bazaar-pos/api exec wrangler d1 time-travel restore caixa-bazar-production --env production --timestamp=2026-12-15T17:30:00Z
```

**Voltar o banco troca tudo o que está lá pelo que havia naquele instante.** O que foi vendido depois some do banco da
nuvem, e **os computadores do caixa não mandam de novo o que já tinham enviado**. Por isso:

1. Pare as vendas e espere todos os computadores mostrarem "✓ Sincronizado".
2. Baixe a cópia completa pelo painel: é dela que se recupera o que foi vendido depois.
3. Só então volte o banco.

Se o dia de hoje não existir no banco que voltou, os computadores abrem esse dia de novo sozinhos ao enviar a próxima
venda. As vendas enviadas antes da volta continuam faltando.

O comando mostra o ponto anterior ("previous bookmark"): `time-travel restore … --bookmark=<esse código>` desfaz a volta.
Para algo mais antigo que 7 dias, só a cópia completa baixada pelo painel.

## 11. Estrutura do código e onde mora cada regra

```
apps/web/          O aplicativo (caixa e painel)
  src/db/          Banco local (Dexie/IndexedDB): schema, migração e repositórios
  src/sync/        Envio e recebimento em segundo plano
  src/features/    Uma pasta por tela do caixa
  src/admin/       Painel da responsável (/admin)
  src/tagArt/      Arte da tag: PDF e prévia
  src/lib/, hooks/, components/, app/
  e2e/             Testes de ponta a ponta e gerador das telas (Playwright)
apps/api/          O servidor (Cloudflare Worker + D1)
  src/routes/      Pareamento, sincronização, fechamento e painel
  migrations/      Tabelas e as cinco faixas oficiais
  scripts/         Publicar, conferir, definir a senha e medir o login
packages/domain/   As regras, sem navegador nem banco; usadas pelos dois lados
docs/screenshots/  Telas principais (pnpm screenshots)
docs/pt-BR/        Este manual, guia do operador, compras e exemplos em PDF
  dev-notes/       Planos, progresso, decisões e perguntas em aberto
```

| Regra                                                    | Onde                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| Dinheiro em centavos inteiros, ler e escrever "12,50"    | `packages/domain/src/money.ts`                                |
| Carrinho, pagamento, divisão e troco                     | `packages/domain/src/cart.ts`, `payment.ts`                   |
| Montar a venda, cancelar, desfazer                       | `packages/domain/src/sales.ts`                                |
| Dia de caixa, movimentos da gaveta, letra do computador  | `packages/domain/src/cashDay.ts`                              |
| Fechamento: esperado × informado, total e por computador | `packages/domain/src/closing.ts`                              |
| Relatório do mês e colunas                               | `packages/domain/src/monthReport.ts`, `reportLayout.ts`       |
| O que o caixa e o servidor trocam, e a validação         | `packages/domain/src/sync.ts`, `schemas.ts`                   |
| Códigos das faixas (BZ001…)                              | `packages/domain/src/barcode.ts`, `tiers.ts`                  |
| Medidas das etiquetas e da tag                           | `packages/domain/src/labels.ts`, `tagArt.ts`                  |
| Dia de São Paulo                                         | `packages/domain/src/dates.ts`                                |
| Gravar a venda e a fila de envio juntas                  | `apps/web/src/db/repo/salesRepo.ts`, `outboxRepo.ts`          |
| Enviar, receber, repetir                                 | `apps/web/src/sync/syncOnce.ts`, `engine.ts`                  |
| Reconhecer o leitor e proteger as janelas                | `apps/web/src/lib/scanGuard.ts`                               |
| Avisos de vendas por enviar                              | `apps/web/src/app/syncSummary.ts`, `hooks/useLeaveWarning.ts` |
| Senha, sessão e limite de tentativas                     | `apps/api/src/crypto.ts`, `auth.ts`, `limits.ts`              |

Duas regras de arquitetura são verificadas pelo lint: as telas não acessam o banco direto (só pelos repositórios), e nada
em `packages/domain/` depende do navegador.

## 12. Como criar uma nova versão do banco

**Banco do computador do caixa:** o passo a passo está no topo de
[`apps/web/src/db/schema.ts`](../../apps/web/src/db/schema.ts). Nunca edite uma versão que já existe; acrescente a próxima e um
teste que abre um banco da versão anterior.

**Banco da nuvem:** crie o próximo arquivo em `apps/api/migrations/` (`0003_….sql`), sem editar os anteriores. O comando de
publicar muda o banco **antes** do programa, então a mudança precisa funcionar também com a versão anterior do programa
(acrescentar, nunca renomear ou apagar).

## 13. Como funciona a sincronização

- Cada venda é gravada no computador junto com uma entrada na fila de envio. Se uma for gravada, a outra também é.
- A fila é enviada em segundo plano, logo depois da venda e a cada 10 segundos. Sem internet, tenta de novo no máximo a cada
  minuto. Nunca segura a venda.
- A venda espera 15 segundos na fila, para o "Desfazer" apagar de verdade. Depois disso, só cancelamento.
- Cada registro tem um código próprio criado no computador: reenviar não duplica.
- O servidor nunca descarta: o que não aceitar fica na tela _Sincronização_, em "Vendas ou anotações que precisam de
  atenção".
- O fechamento é feito no servidor, que recusa se os totais mudaram desde a conferência na tela. O que chega depois entra no dia, marcado como "após o fechamento".

O desenho completo está em [`docs/pt-BR/dev-notes/PLAN-FASE2.md`](dev-notes/PLAN-FASE2.md), e os motivos, em [`docs/pt-BR/dev-notes/decisions.md`](dev-notes/decisions.md).

## 14. Limitações conhecidas

- **Venda não enviada só existe no computador.** Se ele quebrar ou alguém limpar o navegador antes do envio, ela se perde.
- **Fechar o dia precisa de internet.** Vender, não.
- **O relógio do computador precisa estar certo.** Sem internet o caixa pede para conferir a data. Venda com data no
  futuro, ou de mais de 60 dias atrás, não entra sozinha: fica guardada na tela _Sincronização_.
- **O PIN não é segurança**, é só uma trava contra toques sem querer. Quem usa o computador do caixa vê as vendas do dia.
- **Cartão e Pix não são conferidos com a maquininha nem com o banco:** o sistema compara com o que a pessoa digitou.
- **Qualquer computador ligado ao bazar pode cancelar venda de outro** e fechar o dia. Fica registrado quem fez.
- **Impressão depende do navegador**: precisa imprimir em escala 100%; cada impressora tem margens um pouco diferentes (por
  isso existe a folha de teste e o ajuste fino).
- Testado no Chromium (Chrome/Edge). Firefox e Safari não foram testados no caixa e não instalam o aplicativo do mesmo jeito.
- **Só o staging foi publicado.** O sistema ainda não foi testado com o leitor, a impressora e os computadores de verdade do bazar, nem com uma tag
  impressa pela gráfica. Veja [`docs/pt-BR/dev-notes/open-questions.md`](dev-notes/open-questions.md).

## 15. Licença

[MIT](../../LICENSE).
