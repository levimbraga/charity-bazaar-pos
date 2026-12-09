// `pnpm kit`: makes the PDFs of docs/kit-ensaio. It needs no server.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './kit',
  workers: 1,
  reporter: [['list']],
  use: { locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
});
