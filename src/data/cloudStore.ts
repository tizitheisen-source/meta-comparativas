import {
  CotizadorDatabaseState,
  EquivalenceRule,
  ListaPreciosDatabaseState,
  MarcasDatabaseState,
  OsfaDatabaseState,
  RentaMinimaRule,
  ResumenSaldosDatabaseState,
  SourceDatabaseState,
} from '../types';
import { authFetch } from './authClient';

export type CloudBaseId =
  | 'compartida'
  | 'osfa'
  | 'osfaV2'
  | 'dadse'
  | 'cotizador'
  | 'marcas'
  | 'listaPrecios'
  | 'resumenSaldos';

export type CloudConfigId = 'equivalences' | 'rentaMinima' | 'rentaMinimaRules';

export interface CloudBaseUpdateMap {
  compartida?: SourceDatabaseState;
  osfa?: SourceDatabaseState;
  dadse?: SourceDatabaseState;
  osfaV2?: OsfaDatabaseState;
  cotizador?: CotizadorDatabaseState;
  marcas?: MarcasDatabaseState;
  listaPrecios?: ListaPreciosDatabaseState;
  resumenSaldos?: ResumenSaldosDatabaseState;
}

export interface CloudConfigUpdateMap {
  equivalences?: EquivalenceRule[];
  rentaMinima?: number;
  rentaMinimaRules?: RentaMinimaRule[];
}

export interface CloudSnapshotBundle {
  bases: CloudBaseUpdateMap;
  configs: CloudConfigUpdateMap;
  existingBaseIds: CloudBaseId[];
  lastUpdatedAtIso: string | null;
}

interface VersionEntry {
  id: string;
  version: number;
  updatedByEmail: string;
  updatedAt: string;
}

const appliedBaseVersions = new Map<CloudBaseId, number>();
const appliedConfigVersions = new Map<CloudConfigId, number>();
let writeChain: Promise<void> = Promise.resolve();

function enqueueWrite(task: () => Promise<void>): Promise<void> {
  const next = writeChain.then(task, task);
  writeChain = next.catch((err) => {
    console.error('[cloudStore] Error en escritura al servidor:', err);
  });
  return next;
}

