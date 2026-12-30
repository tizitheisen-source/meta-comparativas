import { useMemo, useState } from 'react';
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import {
  CotizadorDatabaseState,
  CotizadorLoadHistoryEntry,
  CotizadorRecord,
  EnrichedTenderRecord,
  OsfaRecord,
} from '../types';
import {
  buildMarketReferenceMap,
  COSTO_ESTIMATIVO_NOTA,
  isExcludedSelectorLaboratory,
  normalizeMonodrogaKey,
  normalizeTextKey,
} from '../utils/calculations';
import { exportCotizadorToExcel } from '../utils/excel';
import {
  formatCurrencyARS,
  formatDateAR,
  formatDateTimeAR,
  formatNumberAR,
  formatPercentAR,
} from '../utils/format';

interface CotizadorViewProps {
  cotizadorState: CotizadorDatabaseState;
  activeRecords: CotizadorRecord[];
  activeHistoryEntry: CotizadorLoadHistoryEntry | null;
  compartidaRecords: EnrichedTenderRecord[]; // Base compartida + DADSE
  osfaRecords?: OsfaRecord[];
  defaultRentaMinima: number;
  isAdmin: boolean;
  onOpenUploadModal: () => void;
}

type EstadoFiltro = 'VIGENTES' | 'NO_VIGENTES' | 'TODOS';

