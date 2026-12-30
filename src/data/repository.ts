import {
  CotizadorDatabaseState,
  CotizadorLoadHistoryEntry,
  CotizadorRecord,
  DataSourceId,
  EquivalenceRule,
  ListaPreciosDatabaseState,
  LoadHistoryEntry,
  MarcasDatabaseState,
  OsfaDatabaseState,
  OsfaRecord,
  RentaMinimaRule,
  ResumenSaldosDatabaseState,
  SourceDatabaseState,
  TenderRecord,
  UserSession,
} from '../types';
import {
  DEFAULT_EQUIVALENCES,
  DEFAULT_RENTA_MINIMA,
  SEED_HISTORY,
  SEED_RECORDS,
} from './seedData';
import {
  idbGetMany,
  idbSet,
  idbSetMany,
  requestPersistentStorage,
} from './persistentStore';

const KEYS = {
  records: 'meta_comp_records_v1',
  equivalences: 'meta_comp_equivalences_v1',
  rentaMinima: 'meta_comp_renta_minima_v1',
  rentaMinimaRules: 'meta_comp_renta_minima_rules_v1',
  history: 'meta_comp_history_v1',
  session: 'meta_comp_session_v1',
  migrationMonteVerdeAdium: 'meta_comp_mig_monteverde_adium_v1',
  migrationLabNomencladorV2: 'meta_comp_mig_lab_nomenclador_v2',
  migrationOsfaMontpellierV3: 'meta_comp_mig_osfa_montpellier_v3',
  compartidaActiveCarga: 'meta_comp_active_carga_v1',
  compartidaHistorical: 'meta_comp_historical_records_v2',
  osfaHistorical: 'meta_comp_osfa_records_v1',
  osfaHistory: 'meta_comp_osfa_history_v1',
  osfaActiveCarga: 'meta_comp_osfa_active_carga_v1',
  osfaV2Historical: 'meta_comp_osfa_v2_records',
  osfaV2History: 'meta_comp_osfa_v2_history',
  osfaV2ActiveCarga: 'meta_comp_osfa_v2_active_carga',
  dadseHistorical: 'meta_comp_dadse_records_v1',
  dadseHistory: 'meta_comp_dadse_history_v1',
  dadseActiveCarga: 'meta_comp_dadse_active_carga_v1',
  marcasCatalog: 'meta_comp_marcas_catalog_v1',
  cotizadorHistorical: 'meta_comp_cotizador_v1_records',
  cotizadorHistory: 'meta_comp_cotizador_v1_history',
  cotizadorActiveCarga: 'meta_comp_cotizador_v1_active_carga',
  listaPreciosState: 'meta_comp_lista_precios_v1',
  resumenSaldosState: 'meta_comp_resumen_saldos_v1',
  idbPrimary: 'meta_comp_idb_primary_v1',
} as const;

export interface HydratedMetaState {
  sources: Record<DataSourceId, SourceDatabaseState>;
  osfaState: OsfaDatabaseState;
  marcasState: MarcasDatabaseState | null;
  cotizadorState: CotizadorDatabaseState;
  listaPreciosState: ListaPreciosDatabaseState;
  resumenSaldosState: ResumenSaldosDatabaseState;
  equivalences: EquivalenceRule[];
  rentaMinima: number;
  rentaMinimaRules: RentaMinimaRule[];
  persistedBackend: 'indexeddb' | 'localstorage';
}

const SOURCE_KEYS: Record<
  DataSourceId,
  { historical: string; history: string; activeCarga: string }
> = {
  compartida: {
    historical: KEYS.compartidaHistorical,
    history: KEYS.history,
    activeCarga: KEYS.compartidaActiveCarga,
  },
  osfa: {
    historical: KEYS.osfaHistorical,
    history: KEYS.osfaHistory,
    activeCarga: KEYS.osfaActiveCarga,
  },
  dadse: {
    historical: KEYS.dadseHistorical,
    history: KEYS.dadseHistory,
    activeCarga: KEYS.dadseActiveCarga,
  },
};

function safeReadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJSON<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function safeRemoveKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function markIdbPrimary(): void {
  safeWriteJSON(KEYS.idbPrimary, true);
}

function cleanHistorySnapshots(history: LoadHistoryEntry[]): LoadHistoryEntry[] {
  return history.map((entry) => ({
    ...entry,
    snapshot: undefined,
  }));
}

function resolveActiveCargaId(
  history: Array<{ cargaId?: string; id: string }>,
  activeCargaId: string | null | undefined
): string | null {
  return activeCargaId && history.some((h) => (h.cargaId || h.id) === activeCargaId)
    ? activeCargaId
    : history[0]?.cargaId || history[0]?.id || null;
}