async function putBase(baseId: CloudBaseId, data: unknown): Promise<void> {
  const res = await authFetch(`/api/store/bases/${encodeURIComponent(baseId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ data }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    version?: number;
  };
  if (!res.ok) {
    throw new Error(payload.error || `Error guardando ${baseId} en el servidor.`);
  }
  if (typeof payload.version === 'number') {
    appliedBaseVersions.set(baseId, payload.version);
  }
}

async function putConfig(configId: CloudConfigId, data: unknown): Promise<void> {
  const res = await authFetch(`/api/store/config/${encodeURIComponent(configId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ data }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    version?: number;
  };
  if (!res.ok) {
    throw new Error(payload.error || `Error guardando ${configId} en el servidor.`);
  }
  if (typeof payload.version === 'number') {
    appliedConfigVersions.set(configId, payload.version);
  }
}

export const cloudStore = {
  resetMemoryState(): void {
    appliedBaseVersions.clear();
    appliedConfigVersions.clear();
  },

  async fetchAllCloud(): Promise<CloudSnapshotBundle> {
    const res = await authFetch('/api/store/snapshot', {
      method: 'GET',
    });
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(payload.error || 'No se pudo leer la base compartida del servidor.');
    }

    const data = (await res.json()) as {
      bases?: CloudBaseUpdateMap;
      configs?: CloudConfigUpdateMap;
      versions?: Record<string, number>;
      existingBaseIds?: CloudBaseId[];
      lastUpdatedAtIso?: string | null;
    };

    const versions = data.versions || {};
    for (const [k, v] of Object.entries(versions)) {
      if (k.startsWith('base:') && typeof v === 'number') {
        appliedBaseVersions.set(k.slice(5) as CloudBaseId, v);
      } else if (k.startsWith('config:') && typeof v === 'number') {
        appliedConfigVersions.set(k.slice(7) as CloudConfigId, v);
      }
    }

    return {
      bases: data.bases || {},
      configs: data.configs || {},
      existingBaseIds: data.existingBaseIds || [],
      lastUpdatedAtIso: data.lastUpdatedAtIso ?? null,
    };
  },

  subscribeToUpdates(callbacks: {
    onBasesChanged: (updates: CloudBaseUpdateMap, updatedByEmail: string, baseId: CloudBaseId) => void;
    onConfigsChanged: (updates: CloudConfigUpdateMap, updatedByEmail: string, configId: CloudConfigId) => void;
    onError: (err: unknown) => void;
  }): () => void {
    let active = true;
    let checking = false;

    const checkVersions = async () => {
      if (!active || checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const res = await authFetch('/api/store/versions', { method: 'GET' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          bases?: VersionEntry[];
          configs?: VersionEntry[];
        };

        for (const item of data.bases || []) {
          if (!active) return;
          const baseId = item.id as CloudBaseId;
          const known = appliedBaseVersions.get(baseId) ?? 0;
          if (item.version <= known) continue;
          appliedBaseVersions.set(baseId, item.version);

          try {
            const r = await authFetch(`/api/store/bases/${encodeURIComponent(baseId)}`, {
              method: 'GET',
            });
            if (!r.ok) {
              appliedBaseVersions.set(baseId, known);
              continue;
            }
            const env = (await r.json()) as {
              data?: unknown;
              updatedByEmail?: string;
              version?: number;
            };
            if (typeof env.version === 'number') {
              appliedBaseVersions.set(baseId, env.version);
            }
            if (active && env.data !== undefined) {
              callbacks.onBasesChanged(
                { [baseId]: env.data } as CloudBaseUpdateMap,
                env.updatedByEmail || item.updatedByEmail || '',
                baseId
              );
            }
          } catch (err) {
            appliedBaseVersions.set(baseId, known);
            if (active) callbacks.onError(err);
          }
        }

        for (const item of data.configs || []) {
          if (!active) return;
          const configId = item.id as CloudConfigId;
          const known = appliedConfigVersions.get(configId) ?? 0;
          if (item.version <= known) continue;
          appliedConfigVersions.set(configId, item.version);

          try {
            const r = await authFetch(`/api/store/config/${encodeURIComponent(configId)}`, {
              method: 'GET',
            });
            if (!r.ok) {
              appliedConfigVersions.set(configId, known);
              continue;
            }
            const env = (await r.json()) as {
              data?: unknown;
              updatedByEmail?: string;
              version?: number;
            };
            if (typeof env.version === 'number') {
              appliedConfigVersions.set(configId, env.version);
            }
            if (active && env.data !== undefined) {
              callbacks.onConfigsChanged(
                { [configId]: env.data } as CloudConfigUpdateMap,
                env.updatedByEmail || item.updatedByEmail || '',
                configId
              );
            }
          } catch (err) {
            appliedConfigVersions.set(configId, known);
            if (active) callbacks.onError(err);
          }
        }
      } catch {
        // Silent transient network skip; next check or focus event will retry
      } finally {
        checking = false;
      }
    };

    const onFocusOrVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkVersions();
      }
    };

    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);
    const intervalId = window.setInterval(() => {
      void checkVersions();
    }, 20000);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      window.clearInterval(intervalId);
    };
  },

  saveSourceState(state: SourceDatabaseState): Promise<void> {
    return enqueueWrite(() => putBase(state.source, state));
  },

  saveOsfaState(state: OsfaDatabaseState): Promise<void> {
    return enqueueWrite(() => putBase('osfaV2', state));
  },

  saveCotizadorState(state: CotizadorDatabaseState): Promise<void> {
    return enqueueWrite(() => putBase('cotizador', state));
  },

  saveMarcasState(state: MarcasDatabaseState): Promise<void> {
    return enqueueWrite(() => putBase('marcas', state));
  },

  saveListaPreciosState(state: ListaPreciosDatabaseState): Promise<void> {
    return enqueueWrite(() => putBase('listaPrecios', state));
  },

  saveResumenSaldosState(state: ResumenSaldosDatabaseState): Promise<void> {
    return enqueueWrite(() => putBase('resumenSaldos', state));
  },

  saveEquivalences(rules: EquivalenceRule[]): Promise<void> {
    return enqueueWrite(() => putConfig('equivalences', rules));
  },

  saveRentaMinima(value: number): Promise<void> {
    return enqueueWrite(() => putConfig('rentaMinima', value));
  },

  saveRentaMinimaRules(rules: RentaMinimaRule[]): Promise<void> {
    return enqueueWrite(() => putConfig('rentaMinimaRules', rules));
  },

  waitForPendingWrites(): Promise<void> {
    return writeChain;
  },
};
