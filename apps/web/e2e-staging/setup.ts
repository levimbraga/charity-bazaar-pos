// Before anything is created: is this really staging, and is nobody using it?
import { TEST_NAME, cleanStaging } from '../../api/scripts/clean-staging.mjs';
import { Admin, STAGING, environmentOf, pictureOf } from './admin';

const RECENT_MS = 60 * 60 * 1000;

export default async function setup(): Promise<void> {
  const environment = await environmentOf(STAGING);
  if (environment !== 'staging') {
    throw new Error(`O endereço respondeu "${environment}", e este teste só roda no staging.`);
  }
  const admin = await Admin.login();
  try {
    let today = await admin.today();
    if (today.terminals.some((terminal) => terminal.name.startsWith(TEST_NAME))) {
      console.log('Sobrou coisa de um teste interrompido. Limpando antes de começar.');
      cleanStaging();
      today = await admin.today();
    }
    // The day is one for everybody: the test would mix with a rehearsal, and close it.
    if (today.today) {
      throw new Error('Já existe um dia de caixa de hoje no staging. O teste não mexeu em nada.');
    }
    const now = Date.parse(today.serverTime);
    const inUse = today.terminals.filter(
      ({ lastSeenAt }) => lastSeenAt !== null && now - Date.parse(lastSeenAt) < RECENT_MS,
    );
    if (inUse.length > 0) {
      const names = inUse.map((terminal) => terminal.name).join(', ');
      throw new Error(
        `Há computador usando o staging agora (${names}). O teste não mexeu em nada.`,
      );
    }
    // Kept in memory for the teardown, which runs in this same process.
    process.env.STAGING_PICTURE = await pictureOf(admin);
  } finally {
    await admin.logout();
  }
}
