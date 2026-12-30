import zlib from 'zlib';
import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { loadHistoryLog, sharedBases, sharedConfigs } from './schema.ts';

export interface StoredBaseEnvelope {
  id: string;
  version: number;
  updatedByEmail: string;
  updatedAt: string;
  data: unknown;
}

export interface StoredVersionRow {
  id: string;
  version: number;
  updatedByEmail: string;
  updatedAt: string;
}

function countRecords(data: unknown): number {
  if (!data || typeof data !== 'object') return 0;
  const obj = data as Record<string, unknown>;
  if (Array.isArray(obj.historicalRecords)) return obj.historicalRecords.length;
  if (Array.isArray(obj.records)) return obj.records.length;
  return 0;
}

function extractActiveCargaId(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (typeof obj.activeCargaId === 'string' && obj.activeCargaId) return obj.activeCargaId;
  if (typeof obj.cargaId === 'string' && obj.cargaId) return obj.cargaId;
  return null;
}

function compressPayload(data: unknown): string {
  const jsonBuf = Buffer.from(JSON.stringify(data), 'utf8');
  return zlib.gzipSync(jsonBuf, { level: 6 }).toString('base64');
}

function decompressPayload(gzB64: string): unknown {
  const gzBuf = Buffer.from(gzB64, 'base64');
  const rawBuf = zlib.gunzipSync(gzBuf, { maxOutputLength: 100 * 1024 * 1024 });
  return JSON.parse(rawBuf.toString('utf8'));
}

