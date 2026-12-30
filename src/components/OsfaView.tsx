import { ChangeEvent, Fragment, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Layers,
  Printer,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EnrichedTenderRecord,
  EquivalenceRule,
  MarcaMonodrogaRecord,
  MarcasDatabaseState,
  OsfaFilterState,
  OsfaGroupBy,
  OsfaRecord,
} from '../types';
import {
  buildMarcasByMonodrogaMap,
  buildMarketReferenceMap,
  buildOsfaSummary,
  computeOsfaKPIs,
  COSTO_ESTIMATIVO_NOTA,
  filterOsfaRecords,
  isExcludedSelectorLaboratory,
  matchAlternativeProduct,
  normalizeMonodrogaKey,
} from '../utils/calculations';
import {
  exportOsfaToExcel,
  OSFA_EXPECTED_HEADERS,
  parseMarcasMonodrogasExcel,
} from '../utils/excel';
import {
  formatCurrencyARS,
  formatCurrencyCompact,
  formatDateAR,
  formatNumberAR,
  formatPercentAR,
  MONTH_NAMES,
} from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface OsfaViewProps {
  records: OsfaRecord[]; // active >= 2026 OSFA rows
  compartidaRecords: EnrichedTenderRecord[]; // active >= 2026 Base compartida (read-only market ref)
  marcasState: MarcasDatabaseState | null;
  equivalences: EquivalenceRule[];
  excludedPre2026Count: number;
  activeCargaId: string | null;
  historicalCount: number;
  isAdmin: boolean;
  onOpenUploadModal: () => void;
  onSaveMarcasState: (next: MarcasDatabaseState) => void;
}

const GROUP_LABELS: Record<OsfaGroupBy, string> = {
  laboratorio: 'Laboratorio',
  monodroga: 'Monodroga',
  mesPlanilla: 'Mes Planilla',
  tipo: 'Tipo',
};

const EMPTY_FILTERS: OsfaFilterState = {
  estado: 'TODOS',
  laboratorio: '',
  monodroga: '',
  anio: 'TODOS',
  mesPlanilla: 'TODOS',
  fechaDesde: '',
  fechaHasta: '',
  busqueda: '',
};

type OsfaTab = 'resumen' | 'detalle';