function writeSourceToLocalMirror(
  source: DataSourceId,
  historical: TenderRecord[],
  cleanHistory: LoadHistoryEntry[],
  activeCargaId: string | null
): boolean {
  const sk = SOURCE_KEYS[source];
  // Avoid duplicating KEYS.records (was doubling localStorage usage and causing silent QuotaExceededError)
  const okHistorical = safeWriteJSON(sk.historical, historical);
  if (!okHistorical) {
    // Do NOT update history/activeCarga in localStorage to a pointer that references missing rows
    return false;
  }
  const okHistory = safeWriteJSON(sk.history, cleanHistory);
  const okCarga = safeWriteJSON(sk.activeCarga, activeCargaId);
  return okHistorical && okHistory && okCarga;
}

function writeOsfaToLocalMirror(
  historical: OsfaRecord[],
  cleanHistory: LoadHistoryEntry[],
  activeCargaId: string | null
): boolean {
  const okHistorical = safeWriteJSON(KEYS.osfaV2Historical, historical);
  if (!okHistorical) return false;
  const okHistory = safeWriteJSON(KEYS.osfaV2History, cleanHistory);
  const okCarga = safeWriteJSON(KEYS.osfaV2ActiveCarga, activeCargaId);
  return okHistorical && okHistory && okCarga;
}

function writeCotizadorToLocalMirror(
  historical: CotizadorRecord[],
  history: CotizadorLoadHistoryEntry[],
  activeCargaId: string | null
): boolean {
  const okHistorical = safeWriteJSON(KEYS.cotizadorHistorical, historical);
  if (!okHistorical) return false;
  const okHistory = safeWriteJSON(KEYS.cotizadorHistory, history);
  const okCarga = safeWriteJSON(KEYS.cotizadorActiveCarga, activeCargaId);
  return okHistorical && okHistory && okCarga;
}

function normalizeEquivalencesData(
  data: EquivalenceRule[] | null | undefined
): { rules: EquivalenceRule[]; needsSave: boolean } {
  const cleanKey = (s: string) =>
    s.replace(/^\*+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!data || !Array.isArray(data)) {
    return { rules: DEFAULT_EQUIVALENCES, needsSave: false };
  }
  const migratedV1 = safeReadJSON<boolean>(KEYS.migrationMonteVerdeAdium, false);
  const migratedV2 = safeReadJSON<boolean>(KEYS.migrationLabNomencladorV2, false);
  const migratedV3 = safeReadJSON<boolean>(KEYS.migrationOsfaMontpellierV3, false);
  if (migratedV1 && migratedV2 && migratedV3) {
    return { rules: data, needsSave: false };
  }
  const existingKeys = new Set(
    data.map(
      (r) =>
        `${r.tipo}::${
          r.tipo === 'laboratorio'
            ? cleanKey(r.valorOriginal)
            : r.valorOriginal.trim().replace(/\s+/g, ' ').toUpperCase()
        }`
    )
  );
  const additions = DEFAULT_EQUIVALENCES.filter((defRule) => {
    if (defRule.tipo !== 'laboratorio') return false;
    const key = `laboratorio::${cleanKey(defRule.valorOriginal)}`;
    return !existingKeys.has(key);
  });
  const next = additions.length > 0 ? [...data, ...additions] : data;
  return { rules: next, needsSave: additions.length > 0 };
}

function filterValidRentaRules(raw: unknown): RentaMinimaRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (r): r is RentaMinimaRule =>
      Boolean(r) &&
      typeof r.valor === 'number' &&
      Number.isFinite(r.valor) &&
      r.valor >= 0 &&
      r.valor <= 0.6 &&
      (r.source === 'compartida' || r.source === 'osfa' || r.source === 'dadse')
  );
}

