import { useMemo, useState } from 'react';
import { AlertTriangle, Check, PencilLine, Search, X } from 'lucide-react';
import {
  CotizadorRecord,
  DATA_SOURCE_LABELS,
  EnrichedTenderRecord,
  EquivalenceRule,
  TenderRecord,
} from '../types';
import {
  applyEquivalence,
  cleanLaboratoryName,
  COSTO_ESTIMATIVO_NOTA,
  isExcludedSelectorLaboratory,
  LAB1_MISSING_LABEL,
  normalizeTextKey,
  resolveLab1,
} from '../utils/calculations';
import {
  formatCurrencyARS,
  formatDateAR,
  formatDateTimeAR,
  formatPercentAR,
} from '../utils/format';

interface EditRowModalProps {
  record: EnrichedTenderRecord | null;
  userEmail: string;
  existingClientes: string[];
  laboratorios: string[];
  ganadores: string[];
  cotizadorRecords: CotizadorRecord[];
  equivalences: EquivalenceRule[];
  onClose: () => void;
  onAcceptEdit: (updated: TenderRecord) => void;
}

function parseFlexibleNumberAR(raw: string | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  let s = String(raw).trim().replace(/\$/g, '').replace(/\s+/g, '').replace(/%/g, '');
  if (!s) return null;
  const lc = s.lastIndexOf(',');
  const ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) {
    s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lc > -1) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (ld > -1) {
    const parts = s.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      s = s.replace(/\./g, '');
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function numToInputAR(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return String(Number(val.toFixed(4))).replace('.', ',');
}

function detectInitialUnitMode(record: EnrichedTenderRecord): {
  mode: 'caja' | 'unidad';
  unidades: string;
  costoBase: string;
} {
  if (
    record.cEnv !== null &&
    record.cEnv > 0 &&
    record.cUnit !== null &&
    record.cUnit > record.cEnv
  ) {
    const ratio = record.cUnit / record.cEnv;
    if (Number.isFinite(ratio) && ratio > 1 && Math.abs(ratio - Math.round(ratio)) < 0.001) {
      const units = Math.round(ratio);
      const boxCost = record.costoMeta !== null ? record.costoMeta * units : null;
      return {
        mode: 'unidad',
        unidades: String(units),
        costoBase: numToInputAR(boxCost),
      };
    }
  }
  return {
    mode: 'caja',
    unidades: '1',
    costoBase: numToInputAR(record.costoMeta),
  };
}

export function EditRowModal({
  record,
  userEmail,
  existingClientes,
  laboratorios,
  ganadores,
  cotizadorRecords,
  equivalences,
  onClose,
  onAcceptEdit,
}: EditRowModalProps) {
  const initUnit = record
    ? detectInitialUnitMode(record)
    : { mode: 'caja' as const, unidades: '1', costoBase: '' };

  const [fApertura, setFApertura] = useState(record?.fApertura ?? '');
  const [clienteInput, setClienteInput] = useState(record?.nombreCliente ?? '');
  const [clienteOpen, setClienteOpen] = useState(false);
  const [proceso, setProceso] = useState(record?.proceso ?? '');
  const [r, setR] = useState(record?.r ?? '');
  const [codigo, setCodigo] = useState(record?.codigo ?? '');
  const [detalle, setDetalle] = useState(record?.detalle ?? '');
  const [lista, setLista] = useState(record?.lista ?? '');
  const [monodroga, setMonodroga] = useState(record?.monodroga ?? '');
  const [laboratorio, setLaboratorio] = useState(record?.laboratorio ?? '');
  const [laboratorioOriginal, setLaboratorioOriginal] = useState(
    record?.laboratorioOriginal ?? record?.laboratorio ?? ''
  );
  const [unitMode, setUnitMode] = useState<'caja' | 'unidad'>(initUnit.mode);
  const [cEnv, setCEnv] = useState(numToInputAR(record?.cEnv));
  const [unidadesPorEnvase, setUnidadesPorEnvase] = useState(initUnit.unidades);
  const [costoMeta, setCostoMeta] = useState(initUnit.costoBase);
  const [pcioVenta, setPcioVenta] = useState(numToInputAR(record?.pcioVenta));
  const [ganador, setGanador] = useState(record?.ganador ?? '');
  const [ganadorOpen, setGanadorOpen] = useState(false);
  const [lab1, setLab1] = useState(record?.lab1 ?? '');
  const [pcio1, setPcio1] = useState(numToInputAR(record?.pcio1));
  const [fromCotizador, setFromCotizador] = useState(false);
  const [openProd, setOpenProd] = useState<'codigo' | 'detalle' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredClientes = useMemo(() => {
    const q = clienteInput.trim().toLowerCase();
    if (!q) return existingClientes.slice(0, 60);
    return existingClientes.filter((c) => c.toLowerCase().includes(q)).slice(0, 60);
  }, [existingClientes, clienteInput]);

  const labOptions = useMemo(() => {
    const set = new Set<string>();
    for (const l of laboratorios) {
      if (l && l !== LAB1_MISSING_LABEL && !isExcludedSelectorLaboratory(l)) set.add(l);
    }
    for (const c of cotizadorRecords) {
      if (
        c.laboratorio &&
        c.laboratorio !== LAB1_MISSING_LABEL &&
        !isExcludedSelectorLaboratory(c.laboratorio)
      ) {
        set.add(c.laboratorio);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es-AR'));
  }, [laboratorios, cotizadorRecords]);

  const sortedGanadores = useMemo(() => {
    const set = new Set<string>(ganadores);
    set.add('META');
    set.add('LAB 1');
    set.add(LAB1_MISSING_LABEL);
    return Array.from(set).sort((a, b) => {
      if (a === LAB1_MISSING_LABEL) return 1;
      if (b === LAB1_MISSING_LABEL) return -1;
      if (a === 'META') return -1;
      if (b === 'META') return 1;
      return a.localeCompare(b, 'es-AR');
    });
  }, [ganadores]);

  const ganadorMatches = useMemo(() => {
    const q = ganador.trim().toLowerCase();
    if (!q) return sortedGanadores;
    return sortedGanadores.filter((g) => g.toLowerCase().includes(q));
  }, [sortedGanadores, ganador]);

  if (!record) return null;

  const findCotizadorMatches = (query: string): CotizadorRecord[] => {
    const q = query.trim().toLowerCase();
    if (!q) return cotizadorRecords.slice(0, 20);
    return cotizadorRecords
      .filter(
        (c) =>
          c.codigo.toLowerCase().includes(q) ||
          c.detalle.toLowerCase().includes(q) ||
          c.monodroga.toLowerCase().includes(q)
      )
      .slice(0, 25);
  };

  const handleSelectProduct = (prod: CotizadorRecord) => {
    const rawLab = prod.laboratorioOriginal || prod.laboratorio || '';
    const normLab = applyEquivalence(rawLab, 'laboratorio', equivalences);
    setCodigo(prod.codigo);
    setDetalle(prod.detalle);
    setLista(prod.lista);
    setMonodroga(prod.monodroga);
    setLaboratorio(normLab);
    setLaboratorioOriginal(rawLab);
    setFromCotizador(true);
    setOpenProd(null);
  };

  const cEnvNum = parseFlexibleNumberAR(cEnv);
  const unidadesNum = parseFlexibleNumberAR(unidadesPorEnvase);
  const costoBaseNum = parseFlexibleNumberAR(costoMeta);
  const pcioVentaNum = parseFlexibleNumberAR(pcioVenta);
  const pcio1Num = parseFlexibleNumberAR(pcio1);

  const validEnv = cEnvNum !== null && cEnvNum > 0 ? cEnvNum : null;
  const validUnid =
    unitMode === 'unidad'
      ? unidadesNum !== null && unidadesNum > 0
        ? unidadesNum
        : null
      : 1;
  const costoEfectivo =
    costoBaseNum !== null && validUnid !== null ? costoBaseNum / validUnid : null;
  const cantidadEnUnidad =
    validEnv !== null && validUnid !== null ? validEnv * validUnid : null;
  const cTotal =
    costoEfectivo !== null && cantidadEnUnidad !== null
      ? costoEfectivo * cantidadEnUnidad
      : null;
  const precioTotal =
    pcioVentaNum !== null && cantidadEnUnidad !== null
      ? pcioVentaNum * cantidadEnUnidad
      : null;
  const rPct =
    pcioVentaNum !== null && pcioVentaNum > 0 && costoEfectivo !== null
      ? (pcioVentaNum - costoEfectivo) / pcioVentaNum
      : null;
  const difVs1 =
    pcioVentaNum !== null && pcio1Num !== null && pcio1Num > 0
      ? pcioVentaNum / pcio1Num - 1
      : null;
  const esGanadoMeta = normalizeTextKey(ganador) === 'META';

  const handleSubmit = () => {
    setFormError(null);
    if (!fApertura) {
      setFormError('Indicá la fecha de apertura (F APERTURA).');
      return;
    }
    if (!clienteInput.trim()) {
      setFormError('Indicá o seleccioná el cliente (NOMBRE_CLIENTE).');
      return;
    }
    if (!proceso.trim()) {
      setFormError('Indicá el código o nombre del proceso (PROCESO).');
      return;
    }
    if (!detalle.trim()) {
      setFormError('Completá el campo DETALLE.');
      return;
    }
    if (unitMode === 'unidad' && (unidadesNum === null || unidadesNum <= 0)) {
      setFormError('Indicá "Unidades por envase" mayor a 0 para dividir por C.UNIT.');
      return;
    }

    const clienteTrim = clienteInput.trim();
    const clienteNorm = applyEquivalence(clienteTrim, 'cliente', equivalences);
    const labRaw = laboratorioOriginal || laboratorio || '';
    const labNorm = labRaw
      ? applyEquivalence(labRaw, 'laboratorio', equivalences)
      : cleanLaboratoryName(laboratorio);
    const lab1Raw = lab1.trim();
    const [anioStr, mesStr] = fApertura.split('-');
    const anio = Number(anioStr) || record.anio;
    const mes = Number(mesStr) || record.mes;

    onAcceptEdit({
      id: record.id,
      filaExcel: record.filaExcel,
      cargaId: record.cargaId,
      source: 'compartida',
      fApertura,
      nombreCliente: clienteNorm,
      nombreClienteOriginal: clienteTrim,
      proceso: proceso.trim(),
      r: r.trim(),
      cEnv: validEnv,
      cUnit: cantidadEnUnidad,
      lista: lista.trim(),
      codigo: codigo.trim().toUpperCase(),
      detalle: detalle.trim(),
      monodroga: monodroga.trim().toUpperCase(),
      laboratorio: labNorm,
      laboratorioOriginal: labRaw,
      costoMeta: costoEfectivo,
      cTotal,
      pcioVenta: pcioVentaNum,
      precioTotal,
      ganador: normalizeTextKey(ganador),
      lab1: resolveLab1(lab1Raw, equivalences),
      lab1Original: lab1Raw,
      pcio1: pcio1Num,
      anio,
      mes,
      editadoPor: userEmail,
      editadoFecha: new Date().toISOString(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162C56]/60 p-3 sm:p-4 print-screen-only"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-row-title"
    >
      <div className="bg-white border border-[#D8E2EC] rounded-lg w-[95vw] sm:w-full max-w-[1040px] max-h-[90vh] sm:max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-3 sm:py-3.5 bg-[#162C56] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <PencilLine className="w-5 h-5 text-[#82C31A] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="edit-row-title" className="text-base font-bold leading-tight truncate">
                Editar Fila #{record.filaExcel} · {DATA_SOURCE_LABELS.compartida}
              </h2>
              <p className="text-[11px] text-white/80 truncate">
                Actualización directa in-place (sin duplicar ni eliminar otras filas) · Reeditable las veces que necesites
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-2.5 sm:p-5 overflow-y-auto space-y-3 sm:space-y-4 flex-1 bg-[#F8FAFC]">
          {/* Active alerts context if editing from Revisar datos */}
          {record.tieneAlerta && (
            <div className="p-3 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Observaciones actuales a corregir</span>
              </div>
              {record.revisarPrecio && <div>• Revisar precio: {record.motivosPrecio.join('; ')}.</div>}
              {record.revisarCantidad && <div>• Revisar cantidad: {record.motivosCantidad.join('; ')}.</div>}
            </div>
          )}

          {/* Header fields */}
          <div className="bg-white border border-[#D8E2EC] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-3">
              <label className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                <span>F APERTURA</span>
                <span className="font-mono text-[#0070B8]">{formatDateAR(fApertura)}</span>
              </label>
              <input
                type="date"
                value={fApertura}
                onChange={(e) => setFApertura(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-mono text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
              />
            </div>

            <div className="sm:col-span-5 relative">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                NOMBRE_CLIENTE (elegir o escribir)
              </label>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[#566885] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={clienteInput}
                  onFocus={() => setClienteOpen(true)}
                  onBlur={() => setTimeout(() => setClienteOpen(false), 150)}
                  onChange={(e) => {
                    setClienteInput(e.target.value);
                    setClienteOpen(true);
                  }}
                  className="w-full h-9 pl-8 pr-2.5 text-xs text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>
              {clienteOpen && filteredClientes.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-48 overflow-y-auto py-1">
                  {filteredClientes.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setClienteInput(c);
                        setClienteOpen(false);
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs text-[#162C56] hover:bg-[#E6F2FA] cursor-pointer"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                PROCESO
              </label>
              <input
                type="text"
                value={proceso}
                onChange={(e) => setProceso(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-mono font-semibold text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
              />
            </div>

            <div className="sm:col-span-1">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                R
              </label>
              <input
                type="text"
                value={r}
                onChange={(e) => setR(e.target.value)}
                className="w-full h-9 px-2 text-xs font-mono text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
              />
            </div>
          </div>

          {/* Product & Pricing card */}
          <div
            className={`bg-white border rounded-lg p-4 space-y-3 ${
              esGanadoMeta ? 'border-[#82C31A] bg-[#F6FBEC]/30' : 'border-[#D8E2EC]'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#E8EEF5] text-[11px]">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                  unitMode === 'unidad'
                    ? 'bg-[#E6F2FA] text-[#0070B8]'
                    : 'bg-[#EEF2F6] text-[#162C56]'
                }`}
              >
                {unitMode === 'unidad' ? 'Unitario (C.UNIT)' : 'Caja entera'}
              </span>
              {esGanadoMeta && (
                <span className="px-2 py-0.5 rounded bg-[#82C31A] text-[#162C56] text-[10px] font-bold uppercase">
                  Gana META
                </span>
              )}
              {fromCotizador && (
                <span className="px-2 py-0.5 rounded bg-[#E6F2FA] text-[#0070B8] text-[10px] font-semibold">
                  COTIZADOR vinculado
                </span>
              )}
              {lista && (
                <span className="ml-auto font-mono text-[10px] text-[#566885]">
                  LISTA: {lista}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-2 relative">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  CODIGO
                </label>
                <input
                  type="text"
                  value={codigo}
                  onFocus={() => setOpenProd('codigo')}
                  onBlur={() => setTimeout(() => setOpenProd(null), 160)}
                  onChange={(e) => {
                    setCodigo(e.target.value);
                    setFromCotizador(false);
                    setOpenProd('codigo');
                  }}
                  placeholder="Buscar código..."
                  className="w-full h-9 px-2 text-xs font-mono text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
                {openProd === 'codigo' && findCotizadorMatches(codigo).length > 0 && (
                  <div className="absolute left-0 min-w-[320px] top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-52 overflow-y-auto py-1">
                    {findCotizadorMatches(codigo).map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectProduct(prod);
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-[#E6F2FA] cursor-pointer flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#162C56] truncate">{prod.detalle}</div>
                          <div className="text-[10px] text-[#566885] truncate">
                            {prod.codigo && <span className="font-mono mr-1.5">{prod.codigo}</span>}
                            {prod.monodroga}
                            {prod.laboratorio ? ` · ${prod.laboratorio}` : ''}
                          </div>
                        </div>
                        <div className="font-mono text-[11px] font-bold text-[#0070B8] shrink-0 tabular-nums">
                          {prod.costo !== null ? formatCurrencyARS(prod.costo) : '—'}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="sm:col-span-5 relative">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  DETALLE (buscar en COTIZADOR)
                </label>
                <input
                  type="text"
                  value={detalle}
                  onFocus={() => setOpenProd('detalle')}
                  onBlur={() => setTimeout(() => setOpenProd(null), 160)}
                  onChange={(e) => {
                    setDetalle(e.target.value);
                    setFromCotizador(false);
                    setOpenProd('detalle');
                  }}
                  placeholder="Buscar por marca, código o monodroga..."
                  className="w-full h-9 px-2.5 text-xs text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
                {openProd === 'detalle' && findCotizadorMatches(detalle).length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-52 overflow-y-auto py-1">
                    {findCotizadorMatches(detalle).map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectProduct(prod);
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-[#E6F2FA] cursor-pointer flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#162C56] truncate">{prod.detalle}</div>
                          <div className="text-[10px] text-[#566885] truncate">
                            {prod.codigo && <span className="font-mono mr-1.5">{prod.codigo}</span>}
                            {prod.monodroga}
                            {prod.laboratorio ? ` · ${prod.laboratorio}` : ''}
                            {prod.lista ? ` · Lista ${prod.lista}` : ''}
                          </div>
                        </div>
                        <div className="font-mono text-[11px] font-bold text-[#0070B8] shrink-0 tabular-nums">
                          {prod.costo !== null ? formatCurrencyARS(prod.costo) : '—'}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  MONODROGA
                </label>
                <input
                  type="text"
                  value={monodroga}
                  onChange={(e) => setMonodroga(e.target.value)}
                  className="w-full h-9 px-2 text-xs text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  LABORATORIO
                </label>
                <select
                  value={laboratorio}
                  onChange={(e) => {
                    setLaboratorio(e.target.value);
                    setLaboratorioOriginal(e.target.value);
                  }}
                  className="w-full h-9 px-2 text-xs text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                >
                  <option value="">Seleccionar...</option>
                  {laboratorio && !labOptions.includes(laboratorio) && (
                    <option value={laboratorio}>{laboratorio}</option>
                  )}
                  {labOptions.map((lab) => (
                    <option key={lab} value={lab}>
                      {lab}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
              <div className="sm:col-span-3">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  Unidad de cálculo y comparación
                </label>
                <div className="inline-flex w-full rounded-md border border-[#CBD5E1] bg-[#F1F5F9] p-0.5">
                  <button
                    type="button"
                    onClick={() => setUnitMode('caja')}
                    className={`flex-1 py-1.5 px-2 text-[10px] font-bold rounded cursor-pointer transition-colors ${
                      unitMode === 'caja' ? 'bg-[#162C56] text-white' : 'text-[#566885]'
                    }`}
                  >
                    Caja entera
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnitMode('unidad')}
                    className={`flex-1 py-1.5 px-2 text-[10px] font-bold rounded cursor-pointer transition-colors ${
                      unitMode === 'unidad' ? 'bg-[#0070B8] text-white' : 'text-[#566885]'
                    }`}
                  >
                    Dividir por unidad (C.UNIT)
                  </button>
                </div>
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  C. ENV
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cEnv}
                  onChange={(e) => setCEnv(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>

              {unitMode === 'unidad' && (
                <div className="sm:col-span-1">
                  <label className="block text-[10px] font-bold uppercase text-[#0070B8] mb-1 truncate">
                    Unid./env.
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={unidadesPorEnvase}
                    onChange={(e) => setUnidadesPorEnvase(e.target.value)}
                    className="w-full h-9 px-2 text-xs font-mono text-right text-[#162C56] border border-[#0070B8] bg-[#F0F7FC] rounded-md focus:outline-none"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  Costo META {unitMode === 'unidad' ? '(caja)' : ''}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={costoMeta}
                  onChange={(e) => setCostoMeta(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
                {unitMode === 'unidad' && costoEfectivo !== null && (
                  <div className="text-[10px] text-[#0070B8] font-medium mt-0.5 tabular-nums">
                    Equivale a {formatCurrencyARS(costoEfectivo)} por unidad
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  Pcio VENTA {unitMode === 'unidad' ? '(x unid.)' : '(x caja)'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pcioVenta}
                  onChange={(e) => setPcioVenta(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>

              <div className="sm:col-span-2 relative">
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  GANADOR
                </label>
                <input
                  type="text"
                  value={ganador}
                  onFocus={() => setGanadorOpen(true)}
                  onBlur={() => setTimeout(() => setGanadorOpen(false), 150)}
                  onChange={(e) => {
                    setGanador(e.target.value);
                    setGanadorOpen(true);
                  }}
                  className={`w-full h-9 px-2 text-xs text-[#162C56] border rounded-md focus:outline-none focus:border-[#0070B8] ${
                    esGanadoMeta ? 'border-[#82C31A] bg-[#EEF8DC] font-bold' : 'border-[#CBD5E1]'
                  }`}
                />
                {ganadorOpen && ganadorMatches.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-44 overflow-y-auto py-1">
                    {ganadorMatches.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setGanador(g);
                          if (g === 'LAB 1') setLab1('LAB 1');
                          else if (g === LAB1_MISSING_LABEL) setLab1(LAB1_MISSING_LABEL);
                          setGanadorOpen(false);
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-[#E6F2FA] cursor-pointer flex items-center justify-between gap-2"
                      >
                        <span
                          className={
                            g === LAB1_MISSING_LABEL
                              ? 'italic text-[#566885]'
                              : 'text-[#162C56] font-medium'
                          }
                        >
                          {g}
                        </span>
                        {g === 'META' && (
                          <span className="px-1.5 py-0.5 rounded bg-[#82C31A] text-[#162C56] text-[9px] font-bold">
                            META
                          </span>
                        )}
                        {g === LAB1_MISSING_LABEL && (
                          <span className="text-[9px] text-[#566885]">Sin info</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className={unitMode === 'unidad' ? 'sm:col-span-6' : 'sm:col-span-1'}>
                <label
                  className="block text-[10px] font-bold uppercase text-[#566885] mb-1 truncate"
                  title='LAB 1 literal se conserva aparte como oferente; vacío/guion/"N/A" = sin info'
                >
                  LAB 1
                </label>
                <input
                  type="text"
                  value={lab1}
                  onChange={(e) => setLab1(e.target.value)}
                  className="w-full h-9 px-2 text-xs text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>

              <div className={unitMode === 'unidad' ? 'sm:col-span-6' : 'sm:col-span-12 lg:col-span-2'}>
                <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                  PCIO 1 ({unitMode === 'unidad' ? 'x unid.' : 'x caja'})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pcio1}
                  onChange={(e) => setPcio1(e.target.value)}
                  className="w-full h-9 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>
            </div>

            {/* Live recalculation strip */}
            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#E8EEF5] text-[11px] text-[#566885]">
              <span>
                {unitMode === 'unidad' ? 'Total unid. (C.UNIT): ' : 'Envases (C. ENV): '}
                <strong className="font-mono text-[#162C56] tabular-nums">
                  {cantidadEnUnidad !== null ? cantidadEnUnidad : '—'}
                </strong>
              </span>
              <span>
                C TOTAL:{' '}
                <strong className="font-mono text-[#162C56] tabular-nums">
                  {cTotal !== null ? formatCurrencyARS(cTotal) : '—'}
                </strong>
              </span>
              <span>
                Precio Total:{' '}
                <strong className="font-mono text-[#162C56] tabular-nums">
                  {precioTotal !== null ? formatCurrencyARS(precioTotal) : '—'}
                </strong>
              </span>
              <span>
                R[%]:{' '}
                <strong
                  className={`font-mono px-1.5 py-0.5 rounded tabular-nums ${
                    esGanadoMeta
                      ? 'bg-[#82C31A] text-[#162C56] font-bold'
                      : rPct !== null && rPct < 0
                      ? 'bg-[#FEF2F2] text-[#D9383A]'
                      : 'bg-[#E8EEF5] text-[#162C56]'
                  }`}
                >
                  {rPct !== null ? formatPercentAR(rPct) : '—'}
                </strong>
              </span>
              {difVs1 !== null && (
                <span>
                  Dif. vs 1°:{' '}
                  <strong
                    className={`font-mono tabular-nums ${
                      difVs1 <= 0 ? 'text-[#3A5E3B]' : 'text-[#D97706]'
                    }`}
                  >
                    {difVs1 > 0 ? '+' : ''}
                    {formatPercentAR(difVs1, 2)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 sm:px-5 py-3 sm:py-3.5 bg-white border-t border-[#D8E2EC] flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="text-[11px] text-[#566885] space-y-0.5">
            <div>{COSTO_ESTIMATIVO_NOTA}</div>
            <div>
              Trazabilidad silenciosa: se registrará <strong className="text-[#162C56]">{userEmail}</strong> y fecha/hora actual.
              {record.editadoPor && record.editadoFecha && (
                <span className="ml-1.5">
                  · Última edición: {record.editadoPor} ({formatDateTimeAR(record.editadoFecha)})
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-[#162C56] bg-white border border-[#CBD5E1] hover:bg-[#F0F4F8] rounded-md cursor-pointer transition-colors text-center"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#162C56] hover:bg-[#0070B8] rounded-md cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Aceptar edición</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
