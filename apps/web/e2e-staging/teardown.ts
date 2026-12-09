// Passed or failed, staging goes back to what it was, and that is checked.
import { cleanStaging } from '../../api/scripts/clean-staging.mjs';
import { Admin, pictureOf } from './admin';

export default async function teardown(): Promise<void> {
  const before = process.env.STAGING_PICTURE;
  // The setup stopped: nothing was created.
  if (before === undefined) return;
  cleanStaging();
  const admin = await Admin.login();
  try {
    const after = await pictureOf(admin);
    if (after !== before) {
      throw new Error(`O staging não voltou ao que era.\nAntes:  ${before}\nDepois: ${after}`);
    }
    const { tiers, computers, days } = JSON.parse(after) as Record<string, unknown[]>;
    console.log(
      `\nStaging limpo: ${tiers?.length} faixas, ${computers?.length} computadores, ${days?.length} dias abertos ou de hoje.`,
    );
  } finally {
    await admin.logout();
  }
}
