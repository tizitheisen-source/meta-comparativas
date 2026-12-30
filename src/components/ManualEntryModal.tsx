import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardPaste,
  Copy,
  FilePlus2,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CotizadorRecord,
  DATA_SOURCE_LABELS,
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
import { formatCurrencyARS, formatDateAR, formatPercentAR } from '../utils/format';

export type UnitMode = 'caja' | 'unidad';

interface ManualDraftRow {
  localId: string;
  r: string;
  codigo: string;
  detalle: string;
  monodroga: string;
  lista: string;
  laboratorio: string;
  laboratorioOriginal: string;
  unitMode: UnitMode;
  cEnv: string;
  unidadesPorEnvase: string;
  costoMeta: string; // Editable base cost (per caja; divided by unidadesPorEnvase when unitMode === 'unidad')
  pcioVenta: string; // Editable selling price in the selected unit of measure
  ganador: string;
  lab1: string;
  pcio1: string; // Winner price in the SAME selected unit of measure
  fromCotizador: boolean;
}

export interface ManualSavePayload {
  targetSource: 'compartida';
  fApertura: string;
  nombreCliente: string;
  proceso: string;
  records: Omit<TenderRecord, 'id' | 'cargaId' | 'source' | 'filaExcel'>[];
  duplicadosOmitidos: number;
}