export async function getAllSharedSnapshot(): Promise<{
  bases: Record<string, unknown>;
  configs: Record<string, unknown>;
  versions: Record<string, number>;
  existingBaseIds: string[];
  lastUpdatedAtIso: string | null;
}> {
  try {
    const [baseRows, configRows] = await Promise.all([
      db.select().from(sharedBases),
      db.select().from(sharedConfigs),
    ]);

    const bases: Record<string, unknown> = {};
    const configs: Record<string, unknown> = {};
    const versions: Record<string, number> = {};
    const existingBaseIds: string[] = [];
    let latestIso: string | null = null;

    for (const row of baseRows) {
      const iso = row.updatedAt.toISOString();
      existingBaseIds.push(row.id);
      bases[row.id] = decompressPayload(row.payloadGzB64);
      versions[`base:${row.id}`] = Number(row.version);
      if (!latestIso || iso > latestIso) latestIso = iso;
    }

    for (const row of configRows) {
      const iso = row.updatedAt.toISOString();
      configs[row.id] = JSON.parse(row.payloadJson);
      versions[`config:${row.id}`] = Number(row.version);
      if (!latestIso || iso > latestIso) latestIso = iso;
    }

    return { bases, configs, versions, existingBaseIds, lastUpdatedAtIso: latestIso };
  } catch (error) {
    console.error('Database snapshot read failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getAllVersions(): Promise<{
  bases: StoredVersionRow[];
  configs: StoredVersionRow[];
}> {
  try {
    const [baseRows, configRows] = await Promise.all([
      db
        .select({
          id: sharedBases.id,
          version: sharedBases.version,
          updatedByEmail: sharedBases.updatedByEmail,
          updatedAt: sharedBases.updatedAt,
        })
        .from(sharedBases),
      db
        .select({
          id: sharedConfigs.id,
          version: sharedConfigs.version,
          updatedByEmail: sharedConfigs.updatedByEmail,
          updatedAt: sharedConfigs.updatedAt,
        })
        .from(sharedConfigs),
    ]);

    return {
      bases: baseRows.map((r) => ({
        id: r.id,
        version: Number(r.version),
        updatedByEmail: r.updatedByEmail,
        updatedAt: r.updatedAt.toISOString(),
      })),
      configs: configRows.map((r) => ({
        id: r.id,
        version: Number(r.version),
        updatedByEmail: r.updatedByEmail,
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
  } catch (error) {
    console.error('Database version read failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getSharedBase(baseId: string): Promise<StoredBaseEnvelope | null> {
  try {
    const rows = await db
      .select()
      .from(sharedBases)
      .where(eq(sharedBases.id, baseId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      version: Number(row.version),
      updatedByEmail: row.updatedByEmail,
      updatedAt: row.updatedAt.toISOString(),
      data: decompressPayload(row.payloadGzB64),
    };
  } catch (error) {
    console.error(`Database base read failed (${baseId}):`, error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveSharedBase(
  baseId: string,
  data: unknown,
  uid: string | null,
  email: string,
  action = 'upload'
): Promise<{ version: number; updatedAt: string; updatedByEmail: string }> {
  try {
    const existing = await db
      .select({ version: sharedBases.version })
      .from(sharedBases)
      .where(eq(sharedBases.id, baseId))
      .limit(1);

    const prevVersion = existing[0] ? Number(existing[0].version) : 0;
    const version = Math.max(prevVersion + 1, Date.now());
    const now = new Date();
    const recordCount = countRecords(data);
    const activeCargaId = extractActiveCargaId(data);
    const payloadGzB64 = compressPayload(data);

    await db
      .insert(sharedBases)
      .values({
        id: baseId,
        activeCargaId,
        version,
        recordCount,
        payloadGzB64,
        updatedByUid: uid,
        updatedByEmail: email,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: sharedBases.id,
        set: {
          activeCargaId,
          version,
          recordCount,
          payloadGzB64,
          updatedByUid: uid,
          updatedByEmail: email,
          updatedAt: now,
        },
      });

    await db.insert(loadHistoryLog).values({
      cargaId: activeCargaId || `${baseId}-${version}`,
      baseId,
      action,
      nombreArchivo: extractFileName(data),
      recordCount,
      userEmail: email,
      createdAt: now,
    });

    return {
      version,
      updatedAt: now.toISOString(),
      updatedByEmail: email,
    };
  } catch (error) {
    console.error(`Database base write failed (${baseId}):`, error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

function extractFileName(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (typeof obj.nombreArchivo === 'string' && obj.nombreArchivo) return obj.nombreArchivo;
  if (Array.isArray(obj.history) && obj.history[0] && typeof obj.history[0] === 'object') {
    const first = obj.history[0] as Record<string, unknown>;
    if (typeof first.nombreArchivo === 'string') return first.nombreArchivo;
  }
  return null;
}

export async function getSharedConfig(configId: string): Promise<StoredBaseEnvelope | null> {
  try {
    const rows = await db
      .select()
      .from(sharedConfigs)
      .where(eq(sharedConfigs.id, configId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      version: Number(row.version),
      updatedByEmail: row.updatedByEmail,
      updatedAt: row.updatedAt.toISOString(),
      data: JSON.parse(row.payloadJson),
    };
  } catch (error) {
    console.error(`Database config read failed (${configId}):`, error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveSharedConfig(
  configId: string,
  data: unknown,
  uid: string | null,
  email: string
): Promise<{ version: number; updatedAt: string; updatedByEmail: string }> {
  try {
    const existing = await db
      .select({ version: sharedConfigs.version })
      .from(sharedConfigs)
      .where(eq(sharedConfigs.id, configId))
      .limit(1);

    const prevVersion = existing[0] ? Number(existing[0].version) : 0;
    const version = Math.max(prevVersion + 1, Date.now());
    const now = new Date();
    const payloadJson = JSON.stringify(data);

    await db
      .insert(sharedConfigs)
      .values({
        id: configId,
        version,
        payloadJson,
        updatedByUid: uid,
        updatedByEmail: email,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: sharedConfigs.id,
        set: {
          version,
          payloadJson,
          updatedByUid: uid,
          updatedByEmail: email,
          updatedAt: now,
        },
      });

    return {
      version,
      updatedAt: now.toISOString(),
      updatedByEmail: email,
    };
  } catch (error) {
    console.error(`Database config write failed (${configId}):`, error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getRecentHistoryLog(limitCount = 50) {
  try {
    return await db
      .select()
      .from(loadHistoryLog)
      .orderBy(desc(loadHistoryLog.createdAt))
      .limit(limitCount);
  } catch (error) {
    console.error('Database history log read failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
