#!/usr/bin/env node
// Copies the screenshots shown in the README from the full set that `pnpm screenshots`
// writes to docs/screenshots/todas/ (ignored by git) to docs/screenshots/ (versioned).
// Every screenshot comes from the local test database, with fictitious data.
import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots');
const ALL = path.join(DOCS, 'todas');

/** README name -> screenshot of the full set. */
export const README_SCREENSHOTS = {
  '01-register-sale.png': '1366x768/06-venda-em-andamento.png',
  '02-change.png': '1366x768/11-venda-registrada.png',
  '03-split-payment.png': '1366x768/10-pagamento-dividido-troco.png',
  '04-scan-warning-window-open.png': '1366x768/13-leitura-com-janela-aberta.png',
  '05-closing-1-computers.png': '1366x768/27-fechar-1-computadores.png',
  '06-closing-2-cash.png': '1366x768/28-fechar-2-dinheiro.png',
  '07-closing-3-card-and-pix.png': '1366x768/29-fechar-3-maquininha-e-pix.png',
  '08-closing-4-check.png': '1366x768/30-fechar-4-conferencia-diferenca.png',
  '09-day-summary.png': '1366x768/35-resumo-do-dia.png',
  '10-panel-today-mobile.png': 'painel-390x844/03-hoje.png',
  '11-panel-month-mobile.png': 'painel-390x844/05-mes.png',
  '12-monthly-report.png': 'painel-1366x768/05-mes.png',
  '13-tag-art.png': '1366x768/45b-arte-para-a-grafica.png',
  '14-pairing.png': '1366x768/01-ligar-o-computador.png',
  '15-sync-indicator.png': '1366x768/41b-vendas-sem-enviar.png',
  '16-something-went-wrong.png': '1366x768/17b-ajuda-algo-deu-errado.png',
};

const missing = Object.values(README_SCREENSHOTS).filter(
  (from) => !existsSync(path.join(ALL, from)),
);
if (missing.length > 0) {
  console.error(`Missing in docs/screenshots/todas/ (run pnpm screenshots): ${missing.join(', ')}`);
  process.exit(1);
}
for (const [to, from] of Object.entries(README_SCREENSHOTS)) {
  copyFileSync(path.join(ALL, from), path.join(DOCS, to));
}
console.log(
  `${Object.keys(README_SCREENSHOTS).length} README screenshots copied to docs/screenshots/.`,
);
