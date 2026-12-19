/**
 * AIエージェント用APIのリクエスト本文を、バイト数の上限付きで JSON として読む。
 *
 * scripts/tests から直接読み込むため、`@/` エイリアスを使わない。
 * Content-Length は送り手が偽れるので、ヘッダーで先に断るだけにし、実際に読んだバイト数でも数える。
 */

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 413; error: 'payload_too_large' }
  | { ok: false; status: 400; error: 'invalid_json' };

const TOO_LARGE = { ok: false, status: 413, error: 'payload_too_large' } as const;
const INVALID_JSON = { ok: false, status: 400, error: 'invalid_json' } as const;

export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<JsonBodyResult> {
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null && /^[0-9]+$/.test(contentLength) && Number(contentLength) > maxBytes) {
    return TOO_LARGE;
  }

  if (!request.body) {
    return INVALID_JSON;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return TOO_LARGE;
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return INVALID_JSON;
  }

  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return INVALID_JSON;
  }
}
