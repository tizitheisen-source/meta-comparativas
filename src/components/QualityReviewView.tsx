import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, Pencil, Printer, X } from 'lucide-react';
import {
  DATA_SOURCE_LABELS,
  EnrichedTenderRecord,
  SOURCE_FILTER_LABELS,
  SourceFilterId,
} from '../types';
import { COSTO_ESTIMATIVO_NOTA } from '../utils/calculations';
import { formatCurrencyARS, formatDateAR, formatNumberAR } from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface QualityReviewViewProps {
  allRows: EnrichedTenderRecord[];
  activeSource: SourceFilterId;
  onChangeSource: (source: SourceFilterId) => void;
  sourceAlertCounts: Record<SourceFilterId, number>;
  selectedCliente: string;
  onSelectCliente: (cliente: string) => void;
  onEditRow?: (row: EnrichedTenderRecord) => void;
}

const SOURCE_ORDER: SourceFilterId[] = ['compartida', 'osfa', 'dadse', 'todas'];

export function QualityReviewView({
  allRows,
  activeSource,
  onChangeSource,
  sourceAlertCounts,
  selectedCliente,
  onSelectCliente,
  onEditRow,
}: QualityReviewViewProps) {
  const sourceLabel = SOURCE_FILTER_LABELS[activeSource];
  const showOrigen = activeSource === 'todas';
  const showEditCol =
    Boolean(onEditRow) && (activeSource === 'compartida' || activeSource === 'todas');
  const [filterMode, setFilterMode] = useState<'TODAS' | 'PRECIO' | 'CANTIDAD'>('TODAS');

  const clientAlertCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allRows) {
      if (!r.tieneAlerta) continue;
      counts.set(r.nombreCliente, (counts.get(r.nombreCliente) ?? 0) + 1);
    }
    if (selectedCliente && !counts.has(selectedCliente)) {
      counts.set(selectedCliente, 0);
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'es-AR')
    );
  }, [allRows, selectedCliente]);

  const scopedAllRows = useMemo(
    () =>
      selectedCliente
        ? allRows.filter((r) => r.nombreCliente === selectedCliente)
        : allRows,
    [allRows, selectedCliente]
  );

  const flaggedAll = useMemo(
    () => scopedAllRows.filter((r) => r.tieneAlerta),
    [scopedAllRows]
  );
  const flaggedPrecio = useMemo(
    () => flaggedAll.filter((r) => r.revisarPrecio),
    [flaggedAll]
  );
  const flaggedCantidad = useMemo(
    () => flaggedAll.filter((r) => r.revisarCantidad),
    [flaggedAll]
  );

  const visibleRows = useMemo(
    () =>
      flaggedAll.filter((r) => {
        if (filterMode === 'PRECIO') return r.revisarPrecio;
        if (filterMode === 'CANTIDAD') return r.revisarCantidad;
        return true;
      }),
    [flaggedAll, filterMode]
  );

  const modeSubtitle =
    filterMode === 'PRECIO'
      ? 'Filtro: Revisar precio'
      : filterMode === 'CANTIDAD'
      ? 'Filtro: Revisar cantidad'
      : 'Filtro: Todas las observaciones';

  return (
    <div className="space-y-6">
      <PrintHeader
        titulo="Revisar datos — Control de calidad"
        cliente={
          selectedCliente ||
          (activeSource === 'compartida' || activeSource === 'todas'
            ? 'Todos los clientes'
            : sourceLabel)
        }
        periodo="Base completa"
        origen={sourceLabel}
        subtitulo={modeSubtitle}
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight">
            Revisar datos
            {activeSource !== 'compartida' && (
              <span className="text-[#0070B8] font-normal"> · {sourceLabel}</span>
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Control automático de calidad sobre <strong>{sourceLabel}</strong>. Las filas marcadas
            con <strong>&quot;Revisar precio&quot;</strong> cuentan como ganadas o perdidas pero se
            excluyen de diferencias, rentas objetivo y pedidos a laboratorios.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Imprimir / PDF</span>
        </button>
      </div>

      {/* Source Switcher */}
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
                  onClick={() => {
                    onChangeSource(src);
                    onSelectCliente('');
                  }}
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

      {/* Active client scope indicator */}
      {selectedCliente && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F0F7FC] border border-[#0070B8]/30 rounded-md text-xs text-[#162C56] print-screen-only">
          <span>
            Filtrando observaciones del cliente:{' '}
            <strong className="text-[#0070B8]">{selectedCliente}</strong>
          </span>
          <button
            type="button"
            onClick={() => onSelectCliente('')}
            className="inline-flex items-center gap-1 font-medium text-[#0070B8] hover:text-[#0B4F8A] cursor-pointer whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ver todos los clientes</span>
          </button>
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 print-avoid-break">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total filas con alertas</div>
          <div className="text-2xl font-semibold text-[#162C56] font-mono tabular-nums mt-1">
            {formatNumberAR(flaggedAll.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            sobre {formatNumberAR(scopedAllRows.length)} renglones{' '}
            {selectedCliente ? 'del cliente' : 'en base'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Revisar precio</div>
          <div className="text-2xl font-semibold text-[#D97706] font-mono tabular-nums mt-1">
            {formatNumberAR(flaggedPrecio.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            PCIO 1 vacío, &gt; 2× o &lt; 0,5× Pcio VENTA
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Revisar cantidad</div>
          <div className="text-2xl font-semibold text-[#162C56] font-mono tabular-nums mt-1">
            {formatNumberAR(flaggedCantidad.length)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Total no coincide con C. ENV ni C.UNIT
          </div>
        </div>
      </div>

      {/* Filter buttons + Client selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print-screen-only">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-md w-fit">
          {(
            [
              ['TODAS', `Todas (${flaggedAll.length})`],
              ['PRECIO', `Revisar precio (${flaggedPrecio.length})`],
              ['CANTIDAD', `Revisar cantidad (${flaggedCantidad.length})`],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === mode
                  ? 'bg-white text-[#162C56] shadow-xs'
                  : 'text-slate-600 hover:text-[#162C56]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="qa-cliente-select"
            className="text-xs font-medium text-slate-600 whitespace-nowrap"
          >
            Cliente:
          </label>
          <select
            id="qa-cliente-select"
            value={selectedCliente}
            onChange={(e) => onSelectCliente(e.target.value)}
            className="h-8 min-w-[220px] max-w-full px-2.5 text-xs bg-white border border-slate-300 rounded-md text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
          >
            <option value="">Todos los clientes con alertas</option>
            {clientAlertCounts.map(([cliente, count]) => (
              <option key={cliente} value={cliente}>
                {cliente} ({formatNumberAR(count)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {visibleRows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center print-avoid-break">
          <CheckCircle2 className="w-10 h-10 text-[#0070B8] mx-auto mb-2.5" aria-hidden="true" />
          <div className="text-base font-semibold text-[#162C56]">
            No hay observaciones en esta categoría
          </div>
          <p className="text-sm text-slate-500 mt-1">
            {selectedCliente
              ? `El cliente ${selectedCliente} no registra filas pendientes para el filtro seleccionado.`
              : 'Todos los registros evaluados cumplen las reglas de control de calidad.'}
          </p>
          {selectedCliente && (
            <button
              type="button"
              onClick={() => onSelectCliente('')}
              className="mt-4 px-3 py-1.5 text-xs font-medium text-[#0070B8] bg-white border border-[#0070B8]/40 hover:bg-[#F0F7FC] rounded-md cursor-pointer print-screen-only"
            >
              Ver todos los clientes
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
          <div className="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0 print-table-wrapper">
            <table className="w-full min-w-max text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-3 whitespace-nowrap">Fecha</th>
                  {showOrigen && <th className="py-2.5 px-3 whitespace-nowrap">Origen</th>}
                  <th className="py-2.5 px-3">Fila Excel</th>
                  <th className="py-2.5 px-3">Proceso / Cliente</th>
                  <th className="py-2.5 px-3">Producto</th>
                  <th className="py-2.5 px-3 text-right">C. Env / Unit</th>
                  <th className="py-2.5 px-3 text-right">Pcio VENTA</th>
                  <th className="py-2.5 px-3 text-right">Precio Total</th>
                  <th className="py-2.5 px-3 text-right">PCIO 1</th>
                  <th className="py-2.5 px-3">Motivo de la marca</th>
                  {showEditCol && (
                    <th className="py-2.5 px-3 text-right whitespace-nowrap print-screen-only">
                      Acción
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateAR(row.fApertura)}
                    </td>
                    {showOrigen && (
                      <td className="py-3 px-3 text-[11px] font-medium text-[#0070B8] whitespace-nowrap">
                        {row.source ? DATA_SOURCE_LABELS[row.source] : 'Base compartida'}
                      </td>
                    )}
                    <td className="py-3 px-3 font-mono font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                      #{row.filaExcel}
                    </td>
                    <td className="py-3 px-3">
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
                    <td className="py-3 px-3 max-w-[230px]">
                      <div className="font-medium text-[#162C56] leading-snug">{row.detalle}</div>
                      <div className="text-[11px] text-slate-500">{row.laboratorio}</div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                      {formatNumberAR(row.cEnv)} / {formatNumberAR(row.cUnit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                      {formatCurrencyARS(row.pcioVenta)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                      {formatCurrencyARS(row.precioTotal)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[11px] text-[#D97706] font-medium tabular-nums whitespace-nowrap">
                      {formatCurrencyARS(row.pcio1)}
                    </td>
                    <td className="py-3 px-3 min-w-[220px]">
                      <div className="space-y-1 text-[11px]">
                        {row.revisarPrecio && (
                          <div className="flex items-start gap-1.5 text-[#92400E]">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                            <span>
                              <strong>Revisar precio:</strong> {row.motivosPrecio.join('; ')}.
                            </span>
                          </div>
                        )}
                        {row.revisarCantidad && (
                          <div className="flex items-start gap-1.5 text-[#991B1B]">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                            <span>
                              <strong>Revisar cantidad:</strong> {row.motivosCantidad.join('; ')}.
                            </span>
                          </div>
                        )}
                      </div>
                    </td>
                    {showEditCol && (
                      <td className="py-3 px-3 text-right whitespace-nowrap print-screen-only">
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
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/70 text-[11px] text-slate-600">
            {COSTO_ESTIMATIVO_NOTA}
          </div>
        </div>
      )}
    </div>
  );
}
