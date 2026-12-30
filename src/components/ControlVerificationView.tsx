import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Printer,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { CORDOBA_2026_EXPECTED } from '../data/seedData';
import {
  DATA_SOURCE_LABELS,
  EnrichedTenderRecord,
  EquivalenceRule,
  SOURCE_FILTER_LABELS,
  SourceFilterId,
} from '../types';
import { buildClientSummary, computeDashboardMetrics, MIN_ANALYSIS_YEAR } from '../utils/calculations';
import {
  formatCurrencyARS,
  formatDateAR,
  formatNumberAR,
  formatPercentAR,
} from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface ControlVerificationViewProps {
  allRows: EnrichedTenderRecord[];
  equivalences: EquivalenceRule[];
  activeSource: SourceFilterId;
  onChangeSource: (source: SourceFilterId) => void;
  sourceCounts: Record<SourceFilterId, number>;
  activeCargaId: string | null;
  historicalCount: number;
  excludedPre2026Count: number;
  onViewClientIssues: (cliente: string) => void;
}

const SOURCE_ORDER: SourceFilterId[] = ['compartida', 'osfa', 'dadse', 'todas'];

interface CheckItem {
  indicador: string;
  esperado: string;
  calculado: string;
  coincide: boolean;
}

export function ControlVerificationView({
  allRows,
  equivalences,
  activeSource,
  onChangeSource,
  sourceCounts,
  activeCargaId,
  historicalCount,
  excludedPre2026Count,
  onViewClientIssues,
}: ControlVerificationViewProps) {
  const sourceLabel = SOURCE_FILTER_LABELS[activeSource];
  const showOrigen = activeSource === 'todas';
  const [showOnlyPending, setShowOnlyPending] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [refExpanded, setRefExpanded] = useState(false);
  const [selectedRefCliente, setSelectedRefCliente] = useState<string>('');
  const [selectedRefAnio, setSelectedRefAnio] = useState<number | 'TODOS'>(MIN_ANALYSIS_YEAR);

  const clientSummary = useMemo(
    () => buildClientSummary(allRows, equivalences),
    [allRows, equivalences]
  );

  const refClientes = useMemo(
    () =>
      Array.from(new Set(allRows.map((r) => r.nombreCliente).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'es-AR')
      ),
    [allRows]
  );

  const refAnios = useMemo(
    () =>
      Array.from(
        new Set(allRows.filter((r) => r.anio >= MIN_ANALYSIS_YEAR).map((r) => r.anio))
      ).sort((a, b) => b - a),
    [allRows]
  );

  const effectiveRefCliente = useMemo(() => {
    if (selectedRefCliente && refClientes.includes(selectedRefCliente)) return selectedRefCliente;
    if (
      (activeSource === 'compartida' || activeSource === 'todas') &&
      refClientes.includes(CORDOBA_2026_EXPECTED.cliente)
    ) {
      return CORDOBA_2026_EXPECTED.cliente;
    }
    return refClientes[0] ?? '';
  }, [selectedRefCliente, refClientes, activeSource]);

  const effectiveRefAnio = useMemo<number | 'TODOS'>(() => {
    if (selectedRefAnio === 'TODOS') return 'TODOS';
    if (refAnios.includes(selectedRefAnio)) return selectedRefAnio;
    return refAnios.includes(MIN_ANALYSIS_YEAR) ? MIN_ANALYSIS_YEAR : 'TODOS';
  }, [selectedRefAnio, refAnios]);

  const isCordoba2026Reference =
    (activeSource === 'compartida' || activeSource === 'todas') &&
    effectiveRefCliente === CORDOBA_2026_EXPECTED.cliente &&
    effectiveRefAnio === CORDOBA_2026_EXPECTED.anio;

  const refRows = useMemo(
    () =>
      allRows.filter((r) => {
        if (effectiveRefCliente && r.nombreCliente !== effectiveRefCliente) return false;
        if (effectiveRefAnio !== 'TODOS' && r.anio !== effectiveRefAnio) return false;
        return true;
      }),
    [allRows, effectiveRefCliente, effectiveRefAnio]
  );

  const m = useMemo(() => computeDashboardMetrics(refRows), [refRows]);
  const refPendingCount = useMemo(() => refRows.filter((r) => r.tieneAlerta).length, [refRows]);

  // Per-client QA counts, exact date range, and source origins derived from enriched active rows
  const clientRows = useMemo(() => {
    const metaByClient = new Map<
      string,
      {
        revisarPrecio: number;
        revisarCantidad: number;
        pendientes: number;
        fechaMin: string;
        fechaMax: string;
        origenes: Set<string>;
      }
    >();
    for (const row of allRows) {
      const entry = metaByClient.get(row.nombreCliente) ?? {
        revisarPrecio: 0,
        revisarCantidad: 0,
        pendientes: 0,
        fechaMin: '',
        fechaMax: '',
        origenes: new Set<string>(),
      };
      if (row.tieneAlerta) {
        entry.pendientes += 1;
        if (row.revisarPrecio) entry.revisarPrecio += 1;
        if (row.revisarCantidad) entry.revisarCantidad += 1;
      }
      if (row.fApertura) {
        if (!entry.fechaMin || row.fApertura < entry.fechaMin) entry.fechaMin = row.fApertura;
        if (!entry.fechaMax || row.fApertura > entry.fechaMax) entry.fechaMax = row.fApertura;
      }
      entry.origenes.add(
        row.source ? DATA_SOURCE_LABELS[row.source] : 'Base compartida'
      );
      metaByClient.set(row.nombreCliente, entry);
    }

    return clientSummary.map((c) => {
      const meta = metaByClient.get(c.nombreCliente) ?? {
        revisarPrecio: 0,
        revisarCantidad: 0,
        pendientes: 0,
        fechaMin: '',
        fechaMax: '',
        origenes: new Set<string>(),
      };
      return {
        ...c,
        revisarPrecio: meta.revisarPrecio,
        revisarCantidad: meta.revisarCantidad,
        pendientes: meta.pendientes,
        fechaMin: meta.fechaMin,
        fechaMax: meta.fechaMax,
        origenes: Array.from(meta.origenes),
      };
    });
  }, [allRows, clientSummary]);

  const clientsWithPendingCount = useMemo(
    () => clientRows.filter((c) => c.pendientes > 0).length,
    [clientRows]
  );

  const totalPendingRows = useMemo(
    () => clientRows.reduce((acc, c) => acc + c.pendientes, 0),
    [clientRows]
  );

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toUpperCase();
    return clientRows.filter((c) => {
      if (showOnlyPending && c.pendientes === 0) return false;
      if (!q) return true;
      if (c.nombreCliente.toUpperCase().includes(q)) return true;
      return c.originales.some((orig) => orig.toUpperCase().includes(q));
    });
  }, [clientRows, showOnlyPending, clientSearch]);

  const checks: CheckItem[] = [
    {
      indicador: 'Cantidad de procesos',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.procesos),
      calculado: formatNumberAR(m.procesos),
      coincide: m.procesos === CORDOBA_2026_EXPECTED.procesos,
    },
    {
      indicador: 'Cantidad de renglones cotizados',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.renglones),
      calculado: formatNumberAR(m.cotizados),
      coincide: m.cotizados === CORDOBA_2026_EXPECTED.renglones,
    },
    {
      indicador: 'Renglones ganados (META)',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.ganados),
      calculado: formatNumberAR(m.ganados),
      coincide: m.ganados === CORDOBA_2026_EXPECTED.ganados,
    },
    {
      indicador: 'Renglones perdidos',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.perdidos),
      calculado: formatNumberAR(m.perdidos),
      coincide: m.perdidos === CORDOBA_2026_EXPECTED.perdidos,
    },
    {
      indicador: 'Efectividad',
      esperado: formatPercentAR(CORDOBA_2026_EXPECTED.efectividad),
      calculado: formatPercentAR(m.efectividad),
      coincide: Math.abs(m.efectividad - CORDOBA_2026_EXPECTED.efectividad) < 0.001,
    },
    {
      indicador: 'Total ofertado',
      esperado: formatCurrencyARS(CORDOBA_2026_EXPECTED.totalOfertado),
      calculado: formatCurrencyARS(m.totalOfertado),
      coincide: Math.abs(m.totalOfertado - CORDOBA_2026_EXPECTED.totalOfertado) < 0.01,
    },
    {
      indicador: 'Importe ganado',
      esperado: formatCurrencyARS(CORDOBA_2026_EXPECTED.importeGanado),
      calculado: formatCurrencyARS(m.importeGanado),
      coincide: Math.abs(m.importeGanado - CORDOBA_2026_EXPECTED.importeGanado) < 0.01,
    },
    {
      indicador: 'Perdidos con renta objetivo positiva',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.perdidosRentaPositiva),
      calculado: formatNumberAR(m.perdidosRentaPositiva),
      coincide: m.perdidosRentaPositiva === CORDOBA_2026_EXPECTED.perdidosRentaPositiva,
    },
    {
      indicador: 'Perdidos con renta objetivo negativa',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.perdidosRentaNegativa),
      calculado: formatNumberAR(m.perdidosRentaNegativa),
      coincide: m.perdidosRentaNegativa === CORDOBA_2026_EXPECTED.perdidosRentaNegativa,
    },
    {
      indicador: 'Perdidos por menos del 1%',
      esperado: formatNumberAR(CORDOBA_2026_EXPECTED.perdidosMenos1Pct),
      calculado: formatNumberAR(m.perdidosMenos1Pct),
      coincide: m.perdidosMenos1Pct === CORDOBA_2026_EXPECTED.perdidosMenos1Pct,
    },
  ];

  const winnerChecks = CORDOBA_2026_EXPECTED.primerosPuestos.map((exp) => {
    const found = m.primerosPuestos.find((p) => p.oferente === exp.oferente);
    const calcQty = found?.cantidad ?? 0;
    return {
      oferente: exp.label,
      esperado: exp.cantidad,
      calculado: calcQty,
      coincide: calcQty === exp.cantidad,
    };
  });

  const allOk =
    checks.every((c) => c.coincide) && winnerChecks.every((w) => w.coincide);

  return (
    <div className="space-y-6">
      <PrintHeader
        titulo={`Control / Verificación — ${sourceLabel}`}
        periodo="Desde 2026 (≥ 2026)"
        origen={sourceLabel}
        subtitulo={
          showOnlyPending
            ? 'Alcance: solo clientes con pendientes de revisión'
            : `${formatNumberAR(clientRows.length)} clientes únicos vigentes`
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight">
            Control / Verificación
            {activeSource !== 'compartida' && (
              <span className="text-[#0070B8] font-normal"> · {sourceLabel}</span>
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {showOrigen ? (
              <>
                Auditoría consolidada de padrón, pendientes de revisión y vigencia sobre{' '}
                <strong>todas las bases</strong> (almacenamiento aislado por origen).
              </>
            ) : (
              <>
                Auditoría de padrón de clientes, vigencia, preservación histórica y alertas de
                calidad para <strong>{sourceLabel}</strong>.
              </>
            )}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            Diagnóstico de padrón (≥ {MIN_ANALYSIS_YEAR}):{' '}
            <strong className="text-[#162C56]">{formatNumberAR(clientRows.length)}</strong>{' '}
            clientes únicos vigentes ({formatNumberAR(allRows.length)} registros activos ·{' '}
            {formatNumberAR(historicalCount)} históricos preservados)
          </p>
          {excludedPre2026Count > 0 && (
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              Corte temporal vigente: <strong className="text-[#162C56]">{formatNumberAR(excludedPre2026Count)}</strong>{' '}
              {excludedPre2026Count === 1
                ? 'fila anterior a 2026 se conserva'
                : 'filas anteriores a 2026 se conservan'}{' '}
              sin borrarse en la base, excluida del análisis activo.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isCordoba2026Reference && (
            <div
              className={`inline-flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-md border ${
                allOk
                  ? 'bg-[#E6F2FA] text-[#0070B8] border-[#0070B8]/30'
                  : 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
              }`}
            >
              {allOk ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Referencia Córdoba 2026 verificada</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Diferencias detectadas frente a referencia</span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* Independent Source Switcher */}
      <div className="flex flex-wrap items-center gap-2 print-screen-only">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 mr-1">
          <Database className="w-3.5 h-3.5 text-[#0070B8]" aria-hidden="true" />
          <span>Base auditada:</span>
        </span>
        <div className="overflow-x-auto max-w-full">
          <div className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-md min-w-max">
            {SOURCE_ORDER.map((src) => {
              const active = activeSource === src;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => onChangeSource(src)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#162C56] text-white'
                      : 'text-slate-700 hover:text-[#162C56]'
                  }`}
                >
                  {SOURCE_FILTER_LABELS[src]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {activeSource !== 'compartida' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 print-avoid-break">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">carga_id vigente</div>
            <div className="text-sm font-semibold text-[#162C56] font-mono mt-1.5 truncate">
              {activeCargaId || 'Sin cargas'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Puntero de vigencia activo</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Filas vigentes</div>
            <div className="text-2xl font-semibold text-[#162C56] font-mono tabular-nums mt-1">
              {formatNumberAR(allRows.length)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {formatNumberAR(clientRows.length)} clientes únicos
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Histórico preservado</div>
            <div className="text-2xl font-semibold text-[#0070B8] font-mono tabular-nums mt-1">
              {formatNumberAR(historicalCount)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Sin eliminación de filas</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Pendientes de revisión</div>
            <div className="text-2xl font-semibold text-[#D97706] font-mono tabular-nums mt-1">
              {formatNumberAR(totalPendingRows)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              En {formatNumberAR(clientsWithPendingCount)} clientes
            </div>
          </div>
        </div>
      )}

      {/* PRIMARY: Full deduplicated client directory for audit */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#162C56]">
              Padrón completo de clientes únicos en base
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {showOnlyPending
                ? 'Mostrando únicamente clientes con al menos 1 fila vigente marcada para revisión.'
                : 'Deduplicado con equivalencias aplicadas, sin límites ni filtros de período.'}
            </p>
          </div>
          <span className="text-xs font-mono text-[#162C56] tabular-nums shrink-0">
            {formatNumberAR(filteredClients.length)} de {formatNumberAR(clientRows.length)} clientes ·{' '}
            {formatNumberAR(allRows.length)} registros · {formatNumberAR(totalPendingRows)} pendientes
          </span>
        </div>

        {/* Quick filter toolbar */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 print-screen-only">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOnlyPending(false)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                !showOnlyPending
                  ? 'bg-[#162C56] text-white border-[#162C56]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span>Todos</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  !showOnlyPending ? 'text-slate-200' : 'text-slate-500'
                }`}
              >
                ({formatNumberAR(clientRows.length)})
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowOnlyPending((prev) => !prev)}
              aria-pressed={showOnlyPending}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                showOnlyPending
                  ? 'bg-[#0070B8] text-white border-[#0070B8]'
                  : 'bg-white text-[#162C56] border-slate-300 hover:border-[#0070B8]/60 hover:bg-[#F0F7FC]'
              }`}
            >
              <AlertTriangle
                className={`w-3.5 h-3.5 shrink-0 ${
                  showOnlyPending ? 'text-white' : 'text-[#D97706]'
                }`}
                aria-hidden="true"
              />
              <span>Solo con pendientes de revisión</span>
              <span
                className={`font-mono text-[11px] px-1.5 py-0.5 rounded tabular-nums ${
                  showOnlyPending
                    ? 'bg-white/20 text-white'
                    : 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                }`}
              >
                Con pendientes: {formatNumberAR(clientsWithPendingCount)}{' '}
                {clientsWithPendingCount === 1 ? 'cliente' : 'clientes'}
              </span>
            </button>
          </div>

          <div className="relative w-full md:w-72">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              placeholder="Buscar cliente o alias..."
              aria-label="Buscar cliente"
              className="w-full h-8 pl-8 pr-8 text-xs bg-white border border-slate-300 rounded-md text-[#162C56] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
            />
            {clientSearch && (
              <button
                type="button"
                onClick={() => setClientSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-[#162C56] cursor-pointer"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredClients.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <CheckCircle2
              className="w-8 h-8 text-[#0070B8] mx-auto mb-2"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[#162C56]">
              {showOnlyPending
                ? 'No hay clientes con filas pendientes de revisión para el alcance seleccionado.'
                : 'No se encontraron clientes que coincidan con la búsqueda.'}
            </p>
            <div className="mt-3 flex items-center justify-center gap-2 print-screen-only">
              {showOnlyPending && (
                <button
                  type="button"
                  onClick={() => setShowOnlyPending(false)}
                  className="px-3 py-1.5 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  Ver todos los clientes
                </button>
              )}
              {clientSearch && (
                <button
                  type="button"
                  onClick={() => setClientSearch('')}
                  className="px-3 py-1.5 text-xs font-medium text-[#0070B8] bg-white border border-[#0070B8]/30 hover:bg-[#F0F7FC] rounded-md cursor-pointer"
                >
                  Limpiar búsqueda
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto print-table-wrapper">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap">Fecha</th>
                  {showOrigen && <th className="py-2.5 px-3 whitespace-nowrap">Origen</th>}
                  <th className="py-2.5 px-4">Cliente normalizado</th>
                  <th className="py-2.5 px-3 text-right">Procesos</th>
                  <th className="py-2.5 px-3 text-right">Registros</th>
                  <th className="py-2.5 px-3 text-right">Revisar precio</th>
                  <th className="py-2.5 px-3 text-right">Revisar cantidad</th>
                  <th className="py-2.5 px-4">Alias originales unificados</th>
                  <th className="py-2.5 px-4 text-right print-screen-only">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredClients.map((c) => {
                  const dateLabel =
                    c.fechaMin && c.fechaMax && c.fechaMin !== c.fechaMax
                      ? `${formatDateAR(c.fechaMin)} – ${formatDateAR(c.fechaMax)}`
                      : c.fechaMax
                      ? formatDateAR(c.fechaMax)
                      : '—';
                  return (
                    <tr
                      key={c.nombreCliente}
                      className={c.pendientes > 0 ? 'hover:bg-slate-50/80' : 'hover:bg-slate-50/50'}
                    >
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {dateLabel}
                      </td>
                      {showOrigen && (
                        <td className="py-2.5 px-3 text-[11px] font-medium text-[#0070B8] whitespace-nowrap">
                          {c.origenes.join(', ')}
                        </td>
                      )}
                      <td className="py-2.5 px-4 font-medium text-[#162C56]">
                        {c.nombreCliente}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatNumberAR(c.procesos)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                        {formatNumberAR(c.registros)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {c.revisarPrecio > 0 ? (
                          <span className="font-semibold text-[#92400E]">
                            {formatNumberAR(c.revisarPrecio)}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {c.revisarCantidad > 0 ? (
                          <span className="font-semibold text-[#991B1B]">
                            {formatNumberAR(c.revisarCantidad)}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-[11px] text-slate-500">
                        {c.originales.length > 0 ? c.originales.join(', ') : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap print-screen-only">
                        {c.pendientes > 0 ? (
                          <button
                            type="button"
                            onClick={() => onViewClientIssues(c.nombreCliente)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0070B8] bg-white border border-[#0070B8]/40 hover:bg-[#0070B8] hover:text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>Ver filas</span>
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Sin pendientes</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SECONDARY: Collapsible per-client reference check & live audit (>= 2026) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
        <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[#162C56]">
                Verificación de referencia por cliente (≥ {MIN_ANALYSIS_YEAR})
              </h2>
              {isCordoba2026Reference ? (
                <span
                  className={`text-[11px] font-semibold ${
                    allOk ? 'text-[#0070B8]' : 'text-[#92400E]'
                  }`}
                >
                  · {allOk ? 'Referencia Córdoba 2026 coincide' : 'Diferencias detectadas'}
                </span>
              ) : (
                <span className="text-[11px] font-medium text-slate-500">
                  · Sin referencia histórica (auditoría en vivo)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Auditá cliente por cliente con valores reales del archivo desde {MIN_ANALYSIS_YEAR}.
              {isCordoba2026Reference
                ? ' Referencia histórica disponible solo para M. DE SALUD CORDOBA (2026).'
                : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setRefExpanded((v) => !v)}
            aria-expanded={refExpanded}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap print-screen-only self-start sm:self-auto"
          >
            <span>
              {refExpanded ? 'Ocultar auditoría por cliente' : 'Ver auditoría por cliente'}
            </span>
            {refExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {refExpanded && (
          <div className="border-t border-slate-200 divide-y divide-slate-200">
            <div className="px-5 py-3 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center gap-3 print-screen-only">
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="control-ref-cliente"
                  className="block text-[11px] font-medium text-slate-600 mb-1"
                >
                  Cliente a auditar
                </label>
                <select
                  id="control-ref-cliente"
                  value={effectiveRefCliente}
                  onChange={(e) => setSelectedRefCliente(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                >
                  {refClientes.length === 0 ? (
                    <option value="">Sin clientes vigentes desde {MIN_ANALYSIS_YEAR}</option>
                  ) : (
                    refClientes.map((cli) => (
                      <option key={cli} value={cli}>
                        {cli}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="w-full sm:w-44 shrink-0">
                <label
                  htmlFor="control-ref-anio"
                  className="block text-[11px] font-medium text-slate-600 mb-1"
                >
                  Año vigente (≥ {MIN_ANALYSIS_YEAR})
                </label>
                <select
                  id="control-ref-anio"
                  value={effectiveRefAnio}
                  onChange={(e) =>
                    setSelectedRefAnio(
                      e.target.value === 'TODOS' ? 'TODOS' : Number(e.target.value)
                    )
                  }
                  className="w-full h-9 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-md text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] tabular-nums"
                >
                  <option value="TODOS">Todos (≥ {MIN_ANALYSIS_YEAR})</option>
                  {refAnios.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {refRows.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                Sin datos reales en el archivo para el cliente y período seleccionados (≥{' '}
                {MIN_ANALYSIS_YEAR}).
              </div>
            ) : isCordoba2026Reference ? (
              <>
                <div className="overflow-x-auto print-table-wrapper">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                        <th className="py-2.5 px-5">Indicador</th>
                        <th className="py-2.5 px-4 text-right">Valor esperado</th>
                        <th className="py-2.5 px-4 text-right">Valor calculado</th>
                        <th className="py-2.5 px-5 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {checks.map((c) => (
                        <tr key={c.indicador}>
                          <td className="py-2.5 px-5 font-medium text-[#162C56]">{c.indicador}</td>
                          <td className="py-2.5 px-4 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {c.esperado}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                            {c.calculado}
                          </td>
                          <td className="py-2.5 px-5 text-right whitespace-nowrap">
                            {c.coincide ? (
                              <span className="inline-flex items-center gap-1 text-[#0070B8] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Coincide</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#D9383A] font-semibold">
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Diferencia</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200">
                    <h3 className="text-xs font-semibold text-[#162C56]">
                      Primeros puestos esperados vs calculados
                    </h3>
                  </div>
                  <div className="overflow-x-auto print-table-wrapper">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                          <th className="py-2.5 px-5">Oferente</th>
                          <th className="py-2.5 px-4 text-right">Esperado</th>
                          <th className="py-2.5 px-4 text-right">Calculado</th>
                          <th className="py-2.5 px-5 text-right">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {winnerChecks.map((w) => (
                          <tr key={w.oferente}>
                            <td className="py-2.5 px-5 font-medium text-[#162C56]">{w.oferente}</td>
                            <td className="py-2.5 px-4 text-right font-mono text-slate-600 tabular-nums">
                              {w.esperado}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-[#162C56] tabular-nums">
                              {w.calculado}
                            </td>
                            <td className="py-2.5 px-5 text-right">
                              {w.coincide ? (
                                <span className="inline-flex items-center gap-1 text-[#0070B8] font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Coincide</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#D9383A] font-semibold">
                                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Diferencia</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <strong className="text-[#162C56]">Sin referencia histórica</strong> para{' '}
                  <strong>{effectiveRefCliente}</strong> (
                  {effectiveRefAnio === 'TODOS' ? `todos ≥ ${MIN_ANALYSIS_YEAR}` : effectiveRefAnio}
                  ). Cifras auditadas en vivo únicamente desde los datos reales cargados en{' '}
                  <strong>{sourceLabel}</strong>.
                </div>

                <div className="overflow-x-auto print-table-wrapper">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                        <th className="py-2.5 px-5">Indicador</th>
                        <th className="py-2.5 px-4 text-right">Referencia</th>
                        <th className="py-2.5 px-5 text-right">Valor real calculado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {[
                        { label: 'Cantidad de procesos', val: formatNumberAR(m.procesos) },
                        { label: 'Cantidad de renglones cotizados', val: formatNumberAR(m.cotizados) },
                        { label: 'Renglones ganados (META)', val: formatNumberAR(m.ganados) },
                        { label: 'Renglones perdidos', val: formatNumberAR(m.perdidos) },
                        { label: 'Efectividad', val: formatPercentAR(m.efectividad) },
                        { label: 'Total ofertado', val: formatCurrencyARS(m.totalOfertado) },
                        { label: 'Importe ganado', val: formatCurrencyARS(m.importeGanado) },
                        { label: 'Perdidos con renta objetivo positiva', val: formatNumberAR(m.perdidosRentaPositiva) },
                        { label: 'Perdidos con renta objetivo negativa', val: formatNumberAR(m.perdidosRentaNegativa) },
                        { label: 'Perdidos por menos del 1%', val: formatNumberAR(m.perdidosMenos1Pct) },
                        { label: 'Filas pendientes de revisión', val: formatNumberAR(refPendingCount) },
                      ].map((row) => (
                        <tr key={row.label}>
                          <td className="py-2.5 px-5 font-medium text-[#162C56]">{row.label}</td>
                          <td className="py-2.5 px-4 text-right text-slate-400">
                            Sin referencia histórica
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                            {row.val}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                  <div>
                    <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200">
                      <h3 className="text-xs font-semibold text-[#162C56]">
                        Primeros puestos por oferente (en vivo)
                      </h3>
                    </div>
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                          <th className="py-2 px-5">Oferente</th>
                          <th className="py-2 px-5 text-right">Renglones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {m.primerosPuestos.slice(0, 8).map((p) => (
                          <tr key={p.oferente}>
                            <td className={`py-2 px-5 ${p.esMeta ? 'font-semibold text-[#0070B8]' : 'text-[#162C56]'}`}>
                              {p.oferente}
                            </td>
                            <td className="py-2 px-5 text-right font-mono tabular-nums text-[#162C56]">
                              {formatNumberAR(p.cantidad)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200">
                      <h3 className="text-xs font-semibold text-[#162C56]">
                        Ranking de LAB 1 ganador (incluye N/A = sin info)
                      </h3>
                    </div>
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                          <th className="py-2 px-5">LAB 1</th>
                          <th className="py-2 px-5 text-right">Renglones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {m.rankingLab1.slice(0, 8).map((item) => (
                          <tr key={item.lab1}>
                            <td className={`py-2 px-5 ${item.esSinDato ? 'italic text-slate-500' : 'text-[#162C56]'}`}>
                              {item.lab1}
                            </td>
                            <td className="py-2 px-5 text-right font-mono tabular-nums text-[#162C56]">
                              {formatNumberAR(item.cantidad)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
