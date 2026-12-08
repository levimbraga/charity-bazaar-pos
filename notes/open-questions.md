# Perguntas em aberto

## Para a coordenação do bazar

1. Quais são os valores padrão reais e o que define cada um?
2. Qual é o hardware do caixa: computador, sistema, Chrome, leitor, impressora (cor ou P&B) e internet?
3. Quantos caixas funcionam ao mesmo tempo?
4. Como a etiqueta vai presa na peça (adesivo, tag com cordinha) e quem etiqueta?
5. Existem descontos, promoções ou vendas especiais (colaboradores, famílias atendidas)?
6. Qual folha de etiqueta eles compram (marca e modelo)?
7. Quem faz o backup e onde guarda o arquivo?
8. Troca de operador no meio do dia: fecha o caixa e abre outro, ou só troca a pessoa? (Hoje o nome do operador é
   o de quem abriu.)
9. Existe retirada de dinheiro da gaveta durante o dia (sangria)? Hoje não há essa função: a diferença apareceria
   como "Faltou" no fechamento e teria de ir nas observações.
10. Como o Pix é cobrado (chave fixa num cartaz, QR da maquininha) e quem confere se caiu?
11. Há troca ou devolução de peça em outro dia? Hoje só existe cancelar a venda inteira, com o caixa ainda aberto.
12. No fechamento, quem conta deve ver antes o valor que o sistema espera? Hoje a tela mostra ("O sistema espera
    R$ X"), o que facilita mas permite copiar o número em vez de contar.
13. O caixa tem tela de toque ou só mouse e teclado? (Os textos dizem "Toque"; dá para trocar por "Clique".)
14. Tag da gráfica: a linha pontilhada vermelha da arte atual é onde a tag é cortada ou só o limite do que pode ser
    impresso? (O sistema trata como limite; nada importante passa dela.)
15. Os contatos da tag estão certos e atuais (WhatsApp, Facebook, Instagram)?
16. Quantas tags de cada valor pedir na primeira vez? (Sugestão: pedir uma de cada para testar antes do lote.)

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

### Achados dos revisores que ficaram sem correção (de propósito)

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
