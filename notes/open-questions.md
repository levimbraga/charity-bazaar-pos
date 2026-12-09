# Perguntas em aberto

## Para a coordenação do bazar

1. As três operadoras usam a **mesma maquininha** ou cada uma tem a sua? (O fechamento aceita mais de uma.)
2. Pode mandar uma foto da planilha mensal que a diretoria usa, para ajustar o relatório?
3. O Pix cai num celular ou numa conta que alguém confere no fim do dia? Como é cobrado (cartaz, QR da maquininha)?
4. O GitHub também vai ficar com o e-mail do bazar? (A conta da Cloudflare já está.)
5. Qual é o equipamento de cada caixa: computador, sistema, Chrome, leitor e internet?
6. Como a tag vai presa na peça e quem coloca?
7. Existem descontos, promoções ou vendas especiais (colaboradores, famílias atendidas)? Hoje não há desconto.
8. Há troca ou devolução de peça em outro dia? Hoje só existe cancelar a venda inteira.
9. Quem baixa a cópia completa uma vez por mês e onde guarda?
10. Os contatos da tag estão certos e atuais (WhatsApp, Facebook, Instagram)?
11. Quantas tags de cada valor pedir na primeira vez? (Sugestão: pedir uma de cada para testar antes do lote.)
12. Se usarem etiquetas em folha A4 (plano B): qual folha compram (marca e modelo)?

## Para a gráfica

1. Consegue imprimir o verso em lotes diferentes por valor? Qual o prazo e o custo comparado ao de hoje?
2. A linha pontilhada vermelha da arte atual é onde a tag é cortada ou só o limite do que pode ser impresso? (O sistema
   trata como limite; nada importante passa dela.)

## Respondidas pela Fase 2

- **Valores das faixas:** R$ 5, 10, 15, 20 e 30. **Quantos caixas:** três, com uma gaveta só.
- **Troca de operador:** só troca a pessoa; o dia continua aberto. **Retirada de dinheiro:** "Movimentar gaveta".
- **Quem conta vê o valor esperado?** Não: a contagem é às cegas.

## Surgidas durante a construção

### A conferir com o equipamento de verdade

- **Leitor:** manda Enter (ou Tab) no fim? Uma ou duas vezes? Está em teclado ABNT2 ou americano? Qual a velocidade
  entre as teclas? Teste no Bloco de Notas e depois na janela de pagamento aberta (não pode mudar nada).
- **Impressora:** imprime em escala 100% sem cortar a última linha? Colorida ou P&B (a faixa colorida da etiqueta
  some em P&B; o valor e o código continuam)? Conferir a régua de 100 mm da folha de teste.
- **Campo de data** em Configurações → Backup apareceu como mês/dia nos screenshots automáticos; é esperado que no
  Chrome em português apareça dia/mês. Conferir.
- **Computador lento:** medido com o processador 4 vezes mais lento (ver `notes/progress.md`, F2-M8). Falta medir no
  computador de verdade do bazar.

### A conferir no staging

- **Erro 1102** (processamento do plano gratuito): não apareceu nas medições (`notes/decisions.md`, "Staging"). O que ainda pode
  passar um pouco de 10 ms é o segundo envio de uma fila grande com o servidor frio. Ficar de olho no ensaio.
- **Três computadores de verdade** na mesma internet do bazar, um deles desligado no meio de uma venda.
- **A correção da abertura (F2-M12) ainda não está no staging.** Até publicar, o ensaio pode ver o aviso falso "Hoje é mesmo…"
  ao abrir o caixa com a internet funcionando: basta marcar a caixinha.
- **Medição de "finalizar" com o processador 4× mais lento** (`desempenho.spec.ts`) deu 248 ms numa rodada da suíte inteira
  (limite de 200). Repetida sozinha 5 vezes: 62 a 84 ms. Provável coincidência com uma sincronização. Se voltar a falhar, medir a
  mediana de algumas vendas em vez de uma só.

### Achados da revisão da Fase 2 que ficaram sem correção (de propósito)

- **Computador roubado, antes de ser retirado,** pode criar vendas falsas, cancelar vendas do dia aberto e fechar o dia. Não há
  limite de vendas por computador: um limite também barraria um dia bom. Solução: retirar na hora, pelo celular.
- **Qualquer pessoa na internet pode gastar a cota diária de pedidos** do plano gratuito. Os caixas continuam vendendo e
  enviam no dia seguinte. Se acontecer: domínio próprio com as regras de bloqueio da Cloudflare.
- **`pnpm admin:set-password` sem `--env`** (só o banco local) passa o resumo da senha na linha de comando. No staging e na
  produção ele vai pela entrada padrão.
- **Valores originais do fechamento:** quando chega uma venda atrasada, o resumo mostra os totais novos. Os do momento do
  fechamento ficam só no histórico interno do servidor.
- **Venda feita com a data do computador errada** fica na lista de problemas daquele computador. Não há botão para mudar a data
  dela: anote e faça a venda de novo.
- **Corrigir o fundo de troco** com o dia aberto não existe: use as observações do fechamento ou "Movimentar gaveta".
- **Avisos que cobrem o menu** por alguns segundos: ficam no alto para não cobrir o leitor nem os botões de valor.

### Achados da revisão da Fase 1 que ficaram sem correção (de propósito)

- **Código curto (até 7 caracteres) que não é do bazar, lido por leitor lento** (mais de 35 ms entre teclas) com uma
  janela aberta, não é reconhecido como leitura: nessa velocidade ele se confunde com uma pessoa digitando um valor.
  Etiquetas do bazar e códigos de produto (8 números ou mais, até cerca de 60 ms) estão protegidos. Solução se aparecer
  na prática: configurar o leitor para atraso 0.
- **Leitura na tela do PIN** digita os números do código no PIN (inofensivo: PIN errado).
- **Índice único `[sessionId+number]`** não foi criado; a proteção contra número de venda repetido é a transação
  mais a exclusividade do finalizar. Entraria numa versão 2 do schema.
- **"Dia" é o do fuso horário do navegador** (CSV por período, nomes de arquivo). Computador com fuso errado desloca
  as vendas perto da meia-noite.
- **Download cancelado ou bloqueado** pelo navegador não é detectável: o lembrete de backup é silenciado mesmo
  assim. A tela pede para conferir o arquivo na pasta Downloads.
- **Restaurar um backup antigo e criar faixas depois** pode reutilizar um código (`BZ0xx`) que existiu numa faixa
  criada depois daquele backup. Só importa se já houver etiquetas impressas com esse código.
- **CSV:** vendas canceladas saem com valor positivo e a coluna de situação "cancelada" (quem somar no Excel
  precisa filtrar).
- **`parseBRL('0.500')`** é lido como 500 (milhar), não como 0,50. Ninguém digita assim.
- **Enter com o foco num botão de forma de pagamento** finaliza (se o pagamento estiver completo) em vez de
  escolher a forma; a barra de espaço escolhe. Mantido: depois de clicar em "Débito" com o mouse, Enter finaliza.
- **Marcadores de 20–24 px** (caixas de seleção em Etiquetas): a área clicável é a linha inteira (44 px).
- **Texto de exemplo "0,00"** dos campos de valor ficou mais escuro por contraste; se alguém confundir com valor
  digitado, clarear de volta.
- **Com o lembrete de backup atrasado na tela**, a tela Etiquetas em 1024×768 volta a precisar de rolagem para ver
  a linha "4. Folha".
- **Teste do CSV por período** não fixa o fuso horário do processo de teste (usa o do Playwright, São Paulo).