export function generateCargaId(source: DataSourceId): string {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const prefix = source === 'compartida' ? 'COMP' : source.toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

export function generateCotizadorCargaId(): string {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `COT-${stamp}-${rand}`;
}

export function getActiveRecords(state: SourceDatabaseState): TenderRecord[] {
  if (!state.historicalRecords || state.historicalRecords.length === 0) return [];
  if (state.history.length === 0) return [];
  const activeEntry =
    state.history.find((h) => (h.cargaId || h.id) === state.activeCargaId) ??
    state.history[0];
  if (!activeEntry) return [];

  if (Array.isArray(activeEntry.rowIds)) {
    const idSet = new Set(activeEntry.rowIds);
    return state.historicalRecords.filter((r) => idSet.has(r.id));
  }
  if (Array.isArray(activeEntry.snapshot) && activeEntry.snapshot.length > 0) {
    return activeEntry.snapshot;
  }
  return state.historicalRecords;
}

export function getActiveHistoryEntry(state: SourceDatabaseState): LoadHistoryEntry | null {
  if (state.history.length === 0) return null;
  return (
    state.history.find((h) => (h.cargaId || h.id) === state.activeCargaId) ??
    state.history[0]
  );
}

export function getActiveOsfaRecords(state: OsfaDatabaseState): OsfaRecord[] {
  if (!state.historicalRecords || state.historicalRecords.length === 0) return [];
  if (state.history.length === 0) return [];
  const activeEntry =
    state.history.find((h) => (h.cargaId || h.id) === state.activeCargaId) ??
    state.history[0];
  if (!activeEntry) return [];
  if (Array.isArray(activeEntry.rowIds)) {
    const idSet = new Set(activeEntry.rowIds);
    return state.historicalRecords.filter((r) => idSet.has(r.id));
  }
  return state.historicalRecords;
}

export function getActiveOsfaHistoryEntry(state: OsfaDatabaseState): LoadHistoryEntry | null {
  if (state.history.length === 0) return null;
  return (
    state.history.find((h) => (h.cargaId || h.id) === state.activeCargaId) ??
    state.history[0]
  );
}

export function getActiveCotizadorRecords(state: CotizadorDatabaseState): CotizadorRecord[] {
  if (!state.historicalRecords || state.historicalRecords.length === 0) return [];
  if (state.history.length === 0) return [];
  const activeEntry =
    state.history.find((h) => (h.cargaId || h.id) === state.activeCargaId) ??
    state.history[0];
  if (!activeEntry) return [];
  if (Array.isArray(activeEntry.rowIds)) {
    const idSet = new Set(activeEntry.rowIds);
    return state.historicalRecords.filter((r) => idSet.has(r.id));
  }
  return state.historicalRecords.filter((r) => r.vigente);
}

export function getActiveCotizadorHistoryEntry(
  state: CotizadorDatabaseState
): CotizadorLoadHistoryEntry | null {
  if (state.history.length === 0) return null;
  return (
    state.history.find((h) => (h.cargaId || h.id) === state.activeCargaId) ??
    state.history[0]
  );
}

function buildSeedCompartidaState(): SourceDatabaseState {
  const cargaId = 'COMP-INICIAL';
  const tagged = SEED_RECORDS.map((r) => ({
    ...r,
    source: 'compartida' as const,
    cargaId,
  }));
  const hist: LoadHistoryEntry[] = SEED_HISTORY.map((h) => ({
    ...h,
    cargaId,
    source: 'compartida' as const,
    rowIds: tagged.map((r) => r.id),
  }));
  return {
    source: 'compartida',
    historicalRecords: tagged,
    activeCargaId: cargaId,
    history: hist,
  };
}

export const metaRepository = {
  isLocalOnly: true,

  loadSession(): UserSession | null {
    return safeReadJSON<UserSession | null>(KEYS.session, null);
  },

  saveSession(session: UserSession | null): void {
    if (!session) {
      try {
        localStorage.removeItem(KEYS.session);
      } catch {
        // ignore
      }
      return;
    }
    safeWriteJSON(KEYS.session, session);
  },

  loadSourceState(source: DataSourceId): SourceDatabaseState {
    const sk = SOURCE_KEYS[source];
    const historical = safeReadJSON<TenderRecord[] | null>(sk.historical, null);
    const history = safeReadJSON<LoadHistoryEntry[] | null>(sk.history, null);
    const activeCargaId = safeReadJSON<string | null>(sk.activeCarga, null);

    if (source === 'compartida') {
      if (historical && Array.isArray(historical) && historical.length > 0) {
        const safeHistory = Array.isArray(history) && history.length > 0 ? history : buildSeedCompartidaState().history;
        const resolvedCarga =
          activeCargaId && safeHistory.some((h) => (h.cargaId || h.id) === activeCargaId)
            ? activeCargaId
            : safeHistory[0]?.cargaId || safeHistory[0]?.id || null;
        return {
          source: 'compartida',
          historicalRecords: historical,
          activeCargaId: resolvedCarga,
          history: safeHistory,
        };
      }

      // Migrate legacy compartida keys if present without deleting anything
      const legacyRecords = safeReadJSON<TenderRecord[] | null>(KEYS.records, null);
      if (legacyRecords && Array.isArray(legacyRecords) && legacyRecords.length > 0) {
        const legacyHistory = safeReadJSON<LoadHistoryEntry[] | null>(KEYS.history, null);
        const defaultCarga = legacyHistory?.[0]?.cargaId || legacyHistory?.[0]?.id || 'COMP-MIGRADA';
        const tagged = legacyRecords.map((r) => ({
          ...r,
          source: 'compartida' as const,
          cargaId: r.cargaId || defaultCarga,
        }));
        const allMap = new Map<string, TenderRecord>();
        for (const r of tagged) allMap.set(r.id, r);
        const migratedHistory: LoadHistoryEntry[] = (
          legacyHistory && legacyHistory.length > 0 ? legacyHistory : SEED_HISTORY
        ).map((h, idx) => {
          const cid = h.cargaId || h.id || `${defaultCarga}-${idx}`;
          let rowIds: string[];
          if (Array.isArray(h.rowIds)) {
            rowIds = h.rowIds;
          } else if (Array.isArray(h.snapshot) && h.snapshot.length > 0) {
            rowIds = h.snapshot.map((sr) => {
              if (!allMap.has(sr.id)) {
                allMap.set(sr.id, { ...sr, source: 'compartida', cargaId: sr.cargaId || cid });
              }
              return sr.id;
            });
          } else {
            rowIds = tagged.map((r) => r.id);
          }
          return {
            ...h,
            cargaId: cid,
            source: 'compartida' as const,
            rowIds,
            snapshot: undefined,
          };
        });
        const migratedState: SourceDatabaseState = {
          source: 'compartida',
          historicalRecords: Array.from(allMap.values()),
          activeCargaId: migratedHistory[0]?.cargaId || null,
          history: migratedHistory,
        };
        this.saveSourceState(migratedState);
        return migratedState;
      }

      const seeded = buildSeedCompartidaState();
      // NEVER overwrite persistent storage with COMP-INICIAL on read; only explicit admin reset writes seed.
      return seeded;
    }

    // Isolated OSFA and DADSE bases start empty (zero fabricated rows)
    const safeHistorical = Array.isArray(historical) ? historical : [];
    const safeHistory = Array.isArray(history) ? history : [];
    const resolvedCarga = resolveActiveCargaId(safeHistory, activeCargaId);

    return {
      source,
      historicalRecords: safeHistorical,
      activeCargaId: resolvedCarga,
      history: safeHistory,
    };
  },

  saveSourceState(state: SourceDatabaseState): boolean {
    const sk = SOURCE_KEYS[state.source];
    // Strip heavy snapshot copies since rowIds + append-only historicalRecords preserve full history
    const cleanHistory = cleanHistorySnapshots(state.history);

    // Primary durable persistence: atomic IndexedDB transaction (no 5 MB quota limit)
    markIdbPrimary();
    void idbSetMany([
      [sk.historical, state.historicalRecords],
      [sk.history, cleanHistory],
      [sk.activeCarga, state.activeCargaId],
    ]);

    // Best-effort consistent localStorage mirror for small datasets only
    writeSourceToLocalMirror(
      state.source,
      state.historicalRecords,
      cleanHistory,
      state.activeCargaId
    );
    return true;
  },

  loadAllSources(): Record<DataSourceId, SourceDatabaseState> {
    return {
      compartida: this.loadSourceState('compartida'),
      osfa: this.loadSourceState('osfa'),
      dadse: this.loadSourceState('dadse'),
    };
  },

  loadEquivalences(): EquivalenceRule[] {
    const cleanKey = (s: string) => s.replace(/^\*+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
    const data = safeReadJSON<EquivalenceRule[] | null>(KEYS.equivalences, null);
    if (!data || !Array.isArray(data)) {
      safeWriteJSON(KEYS.migrationMonteVerdeAdium, true);
      safeWriteJSON(KEYS.migrationLabNomencladorV2, true);
      safeWriteJSON(KEYS.migrationOsfaMontpellierV3, true);
      return DEFAULT_EQUIVALENCES;
    }

    const migratedV1 = safeReadJSON<boolean>(KEYS.migrationMonteVerdeAdium, false);
    const migratedV2 = safeReadJSON<boolean>(KEYS.migrationLabNomencladorV2, false);
    const migratedV3 = safeReadJSON<boolean>(KEYS.migrationOsfaMontpellierV3, false);
    if (migratedV1 && migratedV2 && migratedV3) {
      return data;
    }

    const existingKeys = new Set(
      data.map((r) => `${r.tipo}::${r.tipo === 'laboratorio' ? cleanKey(r.valorOriginal) : r.valorOriginal.trim().replace(/\s+/g, ' ').toUpperCase()}`)
    );
    const additions = DEFAULT_EQUIVALENCES.filter((defRule) => {
      if (defRule.tipo !== 'laboratorio') return false;
      const key = `laboratorio::${cleanKey(defRule.valorOriginal)}`;
      return !existingKeys.has(key);
    });

    const next = additions.length > 0 ? [...data, ...additions] : data;
    if (additions.length > 0) {
      safeWriteJSON(KEYS.equivalences, next);
    }
    safeWriteJSON(KEYS.migrationMonteVerdeAdium, true);
    safeWriteJSON(KEYS.migrationLabNomencladorV2, true);
    safeWriteJSON(KEYS.migrationOsfaMontpellierV3, true);
    return next;
  },

  loadOsfaState(): OsfaDatabaseState {
    const historical = safeReadJSON<OsfaRecord[] | null>(KEYS.osfaV2Historical, null);
    const history = safeReadJSON<LoadHistoryEntry[] | null>(KEYS.osfaV2History, null);
    const activeCargaId = safeReadJSON<string | null>(KEYS.osfaV2ActiveCarga, null);
    const safeHistorical = Array.isArray(historical) ? historical : [];
    const safeHistory = Array.isArray(history) ? history : [];
    const resolvedCarga = resolveActiveCargaId(safeHistory, activeCargaId);
    return {
      historicalRecords: safeHistorical,
      activeCargaId: resolvedCarga,
      history: safeHistory,
    };
  },

  saveOsfaState(state: OsfaDatabaseState): boolean {
    const cleanHistory = cleanHistorySnapshots(state.history);
    markIdbPrimary();
    void idbSetMany([
      [KEYS.osfaV2Historical, state.historicalRecords],
      [KEYS.osfaV2History, cleanHistory],
      [KEYS.osfaV2ActiveCarga, state.activeCargaId],
    ]);
    writeOsfaToLocalMirror(state.historicalRecords, cleanHistory, state.activeCargaId);
    return true;
  },

  loadMarcasState(): MarcasDatabaseState | null {
    const raw = safeReadJSON<MarcasDatabaseState | null>(KEYS.marcasCatalog, null);
    if (!raw || !Array.isArray(raw.records)) return null;
    return raw;
  },

  saveMarcasState(state: MarcasDatabaseState): boolean {
    markIdbPrimary();
    void idbSet(KEYS.marcasCatalog, state);
    safeWriteJSON(KEYS.marcasCatalog, state);
    return true;
  },

  loadCotizadorState(): CotizadorDatabaseState {
    const historical = safeReadJSON<CotizadorRecord[] | null>(KEYS.cotizadorHistorical, null);
    const history = safeReadJSON<CotizadorLoadHistoryEntry[] | null>(KEYS.cotizadorHistory, null);
    const activeCargaId = safeReadJSON<string | null>(KEYS.cotizadorActiveCarga, null);
    const safeHistorical = Array.isArray(historical) ? historical : [];
    const safeHistory = Array.isArray(history) ? history : [];
    const resolvedCarga = resolveActiveCargaId(safeHistory, activeCargaId);
    return {
      historicalRecords: safeHistorical,
      activeCargaId: resolvedCarga,
      history: safeHistory,
    };
  },

  saveCotizadorState(state: CotizadorDatabaseState): boolean {
    markIdbPrimary();
    void idbSetMany([
      [KEYS.cotizadorHistorical, state.historicalRecords],
      [KEYS.cotizadorHistory, state.history],
      [KEYS.cotizadorActiveCarga, state.activeCargaId],
    ]);
    writeCotizadorToLocalMirror(state.historicalRecords, state.history, state.activeCargaId);
    return true;
  },

  loadListaPreciosState(): ListaPreciosDatabaseState {
    const raw = safeReadJSON<ListaPreciosDatabaseState | null>(KEYS.listaPreciosState, null);
    if (!raw || !Array.isArray(raw.records)) {
      return {
        records: [],
        sheets: [],
        ultimaActualizacion: null,
        usuario: null,
      };
    }
    return {
      records: raw.records,
      sheets: Array.isArray(raw.sheets) ? raw.sheets : [],
      ultimaActualizacion: raw.ultimaActualizacion ?? null,
      usuario: raw.usuario ?? null,
    };
  },

  saveListaPreciosState(state: ListaPreciosDatabaseState): boolean {
    markIdbPrimary();
    void idbSet(KEYS.listaPreciosState, state);
    safeWriteJSON(KEYS.listaPreciosState, state);
    return true;
  },

  loadResumenSaldosState(): ResumenSaldosDatabaseState {
    const raw = safeReadJSON<ResumenSaldosDatabaseState | null>(KEYS.resumenSaldosState, null);
    if (!raw || !Array.isArray(raw.records)) {
      return {
        records: [],
        nombreArchivo: null,
        fechaCarga: null,
        usuario: null,
        cargaId: null,
        hojaLeida: null,
      };
    }
    return {
      records: raw.records,
      nombreArchivo: raw.nombreArchivo ?? null,
      fechaCarga: raw.fechaCarga ?? null,
      usuario: raw.usuario ?? null,
      cargaId: raw.cargaId ?? null,
      hojaLeida: raw.hojaLeida ?? null,
    };
  },

  saveResumenSaldosState(state: ResumenSaldosDatabaseState): boolean {
    markIdbPrimary();
    void idbSet(KEYS.resumenSaldosState, state);
    safeWriteJSON(KEYS.resumenSaldosState, state);
    return true;
  },

  saveEquivalences(rules: EquivalenceRule[]): boolean {
    markIdbPrimary();
    void idbSet(KEYS.equivalences, rules);
    safeWriteJSON(KEYS.equivalences, rules);
    return true;
  },

  loadRentaMinima(): number {
    const raw = safeReadJSON<number | null>(KEYS.rentaMinima, null);
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 0.9) {
      return DEFAULT_RENTA_MINIMA;
    }
    return raw;
  },

  saveRentaMinima(value: number): boolean {
    markIdbPrimary();
    void idbSet(KEYS.rentaMinima, value);
    safeWriteJSON(KEYS.rentaMinima, value);
    return true;
  },

  loadRentaMinimaRules(): RentaMinimaRule[] {
    const raw = safeReadJSON<RentaMinimaRule[] | null>(KEYS.rentaMinimaRules, null);
    return filterValidRentaRules(raw);
  },

  saveRentaMinimaRules(rules: RentaMinimaRule[]): boolean {
    markIdbPrimary();
    void idbSet(KEYS.rentaMinimaRules, rules);
    safeWriteJSON(KEYS.rentaMinimaRules, rules);
    return true;
  },

  hasIdbPrimaryFlag(): boolean {
    return safeReadJSON<boolean>(KEYS.idbPrimary, false) === true;
  },

  async hydrateAll(): Promise<HydratedMetaState> {
    await requestPersistentStorage();

    const allKeys = [
      KEYS.compartidaHistorical,
      KEYS.history,
      KEYS.compartidaActiveCarga,
      KEYS.osfaHistorical,
      KEYS.osfaHistory,
      KEYS.osfaActiveCarga,
      KEYS.dadseHistorical,
      KEYS.dadseHistory,
      KEYS.dadseActiveCarga,
      KEYS.osfaV2Historical,
      KEYS.osfaV2History,
      KEYS.osfaV2ActiveCarga,
      KEYS.marcasCatalog,
      KEYS.cotizadorHistorical,
      KEYS.cotizadorHistory,
      KEYS.cotizadorActiveCarga,
      KEYS.listaPreciosState,
      KEYS.resumenSaldosState,
      KEYS.equivalences,
      KEYS.rentaMinima,
      KEYS.rentaMinimaRules,
    ];

    const idbData = await idbGetMany(allKeys);
    const hasAnyIdb = Object.keys(idbData).length > 0;
    const migrationsToPersist: Array<[string, unknown]> = [];

    const hydrateSource = (source: DataSourceId): SourceDatabaseState => {
      const sk = SOURCE_KEYS[source];
      const idbHist = idbData[sk.historical];
      const idbHistory = idbData[sk.history];
      const idbCarga = idbData[sk.activeCarga];

      if (Array.isArray(idbHist) && (source !== 'compartida' || idbHist.length > 0)) {
        const safeHistory = Array.isArray(idbHistory)
          ? (idbHistory as LoadHistoryEntry[])
          : [];
        const resolvedHistory =
          source === 'compartida' && safeHistory.length === 0
            ? buildSeedCompartidaState().history
            : safeHistory;
        const resolvedCarga = resolveActiveCargaId(
          resolvedHistory,
          typeof idbCarga === 'string' ? idbCarga : null
        );
        return {
          source,
          historicalRecords: idbHist as TenderRecord[],
          activeCargaId: resolvedCarga,
          history: resolvedHistory,
        };
      }

      // One-time seamless migration from localStorage if IndexedDB doesn't hold this source yet
      const localHist = safeReadJSON<TenderRecord[] | null>(sk.historical, null);
      if (Array.isArray(localHist) && localHist.length > 0) {
        const localState = this.loadSourceState(source);
        const cleanHistory = cleanHistorySnapshots(localState.history);
        migrationsToPersist.push(
          [sk.historical, localState.historicalRecords],
          [sk.history, cleanHistory],
          [sk.activeCarga, localState.activeCargaId]
        );
        return localState;
      }

      if (source === 'compartida') {
        const legacyRecords = safeReadJSON<TenderRecord[] | null>(KEYS.records, null);
        if (Array.isArray(legacyRecords) && legacyRecords.length > 0) {
          const migratedState = this.loadSourceState('compartida');
          const cleanHistory = cleanHistorySnapshots(migratedState.history);
          migrationsToPersist.push(
            [sk.historical, migratedState.historicalRecords],
            [sk.history, cleanHistory],
            [sk.activeCarga, migratedState.activeCargaId]
          );
          return migratedState;
        }
        // Only fall back to COMP-INICIAL in memory — never overwrite persistent storage automatically
        return buildSeedCompartidaState();
      }

      return {
        source,
        historicalRecords: [],
        activeCargaId: null,
        history: [],
      };
    };

    const compartida = hydrateSource('compartida');
    const osfaLegacy = hydrateSource('osfa');
    const dadse = hydrateSource('dadse');

    // Dedicated OSFA state (Adjudicados vs No Adjudicados)
    let osfaState: OsfaDatabaseState;
    if (Array.isArray(idbData[KEYS.osfaV2Historical])) {
      const safeHistory = Array.isArray(idbData[KEYS.osfaV2History])
        ? (idbData[KEYS.osfaV2History] as LoadHistoryEntry[])
        : [];
      const rawCarga = idbData[KEYS.osfaV2ActiveCarga];
      osfaState = {
        historicalRecords: idbData[KEYS.osfaV2Historical] as OsfaRecord[],
        activeCargaId: resolveActiveCargaId(
          safeHistory,
          typeof rawCarga === 'string' ? rawCarga : null
        ),
        history: safeHistory,
      };
    } else {
      const localOsfa = this.loadOsfaState();
      if (localOsfa.historicalRecords.length > 0 || localOsfa.history.length > 0) {
        migrationsToPersist.push(
          [KEYS.osfaV2Historical, localOsfa.historicalRecords],
          [KEYS.osfaV2History, cleanHistorySnapshots(localOsfa.history)],
          [KEYS.osfaV2ActiveCarga, localOsfa.activeCargaId]
        );
      }
      osfaState = localOsfa;
    }

    // Marcas catalog
    let marcasState: MarcasDatabaseState | null = null;
    const idbMarcas = idbData[KEYS.marcasCatalog] as MarcasDatabaseState | undefined;
    if (idbMarcas && Array.isArray(idbMarcas.records)) {
      marcasState = idbMarcas;
    } else {
      const localMarcas = this.loadMarcasState();
      if (localMarcas) {
        migrationsToPersist.push([KEYS.marcasCatalog, localMarcas]);
        marcasState = localMarcas;
      }
    }

    // Daily COTIZADOR state
    let cotizadorState: CotizadorDatabaseState;
    if (Array.isArray(idbData[KEYS.cotizadorHistorical])) {
      const safeHistory = Array.isArray(idbData[KEYS.cotizadorHistory])
        ? (idbData[KEYS.cotizadorHistory] as CotizadorLoadHistoryEntry[])
        : [];
      const rawCarga = idbData[KEYS.cotizadorActiveCarga];
      cotizadorState = {
        historicalRecords: idbData[KEYS.cotizadorHistorical] as CotizadorRecord[],
        activeCargaId: resolveActiveCargaId(
          safeHistory,
          typeof rawCarga === 'string' ? rawCarga : null
        ),
        history: safeHistory,
      };
    } else {
      const localCot = this.loadCotizadorState();
      if (localCot.historicalRecords.length > 0 || localCot.history.length > 0) {
        migrationsToPersist.push(
          [KEYS.cotizadorHistorical, localCot.historicalRecords],
          [KEYS.cotizadorHistory, localCot.history],
          [KEYS.cotizadorActiveCarga, localCot.activeCargaId]
        );
      }
      cotizadorState = localCot;
    }

    // Equivalences
    const rawIdbEq = idbData[KEYS.equivalences] as EquivalenceRule[] | undefined;
    let equivalences: EquivalenceRule[];
    if (Array.isArray(rawIdbEq)) {
      const norm = normalizeEquivalencesData(rawIdbEq);
      equivalences = norm.rules;
      if (norm.needsSave) {
        migrationsToPersist.push([KEYS.equivalences, norm.rules]);
        safeWriteJSON(KEYS.equivalences, norm.rules);
        safeWriteJSON(KEYS.migrationMonteVerdeAdium, true);
        safeWriteJSON(KEYS.migrationLabNomencladorV2, true);
        safeWriteJSON(KEYS.migrationOsfaMontpellierV3, true);
      }
    } else {
      const localEq = this.loadEquivalences();
      const rawLocalEq = safeReadJSON<EquivalenceRule[] | null>(KEYS.equivalences, null);
      if (Array.isArray(rawLocalEq)) {
        migrationsToPersist.push([KEYS.equivalences, localEq]);
      }
      equivalences = localEq;
    }

    // Renta mínima global
    const rawIdbRenta = idbData[KEYS.rentaMinima];
    let rentaMinima: number;
    if (
      typeof rawIdbRenta === 'number' &&
      Number.isFinite(rawIdbRenta) &&
      rawIdbRenta >= 0 &&
      rawIdbRenta <= 0.9
    ) {
      rentaMinima = rawIdbRenta;
    } else {
      const localRenta = safeReadJSON<number | null>(KEYS.rentaMinima, null);
      if (
        typeof localRenta === 'number' &&
        Number.isFinite(localRenta) &&
        localRenta >= 0 &&
        localRenta <= 0.9
      ) {
        rentaMinima = localRenta;
        migrationsToPersist.push([KEYS.rentaMinima, localRenta]);
      } else {
        rentaMinima = DEFAULT_RENTA_MINIMA;
      }
    }

    // Renta mínima rules
    const rawIdbRules = idbData[KEYS.rentaMinimaRules];
    let rentaMinimaRules: RentaMinimaRule[];
    if (Array.isArray(rawIdbRules)) {
      rentaMinimaRules = filterValidRentaRules(rawIdbRules);
    } else {
      const localRules = this.loadRentaMinimaRules();
      if (localRules.length > 0) {
        migrationsToPersist.push([KEYS.rentaMinimaRules, localRules]);
      }
      rentaMinimaRules = localRules;
    }

    // Lista de Precios histórica
    let listaPreciosState: ListaPreciosDatabaseState;
    const idbListaPrecios = idbData[KEYS.listaPreciosState] as ListaPreciosDatabaseState | undefined;
    if (idbListaPrecios && Array.isArray(idbListaPrecios.records)) {
      listaPreciosState = {
        records: idbListaPrecios.records,
        sheets: Array.isArray(idbListaPrecios.sheets) ? idbListaPrecios.sheets : [],
        ultimaActualizacion: idbListaPrecios.ultimaActualizacion ?? null,
        usuario: idbListaPrecios.usuario ?? null,
      };
    } else {
      const localLp = this.loadListaPreciosState();
      if (localLp.records.length > 0 || localLp.sheets.length > 0) {
        migrationsToPersist.push([KEYS.listaPreciosState, localLp]);
      }
      listaPreciosState = localLp;
    }

    // Resumen Saldos
    let resumenSaldosState: ResumenSaldosDatabaseState;
    const idbResumenSaldos = idbData[KEYS.resumenSaldosState] as ResumenSaldosDatabaseState | undefined;
    if (idbResumenSaldos && Array.isArray(idbResumenSaldos.records)) {
      resumenSaldosState = {
        records: idbResumenSaldos.records,
        nombreArchivo: idbResumenSaldos.nombreArchivo ?? null,
        fechaCarga: idbResumenSaldos.fechaCarga ?? null,
        usuario: idbResumenSaldos.usuario ?? null,
        cargaId: idbResumenSaldos.cargaId ?? null,
        hojaLeida: idbResumenSaldos.hojaLeida ?? null,
      };
    } else {
      const localRs = this.loadResumenSaldosState();
      if (localRs.records.length > 0) {
        migrationsToPersist.push([KEYS.resumenSaldosState, localRs]);
      }
      resumenSaldosState = localRs;
    }

    if (migrationsToPersist.length > 0) {
      markIdbPrimary();
      await idbSetMany(migrationsToPersist);
    }

    return {
      sources: {
        compartida,
        osfa: osfaLegacy,
        dadse,
      },
      osfaState,
      marcasState,
      cotizadorState,
      listaPreciosState,
      resumenSaldosState,
      equivalences,
      rentaMinima,
      rentaMinimaRules,
      persistedBackend: hasAnyIdb || migrationsToPersist.length > 0 ? 'indexeddb' : 'localstorage',
    };
  },

  resetCompartidaToSeed(): {
    compartida: SourceDatabaseState;
    equivalences: EquivalenceRule[];
    rentaMinima: number;
  } {
    const seeded = buildSeedCompartidaState();
    safeRemoveKey(KEYS.records);
    this.saveSourceState(seeded);
    this.saveEquivalences(DEFAULT_EQUIVALENCES);
    this.saveRentaMinima(DEFAULT_RENTA_MINIMA);
    return {
      compartida: seeded,
      equivalences: DEFAULT_EQUIVALENCES,
      rentaMinima: DEFAULT_RENTA_MINIMA,
    };
  },
};
