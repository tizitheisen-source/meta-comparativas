import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Package,
  Pencil,
  Printer,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  CotizadorRecord,
  EnrichedTenderRecord,
  EquivalenceRule,
  ListaPrecioRecord,
  OsfaRecord,
  ResumenSaldoRecord,
  ResumenSaldosDatabaseState,
} from '../types';
import {
  EnrichedResumenSaldoRow,
  enrichResumenSaldosRows,
  exportResumenSaldosToExcel,
  parseResumenSaldosExcel,
} from '../utils/stockExcel';
import {
  formatCurrencyARS,
  formatDateAR,
  formatDateTimeAR,
  formatNumberAR,
  formatPercentAR,
} from '../utils/format';
import { PrintHeader } from './PrintHeader';

interface ResumenSaldosViewProps {
  state: ResumenSaldosDatabaseState;
  listaRecords: ListaPrecioRecord[];
  cotizadorRecords: CotizadorRecord[];
  compartidaRecords: EnrichedTenderRecord[];
  dadseRecords: EnrichedTenderRecord[];
  osfaRecords: OsfaRecord[];
  equivalences: EquivalenceRule[];
  userEmail: string;
  initialTrafficFilter?: 'TODOS' | 'CRITICO' | 'ALERTA' | 'NORMAL';
  onSaveState: (next: ResumenSaldosDatabaseState, summaryMessage: string) => void;
  onUpdateRow: (updated: ResumenSaldoRecord) => void;
}

const PAGE_SIZE = 20;

