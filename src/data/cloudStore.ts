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
import { getAuthHeaders } from './authClient';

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
  const res = await fetch(`/api/store/bases/${encodeURIComponent(baseId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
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
  const res = await fetch(`/api/store/config/${encodeURIComponent(configId)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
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
    const res = await fetch('/api/store/snapshot', {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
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
    const es = new EventSource('/api/store/events', { withCredentials: true });

    es.onmessage = (event) => {
      if (!event.data) return;
      let msg: {
        type?: 'base' | 'config';
        id?: string;
        version?: number;
        updatedByEmail?: string;
      };
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'base' && msg.id && typeof msg.version === 'number') {
        const baseId = msg.id as CloudBaseId;
        const known = appliedBaseVersions.get(baseId) ?? 0;
        if (msg.version <= known) return;
        appliedBaseVersions.set(baseId, msg.version);

        void fetch(`/api/store/bases/${encodeURIComponent(baseId)}`, {
          method: 'GET',
          credentials: 'include',
          headers: getAuthHeaders(),
        })
          .then(async (r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const env = (await r.json()) as {
              data?: unknown;
              updatedByEmail?: string;
              version?: number;
            };
            if (typeof env.version === 'number') {
              appliedBaseVersions.set(baseId, env.version);
            }
            if (env.data !== undefined) {
              callbacks.onBasesChanged(
                { [baseId]: env.data } as CloudBaseUpdateMap,
                env.updatedByEmail || msg.updatedByEmail || '',
                baseId
              );
            }
          })
          .catch((err) => {
            appliedBaseVersions.set(baseId, known);
            callbacks.onError(err);
          });
      }

      if (msg.type === 'config' && msg.id && typeof msg.version === 'number') {
        const configId = msg.id as CloudConfigId;
        const known = appliedConfigVersions.get(configId) ?? 0;
        if (msg.version <= known) return;
        appliedConfigVersions.set(configId, msg.version);

        void fetch(`/api/store/config/${encodeURIComponent(configId)}`, {
          method: 'GET',
          credentials: 'include',
          headers: getAuthHeaders(),
        })
          .then(async (r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const env = (await r.json()) as {
              data?: unknown;
              updatedByEmail?: string;
              version?: number;
            };
            if (typeof env.version === 'number') {
              appliedConfigVersions.set(configId, env.version);
            }
            if (env.data !== undefined) {
              callbacks.onConfigsChanged(
                { [configId]: env.data } as CloudConfigUpdateMap,
                env.updatedByEmail || msg.updatedByEmail || '',
                configId
              );
            }
          })
          .catch((err) => {
            appliedConfigVersions.set(configId, known);
            callbacks.onError(err);
          });
      }
    };

    es.onerror = () => {
      // Browser EventSource reconnects automatically; do not flood console or flip offline permanently
    };

    return () => {
      es.close();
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
