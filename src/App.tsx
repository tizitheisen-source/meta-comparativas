import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  CheckSquare,
  ClipboardList,
  Database,
  FileBarChart2,
  FilePlus2,
  FlaskConical,
  LogOut,
  Menu,
  Package,
  Settings,
  Sparkles,
  Table2,
  Tags,
  Upload,
  X,
} from 'lucide-react';
import {
  generateCargaId,
  generateCotizadorCargaId,
  getActiveCotizadorHistoryEntry,
  getActiveCotizadorRecords,
  getActiveOsfaRecords,
  getActiveRecords,
  metaRepository,
} from './data/repository';
import { CloudBaseId, cloudStore } from './data/cloudStore';
import { fetchCurrentSession, logoutSession } from './data/authClient';
import {
  AppView,
  CotizadorDatabaseState,
  CotizadorImportPreview,
  CotizadorLoadHistoryEntry,
  CotizadorRecord,
  DATA_SOURCE_LABELS,
  DataSourceId,
  EnrichedTenderRecord,
  EquivalenceRule,
  FilterState,
  ImportPreview,
  ListaPreciosDatabaseState,
  LoadHistoryEntry,
  MarcasDatabaseState,
  OsfaDatabaseState,
  OsfaImportPreview,
  OsfaRecord,
  RentaMinimaRule,
  ResumenSaldoRecord,
  ResumenSaldosDatabaseState,
  SOURCE_FILTER_LABELS,
  SourceDatabaseState,
  SourceFilterId,
  TenderRecord,
  UserSession,
} from './types';
import {
  applyEquivalence,
  buildProductLaboratoriosList,
  buildUniqueClientsList,
  buildUniqueGanadoresList,
  computeDashboardMetrics,
  enrichRecords,
  filterRecords,
  MIN_ANALYSIS_YEAR,
  normalizeTextKey,
  resolveDefaultRentaMinima,
  resolveLab1,
} from './utils/calculations';
import { formatDateAR, formatDateTimeAR, formatNumberAR, formatPercentAR } from './utils/format';
import { AdminView } from './components/AdminView';
import { AiExtractedSavePayload, AiUploadModal } from './components/AiUploadModal';
import { ComparativasView } from './components/ComparativasView';
import { ControlVerificationView } from './components/ControlVerificationView';
import { CotizadorUploadModal } from './components/CotizadorUploadModal';
import { CotizadorView } from './components/CotizadorView';
import { DashboardView } from './components/DashboardView';
import { EditRowModal } from './components/EditRowModal';
import { ExecutiveReportView } from './components/ExecutiveReportView';
import { FilterBar } from './components/FilterBar';
import { LabRequestView } from './components/LabRequestView';
import { ListaPreciosView } from './components/ListaPreciosView';
import { LoginScreen } from './components/LoginScreen';
import { ManualEntryModal, ManualSavePayload } from './components/ManualEntryModal';
import { MetaLogo } from './components/MetaLogo';
import { OsfaView } from './components/OsfaView';
import { ResumenSaldosView } from './components/ResumenSaldosView';
import { computeStockTrafficLight } from './utils/stockExcel';
import { QualityReviewView } from './components/QualityReviewView';
import { UpdateBaseModal } from './components/UpdateBaseModal';

const INITIAL_FILTERS: FilterState = {
  cliente: '',
  busqueda: '',
  laboratorio: '',
  ganador: '',
  lab1: '',
  anio: 'TODOS',
  meses: [],
  resultado: 'TODOS',
};

const SOURCE_ORDER: DataSourceId[] = ['compartida', 'osfa', 'dadse'];
const SOURCE_FILTER_ORDER: SourceFilterId[] = ['compartida', 'osfa', 'dadse', 'todas'];