export function CotizadorView({
  cotizadorState,
  activeRecords,
  activeHistoryEntry,
  compartidaRecords,
  osfaRecords = [],
  defaultRentaMinima,
  isAdmin,
  onOpenUploadModal,
}: CotizadorViewProps) {
  const [busqueda, setBusqueda] = useState('');
  const [lista, setLista] = useState('');
  const [laboratorio, setLaboratorio] = useState('');
  const [monodroga, setMonodroga] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoFiltro>('VIGENTES');
  const [showMarketRef, setShowMarketRef] = useState(true);
  const [rentaPctInput, setRentaPctInput] = useState<string>(
    String(Math.round(defaultRentaMinima * 1000) / 10)
  );
  const [cantidadInput, setCantidadInput] = useState<string>('1');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [showHistory, setShowHistory] = useState(false);

  const parsedRentaRatio = useMemo(() => {
    const num = Number(rentaPctInput.replace(',', '.'));
    if (!Number.isFinite(num) || num < 0 || num >= 95) return defaultRentaMinima;
    return num / 100;
  }, [rentaPctInput, defaultRentaMinima]);

  const parsedCantidad = useMemo(() => {
    const num = Number(cantidadInput.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return 1;
    return num;
  }, [cantidadInput]);

  // Build unified pool: active rows from activeCargaId + distinct historical rows marked non-current
  const activeIdSet = useMemo(() => new Set(activeRecords.map((r) => r.id)), [activeRecords]);

  const nonCurrentHistoricalRecords = useMemo(() => {
    const seenCodes = new Set(
      activeRecords.map((r) => `${r.codigo.toUpperCase()}::${r.detalle.toUpperCase()}::${r.lista}`)
    );
    const out: CotizadorRecord[] = [];
    const added = new Set<string>();
    for (let i = cotizadorState.historicalRecords.length - 1; i >= 0; i--) {
      const r = cotizadorState.historicalRecords[i];
      if (activeIdSet.has(r.id) || r.vigente) continue;
      const key = `${r.codigo.toUpperCase()}::${r.detalle.toUpperCase()}::${r.lista}`;
      if (seenCodes.has(key) || added.has(key)) continue;
      added.add(key);
      out.push({ ...r, vigente: false });
    }
    return out;
  }, [cotizadorState.historicalRecords, activeRecords, activeIdSet]);

  const pool = useMemo(() => {
    if (estadoFiltro === 'VIGENTES') return activeRecords;
    if (estadoFiltro === 'NO_VIGENTES') return nonCurrentHistoricalRecords;
    return [...activeRecords, ...nonCurrentHistoricalRecords];
  }, [estadoFiltro, activeRecords, nonCurrentHistoricalRecords]);

  const listas = useMemo(
    () => Array.from(new Set(pool.map((r) => r.lista).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es-AR')),
    [pool]
  );

  const laboratorios = useMemo(
    () =>
      Array.from(
        new Set(
          pool
            .map((r) => r.laboratorio)
            .filter((lab) => Boolean(lab) && !isExcludedSelectorLaboratory(lab))
        )
      ).sort((a, b) => a.localeCompare(b, 'es-AR')),
    [pool]
  );

  const monodrogas = useMemo(
    () => Array.from(new Set(pool.map((r) => r.monodroga).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es-AR')),
    [pool]
  );

  const marketRefMap = useMemo(
    () => buildMarketReferenceMap(compartidaRecords, osfaRecords),
    [compartidaRecords, osfaRecords]
  );

  const filtered = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return pool.filter((r) => {
      if (lista && r.lista !== lista) return false;
      if (laboratorio && r.laboratorio !== laboratorio) return false;
      if (monodroga && r.monodroga !== monodroga) return false;
      if (q) {
        const hay = `${r.codigo} ${r.detalle} ${r.monodroga} ${r.laboratorio} ${r.lista}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pool, lista, laboratorio, monodroga, busqueda]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const uniqueLabsCount = useMemo(
    () => new Set(activeRecords.map((r) => r.laboratorio).filter(Boolean)).size,
    [activeRecords]
  );
  const uniqueDrugsCount = useMemo(
    () => new Set(activeRecords.map((r) => r.monodrogaNorm || normalizeMonodrogaKey(r.monodroga)).filter(Boolean)).size,
    [activeRecords]
  );

  const resetFilters = () => {
    setBusqueda('');
    setLista('');
    setLaboratorio('');
    setMonodroga('');
    setEstadoFiltro('VIGENTES');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="meta-label text-[#0070B8]">Catálogo diario y simulación</span>
            {cotizadorState.activeCargaId && (
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-white border border-[#D8E2EC] text-[#566885]">
                carga_id: {cotizadorState.activeCargaId}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-[#162C56] tracking-tight">
            COTIZADOR / SIMULADOR
          </h1>
          <p className="text-sm text-[#566885] mt-1">
            Costos vigentes diarios de marcas y monodrogas, simulador de precio de venta y cruce
            automático con Comparativas, OSFA y DADSE.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            disabled={cotizadorState.history.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#D8E2EC] text-[#162C56] hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Historial ({cotizadorState.history.length})</span>
          </button>
          <button
            type="button"
            onClick={() => exportCotizadorToExcel(filtered, cotizadorState.activeCargaId)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#D8E2EC] text-[#162C56] hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exportar Excel</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              title="Actualizar costos diarios de marcas y monodrogas"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>COTIZADOR</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#D8E2EC] rounded-lg p-4">
          <div className="meta-label text-[#566885]">Productos vigentes</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#162C56] mt-1">
            {formatNumberAR(activeRecords.length)}
          </div>
          <div className="text-[11px] text-[#566885] mt-1">
            No vigentes en histórico:{' '}
            <strong className="font-mono text-[#162C56]">
              {formatNumberAR(nonCurrentHistoricalRecords.length)}
            </strong>
          </div>
        </div>

        <div className="bg-white border border-[#D8E2EC] rounded-lg p-4">
          <div className="meta-label text-[#566885]">Laboratorios depurados</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#162C56] mt-1">
            {formatNumberAR(uniqueLabsCount)}
          </div>
          <div className="text-[11px] text-[#566885] mt-1">Nomenclador único aplicado</div>
        </div>

        <div className="bg-white border border-[#D8E2EC] rounded-lg p-4">
          <div className="meta-label text-[#566885]">Monodrogas disponibles</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#162C56] mt-1">
            {formatNumberAR(uniqueDrugsCount)}
          </div>
          <div className="text-[11px] text-[#566885] mt-1">Cruzan con Comparativas, OSFA y DADSE</div>
        </div>

        <div className="bg-white border border-[#D8E2EC] rounded-lg p-4">
          <div className="meta-label text-[#566885]">Última vigencia</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#162C56] mt-1.5">
            {activeHistoryEntry ? formatDateTimeAR(activeHistoryEntry.fecha) : 'Sin cargar'}
          </div>
          <div className="text-[11px] text-[#566885] mt-1 truncate">
            {activeHistoryEntry ? activeHistoryEntry.nombreArchivo : 'Esperando actualización diaria'}
          </div>
        </div>
      </div>

      {/* Optional History Drawer */}
      {showHistory && cotizadorState.history.length > 0 && (
        <div className="bg-white border border-[#D8E2EC] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#D8E2EC] bg-[#F8FAFC] flex items-center justify-between">
            <div className="text-xs font-bold text-[#162C56]">
              Historial de cargas del COTIZADOR (sin borrado físico)
            </div>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-xs font-semibold text-[#0070B8] hover:underline cursor-pointer"
            >
              Ocultar
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-[#D8E2EC] text-[11px] text-[#566885]">
                  <th className="py-2 px-3">carga_id</th>
                  <th className="py-2 px-3">Fecha / hora</th>
                  <th className="py-2 px-3">Usuario</th>
                  <th className="py-2 px-3">Archivo</th>
                  <th className="py-2 px-3 text-right">Leídas</th>
                  <th className="py-2 px-3 text-right">Nuevos</th>
                  <th className="py-2 px-3 text-right">Act. costo</th>
                  <th className="py-2 px-3 text-right">No vigentes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cotizadorState.history.map((h) => (
                  <tr
                    key={h.cargaId}
                    className={
                      h.cargaId === cotizadorState.activeCargaId ? 'bg-[#F0F7FC]' : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2 px-3 font-mono text-[11px] font-semibold text-[#162C56] whitespace-nowrap">
                      {h.cargaId}
                      {h.cargaId === cotizadorState.activeCargaId && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-[#82C31A] text-[#162C56] text-[10px] font-bold">
                          Activa
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                      {formatDateTimeAR(h.fecha)}
                    </td>
                    <td className="py-2 px-3 text-[#566885] whitespace-nowrap">{h.usuario}</td>
                    <td className="py-2 px-3 text-[#162C56] max-w-[220px] truncate" title={h.nombreArchivo}>
                      {h.nombreArchivo}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNumberAR(h.filasLeidas)}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#3A5E3B]">
                      {formatNumberAR(h.productosNuevos)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0070B8]">
                      {formatNumberAR(h.costosActualizados)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#566885]">
                      {formatNumberAR(h.codigosNoVigentes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Simulator Controls + Filters */}
      <div className="bg-white border border-[#D8E2EC] rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#D8E2EC]">
          <div className="flex items-center gap-2 text-xs font-bold text-[#162C56]">
            <Calculator className="w-4 h-4 text-[#0070B8]" aria-hidden="true" />
            <span>Simulador de precio de venta (sin modificar costos base)</span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <span className="text-[#566885] font-medium">Renta objetivo (%)</span>
              <input
                type="number"
                min={0}
                max={90}
                step={0.5}
                value={rentaPctInput}
                onChange={(e) => setRentaPctInput(e.target.value)}
                className="w-20 px-2.5 py-1.5 border border-[#D8E2EC] rounded-md font-mono font-semibold text-[#162C56] text-right focus:outline-none focus:border-[#0070B8]"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-[#566885] font-medium">Cantidad (unid.)</span>
              <input
                type="number"
                min={1}
                step={1}
                value={cantidadInput}
                onChange={(e) => setCantidadInput(e.target.value)}
                className="w-24 px-2.5 py-1.5 border border-[#D8E2EC] rounded-md font-mono font-semibold text-[#162C56] text-right focus:outline-none focus:border-[#0070B8]"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-[#162C56] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showMarketRef}
                onChange={(e) => setShowMarketRef(e.target.checked)}
                className="rounded border-[#D8E2EC]"
              />
              <span>Ref. Mercado (PCIO 1)</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-[#566885] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar código, monodroga, detalle o laboratorio..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D8E2EC] rounded-md bg-white text-[#162C56] focus:outline-none focus:border-[#0070B8]"
            />
          </div>

          <select
            value={lista}
            onChange={(e) => {
              setLista(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por lista"
            className="px-3 py-2 text-xs border border-[#D8E2EC] rounded-md bg-white text-[#162C56] focus:outline-none focus:border-[#0070B8]"
          >
            <option value="">Lista: Todas</option>
            {listas.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            value={laboratorio}
            onChange={(e) => {
              setLaboratorio(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por laboratorio"
            className="px-3 py-2 text-xs border border-[#D8E2EC] rounded-md bg-white text-[#162C56] focus:outline-none focus:border-[#0070B8]"
          >
            <option value="">Laboratorio: Todos</option>
            {laboratorios.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            value={monodroga}
            onChange={(e) => {
              setMonodroga(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por monodroga"
            className="px-3 py-2 text-xs border border-[#D8E2EC] rounded-md bg-white text-[#162C56] focus:outline-none focus:border-[#0070B8]"
          >
            <option value="">Monodroga: Todas</option>
            {monodrogas.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="overflow-x-auto max-w-full">
            <div className="inline-flex items-center gap-1 bg-[#F0F4F8] p-1 rounded-md min-w-max">
              {(
                [
                  ['VIGENTES', `Vigentes (${formatNumberAR(activeRecords.length)})`],
                  ['NO_VIGENTES', `No vigentes (${formatNumberAR(nonCurrentHistoricalRecords.length)})`],
                  ['TODOS', 'Todos'],
                ] as [EstadoFiltro, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setEstadoFiltro(key);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    estadoFiltro === key
                      ? 'bg-white text-[#162C56] shadow-xs'
                      : 'text-[#566885] hover:text-[#162C56]'
                  }`}
                >
                {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[#566885] tabular-nums">
              {formatNumberAR(filtered.length)} producto{filtered.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-[#0070B8] hover:text-[#0B4F8A] font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Limpiar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Empty State or Table */}
      {cotizadorState.historicalRecords.length === 0 ? (
        <div className="bg-white border border-[#D8E2EC] rounded-lg p-12 text-center">
          <Calculator className="w-10 h-10 text-[#0070B8]/40 mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#162C56]">
            Todavía no se cargó la base diaria del COTIZADOR
          </h2>
          <p className="text-sm text-[#566885] mt-1 max-w-md mx-auto">
            {isAdmin
              ? 'Usá el botón azul "COTIZADOR" para subir el Excel diario de costos de marcas y monodrogas.'
              : 'Cuando un administrador cargue la actualización diaria del COTIZADOR, vas a poder consultar costos y simular precios desde acá.'}
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>COTIZADOR</span>
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-[#D8E2EC] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-[#D8E2EC] text-[11px] font-semibold text-[#566885]">
                  <th className="py-2.5 px-3 whitespace-nowrap">Estado</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Lista</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Código</th>
                  <th className="py-2.5 px-3">Monodroga / Detalle</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Laboratorio</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Costo est. ($)</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    Pcio. sim. ({formatPercentAR(parsedRentaRatio, 1)})
                  </th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    Total ({formatNumberAR(parsedCantidad)} u.)
                  </th>
                  {showMarketRef && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Referencia de precio
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {pageRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={showMarketRef ? 9 : 8}
                      className="py-8 px-4 text-center text-[#566885]"
                    >
                      No hay productos que coincidan con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  pageRows.map((row) => {
                    const pcioSim =
                      row.costo !== null && row.costo > 0
                        ? row.costo / (1 - parsedRentaRatio)
                        : null;
                    const totalSim = pcioSim !== null ? pcioSim * parsedCantidad : null;
                    const ref = showMarketRef
                      ? marketRefMap.get(row.monodrogaNorm || normalizeMonodrogaKey(row.monodroga))
                      : undefined;
                    const labDiffers =
                      row.laboratorioOriginal &&
                      normalizeTextKey(row.laboratorioOriginal) !== row.laboratorio;

                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          row.vigente ? '' : 'opacity-70 bg-slate-50/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {row.vigente ? (
                            <span className="inline-block text-[11px] font-bold text-[#3A5E3B]">
                              Vigente
                            </span>
                          ) : (
                            <span className="inline-block text-[11px] font-medium text-[#566885]">
                              No vigente
                            </span>
                          )}
                          <div className="text-[10px] font-mono text-[#566885]">
                            {formatDateAR(row.fechaVigencia)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] font-medium text-[#566885] whitespace-nowrap">
                          {row.lista || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#162C56] whitespace-nowrap">
                          {row.codigo || '—'}
                        </td>
                        <td className="py-2.5 px-3 max-w-[300px]">
                          <div className="font-semibold text-[#162C56] truncate" title={row.monodroga}>
                            {row.monodroga || '—'}
                          </div>
                          <div className="text-[11px] text-[#566885] truncate" title={row.detalle}>
                            {row.detalle}
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 text-[#162C56] whitespace-nowrap"
                          title={
                            labDiffers
                              ? `Valor original en Excel: "${row.laboratorioOriginal}"`
                              : undefined
                          }
                        >
                          {row.laboratorio || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(row.costo)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-semibold text-[#0070B8] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(pcioSim)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-bold text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(totalSim)}
                        </td>
                        {showMarketRef && (
                          <td className="py-2.5 px-3 text-right align-top">
                            {ref ? (
                              <div
                                className="leading-tight"
                                title={`${ref.ganador || ref.lab1}${ref.proceso ? ` · ${ref.proceso}` : ''}${ref.cliente ? ` · ${ref.cliente}` : ''}${ref.fApertura ? ` · ${formatDateAR(ref.fApertura)}` : ''}`}
                              >
                                <div className="font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                                  {formatCurrencyARS(ref.pcio1)}
                                </div>
                                <div className="text-[10px] text-[#566885] truncate max-w-[160px] print:max-w-none print:whitespace-normal ml-auto mt-0.5">
                                  {ref.ganador || ref.lab1}
                                </div>
                                {ref.fApertura && (
                                  <div className="text-[10px] font-mono text-[#566885]/85 tabular-nums print:text-[#566885] print:whitespace-nowrap">
                                    {formatDateAR(ref.fApertura)}
                                  </div>
                                )}
                                {ref.proceso && (
                                  <div className="text-[10px] font-mono font-semibold text-[#0070B8] leading-snug max-w-[175px] break-words print:max-w-none print:whitespace-normal ml-auto mt-0.5">
                                    {ref.proceso}
                                  </div>
                                )}
                                {ref.cliente && (
                                  <div className="text-[9.5px] text-[#566885] leading-tight max-w-[175px] break-words print:max-w-none print:whitespace-normal ml-auto">
                                    {ref.cliente}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#566885]">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2 border-t border-[#D8E2EC] bg-[#F8FAFC] text-[11px] text-[#566885]">
            {COSTO_ESTIMATIVO_NOTA}
          </div>

          <div className="px-4 py-3 border-t border-[#D8E2EC] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3 text-xs text-[#566885]">
            <div className="flex items-center gap-3 tabular-nums">
              <span>
                Página <strong className="text-[#162C56]">{safePage}</strong> de {totalPages} ·{' '}
                Mostrando {pageRows.length} de {formatNumberAR(filtered.length)}
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Filas por página"
                className="px-2 py-1 border border-[#D8E2EC] rounded bg-white text-[#162C56] text-[11px]"
              >
                <option value={25}>25 / pág.</option>
                <option value={50}>50 / pág.</option>
                <option value={100}>100 / pág.</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded border border-[#D8E2EC] bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Página anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded border border-[#D8E2EC] bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Página siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
