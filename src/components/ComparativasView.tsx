import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, BarChart3, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, FilePlus2, Pencil, Plus, SearchX, Sparkles } from 'lucide-react';
import {
  CotizadorRecord,
  DATA_SOURCE_LABELS,
  EnrichedTenderRecord,
  FilterState,
  SOURCE_FILTER_LABELS,
  SourceFilterId,
} from '../types';
import {
  COSTO_ESTIMATIVO_NOTA,
  LAB1_MISSING_LABEL,
  matchAlternativeProduct,
  normalizeMonodrogaKey,
  normalizeTextKey,
} from '../utils/calculations';
import { exportComparativasToExcel } from '../utils/excel';
import { formatCurrencyARS, formatDateAR, formatMonthSelection, formatPercentAR } from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface ComparativasViewProps {
  rows: EnrichedTenderRecord[];
  filters: FilterState;
  activeSource?: SourceFilterId;
  cotizadorRecords?: CotizadorRecord[];
  onOpenDashboard: () => void;
  onResetFilters: () => void;
  onEditRow?: (row: EnrichedTenderRecord) => void;
  onOpenAiUpload?: () => void;
  onOpenManualEntry?: () => void;
}

type SortKey =
  | 'fApertura'
  | 'nombreCliente'
  | 'proceso'
  | 'detalle'
  | 'laboratorio'
  | 'pcioVenta'
  | 'precioTotal'
  | 'ganador'
  | 'lab1'
  | 'pcio1'
  | 'diferenciaVs1'
  | 'rentaActual'
  | 'rentaObjetivo';

const PAGE_SIZE = 15;