export function ResumenSaldosView({
  state,
  listaRecords,
  cotizadorRecords,
  compartidaRecords,
  dadseRecords,
  osfaRecords,
  equivalences,
  userEmail,
  initialTrafficFilter = 'TODOS',
  onSaveState,
  onUpdateRow,
}: ResumenSaldosViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [depositoFilter, setDepositoFilter] = useState('');
  const [rubroFilter, setRubroFilter] = useState('');
  const [proveedorFilter, setProveedorFilter] = useState('');
  const [labFilter, setLabFilter] = useState('');
  const [trafficFilter, setTrafficFilter] = useState<'TODOS' | 'CRITICO' | 'ALERTA' | 'NORMAL'>(
    initialTrafficFilter
  );
  const [onlyCodeAlerts, setOnlyCodeAlerts] = useState(false);
  const [page, setPage] = useState(1);

  // Sync external initialTrafficFilter when navigating from the global alert banner
  useEffect(() => {
    setTrafficFilter(initialTrafficFilter);
    setPage(1);
  }, [initialTrafficFilter]);

  // Inline correction modal state
  const [editingRow, setEditingRow] = useState<EnrichedResumenSaldoRow | null>(null);
  const [editCodBarra1, setEditCodBarra1] = useState('');
  const [editCodigo, setEditCodigo] = useState('');
  const [editDetalle, setEditDetalle] = useState('');
  const [editMonodroga, setEditMonodroga] = useState('');
  const [editLaboratorio, setEditLaboratorio] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');

  const enrichedRows = useMemo(
    () =>
      enrichResumenSaldosRows(
        state.records,
        listaRecords,
        cotizadorRecords,
        compartidaRecords,
        dadseRecords,
        osfaRecords
      ),
    [state.records, listaRecords, cotizadorRecords, compartidaRecords, dadseRecords, osfaRecords]
  );

  // Sort by soonest expiration (critical first)
  const sortedRows = useMemo(() => {
    return [...enrichedRows].sort((a, b) => {
      const da = a.diasVto ?? 999999;
      const db = b.diasVto ?? 999999;
      if (da !== db) return da - db;
      return a.detalle.localeCompare(b.detalle, 'es-AR');
    });
  }, [enrichedRows]);

  const filterOptions = useMemo(() => {
    const dep = new Set<string>();
    const rub = new Set<string>();
    const prov = new Set<string>();
    const lab = new Set<string>();
    for (const r of sortedRows) {
      if (r.deposito) dep.add(r.deposito);
      if (r.rubro) rub.add(r.rubro);
      if (r.proveedor) prov.add(r.proveedor);
      if (r.laboratorio) lab.add(r.laboratorio);
    }
    const sortEs = (s: Set<string>) => Array.from(s).sort((a, b) => a.localeCompare(b, 'es-AR'));
    return {
      depositos: sortEs(dep),
      rubros: sortEs(rub),
      proveedores: sortEs(prov),
      laboratorios: sortEs(lab),
    };
  }, [sortedRows]);

  const summary = useMemo(() => {
    let criticoLotes = 0;
    let criticoUnidades = 0;
    let alertaLotes = 0;
    let alertaUnidades = 0;
    let normalLotes = 0;
    let normalUnidades = 0;
    let codeAlerts = 0;

    for (const r of sortedRows) {
      if (r.estadoVto === 'CRITICO') {
        criticoLotes++;
        criticoUnidades += r.saldo;
      } else if (r.estadoVto === 'ALERTA') {
        alertaLotes++;
        alertaUnidades += r.saldo;
      } else if (r.estadoVto === 'NORMAL') {
        normalLotes++;
        normalUnidades += r.saldo;
      }
      if (r.hasCodeDetailAlert) codeAlerts++;
    }
    return {
      totalLotes: sortedRows.length,
      criticoLotes,
      criticoUnidades,
      alertaLotes,
      alertaUnidades,
      normalLotes,
      normalUnidades,
      codeAlerts,
    };
  }, [sortedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toUpperCase();
    return sortedRows.filter((r) => {
      if (depositoFilter && r.deposito !== depositoFilter) return false;
      if (rubroFilter && r.rubro !== rubroFilter) return false;
      if (proveedorFilter && r.proveedor !== proveedorFilter) return false;
      if (labFilter && r.laboratorio !== labFilter) return false;
      if (trafficFilter !== 'TODOS' && r.estadoVto !== trafficFilter) return false;
      if (onlyCodeAlerts && !r.hasCodeDetailAlert) return false;
      if (q) {
        const hay = `${r.codigo} ${r.codBarra1} ${r.detalle} ${r.monodroga} ${r.lote} ${r.laboratorio} ${r.deposito} ${r.proveedor}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sortedRows, depositoFilter, rubroFilter, proveedorFilter, labFilter, trafficFilter, onlyCodeAlerts, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  // Unified catalog autocomplete for "Corregir" modal (active COTIZADOR + unique Lista de Precios items)
  const catalogMatches = useMemo(() => {
    const q = catalogSearch.trim().toUpperCase();
    if (!editingRow || q.length < 2) return [];
    const seen = new Set<string>();
    const results: Array<{
      codigo: string;
      detalle: string;
      monodroga: string;
      laboratorio: string;
      source: 'COTIZADOR' | 'Lista Precios';
      costo: number | null;
    }> = [];

    for (const c of cotizadorRecords) {
      if (!c.vigente) continue;
      const hay = `${c.codigo} ${c.detalle} ${c.monodroga}`.toUpperCase();
      if (!hay.includes(q)) continue;
      const key = `${c.codigo}|${c.detalle}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        codigo: c.codigo,
        detalle: c.detalle,
        monodroga: c.monodroga,
        laboratorio: c.laboratorio,
        source: 'COTIZADOR',
        costo: c.costo,
      });
      if (results.length >= 12) return results;
    }

    for (const lp of listaRecords) {
      const hay = `${lp.codigo} ${lp.detalle} ${lp.monodroga}`.toUpperCase();
      if (!hay.includes(q)) continue;
      const key = `${lp.codigo}|${lp.detalle}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({
        codigo: lp.codigo,
        detalle: lp.detalle,
        monodroga: lp.monodroga,
        laboratorio: lp.laboratorio,
        source: 'Lista Precios',
        costo: lp.costo,
      });
      if (results.length >= 16) return results;
    }
    return results;
  }, [catalogSearch, editingRow, cotizadorRecords, listaRecords]);

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsing(true);
    setErrorMsg(null);
    try {
      const preview = await parseResumenSaldosExcel(file, equivalences);
      const nowIso = new Date().toISOString();
      const nextState: ResumenSaldosDatabaseState = {
        records: preview.records,
        nombreArchivo: preview.nombreArchivo,
        fechaCarga: nowIso,
        usuario: userEmail,
        cargaId: preview.cargaId,
        hojaLeida: preview.hojaLeida,
      };
      setPage(1);
      onSaveState(
        nextState,
        `Resumen Saldos actualizado (${formatNumberAR(preview.records.length)} lotes desde "${
          preview.hojaLeida
        }"${preview.hasHojaPrecios ? ' + Hoja PRECIOS' : ''}${
          preview.depositosNormalizados > 0
            ? ` · ${preview.depositosNormalizados} depósitos normalizados`
            : ''
        }).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo RESUMEN DE SALDOS.xlsx.'
      );
    } finally {
      setParsing(false);
    }
  };

  const openCorrectionModal = (row: EnrichedResumenSaldoRow) => {
    setEditingRow(row);
    setEditCodBarra1(row.codBarra1 || row.codigo);
    setEditCodigo(row.codigo);
    setEditDetalle(row.detalle);
    setEditMonodroga(row.monodroga);
    setEditLaboratorio(row.laboratorio);
    setCatalogSearch(row.codBarra1 || row.codigo || row.detalle.slice(0, 18));
  };

  const handleSaveCorrection = () => {
    if (!editingRow) return;
    const cleanBarra = editCodBarra1.trim().toUpperCase();
    const updated: ResumenSaldoRecord = {
      id: editingRow.id,
      filaExcel: editingRow.filaExcel,
      cargaId: editingRow.cargaId,
      deposito: editingRow.deposito,
      depositoOriginal: editingRow.depositoOriginal,
      rubro: editingRow.rubro,
      proveedor: editingRow.proveedor,
      laboratorio: editLaboratorio.trim() || editingRow.laboratorio,
      laboratorioOriginal: editingRow.laboratorioOriginal,
      codigo: editCodigo.trim().toUpperCase() || cleanBarra,
      codBarra1: cleanBarra,
      detalle: editDetalle.trim(),
      monodroga: editMonodroga.trim().toUpperCase(),
      lote: editingRow.lote,
      vto: editingRow.vto,
      vtoRecep: editingRow.vtoRecep,
      codDto: editingRow.codDto,
      listaRec: editingRow.listaRec,
      saldo: editingRow.saldo,
      fechaRece: editingRow.fechaRece,
      listaVer: editingRow.listaVer,
      costoHojaPrecios: editingRow.costoHojaPrecios,
      editadoPor: userEmail,
      editadoFecha: new Date().toISOString(),
    };
    onUpdateRow(updated);
    setEditingRow(null);
  };

  const clearFilters = () => {
    setSearch('');
    setDepositoFilter('');
    setRubroFilter('');
    setProveedorFilter('');
    setLabFilter('');
    setTrafficFilter('TODOS');
    setOnlyCodeAlerts(false);
    setPage(1);
  };

  const renderTrafficBadge = (row: EnrichedResumenSaldoRow) => {
    if (row.estadoVto === 'CRITICO') {
      const label =
        row.diasVto !== null && row.diasVto < 0
          ? `Vencido (${Math.abs(row.diasVto)}d)`
          : `Crítico · ${row.diasVto}d`;
      return (
        <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold rounded bg-red-100 text-red-800 border border-red-200 whitespace-nowrap">
          {label}
        </span>
      );
    }
    if (row.estadoVto === 'ALERTA') {
      return (
        <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
          Alerta · {row.diasVto}d
        </span>
      );
    }
    if (row.estadoVto === 'NORMAL') {
      return (
        <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
          Normal · {row.diasVto}d
        </span>
      );
    }
    return <span className="text-[10px] text-slate-400">Sin fecha</span>;
  };

  return (
    <div className="space-y-6">
      <PrintHeader
        titulo="Resumen Saldos — Stock pendiente, vencimientos y costos"
        cliente={depositoFilter || 'Todos los depósitos'}
        periodo={
          trafficFilter === 'CRITICO'
            ? 'Críticos (≤ 90 días)'
            : trafficFilter === 'ALERTA'
            ? 'Alerta (91–180 días)'
            : trafficFilter === 'NORMAL'
            ? 'Normal (> 180 días)'
            : 'Todos los lotes'
        }
        origen={state.nombreArchivo || 'Resumen Saldos'}
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 print-screen-only">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight flex items-center gap-2">
            <Package className="w-6 h-6 text-[#0070B8]" aria-hidden="true" />
            <span>Resumen Saldos</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Control de stock pendiente, vencimientos (<strong>Crítico ≤ 90d</strong>,{' '}
            <strong>Alerta 91–180d</strong>, <strong>Normal &gt; 180d</strong>), cruce de costos
            entre <strong>Lista de Precios</strong> y <strong>COTIZADOR</strong>, y contexto de
            cotización.
          </p>
          {state.nombreArchivo && (
            <p className="text-[11px] text-[#566885] mt-1">
              Último archivo vigente: <strong>{state.nombreArchivo}</strong>
              {state.hojaLeida ? ` (${state.hojaLeida})` : ''} ·{' '}
              {state.fechaCarga ? formatDateTimeAR(state.fechaCarga) : ''} · {state.usuario || ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={handleFileSelected}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={parsing}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{parsing ? 'Leyendo...' : 'Subir RESUMEN DE SALDOS.xlsx'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportResumenSaldosToExcel(filteredRows)}
            disabled={filteredRows.length === 0}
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

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 print-avoid-break">
        <button
          type="button"
          onClick={() => {
            setTrafficFilter('TODOS');
            setOnlyCodeAlerts(false);
            setPage(1);
          }}
          className={`text-left bg-white border rounded-lg p-3.5 transition-colors cursor-pointer ${
            trafficFilter === 'TODOS' && !onlyCodeAlerts
              ? 'border-[#0070B8] ring-1 ring-[#0070B8]/25'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] text-slate-500">Total lotes</div>
          <div className="text-xl font-semibold text-[#162C56] font-mono tabular-nums mt-0.5">
            {formatNumberAR(summary.totalLotes)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTrafficFilter('CRITICO');
            setOnlyCodeAlerts(false);
            setPage(1);
          }}
          className={`text-left bg-white border rounded-lg p-3.5 transition-colors cursor-pointer ${
            trafficFilter === 'CRITICO'
              ? 'border-red-500 ring-1 ring-red-500/30 bg-red-50/30'
              : 'border-red-200 hover:border-red-300'
          }`}
        >
          <div className="text-[11px] font-medium text-red-700">Crítico (≤ 90 días)</div>
          <div className="text-xl font-bold text-red-700 font-mono tabular-nums mt-0.5">
            {formatNumberAR(summary.criticoLotes)}
          </div>
          <div className="text-[10px] text-red-600/80 font-mono tabular-nums">
            {formatNumberAR(summary.criticoUnidades)} u.
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTrafficFilter('ALERTA');
            setOnlyCodeAlerts(false);
            setPage(1);
          }}
          className={`text-left bg-white border rounded-lg p-3.5 transition-colors cursor-pointer ${
            trafficFilter === 'ALERTA'
              ? 'border-amber-500 ring-1 ring-amber-500/30 bg-amber-50/30'
              : 'border-amber-200 hover:border-amber-300'
          }`}
        >
          <div className="text-[11px] font-medium text-amber-800">Alerta (91–180 días)</div>
          <div className="text-xl font-bold text-amber-700 font-mono tabular-nums mt-0.5">
            {formatNumberAR(summary.alertaLotes)}
          </div>
          <div className="text-[10px] text-amber-700/80 font-mono tabular-nums">
            {formatNumberAR(summary.alertaUnidades)} u.
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTrafficFilter('NORMAL');
            setOnlyCodeAlerts(false);
            setPage(1);
          }}
          className={`text-left bg-white border rounded-lg p-3.5 transition-colors cursor-pointer ${
            trafficFilter === 'NORMAL'
              ? 'border-emerald-500 ring-1 ring-emerald-500/30 bg-emerald-50/30'
              : 'border-emerald-200 hover:border-emerald-300'
          }`}
        >
          <div className="text-[11px] font-medium text-emerald-800">Normal (&gt; 180 días)</div>
          <div className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
            {formatNumberAR(summary.normalLotes)}
          </div>
          <div className="text-[10px] text-emerald-700/80 font-mono tabular-nums">
            {formatNumberAR(summary.normalUnidades)} u.
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setOnlyCodeAlerts((prev) => !prev);
            setPage(1);
          }}
          className={`text-left bg-white border rounded-lg p-3.5 transition-colors cursor-pointer col-span-2 lg:col-span-1 ${
            onlyCodeAlerts
              ? 'border-[#D97706] ring-1 ring-[#D97706]/30 bg-amber-50/40'
              : 'border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="text-[11px] font-medium text-[#92400E] flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Código/detalle no coincide</span>
          </div>
          <div className="text-xl font-bold text-[#92400E] font-mono tabular-nums mt-0.5">
            {formatNumberAR(summary.codeAlerts)}
          </div>
          <div className="text-[10px] text-slate-500">
            vs. Lista Precios / COTIZADOR
          </div>
        </button>
      </div>

      {/* Empty State */}
      {state.records.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-lg p-12 text-center">
          <FileSpreadsheet className="w-10 h-10 text-[#0070B8]/60 mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#162C56]">
            Todavía no hay un archivo de Resumen de Saldos cargado
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-xl mx-auto">
            Subí <strong>RESUMEN DE SALDOS.xlsx</strong> (hoja cruda <strong>Hoja1</strong> y/o{' '}
            <strong>PRECIOS</strong>). Se unifican depósitos con error de tipeo (ej.:{' '}
            <code>LICIIT.ESPEC → LICIT.ESPECI</code>) y se cruzan costos contra{' '}
            <strong>Lista de Precios</strong> y <strong>COTIZADOR</strong>.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Subir RESUMEN DE SALDOS.xlsx</span>
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {/* Filters */}
          <div className="px-3 sm:px-4 py-3 border-b border-slate-200 bg-slate-50/60 space-y-2.5 print-screen-only">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2">
              <div className="relative sm:col-span-2 lg:flex-1 lg:min-w-[210px]">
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
                  placeholder="Buscar detalle, código, barra, monodroga o lote..."
                  className="w-full h-8 pl-8 pr-3 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                />
              </div>

              <select
                value={depositoFilter}
                onChange={(e) => {
                  setDepositoFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full lg:w-auto h-8 px-2 text-xs border border-slate-300 rounded-md bg-white text-[#162C56]"
              >
                <option value="">Depósito (todos)</option>
                {filterOptions.depositos.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                value={rubroFilter}
                onChange={(e) => {
                  setRubroFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full lg:w-auto h-8 px-2 text-xs border border-slate-300 rounded-md bg-white text-[#162C56]"
              >
                <option value="">Rubro (todos)</option>
                {filterOptions.rubros.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              <select
                value={proveedorFilter}
                onChange={(e) => {
                  setProveedorFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full lg:w-auto h-8 px-2 text-xs border border-slate-300 rounded-md bg-white text-[#162C56] lg:max-w-[180px]"
              >
                <option value="">Proveedor (todos)</option>
                {filterOptions.proveedores.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <select
                value={labFilter}
                onChange={(e) => {
                  setLabFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full lg:w-auto h-8 px-2 text-xs border border-slate-300 rounded-md bg-white text-[#162C56] lg:max-w-[180px]"
              >
                <option value="">Laboratorio (todos)</option>
                {filterOptions.laboratorios.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>

              <select
                value={trafficFilter}
                onChange={(e) => {
                  setTrafficFilter(e.target.value as 'TODOS' | 'CRITICO' | 'ALERTA' | 'NORMAL');
                  setPage(1);
                }}
                className="w-full lg:w-auto h-8 px-2 text-xs border border-slate-300 rounded-md bg-white text-[#162C56]"
              >
                <option value="TODOS">Vto: Todos</option>
                <option value="CRITICO">Crítico (≤ 90d)</option>
                <option value="ALERTA">Alerta (91–180d)</option>
                <option value="NORMAL">Normal (&gt; 180d)</option>
              </select>

              <button
                type="button"
                onClick={clearFilters}
                className="w-full sm:w-auto h-8 px-2.5 text-xs font-medium text-[#0070B8] hover:bg-[#F0F7FC] rounded-md cursor-pointer whitespace-nowrap"
              >
                Limpiar
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Mostrando <strong className="text-[#162C56]">{formatNumberAR(filteredRows.length)}</strong>{' '}
                de {formatNumberAR(sortedRows.length)} lotes.
                {listaRecords.length === 0 && (
                  <span className="ml-2 text-[#92400E]">
                    · Subí Lista de Precios para completar COSTO RECEP histórico.
                  </span>
                )}
                {cotizadorRecords.length === 0 && (
                  <span className="ml-2 text-[#92400E]">
                    · Subí COTIZADOR para completar ULT COSTO actual.
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Main Stock Table */}
          <div className="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0 print-table-wrapper">
            <table className="w-full min-w-max text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-3 whitespace-nowrap">VTO / Semáforo</th>
                  <th className="py-2.5 px-3">Producto / Código</th>
                  <th className="py-2.5 px-3">Lote / Rubro / Depósito</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">SALDO_ / Recep.</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">COSTO RECEP</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">ULT COSTO</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">DIF. vs HOY</th>
                  <th className="py-2.5 px-3">Contexto cotización</th>
                  <th className="py-2.5 px-3 text-right print-screen-only">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, idx) => {
                  const inPage =
                    idx >= (safePage - 1) * PAGE_SIZE && idx < safePage * PAGE_SIZE;
                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-slate-50/70 align-top ${
                        inPage ? '' : 'hidden print:table-row'
                      }`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-[11px] font-semibold text-[#162C56] tabular-nums">
                          {row.vto ? formatDateAR(row.vto) : '—'}
                        </div>
                        <div className="mt-1">{renderTrafficBadge(row)}</div>
                      </td>

                      <td className="py-2.5 px-3 max-w-[270px]">
                        <div className="font-semibold text-[#162C56] leading-snug break-words">
                          {row.detalle}
                        </div>
                        <div className="text-[11px] font-mono text-[#0070B8] mt-0.5">
                          {row.codigo || 'S/C'}
                          {row.codBarra1 ? (
                            <span className="text-slate-400"> · {row.codBarra1}</span>
                          ) : null}
                        </div>
                        <div className="text-[10px] text-[#566885] mt-0.5 break-words">
                          {row.monodroga || '—'} · {row.laboratorio || '—'}
                        </div>
                        {row.hasCodeDetailAlert && (
                          <div
                            className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-[#92400E] border border-amber-300"
                            title={row.alertReasons.join('\n')}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Código/detalle no coincide</span>
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-[11px] font-semibold text-[#162C56]">
                          Lote: {row.lote || '—'}
                        </div>
                        <div className="text-[10px] text-slate-600 mt-0.5">
                          {row.rubro || '—'}
                          {row.codDto ? ` · DTO ${row.codDto}` : ''}
                        </div>
                        <div
                          className="text-[10px] font-semibold text-[#0070B8] mt-0.5"
                          title={
                            row.depositoOriginal &&
                            row.depositoOriginal.toUpperCase() !== row.deposito.toUpperCase()
                              ? `Normalizado desde: "${row.depositoOriginal}"`
                              : undefined
                          }
                        >
                          {row.deposito}
                        </div>
                        {row.proveedor && (
                          <div className="text-[10px] text-slate-500 max-w-[160px] truncate" title={row.proveedor}>
                            {row.proveedor}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="font-mono text-xs font-bold text-[#162C56] tabular-nums">
                          {formatNumberAR(row.saldo)} u.
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Recep: {row.fechaRece ? formatDateAR(row.fechaRece) : '—'}
                        </div>
                        {row.vtoRecep && (
                          <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                            VtoRec: {formatDateAR(row.vtoRecep)}
                          </div>
                        )}
                        {(row.listaVer || row.listaRec) && (
                          <div className="text-[10px] font-mono text-slate-400">
                            {row.listaVer ? `L.Ver: ${row.listaVer}` : ''}
                            {row.listaVer && row.listaRec ? ' · ' : ''}
                            {row.listaRec ? `L.Rec: ${row.listaRec}` : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="font-mono text-[11px] font-semibold text-[#162C56] tabular-nums">
                          {row.costoRecep !== null ? formatCurrencyARS(row.costoRecep) : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {row.costoRecepFuente}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="font-mono text-[11px] font-semibold text-[#0070B8] tabular-nums">
                          {row.ultCosto !== null ? formatCurrencyARS(row.ultCosto) : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {row.ultCostoFecha ? formatDateAR(row.ultCostoFecha) : 'Sin cotiz.'}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {row.difPesos !== null ? (
                          <>
                            <div
                              className={`font-mono text-[11px] font-bold tabular-nums ${
                                row.difPesos >= 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {row.difPesos > 0 ? '+' : ''}
                              {formatCurrencyARS(row.difPesos)}
                            </div>
                            <div
                              className={`font-mono text-[10px] tabular-nums ${
                                row.difPesos >= 0 ? 'text-emerald-600' : 'text-red-600'
                              }`}
                            >
                              {row.difPct !== null
                                ? `${row.difPct > 0 ? '+' : ''}${formatPercentAR(row.difPct)}`
                                : '—'}
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 max-w-[210px]">
                        {row.quotingContext ? (
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap gap-1">
                              {row.quotingContext.bases.map((b) => (
                                <span
                                  key={b}
                                  className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-[#E8EEF5] text-[#162C56]"
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                            <div className="font-mono text-[11px] font-semibold text-[#162C56] tabular-nums">
                              {formatCurrencyARS(row.quotingContext.pcioRef)}
                            </div>
                            <div className="text-[10px] font-mono text-[#0070B8] leading-tight">
                              {row.quotingContext.proceso || '—'}
                            </div>
                            <div className="text-[10px] text-[#566885] leading-tight break-words">
                              {row.quotingContext.cliente || '—'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">Sin historial</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap print-screen-only">
                        <button
                          type="button"
                          onClick={() => openCorrectionModal(row)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                            row.hasCodeDetailAlert
                              ? 'bg-amber-50 text-[#92400E] border-amber-300 hover:bg-amber-100'
                              : 'bg-[#F0F7FC] text-[#0070B8] border-[#0070B8]/30 hover:bg-[#0070B8] hover:text-white'
                          }`}
                          title="Corregir código / detalle y volver a cruzar"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>Corregir</span>
                        </button>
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

      {/* Corregir código/detalle modal */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 bg-[#162C56]/55 flex items-center justify-center p-4 print-screen-only"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-lg shadow-xl w-[95vw] sm:w-full max-w-2xl max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden">
            <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 bg-[#162C56] text-white flex items-center justify-between gap-2 shrink-0">
              <div>
                <h2 className="text-sm font-bold">
                  Corregir código / detalle (Fila #{editingRow.filaExcel})
                </h2>
                <p className="text-[11px] text-[#B2C3D9]">
                  Lote {editingRow.lote || '—'} · Depósito {editingRow.deposito} · Vuelve a cruzar
                  contra Lista de Precios y COTIZADOR al instante.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="text-[#B2C3D9] hover:text-white cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 sm:p-5 space-y-3 sm:space-y-4 flex-1 overflow-y-auto">
              {editingRow.hasCodeDetailAlert && (
                <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-[#92400E]">
                  <strong className="block mb-0.5">Observaciones detectadas:</strong>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {editingRow.alertReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#162C56] mb-1">
                    COD_BARRA1 (clave de cruce)
                  </label>
                  <input
                    type="text"
                    value={editCodBarra1}
                    onChange={(e) => {
                      setEditCodBarra1(e.target.value);
                      if (!editCodigo || editCodigo === editCodBarra1) {
                        setEditCodigo(e.target.value);
                      }
                    }}
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#162C56] mb-1">
                    LABORATORIO
                  </label>
                  <input
                    type="text"
                    value={editLaboratorio}
                    onChange={(e) => setEditLaboratorio(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-[#162C56] mb-1">
                    DETALLE
                  </label>
                  <input
                    type="text"
                    value={editDetalle}
                    onChange={(e) => setEditDetalle(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-[#162C56] mb-1">
                    MONODROGA
                  </label>
                  <input
                    type="text"
                    value={editMonodroga}
                    onChange={(e) => setEditMonodroga(e.target.value)}
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                  />
                </div>
              </div>

              {/* Quick match helper from COTIZADOR / Lista de Precios */}
              <div className="border-t border-slate-200 pt-3">
                <label className="block text-[11px] font-bold text-[#0070B8] mb-1">
                  Buscar coincidencia exacta en COTIZADOR / Lista de Precios
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Escribí código, detalle o monodroga..."
                    className="w-full h-8 pl-8 pr-3 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                  />
                </div>
                {catalogMatches.length > 0 && (
                  <div className="mt-2 max-h-44 overflow-y-auto border border-slate-200 rounded-md divide-y divide-slate-100">
                    {catalogMatches.map((m, i) => (
                      <button
                        key={`${m.source}-${m.codigo}-${i}`}
                        type="button"
                        onClick={() => {
                          setEditCodBarra1(m.codigo);
                          setEditCodigo(m.codigo);
                          setEditDetalle(m.detalle);
                          if (m.monodroga) setEditMonodroga(m.monodroga);
                          if (m.laboratorio) setEditLaboratorio(m.laboratorio);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-[#F0F7FC] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#162C56] truncate">
                            {m.detalle}
                          </div>
                          <div className="text-[10px] font-mono text-[#566885] truncate">
                            {m.codigo} · {m.laboratorio || '—'} · {m.source}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono font-bold text-[#0070B8] shrink-0 tabular-nums">
                          {m.costo !== null ? formatCurrencyARS(m.costo) : '—'}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-3.5 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 text-xs font-medium text-[#162C56] bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer text-center"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveCorrection}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 sm:py-1.5 text-xs font-bold bg-[#162C56] hover:bg-[#0070B8] text-white rounded-md cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-[#82C31A]" aria-hidden="true" />
                <span>Guardar y volver a cruzar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
