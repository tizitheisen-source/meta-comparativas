import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Printer,
  Search,
  Tags,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  EquivalenceRule,
  ListaPreciosDatabaseState,
} from '../types';
import {
  exportListaPreciosToExcel,
  ListaPreciosParsePreview,
  mergeListaPreciosState,
  parseListaPreciosExcel,
} from '../utils/stockExcel';
import {
  formatCurrencyARS,
  formatDateAR,
  formatDateTimeAR,
  formatNumberAR,
} from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface ListaPreciosViewProps {
  state: ListaPreciosDatabaseState;
  userEmail: string;
  isAdmin?: boolean;
  equivalences: EquivalenceRule[];
  onSaveState: (next: ListaPreciosDatabaseState, summaryMessage: string) => void;
}

const PAGE_SIZE = 20;

export function ListaPreciosView({
  state,
  userEmail,
  isAdmin = false,
  equivalences,
  onSaveState,
}: ListaPreciosViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingPreviews, setPendingPreviews] = useState<ListaPreciosParsePreview[] | null>(null);

  const [selectedPeriodo, setSelectedPeriodo] = useState<string>('TODOS');
  const [selectedLab, setSelectedLab] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const uniqueLabs = useMemo(() => {
    const s = new Set<string>();
    for (const r of state.records) {
      if (r.laboratorio) s.add(r.laboratorio);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'es-AR'));
  }, [state.records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toUpperCase();
    return state.records.filter((r) => {
      if (selectedPeriodo !== 'TODOS' && r.periodo !== selectedPeriodo) return false;
      if (selectedLab && r.laboratorio !== selectedLab) return false;
      if (q) {
        const hay = `${r.codigo} ${r.detalle} ${r.monodroga} ${r.laboratorio} ${r.listaVersion}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.records, selectedPeriodo, selectedLab, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setParsing(true);
    setErrorMsg(null);
    setPendingPreviews(null);

    try {
      const results: ListaPreciosParsePreview[] = [];
      for (const file of files) {
        const preview = await parseListaPreciosExcel(file, userEmail, equivalences);
        results.push(preview);
      }
      const totalRows = results.reduce((acc, p) => acc + p.records.length, 0);
      if (totalRows === 0) {
        setErrorMsg(
          'No se detectaron hojas con filas válidas en los archivos seleccionados.'
        );
      } else {
        setPendingPreviews(results);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo de Lista de Precios.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = () => {
    if (!pendingPreviews || pendingPreviews.length === 0) return;
    const nextState = mergeListaPreciosState(state, pendingPreviews, userEmail);
    const totalSheets = pendingPreviews.reduce((acc, p) => acc + p.sheets.length, 0);
    const totalRows = pendingPreviews.reduce((acc, p) => acc + p.records.length, 0);
    setPendingPreviews(null);
    setSelectedPeriodo('TODOS');
    setPage(1);
    onSaveState(
      nextState,
      `Lista de Precios consolidada: ${formatNumberAR(totalSheets)} hojas (${formatNumberAR(
        totalRows
      )} registros). Total acumulado: ${formatNumberAR(nextState.sheets.length)} meses.`
    );
  };

  const handleDeletePeriodo = (periodo: string) => {
    if (!isAdmin) return;
    const nextRecords = state.records.filter((r) => r.periodo !== periodo);
    const nextSheets = state.sheets.filter((s) => s.periodo !== periodo);
    const nextState: ListaPreciosDatabaseState = {
      records: nextRecords,
      sheets: nextSheets,
      ultimaActualizacion: new Date().toISOString(),
      usuario: userEmail,
    };
    if (selectedPeriodo === periodo) setSelectedPeriodo('TODOS');
    setPage(1);
    onSaveState(nextState, `Período ${periodo} eliminado de Lista de Precios.`);
  };

  const pendingTotals = useMemo(() => {
    if (!pendingPreviews) return null;
    const periodos = new Set<string>();
    let rows = 0;
    let skipped: string[] = [];
    let warnings: string[] = [];
    for (const p of pendingPreviews) {
      rows += p.records.length;
      for (const s of p.sheets) periodos.add(s.periodo);
      skipped = skipped.concat(p.hojasVaciasOmitidas);
      warnings = warnings.concat(p.advertencias);
    }
    const existingSet = new Set(state.sheets.map((s) => s.periodo));
    const replacing = Array.from(periodos).filter((per) => existingSet.has(per));
    return {
      filesCount: pendingPreviews.length,
      sheetsCount: Array.from(periodos).length,
      periodos: Array.from(periodos),
      rows,
      skipped,
      warnings,
      replacing,
    };
  }, [pendingPreviews, state.sheets]);

  return (
    <div className="space-y-6">
      <PrintHeader
        titulo="Lista de Precios — Bases históricas de costos"
        cliente={selectedLab || 'Todos los laboratorios'}
        periodo={selectedPeriodo === 'TODOS' ? 'Histórico completo' : selectedPeriodo}
        origen="Lista de Precios"
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight flex items-center gap-2">
            <Tags className="w-6 h-6 text-[#0070B8]" aria-hidden="true" />
            <span>Lista de Precios</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Bases históricas mensuales de costos normalizadas (encabezados variables,{' '}
            <strong>DESDE / HASTA</strong> y nomenclador oficial de <strong>82 laboratorios</strong>).
            Subí nuevos meses sin borrar los anteriores.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={handleFilesSelected}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={parsing}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{parsing ? 'Leyendo archivos...' : 'Subir Lista de Precios (.xlsx)'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportListaPreciosToExcel(filteredRecords)}
            disabled={filteredRecords.length === 0}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exportar Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-xs text-red-800 flex items-start gap-2 print-screen-only">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Import Preview Confirmation Box */}
      {pendingPreviews && pendingTotals && (
        <div className="bg-[#F0F7FC] border border-[#0070B8]/40 rounded-lg p-4 space-y-3 print-screen-only">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#162C56] flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-[#0070B8]" aria-hidden="true" />
                <span>Vista previa lista para consolidar ({pendingTotals.filesCount} archivo{pendingTotals.filesCount > 1 ? 's' : ''})</span>
              </h2>
              <p className="text-xs text-[#566885] mt-0.5">
                <strong>{formatNumberAR(pendingTotals.sheetsCount)} meses</strong> ·{' '}
                <strong>{formatNumberAR(pendingTotals.rows)} registros</strong> normalizados.
                {pendingTotals.replacing.length > 0 && (
                  <span className="text-[#92400E] ml-1">
                    Se actualizarán los períodos existentes: {pendingTotals.replacing.join(', ')} (sin afectar otros meses).
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPendingPreviews(null)}
                className="px-3 py-1.5 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#162C56] hover:bg-[#0070B8] text-white rounded-md cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#82C31A]" aria-hidden="true" />
                <span>Confirmar y guardar</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {pendingPreviews.flatMap((p) =>
              p.sheets.map((s) => (
                <span
                  key={`${p.cargaId}-${s.periodo}-${s.hojaOrigen}`}
                  className="px-2 py-0.5 bg-white border border-[#0070B8]/30 rounded font-mono text-[#162C56]"
                >
                  {s.periodo} ({formatNumberAR(s.filas)})
                </span>
              ))
            )}
          </div>

          {pendingTotals.skipped.length > 0 && (
            <div className="text-[11px] text-[#566885]">
              Hojas vacías omitidas automáticamente: {pendingTotals.skipped.join(', ')}.
            </div>
          )}
          {pendingTotals.warnings.length > 0 && (
            <ul className="text-[11px] text-[#92400E] list-disc pl-4 space-y-0.5">
              {pendingTotals.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 print-avoid-break">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Meses / listas cargadas</div>
          <div className="text-2xl font-semibold text-[#162C56] font-mono tabular-nums mt-1">
            {formatNumberAR(state.sheets.length)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Registros históricos</div>
          <div className="text-2xl font-semibold text-[#0070B8] font-mono tabular-nums mt-1">
            {formatNumberAR(state.records.length)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Laboratorios normalizados</div>
          <div className="text-2xl font-semibold text-[#162C56] font-mono tabular-nums mt-1">
            {formatNumberAR(uniqueLabs.length)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Última actualización</div>
          <div className="text-sm font-semibold text-[#162C56] font-mono tabular-nums mt-2">
            {state.ultimaActualizacion ? formatDateTimeAR(state.ultimaActualizacion) : 'Sin cargar'}
          </div>
          {state.usuario && (
            <div className="text-[11px] text-slate-500 truncate mt-0.5">{state.usuario}</div>
          )}
        </div>
      </div>

      {/* Loaded Months Summary */}
      {state.sheets.length > 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-[#162C56] uppercase tracking-wider flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-[#0070B8]" aria-hidden="true" />
              <span>Resumen de meses y listas cargadas</span>
            </h2>
            <span className="text-[11px] text-slate-500">
              Hacé clic en un período para filtrar la tabla inferior
            </span>
          </div>
          <div className="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0 print-table-wrapper">
            <table className="w-full min-w-max text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-[11px] text-slate-600">
                  <th className="py-2 px-3">Período</th>
                  <th className="py-2 px-3">Hoja origen</th>
                  <th className="py-2 px-3">Vigencia (Desde / Hasta)</th>
                  <th className="py-2 px-3 text-right">Registros</th>
                  <th className="py-2 px-3">Archivo</th>
                  <th className="py-2 px-3">Cargado por</th>
                  {isAdmin && (
                    <th className="py-2 px-3 text-right print-screen-only">Acción</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.sheets.map((s) => {
                  const isActive = selectedPeriodo === s.periodo;
                  return (
                    <tr
                      key={`${s.periodo}-${s.cargaId}`}
                      onClick={() => {
                        setSelectedPeriodo((prev) => (prev === s.periodo ? 'TODOS' : s.periodo));
                        setPage(1);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isActive ? 'bg-[#F0F7FC]' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-2 px-3 font-mono font-bold text-[#0070B8] whitespace-nowrap">
                        {s.periodo}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {s.hojaOrigen}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {s.desde ? formatDateAR(s.desde) : '—'} / {s.hasta ? formatDateAR(s.hasta) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-[#162C56]">
                        {formatNumberAR(s.filas)}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600 max-w-[240px] truncate" title={s.nombreArchivo}>
                        {s.nombreArchivo}
                      </td>
                      <td
                        className="py-2 px-3 text-[11px] text-slate-500 whitespace-nowrap"
                        title={`carga_id: ${s.cargaId}`}
                      >
                        {s.usuario} · {formatDateTimeAR(s.fechaCarga)}
                      </td>
                      {isAdmin && (
                        <td className="py-2 px-3 text-right print-screen-only">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeletePeriodo(s.periodo);
                            }}
                            title={`Quitar período ${s.periodo}`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-dashed border-slate-300 rounded-lg p-12 text-center">
          <FileSpreadsheet className="w-10 h-10 text-[#0070B8]/60 mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#162C56]">
            Todavía no hay listas de precios históricas cargadas
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-xl mx-auto">
            Subí archivos como <strong>Cons Lista Precios - 03.25 a 12.25.xlsx</strong> y{' '}
            <strong>Cons Lista Precios - 01.26 a 09.26.xlsx</strong> (podés elegir varios juntos).
            El sistema detecta automáticamente hojas mensuales, encabezados variables y laboratorios.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Subir Lista de Precios</span>
          </button>
        </div>
      )}

      {/* Search & Detail Table */}
      {state.records.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-3 sm:px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3 print-screen-only">
            <div className="relative w-full sm:flex-1 sm:min-w-[220px]">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar por código, detalle, monodroga, laboratorio o L.VR..."
                className="w-full h-8 pl-8 pr-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
              />
            </div>

            <select
              value={selectedPeriodo}
              onChange={(e) => {
                setSelectedPeriodo(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-auto h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-[#162C56]"
            >
              <option value="TODOS">Todos los períodos ({state.sheets.length})</option>
              {state.sheets.map((s) => (
                <option key={s.periodo} value={s.periodo}>
                  {s.periodo} ({formatNumberAR(s.filas)})
                </option>
              ))}
            </select>

            <select
              value={selectedLab}
              onChange={(e) => {
                setSelectedLab(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-auto h-8 px-2.5 text-xs border border-slate-300 rounded-md bg-white text-[#162C56] sm:max-w-[220px]"
            >
              <option value="">Todos los laboratorios ({uniqueLabs.length})</option>
              {uniqueLabs.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
              {formatNumberAR(filteredRecords.length)} resultados
            </span>
          </div>

          <div className="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0 print-table-wrapper">
            <table className="w-full min-w-max text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-3">Período</th>
                  <th className="py-2.5 px-3">Desde / Hasta</th>
                  <th className="py-2.5 px-3">L.VR</th>
                  <th className="py-2.5 px-3">Código</th>
                  <th className="py-2.5 px-3">Detalle</th>
                  <th className="py-2.5 px-3">Monodroga</th>
                  <th className="py-2.5 px-3">Laboratorio</th>
                  <th className="py-2.5 px-3 text-right">Costo</th>
                  <th className="py-2.5 px-3 text-right">P. Lista</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((row, idx) => {
                  const inPage =
                    idx >= (safePage - 1) * PAGE_SIZE && idx < safePage * PAGE_SIZE;
                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-slate-50/70 ${inPage ? '' : 'hidden print:table-row'}`}
                    >
                      <td className="py-2 px-3 font-mono font-semibold text-[#0070B8] whitespace-nowrap">
                        {row.periodo}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {row.desde ? formatDateAR(row.desde) : '—'}
                        {row.hasta ? ` – ${formatDateAR(row.hasta)}` : ''}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {row.listaVersion || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#162C56] whitespace-nowrap">
                        {row.codigo || '—'}
                      </td>
                      <td className="py-2 px-3 text-[#162C56] max-w-[260px] break-words">
                        {row.detalle}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600 max-w-[180px] break-words">
                        {row.monodroga || '—'}
                      </td>
                      <td
                        className="py-2 px-3 text-[11px] text-slate-700 whitespace-nowrap"
                        title={
                          row.laboratorioOriginal &&
                          row.laboratorioOriginal.toUpperCase() !== row.laboratorio.toUpperCase()
                            ? `Original en Excel: "${row.laboratorioOriginal}"`
                            : undefined
                        }
                      >
                        {row.laboratorio || '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-[#162C56] tabular-nums whitespace-nowrap">
                        {row.costo !== null ? formatCurrencyARS(row.costo) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {row.precioLista !== null ? formatCurrencyARS(row.precioLista) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600 print-screen-only">
              <span className="font-mono tabular-nums">
                Página {safePage} de {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="Página anterior"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="Página siguiente"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