export function OsfaView({
  records,
  compartidaRecords,
  marcasState,
  equivalences,
  excludedPre2026Count,
  activeCargaId,
  historicalCount,
  isAdmin,
  onOpenUploadModal,
  onSaveMarcasState,
}: OsfaViewProps) {
  const [activeTab, setActiveTab] = useState<OsfaTab>('resumen');
  const [groupBy, setGroupBy] = useState<OsfaGroupBy>('laboratorio');
  const [filters, setFilters] = useState<OsfaFilterState>(EMPTY_FILTERS);
  const [showMarketRef, setShowMarketRef] = useState(false);

  // Pagination for Detalle de Renglones OSFA
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [page, setPage] = useState(1);

  // Expanded row / summary alternatives state
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [expandedAltRowId, setExpandedAltRowId] = useState<string | null>(null);
  const [expandedSummaryAltKey, setExpandedSummaryAltKey] = useState<string | null>(null);

  // Marcas y Monodrogas upload feedback
  const [marcasLoading, setMarcasLoading] = useState(false);
  const [marcasError, setMarcasError] = useState<string | null>(null);
  const [marcasNotice, setMarcasNotice] = useState<string | null>(null);

  // Compute latest available year+month in OSFA for the quick default period filter in Detalle
  const latestYearMonth = useMemo(() => {
    let bestAnio = 0;
    let bestMes = 0;
    for (const r of records) {
      if (r.anio > bestAnio || (r.anio === bestAnio && r.mesPlanilla > bestMes)) {
        bestAnio = r.anio;
        bestMes = r.mesPlanilla;
      }
    }
    return bestAnio > 0 ? { anio: bestAnio, mes: bestMes } : null;
  }, [records]);

  const [detailAutoScoped, setDetailAutoScoped] = useState(false);

  // When switching into Detalle for the first time with data, apply latest month quick filter
  const handleSelectTab = (next: OsfaTab) => {
    setActiveTab(next);
    if (
      next === 'detalle' &&
      !detailAutoScoped &&
      latestYearMonth &&
      filters.anio === 'TODOS' &&
      filters.mesPlanilla === 'TODOS' &&
      !filters.fechaDesde &&
      !filters.fechaHasta
    ) {
      setFilters((prev) => ({
        ...prev,
        anio: latestYearMonth.anio,
        mesPlanilla: latestYearMonth.mes,
      }));
      setDetailAutoScoped(true);
    }
  };

  // Reset pagination whenever filters or pageSize change
  useEffect(() => {
    setPage(1);
    setExpandedRowId(null);
    setExpandedAltRowId(null);
  }, [filters, pageSize]);

  const laboratorios = useMemo(
    () =>
      Array.from(
        new Set(
          records
            .map((r) => r.laboratorio)
            .filter((lab) => Boolean(lab) && !isExcludedSelectorLaboratory(lab))
        )
      ).sort((a, b) => a.localeCompare(b, 'es-AR')),
    [records]
  );

  const monodrogas = useMemo(
    () =>
      Array.from(new Set(records.map((r) => r.monodroga).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'es-AR')
      ),
    [records]
  );

  const anios = useMemo(
    () => Array.from(new Set(records.map((r) => r.anio))).sort((a, b) => b - a),
    [records]
  );

  const meses = useMemo(
    () => Array.from(new Set(records.map((r) => r.mesPlanilla))).sort((a, b) => a - b),
    [records]
  );

  // Read-only cross-base lookup maps
  const marketRefMap = useMemo(
    () => buildMarketReferenceMap(compartidaRecords),
    [compartidaRecords]
  );

  const marcasRecords: MarcaMonodrogaRecord[] = marcasState?.records ?? [];
  const marcasByMonodroga = useMemo(
    () => buildMarcasByMonodrogaMap(marcasRecords),
    [marcasRecords]
  );

  // Active filtered rows for current tab / print
  const filteredRows = useMemo(
    () => filterOsfaRecords(records, filters),
    [records, filters]
  );

  // Summary view uses all rows matching global filters (sorted cleanly)
  const kpis = useMemo(() => computeOsfaKPIs(filteredRows), [filteredRows]);

  const summaryRows = useMemo(
    () => buildOsfaSummary(filteredRows, groupBy),
    [filteredRows, groupBy]
  );

  // Sorted detail rows + pagination slice
  const sortedDetailRows = useMemo(
    () =>
      [...filteredRows].sort((a, b) => {
        const dCmp = (b.diaPlanilla || '').localeCompare(a.diaPlanilla || '');
        if (dCmp !== 0) return dCmp;
        return a.filaExcel - b.filaExcel;
      }),
    [filteredRows]
  );

  const totalPages = Math.max(1, Math.ceil(sortedDetailRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const paginatedRows = useMemo(
    () => sortedDetailRows.slice(pageStart, pageStart + pageSize),
    [sortedDetailRows, pageStart, pageSize]
  );

  const chartData = useMemo(() => {
    const slice = groupBy === 'mesPlanilla' ? summaryRows : summaryRows.slice(0, 8);
    return slice.map((s) => ({
      name: s.agrupador.length > 20 ? `${s.agrupador.slice(0, 18)}…` : s.agrupador,
      fullName: s.agrupador,
      Cotizado: Math.round(s.totalCotizado),
      Adjudicado: Math.round(s.totalAdjudicado),
    }));
  }, [summaryRows, groupBy]);

  const hasActiveFilters =
    filters.estado !== 'TODOS' ||
    filters.laboratorio !== '' ||
    filters.monodroga !== '' ||
    filters.anio !== 'TODOS' ||
    filters.mesPlanilla !== 'TODOS' ||
    filters.fechaDesde !== '' ||
    filters.fechaHasta !== '' ||
    filters.busqueda.trim() !== '';

  const periodLabel = useMemo(() => {
    if (filters.fechaDesde || filters.fechaHasta) {
      const from = filters.fechaDesde ? formatDateAR(filters.fechaDesde) : 'Inicio ≥ 2026';
      const to = filters.fechaHasta ? formatDateAR(filters.fechaHasta) : 'Hoy';
      return `${from} – ${to}`;
    }
    const yLabel = filters.anio === 'TODOS' ? 'Todos (≥ 2026)' : String(filters.anio);
    if (filters.mesPlanilla === 'TODOS') return yLabel;
    return `${MONTH_NAMES[filters.mesPlanilla] || filters.mesPlanilla} · ${yLabel}`;
  }, [filters.anio, filters.mesPlanilla, filters.fechaDesde, filters.fechaHasta]);

  const handleUploadMarcas = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isAdmin) return;
    setMarcasLoading(true);
    setMarcasError(null);
    setMarcasNotice(null);
    try {
      const cargaId = `MARCAS-${Date.now().toString(36).toUpperCase()}`;
      const parsed = await parseMarcasMonodrogasExcel(file, equivalences, cargaId);
      if (parsed.length === 0) {
        setMarcasError('El archivo no contiene filas válidas de Marcas y Monodrogas.');
      } else {
        onSaveMarcasState({
          records: parsed,
          nombreArchivo: file.name,
          fechaCarga: new Date().toISOString(),
          usuario: 'admin',
          cargaId,
        });
        setMarcasNotice(
          `Catálogo MARCAS Y MONODROGRAS cargado (${formatNumberAR(parsed.length)} registros únicos de ${file.name}).`
        );
      }
    } catch (err) {
      setMarcasError(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo Excel de Marcas y Monodrogas.'
      );
    } finally {
      setMarcasLoading(false);
      e.target.value = '';
    }
  };

  const handleExportExcel = () => {
    exportOsfaToExcel(
      sortedDetailRows,
      summaryRows,
      kpis,
      GROUP_LABELS[groupBy],
      periodLabel
    );
  };

  const renderAlternativesPanel = (
    monodroga: string,
    refDetalle?: string,
    refCodigo?: string
  ) => {
    const key = normalizeMonodrogaKey(monodroga);
    const candidates = key ? marcasByMonodroga.get(key) ?? [] : [];
    const matches = candidates
      .map((item) => ({
        item,
        match: matchAlternativeProduct(
          { monodroga, detalle: refDetalle, codigo: refCodigo },
          { monodroga: item.monodroga, detalle: item.detalle, codigo: item.codigo }
        ),
      }))
      .filter((x) => x.match.matches);

    if (!marcasState || marcasRecords.length === 0) {
      return (
        <div className="bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg p-3.5 text-xs text-[#566885] flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong className="text-[#162C56]">Base MARCAS Y MONODROGRAS aún no cargada.</strong>{' '}
            Subí el Excel del catálogo para ver alternativas de{' '}
            <strong className="text-[#162C56]">{monodroga || 'esta monodroga'}</strong> en cartera
            (CODIGO, DETALLE, LABORATORIO y LISTA).
          </div>
          {isAdmin && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0070B8] hover:bg-[#0B4F8A] text-white text-[11px] font-bold rounded-md cursor-pointer transition-colors whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{marcasLoading ? 'Procesando...' : 'Cargar Marcas y Monodrogas'}</span>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleUploadMarcas}
                disabled={marcasLoading}
                className="sr-only"
              />
            </label>
          )}
        </div>
      );
    }

    if (matches.length === 0) {
      return (
        <div className="bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg p-3 text-xs text-[#566885]">
          No se encontraron alternativas compatibles en cartera para{' '}
          <strong className="text-[#162C56]">
            {refDetalle || monodroga || 'sin monodroga'}
          </strong>{' '}
          (misma concentración y presentación) dentro de{' '}
          <span className="font-mono">{marcasState.nombreArchivo}</span>.
        </div>
      );
    }

    return (
      <div className="bg-white border border-[#82C31A]/50 rounded-lg overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F5FAEF] border-b border-[#82C31A]/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-[#3A5E3B]">
            Alternativas en cartera para {monodroga} ({matches.length})
            {refDetalle && (
              <span className="font-normal text-[#566885] ml-1">· coincidencia por gramaje y envase</span>
            )}
          </span>
          <span className="font-mono text-[#566885]">Fuente: {marcasState.nombreArchivo}</span>
        </div>
        <div className="overflow-x-auto max-h-56">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#FAFCFE] border-b border-[#D8E2EC] text-[10px] font-mono uppercase tracking-[0.06em] text-[#566885]">
                <th className="py-1.5 px-3 whitespace-nowrap">Código</th>
                <th className="py-1.5 px-3">Detalle</th>
                <th className="py-1.5 px-3 whitespace-nowrap">Laboratorio</th>
                <th className="py-1.5 px-3 whitespace-nowrap">Lista</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#162C56]/8">
              {matches.map(({ item: m, match }) => (
                <tr key={m.id} className="hover:bg-[#F7FAFC]">
                  <td className="py-1.5 px-3 font-mono text-[11px] font-semibold text-[#0070B8] whitespace-nowrap">
                    {m.codigo || '—'}
                  </td>
                  <td className="py-1.5 px-3 font-medium text-[#162C56]">
                    <div>{m.detalle}</div>
                    {match.warning && (
                      <div className="mt-0.5 text-[10px] font-semibold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] inline-block px-1.5 py-0.5 rounded">
                        {match.warning}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5 px-3 text-[#162C56] whitespace-nowrap">
                    {m.laboratorio || '—'}
                  </td>
                  <td className="py-1.5 px-3 font-mono text-[11px] text-[#566885] whitespace-nowrap">
                    {m.lista || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // Compact reusable summary table (used on screen in Resumen tab AND in A4 print)
  const renderCompactSummaryTable = (forPrint = false) => {
    const showRefCol = showMarketRef && groupBy === 'monodroga';
    return (
      <div
        className={`bg-white border border-[#D8E2EC] border-t-[3px] border-t-[#162C56] rounded-xl overflow-hidden shadow-xs print-avoid-break ${
          forPrint ? 'mt-4' : ''
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[#D8E2EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-extrabold text-[#162C56] tracking-tight">
              Resumen en promedios por {GROUP_LABELS[groupBy]}
            </h2>
            <p className="text-xs text-[#566885] mt-0.5">
              Vista compacta ({summaryRows.length}{' '}
              {summaryRows.length === 1 ? 'grupo' : 'grupos'}) · Período: {periodLabel}
              {showRefCol && ' · Ref. Mercado informativa (no altera totales de OSFA)'}
            </p>
          </div>

          {!forPrint && (
            <div className="flex flex-wrap items-center gap-2 print-screen-only">
              <div className="overflow-x-auto max-w-full">
                <div className="inline-flex items-center bg-[#E8EEF5] p-0.5 rounded-lg min-w-max">
                  {(['laboratorio', 'monodroga', 'mesPlanilla', 'tipo'] as OsfaGroupBy[]).map(
                    (opt) => {
                      const active = groupBy === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setGroupBy(opt);
                            setExpandedSummaryAltKey(null);
                          }}
                          className={`px-3 py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#0070B8] text-white shadow-xs'
                              : 'text-[#566885] hover:text-[#162C56]'
                          }`}
                        >
                          {GROUP_LABELS[opt]}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {summaryRows.length === 0 ? (
          <div className="p-8 text-xs text-[#566885] text-center">
            Sin renglones OSFA para los filtros actuales.
          </div>
        ) : (
          <div className="overflow-x-auto print-table-wrapper">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F3F7FA] border-b border-[#D8E2EC] text-[10px] font-mono uppercase tracking-[0.06em] text-[#566885]">
                  <th className="py-2.5 px-4 whitespace-nowrap">{GROUP_LABELS[groupBy]}</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Renglones Totales</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Adjudicados</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">No Adjudicados</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">% Efectividad</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    Prom. Total Cotizado ($)
                  </th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    Prom. $$ Adjudicado ($)
                  </th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    Total Adjudicado ($)
                  </th>
                  {showRefCol && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap text-[#0070B8]">
                      Ref. Mercado (PCIO 1)
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#162C56]/8 text-xs">
                {summaryRows.map((row) => {
                  const refEntry = showRefCol
                    ? marketRefMap.get(normalizeMonodrogaKey(row.agrupador))
                    : undefined;
                  const canShowAlt =
                    !forPrint && groupBy === 'monodroga' && row.renglonesNoAdjudicados > 0;
                  const isAltOpen = expandedSummaryAltKey === row.key;
                  const colSpanCount = showRefCol ? 9 : 8;

                  return (
                    <Fragment key={row.key}>
                      <tr className="hover:bg-[#F7FAFC] transition-colors">
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#162C56]">{row.agrupador}</span>
                            {canShowAlt && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSummaryAltKey(isAltOpen ? null : row.key)
                                }
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0070B8] hover:text-[#0B4F8A] bg-[#E6F2FA] px-1.5 py-0.5 rounded cursor-pointer print-screen-only"
                              >
                                <Layers className="w-2.5 h-2.5" aria-hidden="true" />
                                <span>
                                  {isAltOpen ? 'Ocultar alternativas' : 'Ver alternativas en cartera'}
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatNumberAR(row.renglonesTotal)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-bold text-[#3A5E3B] tabular-nums whitespace-nowrap">
                          {formatNumberAR(row.renglonesAdjudicados)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#566885] tabular-nums whitespace-nowrap">
                          {formatNumberAR(row.renglonesNoAdjudicados)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <span
                            className={`inline-block font-mono text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                              row.renglonesAdjudicados > 0
                                ? 'bg-[#EEF8DC] text-[#3A5E3B]'
                                : 'bg-[#E8EEF5] text-[#566885]'
                            }`}
                          >
                            {formatPercentAR(row.pctEfectividad, 1)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#0070B8] font-semibold tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(row.promedioTotalCotizado)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="font-mono text-[11px] font-bold text-[#162C56] tabular-nums">
                            {row.renglonesAdjudicados > 0
                              ? formatCurrencyARS(row.promedioAdjudicadoSobreAdj)
                              : '—'}
                          </div>
                          <div className="text-[10px] font-mono text-[#566885] tabular-nums">
                            s/ tot: {formatCurrencyARS(row.promedioAdjudicadoSobreTotal)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-[11px] font-bold text-[#3A5E3B] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(row.totalAdjudicado)}
                        </td>
                        {showRefCol && (
                          <td className="py-2.5 px-3 text-right align-top">
                            {refEntry ? (
                              <div
                                className="leading-tight"
                                title={`${refEntry.ganador || refEntry.lab1}${refEntry.proceso ? ` · ${refEntry.proceso}` : ''}${refEntry.cliente ? ` · ${refEntry.cliente}` : ''}${refEntry.fApertura ? ` · ${formatDateAR(refEntry.fApertura)}` : ''}`}
                              >
                                <div className="font-mono text-[11px] font-bold text-[#0070B8] tabular-nums whitespace-nowrap">
                                  {formatCurrencyARS(refEntry.pcio1)}
                                </div>
                                {(refEntry.ganador || refEntry.lab1) && (
                                  <div className="text-[10px] text-[#566885] truncate max-w-[155px] print:max-w-none print:whitespace-normal ml-auto mt-0.5">
                                    {refEntry.ganador || refEntry.lab1}
                                  </div>
                                )}
                                {refEntry.fApertura && (
                                  <div className="text-[10px] font-mono text-[#566885]/85 tabular-nums print:text-[#566885] print:whitespace-nowrap">
                                    {formatDateAR(refEntry.fApertura)}
                                  </div>
                                )}
                                {refEntry.proceso && (
                                  <div className="text-[10px] font-mono font-semibold text-[#0070B8] leading-snug max-w-[170px] break-words print:max-w-none print:whitespace-normal ml-auto mt-0.5">
                                    {refEntry.proceso}
                                  </div>
                                )}
                                {refEntry.cliente && (
                                  <div className="text-[9.5px] text-[#566885] leading-tight max-w-[170px] break-words print:max-w-none print:whitespace-normal ml-auto">
                                    {refEntry.cliente}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#566885]">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                      {!forPrint && isAltOpen && (
                        <tr className="bg-[#F7FAFC]">
                          <td colSpan={colSpanCount} className="px-4 py-3">
                            {renderAlternativesPanel(row.agrupador)}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#FAFCFE] border-t-2 border-[#D8E2EC] text-xs font-bold text-[#162C56]">
                  <td className="py-2.5 px-4">Total / promedio general</td>
                  <td className="py-2.5 px-3 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                    {formatNumberAR(kpis.totalRenglones)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#3A5E3B] tabular-nums whitespace-nowrap">
                    {formatNumberAR(kpis.adjudicados)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#566885] tabular-nums whitespace-nowrap">
                    {formatNumberAR(kpis.noAdjudicados)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[11px] tabular-nums whitespace-nowrap">
                    {formatPercentAR(kpis.pctAdjudicados, 1)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#0070B8] tabular-nums whitespace-nowrap">
                    {formatCurrencyARS(kpis.promedioTotalCotizado)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <div className="font-mono text-[11px] tabular-nums">
                      {formatCurrencyARS(kpis.promedioAdjudicadoSobreAdj)}
                    </div>
                    <div className="text-[10px] font-mono text-[#566885] font-normal tabular-nums">
                      s/ tot: {formatCurrencyARS(kpis.promedioAdjudicadoSobreTotal)}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-[11px] text-[#3A5E3B] tabular-nums whitespace-nowrap">
                    {formatCurrencyARS(kpis.montoTotalAdjudicado)}
                  </td>
                  {showRefCol && <td className="py-2.5 px-3 text-right text-[10px] text-[#566885]">Ref.</td>}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PrintHeader
        titulo="OSFA — Resumen en Promedios y Adjudicaciones"
        origen="Base independiente OSFA"
        periodo={periodLabel}
        subtitulo={`Agrupado por ${GROUP_LABELS[groupBy]} · Adjudicados vs. No Adjudicados`}
      />

      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 print-screen-only">
        <div>
          <div className="meta-label text-[#0070B8] mb-1">
            Base independiente · Adjudicados vs. No Adjudicados
          </div>
          <h1 className="text-[26px] font-extrabold text-[#162C56] tracking-tight leading-tight">
            OSFA — Análisis en promedios
          </h1>
          <p className="text-sm text-[#566885] mt-1">
            Vista compacta con promedios, paginación y cruces automáticos con cartera y mercado (AÑO
            ≥ 2026 según <code className="font-mono text-xs text-[#162C56]">Día Planilla</code>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={onOpenUploadModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cargar OSFA</span>
              </button>
              <label
                title="Cargar catálogo MARCAS Y MONODROGRAS para cruzar alternativas en renglones No Adjudicados"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-white border border-[#D8E2EC] hover:bg-[#FAFCFE] text-[#162C56] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-[#3A5E3B]" aria-hidden="true" />
                <span>
                  {marcasLoading
                    ? 'Cargando...'
                    : marcasState
                    ? `Marcas (${formatNumberAR(marcasRecords.length)})`
                    : 'Cargar Marcas'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleUploadMarcas}
                  disabled={marcasLoading}
                  className="sr-only"
                />
              </label>
            </>
          )}
          <button
            type="button"
            disabled={records.length === 0}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white border border-[#D8E2EC] hover:bg-[#FAFCFE] text-[#162C56] rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#0070B8]" aria-hidden="true" />
            <span>Exportar Excel</span>
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Imprimir / PDF (A4)</span>
          </button>
        </div>
      </div>

      {/* Notices for Marcas upload */}
      {marcasError && (
        <div
          role="alert"
          className="px-4 py-2.5 text-xs bg-[#FEF2F2] border border-[#FECACA] text-[#D9383A] rounded-lg flex items-center justify-between gap-3 print-screen-only"
        >
          <span>{marcasError}</span>
          <button
            type="button"
            onClick={() => setMarcasError(null)}
            className="font-bold hover:underline cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}
      {marcasNotice && (
        <div className="px-4 py-2.5 text-xs bg-[#EEF8DC] border border-[#82C31A]/40 text-[#3A5E3B] rounded-lg flex items-center justify-between gap-3 print-screen-only">
          <span>{marcasNotice}</span>
          <button
            type="button"
            onClick={() => setMarcasNotice(null)}
            className="font-bold hover:underline cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Discreet pre-2026 notice & active carga metadata */}
      {(excludedPre2026Count > 0 || activeCargaId || marcasState) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-xs text-[#566885] print-screen-only">
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            {activeCargaId && (
              <span>
                Vigencia OSFA:{' '}
                <code className="font-mono text-[11px] font-bold text-[#162C56]">
                  {activeCargaId}
                </code>{' '}
                · Histórico preservado:{' '}
                <strong className="text-[#162C56]">{formatNumberAR(historicalCount)}</strong> filas
              </span>
            )}
            {marcasState && (
              <span>
                · Catálogo Marcas:{' '}
                <strong className="text-[#162C56]">
                  {formatNumberAR(marcasRecords.length)}
                </strong>{' '}
                ítems
              </span>
            )}
          </div>
          {excludedPre2026Count > 0 && (
            <span className="tabular-nums">
              <strong className="text-[#162C56]">Corte temporal (≥ 2026):</strong>{' '}
              {formatNumberAR(excludedPre2026Count)}{' '}
              {excludedPre2026Count === 1
                ? 'fila anterior a 2026 conservada'
                : 'filas anteriores a 2026 conservadas'}{' '}
              sin borrarse, fuera del análisis activo.
            </span>
          )}
        </div>
      )}

      {/* Empty state if OSFA has not been uploaded yet */}
      {records.length === 0 ? (
        <div className="bg-white border border-[#D8E2EC] border-t-[3px] border-t-[#0070B8] rounded-xl p-10 text-center shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-[#E6F2FA] text-[#0070B8] flex items-center justify-center mx-auto mb-4">
            <FileSpreadsheet className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-extrabold text-[#162C56] tracking-tight">
            Todavía no hay datos cargados en OSFA (≥ 2026)
          </h2>
          <p className="text-sm text-[#566885] mt-2 max-w-xl mx-auto leading-relaxed">
            Subí el archivo <strong className="text-[#162C56]">BASE DATOS - OSFA.xlsx</strong> (hoja{' '}
            <code className="font-mono text-xs text-[#162C56]">TABLA CRUDO</code>). Los valores se
            analizan en promedios sin recalcular precios ni cruzar con competidores.
          </p>
          <div className="mt-5 max-w-2xl mx-auto bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg p-3.5 text-left">
            <div className="meta-label mb-1.5">Columnas esperadas en TABLA CRUDO</div>
            <p className="text-xs text-[#566885] leading-relaxed font-mono">
              {OSFA_EXPECTED_HEADERS.join(' · ')}
            </p>
          </div>
          {isAdmin ? (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>Cargar BASE DATOS - OSFA.xlsx</span>
            </button>
          ) : (
            <p className="mt-5 text-xs text-[#566885]">
              La carga y actualización de la base OSFA está reservada a usuarios administradores
              (ttheisen@meta.com.ar y licitaciones@meta.com.ar).
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Compact KPI Cards (always visible on screen & A4 print) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 print-avoid-break">
            <div className="lg:col-span-5 bg-white border border-[#D8E2EC] border-b-[3px] border-b-[#82C31A] rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="meta-label">Renglones cotizados</div>
                  <div className="text-3xl font-extrabold text-[#162C56] font-mono tabular-nums mt-1">
                    {formatNumberAR(kpis.totalRenglones)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EEF8DC] text-[#3A5E3B] text-xs font-mono font-bold tabular-nums">
                    <span>{formatPercentAR(kpis.pctAdjudicados, 1)}</span>
                    <span>Adj.</span>
                  </div>
                  <div className="text-[11px] font-mono text-[#566885] tabular-nums mt-1">
                    {formatPercentAR(kpis.pctNoAdjudicados, 1)} No Adj.
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <div className="h-2.5 w-full rounded-full bg-[#E8EEF5] overflow-hidden flex">
                  <div
                    className="h-full bg-[#82C31A] transition-all"
                    style={{ width: `${Math.min(100, kpis.pctAdjudicados * 100)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs font-semibold tabular-nums">
                  <span className="text-[#3A5E3B]">
                    Adjudicados:{' '}
                    <span className="font-mono font-bold text-[#162C56]">
                      {formatNumberAR(kpis.adjudicados)}
                    </span>
                  </span>
                  <span className="text-[#566885]">
                    No adj.:{' '}
                    <span className="font-mono font-bold text-[#162C56]">
                      {formatNumberAR(kpis.noAdjudicados)}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 bg-gradient-to-br from-[#162C56] to-[#0F1E3D] text-white rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="meta-label text-[#9AB2CE]">Monto adjudicado ($$ Adjudicado)</div>
                  <div className="text-3xl font-extrabold text-[#82C31A] font-mono tabular-nums mt-1">
                    {formatCurrencyARS(kpis.montoTotalAdjudicado)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="meta-label text-[#9AB2CE]">Efectividad en pesos</div>
                  <div className="text-2xl font-extrabold text-white font-mono tabular-nums mt-1">
                    {formatPercentAR(kpis.efectividadPesos, 1)}
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-[#B2C3D9]">Total cotizado: </span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {formatCurrencyARS(kpis.montoTotalCotizado)}
                  </span>
                </div>
                <div className="text-[#C9DAEC] font-mono text-[11px] tabular-nums">
                  Prom. Adj.: {formatCurrencyARS(kpis.promedioAdjudicadoSobreAdj)} (s/ total:{' '}
                  {formatCurrencyARS(kpis.promedioAdjudicadoSobreTotal)})
                </div>
              </div>
            </div>
          </div>

          {/* Sub-tabs + Compact Filters Bar */}
          <div className="bg-white border border-[#D8E2EC] rounded-xl p-4 shadow-xs space-y-3 print-screen-only">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#162C56]/8">
              <div className="overflow-x-auto max-w-full">
                <div className="inline-flex items-center bg-[#E8EEF5] p-1 rounded-lg min-w-max">
                <button
                  type="button"
                  onClick={() => handleSelectTab('resumen')}
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'resumen'
                      ? 'bg-[#162C56] text-white shadow-xs'
                      : 'text-[#566885] hover:text-[#162C56]'
                  }`}
                >
                  Resumen en promedios
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTab('detalle')}
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'detalle'
                      ? 'bg-[#162C56] text-white shadow-xs'
                      : 'text-[#566885] hover:text-[#162C56]'
                  }`}
                >
                  Detalle de renglones ({formatNumberAR(sortedDetailRows.length)})
                </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-2 font-semibold text-[#162C56] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showMarketRef}
                    onChange={(e) => setShowMarketRef(e.target.checked)}
                    className="accent-[#0070B8] w-3.5 h-3.5"
                  />
                  <span>Ref. Mercado (PCIO 1)</span>
                </label>

                {latestYearMonth && (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({
                        ...prev,
                        anio: latestYearMonth.anio,
                        mesPlanilla: latestYearMonth.mes,
                        fechaDesde: '',
                        fechaHasta: '',
                      }))
                    }
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      filters.anio === latestYearMonth.anio &&
                      filters.mesPlanilla === latestYearMonth.mes &&
                      !filters.fechaDesde &&
                      !filters.fechaHasta
                        ? 'bg-[#E6F2FA] text-[#0070B8] border border-[#0070B8]/30'
                        : 'bg-[#F3F7FA] text-[#566885] hover:text-[#162C56]'
                    }`}
                  >
                    Último mes ({MONTH_NAMES[latestYearMonth.mes]} {latestYearMonth.anio})
                  </button>
                )}

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => setFilters(EMPTY_FILTERS)}
                    className="inline-flex items-center gap-1 text-[#0070B8] hover:text-[#0B4F8A] font-bold cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Ver todo ≥ 2026</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
              <div className="lg:col-span-2">
                <div className="flex items-center bg-[#E8EEF5] p-0.5 rounded-lg">
                  {(
                    [
                      { id: 'TODOS', label: 'Todos' },
                      { id: 'ADJUDICADO', label: 'Adj.' },
                      { id: 'NO_ADJUDICADO', label: 'No Adj.' },
                    ] as const
                  ).map((opt) => {
                    const active = filters.estado === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFilters((prev) => ({ ...prev, estado: opt.id }))}
                        className={`flex-1 py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? opt.id === 'ADJUDICADO'
                              ? 'bg-[#82C31A] text-[#162C56] shadow-xs'
                              : 'bg-white text-[#162C56] shadow-xs'
                            : 'text-[#566885] hover:text-[#162C56]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-2">
                <select
                  aria-label="Filtrar por laboratorio"
                  value={filters.laboratorio}
                  onChange={(e) => setFilters((prev) => ({ ...prev, laboratorio: e.target.value }))}
                  className="w-full h-9 px-2.5 text-xs font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                >
                  <option value="">Laboratorio (todos)</option>
                  {laboratorios.map((lab) => (
                    <option key={lab} value={lab}>
                      {lab}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <select
                  aria-label="Filtrar por monodroga"
                  value={filters.monodroga}
                  onChange={(e) => setFilters((prev) => ({ ...prev, monodroga: e.target.value }))}
                  className="w-full h-9 px-2.5 text-xs font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                >
                  <option value="">Monodroga (todas)</option>
                  {monodrogas.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2 flex items-center gap-1.5">
                {anios.length > 1 && (
                  <select
                    aria-label="Filtrar por año"
                    value={filters.anio}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        anio: e.target.value === 'TODOS' ? 'TODOS' : Number(e.target.value),
                        fechaDesde: '',
                        fechaHasta: '',
                      }))
                    }
                    className="w-[74px] shrink-0 h-9 px-1.5 text-[11px] font-mono font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56]"
                  >
                    <option value="TODOS">≥2026</option>
                    {anios.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="Filtrar por Mes Planilla"
                  value={filters.mesPlanilla}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      mesPlanilla: e.target.value === 'TODOS' ? 'TODOS' : Number(e.target.value),
                      fechaDesde: '',
                      fechaHasta: '',
                    }))
                  }
                  className="w-full h-9 px-2 text-xs font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56]"
                >
                  <option value="TODOS">Todos los meses</option>
                  {meses.map((m) => (
                    <option key={m} value={m}>
                      {MONTH_NAMES[m] || `Mes ${m}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2 flex items-center gap-1">
                <input
                  type="date"
                  aria-label="Fecha desde"
                  value={filters.fechaDesde}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      fechaDesde: e.target.value,
                      mesPlanilla: 'TODOS',
                    }))
                  }
                  className="w-1/2 h-9 px-1.5 text-[11px] font-mono bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56]"
                />
                <input
                  type="date"
                  aria-label="Fecha hasta"
                  value={filters.fechaHasta}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      fechaHasta: e.target.value,
                      mesPlanilla: 'TODOS',
                    }))
                  }
                  className="w-1/2 h-9 px-1.5 text-[11px] font-mono bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56]"
                />
              </div>

              <div className="lg:col-span-2 relative">
                <Search
                  className="w-3.5 h-3.5 text-[#566885] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={filters.busqueda}
                  onChange={(e) => setFilters((prev) => ({ ...prev, busqueda: e.target.value }))}
                  placeholder="Compulsa, droga, OC..."
                  className="w-full h-9 pl-8 pr-2.5 text-xs bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] placeholder:text-[#566885]/70 focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                />
              </div>
            </div>

            {showMarketRef && (
              <div className="text-[11px] text-[#0070B8] font-medium">
                Cruce informativo activo con Base compartida (≥ 2026): muestra el último{' '}
                <strong>PCIO 1</strong> de referencia por monodroga. No altera los totales de OSFA.
                {groupBy !== 'monodroga' && activeTab === 'resumen' && (
                  <span className="ml-1 text-[#566885]">
                    (En Resumen, cambiá el agrupador a <strong>Monodroga</strong> para ver la
                    columna.)
                  </span>
                )}
              </div>
            )}
          </div>

          {/* TAB 1: Compact Summary in Averages (default) */}
          {activeTab === 'resumen' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 print-avoid-break">
                <div className="bg-white border border-[#D8E2EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-semibold text-[#566885]">
                    Cantidad promedio cotizada
                  </div>
                  <div className="text-lg font-extrabold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(kpis.promedioCantidad, 1)}
                  </div>
                </div>
                <div className="bg-white border border-[#D8E2EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-semibold text-[#566885]">
                    Importe unitario promedio
                  </div>
                  <div className="text-lg font-extrabold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatCurrencyARS(kpis.promedioImporteUnitario)}
                  </div>
                </div>
                <div className="bg-white border border-[#D8E2EC] rounded-lg p-3.5">
                  <div className="text-[11px] font-semibold text-[#566885]">
                    Total cotizado promedio
                  </div>
                  <div className="text-lg font-extrabold text-[#0070B8] font-mono tabular-nums mt-0.5">
                    {formatCurrencyARS(kpis.promedioTotalCotizado)}
                  </div>
                </div>
                <div className="bg-[#F5FAEF] border border-[#82C31A]/40 rounded-lg p-3.5">
                  <div className="text-[11px] font-semibold text-[#3A5E3B]">
                    Monto adjudicado promedio
                  </div>
                  <div className="text-lg font-extrabold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatCurrencyARS(kpis.promedioAdjudicadoSobreAdj)}
                  </div>
                  <div className="text-[10px] font-mono text-[#3A5E3B] tabular-nums">
                    s/ total: {formatCurrencyARS(kpis.promedioAdjudicadoSobreTotal)}
                  </div>
                </div>
              </div>

              {renderCompactSummaryTable(false)}

              {chartData.length > 0 && (
                <div className="bg-white border border-[#D8E2EC] rounded-xl p-5 shadow-xs print-avoid-break">
                  <h2 className="text-[15px] font-extrabold text-[#162C56] tracking-tight mb-1">
                    Total Cotizado vs. $$ Adjudicado por {GROUP_LABELS[groupBy]}
                  </h2>
                  <p className="text-xs text-[#566885] mb-3">
                    {groupBy === 'mesPlanilla'
                      ? 'Evolución mensual en pesos (≥ 2026).'
                      : `Top ${chartData.length} grupos por monto total cotizado.`}
                  </p>
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: '#566885' }}
                          axisLine={{ stroke: '#D8E2EC' }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => formatCurrencyCompact(Number(v))}
                          tick={{ fontSize: 11, fill: '#566885' }}
                          axisLine={false}
                          tickLine={false}
                          width={78}
                        />
                        <Tooltip
                          formatter={(value) => formatCurrencyARS(Number(value))}
                          labelFormatter={(_label, payload) =>
                            payload && payload[0]?.payload?.fullName
                              ? String(payload[0].payload.fullName)
                              : String(_label)
                          }
                          contentStyle={{
                            backgroundColor: '#FFFFFF',
                            borderColor: '#D8E2EC',
                            borderRadius: '8px',
                            fontSize: '12px',
                            color: '#162C56',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar
                          dataKey="Cotizado"
                          name="Total Cotizado ($)"
                          fill="#162C56"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="Adjudicado"
                          name="$$ Adjudicado"
                          fill="#82C31A"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: Paginated Compact Detail Table (8 visible cols + expandable "Ver más") */}
          {activeTab === 'detalle' && (
            <>
              {/* On A4 print while on Detalle, print compact Resumen table instead of thousands of rows */}
              <div className="print-only-block">{renderCompactSummaryTable(true)}</div>

              <div className="bg-white border border-[#D8E2EC] border-t-[3px] border-t-[#82C31A] rounded-xl overflow-hidden shadow-xs print-screen-only">
                <div className="px-5 py-3.5 border-b border-[#D8E2EC] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-extrabold text-[#162C56] tracking-tight">
                      Detalle de renglones OSFA ({formatNumberAR(sortedDetailRows.length)})
                    </h2>
                    <p className="text-xs text-[#566885] mt-0.5">{COSTO_ESTIMATIVO_NOTA}</p>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#566885]">
                    <span>Filas por página:</span>
                    <select
                      aria-label="Filas por página"
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value) as 25 | 50 | 100)}
                      className="h-8 px-2 text-xs font-mono font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-md text-[#162C56]"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>
                </div>

                {paginatedRows.length === 0 ? (
                  <div className="p-8 text-xs text-[#566885] text-center">
                    No hay renglones que coincidan con el período o filtros seleccionados.
                  </div>
                ) : (
                  <div className="overflow-x-auto print-table-wrapper">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F3F7FA] border-b border-[#D8E2EC] text-[10px] font-mono uppercase tracking-[0.06em] text-[#566885]">
                          <th className="py-2.5 px-4 whitespace-nowrap">Fecha</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Estado</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Compulsa</th>
                          <th className="py-2.5 px-3 min-w-[220px]">Monodroga / Detalle</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Laboratorio</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">Cantidad</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            Total Cotizado ($)
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            $$ Adjudicado ($)
                          </th>
                          {showMarketRef && (
                            <th className="py-2.5 px-3 text-right whitespace-nowrap text-[#0070B8]">
                              Ref. Mercado (PCIO 1)
                            </th>
                          )}
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#162C56]/8 text-xs">
                        {paginatedRows.map((row) => {
                          const isExpanded = expandedRowId === row.id;
                          const isAltOpen = expandedAltRowId === row.id;
                          const refEntry = showMarketRef
                            ? marketRefMap.get(normalizeMonodrogaKey(row.monodroga))
                            : undefined;
                          const colCount = showMarketRef ? 10 : 9;

                          return (
                            <Fragment key={row.id}>
                              <tr className="hover:bg-[#F7FAFC] transition-colors">
                                <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                                  {formatDateAR(row.diaPlanilla)}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                                      row.adjudicado
                                        ? 'bg-[#82C31A] text-[#162C56]'
                                        : 'bg-[#E8EEF5] text-[#566885]'
                                    }`}
                                  >
                                    {row.adjudicado ? 'Adjudicado' : 'No Adjudicado'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-mono text-[11px] font-bold text-[#0070B8] whitespace-nowrap">
                                    {row.compulsa || '—'}
                                  </div>
                                  <div className="text-[10px] font-normal text-[#566885] leading-snug mt-0.5 print:whitespace-normal">
                                    OSFA
                                  </div>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-bold text-[#162C56] text-[11px]">
                                    {row.monodroga || '—'}
                                  </div>
                                  <div className="text-[11px] text-[#566885] leading-snug">
                                    {row.detalle || '—'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-[#162C56] font-medium whitespace-nowrap">
                                  {row.laboratorio || '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                                  {formatNumberAR(row.cantidad)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-[11px] font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                                  {formatCurrencyARS(row.totalCotizado)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-[11px] font-bold tabular-nums whitespace-nowrap">
                                  <span
                                    className={row.adjudicado ? 'text-[#3A5E3B]' : 'text-[#566885]'}
                                  >
                                    {formatCurrencyARS(row.montoAdjudicado)}
                                  </span>
                                </td>
                                {showMarketRef && (
                                  <td className="py-2.5 px-3 text-right align-top">
                                    {refEntry ? (
                                      <div
                                        className="leading-tight"
                                        title={`${refEntry.ganador || refEntry.lab1}${refEntry.proceso ? ` · ${refEntry.proceso}` : ''}${refEntry.cliente ? ` · ${refEntry.cliente}` : ''}${refEntry.fApertura ? ` · ${formatDateAR(refEntry.fApertura)}` : ''}`}
                                      >
                                        <div className="font-mono text-[11px] font-bold text-[#0070B8] tabular-nums whitespace-nowrap">
                                          {formatCurrencyARS(refEntry.pcio1)}
                                        </div>
                                        {(refEntry.ganador || refEntry.lab1) && (
                                          <div className="text-[10px] text-[#566885] truncate max-w-[155px] print:max-w-none print:whitespace-normal ml-auto mt-0.5">
                                            {refEntry.ganador || refEntry.lab1}
                                          </div>
                                        )}
                                        {refEntry.fApertura && (
                                          <div className="text-[10px] font-mono text-[#566885]/85 tabular-nums print:text-[#566885] print:whitespace-nowrap">
                                            {formatDateAR(refEntry.fApertura)}
                                          </div>
                                        )}
                                        {refEntry.proceso && (
                                          <div className="text-[10px] font-mono font-semibold text-[#0070B8] leading-snug max-w-[170px] break-words print:max-w-none print:whitespace-normal ml-auto mt-0.5">
                                            {refEntry.proceso}
                                          </div>
                                        )}
                                        {refEntry.cliente && (
                                          <div className="text-[9.5px] text-[#566885] leading-tight max-w-[170px] break-words print:max-w-none print:whitespace-normal ml-auto">
                                            {refEntry.cliente}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-[#566885]">—</span>
                                    )}
                                  </td>
                                )}
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedRowId(isExpanded ? null : row.id)
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-[#0070B8] bg-[#E6F2FA] hover:bg-[#D5E9F7] rounded-md cursor-pointer transition-colors"
                                  >
                                    <span>{isExpanded ? 'Ocultar' : 'Ver más'}</span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                    )}
                                  </button>
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr className="bg-[#FAFCFE]">
                                  <td colSpan={colCount} className="px-5 py-4 space-y-3">
                                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
                                      <div>
                                        <div className="meta-label mb-0.5">Tipo</div>
                                        <div className="font-mono font-semibold text-[#162C56]">
                                          {row.tipo || '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">Costo est.</div>
                                        <div className="font-mono text-[#162C56] tabular-nums">
                                          {formatCurrencyARS(row.costo)}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">R [%] (Excel)</div>
                                        <div className="font-mono text-[#566885] tabular-nums">
                                          {row.rPorcOriginal || '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">Imp. Unitario</div>
                                        <div className="font-mono font-semibold text-[#162C56] tabular-nums">
                                          {formatCurrencyARS(row.importe)}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">Asignado</div>
                                        <div className="text-[#162C56]">{row.asignado || '—'}</div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">OC IOSFA</div>
                                        <div className="font-mono font-semibold text-[#162C56]">
                                          {row.ocIosfa || '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">NV Emitida</div>
                                        <div className="font-mono text-[#566885]">
                                          {row.nvEmitida || '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="meta-label mb-0.5">Remito</div>
                                        <div className="font-mono text-[#566885]">
                                          {row.remito || '—'}
                                        </div>
                                      </div>
                                    </div>

                                    {row.laboratorioOriginal &&
                                      row.laboratorioOriginal !== row.laboratorio && (
                                        <div className="text-[11px] text-[#566885]">
                                          Laboratorio crudo en Excel:{' '}
                                          <code className="font-mono text-[#162C56]">
                                            {row.laboratorioOriginal}
                                          </code>
                                        </div>
                                      )}

                                    {!row.adjudicado && (
                                      <div className="pt-2 border-t border-[#D8E2EC] space-y-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedAltRowId(isAltOpen ? null : row.id)
                                          }
                                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-[#EEF8DC] hover:bg-[#E1F3C2] text-[#3A5E3B] border border-[#82C31A]/40 rounded-md cursor-pointer transition-colors"
                                        >
                                          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>
                                            {isAltOpen
                                              ? 'Ocultar alternativas en cartera'
                                              : 'Ver alternativas en cartera'}
                                          </span>
                                        </button>

                                        {isAltOpen &&
                                          renderAlternativesPanel(row.monodroga, row.detalle)}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Pagination Footer */}
                {sortedDetailRows.length > 0 && (
                  <div className="px-5 py-3 border-t border-[#D8E2EC] bg-[#FAFCFE] flex flex-wrap items-center justify-between gap-3 text-xs text-[#566885]">
                    <span className="tabular-nums">
                      Mostrando{' '}
                      <strong className="text-[#162C56] font-bold">
                        {formatNumberAR(pageStart + 1)}–
                        {formatNumberAR(Math.min(pageStart + pageSize, sortedDetailRows.length))}
                      </strong>{' '}
                      de{' '}
                      <strong className="text-[#162C56] font-bold">
                        {formatNumberAR(sortedDetailRows.length)}
                      </strong>{' '}
                      renglones
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#D8E2EC] rounded-md text-[#162C56] hover:bg-[#F0F4F8] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Anterior</span>
                      </button>
                      <span className="px-2 font-mono text-[11px] font-bold text-[#162C56] tabular-nums">
                        {safePage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#D8E2EC] rounded-md text-[#162C56] hover:bg-[#F0F4F8] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <span>Siguiente</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
