// Entry point of the Worker. Static files (the app itself) are served by
// Cloudflare before this code runs; only /api/* gets here (wrangler.jsonc).
import { createApp } from './app';
import { warmUp } from './warmUp';

const app = createApp();
warmUp(app);

export default { fetch: app.fetch };
