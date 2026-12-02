import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';
import type { ArchiveStats } from '@mayday/shared';
import type { Database } from '../db/database';
import { getArchiveVersion, loadPoints, loadStats } from '../repositories/archive';

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

export interface EncodedBody {
  etag: string;
  identity: Buffer;
  gzip: Buffer;
  brotli: Buffer;
}

interface Snapshot {
  version: string;
  points: EncodedBody;
  stats: ArchiveStats;
}

/**
 * Holds pre-serialised, pre-compressed copies of the archive-wide payloads. The
 * points payload is the largest response the API serves, so it is encoded once per
 * dataset version rather than on every request.
 */
export class ArchiveCache {
  private snapshot: Snapshot | null = null;
  private pending: Promise<Snapshot> | null = null;
  private checkedAt = 0;

  constructor(
    private readonly db: Database,
    private readonly revalidateMs = 30_000,
  ) {}

  async get(): Promise<Snapshot> {
    const now = Date.now();
    if (this.snapshot && now - this.checkedAt < this.revalidateMs) return this.snapshot;
    if (this.pending) return this.pending;

    this.pending = (async () => {
      const version = await getArchiveVersion(this.db);
      this.checkedAt = Date.now();
      if (this.snapshot?.version === version) return this.snapshot;
      const [points, stats] = await Promise.all([loadPoints(this.db, version), loadStats(this.db, version)]);
      this.snapshot = { version, points: await encode(JSON.stringify(points), version), stats };
      return this.snapshot;
    })();

    try {
      return await this.pending;
    } finally {
      this.pending = null;
    }
  }

  invalidate(): void {
    this.checkedAt = 0;
  }
}

async function encode(json: string, version: string): Promise<EncodedBody> {
  const identity = Buffer.from(json, 'utf8');
  const [gz, br] = await Promise.all([
    gzipAsync(identity, { level: 9 }),
    brotliAsync(identity, {
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 9,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: identity.length,
      },
    }),
  ]);
  return { etag: `"pts-${version}"`, identity, gzip: gz, brotli: br };
}
