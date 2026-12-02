import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

export interface DownloadOptions {
  cacheDir?: string;
  userAgent: string;
  signal?: AbortSignal;
  maxAgeMs?: number;
  log?: { info(message: string): void };
  onProgress?: (received: number, total: number | null) => void;
}

/** Extracts the underlying reason from undici's generic "fetch failed" errors. */
export function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause as { code?: string; message?: string } | undefined;
  if (cause?.code) return `${cause.code}${cause.message ? ` (${cause.message})` : ''}`;
  return cause?.message ?? error.message;
}

export function defaultCacheDir(): string {
  return process.env.MAYDAY_CACHE_DIR ?? path.join(os.tmpdir(), 'mayday-cache');
}

/**
 * Downloads a file into the cache directory and returns its path. A cached copy younger
 * than `maxAgeMs` (one day by default) is reused so interrupted imports can be resumed
 * without fetching large archives again.
 */
export async function download(url: string, options: DownloadOptions): Promise<string> {
  const directory = options.cacheDir ?? defaultCacheDir();
  await mkdir(directory, { recursive: true });
  const name = new URL(url).searchParams.get('fileID')?.split(/[\\/]/).pop() ?? path.basename(new URL(url).pathname);
  const digest = createHash('sha1').update(url).digest('hex').slice(0, 10);
  const target = path.join(directory, `${digest}-${name || 'download'}`);
  const maxAge = options.maxAgeMs ?? 86_400_000;

  if (existsSync(target)) {
    const info = await stat(target);
    if (Date.now() - info.mtimeMs < maxAge && info.size > 0) {
      options.log?.info(`using cached ${name} (${(info.size / 1e6).toFixed(1)} MB)`);
      return target;
    }
  }

  const response = await fetch(url, {
    headers: { 'User-Agent': options.userAgent },
    redirect: 'follow',
    signal: options.signal,
  }).catch((error: unknown) => {
    throw new Error(`Could not reach ${new URL(url).host}: ${describeNetworkError(error)}`, { cause: error });
  });
  if (!response.ok || !response.body) throw new Error(`Download of ${url} failed with HTTP ${response.status}`);

  const total = Number(response.headers.get('content-length')) || null;
  let received = 0;
  let lastReport = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received - lastReport > 8_000_000) {
        lastReport = received;
        options.onProgress?.(received, total);
        options.log?.info(
          `downloading ${name}: ${(received / 1e6).toFixed(0)} MB${total ? ` of ${(total / 1e6).toFixed(0)} MB` : ''}`,
        );
      }
      callback(null, chunk);
    },
  });

  const partial = `${target}.partial`;
  try {
    await pipeline(Readable.fromWeb(response.body as WebReadableStream), meter, createWriteStream(partial));
    await rename(partial, target);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  options.onProgress?.(received, total);
  return target;
}
