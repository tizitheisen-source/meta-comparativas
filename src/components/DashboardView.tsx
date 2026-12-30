import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Download, Printer, RotateCcw, Save } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DATA_SOURCE_LABELS,
  DataSourceId,
  EnrichedTenderRecord,
  FilterState,
  ResolvedRentaMinima,
  SOURCE_FILTER_LABELS,
  SourceFilterId,
} from '../types';
import {
  computeDashboardMetrics,
  DashboardMetrics,
  recalculateRowsForThreshold,
} from '../utils/calculations';
import { exportDashboardToExcel } from '../utils/excel';
import {
  formatCurrencyARS,
  formatDateAR,
  formatMonthSelection,
  formatNumberAR,
  formatPercentAR,
} from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface DashboardViewProps {
  metrics: DashboardMetrics;
  filteredRows?: EnrichedTenderRecord[];
  filters: FilterState;
  activeSource?: SourceFilterId;
  embedded?: boolean;
  isAdmin?: boolean;
  resolvedDefaultRenta?: ResolvedRentaMinima;
  globalRentaMinima?: number;
  dashboardRentaOverride?: number | null;
  onChangeRentaOverride?: (value: number | null) => void;
  onSaveDefaultRenta?: (source: DataSourceId, cliente: string, valor: number) => void;
  rentaAplicadaEmbedded?: number;
}

function formatInputPercentAR(ratio: number): string {
  return (ratio * 100).toFixed(1).replace('.', ',');
}

function parseInputPercentAR(raw: string): number | null {
  const cleaned = raw.trim().replace(/%/g, '').replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return num;
}

