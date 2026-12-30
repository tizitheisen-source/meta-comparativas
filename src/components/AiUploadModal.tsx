import { ChangeEvent, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Copy,
  FileSpreadsheet,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CotizadorRecord,
  DATA_SOURCE_LABELS,
  EquivalenceRule,
  TenderRecord,
} from '../types';
import { getAuthHeaders } from '../data/authClient';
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

export interface AiExtractedSavePayload {
  nombreArchivo: string;
  proceso: string;
  records: Omit<TenderRecord, 'id' | 'cargaId' | 'source' | 'filaExcel'>[];
  duplicadosOmitidos: number;
}

interface AiDraftRow {
  localId: string;
  r: string;
  codigo: string;
  detalle: string;
  monodroga: string;
  lista: string;
  laboratorio: string;
  laboratorioOriginal: string;
  unitMode: 'caja' | 'unidad';
  cEnv: string;
  unidadesPorEnvase: string;
  costoMeta: string;
  pcioVenta: string;
  ganador: string;
  lab1: string;
  pcio1: string;
  fromCotizador: boolean;
}

interface AiApiResponse {
  fApertura?: string;
  nombreCliente?: string;
  proceso?: string;
  items?: Array<{
    r?: string;
    codigo?: string;
    detalle?: string;
    monodroga?: string;
    laboratorio?: string;
    cEnv?: number;
    unidadesPorEnvase?: number;
    unitMode?: 'caja' | 'unidad';
    costoMeta?: number;
    pcioVenta?: number;
    ganador?: string;
    lab1?: string;
    pcio1?: number;
  }>;
  error?: string;
}

interface AiUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  existingClientes: string[];
  laboratorios: string[];
  ganadores: string[];
  cotizadorRecords: CotizadorRecord[];
  existingRecords: TenderRecord[];
  equivalences: EquivalenceRule[];
  onSave: (payload: AiExtractedSavePayload) => void;
}

function getTodayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function parseNumAR(raw: string | undefined | null): number | null {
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

function buildDupKey(proceso: string, r: string, detalle: string, pcio1: number | null): string {
  const p = pcio1 !== null && Number.isFinite(pcio1) ? pcio1.toFixed(2) : '';
  return [
    normalizeTextKey(proceso),
    normalizeTextKey(r),
    normalizeTextKey(detalle),
    p,
  ].join('||');
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function computeRow(row: AiDraftRow) {
  const cEnvNum = parseNumAR(row.cEnv);
  const unidadesNum = parseNumAR(row.unidadesPorEnvase);
  const costoBaseNum = parseNumAR(row.costoMeta);
  const pcioVentaNum = parseNumAR(row.pcioVenta);
  const pcio1Num = parseNumAR(row.pcio1);

  const validEnv = cEnvNum !== null && cEnvNum > 0 ? cEnvNum : null;
  const validUnid =
    row.unitMode === 'unidad'
      ? unidadesNum !== null && unidadesNum > 0
        ? unidadesNum
        : null
      : 1;
  const costoEfectivo =
    costoBaseNum !== null && validUnid !== null ? costoBaseNum / validUnid : null;
  const cantUnidad = validEnv !== null && validUnid !== null ? validEnv * validUnid : null;
  const cTotal = costoEfectivo !== null && cantUnidad !== null ? costoEfectivo * cantUnidad : null;
  const precioTotal =
    pcioVentaNum !== null && cantUnidad !== null ? pcioVentaNum * cantUnidad : null;
  const rPct =
    pcioVentaNum !== null && pcioVentaNum > 0 && costoEfectivo !== null
      ? (pcioVentaNum - costoEfectivo) / pcioVentaNum
      : null;
  const difVs1 =
    pcioVentaNum !== null && pcio1Num !== null && pcio1Num > 0
      ? pcioVentaNum / pcio1Num - 1
      : null;

  return {
    cEnvNum: validEnv,
    cantUnidad,
    costoEfectivo,
    pcioVentaNum,
    pcio1Num,
    cTotal,
    precioTotal,
    rPct,
    difVs1,
    esGanadoMeta: normalizeTextKey(row.ganador) === 'META',
  };
}

export function AiUploadModal({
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
}: AiUploadModalProps) {
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fApertura, setFApertura] = useState<string>(getTodayISO);
  const [nombreCliente, setNombreCliente] = useState<string>('');
  const [proceso, setProceso] = useState<string>('');
  const [rows, setRows] = useState<AiDraftRow[]>([]);
  const [openProd, setOpenProd] = useState<{ rowId: string; field: 'codigo' | 'detalle' } | null>(null);
  const [dupConfirmOpen, setDupConfirmOpen] = useState(false);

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

  const rowDupFlags = useMemo(() => {
    const seenR = new Set<string>();
    const seenDet = new Set<string>();
    const procKey = proceso.trim().replace(/\s+/g, ' ').toUpperCase();
    return rows.map((row) => {
      const rKey = row.r.trim().replace(/\s+/g, ' ').toUpperCase();
      const detKey = row.detalle.trim().replace(/\s+/g, ' ').toUpperCase();
      if (!procKey || (!rKey && !detKey)) {
        return { dupExisting: false, dupBatch: false, reason: '' };
      }
      const matchExistingR = Boolean(existingProcessInfo && rKey && existingProcessInfo.rSet.has(rKey));
      const matchExistingDet = Boolean(
        existingProcessInfo && detKey && existingProcessInfo.detSet.has(detKey)
      );
      const dupExisting = matchExistingR || matchExistingDet;

      const matchBatchR = Boolean(rKey && seenR.has(rKey));
      const matchBatchDet = Boolean(detKey && seenDet.has(detKey));
      const dupBatch = matchBatchR || matchBatchDet;

      if (rKey) seenR.add(rKey);
      if (detKey) seenDet.add(detKey);

      const reasons: string[] = [];
      if (matchExistingR) reasons.push(`R ${row.r.trim()} ya existe`);
      if (matchExistingDet) reasons.push('DETALLE ya existe');
      if (!dupExisting && (matchBatchR || matchBatchDet)) reasons.push('repetido en esta carga');

      return { dupExisting, dupBatch, reason: reasons.join(' / ') };
    });
  }, [rows, proceso, existingProcessInfo]);

  const labOptions = useMemo(() => {
    const s = new Set<string>();
    for (const l of laboratorios) {
      if (l && l !== LAB1_MISSING_LABEL && !isExcludedSelectorLaboratory(l)) s.add(l);
    }
    for (const c of cotizadorRecords) {
      if (c.laboratorio && c.laboratorio !== LAB1_MISSING_LABEL && !isExcludedSelectorLaboratory(c.laboratorio)) {
        s.add(c.laboratorio);
      }
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'es-AR'));
  }, [laboratorios, cotizadorRecords]);

  const ganadorList = useMemo(() => {
    const s = new Set<string>(ganadores);
    s.add('META');
    s.add('LAB 1');
    s.add(LAB1_MISSING_LABEL);
    return Array.from(s).sort((a, b) => {
      if (a === LAB1_MISSING_LABEL) return 1;
      if (b === LAB1_MISSING_LABEL) return -1;
      if (a === 'META') return -1;
      if (b === 'META') return 1;
      return a.localeCompare(b, 'es-AR');
    });
  }, [ganadores]);

  const resetAll = () => {
    setAnalyzing(false);
    setError(null);
    setFileName('');
    setFApertura(getTodayISO());
    setNombreCliente('');
    setProceso('');
    setRows([]);
    setOpenProd(null);
    setDupConfirmOpen(false);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setAnalyzing(true);
    setError(null);
    setFileName(file.name);
    setRows([]);

    try {
      const lower = file.name.toLowerCase();
      let payload: Record<string, string> = { fileName: file.name };

      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const chunks: string[] = [];
        for (const name of wb.SheetNames.slice(0, 3)) {
          const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { FS: '\t' });
          if (csv.trim()) chunks.push(`=== HOJA: ${name} ===\n${csv}`);
        }
        payload.textContent = chunks.join('\n\n');
      } else if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
        payload.textContent = await file.text();
      } else {
        const base64Data = await fileToBase64(file);
        payload.mimeType = file.type || (lower.endsWith('.pdf') ? 'application/pdf' : 'image/png');
        payload.base64Data = base64Data;
      }

      const res = await fetch('/api/ai/extract-comparativa', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as AiApiResponse;
      if (!res.ok) {
        throw new Error(data.error || `Error del servidor (${res.status}).`);
      }

      if (data.fApertura && /^\d{4}-\d{2}-\d{2}$/.test(data.fApertura)) {
        setFApertura(data.fApertura);
      }
      if (data.nombreCliente) {
        setNombreCliente(applyEquivalence(data.nombreCliente, 'cliente', equivalences));
      }
      if (data.proceso) {
        setProceso(data.proceso.trim());
      }

      const cotizByCode = new Map<string, CotizadorRecord>();
      const cotizByDetalle = new Map<string, CotizadorRecord>();
      for (const c of cotizadorRecords) {
        if (c.codigo) cotizByCode.set(normalizeTextKey(c.codigo), c);
        if (c.detalle) cotizByDetalle.set(normalizeTextKey(c.detalle), c);
      }

      const extracted: AiDraftRow[] = (data.items ?? []).map((it, idx) => {
        const code = (it.codigo || '').trim();
        const det = (it.detalle || '').trim();
        const match =
          (code ? cotizByCode.get(normalizeTextKey(code)) : undefined) ??
          (det ? cotizByDetalle.get(normalizeTextKey(det)) : undefined);
        const rawLab = it.laboratorio || match?.laboratorioOriginal || match?.laboratorio || '';
        const normLab = rawLab ? applyEquivalence(rawLab, 'laboratorio', equivalences) : '';
        const rawCosto =
          typeof it.costoMeta === 'number' && it.costoMeta > 0 ? it.costoMeta : null;
        const unitMode: 'caja' | 'unidad' = it.unitMode === 'unidad' ? 'unidad' : 'caja';
        const unid =
          unitMode === 'unidad' && typeof it.unidadesPorEnvase === 'number' && it.unidadesPorEnvase > 0
            ? it.unidadesPorEnvase
            : 1;

        return {
          localId: `ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          r: (it.r || String(idx + 1)).trim(),
          codigo: code || match?.codigo || '',
          detalle: det || match?.detalle || '',
          monodroga: (it.monodroga || match?.monodroga || '').trim(),
          lista: match?.lista || '',
          laboratorio: normLab,
          laboratorioOriginal: rawLab,
          unitMode,
          cEnv:
            typeof it.cEnv === 'number' && it.cEnv > 0
              ? String(it.cEnv).replace('.', ',')
              : '1',
          unidadesPorEnvase: String(unid).replace('.', ','),
          costoMeta: rawCosto !== null ? String(rawCosto).replace('.', ',') : '',
          pcioVenta:
            typeof it.pcioVenta === 'number' && it.pcioVenta > 0
              ? String(it.pcioVenta).replace('.', ',')
              : '',
          ganador: (it.ganador || '').trim().toUpperCase(),
          lab1: resolveLab1(it.lab1, equivalences),
          pcio1:
            typeof it.pcio1 === 'number' && it.pcio1 > 0
              ? String(it.pcio1).replace('.', ',')
              : '',
          fromCotizador: Boolean(match),
        };
      });

      if (extracted.length === 0) {
        setError('La IA no detectó renglones en el archivo. Podés probar otro archivo o usar "Carga Manual".');
      }
      setRows(extracted);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo con IA. Verificá la conexión e intentá nuevamente.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const updateRow = (localId: string, patch: Partial<AiDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
  };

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

  const handleSelectProduct = (localId: string, prod: CotizadorRecord) => {
    const rawLab = prod.laboratorioOriginal || prod.laboratorio || '';
    const normLab = applyEquivalence(rawLab, 'laboratorio', equivalences);
    updateRow(localId, {
      codigo: prod.codigo,
      detalle: prod.detalle,
      lista: prod.lista,
      monodroga: prod.monodroga,
      laboratorio: normLab,
      laboratorioOriginal: rawLab,
      fromCotizador: true,
    });
    setOpenProd(null);
  };

  const handleSave = (forceSkipDuplicates = false) => {
    setError(null);
    if (!fApertura || !nombreCliente.trim() || !proceso.trim()) {
      setError('Completá F APERTURA, NOMBRE_CLIENTE y PROCESO antes de guardar.');
      return;
    }
    const nonEmpty = rows.filter((r) => r.detalle.trim().length > 0);
    if (nonEmpty.length === 0) {
      setError('No hay renglones válidos para guardar.');
      return;
    }
    for (const r of nonEmpty) {
      if (r.unitMode === 'unidad') {
        const u = parseNumAR(r.unidadesPorEnvase);
        if (u === null || u <= 0) {
          setError(`Renglón ${r.r}: indicá "Unidades por envase" mayor a 0.`);
          return;
        }
      }
    }

    const dupTotalNow = rowDupFlags.filter((f) => f.dupExisting || f.dupBatch).length;
    if (!forceSkipDuplicates && (existingProcessInfo !== null || dupTotalNow > 0)) {
      setDupConfirmOpen(true);
      return;
    }

    const clienteTrim = nombreCliente.trim();
    const clienteNorm = applyEquivalence(clienteTrim, 'cliente', equivalences);
    const procesoTrim = proceso.trim();
    const [anioStr, mesStr] = fApertura.split('-');
    const anio = Number(anioStr) || new Date().getFullYear();
    const mes = Number(mesStr) || new Date().getMonth() + 1;

    const seenR = new Set<string>();
    const seenDet = new Set<string>();
    const validRecords: Omit<TenderRecord, 'id' | 'cargaId' | 'source' | 'filaExcel'>[] = [];
    let duplicadosOmitidos = 0;

    for (const row of nonEmpty) {
      const m = computeRow(row);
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

      validRecords.push({
        fApertura,
        nombreCliente: clienteNorm,
        nombreClienteOriginal: clienteTrim,
        proceso: procesoTrim,
        r: row.r.trim(),
        cEnv: m.cEnvNum,
        cUnit: m.cantUnidad,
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
        lab1: resolveLab1(lab1Raw, equivalences),
        lab1Original: lab1Raw,
        pcio1: m.pcio1Num,
        anio,
        mes,
      });
    }

    if (validRecords.length === 0) {
      setDupConfirmOpen(false);
      setError(
        'Todos los renglones ya existen en este proceso. Corregí el nombre del PROCESO o modificá los renglones duplicados.'
      );
      return;
    }

    onSave({
      nombreArchivo: fileName || 'archivo_ia',
      proceso: procesoTrim,
      records: validRecords,
      duplicadosOmitidos,
    });
    handleClose();
  };

  if (!isOpen) return null;

  const dupCount = rowDupFlags.filter((f) => f.dupExisting || f.dupBatch).length;
  const nonEmptyNewCount = rows.filter(
    (row, idx) =>
      row.detalle.trim().length > 0 &&
      !rowDupFlags[idx]?.dupExisting &&
      !rowDupFlags[idx]?.dupBatch
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162C56]/60 p-3 sm:p-4 print-screen-only"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-upload-title"
    >
      <div className="relative bg-white border border-[#D8E2EC] rounded-lg w-[95vw] sm:w-full max-w-[1280px] max-h-[90vh] sm:max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-3 sm:py-3.5 bg-[#0070B8] text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 text-[#82C31A] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="ai-upload-title" className="text-base font-bold leading-tight truncate">
                Subir Comparativa (IA)
              </h2>
              <p className="text-[11px] text-white/85 truncate">
                Extracción asistida para {DATA_SOURCE_LABELS.compartida} · Vista previa 100% editable antes de guardar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar ventana"
            className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-md cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-2.5 sm:p-5 overflow-y-auto space-y-3 sm:space-y-4 flex-1 bg-[#F8FAFC]">
          {/* Dropzone */}
          <div className="bg-white border border-dashed border-[#0070B8]/50 rounded-lg p-3.5 sm:p-5 text-center">
            <FileSpreadsheet className="w-8 h-8 text-[#0070B8] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#162C56]">
              Subí un PDF, imagen (PNG/JPG/WEBP), Excel (.xlsx/.xls) o CSV de comparativa
            </p>
            <p className="text-xs text-[#566885] mt-1">
              Destino fijo: <strong>{DATA_SOURCE_LABELS.compartida}</strong> · Filtra únicamente los
              renglones cotizados por <strong>META</strong>, unificando precios a{' '}
              <strong>Unitario</strong> o <strong>Caja entera</strong> · Conserva{' '}
              <strong>LAB 1</strong> literal como oferente y <strong>N/A</strong> solo para sin info.
            </p>
            <div className="mt-3.5 flex items-center justify-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#0070B8] hover:bg-[#0B4F8A] text-white text-xs font-bold rounded-md cursor-pointer transition-colors">
                {analyzing ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{analyzing ? 'Analizando con IA...' : fileName ? 'Elegir otro archivo' : 'Elegir archivo'}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.txt"
                  onChange={handleFileChange}
                  disabled={analyzing}
                  className="sr-only"
                />
              </label>
              {fileName && !analyzing && (
                <span className="text-xs font-mono text-[#162C56] bg-[#EEF4F9] px-2.5 py-1 rounded">
                  {fileName}
                </span>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#991B1B]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {rows.length > 0 && (
            <>
              {/* Process header */}
              <div className="bg-white border border-[#D8E2EC] rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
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
                    onChange={(e) => setFApertura(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs font-mono text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                  />
                </div>
                <div className="lg:col-span-5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                    NOMBRE_CLIENTE
                  </label>
                  <input
                    type="text"
                    list="ai-clientes-list"
                    value={nombreCliente}
                    onChange={(e) => setNombreCliente(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
                  />
                  <datalist id="ai-clientes-list">
                    {existingClientes.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div className="lg:col-span-3">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1">
                    PROCESO
                  </label>
                  <input
                    type="text"
                    value={proceso}
                    onChange={(e) => setProceso(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs font-mono font-semibold text-[#162C56] border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#0070B8]"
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
                      {existingProcessInfo.count}{' '}
                      {existingProcessInfo.count === 1 ? 'renglón cargado' : 'renglones cargados'} el{' '}
                      {existingProcessInfo.fechaDisplay}
                      {existingProcessInfo.clientes.length > 0
                        ? ` · Cliente: ${existingProcessInfo.clientes.join(', ')}`
                        : ''}
                      ).
                    </div>
                    <div className="text-[11px] text-[#7F1D1D]">
                      {dupCount > 0
                        ? `Se marcaron ${dupCount} renglón(es) como "Duplicado en este proceso". Al guardar podrás omitir los duplicados o revisar/editar antes de confirmar.`
                        : 'Verificá si corresponde agregar nuevos renglones a este mismo proceso o corregir el código de PROCESO.'}
                    </div>
                  </div>
                </div>
              )}

              {/* Editable Preview Rows */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#162C56]">
                    Vista previa editable ({rows.length} renglones detectados)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) => [
                        ...prev,
                        {
                          localId: `ai-add-${Date.now()}`,
                          r: String(prev.length + 1),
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
                          lab1: 'N/A',
                          pcio1: '',
                          fromCotizador: false,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0070B8] bg-[#E6F2FA] hover:bg-[#D5E9F7] rounded cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Agregar renglón</span>
                  </button>
                </div>

                {rows.map((row, idx) => {
                  const m = computeRow(row);
                  const df = rowDupFlags[idx];
                  const isDup = df?.dupExisting || df?.dupBatch;
                  return (
                    <div
                      key={row.localId}
                      className={`bg-white border rounded-lg p-3 space-y-2.5 ${
                        isDup
                          ? 'border-[#DC2626]/60 bg-[#FEF2F2]/60'
                          : m.esGanadoMeta
                          ? 'border-[#82C31A] bg-[#F6FBEC]/40'
                          : 'border-[#D8E2EC]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E8EEF5]">
                        <div className="flex items-center gap-2 text-[11px] flex-wrap">
                          <span className="font-mono font-bold text-[#162C56] bg-[#E8EEF5] px-2 py-0.5 rounded">
                            #{idx + 1}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                              row.unitMode === 'unidad'
                                ? 'bg-[#E6F2FA] text-[#0070B8]'
                                : 'bg-[#EEF2F6] text-[#162C56]'
                            }`}
                          >
                            {row.unitMode === 'unidad' ? 'Unitario' : 'Caja entera'}
                          </span>
                          {m.esGanadoMeta && (
                            <span className="px-2 py-0.5 rounded bg-[#82C31A] text-[#162C56] text-[10px] font-bold uppercase">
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
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEE2E2] text-[#991B1B] border border-[#FCA5A5] font-bold text-[10px]"
                              title={df.reason || undefined}
                            >
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              Duplicado en este proceso{df.reason ? ` (${df.reason})` : ''}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setRows((prev) => [
                                ...prev.slice(0, idx + 1),
                                { ...row, localId: `ai-dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
                                ...prev.slice(idx + 1),
                              ])
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#162C56] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded cursor-pointer"
                          >
                            <Copy className="w-3 h-3" aria-hidden="true" />
                            <span>Duplicar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRows((prev) => prev.filter((x) => x.localId !== row.localId))}
                            className="p-1 text-[#566885] hover:text-[#D9383A] rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">R</label>
                          <input
                            type="text"
                            value={row.r}
                            onChange={(e) => updateRow(row.localId, { r: e.target.value })}
                            className="w-full h-8 px-2 text-xs font-mono border border-[#CBD5E1] rounded"
                          />
                        </div>
                        <div className="sm:col-span-2 relative">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">CODIGO</label>
                          <input
                            type="text"
                            value={row.codigo}
                            onFocus={() => setOpenProd({ rowId: row.localId, field: 'codigo' })}
                            onBlur={() => setTimeout(() => setOpenProd(null), 160)}
                            onChange={(e) => {
                              updateRow(row.localId, { codigo: e.target.value, fromCotizador: false });
                              setOpenProd({ rowId: row.localId, field: 'codigo' });
                            }}
                            placeholder="Buscar código..."
                            className="w-full h-8 px-2 text-xs font-mono border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                          />
                          {openProd?.rowId === row.localId &&
                            openProd.field === 'codigo' &&
                            findCotizadorMatches(row.codigo).length > 0 && (
                              <div className="absolute left-0 min-w-[320px] top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-56 overflow-y-auto py-1">
                                {findCotizadorMatches(row.codigo).map((prod) => (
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
                        <div className="sm:col-span-4 relative">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">
                            DETALLE (buscar en COTIZADOR)
                          </label>
                          <input
                            type="text"
                            value={row.detalle}
                            onFocus={() => setOpenProd({ rowId: row.localId, field: 'detalle' })}
                            onBlur={() => setTimeout(() => setOpenProd(null), 160)}
                            onChange={(e) => {
                              updateRow(row.localId, { detalle: e.target.value, fromCotizador: false });
                              setOpenProd({ rowId: row.localId, field: 'detalle' });
                            }}
                            placeholder="Buscar por marca, código o monodroga..."
                            className="w-full h-8 px-2 text-xs border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0070B8]"
                          />
                          {openProd?.rowId === row.localId &&
                            openProd.field === 'detalle' &&
                            findCotizadorMatches(row.detalle).length > 0 && (
                              <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#CBD5E1] rounded-md shadow-lg max-h-56 overflow-y-auto py-1">
                                {findCotizadorMatches(row.detalle).map((prod) => (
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
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">MONODROGA</label>
                          <input
                            type="text"
                            value={row.monodroga}
                            onChange={(e) => updateRow(row.localId, { monodroga: e.target.value })}
                            className="w-full h-8 px-2 text-xs border border-[#CBD5E1] rounded"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">LABORATORIO</label>
                          <select
                            value={row.laboratorio}
                            onChange={(e) =>
                              updateRow(row.localId, {
                                laboratorio: e.target.value,
                                laboratorioOriginal: e.target.value,
                              })
                            }
                            className="w-full h-8 px-2 text-xs bg-white border border-[#CBD5E1] rounded"
                          >
                            <option value="">Seleccionar...</option>
                            {row.laboratorio && !labOptions.includes(row.laboratorio) && (
                              <option value={row.laboratorio}>{row.laboratorio}</option>
                            )}
                            {labOptions.map((l) => (
                              <option key={l} value={l}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">
                            Unidad de cálculo y comparación
                          </label>
                          <div className="inline-flex w-full rounded border border-[#CBD5E1] bg-[#F1F5F9] p-0.5">
                            <button
                              type="button"
                              onClick={() => updateRow(row.localId, { unitMode: 'caja' })}
                              className={`flex-1 py-1 text-[10px] font-bold rounded cursor-pointer ${
                                row.unitMode === 'caja' ? 'bg-[#162C56] text-white' : 'text-[#566885]'
                              }`}
                            >
                              Caja entera
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRow(row.localId, { unitMode: 'unidad' })}
                              className={`flex-1 py-1 text-[10px] font-bold rounded cursor-pointer ${
                                row.unitMode === 'unidad' ? 'bg-[#0070B8] text-white' : 'text-[#566885]'
                              }`}
                            >
                              Dividir por unidad (C.UNIT)
                            </button>
                          </div>
                        </div>

                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">C. ENV</label>
                          <input
                            type="text"
                            value={row.cEnv}
                            onChange={(e) => updateRow(row.localId, { cEnv: e.target.value })}
                            className="w-full h-8 px-2 text-xs font-mono text-right border border-[#CBD5E1] rounded"
                          />
                        </div>

                        {row.unitMode === 'unidad' && (
                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-bold text-[#0070B8] mb-0.5 truncate">
                              Unid./env.
                            </label>
                            <input
                              type="text"
                              value={row.unidadesPorEnvase}
                              onChange={(e) => updateRow(row.localId, { unidadesPorEnvase: e.target.value })}
                              className="w-full h-8 px-2 text-xs font-mono text-right border border-[#0070B8] bg-[#F0F7FC] rounded"
                            />
                          </div>
                        )}

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">
                            Costo META {row.unitMode === 'unidad' ? '(caja)' : ''}
                          </label>
                          <input
                            type="text"
                            value={row.costoMeta}
                            onChange={(e) => updateRow(row.localId, { costoMeta: e.target.value })}
                            className="w-full h-8 px-2 text-xs font-mono text-right border border-[#CBD5E1] rounded"
                          />
                          {row.unitMode === 'unidad' && m.costoEfectivo !== null && (
                            <div className="text-[10px] text-[#0070B8] font-medium mt-0.5 tabular-nums">
                              Equivale a {formatCurrencyARS(m.costoEfectivo)} por unidad
                            </div>
                          )}
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">
                            Pcio VENTA {row.unitMode === 'unidad' ? '(x unid.)' : '(x caja)'}
                          </label>
                          <input
                            type="text"
                            value={row.pcioVenta}
                            onChange={(e) => updateRow(row.localId, { pcioVenta: e.target.value })}
                            className="w-full h-8 px-2 text-xs font-mono text-right border border-[#CBD5E1] rounded"
                          />
                        </div>

                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">GANADOR</label>
                          <input
                            type="text"
                            list="ai-ganadores-list"
                            value={row.ganador}
                            onChange={(e) => updateRow(row.localId, { ganador: e.target.value })}
                            className="w-full h-8 px-2 text-xs border border-[#CBD5E1] rounded"
                          />
                          <datalist id="ai-ganadores-list">
                            {ganadorList.map((g) => (
                              <option key={g} value={g} />
                            ))}
                          </datalist>
                        </div>

                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">LAB 1</label>
                          <input
                            type="text"
                            value={row.lab1}
                            onChange={(e) => updateRow(row.localId, { lab1: e.target.value })}
                            className="w-full h-8 px-2 text-xs border border-[#CBD5E1] rounded"
                          />
                        </div>

                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-bold text-[#566885] mb-0.5">PCIO 1</label>
                          <input
                            type="text"
                            value={row.pcio1}
                            onChange={(e) => updateRow(row.localId, { pcio1: e.target.value })}
                            className="w-full h-8 px-2 text-xs font-mono text-right border border-[#CBD5E1] rounded"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 pt-1.5 border-t border-[#E8EEF5] text-[11px] text-[#566885]">
                        <span>
                          C TOTAL:{' '}
                          <strong className="font-mono text-[#162C56] tabular-nums">
                            {m.cTotal !== null ? formatCurrencyARS(m.cTotal) : '—'}
                          </strong>
                        </span>
                        <span>
                          Precio Total:{' '}
                          <strong className="font-mono text-[#162C56] tabular-nums">
                            {m.precioTotal !== null ? formatCurrencyARS(m.precioTotal) : '—'}
                          </strong>
                        </span>
                        <span>
                          R[%]:{' '}
                          <strong
                            className={`font-mono px-1.5 py-0.5 rounded tabular-nums ${
                              m.esGanadoMeta
                                ? 'bg-[#82C31A] text-[#162C56] font-bold'
                                : 'bg-[#E8EEF5] text-[#162C56]'
                            }`}
                          >
                            {m.rPct !== null ? formatPercentAR(m.rPct) : '—'}
                          </strong>
                        </span>
                        {m.difVs1 !== null && (
                          <span>
                            Dif. vs 1°:{' '}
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
                        {row.lista && (
                          <span className="ml-auto text-[10px] font-mono text-[#566885]">
                            LISTA: {row.lista}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 sm:px-5 py-3 sm:py-3.5 bg-white border-t border-[#D8E2EC] flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="text-[11px] text-[#566885] space-y-0.5">
            <div>{COSTO_ESTIMATIVO_NOTA}</div>
            <div>
              Trazabilidad: se registrará con <strong className="text-[#162C56]">{userEmail}</strong>{' '}
              y fecha/hora exacta en <strong>{DATA_SOURCE_LABELS.compartida}</strong>.
              {dupCount > 0 && (
                <span className="text-[#92400E] font-semibold ml-1.5">
                  · {dupCount} duplicado(s) exacto(s) se omitirán al guardar.
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-[#162C56] bg-white border border-[#CBD5E1] hover:bg-[#F0F4F8] rounded-md cursor-pointer text-center"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={rows.length === 0 || analyzing}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#162C56] hover:bg-[#0070B8] disabled:opacity-50 rounded-md cursor-pointer"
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
                  <strong className="font-mono text-[#991B1B]">{dupCount}</strong>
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
                  onClick={handleClose}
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
                  onClick={() => handleSave(true)}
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
