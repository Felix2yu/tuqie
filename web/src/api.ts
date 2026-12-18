import type { Naming } from './lib/cuts';
import { sanitizePrefix } from './lib/cuts';
import type { Analysis, Axis, Format } from './types';
import { ApiError as TransportApiError, createHttpClient } from './http-client';

// JSON 端点（/api/health、/api/analyze）统一走 sync 副本 http-client：
// 超时/调用方信号合并、先读 text 再容错 JSON、统一错误形状都在副本里。
// 本仓错误 envelope 只有 {"error": "..."}；非 JSON 失败沿用「请求失败（status）」。
// 注意：/api/slice 与 /api/export 返回图片/ZIP 二进制 Blob，标准客户端按文本读体会
// 损坏二进制，因此这两个端点仍使用下方专用的 send() + errorMessage()，这是刻意保留的运行时差异。
const httpClient = createHttpClient({
  resolveErrorMessage: (ctx) => {
    if (ctx.jsonOk && ctx.json && typeof ctx.json === 'object' && 'error' in ctx.json) {
      return String((ctx.json as { error: unknown }).error);
    }
    return `请求失败（${ctx.status}）`;
  }
});

// 把传输层错误转回本仓页面一直消费的普通 Error 文案：
// 断网（status=0/NETWORK）沿用旧 send() 的中文提示，其余使用 envelope/状态码文案。
function toLocalError(e: unknown): Error {
  if (e instanceof TransportApiError) {
    if (e.code === 'NETWORK') {
      return new Error('连不上服务器（设备离线了？），识别与导出都要靠它');
    }
    return new Error(e.message);
  }
  return e instanceof Error ? e : new Error(String(e));
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (body && typeof body.error === 'string') return body.error;
  } catch {
    /* not JSON */
  }
  return `请求失败（${res.status}）`;
}

/**
 * Everything that turns a picture into pieces happens on the server, so a request
 * that never arrived is not a hiccup to retry but the app unable to do the one
 * thing it is for — and the browser's own words for it ("Failed to fetch") say
 * neither of those.
 */
async function send(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch {
    throw new Error('连不上服务器（设备离线了？），识别与导出都要靠它');
  }
}

/**
 * The ceiling on one upload is the operator's to set, so the page asks the health
 * check — the one route a password leaves open — instead of naming a number the
 * bundle remembers. Null means no answer, which is what an installed copy running
 * offline looks like, and the honest response to that is to say nothing about size.
 */
export async function fetchMaxUpload(): Promise<number | null> {
  // 探针语义不变：任何失败（非 2xx、断网、坏 JSON）都安静地回 null，由界面决定不提大小。
  try {
    const body = await httpClient.request<{ maxUpload?: unknown }>('/api/health');
    return typeof body?.maxUpload === 'number' ? body.maxUpload : null;
  } catch {
    return null;
  }
}

export async function analyze(file: File): Promise<Analysis> {
  const form = new FormData();
  form.append('file', file);
  // Screenshots usually carry no capture date, so the file's own timestamp is sent
  // along as the fallback.
  if (file.lastModified > 0) form.append('lastModified', String(file.lastModified));
  try {
    return await httpClient.request<Analysis>('/api/analyze', {
      method: 'POST',
      body: form,
      // 旧 send() 没有客户端超时；服务端 Read/WriteTimeout 已放到 5/10 分钟并限制 35MB，
      // 这里不额外套默认 30s，避免大图/慢盘在本地实例上被前端误杀。
      timeoutMs: 0
    });
  } catch (e) {
    throw toLocalError(e);
  }
}

export function sliceUrl(
  id: string,
  axis: Axis,
  from: number,
  to: number,
  index: number,
  format: Format,
  quality: number
): string {
  const params = new URLSearchParams({
    id,
    axis,
    from: String(from),
    to: String(to),
    index: String(index),
    format,
    quality: String(quality)
  });
  return `/api/slice?${params.toString()}`;
}

export async function fetchSlice(
  id: string,
  axis: Axis,
  from: number,
  to: number,
  index: number,
  format: Format,
  quality: number
): Promise<Blob> {
  const res = await send(sliceUrl(id, axis, from, to, index, format, quality));
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.blob();
}

/**
 * How many files the archive the server actually wrote holds, read from its
 * end-of-central-directory record. The export streams, so a band that fails to
 * encode is left out and the response is still a 200; the count is what gives the
 * browser a way to notice. Null means the record is not there at all, which is a
 * truncated download.
 */
export async function zipCount(blob: Blob): Promise<number | null> {
  const tail = await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer();
  const view = new DataView(tail);
  for (let at = tail.byteLength - 22; at >= 0; at--) {
    if (view.getUint32(at, true) !== 0x06054b50) continue;
    return view.getUint16(at + 10, true);
  }
  return null;
}

export async function fetchZip(
  id: string,
  axis: Axis,
  cuts: number[],
  skip: number[],
  naming: Naming,
  format: Format,
  quality: number
): Promise<Blob> {
  const res = await send('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id,
      axis,
      cuts,
      skip,
      prefix: sanitizePrefix(naming.prefix),
      start: naming.start,
      format,
      quality
    })
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.blob();
}
