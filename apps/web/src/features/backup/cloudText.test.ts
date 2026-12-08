import { describe, expect, it } from 'vitest';
import type { SyncInfo } from '../../hooks/useSync';
import { cloudText, isCloudActive } from './cloudText';

const now = Date.parse('2026-12-15T16:00:00.000Z');
const info = (changes: Partial<SyncInfo> = {}): SyncInfo => ({
  pending: 0,
  pendingSince: null,
  problems: [],
  lastSyncAt: '2026-12-15T15:59:00.000Z',
  blocked: null,
  ...changes,
});

describe('where the data is', () => {
  it('in the cloud, with the time of the last synchronisation', () => {
    const { safe, text } = cloudText(info(), now);
    expect(safe).toBe(true);
    expect(text).toMatch(
      /^Os dados estão guardados na nuvem \(última sincronização: 15\/12\/2026.*\)\.$/,
    );
  });

  it('partly here while something waits to be sent', () => {
    expect(cloudText(info({ pending: 1 }), now).text).toMatch(
      /^Falta enviar 1 venda ou anotação\./,
    );
    expect(cloudText(info({ pending: 3 }), now)).toMatchObject({
      safe: false,
      text: expect.stringMatching(/^Faltam enviar 3 vendas ou anotações\./) as string,
    });
  });

  it('only here after a week without the cloud, or when the computer was switched off', () => {
    const old = info({ lastSyncAt: '2026-12-08T15:00:00.000Z' });
    expect(isCloudActive(old, now)).toBe(false);
    expect(cloudText(old, now).text).toContain('não estão indo para a nuvem');
    expect(isCloudActive(info({ lastSyncAt: null }), now)).toBe(false);
    expect(cloudText(info({ lastSyncAt: null }), now).text).toContain('nunca sincronizou');
    expect(isCloudActive(info({ blocked: 'terminal_revoked' }), now)).toBe(false);
  });
});
