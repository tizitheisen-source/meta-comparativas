import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Printer,
  ShieldAlert,
} from 'lucide-react';
import {
  DATA_SOURCE_LABELS,
  EnrichedTenderRecord,
  SOURCE_FILTER_LABELS,
  SourceFilterId,
} from '../types';
import {
  buildLabImprovementGroups,
  COSTO_ESTIMATIVO_NOTA,
  isExcludedSelectorLaboratory,
} from '../utils/calculations';
import { exportLabRequestToExcel } from '../utils/excel';
import {
  formatCurrencyARS,
  formatDateAR,
  formatMonthSelection,
  formatNumberAR,
  formatPercentAR,
  MONTH_NAMES,
} from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface LabRequestViewProps {
  activeSource: SourceFilterId;
  onChangeSource: (source: SourceFilterId) => void;
  enrichedBySource: Record<SourceFilterId, EnrichedTenderRecord[]>;
  rentaMinima: number;
}

const SOURCE_ORDER: SourceFilterId[] = ['compartida', 'osfa', 'dadse', 'todas'];

export function LabRequestView({
  activeSource,
  onChangeSource,
  enrichedBySource,
  rentaMinima,
}: LabRequestViewProps) {
  const allRows = enrichedBySource[activeSource];
  const sourceLabel = SOURCE_FILTER_LABELS[activeSource];
  const showOrigen = activeSource === 'todas';

  const clientes = useMemo(
    () =>
      Array.from(new Set(allRows.map((r) => r.nombreCliente).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, 'es-AR')
      ),
    [allRows]
  );

  const laboratorios = useMemo(
    () =>
      Array.from(
        new Set(
          allRows
            .map((r) => r.laboratorio)
            .filter((lab) => Boolean(lab) && !isExcludedSelectorLaboratory(lab))
        )
      ).sort((a, b) => a.localeCompare(b, 'es-AR')),
    [allRows]
  );

  const anios = useMemo(
    () => Array.from(new Set(allRows.map((r) => r.anio))).sort((a, b) => b - a),
    [allRows]
  );

  const [selectedCliente, setSelectedCliente] = useState('');
  const [selectedLab, setSelectedLab] = useState('');
  const [selectedAnio, setSelectedAnio] = useState<number | 'TODOS'>('TODOS');
  const [selectedMeses, setSelectedMeses] = useState<number[]>([]);
  const [expandedDateKeys, setExpandedDateKeys] = useState<Record<string, boolean>>({});

  // STRICT CONFIDENTIALITY: Both HIDDEN by default
  const [showClientes, setShowClientes] = useState(false);
  const [showPcio1, setShowPcio1] = useState(false);

  const [introText, setIntroText] = useState(
    'Estimados, compartimos el detalle consolidado de los productos en los que no logramos adjudicar en recientes licitaciones públicas debido a brecha de costo. Solicitamos evaluar una mejora comercial especial sobre los costos indicados para recuperar competitividad en próximas aperturas.'
  );

  // Sync defaults cleanly whenever source changes (never mix records across bases)
  useEffect(() => {
    setSelectedCliente('');
    setSelectedMeses([]);
    setExpandedDateKeys({});
    setSelectedAnio('TODOS');
    const withRequests = laboratorios.find(
      (lab) =>
        buildLabImprovementGroups(allRows, lab, 'TODOS', [], rentaMinima, '').length > 0
    );
    setSelectedLab(withRequests ?? laboratorios[0] ?? '');
  }, [activeSource, allRows, laboratorios, rentaMinima]);

  const groups = useMemo(
    () =>
      buildLabImprovementGroups(
        allRows,
        selectedLab,
        selectedAnio,
        selectedMeses,
        rentaMinima,
        selectedCliente
      ),
    [allRows, selectedLab, selectedAnio, selectedMeses, rentaMinima, selectedCliente]
  );

  const totalEnJuego = groups.reduce((acc, g) => acc + g.importeEnJuego, 0);
  const totalPerdidas = groups.reduce((acc, g) => acc + g.vecesPerdido, 0);
  const totalUnidades = groups.reduce((acc, g) => acc + g.cantidadTotal, 0);
  const periodoLabel = formatMonthSelection(selectedAnio, selectedMeses);
  const alcanceLabel =
    selectedCliente ||
    (activeSource === 'compartida' ? 'Base compartida' : sourceLabel);

  const toggleMes = (m: number) => {
    setSelectedMeses((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m].sort((a, b) => a - b)
    );
  };

  const toggleDatesExpanded = (key: string) => {
    setExpandedDateKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      <PrintHeader
        titulo={`Solicitud de Mejora de Costos — ${selectedLab || 'Laboratorio'}`}
        periodo={periodoLabel}
        origen={sourceLabel}
        subtitulo={`Alcance: ${showClientes ? alcanceLabel : sourceLabel === 'Base compartida' ? 'Documento para uso externo' : sourceLabel} · Droguería META`}
        esConfidencialExterno={!showClientes}
        cliente={showClientes ? alcanceLabel : undefined}
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight">
            Pedido de mejora de precio a laboratorio
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Solicitud comercial confidencial ({sourceLabel}): incluye únicamente productos
            clasificados como &quot;Pedir mejora al laboratorio&quot;.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={groups.length === 0 || !selectedLab}
            onClick={() =>
              exportLabRequestToExcel(
                groups,
                selectedLab,
                periodoLabel,
                showClientes,
                showPcio1,
                introText,
                alcanceLabel
              )
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-[#162C56] hover:bg-slate-50 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exportar Excel</span>
          </button>
          <button
            type="button"
            disabled={groups.length === 0 || !selectedLab}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exportar PDF (A4)</span>
          </button>
        </div>
      </div>

      {/* Controls panel (hidden on print) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5 print-screen-only">
        {/* Source / Base selector (Base compartida, OSFA, DADSE) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#162C56] mr-1">
              <Database className="w-3.5 h-3.5 text-[#0070B8]" aria-hidden="true" />
              <span>Origen / Alcance:</span>
            </span>
            <div className="overflow-x-auto max-w-full">
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-md min-w-max">
                {SOURCE_ORDER.map((src) => {
                  const active = activeSource === src;
                  const count = enrichedBySource[src].length;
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
          <span className="text-[11px] text-slate-500">
            {showOrigen
              ? 'Vista consolidada (almacenamiento aislado por base)'
              : 'Datos aislados por base (sin mezclar registros)'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5">
            <label htmlFor="lab-req-select" className="block text-xs font-semibold text-[#162C56] mb-1.5">
              Laboratorio destinatario
            </label>
            <select
              id="lab-req-select"
              value={selectedLab}
              onChange={(e) => setSelectedLab(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
            >
              <option value="">Seleccionar laboratorio...</option>
              {laboratorios.map((lab) => (
                <option key={lab} value={lab}>
                  {lab}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="lab-req-client" className="block text-xs font-semibold text-[#162C56] mb-1.5">
              Cliente / Alcance ({sourceLabel})
            </label>
            <select
              id="lab-req-client"
              value={selectedCliente}
              onChange={(e) => setSelectedCliente(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
            >
              <option value="">
                {activeSource === 'compartida' || activeSource === 'todas'
                  ? `Todos los clientes (${clientes.length})`
                  : `${sourceLabel} — Base completa`}
              </option>
              {clientes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="lab-req-year" className="block text-xs font-semibold text-[#162C56] mb-1.5">
              Año
            </label>
            <select
              id="lab-req-year"
              value={selectedAnio}
              onChange={(e) =>
                setSelectedAnio(e.target.value === 'TODOS' ? 'TODOS' : Number(e.target.value))
              }
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] tabular-nums"
            >
              <option value="TODOS">Todos (≥ 2026)</option>
              {anios.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Month chips */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-[#162C56]">
              Meses incluidos (vacío = todos)
            </span>
            {selectedMeses.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedMeses([])}
                className="text-xs text-[#0070B8] hover:underline cursor-pointer"
              >
                Limpiar meses
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(MONTH_NAMES).map(([mStr, name]) => {
              const m = Number(mStr);
              const active = selectedMeses.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleMes(m)}
                  className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#162C56] text-white border-[#162C56]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {name.slice(0, 3)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Confidentiality guard + toggles */}
        <div className="pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-2.5 text-xs text-slate-600 max-w-xl">
            <ShieldAlert className="w-4 h-4 text-[#0070B8] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-[#162C56]">Confidencialidad estricta activa:</strong> este
              informe nunca incluye nuestro precio de venta (Pcio VENTA), nuestras rentabilidades,
              otros laboratorios proveedores ni oferentes competidores identificables. Los renglones
              válidos sin info en LAB 1 (&quot;N/A&quot;) siguen incluyéndose de forma separada.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5 shrink-0">
            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#162C56] cursor-pointer select-none">
              <button
                type="button"
                role="switch"
                aria-checked={showClientes}
                onClick={() => setShowClientes((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                  showClientes ? 'bg-[#0070B8]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${
                    showClientes ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
              <span>Mostrar nombre del cliente</span>
            </label>

            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#162C56] cursor-pointer select-none">
              <button
                type="button"
                role="switch"
                aria-checked={showPcio1}
                onClick={() => setShowPcio1((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                  showPcio1 ? 'bg-[#0070B8]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform ${
                    showPcio1 ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
              <span>Mostrar precio ganador (PCIO 1)</span>
            </label>
          </div>
        </div>

        {/* Editable presentation text */}
        <div className="pt-2">
          <label htmlFor="lab-intro-text" className="block text-xs font-semibold text-[#162C56] mb-1.5">
            Texto de presentación (editable)
          </label>
          <textarea
            id="lab-intro-text"
            rows={3}
            value={introText}
            onChange={(e) => setIntroText(e.target.value)}
            className="w-full p-3 text-sm bg-white border border-slate-300 rounded-md text-[#162C56] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
          />
        </div>
      </div>

      {/* Document Preview (Screen + Print A4) */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5 print:border-0 print:p-0">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-4 print-avoid-break">
          <div>
            <div className="text-xs font-medium text-[#0070B8]">
              Droguería META · Solicitud Comercial
              {showClientes && alcanceLabel ? ` · ${alcanceLabel}` : ''}
            </div>
            <h2 className="text-xl font-semibold text-[#162C56] mt-0.5">
              {selectedLab || 'Seleccioná un laboratorio'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Período analizado: {periodoLabel} · Emisión: {formatDateAR(new Date())}
            </p>
          </div>

          <div className="text-right text-xs text-slate-600 tabular-nums shrink-0">
            <div>
              Productos en solicitud: <strong className="text-[#162C56]">{groups.length}</strong>
            </div>
            <div>
              Oportunidades perdidas:{' '}
              <strong className="text-[#162C56]">{totalPerdidas}</strong>
            </div>
            <div>
              Volumen en juego:{' '}
              <strong className="text-[#162C56] font-mono">{formatCurrencyARS(totalEnJuego)}</strong>
            </div>
          </div>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line print-avoid-break">
          {introText}
        </p>

        {allRows.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 border border-slate-200 rounded-md bg-slate-50">
            La selección <strong>{sourceLabel}</strong> todavía no tiene registros cargados.
          </div>
        ) : groups.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 border border-slate-200 rounded-md bg-slate-50">
            No se encontraron productos clasificados como &quot;Pedir mejora al laboratorio&quot;
            para {selectedLab || 'esta selección'} en {periodoLabel}.
          </div>
        ) : (
          <div className="overflow-x-auto print-table-wrapper border border-slate-200 rounded-md">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#162C56] text-white text-[11px] font-medium">
                  <th className="py-2.5 px-3 whitespace-nowrap">Fecha</th>
                  <th className="py-2.5 px-3">Producto</th>
                  {showClientes && <th className="py-2.5 px-3">Organismos</th>}
                  <th className="py-2.5 px-3 text-right">Cantidad total</th>
                  <th className="py-2.5 px-3 text-right">Veces perdido</th>
                  <th className="py-2.5 px-3 text-right">Costo actual</th>
                  <th className="py-2.5 px-3 text-right">Costo necesario</th>
                  <th className="py-2.5 px-3 text-right">Descuento solic.</th>
                  {showPcio1 && <th className="py-2.5 px-3 text-right">Pcio ganador ref.</th>}
                  <th className="py-2.5 px-3 text-right">Importe en juego</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {groups.map((g) => {
                  const hasMultipleDates = g.perdidasDetalle.length > 1;
                  const isExpanded = Boolean(expandedDateKeys[g.key]);
                  const colCount = 8 + (showClientes ? 1 : 0) + (showPcio1 ? 1 : 0);

                  return (
                    <Fragment key={g.key}>
                      <tr className="align-top">
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {hasMultipleDates ? (
                            <div>
                              <button
                                type="button"
                                onClick={() => toggleDatesExpanded(g.key)}
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#162C56] bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded cursor-pointer print-screen-only whitespace-nowrap"
                              >
                                <span className="tabular-nums">
                                  {g.perdidasDetalle.length} fechas
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                )}
                              </button>
                              {/* Always print exact dd/mm/aaaa dates + process ref as plain text in A4 PDF */}
                              <div className="hidden print:block font-mono text-[10px] text-slate-700 leading-snug whitespace-normal">
                                {g.perdidasDetalle.map((d) => (
                                  <div key={d.id} className="mb-0.5">
                                    <div>
                                      {formatDateAR(d.fApertura)}
                                      {d.proceso ? ` (${d.proceso})` : ''}
                                    </div>
                                    {d.proceso && (
                                      <div className="text-[9px] text-[#566885] leading-tight print:whitespace-normal">
                                        {showClientes
                                          ? d.cliente ||
                                            (d.source === 'osfa'
                                              ? 'OSFA'
                                              : d.source === 'dadse'
                                              ? 'DADSE'
                                              : '—')
                                          : 'Cliente oculto'}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="font-mono text-[11px] text-slate-700 tabular-nums">
                              {formatDateAR(g.perdidasDetalle[0]?.fApertura)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#162C56] leading-snug">{g.detalle}</div>
                          <div className="text-[11px] text-slate-500">
                            {g.codigo} · {g.monodroga}
                          </div>
                        </td>
                        {showClientes && (
                          <td className="py-2.5 px-3 text-slate-600 text-[11px]">
                            {g.clientesUnicos.join(', ')}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatNumberAR(g.cantidadTotal)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                          {formatNumberAR(g.vecesPerdido)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(g.costoActualPromedio)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-semibold text-[#0070B8] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(g.costoNecesarioPromedio)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatPercentAR(g.descuentoSolicitado)}
                        </td>
                        {showPcio1 && (
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                            {formatCurrencyARS(g.pcio1Promedio)}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right font-mono text-[11px] font-medium text-[#162C56] tabular-nums whitespace-nowrap">
                          {formatCurrencyARS(g.importeEnJuego)}
                        </td>
                      </tr>

                      {hasMultipleDates && isExpanded && (
                        <tr key={`${g.key}-dates`} className="bg-slate-50/80 print-screen-only">
                          <td colSpan={colCount} className="px-4 py-2.5 border-t border-slate-100">
                            <div className="text-[11px] font-semibold text-[#162C56] mb-1.5">
                              Detalle de fechas y procesos perdidos ({g.perdidasDetalle.length})
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full text-[11px] text-left border-collapse">
                                <thead>
                                  <tr className="text-slate-500 border-b border-slate-200">
                                    <th className="py-1 pr-3 whitespace-nowrap">Fecha apertura</th>
                                    {showOrigen && <th className="py-1 pr-3 whitespace-nowrap">Origen</th>}
                                    <th className="py-1 pr-3">Proceso / R</th>
                                    {showClientes && <th className="py-1 pr-3">Cliente</th>}
                                    <th className="py-1 pr-3 text-right">Cantidad</th>
                                    <th className="py-1 pr-3 text-right">Costo actual</th>
                                    <th className="py-1 pr-3 text-right">Costo nec.</th>
                                    {showPcio1 && <th className="py-1 pr-3 text-right">Pcio 1°</th>}
                                    <th className="py-1 text-right">Importe</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {g.perdidasDetalle.map((d) => (
                                    <tr key={d.id}>
                                      <td className="py-1 pr-3 font-mono tabular-nums text-[#162C56] whitespace-nowrap">
                                        {formatDateAR(d.fApertura)}
                                      </td>
                                      {showOrigen && (
                                        <td className="py-1 pr-3 text-[#0070B8] font-medium whitespace-nowrap">
                                          {d.source ? DATA_SOURCE_LABELS[d.source] : 'Base compartida'}
                                        </td>
                                      )}
                                      <td className="py-1 pr-3">
                                        <div className="font-mono text-slate-600 whitespace-nowrap">
                                          {d.proceso} · R {d.r || '—'}
                                        </div>
                                        <div className="text-[10px] font-normal text-[#566885] leading-snug mt-0.5 break-words print:whitespace-normal">
                                          {showClientes
                                            ? d.cliente ||
                                              (d.source === 'osfa'
                                                ? 'OSFA'
                                                : d.source === 'dadse'
                                                ? 'DADSE'
                                                : '—')
                                            : 'Cliente oculto'}
                                        </div>
                                      </td>
                                      {showClientes && (
                                        <td className="py-1 pr-3 text-slate-600">{d.cliente}</td>
                                      )}
                                      <td className="py-1 pr-3 text-right font-mono tabular-nums">
                                        {formatNumberAR(d.cantidad)}
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono tabular-nums">
                                        {formatCurrencyARS(d.costoActual)}
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono text-[#0070B8] font-medium tabular-nums">
                                        {formatCurrencyARS(d.costoNecesario)}
                                      </td>
                                      {showPcio1 && (
                                        <td className="py-1 pr-3 text-right font-mono tabular-nums">
                                          {formatCurrencyARS(d.pcio1)}
                                        </td>
                                      )}
                                      <td className="py-1 text-right font-mono font-medium text-[#162C56] tabular-nums">
                                        {formatCurrencyARS(d.importe)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-[#162C56]">
                  <td
                    colSpan={showClientes ? 3 : 2}
                    className="py-2.5 px-3"
                  >
                    Total consolidado ({groups.length} productos)
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {formatNumberAR(totalUnidades)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {formatNumberAR(totalPerdidas)}
                  </td>
                  <td colSpan={showPcio1 ? 4 : 3} className="py-2.5 px-3 text-right text-slate-500 font-normal">
                    Total importe en juego
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatCurrencyARS(totalEnJuego)}
                  </td>
                </tr>
              </tfoot>
            </table>
            <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/70 text-[11px] text-slate-600">
              {COSTO_ESTIMATIVO_NOTA}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
