import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { warmUp } from '../src/warmUp';

describe('warming up while the Worker loads', () => {
  it('goes through the whole validation with a sale the server would accept', () => {
    expect(warmUp(createApp())).toBe(true);
  });

  it('does not change how the routes answer', async () => {
    const app = createApp();
    warmUp(app);
    const env = { ENVIRONMENT: 'local' } as never;
    expect((await app.request('/api/health', {}, env)).status).toBe(200);
    expect((await app.request('/api/nothing', {}, env)).status).toBe(404);
  });
});