export function ComparativasView({
  rows,
  filters,
  activeSource = 'compartida',
  cotizadorRecords = [],
  onOpenDashboard,
  onResetFilters,
  onEditRow,
  onOpenAiUpload,
  onOpenManualEntry,
}: ComparativasViewProps) {
  const sourceLabel = SOURCE_FILTER_LABELS[activeSource];
  const showOrigen = activeSource === 'todas';
  const showEditCol =
    Boolean(onEditRow) && (activeSource === 'compartida' || activeSource === 'todas');
  const showQuickUpload =
    activeSource === 'compartida' && (Boolean(onOpenAiUpload) || Boolean(onOpenManualEntry));
  const [sortKey, setSortKey] = useState<SortKey>('fApertura');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [expandedAltRowId, setExpandedAltRowId] = useState<string | null>(null);
  const [quickUploadOpen, setQuickUploadOpen] = useState(false);
  const quickUploadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!quickUploadOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (quickUploadRef.current && !quickUploadRef.current.contains(e.target as Node)) {
        setQuickUploadOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickUploadOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [quickUploadOpen]);

  const cotizadorByMonodroga = useMemo(() => {
    const map = new Map<string, CotizadorRecord[]>();
    for (const item of cotizadorRecords) {
      if (!item.vigente) continue;
      const key = item.monodrogaNorm || normalizeMonodrogaKey(item.monodroga);
      if (!key) continue;
      const bucket = map.get(key);
      if (bucket) bucket.push(item);
      else map.set(key, [item]);
    }
    return map;
  }, [cotizadorRecords]);

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const va = a[sortKey];
      const vb = b[sortKey];
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb), 'es-AR')
        : String(vb).localeCompare(String(va), 'es-AR');
    });
    return copy;
  }, [rows, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = sortedRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'precioTotal' || key === 'fApertura' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const renderSortButton = (label: string, key: SortKey, alignRight = false) => (
    <button
      type="button"
      onClick={() => handleSort(key)}
      className={`inline-flex items-center gap-1 hover:text-[#162C56] cursor-pointer whitespace-nowrap ${
        alignRight ? 'justify-end w-full' : ''
      } ${sortKey === key ? 'text-[#162C56] font-semibold' : ''}`}
    >
      <span>{label}</span>
      <ArrowUpDown className="w-3 h-3 opacity-60 shrink-0" aria-hidden="true" />
    </button>
  );

  const periodLabel = formatMonthSelection(filters.anio, filters.meses);

  return (
    <div className="space-y-5">
      <PrintHeader
        titulo="Tabla de Comparativas"
        cliente={
          filters.cliente ||
          (activeSource === 'compartida' || activeSource === 'todas'
            ? 'Todos los clientes'
            : sourceLabel)
        }
        periodo={periodLabel}
        origen={sourceLabel}
        subtitulo={
          showOrigen
            ? 'Vista consolidada (almacenamiento aislado por base)'
            : undefined
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight">
            Comparativas renglón por renglón
            {activeSource !== 'compartida' && (
              <span className="text-[#0070B8] font-normal"> · {sourceLabel}</span>
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Detalle completo de ofertas cotizadas, ganadores y márgenes calculados dinámicamente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() =>
              exportComparativasToExcel(
                sortedRows,
                filters.cliente || (activeSource === 'compartida' ? 'Base' : sourceLabel),
                showOrigen
              )
            }
            disabled={sortedRows.length === 0}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-[#162C56] hover:bg-slate-50 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exportar Excel</span>
          </button>
          <button
            type="button"
            onClick={onOpenDashboard}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Hacer dashboard</span>
          </button>
        </div>
      </div>

      {sortedRows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
          <SearchX className="w-10 h-10 text-slate-300 mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#162C56]">Sin resultados para estos filtros</h2>
          <p className="text-sm text-slate-500 mt-1">
            Probá quitando alguno de los filtros activos o buscando otra monodroga.
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 px-4 py-2 text-xs font-medium bg-[#162C56] text-white rounded-md hover:bg-[#0B4F8A] cursor-pointer"
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0 print-table-wrapper">
            <table className="w-full min-w-max text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-3">{renderSortButton('Fecha', 'fApertura')}</th>
                  {showOrigen && <th className="py-2.5 px-3 whitespace-nowrap">Origen</th>}
                  <th className="py-2.5 px-3">{renderSortButton('Proceso / Cliente', 'nombreCliente')}</th>
                  <th className="py-2.5 px-3">{renderSortButton('Producto', 'detalle')}</th>
                  <th className="py-2.5 px-3">{renderSortButton('Laboratorio', 'laboratorio')}</th>
                  <th className="py-2.5 px-3 text-right">{renderSortButton('Pcio META', 'pcioVenta', true)}</th>
                  <th className="py-2.5 px-3 text-right">{renderSortButton('Total', 'precioTotal', true)}</th>
                  <th className="py-2.5 px-3">{renderSortButton('Ganador', 'ganador')}</th>
                  <th className="py-2.5 px-3">{renderSortButton('LAB 1', 'lab1')}</th>
                  <th className="py-2.5 px-3 text-right">{renderSortButton('Pcio 1°', 'pcio1', true)}</th>
                  <th className="py-2.5 px-3 text-right">{renderSortButton('Dif. vs 1°', 'diferenciaVs1', true)}</th>
                  <th className="py-2.5 px-3 text-right">{renderSortButton('Renta act.', 'rentaActual', true)}</th>
                  <th className="py-2.5 px-3 text-right">{renderSortButton('Renta obj.', 'rentaObjetivo', true)}</th>
                  {showEditCol && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap print-screen-only">
                      Acción
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {/* Screen uses pagination; print renders all rows via CSS */}
                {sortedRows.map((row, index) => {
                  const inCurrentPage =
                    index >= (safePage - 1) * PAGE_SIZE && index < safePage * PAGE_SIZE;
                  const monoKey = normalizeMonodrogaKey(row.monodroga);
                  const alts = monoKey
                    ? (cotizadorByMonodroga.get(monoKey) ?? [])
                        .map((item) => ({
                          item,
                          match: matchAlternativeProduct(
                            {
                              monodroga: row.monodroga,
                              detalle: row.detalle,
                              codigo: row.codigo,
                            },
                            {
                              monodroga: item.monodroga,
                              detalle: item.detalle,
                              codigo: item.codigo,
                            }
                          ),
                        }))
                        .filter((x) => x.match.matches)
                    : [];
                  const isAltExpanded = expandedAltRowId === row.id && inCurrentPage;
                  const colCount = (showOrigen ? 13 : 12) + (showEditCol ? 1 : 0);
                  return (
                    <Fragment key={row.id}>
                      <tr
                        className={`hover:bg-slate-50/80 transition-colors ${
                          inCurrentPage ? '' : 'hidden print:table-row'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDateAR(row.fApertura)}
                        </td>
                        {showOrigen && (
                          <td className="py-2.5 px-3 text-[11px] font-medium text-[#0070B8] whitespace-nowrap">
                            {row.source ? DATA_SOURCE_LABELS[row.source] : 'Base compartida'}
                          </td>
                        )}
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-[11px] font-bold text-[#0070B8] leading-tight tabular-nums whitespace-nowrap">
                            {row.proceso} · R {row.r || '—'}
                          </div>
                          <div className="text-[10px] font-normal text-[#566885] leading-snug mt-0.5 max-w-[220px] break-words print:max-w-none print:whitespace-normal">
                            {row.nombreCliente ||
                              (row.source === 'osfa'
                                ? 'OSFA'
                                : row.source === 'dadse'
                                ? 'DADSE'
                                : '—')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 max-w-[260px]">
                          <div className="font-medium text-[#162C56] leading-tight truncate" title={row.detalle}>
                            {row.detalle}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span className="truncate">{row.monodroga}</span>
                            {row.tieneAlerta && (
                              <span className="text-[#D97706] font-medium">
                                · {[
                                  row.revisarPrecio ? 'Revisar precio' : '',
                                  row.revisarCantidad ? 'Revisar cantidad' : '',
                                ]
                                  .filter(Boolean)
                                  .join(', ')}
                              </span>
                            )}
                            {alts.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAltRowId((prev) => (prev === row.id ? null : row.id))
                                }
                                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#0070B8] hover:text-[#0B4F8A] cursor-pointer print-screen-only"
                              >
                                <span>{alts.length} alt.</span>
                                {isAltExpanded ? (
                                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 text-slate-700 whitespace-nowrap"
                          title={
                            row.laboratorioOriginal &&
                            normalizeTextKey(row.laboratorioOriginal) !== row.laboratorio
                              ? `Valor original en Excel: "${row.laboratorioOriginal}"`
                              : undefined
                          }
                        >
                          {row.laboratorio || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(row.pcioVenta)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-medium text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(row.precioTotal)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className={row.ganado ? 'font-semibold text-[#0070B8]' : 'text-slate-700'}>
                            {row.ganador || '—'}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {row.ganado ? 'Ganado' : 'Perdido'}
                            {row.perdidoMenos1Pct ? ' · <1%' : ''}
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 whitespace-nowrap"
                          title={
                            row.lab1 === LAB1_MISSING_LABEL
                              ? `N/A (sin info). Valor original en Excel: ${row.lab1Original ? `"${row.lab1Original}"` : '(vacío)'}`
                              : row.lab1Original &&
                                normalizeTextKey(row.lab1Original) !== row.lab1
                              ? `Valor original en Excel: "${row.lab1Original}"`
                              : undefined
                          }
                        >
                          <span
                            className={
                              row.lab1 === LAB1_MISSING_LABEL
                                ? 'text-[11px] text-slate-500 italic'
                                : 'text-slate-700'
                            }
                          >
                            {row.lab1}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(row.pcio1)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
                            row.revisarPrecio
                              ? 'text-slate-400'
                              : row.perdidoMenos1Pct
                              ? 'text-[#D97706] font-semibold'
                              : 'text-slate-700'
                          }`}
                        >
                          {row.revisarPrecio ? 'Excl.' : formatPercentAR(row.diferenciaVs1)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                          {formatPercentAR(row.rentaActual)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
                            row.revisarPrecio
                              ? 'text-slate-400'
                              : row.rentaObjetivo !== null && row.rentaObjetivo < 0
                              ? 'text-[#D9383A] font-semibold'
                              : 'text-[#0070B8]'
                          }`}
                        >
                          {row.revisarPrecio ? 'Excl.' : formatPercentAR(row.rentaObjetivo)}
                        </td>
                        {showEditCol && (
                          <td className="py-2.5 px-3 text-right whitespace-nowrap print-screen-only">
                            {row.source === 'compartida' ||
                            (!row.source && activeSource === 'compartida') ? (
                              <button
                                type="button"
                                onClick={() => onEditRow?.(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0070B8] bg-[#F0F7FC] border border-[#0070B8]/30 hover:bg-[#0070B8] hover:text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                                title={`Editar fila #${row.filaExcel}`}
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                                <span>Editar</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-300">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                      {isAltExpanded && (
                        <tr className="bg-[#F0F7FC]/70 print-screen-only">
                          <td colSpan={colCount} className="px-4 py-3">
                            <div className="text-[11px] font-bold text-[#162C56] mb-2">
                              Alternativas vigentes en COTIZADOR para {row.monodroga} ({alts.length})
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {alts.slice(0, 9).map(({ item: alt, match }) => (
                                <div
                                  key={alt.id}
                                  className="px-3 py-2 rounded bg-white border border-[#D8E2EC] flex items-start justify-between gap-3 text-[11px]"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[#162C56] truncate" title={alt.detalle}>
                                      {alt.detalle}
                                    </div>
                                    <div className="text-[#566885] truncate">
                                      {alt.laboratorio || '—'}
                                      {alt.lista ? ` · ${alt.lista}` : ''}
                                    </div>
                                    {match.warning && (
                                      <div className="mt-1 text-[10px] font-semibold text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] inline-block px-1.5 py-0.5 rounded">
                                        {match.warning}
                                      </div>
                                    )}
                                  </div>
                                  <div className="font-mono font-bold text-[#0070B8] shrink-0 tabular-nums">
                                    {formatCurrencyARS(alt.costo)}
                                  </div>
                                </div>
                              ))}
                            </div>
                            {alts.length > 9 && (
                              <div className="text-[10px] text-[#566885] mt-1.5">
                                Mostrando 9 de {alts.length} alternativas. Consultá el listado completo en COTIZADOR / SIMULADOR.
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

          <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/70 text-[11px] text-slate-600">
            {COSTO_ESTIMATIVO_NOTA}
          </div>

          {/* Pagination footer (hidden when printing) */}
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600 print-screen-only">
            <div className="tabular-nums">
              Página <strong className="text-[#162C56]">{safePage}</strong> de {totalPages} ·{' '}
              Mostrando {paginatedRows.length} de {sortedRows.length} renglones
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Página anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                aria-label="Página siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick-access floating side button (strictly Base compartida, hidden in OSFA/DADSE & print) */}
      {showQuickUpload && (
        <div ref={quickUploadRef} className="print-screen-only">
          {/* Desktop & Tablet: discreet fixed right-edge vertical tab */}
          <button
            type="button"
            onClick={() => setQuickUploadOpen((prev) => !prev)}
            aria-expanded={quickUploadOpen}
            aria-label="Subir Comparativa"
            title="Acceso rápido: Subir Comparativa (IA) o Carga Manual"
            className="hidden md:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-1.5 px-2 py-3 bg-[#0070B8] hover:bg-[#162C56] text-white text-[11px] font-bold tracking-wide rounded-l-lg shadow-lg border border-r-0 border-[#162C56]/25 transition-colors cursor-pointer print-screen-only"
          >
            <Plus className="w-3.5 h-3.5 text-[#82C31A] shrink-0" aria-hidden="true" />
            <span className="[writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
              Subir Comparativa
            </span>
          </button>

          {/* Mobile: compact bottom-right floating action button */}
          <button
            type="button"
            onClick={() => setQuickUploadOpen((prev) => !prev)}
            aria-expanded={quickUploadOpen}
            aria-label="Subir Comparativa"
            title="Subir Comparativa"
            className="md:hidden fixed right-4 bottom-5 z-30 inline-flex items-center gap-1.5 h-11 px-3.5 bg-[#0070B8] hover:bg-[#162C56] text-white text-xs font-bold rounded-full shadow-lg border border-white/25 transition-colors cursor-pointer print-screen-only"
          >
            <Plus className="w-4 h-4 text-[#82C31A] shrink-0" aria-hidden="true" />
            <span>Subir</span>
          </button>

          {/* Quick action menu (both existing options) */}
          {quickUploadOpen && (
            <div
              role="menu"
              aria-label="Opciones para subir comparativa"
              className="fixed z-40 right-4 bottom-[72px] md:bottom-auto md:right-11 md:top-1/2 md:-translate-y-1/2 w-60 bg-white border border-[#D8E2EC] rounded-lg shadow-xl p-1.5 space-y-1 print-screen-only"
            >
              <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#566885] border-b border-[#E8EEF5]">
                {DATA_SOURCE_LABELS.compartida}
              </div>
              {onOpenAiUpload && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickUploadOpen(false);
                    onOpenAiUpload();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-bold text-[#162C56] hover:bg-[#E6F2FA] rounded-md transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#0070B8] shrink-0" aria-hidden="true" />
                  <span>Subir Comparativa (IA)</span>
                </button>
              )}
              {onOpenManualEntry && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickUploadOpen(false);
                    onOpenManualEntry();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-xs font-bold text-[#162C56] hover:bg-[#E8EEF5] rounded-md transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4 text-[#162C56] shrink-0" aria-hidden="true" />
                  <span>Carga Manual</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
