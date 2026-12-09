import { parseWith, type Parsed } from '@charity-bazaar-pos/domain/schemas';
import type { Context } from 'hono';
import type { GenericSchema, InferOutput } from 'valibot';
import type { AppEnv } from './env';

export type Ctx = Context<AppEnv>;

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503;

/** Every error of the API has this shape: a stable code and, sometimes, a detail for the log. */
export function fail(c: Ctx, status: ErrorStatus, error: string, extra: object = {}): Response {
  return c.json({ error, ...extra }, status);
}

/** Bodies other than a push are tiny; anything bigger is refused before parsing. */
export const SMALL_BODY_BYTES = 16 * 1024;

/** The body as text, or null past the limit. It stops reading there: the size announced may be a lie. */
async function readText(request: Request, maxBytes: number): Promise<string | null> {
  if (request.body === null) return '';
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readJson(
  c: Ctx,
  maxBytes = SMALL_BODY_BYTES,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(c.req.header('Content-Length') ?? '0');
  if (declared > maxBytes) return { ok: false, response: fail(c, 413, 'too_large') };
  const text = await readText(c.req.raw, maxBytes);
  if (text === null) return { ok: false, response: fail(c, 413, 'too_large') };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: fail(c, 400, 'invalid_json') };
  }
}

export async function readBody<TSchema extends GenericSchema>(
  c: Ctx,
  schema: TSchema,
): Promise<{ ok: true; value: InferOutput<TSchema> } | { ok: false; response: Response }> {
  const json = await readJson(c);
  if (!json.ok) return json;
  const parsed: Parsed<InferOutput<TSchema>> = parseWith(schema, json.value);
  if (!parsed.ok)
    return { ok: false, response: fail(c, 400, 'invalid', { detail: parsed.detail }) };
  return { ok: true, value: parsed.value };
}

export function clientIp(c: Ctx): string {
  return c.req.header('CF-Connecting-IP') ?? 'unknown';
}