export default function App() {
  const [session, setSession] = useState<UserSession | null>(() => metaRepository.loadSession());
  const [sources, setSources] = useState<Record<DataSourceId, SourceDatabaseState>>(() =>
    metaRepository.loadAllSources()
  );
  const [osfaState, setOsfaState] = useState<OsfaDatabaseState>(() =>
    metaRepository.loadOsfaState()
  );
  const [marcasState, setMarcasState] = useState<MarcasDatabaseState | null>(() =>
    metaRepository.loadMarcasState()
  );
  const [cotizadorState, setCotizadorState] = useState<CotizadorDatabaseState>(() =>
    metaRepository.loadCotizadorState()
  );
  const [listaPreciosState, setListaPreciosState] = useState<ListaPreciosDatabaseState>(() =>
    metaRepository.loadListaPreciosState()
  );
  const [resumenSaldosState, setResumenSaldosState] = useState<ResumenSaldosDatabaseState>(() =>
    metaRepository.loadResumenSaldosState()
  );
  const [saldosTrafficFilter, setSaldosTrafficFilter] = useState<
    'TODOS' | 'CRITICO' | 'ALERTA' | 'NORMAL'
  >('TODOS');
  const [activeSource, setActiveSource] = useState<SourceFilterId>('compartida');
  const [equivalences, setEquivalences] = useState<EquivalenceRule[]>(() =>
    metaRepository.loadEquivalences()
  );
  const [rentaMinima, setRentaMinima] = useState<number>(() => metaRepository.loadRentaMinima());
  const [rentaMinimaRules, setRentaMinimaRules] = useState<RentaMinimaRule[]>(() =>
    metaRepository.loadRentaMinimaRules()
  );
  // Session-only temporary override inside Dashboard (NEVER alters Informe Ejecutivo or Pedido a laboratorio)
  const [dashboardRentaOverride, setDashboardRentaOverride] = useState<number | null>(null);

  const [view, setView] = useState<AppView>('comparativas');
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [qaClienteFilter, setQaClienteFilter] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [modalSource, setModalSource] = useState<DataSourceId | null>(null);
  const [cotizadorModalOpen, setCotizadorModalOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<EnrichedTenderRecord | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [cloudOffline, setCloudOffline] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [pendingMigrationBases, setPendingMigrationBases] = useState<CloudBaseId[]>([]);
  const [migratingToCloud, setMigratingToCloud] = useState(false);

  const reportCloudError = (contextLabel: string, err: unknown) => {
    console.error(`[CloudSync] Error en ${contextLabel}:`, err);
    setCloudOffline(true);
    showToast(
      `No se pudo sincronizar ${contextLabel} con el servidor compartido. Se conserva copia local temporal.`
    );
  };

  // Verify active role session on load
  useEffect(() => {
    let active = true;
    fetchCurrentSession()
      .then((serverSession) => {
        if (!active) return;
        if (serverSession) {
          metaRepository.saveSession(serverSession);
          setSession(serverSession);
        } else {
          cloudStore.resetMemoryState();
          metaRepository.saveSession(null);
          setSession(null);
          setPendingMigrationBases([]);
          setCloudOffline(false);
        }
      })
      .catch(() => {
        if (!active) return;
        cloudStore.resetMemoryState();
        metaRepository.saveSession(null);
        setSession(null);
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  // Server-first hydration: always read Vigente versions from shared server store; IndexedDB only as temporary fallback
  useEffect(() => {
    if (!authReady) return;
    if (!session) {
      setIsHydrated(true);
      return;
    }

    let cancelled = false;
    setIsHydrated(false);
    setCloudSyncing(true);

    const runHydration = async () => {
      const localHydrated = await metaRepository.hydrateAll();
      if (cancelled) return;

      try {
        const cloud = await cloudStore.fetchAllCloud();
        if (cancelled) return;
        setCloudOffline(false);

        const nextSources: Record<DataSourceId, SourceDatabaseState> = {
          compartida: cloud.bases.compartida ?? localHydrated.sources.compartida,
          osfa: cloud.bases.osfa ?? localHydrated.sources.osfa,
          dadse: cloud.bases.dadse ?? localHydrated.sources.dadse,
        };
        const nextOsfa = cloud.bases.osfaV2 ?? localHydrated.osfaState;
        const nextMarcas = cloud.bases.marcas ?? localHydrated.marcasState;
        const nextCotizador = cloud.bases.cotizador ?? localHydrated.cotizadorState;
        const nextListaPrecios = cloud.bases.listaPrecios ?? localHydrated.listaPreciosState;
        const nextResumenSaldos = cloud.bases.resumenSaldos ?? localHydrated.resumenSaldosState;
        const nextEquivalences = cloud.configs.equivalences ?? localHydrated.equivalences;
        const nextRentaMinima = cloud.configs.rentaMinima ?? localHydrated.rentaMinima;
        const nextRentaMinimaRules =
          cloud.configs.rentaMinimaRules ?? localHydrated.rentaMinimaRules;

        // Refresh local IndexedDB offline cache from authoritative cloud snapshot
        if (cloud.bases.compartida) metaRepository.saveSourceState(cloud.bases.compartida);
        if (cloud.bases.osfa) metaRepository.saveSourceState(cloud.bases.osfa);
        if (cloud.bases.dadse) metaRepository.saveSourceState(cloud.bases.dadse);
        if (cloud.bases.osfaV2) metaRepository.saveOsfaState(cloud.bases.osfaV2);
        if (cloud.bases.marcas) metaRepository.saveMarcasState(cloud.bases.marcas);
        if (cloud.bases.cotizador) metaRepository.saveCotizadorState(cloud.bases.cotizador);
        if (cloud.bases.listaPrecios)
          metaRepository.saveListaPreciosState(cloud.bases.listaPrecios);
        if (cloud.bases.resumenSaldos)
          metaRepository.saveResumenSaldosState(cloud.bases.resumenSaldos);
        if (cloud.configs.equivalences) metaRepository.saveEquivalences(cloud.configs.equivalences);
        if (cloud.configs.rentaMinima !== undefined)
          metaRepository.saveRentaMinima(cloud.configs.rentaMinima);
        if (cloud.configs.rentaMinimaRules)
          metaRepository.saveRentaMinimaRules(cloud.configs.rentaMinimaRules);

        setSources(nextSources);
        setOsfaState(nextOsfa);
        setMarcasState(nextMarcas);
        setCotizadorState(nextCotizador);
        setListaPreciosState(nextListaPrecios);
        setResumenSaldosState(nextResumenSaldos);
        setEquivalences(nextEquivalences);
        setRentaMinima(nextRentaMinima);
        setRentaMinimaRules(nextRentaMinimaRules);

        // Detect existing real local bases missing in Firestore (only offered to admins for explicit one-click publish)
        const existingSet = new Set<CloudBaseId>(cloud.existingBaseIds);
        const missingLocal: CloudBaseId[] = [];
        const hasRealCompartida = localHydrated.sources.compartida.history.some(
          (h) => (h.cargaId || h.id) !== 'COMP-INICIAL'
        );
        if (
          !existingSet.has('compartida') &&
          hasRealCompartida &&
          localHydrated.sources.compartida.historicalRecords.length > 0
        ) {
          missingLocal.push('compartida');
        }
        if (!existingSet.has('osfa') && localHydrated.sources.osfa.historicalRecords.length > 0) {
          missingLocal.push('osfa');
        }
        if (
          !existingSet.has('osfaV2') &&
          localHydrated.osfaState.historicalRecords.length > 0
        ) {
          missingLocal.push('osfaV2');
        }
        if (!existingSet.has('dadse') && localHydrated.sources.dadse.historicalRecords.length > 0) {
          missingLocal.push('dadse');
        }
        if (
          !existingSet.has('cotizador') &&
          localHydrated.cotizadorState.historicalRecords.length > 0
        ) {
          missingLocal.push('cotizador');
        }
        if (!existingSet.has('marcas') && localHydrated.marcasState?.records.length) {
          missingLocal.push('marcas');
        }
        if (
          !existingSet.has('listaPrecios') &&
          localHydrated.listaPreciosState.records.length > 0
        ) {
          missingLocal.push('listaPrecios');
        }
        if (
          !existingSet.has('resumenSaldos') &&
          localHydrated.resumenSaldosState.records.length > 0
        ) {
          missingLocal.push('resumenSaldos');
        }
        setPendingMigrationBases(missingLocal);
      } catch (err) {
        console.error('[App] Falló lectura desde Firestore; usando caché local temporal:', err);
        if (cancelled) return;
        setCloudOffline(true);
        setSources(localHydrated.sources);
        setOsfaState(localHydrated.osfaState);
        setMarcasState(localHydrated.marcasState);
        setCotizadorState(localHydrated.cotizadorState);
        setListaPreciosState(localHydrated.listaPreciosState);
        setResumenSaldosState(localHydrated.resumenSaldosState);
        setEquivalences(localHydrated.equivalences);
        setRentaMinima(localHydrated.rentaMinima);
        setRentaMinimaRules(localHydrated.rentaMinimaRules);
      } finally {
        if (!cancelled) {
          setCloudSyncing(false);
          setIsHydrated(true);
        }
      }
    };

    void runHydration();
    return () => {
      cancelled = true;
    };
  }, [authReady, session?.email]);

  // Real-time synchronization listener across desktop, tablet, and mobile
  useEffect(() => {
    if (!authReady || !session) return;
    const baseLabels: Record<CloudBaseId, string> = {
      compartida: 'Base compartida',
      osfa: 'OSFA (histórico)',
      osfaV2: 'OSFA',
      dadse: 'DADSE',
      cotizador: 'COTIZADOR',
      marcas: 'Catálogo Marcas',
      listaPrecios: 'Lista de Precios',
      resumenSaldos: 'Resumen Saldos',
    };

    const unsubscribe = cloudStore.subscribeToUpdates({
      onBasesChanged: (updates, updatedByEmail, baseId) => {
        setCloudOffline(false);
        if (updates.compartida) {
          metaRepository.saveSourceState(updates.compartida);
          setSources((prev) => ({ ...prev, compartida: updates.compartida! }));
        }
        if (updates.osfa) {
          metaRepository.saveSourceState(updates.osfa);
          setSources((prev) => ({ ...prev, osfa: updates.osfa! }));
        }
        if (updates.dadse) {
          metaRepository.saveSourceState(updates.dadse);
          setSources((prev) => ({ ...prev, dadse: updates.dadse! }));
        }
        if (updates.osfaV2) {
          metaRepository.saveOsfaState(updates.osfaV2);
          setOsfaState(updates.osfaV2);
        }
        if (updates.cotizador) {
          metaRepository.saveCotizadorState(updates.cotizador);
          setCotizadorState(updates.cotizador);
        }
        if (updates.marcas) {
          metaRepository.saveMarcasState(updates.marcas);
          setMarcasState(updates.marcas);
        }
        if (updates.listaPrecios) {
          metaRepository.saveListaPreciosState(updates.listaPrecios);
          setListaPreciosState(updates.listaPrecios);
        }
        if (updates.resumenSaldos) {
          metaRepository.saveResumenSaldosState(updates.resumenSaldos);
          setResumenSaldosState(updates.resumenSaldos);
        }
        setPendingMigrationBases((prev) => prev.filter((id) => id !== baseId));
        if (updatedByEmail) {
          showToast(`${baseLabels[baseId]} sincronizada en tiempo real (${updatedByEmail}).`);
        }
      },
      onConfigsChanged: (updates, updatedByEmail, configId) => {
        setCloudOffline(false);
        if (updates.equivalences) {
          metaRepository.saveEquivalences(updates.equivalences);
          setEquivalences(updates.equivalences);
        }
        if (updates.rentaMinima !== undefined) {
          metaRepository.saveRentaMinima(updates.rentaMinima);
          setRentaMinima(updates.rentaMinima);
        }
        if (updates.rentaMinimaRules) {
          metaRepository.saveRentaMinimaRules(updates.rentaMinimaRules);
          setRentaMinimaRules(updates.rentaMinimaRules);
        }
        if (updatedByEmail && configId) {
          showToast(`Configuración compartida actualizada en tiempo real (${updatedByEmail}).`);
        }
      },
      onError: (err) => {
        console.warn('[App] Error en listener en tiempo real:', err);
        setCloudOffline(true);
      },
    });

    return () => unsubscribe();
  }, [authReady, session?.email]);

  const handlePublishLocalBasesToCloud = async () => {
    if (!session?.isAdmin || pendingMigrationBases.length === 0) return;
    setMigratingToCloud(true);
    setCloudSyncing(true);
    try {
      for (const id of pendingMigrationBases) {
        if (id === 'compartida') await cloudStore.saveSourceState(sources.compartida);
        else if (id === 'osfa') await cloudStore.saveSourceState(sources.osfa);
        else if (id === 'osfaV2') await cloudStore.saveOsfaState(osfaState);
        else if (id === 'dadse') await cloudStore.saveSourceState(sources.dadse);
        else if (id === 'cotizador') await cloudStore.saveCotizadorState(cotizadorState);
        else if (id === 'marcas' && marcasState) await cloudStore.saveMarcasState(marcasState);
        else if (id === 'listaPrecios')
          await cloudStore.saveListaPreciosState(listaPreciosState);
        else if (id === 'resumenSaldos')
          await cloudStore.saveResumenSaldosState(resumenSaldosState);
      }
      await cloudStore.saveEquivalences(equivalences);
      await cloudStore.saveRentaMinima(rentaMinima);
      await cloudStore.saveRentaMinimaRules(rentaMinimaRules);
      setPendingMigrationBases([]);
      setCloudOffline(false);
      showToast(
        'Bases vigentes publicadas en la nube. Todos los roles ya las ven en tiempo real.'
      );
    } catch (err) {
      reportCloudError('la migración de bases locales', err);
    } finally {
      setMigratingToCloud(false);
      setCloudSyncing(false);
    }
  };

  // Raw active rows per database (includes any historical pre-2026 rows; NEVER deleted)
  const rawActiveRecordsBySource = useMemo<Record<DataSourceId, TenderRecord[]>>(
    () => ({
      compartida: getActiveRecords(sources.compartida),
      osfa: getActiveRecords(sources.osfa),
      dadse: getActiveRecords(sources.dadse),
    }),
    [sources]
  );

  // Active analysis scope strictly limited to AÑO >= 2026 across all modules
  const activeRecordsBySource = useMemo<Record<DataSourceId, TenderRecord[]>>(
    () => ({
      compartida: rawActiveRecordsBySource.compartida.filter((r) => r.anio >= MIN_ANALYSIS_YEAR),
      osfa: rawActiveRecordsBySource.osfa.filter((r) => r.anio >= MIN_ANALYSIS_YEAR),
      dadse: rawActiveRecordsBySource.dadse.filter((r) => r.anio >= MIN_ANALYSIS_YEAR),
    }),
    [rawActiveRecordsBySource]
  );

  // Dedicated OSFA active rows (Adjudicados vs. No Adjudicados; isolated from comparativas)
  const rawActiveOsfaRecords = useMemo<OsfaRecord[]>(
    () => getActiveOsfaRecords(osfaState),
    [osfaState]
  );
  const activeOsfaRecords = useMemo<OsfaRecord[]>(
    () => rawActiveOsfaRecords.filter((r) => r.anio >= MIN_ANALYSIS_YEAR),
    [rawActiveOsfaRecords]
  );
  const excludedOsfaPre2026 = rawActiveOsfaRecords.length - activeOsfaRecords.length;

  // Daily COTIZADOR active catalog & metadata
  const activeCotizadorRecords = useMemo<CotizadorRecord[]>(
    () => getActiveCotizadorRecords(cotizadorState),
    [cotizadorState]
  );
  const activeCotizadorHistory = useMemo<CotizadorLoadHistoryEntry | null>(
    () => getActiveCotizadorHistoryEntry(cotizadorState),
    [cotizadorState]
  );
  const isCotizadorUpdatedToday = useMemo(() => {
    if (!activeCotizadorHistory?.fecha) return false;
    return formatDateAR(activeCotizadorHistory.fecha) === formatDateAR(new Date());
  }, [activeCotizadorHistory]);

  // Global critical stock alert counter from Hoja1 (lotes & units expiring <= 90 days)
  const criticalStockSummary = useMemo(() => {
    let lots = 0;
    let units = 0;
    const today = new Date();
    for (const r of resumenSaldosState.records) {
      const { estado } = computeStockTrafficLight(r.vto, today);
      if (estado === 'CRITICO') {
        lots++;
        units += r.saldo;
      }
    }
    return { lots, units };
  }, [resumenSaldosState.records]);

  // Count of preserved pre-2026 rows excluded from the active >= 2026 scope
  const excludedPre2026BySource = useMemo<Record<SourceFilterId, number>>(() => {
    const c = rawActiveRecordsBySource.compartida.length - activeRecordsBySource.compartida.length;
    const o = excludedOsfaPre2026;
    const d = rawActiveRecordsBySource.dadse.length - activeRecordsBySource.dadse.length;
    return { compartida: c, osfa: o, dadse: d, todas: c + d };
  }, [rawActiveRecordsBySource, activeRecordsBySource, excludedOsfaPre2026]);

  const enrichedBySource = useMemo<Record<SourceFilterId, EnrichedTenderRecord[]>>(() => {
    const compartida = enrichRecords(activeRecordsBySource.compartida, rentaMinima, equivalences);
    const dadse = enrichRecords(activeRecordsBySource.dadse, rentaMinima, equivalences);
    return {
      compartida,
      osfa: [],
      dadse,
      todas: [...compartida, ...dadse],
    };
  }, [activeRecordsBySource, rentaMinima, equivalences]);

  const sourceCounts = useMemo<Record<SourceFilterId, number>>(
    () => ({
      compartida: enrichedBySource.compartida.length,
      osfa: activeOsfaRecords.length,
      dadse: enrichedBySource.dadse.length,
      todas: enrichedBySource.todas.length,
    }),
    [enrichedBySource, activeOsfaRecords]
  );

  const sourceAlertCounts = useMemo<Record<SourceFilterId, number>>(() => {
    const c = enrichedBySource.compartida.filter((r) => r.tieneAlerta).length;
    const d = enrichedBySource.dadse.filter((r) => r.tieneAlerta).length;
    return {
      compartida: c,
      osfa: 0,
      dadse: d,
      todas: c + d,
    };
  }, [enrichedBySource]);

  const totalHistoricalCount =
    sources.compartida.historicalRecords.length +
    osfaState.historicalRecords.length +
    sources.dadse.historicalRecords.length;

  const activeRecords = useMemo(
    () =>
      activeSource === 'todas'
        ? [
            ...activeRecordsBySource.compartida,
            ...activeRecordsBySource.osfa,
            ...activeRecordsBySource.dadse,
          ]
        : activeRecordsBySource[activeSource],
    [activeSource, activeRecordsBySource]
  );
  const enrichedAll = enrichedBySource[activeSource];
  const alertCount = sourceAlertCounts[activeSource];

  // Full unique normalized client list derived strictly from the active source (no limits, no filter coupling)
  const clientes = useMemo(
    () => buildUniqueClientsList(activeRecords, equivalences),
    [activeRecords, equivalences]
  );

  const compartidaClientesCount = useMemo(
    () => buildUniqueClientsList(activeRecordsBySource.compartida, equivalences).length,
    [activeRecordsBySource.compartida, equivalences]
  );

  const laboratorios = useMemo(
    () => buildProductLaboratoriosList(enrichedAll),
    [enrichedAll]
  );

  const ganadores = useMemo(
    () => buildUniqueGanadoresList(enrichedAll),
    [enrichedAll]
  );

  const anios = useMemo(
    () => Array.from(new Set(enrichedAll.map((r) => r.anio))).sort((a, b) => b - a),
    [enrichedAll]
  );

  const filteredRows = useMemo(
    () => filterRecords(enrichedAll, filters),
    [enrichedAll, filters]
  );

  const metrics = useMemo(() => computeDashboardMetrics(filteredRows), [filteredRows]);

  const resolvedDashboardRenta = useMemo(
    () => resolveDefaultRentaMinima(activeSource, filters.cliente, rentaMinima, rentaMinimaRules),
    [activeSource, filters.cliente, rentaMinima, rentaMinimaRules]
  );

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4500);
  };

  const handleChangeSource = (nextSource: SourceFilterId) => {
    if (nextSource === 'osfa') {
      setActiveSource('osfa');
      setView('osfa');
      setFilters(INITIAL_FILTERS);
      setQaClienteFilter('');
      setDashboardRentaOverride(null);
      return;
    }
    if (nextSource === activeSource && view !== 'osfa') return;
    setActiveSource(nextSource);
    if (view === 'osfa') {
      setView('comparativas');
    }
    setFilters(INITIAL_FILTERS);
    setQaClienteFilter('');
    setDashboardRentaOverride(null);
  };

  const handleChangeFilters = (nextFilters: FilterState) => {
    if (nextFilters.cliente !== filters.cliente) {
      setDashboardRentaOverride(null);
    }
    setFilters(nextFilters);
  };

  const handleLogin = (newSession: UserSession) => {
    metaRepository.saveSession(newSession);
    setSession(newSession);
    setView('comparativas');
  };

  const handleLogout = () => {
    cloudStore.resetMemoryState();
    void logoutSession();
    metaRepository.saveSession(null);
    setSession(null);
    setMobileMenuOpen(false);
    setModalSource(null);
    setCotizadorModalOpen(false);
    setManualModalOpen(false);
    setAiModalOpen(false);
    setEditingRow(null);
  };

  // Guarded admin-only non-destructive import (NEVER deletes historical rows; updates active carga_id pointer)
  const handleConfirmImport = (source: DataSourceId, preview: ImportPreview) => {
    if (!session?.isAdmin) return;
    const currentState = sources[source];
    const currentActive = rawActiveRecordsBySource[source];
    const cargaId = generateCargaId(source);
    const yearsSet = new Set(preview.aniosPresentes);

    const newBatchRows: TenderRecord[] = preview.filasUnicas.map((r) => ({
      ...r,
      source,
      cargaId,
    }));

    // Keep previous active rows whose year is not replaced in this batch (by reference ID)
    const preservedOtherYearIds = currentActive
      .filter((r) => !yearsSet.has(r.anio))
      .map((r) => r.id);
    const nextActiveRowIds = [...newBatchRows.map((r) => r.id), ...preservedOtherYearIds];

    // Append-only historical storage: NEVER remove prior rows
    const nextHistorical = [...currentState.historicalRecords, ...newBatchRows];

    const entry: LoadHistoryEntry = {
      id: cargaId,
      cargaId,
      source,
      fecha: new Date().toISOString(),
      usuario: session.email,
      nombreArchivo: preview.nombreArchivo,
      cantidadFilas: nextActiveRowIds.length,
      anios: preview.aniosPresentes,
      advertencias: preview.advertenciasPorFila.length,
      duplicadosEliminados: preview.duplicadosEliminados,
      rowIds: nextActiveRowIds,
    };

    const nextState: SourceDatabaseState = {
      source,
      historicalRecords: nextHistorical,
      activeCargaId: cargaId,
      history: [entry, ...currentState.history],
    };

    metaRepository.saveSourceState(nextState);
    setSources((prev) => ({ ...prev, [source]: nextState }));
    setActiveSource(source);
    setFilters(INITIAL_FILTERS);
    setQaClienteFilter('');

    setCloudSyncing(true);
    void cloudStore
      .saveSourceState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError(DATA_SOURCE_LABELS[source], err))
      .finally(() => setCloudSyncing(false));

    showToast(
      `${DATA_SOURCE_LABELS[source]} actualizada (carga_id: ${cargaId} · ${formatNumberAR(
        newBatchRows.length
      )} filas nuevas, histórico preservado: ${formatNumberAR(nextHistorical.length)}).`
    );
  };

  // Append-only manual comparative entry: available to all @meta.com.ar users, strictly restricted to Base compartida
  const handleSaveManualEntry = (payload: ManualSavePayload) => {
    if (!session || activeSource !== 'compartida') return;
    const source: DataSourceId = 'compartida';
    const currentState = sources.compartida;
    const currentActive = rawActiveRecordsBySource.compartida;
    const cargaId = generateCargaId(source);
    const nowIso = new Date().toISOString();
    const maxFilaExcel = currentState.historicalRecords.reduce(
      (max, r) => (r.filaExcel > max ? r.filaExcel : max),
      1
    );
    const rand = Math.random().toString(36).slice(2, 7);

    const newBatchRows: TenderRecord[] = payload.records.map((r, i) => ({
      ...r,
      id: `man-${source}-${Date.now()}-${rand}-${i}`,
      filaExcel: maxFilaExcel + i + 1,
      source,
      cargaId,
      editadoPor: session.email,
      editadoFecha: nowIso,
    }));

    const nextActiveRowIds = [
      ...newBatchRows.map((r) => r.id),
      ...currentActive.map((r) => r.id),
    ];
    const nextHistorical = [...currentState.historicalRecords, ...newBatchRows];
    const anios = Array.from(
      new Set([...currentActive.map((r) => r.anio), ...newBatchRows.map((r) => r.anio)])
    ).sort((a, b) => a - b);

    const entry: LoadHistoryEntry = {
      id: cargaId,
      cargaId,
      source,
      fecha: nowIso,
      usuario: session.email,
      nombreArchivo: `Carga Manual · ${payload.proceso}`,
      cantidadFilas: nextActiveRowIds.length,
      anios,
      advertencias: payload.duplicadosOmitidos,
      duplicadosEliminados: payload.duplicadosOmitidos,
      rowIds: nextActiveRowIds,
    };

    const nextState: SourceDatabaseState = {
      source,
      historicalRecords: nextHistorical,
      activeCargaId: cargaId,
      history: [entry, ...currentState.history],
    };

    metaRepository.saveSourceState(nextState);
    setSources((prev) => ({ ...prev, compartida: nextState }));

    setCloudSyncing(true);
    void cloudStore
      .saveSourceState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('Base compartida', err))
      .finally(() => setCloudSyncing(false));

    showToast(
      `Carga Manual guardada en Base compartida (${newBatchRows.length} renglones · ${session.email} · ${formatDateTimeAR(
        nowIso
      )} · carga_id: ${cargaId}${
        payload.duplicadosOmitidos > 0
          ? ` · ${payload.duplicadosOmitidos} duplicados omitidos`
          : ''
      }).`
    );
  };

  // Append-only AI comparative import: available to all @meta.com.ar users, strictly restricted to Base compartida
  const handleSaveAiEntry = (payload: AiExtractedSavePayload) => {
    if (!session || activeSource !== 'compartida') return;
    const source: DataSourceId = 'compartida';
    const currentState = sources.compartida;
    const currentActive = rawActiveRecordsBySource.compartida;
    const cargaId = generateCargaId(source);
    const nowIso = new Date().toISOString();
    const maxFilaExcel = currentState.historicalRecords.reduce(
      (max, r) => (r.filaExcel > max ? r.filaExcel : max),
      1
    );
    const rand = Math.random().toString(36).slice(2, 7);

    const newBatchRows: TenderRecord[] = payload.records.map((r, i) => ({
      ...r,
      id: `ai-${source}-${Date.now()}-${rand}-${i}`,
      filaExcel: maxFilaExcel + i + 1,
      source,
      cargaId,
      editadoPor: session.email,
      editadoFecha: nowIso,
    }));

    const nextActiveRowIds = [
      ...newBatchRows.map((r) => r.id),
      ...currentActive.map((r) => r.id),
    ];
    const nextHistorical = [...currentState.historicalRecords, ...newBatchRows];
    const anios = Array.from(
      new Set([...currentActive.map((r) => r.anio), ...newBatchRows.map((r) => r.anio)])
    ).sort((a, b) => a - b);

    const entry: LoadHistoryEntry = {
      id: cargaId,
      cargaId,
      source,
      fecha: nowIso,
      usuario: session.email,
      nombreArchivo: `Subir Comparativa (IA) · ${payload.nombreArchivo}`,
      cantidadFilas: nextActiveRowIds.length,
      anios,
      advertencias: payload.duplicadosOmitidos,
      duplicadosEliminados: payload.duplicadosOmitidos,
      rowIds: nextActiveRowIds,
    };

    const nextState: SourceDatabaseState = {
      source,
      historicalRecords: nextHistorical,
      activeCargaId: cargaId,
      history: [entry, ...currentState.history],
    };

    metaRepository.saveSourceState(nextState);
    setSources((prev) => ({ ...prev, compartida: nextState }));

    setCloudSyncing(true);
    void cloudStore
      .saveSourceState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('Base compartida', err))
      .finally(() => setCloudSyncing(false));

    showToast(
      `Comparativa (IA) guardada en Base compartida (${newBatchRows.length} renglones · ${session.email} · ${formatDateTimeAR(
        nowIso
      )} · carga_id: ${cargaId}${
        payload.duplicadosOmitidos > 0
          ? ` · ${payload.duplicadosOmitidos} duplicados omitidos`
          : ''
      }).`
    );
  };

  // In-place unlimited editing strictly for Base compartida (all authenticated @meta.com.ar users)
  const handleSaveEditedRow = (updated: TenderRecord) => {
    if (!session) return;
    const currentState = sources.compartida;
    const existingIndex = currentState.historicalRecords.findIndex((r) => r.id === updated.id);
    if (existingIndex === -1) return;

    const nowIso = new Date().toISOString();
    const stampedRecord: TenderRecord = {
      ...updated,
      source: 'compartida',
      editadoPor: session.email,
      editadoFecha: nowIso,
    };

    const nextHistorical = currentState.historicalRecords.slice();
    nextHistorical[existingIndex] = stampedRecord;

    const nextState: SourceDatabaseState = {
      ...currentState,
      historicalRecords: nextHistorical,
    };

    metaRepository.saveSourceState(nextState);
    setSources((prev) => ({ ...prev, compartida: nextState }));
    setEditingRow(null);

    setCloudSyncing(true);
    void cloudStore
      .saveSourceState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('la edición en Base compartida', err))
      .finally(() => setCloudSyncing(false));

    showToast(
      `Fila #${stampedRecord.filaExcel} actualizada en Base compartida (${session.email} · ${formatDateTimeAR(
        nowIso
      )} · carga_id: ${stampedRecord.cargaId}).`
    );
  };

  // Guarded admin-only non-destructive OSFA import (NEVER deletes historical rows)
  const handleConfirmOsfaImport = (preview: OsfaImportPreview) => {
    if (!session?.isAdmin) return;
    const cargaId = generateCargaId('osfa');
    const yearsSet = new Set(preview.aniosPresentes);

    const newBatchRows: OsfaRecord[] = preview.filasUnicas.map((r) => ({
      ...r,
      cargaId,
    }));

    const preservedOtherYearIds = rawActiveOsfaRecords
      .filter((r) => !yearsSet.has(r.anio))
      .map((r) => r.id);
    const nextActiveRowIds = [...newBatchRows.map((r) => r.id), ...preservedOtherYearIds];

    const nextHistorical = [...osfaState.historicalRecords, ...newBatchRows];

    const entry: LoadHistoryEntry = {
      id: cargaId,
      cargaId,
      source: 'osfa',
      fecha: new Date().toISOString(),
      usuario: session.email,
      nombreArchivo: preview.nombreArchivo,
      cantidadFilas: nextActiveRowIds.length,
      anios: preview.aniosPresentes,
      advertencias: preview.advertenciasPorFila.length,
      duplicadosEliminados: preview.duplicadosEliminados,
      rowIds: nextActiveRowIds,
    };

    const nextOsfaState: OsfaDatabaseState = {
      historicalRecords: nextHistorical,
      activeCargaId: cargaId,
      history: [entry, ...osfaState.history],
    };

    metaRepository.saveOsfaState(nextOsfaState);
    setOsfaState(nextOsfaState);
    setActiveSource('osfa');
    setView('osfa');

    setCloudSyncing(true);
    void cloudStore
      .saveOsfaState(nextOsfaState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('OSFA', err))
      .finally(() => setCloudSyncing(false));

    showToast(
      `OSFA actualizada (carga_id: ${cargaId} · ${formatNumberAR(
        newBatchRows.length
      )} filas nuevas: ${formatNumberAR(preview.filasAdjudicadas)} Adj. / ${formatNumberAR(
        preview.filasNoAdjudicadas
      )} No Adj., histórico preservado: ${formatNumberAR(nextHistorical.length)}).`
    );
  };

  // Guarded admin-only rollback by moving active carga_id pointer (zero rows deleted)
  const handleRevertHistory = (source: DataSourceId, cargaId: string) => {
    if (!session?.isAdmin) return;
    if (source === 'osfa') {
      const target = osfaState.history.find((h) => (h.cargaId || h.id) === cargaId);
      if (!target) return;
      const nextOsfa: OsfaDatabaseState = {
        ...osfaState,
        activeCargaId: target.cargaId || target.id,
      };
      metaRepository.saveOsfaState(nextOsfa);
      setOsfaState(nextOsfa);
      setCloudSyncing(true);
      void cloudStore
        .saveOsfaState(nextOsfa)
        .then(() => setCloudOffline(false))
        .catch((err) => reportCloudError('la vigencia de OSFA', err))
        .finally(() => setCloudSyncing(false));
      return;
    }
    const currentState = sources[source];
    const target = currentState.history.find((h) => (h.cargaId || h.id) === cargaId);
    if (!target) return;
    const nextState: SourceDatabaseState = {
      ...currentState,
      activeCargaId: target.cargaId || target.id,
    };
    metaRepository.saveSourceState(nextState);
    setSources((prev) => ({ ...prev, [source]: nextState }));
    setCloudSyncing(true);
    void cloudStore
      .saveSourceState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError(`la vigencia de ${DATA_SOURCE_LABELS[source]}`, err))
      .finally(() => setCloudSyncing(false));
    if (activeSource === source) {
      setFilters(INITIAL_FILTERS);
      setQaClienteFilter('');
    }
  };

  // Guarded admin-only purge of non-active history entries; keeps the active "Vigente" load untouched
  const handlePurgeOldHistory = (source: DataSourceId) => {
    if (!session?.isAdmin) return;
    if (source === 'osfa') {
      if (osfaState.history.length <= 1) return;
      const activeEntry =
        osfaState.history.find((h) => (h.cargaId || h.id) === osfaState.activeCargaId) ??
        osfaState.history[0];
      if (!activeEntry) return;
      const activeId = activeEntry.cargaId || activeEntry.id;
      const nextHistorical = Array.isArray(activeEntry.rowIds)
        ? osfaState.historicalRecords.filter((r) => activeEntry.rowIds!.includes(r.id))
        : osfaState.historicalRecords;
      const removedCount = osfaState.history.length - 1;
      const nextOsfa: OsfaDatabaseState = {
        historicalRecords: nextHistorical,
        activeCargaId: activeId,
        history: [activeEntry],
      };
      metaRepository.saveOsfaState(nextOsfa);
      setOsfaState(nextOsfa);
      setCloudSyncing(true);
      void cloudStore
        .saveOsfaState(nextOsfa)
        .then(() => setCloudOffline(false))
        .catch((err) => reportCloudError('OSFA', err))
        .finally(() => setCloudSyncing(false));
      showToast(
        `Se quitaron ${removedCount} ${
          removedCount === 1 ? 'carga anterior no vigente' : 'cargas anteriores no vigentes'
        } de OSFA. La carga Vigente (${activeId}) quedó intacta.`
      );
      return;
    }

    const currentState = sources[source];
    if (currentState.history.length <= 1) return;
    const activeEntry =
      currentState.history.find((h) => (h.cargaId || h.id) === currentState.activeCargaId) ??
      currentState.history[0];
    if (!activeEntry) return;
    const activeId = activeEntry.cargaId || activeEntry.id;
    const nextHistorical = Array.isArray(activeEntry.rowIds)
      ? currentState.historicalRecords.filter((r) => activeEntry.rowIds!.includes(r.id))
      : currentState.historicalRecords;
    const removedCount = currentState.history.length - 1;
    const nextState: SourceDatabaseState = {
      ...currentState,
      historicalRecords: nextHistorical,
      activeCargaId: activeId,
      history: [activeEntry],
    };
    metaRepository.saveSourceState(nextState);
    setSources((prev) => ({ ...prev, [source]: nextState }));
    setCloudSyncing(true);
    void cloudStore
      .saveSourceState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError(DATA_SOURCE_LABELS[source], err))
      .finally(() => setCloudSyncing(false));
    showToast(
      `Se quitaron ${removedCount} ${
        removedCount === 1 ? 'carga anterior no vigente' : 'cargas anteriores no vigentes'
      } de ${DATA_SOURCE_LABELS[source]}. La carga Vigente (${activeId}) quedó intacta.`
    );
  };

  // Reapply equivalence rules over original audit fields across ALL 3 bases (including OSFA v2) without deleting any rows
  const handleSaveEquivalences = (rules: EquivalenceRule[]) => {
    if (!session?.isAdmin) return;

    const reapply = (list: TenderRecord[]): TenderRecord[] =>
      list.map((r) => {
        const lab1Orig = r.lab1Original !== undefined ? r.lab1Original : r.lab1 ?? '';
        const clientOrig = r.nombreClienteOriginal || '';
        const fallbackClient =
          r.source === 'osfa' ? 'OSFA' : r.source === 'dadse' ? 'DADSE' : '';
        return {
          ...r,
          nombreCliente: clientOrig
            ? applyEquivalence(clientOrig, 'cliente', rules)
            : r.nombreCliente || fallbackClient,
          laboratorio: applyEquivalence(r.laboratorioOriginal, 'laboratorio', rules),
          lab1: resolveLab1(lab1Orig, rules),
          lab1Original: lab1Orig,
        };
      });

    const nextSources: Record<DataSourceId, SourceDatabaseState> = {
      compartida: {
        ...sources.compartida,
        historicalRecords: reapply(sources.compartida.historicalRecords),
      },
      osfa: {
        ...sources.osfa,
        historicalRecords: reapply(sources.osfa.historicalRecords),
      },
      dadse: {
        ...sources.dadse,
        historicalRecords: reapply(sources.dadse.historicalRecords),
      },
    };

    const nextOsfaState: OsfaDatabaseState = {
      ...osfaState,
      historicalRecords: osfaState.historicalRecords.map((r) => ({
        ...r,
        laboratorio: applyEquivalence(r.laboratorioOriginal, 'laboratorio', rules),
      })),
    };

    metaRepository.saveEquivalences(rules);
    SOURCE_ORDER.forEach((src) => metaRepository.saveSourceState(nextSources[src]));
    metaRepository.saveOsfaState(nextOsfaState);
    let nextMarcasToSync: MarcasDatabaseState | null = null;
    if (marcasState) {
      const nextMarcas: MarcasDatabaseState = {
        ...marcasState,
        records: marcasState.records.map((m) => ({
          ...m,
          laboratorio: applyEquivalence(m.laboratorioOriginal, 'laboratorio', rules),
        })),
      };
      metaRepository.saveMarcasState(nextMarcas);
      setMarcasState(nextMarcas);
      nextMarcasToSync = nextMarcas;
    }
    let nextCotizadorToSync: CotizadorDatabaseState | null = null;
    if (cotizadorState.historicalRecords.length > 0) {
      const nextCotizador: CotizadorDatabaseState = {
        ...cotizadorState,
        historicalRecords: cotizadorState.historicalRecords.map((c) => ({
          ...c,
          laboratorio: applyEquivalence(c.laboratorioOriginal, 'laboratorio', rules),
        })),
      };
      metaRepository.saveCotizadorState(nextCotizador);
      setCotizadorState(nextCotizador);
      nextCotizadorToSync = nextCotizador;
    }
    setEquivalences(rules);
    setSources(nextSources);
    setOsfaState(nextOsfaState);

    setCloudSyncing(true);
    void Promise.all([
      cloudStore.saveEquivalences(rules),
      ...SOURCE_ORDER.map((src) => cloudStore.saveSourceState(nextSources[src])),
      cloudStore.saveOsfaState(nextOsfaState),
      ...(nextMarcasToSync ? [cloudStore.saveMarcasState(nextMarcasToSync)] : []),
      ...(nextCotizadorToSync ? [cloudStore.saveCotizadorState(nextCotizadorToSync)] : []),
    ])
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('las equivalencias', err))
      .finally(() => setCloudSyncing(false));
  };

  // Guarded admin-only non-destructive daily COTIZADOR upload (NEVER deletes historical rows)
  const handleConfirmCotizadorImport = (preview: CotizadorImportPreview) => {
    if (!session?.isAdmin) return;
    const cargaId = generateCotizadorCargaId();
    const fecha = preview.fechaVigencia || new Date().toISOString();

    const newBatchRows: CotizadorRecord[] = preview.filasUnicas.map((r) => ({
      ...r,
      cargaId,
      vigente: true,
      fechaVigencia: fecha,
    }));

    // Preserve every historical row; mark previously active rows as vigente = false
    // (absent codes stay non-current, while updated/existing codes live in newBatchRows)
    const updatedHistorical: CotizadorRecord[] = cotizadorState.historicalRecords.map((old) =>
      old.vigente ? { ...old, vigente: false } : old
    );

    const nextHistorical = [...updatedHistorical, ...newBatchRows];

    const entry: CotizadorLoadHistoryEntry = {
      id: cargaId,
      cargaId,
      fecha,
      usuario: session.email,
      nombreArchivo: preview.nombreArchivo,
      filasLeidas: preview.filasLeidas,
      cantidadVigentes: newBatchRows.length,
      productosNuevos: preview.productosNuevos,
      costosActualizados: preview.costosActualizados,
      codigosNoVigentes: preview.codigosNoVigentes,
      duplicadosEliminados: preview.duplicadosEliminados,
      advertencias: preview.advertenciasPorFila.length,
      rowIds: newBatchRows.map((r) => r.id),
    };

    const nextCotizadorState: CotizadorDatabaseState = {
      historicalRecords: nextHistorical,
      activeCargaId: cargaId,
      history: [entry, ...cotizadorState.history],
    };

    metaRepository.saveCotizadorState(nextCotizadorState);
    setCotizadorState(nextCotizadorState);

    // Refresh MARCAS Y MONODROGRAS cross-reference automatically for OSFA, Comparativas and DADSE
    const syncedMarcas: MarcasDatabaseState = {
      records: newBatchRows.map((c) => ({
        id: `cot-marca-${c.id}`,
        cargaId,
        codigo: c.codigo,
        detalle: c.detalle,
        monodroga: c.monodroga,
        monodrogaNorm: c.monodrogaNorm,
        laboratorio: c.laboratorio,
        laboratorioOriginal: c.laboratorioOriginal,
        lista: c.lista,
      })),
      nombreArchivo: preview.nombreArchivo,
      fechaCarga: fecha,
      usuario: session.email,
      cargaId,
    };
    metaRepository.saveMarcasState(syncedMarcas);
    setMarcasState(syncedMarcas);

    setCloudSyncing(true);
    void Promise.all([
      cloudStore.saveCotizadorState(nextCotizadorState),
      cloudStore.saveMarcasState(syncedMarcas),
    ])
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('COTIZADOR', err))
      .finally(() => setCloudSyncing(false));

    showToast(
      `COTIZADOR actualizado (${formatDateTimeAR(fecha)} · ${formatNumberAR(
        preview.productosNuevos
      )} nuevos, ${formatNumberAR(preview.costosActualizados)} costos act., ${formatNumberAR(
        preview.codigosNoVigentes
      )} no vigentes). Cruces actualizados.`
    );
  };

  const handleSaveMarcasState = (next: MarcasDatabaseState) => {
    if (!session?.isAdmin) return;
    const enriched: MarcasDatabaseState = { ...next, usuario: session.email };
    metaRepository.saveMarcasState(enriched);
    setMarcasState(enriched);
    setCloudSyncing(true);
    void cloudStore
      .saveMarcasState(enriched)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('Catálogo Marcas', err))
      .finally(() => setCloudSyncing(false));
    showToast(
      `Catálogo MARCAS Y MONODROGRAS actualizado (${formatNumberAR(
        enriched.records.length
      )} ítems de ${enriched.nombreArchivo}).`
    );
  };

  const handleUpdateRentaMinima = (value: number) => {
    if (!session?.isAdmin) return;
    metaRepository.saveRentaMinima(value);
    setRentaMinima(value);
    void cloudStore
      .saveRentaMinima(value)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('la rentabilidad mínima', err));
  };

  // Admin-only append-only versioned default profitability save by (source + client)
  const handleSaveDefaultRenta = (source: DataSourceId, cliente: string, valor: number) => {
    if (!session?.isAdmin) return;
    const prevResolved = resolveDefaultRentaMinima(source, cliente, rentaMinima, rentaMinimaRules);
    const normalizedClient = cliente ? normalizeTextKey(cliente) : '';
    const newRule: RentaMinimaRule = {
      id: `renta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      source,
      cliente: normalizedClient,
      valor,
      valorAnterior: prevResolved.valor,
      usuario: session.email,
      fecha: new Date().toISOString(),
    };
    const nextRules = [newRule, ...rentaMinimaRules];
    metaRepository.saveRentaMinimaRules(nextRules);
    setRentaMinimaRules(nextRules);
    setDashboardRentaOverride(null);
    void cloudStore
      .saveRentaMinimaRules(nextRules)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('la regla de rentabilidad', err));
    const scopeText = normalizedClient
      ? `${normalizedClient} (${DATA_SOURCE_LABELS[source]})`
      : DATA_SOURCE_LABELS[source];
    showToast(
      `Rentabilidad predeterminada guardada en ${formatPercentAR(valor, 1)} para ${scopeText}.`
    );
  };

  const handleSaveListaPrecios = (nextState: ListaPreciosDatabaseState, message: string) => {
    metaRepository.saveListaPreciosState(nextState);
    setListaPreciosState(nextState);
    setCloudSyncing(true);
    void cloudStore
      .saveListaPreciosState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('Lista de Precios', err))
      .finally(() => setCloudSyncing(false));
    showToast(message);
  };

  const handleSaveResumenSaldos = (nextState: ResumenSaldosDatabaseState, message: string) => {
    metaRepository.saveResumenSaldosState(nextState);
    setResumenSaldosState(nextState);
    setCloudSyncing(true);
    void cloudStore
      .saveResumenSaldosState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('Resumen Saldos', err))
      .finally(() => setCloudSyncing(false));
    showToast(message);
  };

  const handleUpdateSaldoRow = (updated: ResumenSaldoRecord) => {
    const idx = resumenSaldosState.records.findIndex((r) => r.id === updated.id);
    if (idx === -1) return;
    const nextRecords = resumenSaldosState.records.slice();
    nextRecords[idx] = updated;
    const nextState: ResumenSaldosDatabaseState = {
      ...resumenSaldosState,
      records: nextRecords,
    };
    metaRepository.saveResumenSaldosState(nextState);
    setResumenSaldosState(nextState);
    setCloudSyncing(true);
    void cloudStore
      .saveResumenSaldosState(nextState)
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('la fila de Resumen Saldos', err))
      .finally(() => setCloudSyncing(false));
    showToast(
      `Fila #${updated.filaExcel} actualizada y cruzada nuevamente (${updated.codBarra1 || updated.codigo}).`
    );
  };

  const handleResetSeed = () => {
    if (!session?.isAdmin) return;
    const fresh = metaRepository.resetCompartidaToSeed();
    setSources((prev) => ({ ...prev, compartida: fresh.compartida }));
    setEquivalences(fresh.equivalences);
    setRentaMinima(fresh.rentaMinima);
    setActiveSource('compartida');
    setFilters(INITIAL_FILTERS);
    setQaClienteFilter('');
    setCloudSyncing(true);
    void Promise.all([
      cloudStore.saveSourceState(fresh.compartida),
      cloudStore.saveEquivalences(fresh.equivalences),
      cloudStore.saveRentaMinima(fresh.rentaMinima),
    ])
      .then(() => setCloudOffline(false))
      .catch((err) => reportCloudError('el restablecimiento inicial', err))
      .finally(() => setCloudSyncing(false));
  };

  // Wait for Firebase Auth readiness before rendering login or app
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 shadow-xs flex items-center gap-3 text-sm text-[#162C56]">
          <Database className="w-5 h-5 text-[#0070B8] animate-pulse" aria-hidden="true" />
          <span className="font-medium">Verificando sesión corporativa...</span>
        </div>
      </div>
    );
  }

  // Strict Gate: nothing is visible without email + role login
  if (!session) {
    return <LoginScreen onLoginSuccess={handleLogin} />;
  }

  // Wait for cloud-first Vigente hydration so stale local data never flashes over the server database
  if (!isHydrated) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 shadow-xs flex items-center gap-3 text-sm text-[#162C56]">
          <Database className="w-5 h-5 text-[#0070B8] animate-pulse" aria-hidden="true" />
          <span className="font-medium">Sincronizando bases vigentes desde la nube...</span>
        </div>
      </div>
    );
  }

  const navItems: {
    id: AppView;
    label: string;
    icon: typeof Table2;
    badge?: number;
    adminOnly?: boolean;
  }[] = [
    { id: 'comparativas', label: 'Comparativas', icon: Table2 },
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'cotizador', label: 'Cotizador', icon: Calculator },
    { id: 'informe-ejecutivo', label: 'Informe ejecutivo', icon: FileBarChart2 },
    { id: 'pedido-laboratorio', label: 'Pedido laboratorio', icon: FlaskConical },
    { id: 'lista-precios', label: 'Lista de Precios', icon: Tags },
    { id: 'resumen-saldos', label: 'Resumen Saldos', icon: Package },
    { id: 'revisar-datos', label: 'Revisar datos', icon: AlertTriangle },
    { id: 'control-verificacion', label: 'Control / Verificación', icon: CheckSquare },
    { id: 'administracion', label: 'Administración', icon: Settings, adminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || session.isAdmin);
  const showGlobalFilterBar =
    view === 'comparativas' || view === 'dashboard' || view === 'informe-ejecutivo';

  const navigate = (nextView: AppView) => {
    if (nextView === 'administracion' && !session.isAdmin) return;
    if (nextView === 'osfa') {
      setActiveSource('osfa');
    } else if (
      (nextView === 'comparativas' ||
        nextView === 'dashboard' ||
        nextView === 'informe-ejecutivo') &&
      activeSource === 'osfa'
    ) {
      setActiveSource('compartida');
    }
    setView(nextView);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderSidebarSources = () => (
    <div className="px-4 pb-4 pt-3 border-t border-white/10">
      <div className="meta-label px-2 pb-2 flex items-center gap-1.5 text-[#6C8CAE]">
        <Database className="w-3 h-3" aria-hidden="true" />
        <span>Bases de datos</span>
      </div>
      <div className="space-y-1">
        {SOURCE_FILTER_ORDER.map((src) => {
          const active = activeSource === src;
          return (
            <button
              key={src}
              type="button"
              onClick={() => {
                handleChangeSource(src);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-[13px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0070B8]/40 text-white border-l-[3px] border-[#82C31A] rounded-r-md pl-[9px]'
                  : 'text-[#B2C3D9] hover:bg-white/5 hover:text-white rounded-md'
              }`}
            >
              <span className="truncate">{SOURCE_FILTER_LABELS[src]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F0F4F8] text-[#162C56]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[270px] shrink-0 bg-[#162C56] text-white sticky top-0 h-screen border-r border-white/10 print-screen-only">
        <div className="h-[72px] px-5 flex items-center border-b border-white/10 bg-gradient-to-br from-[#162C56] to-[#0B4F8A]">
          <MetaLogo inverted compact />
        </div>

        <nav className="flex-1 px-4 py-5 space-y-1 overflow-y-auto" aria-label="Navegación principal">
          <div className="meta-label text-[#6C8CAE] px-2 pb-2">Menú principal</div>
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-md text-[13px] font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0070B8] text-white shadow-[0_2px_6px_rgba(0,112,184,0.35)]'
                    : 'text-[#B2C3D9] hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono text-[11px] font-bold tabular-nums shrink-0 px-1.5 py-0.5 rounded bg-[#82C31A] text-[#162C56]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {renderSidebarSources()}

        <div className="p-4 border-t border-white/10 bg-[#0B4F8A]/20 text-[11px] text-[#9AB2CE] leading-relaxed">
          <div className="font-bold text-white">
            {cloudOffline ? 'Modo respaldo local' : 'Sincronización en la nube'}
          </div>
          <p className="mt-0.5">
            {cloudOffline
              ? 'Sin conexión con el servidor compartido. Mostrando copia local temporal.'
              : cloudSyncing
                ? 'Sincronizando cambios con todos los dispositivos...'
                : 'Bases vigentes compartidas en tiempo real para todos los roles.'}
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex print-screen-only">
          <div
            className="fixed inset-0 bg-[#162C56]/55"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#162C56] text-white flex flex-col h-full">
            <div className="h-[72px] px-4 flex items-center justify-between border-b border-white/10 bg-gradient-to-br from-[#162C56] to-[#0B4F8A]">
              <MetaLogo inverted compact />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#B2C3D9] hover:text-white"
                aria-label="Cerrar menú"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              <div className="meta-label text-[#6C8CAE] px-2 pb-2">Menú principal</div>
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-[13px] font-semibold cursor-pointer ${
                      active ? 'bg-[#0070B8] text-white' : 'text-[#B2C3D9] hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#82C31A] text-[#162C56] tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            {renderSidebarSources()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="min-h-[60px] lg:h-[72px] py-2 lg:py-0 bg-white border-b border-[#D8E2EC] px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-3 shrink-0 print-screen-only">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#162C56] hover:bg-[#F0F4F8] rounded-md"
              aria-label="Abrir menú"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <MetaLogo compact />
            </div>
            <div className="hidden lg:flex items-center gap-2 text-[13px] font-semibold text-[#566885] truncate">
              <span>Droguería META</span>
              <span className="text-[#D8E2EC]" aria-hidden="true">/</span>
              <span className="text-[#162C56] font-bold">
                {visibleNav.find((n) => n.id === view)?.label}
              </span>
              {activeSource !== 'compartida' && (
                <>
                  <span className="text-[#D8E2EC]" aria-hidden="true">/</span>
                  <span className="text-[#0070B8] font-bold">
                    {SOURCE_FILTER_LABELS[activeSource]}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden 2xl:flex items-center text-[11px] font-medium px-2.5 py-1 rounded border whitespace-nowrap tabular-nums bg-[#F8FAFC] border-[#D8E2EC] text-[#566885]">
              {activeCotizadorHistory ? (
                <span className={isCotizadorUpdatedToday ? 'text-[#3A5E3B] font-semibold' : ''}>
                  Última actualización COTIZADOR: {formatDateAR(activeCotizadorHistory.fecha)}
                </span>
              ) : (
                <span>Última actualización COTIZADOR: sin cargar</span>
              )}
            </div>

            {activeSource === 'compartida' && (
              <div className="hidden lg:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(true)}
                  title="Cargar comparativa manualmente en Base compartida"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold tracking-wide bg-[#162C56] hover:bg-[#0070B8] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Carga Manual</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiModalOpen(true)}
                  title="Subir PDF, imagen o Excel de comparativa para extracción asistida con IA (Base compartida)"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold tracking-wide bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Subir Comparativa (IA)</span>
                </button>
              </div>
            )}

            {session.isAdmin && (
              <div className="hidden lg:flex items-center gap-1 bg-[#E8EEF5] p-1 rounded-md">
                <button
                  type="button"
                  onClick={() => setModalSource('compartida')}
                  title="Actualizar base compartida"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#162C56] hover:bg-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  <span>COMPARATIVAS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalSource('osfa')}
                  title="Actualizar base independiente OSFA"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#162C56] hover:bg-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  <span>OSFA</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalSource('dadse')}
                  title="Actualizar base independiente DADSE"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#162C56] hover:bg-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  <span>DADSE</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCotizadorModalOpen(true)}
                  title="Actualizar costos diarios de marcas y monodrogas"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold tracking-wide bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  <span>COTIZADOR</span>
                </button>
              </div>
            )}

            <div className="hidden xl:block h-6 w-px bg-[#D8E2EC]" aria-hidden="true" />

            <div className="text-right hidden xl:block leading-tight">
              <div className="text-xs font-bold text-[#162C56] truncate max-w-[190px]">
                {session.role}
              </div>
              <div className="text-[11px] text-[#566885]">
                {session.isAdmin ? 'Administrador' : 'Usuario'}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#162C56] bg-white border border-[#D8E2EC] hover:bg-[#F0F4F8] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          </div>
        </header>

        {/* Mobile / tablet compact action bar (< lg) to prevent header overlaps */}
        {(activeSource === 'compartida' || session.isAdmin) && (
          <div className="lg:hidden bg-white border-b border-[#D8E2EC] px-3 sm:px-6 py-2 space-y-2 print-screen-only">
            {activeSource === 'compartida' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(true)}
                  title="Cargar comparativa manualmente en Base compartida"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold tracking-wide bg-[#162C56] hover:bg-[#0070B8] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Carga Manual</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiModalOpen(true)}
                  title="Subir PDF, imagen o Excel de comparativa para extracción asistida con IA (Base compartida)"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold tracking-wide bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Subir Comparativa (IA)</span>
                </button>
              </div>
            )}

            {session.isAdmin && (
              <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                <div className="inline-flex items-center gap-1 bg-[#E8EEF5] p-1 rounded-md min-w-max">
                  <button
                    type="button"
                    onClick={() => setModalSource('compartida')}
                    title="Actualizar base compartida"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#162C56] hover:bg-white rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>COMPARATIVAS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalSource('osfa')}
                    title="Actualizar base independiente OSFA"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#162C56] hover:bg-white rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>OSFA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalSource('dadse')}
                    title="Actualizar base independiente DADSE"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold tracking-wide text-[#162C56] hover:bg-white rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>DADSE</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCotizadorModalOpen(true)}
                    title="Actualizar costos diarios de marcas y monodrogas"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold tracking-wide bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>COTIZADOR</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Discreet COTIZADOR daily status strip on narrower viewports where header badge hides */}
        <div className="2xl:hidden bg-[#F8FAFC] border-b border-[#D8E2EC] px-3 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-2 text-[11px] print-screen-only">
          <span
            className={`tabular-nums ${
              isCotizadorUpdatedToday
                ? 'text-[#3A5E3B] font-semibold'
                : 'text-[#566885] font-medium'
            }`}
          >
            {activeCotizadorHistory
              ? `Última actualización COTIZADOR: ${formatDateAR(activeCotizadorHistory.fecha)}`
              : 'Última actualización COTIZADOR: sin cargar'}
            {activeCotizadorHistory && !isCotizadorUpdatedToday && ' · Pendiente hoy'}
          </span>
        </div>

        {/* Offline fallback notice */}
        {cloudOffline && (
          <div className="bg-amber-50 border-b border-amber-200 px-3 sm:px-6 lg:px-8 py-2 text-xs text-amber-900 flex items-center justify-between gap-2 print-screen-only">
            <span>
              <strong>Respaldo local temporal:</strong> no se pudo conectar con la base compartida en la nube.
            </span>
          </div>
        )}

        {/* Admin-only one-click publish when pre-existing local bases are not yet in Firestore */}
        {session.isAdmin && !cloudOffline && pendingMigrationBases.length > 0 && (
          <div className="bg-[#E6F2FA] border-b border-[#0070B8]/25 px-3 sm:px-6 lg:px-8 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 print-screen-only">
            <div className="text-xs text-[#162C56]">
              <strong>Publicación inicial pendiente:</strong> se detectaron{' '}
              <strong className="font-mono">{pendingMigrationBases.length}</strong> base
              {pendingMigrationBases.length === 1 ? '' : 's'} locales previas que todavía no están
              en el servidor compartido ({pendingMigrationBases.join(', ')}).
            </div>
            <button
              type="button"
              disabled={migratingToCloud}
              onClick={handlePublishLocalBasesToCloud}
              className="w-full sm:w-auto px-3 py-1.5 text-[11px] font-bold bg-[#0070B8] hover:bg-[#0B4F8A] disabled:opacity-60 text-white rounded transition-colors cursor-pointer whitespace-nowrap text-center"
            >
              {migratingToCloud ? 'Publicando en la nube...' : 'Publicar bases vigentes en la nube'}
            </button>
          </div>
        )}

        {/* Global critical stock expiration alert banner (Hoja1 <= 90 days) */}
        {criticalStockSummary.lots > 0 && view !== 'resumen-saldos' && (
          <div className="bg-red-50 border-b border-red-200 px-3 sm:px-6 lg:px-8 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 print-screen-only">
            <div className="flex items-start sm:items-center gap-2 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <span>
                <strong>⚠️ Alerta de Stock:</strong>{' '}
                <strong className="font-mono tabular-nums">
                  {formatNumberAR(criticalStockSummary.lots)}
                </strong>{' '}
                lote{criticalStockSummary.lots === 1 ? '' : 's'} (
                <strong className="font-mono tabular-nums">
                  {formatNumberAR(criticalStockSummary.units)}
                </strong>{' '}
                unidades) vencen en los próximos 90 días.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSaldosTrafficFilter('CRITICO');
                navigate('resumen-saldos');
              }}
              className="w-full sm:w-auto px-3 py-1.5 sm:py-1 text-[11px] font-bold bg-[#162C56] hover:bg-[#0070B8] text-white rounded transition-colors cursor-pointer whitespace-nowrap text-center"
            >
              Ver Resumen Saldos
            </button>
          </div>
        )}

        {/* Global Sticky Filter Bar */}
        {showGlobalFilterBar && (
          <FilterBar
            activeSource={activeSource}
            onChangeSource={handleChangeSource}
            sourceCounts={sourceCounts}
            filters={filters}
            onChange={handleChangeFilters}
            clientes={clientes}
            laboratorios={laboratorios}
            ganadores={ganadores}
            anios={anios}
            totalFiltrados={filteredRows.length}
            totalBase={enrichedAll.length}
            isAdmin={session.isAdmin}
          />
        )}

        {/* Toast confirmation */}
        {toast && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 px-4 py-2.5 text-xs font-semibold bg-[#162C56] text-white border-l-4 border-[#82C31A] rounded-md flex items-center justify-between gap-4 print-screen-only">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-[#B2C3D9] hover:text-white cursor-pointer"
              aria-label="Cerrar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active View */}
        <main className="flex-1 px-2.5 sm:px-6 lg:px-8 py-3.5 sm:py-6 print:p-0">
          <div className="max-w-[1440px] mx-auto">
            {view === 'comparativas' && (
              <ComparativasView
                rows={filteredRows}
                filters={filters}
                activeSource={activeSource}
                cotizadorRecords={activeCotizadorRecords}
                onOpenDashboard={() => navigate('dashboard')}
                onResetFilters={() => {
                  setFilters(INITIAL_FILTERS);
                  setDashboardRentaOverride(null);
                }}
                onEditRow={(row) => setEditingRow(row)}
                onOpenAiUpload={() => setAiModalOpen(true)}
                onOpenManualEntry={() => setManualModalOpen(true)}
              />
            )}

            {view === 'dashboard' && (
              <DashboardView
                metrics={metrics}
                filteredRows={filteredRows}
                filters={filters}
                activeSource={activeSource}
                isAdmin={session.isAdmin}
                resolvedDefaultRenta={resolvedDashboardRenta}
                globalRentaMinima={rentaMinima}
                dashboardRentaOverride={dashboardRentaOverride}
                onChangeRentaOverride={setDashboardRentaOverride}
                onSaveDefaultRenta={handleSaveDefaultRenta}
              />
            )}

            {view === 'osfa' && (
              <OsfaView
                records={activeOsfaRecords}
                compartidaRecords={enrichedBySource.compartida}
                marcasState={marcasState}
                equivalences={equivalences}
                excludedPre2026Count={excludedOsfaPre2026}
                activeCargaId={osfaState.activeCargaId}
                historicalCount={osfaState.historicalRecords.length}
                isAdmin={session.isAdmin}
                onOpenUploadModal={() => setModalSource('osfa')}
                onSaveMarcasState={handleSaveMarcasState}
              />
            )}

            {view === 'cotizador' && (
              <CotizadorView
                cotizadorState={cotizadorState}
                activeRecords={activeCotizadorRecords}
                activeHistoryEntry={activeCotizadorHistory}
                compartidaRecords={enrichedBySource.todas}
                osfaRecords={activeOsfaRecords}
                defaultRentaMinima={rentaMinima}
                isAdmin={session.isAdmin}
                onOpenUploadModal={() => setCotizadorModalOpen(true)}
              />
            )}

            {view === 'informe-ejecutivo' && (
              <ExecutiveReportView
                filteredRows={filteredRows}
                allRows={enrichedAll}
                filters={filters}
                metrics={metrics}
                rentaMinima={rentaMinima}
                activeSource={activeSource}
              />
            )}

            {view === 'pedido-laboratorio' && (
              <LabRequestView
                activeSource={activeSource}
                onChangeSource={handleChangeSource}
                enrichedBySource={enrichedBySource}
                rentaMinima={rentaMinima}
              />
            )}

            {view === 'lista-precios' && (
              <ListaPreciosView
                state={listaPreciosState}
                userEmail={session.email}
                isAdmin={session.isAdmin}
                equivalences={equivalences}
                onSaveState={handleSaveListaPrecios}
              />
            )}

            {view === 'resumen-saldos' && (
              <ResumenSaldosView
                state={resumenSaldosState}
                listaRecords={listaPreciosState.records}
                cotizadorRecords={activeCotizadorRecords}
                compartidaRecords={enrichedBySource.compartida}
                dadseRecords={enrichedBySource.dadse}
                osfaRecords={activeOsfaRecords}
                equivalences={equivalences}
                userEmail={session.email}
                initialTrafficFilter={saldosTrafficFilter}
                onSaveState={handleSaveResumenSaldos}
                onUpdateRow={handleUpdateSaldoRow}
              />
            )}

            {view === 'revisar-datos' && (
              <QualityReviewView
                allRows={enrichedAll}
                activeSource={activeSource}
                onChangeSource={handleChangeSource}
                sourceAlertCounts={sourceAlertCounts}
                selectedCliente={qaClienteFilter}
                onSelectCliente={setQaClienteFilter}
                onEditRow={(row) => setEditingRow(row)}
              />
            )}

            {view === 'control-verificacion' && (
              <ControlVerificationView
                allRows={enrichedAll}
                equivalences={equivalences}
                activeSource={activeSource}
                onChangeSource={handleChangeSource}
                sourceCounts={sourceCounts}
                activeCargaId={
                  activeSource === 'todas'
                    ? 'Múltiples vigencias'
                    : sources[activeSource].activeCargaId
                }
                historicalCount={
                  activeSource === 'todas'
                    ? totalHistoricalCount
                    : sources[activeSource].historicalRecords.length
                }
                excludedPre2026Count={excludedPre2026BySource[activeSource]}
                onViewClientIssues={(cliente) => {
                  setQaClienteFilter(cliente);
                  navigate('revisar-datos');
                }}
              />
            )}

            {view === 'administracion' && session.isAdmin && (
              <AdminView
                rentaMinima={rentaMinima}
                rentaMinimaRules={rentaMinimaRules}
                onUpdateRentaMinima={handleUpdateRentaMinima}
                equivalences={equivalences}
                onSaveEquivalences={handleSaveEquivalences}
                sources={sources}
                osfaState={osfaState}
                onRevertHistory={handleRevertHistory}
                onPurgeOldHistory={handlePurgeOldHistory}
                onOpenUpdateModal={(src) => setModalSource(src)}
                onResetSeed={handleResetSeed}
                totalClientesCompartida={compartidaClientesCount}
                excludedPre2026BySource={{
                  compartida: excludedPre2026BySource.compartida,
                  osfa: excludedPre2026BySource.osfa,
                  dadse: excludedPre2026BySource.dadse,
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* Admin-only per-source Excel Import Modal */}
      {session.isAdmin && modalSource && (
        <UpdateBaseModal
          isOpen={Boolean(modalSource)}
          source={modalSource}
          onClose={() => setModalSource(null)}
          existingRecords={rawActiveRecordsBySource[modalSource]}
          existingOsfaRecords={rawActiveOsfaRecords}
          equivalences={equivalences}
          onConfirmImport={handleConfirmImport}
          onConfirmOsfaImport={handleConfirmOsfaImport}
        />
      )}

      {/* Admin-only Daily COTIZADOR Excel Import Modal */}
      {session.isAdmin && cotizadorModalOpen && (
        <CotizadorUploadModal
          isOpen={cotizadorModalOpen}
          onClose={() => setCotizadorModalOpen(false)}
          existingActiveRecords={activeCotizadorRecords}
          equivalences={equivalences}
          onConfirmImport={handleConfirmCotizadorImport}
        />
      )}

      {/* Manual Comparative Entry Modal (all @meta.com.ar users, strictly Base compartida) */}
      {activeSource === 'compartida' && manualModalOpen && (
        <ManualEntryModal
          isOpen={manualModalOpen}
          onClose={() => setManualModalOpen(false)}
          userEmail={session.email}
          existingClientes={buildUniqueClientsList(activeRecordsBySource.compartida, equivalences)}
          laboratorios={buildProductLaboratoriosList(enrichedBySource.compartida)}
          ganadores={buildUniqueGanadoresList(enrichedBySource.compartida)}
          cotizadorRecords={activeCotizadorRecords}
          existingRecords={rawActiveRecordsBySource.compartida}
          equivalences={equivalences}
          onSave={handleSaveManualEntry}
        />
      )}

      {/* AI Comparative Upload Modal (all @meta.com.ar users, strictly Base compartida) */}
      {activeSource === 'compartida' && aiModalOpen && (
        <AiUploadModal
          isOpen={aiModalOpen}
          onClose={() => setAiModalOpen(false)}
          userEmail={session.email}
          existingClientes={buildUniqueClientsList(activeRecordsBySource.compartida, equivalences)}
          laboratorios={buildProductLaboratoriosList(enrichedBySource.compartida)}
          ganadores={buildUniqueGanadoresList(enrichedBySource.compartida)}
          cotizadorRecords={activeCotizadorRecords}
          existingRecords={rawActiveRecordsBySource.compartida}
          equivalences={equivalences}
          onSave={handleSaveAiEntry}
        />
      )}

      {/* Unlimited In-Place Row Edit Modal (all @meta.com.ar users, strictly Base compartida) */}
      {editingRow && (editingRow.source === 'compartida' || (!editingRow.source && activeSource === 'compartida')) && (
        <EditRowModal
          key={`${editingRow.id}-${editingRow.editadoFecha ?? ''}`}
          record={editingRow}
          userEmail={session.email}
          existingClientes={buildUniqueClientsList(activeRecordsBySource.compartida, equivalences)}
          laboratorios={buildProductLaboratoriosList(enrichedBySource.compartida)}
          ganadores={buildUniqueGanadoresList(enrichedBySource.compartida)}
          cotizadorRecords={activeCotizadorRecords}
          equivalences={equivalences}
          onClose={() => setEditingRow(null)}
          onAcceptEdit={handleSaveEditedRow}
        />
      )}
    </div>
  );
}