export function DashboardView({
  metrics: baseMetrics,
  filteredRows,
  filters,
  activeSource = 'compartida',
  embedded = false,
  isAdmin = false,
  resolvedDefaultRenta,
  globalRentaMinima = 0.08,
  dashboardRentaOverride = null,
  onChangeRentaOverride,
  onSaveDefaultRenta,
  rentaAplicadaEmbedded,
}: DashboardViewProps) {
  const sourceLabel = SOURCE_FILTER_LABELS[activeSource];
  const showOrigen = activeSource === 'todas';
  const clienteLabel =
    filters.cliente ||
    (activeSource === 'compartida'
      ? 'Todos los clientes'
      : activeSource === 'todas'
      ? 'Todas las bases (consolidado)'
      : `${sourceLabel} (Base independiente)`);
  const periodLabel = formatMonthSelection(filters.anio, filters.meses);

  const defaultRenta: ResolvedRentaMinima = resolvedDefaultRenta ?? {
    valor: globalRentaMinima,
    alcance: 'global',
  };
  const activeRenta = embedded
    ? rentaAplicadaEmbedded ?? globalRentaMinima
    : dashboardRentaOverride ?? defaultRenta.valor;
  const isOverridden =
    !embedded &&
    dashboardRentaOverride !== null &&
    Math.abs(dashboardRentaOverride - defaultRenta.valor) > 0.0001;

  const [rentaInput, setRentaInput] = useState<string>(formatInputPercentAR(activeRenta));
  const [rentaError, setRentaError] = useState<string | null>(null);

  useEffect(() => {
    setRentaInput(formatInputPercentAR(activeRenta));
    setRentaError(null);
  }, [activeRenta, activeSource, filters.cliente]);

  // Recalculate threshold-dependent classifications in real time without touching raw records or base KPIs
  const metrics = useMemo(() => {
    if (embedded || !filteredRows) return baseMetrics;
    const adjustedRows = recalculateRowsForThreshold(filteredRows, activeRenta);
    return computeDashboardMetrics(adjustedRows);
  }, [embedded, filteredRows, baseMetrics, activeRenta]);

  const dateRange =
    metrics.fechaMin && metrics.fechaMax
      ? `${formatDateAR(metrics.fechaMin)} al ${formatDateAR(metrics.fechaMax)}`
      : 'Sin fechas disponibles';

  const topOferentes = metrics.primerosPuestos.slice(0, 8);
  const topLabs1 = metrics.rankingLab1.slice(0, 10);

  const baseAlcanceLabel =
    defaultRenta.alcance === 'cliente_base'
      ? `Predeterminada cliente/base: ${formatPercentAR(defaultRenta.valor, 1)}`
      : defaultRenta.alcance === 'base'
      ? `Predeterminada base (${sourceLabel}): ${formatPercentAR(defaultRenta.valor, 1)}`
      : `Base global: ${formatPercentAR(defaultRenta.valor, 1)}`;

  const rentaEstadoCorta = isOverridden
    ? `ajuste de vista · base ${formatPercentAR(defaultRenta.valor, 1)}`
    : defaultRenta.alcance === 'cliente_base'
    ? 'predeterminada cliente/base'
    : defaultRenta.alcance === 'base'
    ? `predeterminada ${sourceLabel}`
    : 'predeterminada global';

  const handleApplyRenta = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseInputPercentAR(rentaInput);
    if (parsed === null || parsed < 0 || parsed > 60) {
      setRentaError('Ingresá un porcentaje válido entre 0,0% y 60,0%.');
      return;
    }
    setRentaError(null);
    const ratio = parsed / 100;
    if (Math.abs(ratio - defaultRenta.valor) <= 0.0001) {
      onChangeRentaOverride?.(null);
    } else {
      onChangeRentaOverride?.(ratio);
    }
    setRentaInput(formatInputPercentAR(ratio));
  };

  const handleResetRenta = () => {
    setRentaError(null);
    onChangeRentaOverride?.(null);
    setRentaInput(formatInputPercentAR(defaultRenta.valor));
  };

  const handleSaveDefault = () => {
    if (!isAdmin || activeSource === 'todas') return;
    const parsed = parseInputPercentAR(rentaInput);
    if (parsed === null || parsed < 0 || parsed > 60) {
      setRentaError('Ingresá un porcentaje válido entre 0,0% y 60,0% antes de guardar.');
      return;
    }
    setRentaError(null);
    const ratio = parsed / 100;
    onSaveDefaultRenta?.(activeSource, filters.cliente, ratio);
    onChangeRentaOverride?.(null);
    setRentaInput(formatInputPercentAR(ratio));
  };

  const canSaveDefault =
    isAdmin &&
    activeSource !== 'todas' &&
    (() => {
      const parsed = parseInputPercentAR(rentaInput);
      const targetRatio = parsed !== null && parsed >= 0 && parsed <= 60 ? parsed / 100 : activeRenta;
      return Math.abs(targetRatio - defaultRenta.valor) > 0.0001;
    })();

  const handleExportExcel = () => {
    exportDashboardToExcel({
      metrics,
      origenLabel: sourceLabel,
      clienteLabel,
      periodoLabel: periodLabel,
      rentaAplicada: activeRenta,
      rentaEtiqueta: rentaEstadoCorta,
      rentaBase: defaultRenta.valor,
      includeOrigen: showOrigen,
    });
  };

  return (
    <div className="space-y-6">
      {!embedded && (
        <>
          <PrintHeader
            titulo="Dashboard Ejecutivo"
            cliente={clienteLabel}
            periodo={periodLabel}
            origen={sourceLabel}
            rentabilidad={`${formatPercentAR(activeRenta, 1)} (${rentaEstadoCorta})`}
            subtitulo={`${metrics.procesos} procesos · Rango: ${dateRange}`}
          />

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
            <div>
              <div className="meta-label text-[#0070B8] mb-1">
                Panel de gestión y adjudicaciones
              </div>
              <h1 className="text-[28px] font-extrabold text-[#162C56] tracking-[-0.03em] leading-tight">
                {clienteLabel}
              </h1>
              <p className="text-xs font-medium text-[#566885] mt-1 tabular-nums">
                {formatNumberAR(metrics.procesos)}{' '}
                {metrics.procesos === 1 ? 'proceso' : 'procesos'}
                <span className="mx-2 text-[#D8E2EC]" aria-hidden="true">·</span>
                {dateRange}
                <span className="mx-2 text-[#D8E2EC]" aria-hidden="true">·</span>
                {periodLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={metrics.cotizados === 0}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold bg-white border border-[#D8E2EC] text-[#162C56] hover:bg-[#F0F4F8] rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exportar Excel</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exportar PDF (A4)</span>
              </button>
            </div>
          </div>

          {/* Editable Minimum Profitability Control Bar (screen only; reflected in PrintHeader on A4) */}
          <div className="bg-white border border-[#D8E2EC] border-l-4 border-l-[#0070B8] rounded-lg px-5 py-3.5 shadow-[0_2px_4px_rgba(22,44,86,0.03)] print-screen-only">
            <form
              onSubmit={handleApplyRenta}
              className="flex flex-col xl:flex-row xl:items-center justify-between gap-3"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  htmlFor="dashboard-renta-input"
                  className="text-xs font-bold text-[#162C56] whitespace-nowrap"
                >
                  Rentabilidad mínima
                </label>
                <div className="relative w-24">
                  <input
                    id="dashboard-renta-input"
                    type="text"
                    inputMode="decimal"
                    value={rentaInput}
                    onChange={(e) => {
                      setRentaInput(e.target.value);
                      if (rentaError) setRentaError(null);
                    }}
                    aria-invalid={Boolean(rentaError)}
                    className="w-full h-9 pl-2.5 pr-6 text-xs font-mono font-bold text-[#162C56] bg-[#FAFCFE] border border-[#D8E2EC] rounded-md tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                  />
                  <span
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#566885] pointer-events-none"
                    aria-hidden="true"
                  >
                    %
                  </span>
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center justify-center h-9 px-3.5 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  Aplicar
                </button>

                <button
                  type="button"
                  onClick={handleResetRenta}
                  disabled={!isOverridden && rentaInput === formatInputPercentAR(defaultRenta.valor)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold bg-white border border-[#D8E2EC] text-[#162C56] hover:bg-[#F0F4F8] rounded-md transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Restablecer</span>
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={handleSaveDefault}
                    disabled={!canSaveDefault}
                    title={
                      activeSource === 'todas'
                        ? 'Seleccioná una base individual (Base compartida, OSFA o DADSE) para guardar un valor predeterminado.'
                        : filters.cliente
                        ? `Guardar como predeterminada para ${filters.cliente} (${sourceLabel})`
                        : `Guardar como predeterminada para ${sourceLabel}`
                    }
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Guardar como predeterminado</span>
                  </button>
                )}
              </div>

              <div className="text-xs text-[#566885] tabular-nums">
                <span className="font-bold text-[#162C56]">
                  Rentabilidad activa: {formatPercentAR(activeRenta, 1)}
                </span>
                {isOverridden ? (
                  <>
                    <span className="text-[#D97706] font-bold ml-1">(ajuste de vista)</span>
                    <span className="mx-1.5 text-[#D8E2EC]" aria-hidden="true">·</span>
                    <span>{baseAlcanceLabel}</span>
                  </>
                ) : (
                  <>
                    <span className="mx-1.5 text-[#D8E2EC]" aria-hidden="true">·</span>
                    <span>{baseAlcanceLabel}</span>
                    {defaultRenta.alcance !== 'global' && (
                      <>
                        <span className="mx-1.5 text-[#D8E2EC]" aria-hidden="true">·</span>
                        <span className="text-[#566885]">
                          Global: {formatPercentAR(globalRentaMinima, 1)}
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
            </form>

            {rentaError && (
              <p className="mt-2 text-xs text-[#D9383A] font-medium" role="alert">
                {rentaError}
              </p>
            )}
            {isAdmin && activeSource === 'todas' && (
              <p className="mt-2 text-[11px] text-[#566885]">
                En vista consolidada <strong>Todas</strong> podés simular escenarios temporales.
                Para guardar un valor predeterminado, elegí una base puntual (Base compartida, OSFA
                o DADSE).
              </p>
            )}
          </div>
        </>
      )}

      {metrics.cotizados === 0 ? (
        <div className="bg-white border border-[#D8E2EC] rounded-lg p-12 text-center text-sm text-[#566885]">
          {activeSource === 'compartida' || activeSource === 'todas'
            ? 'No hay datos para construir el dashboard con los filtros actuales.'
            : `No hay datos cargados aún en la base independiente ${sourceLabel} para los filtros actuales.`}
        </div>
      ) : (
        <>
          {/* KPI Grid (base metrics unaffected by profitability threshold) */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5 print-avoid-break">
            <div className="bg-white border border-[#D8E2EC] rounded-lg p-4 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="meta-label text-[#566885]">Cotizados</div>
              <div className="text-[28px] font-bold text-[#162C56] font-mono tabular-nums mt-1.5 leading-tight">
                {formatNumberAR(metrics.cotizados)}
              </div>
              <div className="text-[11px] text-[#566885] mt-1 tabular-nums">
                {formatNumberAR(metrics.procesos)} procesos
              </div>
            </div>

            <div className="bg-white border border-[#D8E2EC] border-b-[3px] border-b-[#82C31A] rounded-lg p-4 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="meta-label text-[#3A5E3B]">Ganados</div>
              <div className="text-[28px] font-bold text-[#0070B8] font-mono tabular-nums mt-1.5 leading-tight">
                {formatNumberAR(metrics.ganados)}
              </div>
              <div className="text-[11px] text-[#566885] mt-1">Adjudicaciones META</div>
            </div>

            <div className="bg-white border border-[#D8E2EC] rounded-lg p-4 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="meta-label text-[#566885]">Perdidos</div>
              <div className="text-[28px] font-bold text-[#566885] font-mono tabular-nums mt-1.5 leading-tight">
                {formatNumberAR(metrics.perdidos)}
              </div>
              <div className="text-[11px] text-[#566885] mt-1">Otros oferentes</div>
            </div>

            <div className="bg-gradient-to-b from-white to-[#F5FAEF] border border-[#82C31A]/40 rounded-lg p-4 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="meta-label text-[#3A5E3B]">Efectividad</div>
              <div className="text-[26px] font-bold text-[#3A5E3B] font-mono tabular-nums mt-1.5 leading-tight">
                {formatPercentAR(metrics.efectividad)}
              </div>
              <div className="text-[11px] text-[#566885] mt-1">Ganados / cotizados</div>
            </div>

            <div className="bg-white border border-[#D8E2EC] rounded-lg p-4 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="meta-label text-[#566885]">Total ofertado</div>
              <div className="text-[14px] xl:text-[15px] font-bold text-[#162C56] font-mono tabular-nums mt-2.5 leading-tight break-words">
                {formatCurrencyARS(metrics.totalOfertado)}
              </div>
              <div className="text-[11px] text-[#566885] mt-1.5">Suma Precio Total</div>
            </div>

            <div className="bg-gradient-to-br from-[#162C56] to-[#0F1E3D] border border-[#0B4F8A] rounded-lg p-4 text-white shadow-[0_2px_6px_rgba(22,44,86,0.12)]">
              <div className="meta-label text-[#A3BFDB]">Importe ganado</div>
              <div className="text-[14px] xl:text-[15px] font-bold text-[#82C31A] font-mono tabular-nums mt-2.5 leading-tight break-words">
                {formatCurrencyARS(metrics.importeGanado)}
              </div>
              <div className="text-[11px] text-white/85 mt-1.5 tabular-nums">
                {metrics.totalOfertado > 0
                  ? `${formatPercentAR(metrics.importeGanado / metrics.totalOfertado)} del monto`
                  : '—'}
              </div>
            </div>
          </div>

          {/* Charts Row (Horizontal bars + Stacked bars — NO pie/donut) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 print-avoid-break">
            <div className="bg-white border border-[#D8E2EC] rounded-lg p-5 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="text-sm font-bold text-[#162C56]">
                  Primeros puestos por oferente
                </h2>
                <span className="meta-label text-[#566885] shrink-0">META vs Competencia</span>
              </div>
              <p className="text-xs text-[#566885] mb-4">
                Cantidad de renglones ganados por droguería adjudicataria.
              </p>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topOferentes}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fill: '#566885', fontSize: 11 }}
                      axisLine={{ stroke: '#D8E2EC' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="oferente"
                      width={130}
                      tick={{ fill: '#162C56', fontSize: 11 }}
                      axisLine={{ stroke: '#D8E2EC' }}
                    />
                    <Tooltip
                      formatter={(val) => [`${val} renglones`, 'Primeros puestos']}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#D8E2EC',
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="cantidad" radius={[0, 4, 4, 0]} maxBarSize={24}>
                      {topOferentes.map((entry, idx) => (
                        <Cell
                          key={`cell-${idx}`}
                          fill={entry.esMeta ? '#0070B8' : '#162C56'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-[#D8E2EC] rounded-lg p-5 shadow-[0_2px_4px_rgba(22,44,86,0.03)]">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="text-sm font-bold text-[#162C56]">
                  Ganados y perdidos por mes
                </h2>
                <span className="meta-label text-[#566885] shrink-0">Tendencia temporal</span>
              </div>
              <p className="text-xs text-[#566885] mb-4">
                Evolución mensual de renglones cotizados según resultado.
              </p>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={metrics.mensual}
                    margin={{ top: 4, right: 16, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#566885', fontSize: 11 }}
                      axisLine={{ stroke: '#D8E2EC' }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#566885', fontSize: 11 }}
                      axisLine={{ stroke: '#D8E2EC' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#D8E2EC',
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="ganados"
                      name="Ganados"
                      stackId="a"
                      fill="#82C31A"
                      maxBarSize={36}
                    />
                    <Bar
                      dataKey="perdidos"
                      name="Perdidos"
                      stackId="a"
                      fill="#162C56"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* LAB 1 Winner Laboratory Ranking */}
          <div className="bg-white border border-[#D8E2EC] rounded-lg p-5 shadow-[0_2px_4px_rgba(22,44,86,0.03)] print-avoid-break">
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#162C56]">
                  Ranking por laboratorio ganador (LAB 1)
                </h2>
                <p className="text-xs text-[#566885] mt-0.5">
                  Incluye explícitamente los renglones sin laboratorio informado como{' '}
                  <strong className="text-[#162C56]">N/A</strong> sin excluirlos ni mezclarlos con
                  el laboratorio proveedor.
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold shrink-0">
                <span className="inline-flex items-center gap-1.5 text-[#162C56]">
                  <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#0070B8]" aria-hidden="true" />
                  <span>Identificado</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#566885]">
                  <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#94A3B8]" aria-hidden="true" />
                  <span>Sin info (N/A)</span>
                </span>
              </div>
            </div>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topLabs1}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fill: '#566885', fontSize: 11 }}
                    axisLine={{ stroke: '#D8E2EC' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="lab1"
                    width={150}
                    tick={{ fill: '#162C56', fontSize: 11 }}
                    axisLine={{ stroke: '#D8E2EC' }}
                  />
                  <Tooltip
                    formatter={(val) => [`${val} renglones`, 'LAB 1']}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#D8E2EC',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="cantidad" radius={[0, 4, 4, 0]} maxBarSize={22}>
                    {topLabs1.map((entry, idx) => (
                      <Cell
                        key={`lab1-cell-${idx}`}
                        fill={entry.esSinDato ? '#94A3B8' : '#0070B8'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Opportunities Strip (Base metrics + Threshold-dependent classifications) */}
          <div className="bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg p-5 shadow-[0_2px_4px_rgba(22,44,86,0.03)] print-avoid-break">
            <div className="mb-3">
              <h2 className="text-sm font-bold text-[#162C56]">Oportunidades</h2>
              <p className="text-xs text-[#566885] mt-0.5 tabular-nums">
                Renglones perdidos evaluados según renta objetivo y brecha frente al 1° oferente
                {metrics.excluidosPrecio > 0 &&
                  ` (${metrics.excluidosPrecio} excluido${metrics.excluidosPrecio === 1 ? '' : 's'} por alerta "Revisar precio").`}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#D8E2EC]">
              <div className="bg-white border border-[#D8E2EC] rounded-md p-3.5">
                <div className="text-xs font-semibold text-[#566885]">
                  Perdidos con renta objetivo positiva
                </div>
                <div className="text-2xl font-bold text-[#0070B8] font-mono tabular-nums mt-1">
                  {formatNumberAR(metrics.perdidosRentaPositiva)}
                </div>
                <div className="text-[11px] font-semibold text-[#3A5E3B] mt-1">
                  Alcanzables con margen positivo
                </div>
              </div>
              <div className="bg-white border border-[#D8E2EC] rounded-md p-3.5">
                <div className="text-xs font-semibold text-[#566885]">
                  Perdidos con renta objetivo negativa
                </div>
                <div className="text-2xl font-bold text-[#D9383A] font-mono tabular-nums mt-1">
                  {formatNumberAR(metrics.perdidosRentaNegativa)}
                </div>
                <div className="text-[11px] font-semibold text-[#D9383A] mt-1">
                  Ganador por debajo de nuestro costo
                </div>
              </div>
              <div className="bg-white border border-[#D8E2EC] rounded-md p-3.5">
                <div className="text-xs font-semibold text-[#566885]">
                  Perdidos por menos del 1%
                </div>
                <div className="text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-1">
                  {formatNumberAR(metrics.perdidosMenos1Pct)}
                </div>
                <div className="text-[11px] font-semibold text-[#D97706] mt-1">
                  Diferencia mínima frente al ganador
                </div>
              </div>
            </div>

            {!embedded && (
              <div className="mt-4 pt-4 border-t border-[#D8E2EC]">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-bold text-[#162C56]">
                    Clasificación según rentabilidad mínima aplicada ({formatPercentAR(activeRenta, 1)})
                  </h3>
                  <span className="text-[11px] text-[#566885]">
                    {isOverridden
                      ? 'Escenario temporal en Dashboard'
                      : 'Calculado sobre valor predeterminado'}
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white border border-[#D8E2EC] rounded-md p-3">
                    <div className="text-xs font-medium text-[#566885]">Bajar nuestro precio</div>
                    <div className="text-xl font-bold text-[#0070B8] font-mono tabular-nums mt-0.5">
                      {formatNumberAR(metrics.clasificaciones['Bajar nuestro precio'])}
                    </div>
                    <div className="text-[11px] text-[#566885] mt-0.5 tabular-nums">
                      Renta obj. &ge; {formatPercentAR(activeRenta, 1)}
                    </div>
                  </div>
                  <div className="bg-white border border-[#D8E2EC] rounded-md p-3">
                    <div className="text-xs font-medium text-[#566885]">Pedir mejora al laboratorio</div>
                    <div className="text-xl font-bold text-[#162C56] font-mono tabular-nums mt-0.5">
                      {formatNumberAR(metrics.clasificaciones['Pedir mejora al laboratorio'])}
                    </div>
                    <div className="text-[11px] text-[#566885] mt-0.5 tabular-nums">
                      Renta obj. &lt; {formatPercentAR(activeRenta, 1)}
                    </div>
                  </div>
                  <div className="bg-white border border-[#D8E2EC] rounded-md p-3">
                    <div className="text-xs font-medium text-[#566885]">Otra causa</div>
                    <div className="text-xl font-bold text-[#566885] font-mono tabular-nums mt-0.5">
                      {formatNumberAR(metrics.clasificaciones['Otra causa'])}
                    </div>
                    <div className="text-[11px] text-[#566885] mt-0.5">
                      PCIO 1 &ge; Pcio VENTA
                    </div>
                  </div>
                  <div className="bg-white border border-[#D8E2EC] rounded-md p-3">
                    <div className="text-xs font-medium text-[#566885]">Revisar datos</div>
                    <div className="text-xl font-bold text-[#D97706] font-mono tabular-nums mt-0.5">
                      {formatNumberAR(metrics.clasificaciones['Revisar datos'])}
                    </div>
                    <div className="text-[11px] text-[#566885] mt-0.5">
                      Alerta de precio (excluida)
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Table: Qué ganó META */}
          <div className="bg-white border border-[#D8E2EC] border-t-[3px] border-t-[#82C31A] rounded-lg overflow-hidden shadow-[0_2px_4px_rgba(22,44,86,0.03)] print-avoid-break">
            <div className="px-5 py-3.5 border-b border-[#D8E2EC] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#162C56]">Qué ganó META</h2>
                <p className="text-xs text-[#566885] mt-0.5 tabular-nums">
                  {metrics.ganadosTabla.length}{' '}
                  {metrics.ganadosTabla.length === 1 ? 'renglón adjudicado' : 'renglones adjudicados'} por{' '}
                  {formatCurrencyARS(metrics.importeGanado)}
                </p>
              </div>
              <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded bg-[#82C31A]/20 text-[#3A5E3B] tabular-nums">
                {metrics.ganados} / {metrics.cotizados} GANADOS
              </span>
            </div>
            {metrics.ganadosTabla.length === 0 ? (
              <div className="p-6 text-xs text-[#566885] text-center">
                No se registraron adjudicaciones para META en la selección actual.
              </div>
            ) : (
              <div className="overflow-x-auto print-table-wrapper">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F3F7FA] border-b border-[#D8E2EC] text-[10px] font-bold uppercase tracking-[0.08em] text-[#566885]">
                      <th className="py-2.5 px-4 whitespace-nowrap">Fecha</th>
                      {showOrigen && <th className="py-2.5 px-3 whitespace-nowrap">Origen</th>}
                      <th className="py-2.5 px-3">Proceso</th>
                      <th className="py-2.5 px-3">Renglón</th>
                      <th className="py-2.5 px-3">Producto</th>
                      <th className="py-2.5 px-3 text-right">Precio</th>
                      <th className="py-2.5 px-3 text-right">Renta actual</th>
                      <th className="py-2.5 px-4 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#162C56]/8 text-xs">
                    {metrics.ganadosTabla.map((row) => {
                      const meetsThreshold =
                        row.rentaActual !== null && row.rentaActual >= activeRenta;
                      const isNegative = row.rentaActual !== null && row.rentaActual < 0;
                      return (
                        <tr key={row.id}>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-[#566885] tabular-nums whitespace-nowrap">
                            {formatDateAR(row.fApertura)}
                          </td>
                          {showOrigen && (
                            <td className="py-2.5 px-3 text-[11px] font-semibold text-[#0070B8] whitespace-nowrap">
                              {row.source ? DATA_SOURCE_LABELS[row.source] : 'Base compartida'}
                            </td>
                          )}
                          <td className="py-2.5 px-3">
                            <div className="font-mono text-[11px] font-bold text-[#0070B8] whitespace-nowrap">
                              {row.proceso}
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
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#566885] whitespace-nowrap">
                            {row.r || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-[#162C56] font-semibold">{row.detalle}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                            {formatCurrencyARS(row.pcioVenta)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-block font-mono text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                                isNegative
                                  ? 'text-[#D9383A] bg-[#FEF2F2]'
                                  : meetsThreshold
                                  ? 'text-[#3A5E3B] bg-[#EEF8DC]'
                                  : 'text-[#D97706] bg-[#FFFBEB]'
                              }`}
                            >
                              {formatPercentAR(row.rentaActual)}
                            </span>
                            {row.rentaActual !== null && (
                              <div className="text-[10px] text-[#566885] tabular-nums mt-0.5">
                                {isNegative
                                  ? 'Negativa'
                                  : meetsThreshold
                                  ? 'Sobre umbral'
                                  : 'Bajo umbral'}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-[11px] font-bold text-[#162C56] tabular-nums whitespace-nowrap">
                            {formatCurrencyARS(row.precioTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Table: Perdidos por diferencias mínimas */}
          <div className="bg-white border border-[#D8E2EC] border-t-[3px] border-t-[#D97706] rounded-xl overflow-hidden shadow-xs print-avoid-break">
            <div className="px-5 py-4 border-b border-[#D8E2EC]">
              <h2 className="text-[15px] font-extrabold text-[#162C56] tracking-tight">
                Perdidos por diferencias mínimas (&lt; 1%)
              </h2>
              <p className="text-xs text-[#566885] mt-0.5">
                Renglones perdidos con una brecha inferior al 1% respecto del precio ganador ·
                Semáforo evaluado contra {formatPercentAR(activeRenta, 1)}.
              </p>
            </div>
            {metrics.perdidosMinimaTabla.length === 0 ? (
              <div className="p-6 text-xs text-[#566885] text-center">
                No hubo renglones perdidos por menos del 1% en la selección actual.
              </div>
            ) : (
              <div className="overflow-x-auto print-table-wrapper">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F3F7FA] border-b border-[#D8E2EC] text-[10px] font-mono uppercase tracking-[0.08em] text-[#566885]">
                      <th className="py-2.5 px-4 whitespace-nowrap">Fecha</th>
                      {showOrigen && <th className="py-2.5 px-3 whitespace-nowrap">Origen</th>}
                      <th className="py-2.5 px-3">Producto</th>
                      <th className="py-2.5 px-3 text-right">Precio ganador</th>
                      <th className="py-2.5 px-3 text-right">Precio META</th>
                      <th className="py-2.5 px-3 text-right">Diferencia (%)</th>
                      <th className="py-2.5 px-3 text-right">Renta actual (%)</th>
                      <th className="py-2.5 px-4 text-right">Renta objetivo (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#162C56]/8 text-xs">
                    {metrics.perdidosMinimaTabla.map((row) => {
                      const isNeg = row.rentaObjetivo !== null && row.rentaObjetivo < 0;
                      const meetsThreshold =
                        row.rentaObjetivo !== null && row.rentaObjetivo >= activeRenta;
                      return (
                        <tr key={row.id} className="hover:bg-[#F7FAFC] transition-colors">
                          <td className="py-2.5 px-4 font-mono text-[11px] text-[#566885] tabular-nums whitespace-nowrap">
                            {formatDateAR(row.fApertura)}
                          </td>
                          {showOrigen && (
                            <td className="py-2.5 px-3 text-[11px] font-semibold text-[#0070B8] whitespace-nowrap">
                              {row.source ? DATA_SOURCE_LABELS[row.source] : 'Base compartida'}
                            </td>
                          )}
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#162C56]">{row.detalle}</div>
                            <div className="text-[11px] text-[#566885]">
                              {row.proceso} · Ganó {row.ganador}
                            </div>
                            <div className="text-[10px] font-normal text-[#566885] leading-snug mt-0.5 max-w-[240px] break-words print:max-w-none print:whitespace-normal">
                              {row.nombreCliente ||
                                (row.source === 'osfa'
                                  ? 'OSFA'
                                  : row.source === 'dadse'
                                  ? 'DADSE'
                                  : '—')}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#566885] tabular-nums whitespace-nowrap">
                            {formatCurrencyARS(row.pcio1)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                            {formatCurrencyARS(row.pcioVenta)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] font-bold text-[#D97706] tabular-nums whitespace-nowrap">
                            {formatPercentAR(row.diferenciaVs1, 2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#566885] tabular-nums whitespace-nowrap">
                            {formatPercentAR(row.rentaActual)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span
                              className={`inline-block font-mono text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                                isNeg
                                  ? 'text-[#D9383A] bg-[#FEF2F2]'
                                  : meetsThreshold
                                  ? 'text-[#3A5E3B] bg-[#EEF8DC]'
                                  : 'text-[#D97706] bg-[#FFFBEB]'
                              }`}
                            >
                              {formatPercentAR(row.rentaObjetivo)}
                            </span>
                            <div className="text-[10px] text-[#566885] mt-0.5">
                              {isNeg
                                ? 'Negativa · Pedir mejora'
                                : meetsThreshold
                                ? 'Cumple umbral · Bajar precio'
                                : 'Bajo umbral · Pedir mejora'}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