interface ManualEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  existingClientes: string[];
  laboratorios: string[];
  ganadores: string[];
  cotizadorRecords: CotizadorRecord[];
  existingRecords: TenderRecord[];
  equivalences: EquivalenceRule[];
  onSave: (payload: ManualSavePayload) => void;
}

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createEmptyRow(nextR = '1'): ManualDraftRow {
  return {
    localId: `mrow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    r: nextR,
    codigo: '',
    detalle: '',
    monodroga: '',
    lista: '',
    laboratorio: '',
    laboratorioOriginal: '',
    unitMode: 'caja',
    cEnv: '1',
    unidadesPorEnvase: '1',
    costoMeta: '',
    pcioVenta: '',
    ganador: '',
    lab1: '',
    pcio1: '',
    fromCotizador: false,
  };
}

function parseFlexibleNumberAR(raw: string | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  let cleaned = String(raw)
    .trim()
    .replace(/\$/g, '')
    .replace(/\s+/g, '')
    .replace(/%/g, '');
  if (!cleaned) return null;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > -1) {
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function buildManualDuplicateKey(
  proceso: string,
  r: string,
  detalle: string,
  pcio1: number | null
): string {
  const pcioKey = pcio1 !== null && Number.isFinite(pcio1) ? pcio1.toFixed(2) : '';
  return [
    normalizeTextKey(proceso),
    normalizeTextKey(r),
    normalizeTextKey(detalle),
    pcioKey,
  ].join('||');
}

function computeRowMetrics(row: ManualDraftRow) {
  const cEnvNum = parseFlexibleNumberAR(row.cEnv);
  const unidadesNum = parseFlexibleNumberAR(row.unidadesPorEnvase);
  const costoBaseNum = parseFlexibleNumberAR(row.costoMeta);
  const pcioVentaNum = parseFlexibleNumberAR(row.pcioVenta);
  const pcio1Num = parseFlexibleNumberAR(row.pcio1);

  const validEnv = cEnvNum !== null && cEnvNum > 0 ? cEnvNum : null;
  const validUnidades =
    row.unitMode === 'unidad'
      ? unidadesNum !== null && unidadesNum > 0
        ? unidadesNum
        : null
      : 1;

  const costoEfectivo =
    costoBaseNum !== null && validUnidades !== null ? costoBaseNum / validUnidades : null;

  // Quantity multiplier in the selected unit of measure
  const cantidadEnUnidad =
    validEnv !== null && validUnidades !== null ? validEnv * validUnidades : null;

  const cTotal =
    costoEfectivo !== null && cantidadEnUnidad !== null
      ? costoEfectivo * cantidadEnUnidad
      : null;

  const precioTotal =
    pcioVentaNum !== null && cantidadEnUnidad !== null
      ? pcioVentaNum * cantidadEnUnidad
      : null;

  // R[%] = (Pcio VENTA - Costo efectivo) / Pcio VENTA
  const rPct =
    pcioVentaNum !== null && pcioVentaNum > 0 && costoEfectivo !== null
      ? (pcioVentaNum - costoEfectivo) / pcioVentaNum
      : null;

  const difVs1 =
    pcioVentaNum !== null && pcio1Num !== null && pcio1Num > 0
      ? pcioVentaNum / pcio1Num - 1
      : null;

  const ganadorNorm = normalizeTextKey(row.ganador);
  const esGanadoMeta = ganadorNorm === 'META';

  return {
    cEnvNum: validEnv,
    unidadesNum: validUnidades,
    costoBaseNum,
    costoEfectivo,
    cantidadEnUnidad,
    pcioVentaNum,
    pcio1Num,
    cTotal,
    precioTotal,
    rPct,
    difVs1,
    esGanadoMeta,
  };
}

export function ManualEntryModal({
  isOpen,
  onClose,
  userEmail,
  existingClientes,
  laboratorios,
  ganadores,
  cotizadorRecords,
  existingRecords,
  equivalences,
  onSave,
}: ManualEntryModalProps) {
  const [fApertura, setFApertura] = useState<string>(getTodayISO);
  const [clienteInput, setClienteInput] = useState<string>('');
  const [clienteOpen, setClienteOpen] = useState(false);
  const [proceso, setProceso] = useState<string>('');
  const [rows, setRows] = useState<ManualDraftRow[]>(() => [createEmptyRow('1')]);

  // Per-row autocomplete state
  const [openProdRowId, setOpenProdRowId] = useState<string | null>(null);
  const [openGanadorRowId, setOpenGanadorRowId] = useState<string | null>(null);

  // Quick paste from Excel panel
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [dupConfirmOpen, setDupConfirmOpen] = useState(false);

  const filteredClientes = useMemo(() => {
    const q = clienteInput.trim().toLowerCase();
    if (!q) return existingClientes.slice(0, 60);
    return existingClientes.filter((c) => c.toLowerCase().includes(q)).slice(0, 60);
  }, [existingClientes, clienteInput]);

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

  const activeLabOptions = useMemo(() => {
    const set = new Set<string>();
    for (const l of laboratorios) {
      if (l && l !== LAB1_MISSING_LABEL && !isExcludedSelectorLaboratory(l)) {
        set.add(l);
      }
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

  // Two-level duplicate detection against Base compartida:
  // 1) Same normalized PROCESO already existing
  // 2) Duplicate row within that same PROCESO (by R or DETALLE) or repeated in current batch
  const existingProcessInfo = useMemo(() => {
    const procKey = proceso.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!procKey) return null;
    const matches = existingRecords.filter(
      (rec) => (rec.proceso || '').trim().replace(/\s+/g, ' ').toUpperCase() === procKey
    );
    if (matches.length === 0) return null;

    const rSet = new Set<string>();
    const detSet = new Set<string>();
    const clientSet = new Set<string>();
    let latestDate = '';
    for (const rec of matches) {
      const rKey = (rec.r || '').trim().replace(/\s+/g, ' ').toUpperCase();
      if (rKey) rSet.add(rKey);
      const detKey = (rec.detalle || '').trim().replace(/\s+/g, ' ').toUpperCase();
      if (detKey) detSet.add(detKey);
      if (rec.nombreCliente) clientSet.add(rec.nombreCliente);
      const cand = rec.editadoFecha || rec.fApertura || '';
      if (cand && (!latestDate || cand > latestDate)) latestDate = cand;
    }
    return {
      procesoDisplay: matches[0].proceso || proceso.trim(),
      count: matches.length,
      fechaDisplay: latestDate ? formatDateAR(latestDate) : '—',
      clientes: Array.from(clientSet),
      rSet,
      detSet,
    };
  }, [existingRecords, proceso]);

  const rowDuplicateFlags = useMemo(() => {
    const seenR = new Set<string>();
    const seenDet = new Set<string>();
    const procKey = proceso.trim().replace(/\s+/g, ' ').toUpperCase();
    return rows.map((row) => {
      const rKey = row.r.trim().replace(/\s+/g, ' ').toUpperCase();
      const detKey = row.detalle.trim().replace(/\s+/g, ' ').toUpperCase();
      if (!procKey || (!rKey && !detKey)) {
        return { isDupExisting: false, isDupBatch: false, reason: '' };
      }
      const matchExistingR = Boolean(existingProcessInfo && rKey && existingProcessInfo.rSet.has(rKey));
      const matchExistingDet = Boolean(
        existingProcessInfo && detKey && existingProcessInfo.detSet.has(detKey)
      );
      const isDupExisting = matchExistingR || matchExistingDet;

      const matchBatchR = Boolean(rKey && seenR.has(rKey));
      const matchBatchDet = Boolean(detKey && seenDet.has(detKey));
      const isDupBatch = matchBatchR || matchBatchDet;

      if (rKey) seenR.add(rKey);
      if (detKey) seenDet.add(detKey);

      const reasons: string[] = [];
      if (matchExistingR) reasons.push(`R ${row.r.trim()} ya existe`);
      if (matchExistingDet) reasons.push('DETALLE ya existe');
      if (!isDupExisting && (matchBatchR || matchBatchDet)) reasons.push('repetido en esta carga');

      return { isDupExisting, isDupBatch, reason: reasons.join(' / ') };
    });
  }, [rows, proceso, existingProcessInfo]);

  const duplicateCount = rowDuplicateFlags.filter((f) => f.isDupExisting || f.isDupBatch).length;
  const nonEmptyNewCount = rows.filter(
    (row, idx) =>
      row.detalle.trim().length > 0 &&
      !rowDuplicateFlags[idx]?.isDupExisting &&
      !rowDuplicateFlags[idx]?.isDupBatch
  ).length;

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

  const updateRow = (localId: string, patch: Partial<ManualDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
    setFormError(null);
  };

  const handleSelectProduct = (localId: string, prod: CotizadorRecord) => {
    const rawLab = prod.laboratorioOriginal || prod.laboratorio || '';
    const normLab = applyEquivalence(rawLab, 'laboratorio', equivalences);
    updateRow(localId, {
      codigo: prod.codigo,
      detalle: prod.detalle,
      monodroga: prod.monodroga,
      lista: prod.lista,
      laboratorio: normLab,
      laboratorioOriginal: rawLab,
      fromCotizador: true,
    });
    setOpenProdRowId(null);
  };

  const handleAddRow = () => {
    const lastR = rows[rows.length - 1]?.r ?? '';
    const lastNum = /^\d+$/.test(lastR.trim()) ? Number(lastR.trim()) : rows.length;
    setRows((prev) => [...prev, createEmptyRow(String(lastNum + 1))]);
  };

  const handleDuplicateRow = (row: ManualDraftRow) => {
    const copy: ManualDraftRow = {
      ...row,
      localId: `mrow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.localId === row.localId);
      if (idx === -1) return [...prev, copy];
      return [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)];
    });
  };

  const handleDeleteRow = (localId: string) => {
    setRows((prev) => (prev.length <= 1 ? [createEmptyRow('1')] : prev.filter((r) => r.localId !== localId)));
  };

  const handleApplyPaste = () => {
    setPasteFeedback(null);
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.replace(/\r$/, ''))
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) {
      setPasteFeedback('Pegá al menos una fila con columnas separadas por tabulador desde Excel.');
      return;
    }

    const cotizByCodigo = new Map<string, CotizadorRecord>();
    const cotizByDetalle = new Map<string, CotizadorRecord>();
    for (const c of cotizadorRecords) {
      if (c.codigo) cotizByCodigo.set(normalizeTextKey(c.codigo), c);
      if (c.detalle) cotizByDetalle.set(normalizeTextKey(c.detalle), c);
    }

    const imported: ManualDraftRow[] = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split('\t').map((c) => c.trim());
      if (cols.length === 0) continue;

      // Skip typical header row
      const joinedUpper = cols.join(' ').toUpperCase();
      if (
        i === 0 &&
        (joinedUpper.includes('DETALLE') ||
          joinedUpper.includes('MONODROGA') ||
          joinedUpper.includes('PCIO VENTA') ||
          joinedUpper.includes('CODIGO'))
      ) {
        continue;
      }

      let r = String(imported.length + 1);
      let codigo = '';
      let detalle = '';
      let monodroga = '';
      let lista = '';
      let labRaw = '';
      let cEnvStr = '1';
      let costoStr = '';
      let pcioVentaStr = '';
      let ganadorStr = '';
      let lab1Str = '';
      let pcio1Str = '';

      if (cols.length >= 16) {
        // Full TABLA CRUDO (A–U) layout
        r = cols[3] || r;
        cEnvStr = cols[4] || '1';
        lista = cols[6] || '';
        codigo = cols[7] || '';
        detalle = cols[8] || '';
        monodroga = cols[9] || '';
        labRaw = cols[10] || '';
        costoStr = cols[11] || '';
        pcioVentaStr = cols[13] || '';
        ganadorStr = cols[15] || '';
        lab1Str = cols[16] || '';
        pcio1Str = cols[17] || '';
      } else {
        // Compact pasted layout: R | CODIGO | DETALLE | C.ENV | COSTO META | PCIO VENTA | GANADOR | LAB 1 | PCIO 1
        r = cols[0] || r;
        codigo = cols[1] || '';
        detalle = cols[2] || '';
        cEnvStr = cols[3] || '1';
        costoStr = cols[4] || '';
        pcioVentaStr = cols[5] || '';
        ganadorStr = cols[6] || '';
        lab1Str = cols[7] || '';
        pcio1Str = cols[8] || '';
      }

      const match =
        (codigo ? cotizByCodigo.get(normalizeTextKey(codigo)) : undefined) ??
        (detalle ? cotizByDetalle.get(normalizeTextKey(detalle)) : undefined);

      const finalLabRaw = labRaw || match?.laboratorioOriginal || match?.laboratorio || '';
      const finalLab = finalLabRaw ? applyEquivalence(finalLabRaw, 'laboratorio', equivalences) : '';
      const finalCosto = costoStr;

      imported.push({
        localId: `mrow-paste-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        r,
        codigo: codigo || match?.codigo || '',
        detalle: detalle || match?.detalle || '',
        monodroga: monodroga || match?.monodroga || '',
        lista: lista || match?.lista || '',
        laboratorio: finalLab,
        laboratorioOriginal: finalLabRaw,
        unitMode: 'caja',
        cEnv: cEnvStr || '1',
        unidadesPorEnvase: '1',
        costoMeta: finalCosto,
        pcioVenta: pcioVentaStr,
        ganador: ganadorStr.toUpperCase(),
        lab1: resolveLab1(lab1Str || (ganadorStr ? '' : ''), equivalences),
        pcio1: pcio1Str,
        fromCotizador: Boolean(match),
      });
    }

    if (imported.length === 0) {
      setPasteFeedback('No se encontraron renglones válidos en el texto pegado.');
      return;
    }

    setRows((prev) => {
      const hasOnlyBlank =
        prev.length === 1 && !prev[0].detalle.trim() && !prev[0].codigo.trim();
      return hasOnlyBlank ? imported : [...prev, ...imported];
    });
    setPasteFeedback(`Se precargaron ${imported.length} renglones desde Excel.`);
    setPasteText('');
  };

  const resetAndClose = () => {
    setFormError(null);
    setDupConfirmOpen(false);
    setOpenProdRowId(null);
    setOpenGanadorRowId(null);
    setClienteOpen(false);
    setPasteOpen(false);
    setPasteFeedback(null);
    onClose();
  };

  const handleSubmit = (forceSkipDuplicates = false) => {
    setFormError(null);
    if (!fApertura) {
      setFormError('Indicá la fecha de apertura (F APERTURA).');
      return;
    }
    const clienteTrim = clienteInput.trim();
    if (!clienteTrim) {
      setFormError('Indicá o seleccioná el cliente (NOMBRE_CLIENTE).');
      return;
    }
    const procesoTrim = proceso.trim();
    if (!procesoTrim) {
      setFormError('Indicá el código o nombre del proceso (PROCESO).');
      return;
    }

    const clienteNorm = applyEquivalence(clienteTrim, 'cliente', equivalences);
    const [anioStr, mesStr] = fApertura.split('-');
    const anio = Number(anioStr) || new Date().getFullYear();
    const mes = Number(mesStr) || new Date().getMonth() + 1;

    const nonEmptyRows = rows.filter((r) => r.detalle.trim().length > 0);
    if (nonEmptyRows.length === 0) {
      setFormError('Agregá al menos un renglón con DETALLE.');
      return;
    }

    for (let i = 0; i < nonEmptyRows.length; i++) {
      const r = nonEmptyRows[i];
      if (r.unitMode === 'unidad') {
        const u = parseFlexibleNumberAR(r.unidadesPorEnvase);
        if (u === null || u <= 0) {
          setFormError(
            `Renglón ${r.r || i + 1}: indicá "Unidades por envase" mayor a 0 para dividir por C.UNIT.`
          );
          return;
        }
      }
    }

    if (!forceSkipDuplicates && (existingProcessInfo !== null || duplicateCount > 0)) {
      setDupConfirmOpen(true);
      return;
    }

    const seenR = new Set<string>();
    const seenDet = new Set<string>();
    const validRecords: Omit<TenderRecord, 'id' | 'cargaId' | 'source' | 'filaExcel'>[] = [];
    let duplicadosOmitidos = 0;

    for (const row of nonEmptyRows) {
      const m = computeRowMetrics(row);
      const rKey = row.r.trim().replace(/\s+/g, ' ').toUpperCase();
      const detKey = row.detalle.trim().replace(/\s+/g, ' ').toUpperCase();
      const isDupExisting = Boolean(
        existingProcessInfo &&
          ((rKey && existingProcessInfo.rSet.has(rKey)) ||
            (detKey && existingProcessInfo.detSet.has(detKey)))
      );
      const isDupBatch = Boolean((rKey && seenR.has(rKey)) || (detKey && seenDet.has(detKey)));
      if (isDupExisting || isDupBatch) {
        duplicadosOmitidos += 1;
        continue;
      }
      if (rKey) seenR.add(rKey);
      if (detKey) seenDet.add(detKey);

      const labRaw = row.laboratorioOriginal || row.laboratorio || '';
      const labNorm = labRaw
        ? applyEquivalence(labRaw, 'laboratorio', equivalences)
        : cleanLaboratoryName(row.laboratorio);
      const lab1Raw = row.lab1.trim();
      const lab1Resolved = resolveLab1(lab1Raw, equivalences);

      validRecords.push({
        fApertura,
        nombreCliente: clienteNorm,
        nombreClienteOriginal: clienteTrim,
        proceso: procesoTrim,
        r: row.r.trim(),
        cEnv: m.cEnvNum,
        cUnit: m.cantidadEnUnidad,
        lista: row.lista.trim(),
        codigo: row.codigo.trim().toUpperCase(),
        detalle: row.detalle.trim(),
        monodroga: row.monodroga.trim().toUpperCase(),
        laboratorio: labNorm,
        laboratorioOriginal: labRaw,
        costoMeta: m.costoEfectivo,
        cTotal: m.cTotal,
        pcioVenta: m.pcioVentaNum,
        precioTotal: m.precioTotal,
        ganador: normalizeTextKey(row.ganador),
        lab1: lab1Resolved,
        lab1Original: lab1Raw,
        pcio1: m.pcio1Num,
        anio,
        mes,
      });
    }

    if (validRecords.length === 0) {
      setDupConfirmOpen(false);
      setFormError(
        'Todos los renglones ingresados ya existen en este proceso. Corregí el nombre del PROCESO o modificá los renglones duplicados.'
      );
      return;
    }

    onSave({
      targetSource: 'compartida',
      fApertura,
      nombreCliente: clienteNorm,
      proceso: procesoTrim,
      records: validRecords,
      duplicadosOmitidos,
    });
    // Reset draft for next open
    setRows([createEmptyRow('1')]);
    setProceso('');
    setDupConfirmOpen(false);
    setPasteOpen(false);
    setPasteText('');
    setPasteFeedback(null);
    setFormError(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162C56]/60 p-3 sm:p-4 print-screen-only"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-entry-title"
    >
      <div className="relative bg-white border border-[#D8E2EC] rounded-lg w-[95vw] sm:w-full max-w-[1280px] max-h-[90vh] sm:max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-3 sm:py-3.5 bg-[#162C56] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FilePlus2 className="w-5 h-5 text-[#82C31A] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="manual-entry-title" className="text-base font-bold leading-tight truncate">
                Carga Manual de Comparativa
              </h2>
              <p className="text-[11px] text-white/80 truncate">
                Alta asistida sin borrar registros históricos · Autocompletado desde COTIZADOR
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Cerrar ventana"
            className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-2.5 sm:p-5 overflow-y-auto space-y-3 sm:space-y-4 flex-1 bg-[#F8FAFC]">
          {/* Common Process Header */}
          <div className="bg-white border border-[#D8E2EC] rounded-lg p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                Base destino
              </label>
              <div className="w-full h-9 px-2.5 flex items-center text-xs font-bold text-[#162C56] bg-[#EEF4F9] border border-[#CBD5E1] rounded-md">
                {DATA_SOURCE_LABELS.compartida}
              </div>
            </div>

            <div className="lg:col-span-2">
              <label className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                <span>F APERTURA</span>
                <span className="font-mono text-[#0070B8]">{formatDateAR(fApertura)}</span>
              </label>
              <input
                type="date"
                value={fApertura}
                onChange={(e) => {
                  setFApertura(e.target.value);
                  setFormError(null);
                }}
                className="w-full h-9 px-2.5 text-xs font-mono text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
              />
            </div>

            <div className="lg:col-span-5 relative">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                NOMBRE_CLIENTE (elegir o escribir nuevo)
              </label>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[#566885] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={clienteInput}
                  placeholder="Buscar o ingresar cliente..."
                  onFocus={() => setClienteOpen(true)}
                  onBlur={() => setTimeout(() => setClienteOpen(false), 150)}
                  onChange={(e) => {
                    setClienteInput(e.target.value);
                    setClienteOpen(true);
                    setFormError(null);
                  }}
                  className="w-full h-9 pl-8 pr-2.5 text-xs text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                />
              </div>
              {clienteOpen && filteredClientes.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-52 overflow-y-auto py-1">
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

            <div className="lg:col-span-3">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                PROCESO
              </label>
              <input
                type="text"
                value={proceso}
                onChange={(e) => {
                  setProceso(e.target.value);
                  setFormError(null);
                }}
                placeholder="Ej: U-000145/26 o CD 0003/26"
                className="w-full h-9 px-2.5 text-xs font-mono font-semibold text-[#162C56] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
              />
            </div>
          </div>

          {/* Existing PROCESO Warning Banner */}
          {existingProcessInfo && (
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-bold">
                  ⚠️ Atención: el proceso &apos;{existingProcessInfo.procesoDisplay}&apos; ya existe en Comparativas (
                  {existingProcessInfo.count} {existingProcessInfo.count === 1 ? 'renglón cargado' : 'renglones cargados'} el{' '}
                  {existingProcessInfo.fechaDisplay}
                  {existingProcessInfo.clientes.length > 0
                    ? ` · Cliente: ${existingProcessInfo.clientes.join(', ')}`
                    : ''}
                  ).
                </div>
                <div className="text-[11px] text-[#7F1D1D]">
                  {duplicateCount > 0
                    ? `Se marcaron ${duplicateCount} renglón(es) como "Duplicado en este proceso". Al guardar podrás omitir los duplicados o revisar/editar antes de confirmar.`
                    : 'Verificá si corresponde agregar nuevos renglones a este mismo proceso o corregir el código de PROCESO.'}
                </div>
              </div>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0070B8] hover:bg-[#0B4F8A] rounded-md cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Agregar renglón</span>
              </button>
              <button
                type="button"
                onClick={() => setPasteOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md border cursor-pointer transition-colors ${
                  pasteOpen
                    ? 'bg-[#162C56] text-white border-[#162C56]'
                    : 'bg-white text-[#162C56] border-[#CBD5E1] hover:bg-[#F0F4F8]'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Pegar desde Excel (Ctrl+V)</span>
              </button>
            </div>
            <div className="text-[11px] text-[#566885] tabular-nums">
              {rows.length} {rows.length === 1 ? 'renglón en borrador' : 'renglones en borrador'}
              {cotizadorRecords.length > 0 && ` · ${cotizadorRecords.length} productos en COTIZADOR`}
            </div>
          </div>

          {/* Quick Paste Panel */}
          {pasteOpen && (
            <div className="bg-white border border-[#0070B8]/40 rounded-lg p-3.5 space-y-2">
              <div className="text-xs font-bold text-[#162C56]">
                Pegado rápido desde Excel (separado por tabulador)
              </div>
              <p className="text-[11px] text-[#566885]">
                Pegá filas en orden compacto (<code>R | CODIGO | DETALLE | C.ENV | COSTO META | PCIO VENTA | GANADOR | LAB 1 | PCIO 1</code>) o el rango completo A–U de <code>TABLA CRUDO</code>. Se autocompleta con <strong>COTIZADOR</strong> cuando coincide el código o detalle.
              </p>
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'1\t12345\tIBUPROFENO 400 MG\t10\t2500,00\t3200,00\tMETA\tROEMMERS\t3200,00'}
                className="w-full p-2.5 text-[11px] font-mono text-[#162C56] bg-[#F8FAFC] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-[#0070B8] font-medium">{pasteFeedback ?? ''}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPasteOpen(false);
                      setPasteText('');
                      setPasteFeedback(null);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-[#566885] hover:text-[#162C56] cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyPaste}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-[#162C56] hover:bg-[#0B4F8A] rounded-md cursor-pointer"
                  >
                    Precargar filas
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Dynamic Rows */}
          <div className="space-y-3">
            {rows.map((row, index) => {
              const m = computeRowMetrics(row);
              const dupFlag = rowDuplicateFlags[index];
              const isDup = dupFlag?.isDupExisting || dupFlag?.isDupBatch;
              const prodMatches =
                openProdRowId === row.localId
                  ? findCotizadorMatches(row.codigo || row.detalle)
                  : [];
              const ganadorMatches =
                openGanadorRowId === row.localId
                  ? sortedGanadores.filter((g) =>
                      g.toLowerCase().includes(row.ganador.trim().toLowerCase())
                    )
                  : [];

              return (
                <div
                  key={row.localId}
                  className={`bg-white border rounded-lg p-3.5 space-y-3 transition-colors ${
                    isDup
                      ? 'border-[#DC2626]/60 bg-[#FEF2F2]/60'
                      : m.esGanadoMeta
                      ? 'border-[#82C31A] bg-[#F6FBEC]/40'
                      : 'border-[#D8E2EC]'
                  }`}
                >
                  {/* Row top bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E8EEF5]">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-[#162C56] bg-[#E8EEF5] px-2 py-0.5 rounded">
                        #{index + 1}
                      </span>
                      {m.esGanadoMeta && (
                        <span className="px-2 py-0.5 rounded bg-[#82C31A] text-[#162C56] text-[10px] font-bold uppercase tracking-wider">
                          Gana META
                        </span>
                      )}
                      {row.fromCotizador && (
                        <span className="px-2 py-0.5 rounded bg-[#E6F2FA] text-[#0070B8] text-[10px] font-semibold">
                          COTIZADOR vinculado
                        </span>
                      )}
                      {isDup && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEE2E2] text-[#991B1B] border border-[#FCA5A5] text-[10px] font-bold"
                          title={dupFlag.reason || undefined}
                        >
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          Duplicado en este proceso{dupFlag.reason ? ` (${dupFlag.reason})` : ''}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDuplicateRow(row)}
                        title="Duplicar renglón"
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#162C56] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded cursor-pointer transition-colors"
                      >
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>Duplicar renglón</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(row.localId)}
                        title="Eliminar renglón"
                        className="inline-flex items-center justify-center p-1 text-[#566885] hover:text-[#D9383A] hover:bg-[#FEF2F2] rounded cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Row inputs line 1: R, CODIGO/DETALLE autocomplete, LABORATORIO, Unidad toggle */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-1">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        R
                      </label>
                      <input
                        type="text"
                        value={row.r}
                        onChange={(e) => updateRow(row.localId, { r: e.target.value })}
                        placeholder="1"
                        className="w-full h-8 px-2 text-xs font-mono text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>

                    <div className="sm:col-span-2 relative">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        CODIGO
                      </label>
                      <input
                        type="text"
                        value={row.codigo}
                        onFocus={() => setOpenProdRowId(row.localId)}
                        onBlur={() => setTimeout(() => setOpenProdRowId(null), 160)}
                        onChange={(e) => {
                          updateRow(row.localId, {
                            codigo: e.target.value,
                            fromCotizador: false,
                          });
                          setOpenProdRowId(row.localId);
                        }}
                        placeholder="Buscar..."
                        className="w-full h-8 px-2 text-xs font-mono text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>

                    <div className="sm:col-span-5 relative">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        DETALLE (autocompleta desde COTIZADOR)
                      </label>
                      <input
                        type="text"
                        value={row.detalle}
                        onFocus={() => setOpenProdRowId(row.localId)}
                        onBlur={() => setTimeout(() => setOpenProdRowId(null), 160)}
                        onChange={(e) => {
                          updateRow(row.localId, {
                            detalle: e.target.value,
                            fromCotizador: false,
                          });
                          setOpenProdRowId(row.localId);
                        }}
                        placeholder="Buscar por código, monodroga o detalle..."
                        className="w-full h-8 px-2.5 text-xs text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                      {openProdRowId === row.localId && prodMatches.length > 0 && (
                        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-56 overflow-y-auto py-1">
                          {prodMatches.map((prod) => (
                            <button
                              key={prod.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectProduct(row.localId, prod);
                              }}
                              className="w-full text-left px-3 py-1.5 text-xs hover:bg-[#E6F2FA] cursor-pointer flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#162C56] truncate">
                                  {prod.detalle}
                                </div>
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

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        MONODROGA
                      </label>
                      <input
                        type="text"
                        value={row.monodroga}
                        onChange={(e) => updateRow(row.localId, { monodroga: e.target.value })}
                        placeholder="Auto / libre"
                        className="w-full h-8 px-2 text-xs text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        LABORATORIO
                      </label>
                      <select
                        value={row.laboratorio}
                        onChange={(e) =>
                          updateRow(row.localId, {
                            laboratorio: e.target.value,
                            laboratorioOriginal: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2 text-xs text-[#162C56] bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      >
                        <option value="">Seleccionar...</option>
                        {row.laboratorio && !activeLabOptions.includes(row.laboratorio) && (
                          <option value={row.laboratorio}>{row.laboratorio}</option>
                        )}
                        {activeLabOptions.map((lab) => (
                          <option key={lab} value={lab}>
                            {lab}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Row inputs line 2: Unit mode toggle, C.ENV, Unidades por envase, Costo META, Pcio VENTA, Ganador, LAB 1, PCIO 1 */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        Unidad de cálculo y comparación
                      </label>
                      <div className="inline-flex w-full rounded border border-[#CBD5E1] overflow-hidden bg-[#F1F5F9] p-0.5">
                        <button
                          type="button"
                          onClick={() => updateRow(row.localId, { unitMode: 'caja' })}
                          className={`flex-1 py-1 px-2 text-[10px] font-bold rounded cursor-pointer transition-colors ${
                            row.unitMode === 'caja'
                              ? 'bg-[#162C56] text-white'
                              : 'text-[#566885] hover:text-[#162C56]'
                          }`}
                        >
                          Caja entera
                        </button>
                        <button
                          type="button"
                          onClick={() => updateRow(row.localId, { unitMode: 'unidad' })}
                          className={`flex-1 py-1 px-2 text-[10px] font-bold rounded cursor-pointer transition-colors ${
                            row.unitMode === 'unidad'
                              ? 'bg-[#0070B8] text-white'
                              : 'text-[#566885] hover:text-[#162C56]'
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
                        value={row.cEnv}
                        onChange={(e) => updateRow(row.localId, { cEnv: e.target.value })}
                        placeholder="1"
                        className="w-full h-8 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>

                    {row.unitMode === 'unidad' && (
                      <div className="sm:col-span-1">
                        <label
                          className="block text-[10px] font-bold uppercase text-[#0070B8] mb-1 truncate"
                          title="Unidades por envase"
                        >
                          Unid./env.
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.unidadesPorEnvase}
                          onChange={(e) =>
                            updateRow(row.localId, { unidadesPorEnvase: e.target.value })
                          }
                          placeholder="30"
                          className="w-full h-8 px-2 text-xs font-mono text-right text-[#162C56] border border-[#0070B8] bg-[#F0F7FC] rounded focus:outline-none"
                        />
                      </div>
                    )}

                    <div className={row.unitMode === 'unidad' ? 'sm:col-span-2' : 'sm:col-span-2'}>
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        Costo META {row.unitMode === 'unidad' ? '(caja)' : ''}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.costoMeta}
                        onChange={(e) => updateRow(row.localId, { costoMeta: e.target.value })}
                        placeholder="0,00"
                        className="w-full h-8 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                      {row.unitMode === 'unidad' && m.costoEfectivo !== null && (
                        <div className="text-[10px] text-[#0070B8] font-medium mt-0.5 tabular-nums">
                          Equivale a {formatCurrencyARS(m.costoEfectivo)} por unidad
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        Pcio VENTA {row.unitMode === 'unidad' ? '(x unidad)' : '(x caja)'}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.pcioVenta}
                        onChange={(e) => updateRow(row.localId, { pcioVenta: e.target.value })}
                        placeholder="0,00"
                        className="w-full h-8 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>

                    <div className="sm:col-span-2 relative">
                      <label className="block text-[10px] font-bold uppercase text-[#566885] mb-1">
                        GANADOR
                      </label>
                      <input
                        type="text"
                        value={row.ganador}
                        onFocus={() => setOpenGanadorRowId(row.localId)}
                        onBlur={() => setTimeout(() => setOpenGanadorRowId(null), 150)}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateRow(row.localId, { ganador: val });
                          setOpenGanadorRowId(row.localId);
                        }}
                        placeholder="META / oferente..."
                        className={`w-full h-8 px-2 text-xs text-[#162C56] border rounded focus:outline-none focus:border-[#0070B8] ${
                          m.esGanadoMeta
                            ? 'border-[#82C31A] bg-[#EEF8DC] font-bold'
                            : 'border-[#CBD5E1]'
                        }`}
                      />
                      {openGanadorRowId === row.localId && ganadorMatches.length > 0 && (
                        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-48 overflow-y-auto py-1">
                          {ganadorMatches.map((g) => (
                            <button
                              key={g}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                updateRow(row.localId, {
                                  ganador: g,
                                  lab1:
                                    g === 'LAB 1'
                                      ? 'LAB 1'
                                      : g === LAB1_MISSING_LABEL
                                      ? LAB1_MISSING_LABEL
                                      : row.lab1,
                                });
                                setOpenGanadorRowId(null);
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

                    <div className="sm:col-span-1">
                      <label
                        className="block text-[10px] font-bold uppercase text-[#566885] mb-1 truncate"
                        title='LAB 1 literal se conserva aparte como oferente; vacío/guion/"N/A" = sin info'
                      >
                        LAB 1
                      </label>
                      <input
                        type="text"
                        value={row.lab1}
                        onChange={(e) => updateRow(row.localId, { lab1: e.target.value })}
                        placeholder="N/A"
                        className="w-full h-8 px-2 text-xs text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>

                    <div className={row.unitMode === 'unidad' ? 'sm:col-span-12 lg:col-span-1' : 'sm:col-span-1'}>
                      <label
                        className="block text-[10px] font-bold uppercase text-[#566885] mb-1 truncate"
                        title={`Precio ganador comparable en la misma unidad (${
                          row.unitMode === 'unidad' ? 'por unidad' : 'por caja entera'
                        })`}
                      >
                        PCIO 1
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.pcio1}
                        onChange={(e) => updateRow(row.localId, { pcio1: e.target.value })}
                        placeholder="0,00"
                        className="w-full h-8 px-2 text-xs font-mono text-right text-[#162C56] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                      />
                    </div>
                  </div>

                  {/* Live calculation strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E8EEF5] text-[11px]">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="text-[#566885]">
                        {row.unitMode === 'unidad' ? 'Total unid. (C.UNIT): ' : 'Envases (C. ENV): '}
                        <strong className="font-mono text-[#162C56] tabular-nums">
                          {m.cantidadEnUnidad !== null ? m.cantidadEnUnidad : '—'}
                        </strong>
                      </span>
                      <span className="text-[#566885]">
                        C TOTAL:{' '}
                        <strong className="font-mono text-[#162C56] tabular-nums">
                          {m.cTotal !== null ? formatCurrencyARS(m.cTotal) : '—'}
                        </strong>
                      </span>
                      <span className="text-[#566885]">
                        Precio Total:{' '}
                        <strong className="font-mono text-[#162C56] tabular-nums">
                          {m.precioTotal !== null ? formatCurrencyARS(m.precioTotal) : '—'}
                        </strong>
                      </span>
                      <span className="text-[#566885]">
                        R[%]:{' '}
                        <strong
                          className={`font-mono px-1.5 py-0.5 rounded tabular-nums ${
                            m.esGanadoMeta
                              ? 'bg-[#82C31A] text-[#162C56] font-bold'
                              : m.rPct !== null && m.rPct < 0
                              ? 'bg-[#FEF2F2] text-[#D9383A]'
                              : 'bg-[#E8EEF5] text-[#162C56]'
                          }`}
                        >
                          {m.rPct !== null ? formatPercentAR(m.rPct) : '—'}
                        </strong>
                      </span>
                      {m.difVs1 !== null && (
                        <span className="text-[#566885]">
                          Dif. vs 1° ({row.unitMode === 'unidad' ? 'unid.' : 'caja'}):{' '}
                          <strong
                            className={`font-mono tabular-nums ${
                              m.difVs1 <= 0 ? 'text-[#3A5E3B]' : 'text-[#D97706]'
                            }`}
                          >
                            {m.difVs1 > 0 ? '+' : ''}
                            {formatPercentAR(m.difVs1, 2)}
                          </strong>
                        </span>
                      )}
                    </div>
                    {row.lista && (
                      <span className="text-[10px] font-mono text-[#566885]">
                        LISTA: {row.lista}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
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
              Trazabilidad: se registrará con tu usuario{' '}
              <strong className="text-[#162C56]">{userEmail}</strong> y fecha/hora exacta sin
              sobrescribir registros previos.
              {duplicateCount > 0 && (
                <span className="text-[#92400E] font-semibold ml-1.5">
                  · {duplicateCount}{' '}
                  {duplicateCount === 1
                    ? 'duplicado exacto detectado (se omitirá)'
                    : 'duplicados exactos detectados (se omitirán)'}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={resetAndClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-[#162C56] bg-white border border-[#CBD5E1] hover:bg-[#F0F4F8] rounded-md cursor-pointer transition-colors text-center"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#162C56] hover:bg-[#0070B8] rounded-md cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Guardar en Comparativas</span>
            </button>
          </div>
        </div>

        {/* Safe 3-option confirmation dialog on repeated PROCESO / duplicate rows */}
        {dupConfirmOpen && (
          <div
            className="absolute inset-0 z-20 bg-[#162C56]/65 flex items-center justify-center p-4"
            role="alertdialog"
            aria-modal="true"
          >
            <div className="bg-white rounded-lg shadow-2xl border border-[#FCA5A5] max-w-lg w-full overflow-hidden">
              <div className="px-5 py-3.5 bg-[#FEF2F2] border-b border-[#FCA5A5] flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-[#991B1B]">
                    Proceso repetido o renglones duplicados detectados
                  </h3>
                  <p className="text-xs text-[#7F1D1D] mt-0.5">
                    {existingProcessInfo
                      ? `El proceso '${existingProcessInfo.procesoDisplay}' ya existe en Comparativas (${existingProcessInfo.count} renglón(es) cargados el ${existingProcessInfo.fechaDisplay}).`
                      : `Se detectaron renglones repetidos dentro del proceso '${proceso.trim()}'.`}
                  </p>
                </div>
              </div>
              <div className="p-5 space-y-2 text-xs text-[#162C56]">
                <p>
                  Renglones nuevos listos para guardar:{' '}
                  <strong className="font-mono text-[#0070B8]">{nonEmptyNewCount}</strong> ·
                  Duplicados detectados:{' '}
                  <strong className="font-mono text-[#991B1B]">{duplicateCount}</strong>
                </p>
                {nonEmptyNewCount === 0 && (
                  <p className="text-[11px] text-[#991B1B] font-semibold">
                    Todos los renglones de esta carga ya existen en ese proceso. Elegí &quot;Revisar / Editar&quot; para modificar el proceso o los renglones.
                  </p>
                )}
              </div>
              <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#D8E2EC] flex flex-col sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-3.5 py-2 text-xs font-semibold text-[#566885] hover:text-[#162C56] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => setDupConfirmOpen(false)}
                  className="px-3.5 py-2 text-xs font-bold text-[#162C56] bg-white border border-[#0070B8] hover:bg-[#F0F7FC] rounded-md cursor-pointer"
                >
                  Revisar / Editar
                </button>
                <button
                  type="button"
                  disabled={nonEmptyNewCount === 0}
                  onClick={() => handleSubmit(true)}
                  className="px-4 py-2 text-xs font-bold text-white bg-[#162C56] hover:bg-[#0070B8] disabled:opacity-45 rounded-md cursor-pointer"
                >
                  Omitir duplicados y guardar solo nuevos
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
