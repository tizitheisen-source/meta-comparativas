import { Printer } from 'lucide-react';
import {
  DATA_SOURCE_LABELS,
  EnrichedTenderRecord,
  FilterState,
  LostClassification,
  SOURCE_FILTER_LABELS,
  SourceFilterId,
} from '../types';
import { buildExecutiveSummary, DashboardMetrics } from '../utils/calculations';
import { formatCurrencyARS, formatDateAR, formatMonthSelection, formatPercentAR } from '../utils/format';
import { DashboardView } from './DashboardView';
import { PrintHeader } from './PrintHeader';

interface ExecutiveReportViewProps {
  filteredRows: EnrichedTenderRecord[];
  allRows: EnrichedTenderRecord[];
  filters: FilterState;
  metrics: DashboardMetrics;
  rentaMinima: number;
  activeSource?: SourceFilterId;
}

const CLASSIFICATION_TEXT_COLOR: Record<LostClassification, string> = {
  'Bajar nuestro precio': 'text-[#0070B8] font-semibold',
  'Pedir mejora al laboratorio': 'text-[#162C56] font-semibold',
  'Otra causa': 'text-slate-600 font-medium',
  'Revisar datos': 'text-[#D97706] font-semibold',
};

export function ExecutiveReportView({
  filteredRows,
  allRows,
  filters,
  metrics,
  rentaMinima,
  activeSource = 'compartida',
}: ExecutiveReportViewProps) {
  const sourceLabel = SOURCE_FILTER_LABELS[activeSource];
  const showOrigen = activeSource === 'todas';
  const clienteLabel =
    filters.cliente ||
    (activeSource === 'compartida'
      ? 'Todos los clientes'
      : activeSource === 'todas'
      ? 'Todas las bases (consolidado)'
      : sourceLabel);
  const periodLabel = formatMonthSelection(filters.anio, filters.meses);
  const summary = buildExecutiveSummary(
    filteredRows,
    allRows,
    filters,
    metrics,
    rentaMinima,
    activeSource === 'compartida'
      ? undefined
      : activeSource === 'todas'
      ? 'todas las bases'
      : sourceLabel
  );

  const lostRows = filteredRows
    .filter((r) => !r.ganado)
    .sort((a, b) => (b.precioTotal ?? 0) - (a.precioTotal ?? 0));

  return (
    <div className="space-y-6">
      <PrintHeader
        titulo="Informe Ejecutivo por Cliente (Uso Interno)"
        cliente={clienteLabel}
        periodo={periodLabel}
        origen={sourceLabel}
        rentabilidad={`${formatPercentAR(rentaMinima, 1)} (predeterminada global)`}
        subtitulo="Confidencial Droguería META"
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight">
            Informe ejecutivo — {clienteLabel}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Uso interno · Origen: <strong>{sourceLabel}</strong> · Clasificación de pérdidas (renta
            mínima {formatPercentAR(rentaMinima, 1)}).
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Exportar PDF (A4)</span>
        </button>
      </div>

      {/* Auto-drafted Executive Summary */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5 print-avoid-break">
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-base font-semibold text-[#162C56]">Resumen ejecutivo automático</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Redactado dinámicamente a partir de los {metrics.cotizados} renglones filtrados · Emisión{' '}
            {formatDateAR(new Date())}.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-slate-700 leading-relaxed">
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-[#162C56] mb-1">Resultado del período</h3>
              <p>{summary.resultadoPeriodo}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#162C56] mb-1">
                Evolución frente al período anterior
              </h3>
              <p>{summary.evolucionAnterior}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#162C56] mb-1">
                Principales competidores
              </h3>
              <p>{summary.principalesCompetidores}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-[#162C56] mb-1.5">
                Productos perdidos de mayor importe
              </h3>
              {summary.topPerdidos.length === 0 ? (
                <p className="text-slate-500 text-xs">Sin renglones perdidos en la selección.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {summary.topPerdidos.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-start justify-between gap-3 py-1 border-b border-slate-100 last:border-0"
                    >
                      <span className="text-[#162C56] font-medium leading-snug">
                        <span className="font-mono text-[11px] font-normal text-slate-500 mr-1.5 tabular-nums">
                          {formatDateAR(r.fApertura)}
                        </span>
                        {r.detalle}{' '}
                        <span className="font-normal text-slate-500">({r.ganador})</span>
                      </span>
                      <span className="font-mono text-slate-700 tabular-nums shrink-0">
                        {formatCurrencyARS(r.precioTotal)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#162C56] mb-1.5">Acciones sugeridas</h3>
              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                {summary.accionesSugeridas.map((act, idx) => (
                  <li key={idx}>{act}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Classification summary strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 print-avoid-break">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-[#162C56]">
            Clasificación de renglones perdidos (renta mínima: {formatPercentAR(rentaMinima, 1)})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Distribución según relación entre precio ganador, costo actual y renta mínima objetivo.
          </p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div>
            <div className="text-xs text-slate-500">Bajar nuestro precio</div>
            <div className="text-2xl font-semibold text-[#0070B8] font-mono tabular-nums mt-0.5">
              {metrics.clasificaciones['Bajar nuestro precio']}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Renta obj. &ge; renta mínima</div>
          </div>
          <div className="lg:border-l lg:border-slate-100 lg:pl-4">
            <div className="text-xs text-slate-500">Pedir mejora al laboratorio</div>
            <div className="text-2xl font-semibold text-[#162C56] font-mono tabular-nums mt-0.5">
              {metrics.clasificaciones['Pedir mejora al laboratorio']}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Renta obj. &lt; renta mínima</div>
          </div>
          <div className="lg:border-l lg:border-slate-100 lg:pl-4">
            <div className="text-xs text-slate-500">Otra causa</div>
            <div className="text-2xl font-semibold text-slate-600 font-mono tabular-nums mt-0.5">
              {metrics.clasificaciones['Otra causa']}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">PCIO 1 &ge; Pcio VENTA</div>
          </div>
          <div className="lg:border-l lg:border-slate-100 lg:pl-4">
            <div className="text-xs text-slate-500">Revisar datos</div>
            <div className="text-2xl font-semibold text-[#D97706] font-mono tabular-nums mt-0.5">
              {metrics.clasificaciones['Revisar datos']}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Alerta de precio</div>
          </div>
        </div>
      </div>

      {/* Embedded Dashboard */}
      <DashboardView
        metrics={metrics}
        filters={filters}
        activeSource={activeSource}
        embedded
        rentaAplicadaEmbedded={rentaMinima}
      />

      {/* Full Lost Rows Classification Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-[#162C56]">
            Detalle de renglones perdidos y acción recomendada
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {lostRows.length} renglones perdidos evaluados con renta mínima de{' '}
            {formatPercentAR(rentaMinima, 1)}.
          </p>
        </div>

        {lostRows.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 text-center">
            No se registran renglones perdidos para los filtros actuales.
          </div>
        ) : (
          <div className="overflow-x-auto print-table-wrapper">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2 px-3 whitespace-nowrap">Fecha</th>
                  {showOrigen && <th className="py-2 px-3 whitespace-nowrap">Origen</th>}
                  <th className="py-2 px-3">Proceso / R</th>
                  <th className="py-2 px-3">Producto / Lab</th>
                  <th className="py-2 px-3">Ganador</th>
                  <th className="py-2 px-3 text-right">Pcio META</th>
                  <th className="py-2 px-3 text-right">Pcio 1°</th>
                  <th className="py-2 px-3 text-right">Renta obj.</th>
                  <th className="py-2 px-3 text-right">Importe</th>
                  <th className="py-2 px-3">Clasificación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {lostRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateAR(row.fApertura)}
                    </td>
                    {showOrigen && (
                      <td className="py-2.5 px-3 text-[11px] font-medium text-[#0070B8] whitespace-nowrap">
                        {row.source ? DATA_SOURCE_LABELS[row.source] : 'Base compartida'}
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <div className="font-mono text-[11px] text-[#162C56] whitespace-nowrap">
                        {row.proceso} · R {row.r || '—'}
                      </div>
                      <div className="text-[10px] font-normal text-[#566885] leading-snug mt-0.5 max-w-[200px] break-words print:max-w-none print:whitespace-normal">
                        {row.nombreCliente ||
                          (row.source === 'osfa'
                            ? 'OSFA'
                            : row.source === 'dadse'
                            ? 'DADSE'
                            : '—')}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#162C56] leading-tight">{row.detalle}</div>
                      <div className="text-[11px] text-slate-500">{row.laboratorio}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{row.ganador}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                      {formatCurrencyARS(row.pcioVenta)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                      {formatCurrencyARS(row.pcio1)}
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
                    <td className="py-2.5 px-3 text-right font-mono text-[11px] font-medium text-[#162C56] tabular-nums whitespace-nowrap">
                      {formatCurrencyARS(row.precioTotal)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-[11px] whitespace-nowrap ${
                        row.clasificacionPerdido
                          ? CLASSIFICATION_TEXT_COLOR[row.clasificacionPerdido]
                          : 'text-slate-500'
                      }`}
                    >
                      {row.clasificacionPerdido || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
