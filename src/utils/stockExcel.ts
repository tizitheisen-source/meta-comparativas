import * as XLSX from 'xlsx';
import {
  CotizadorRecord,
  EnrichedTenderRecord,
  EquivalenceRule,
  ListaPrecioRecord,
  ListaPreciosDatabaseState,
  ListaPrecioSheetSummary,
  OsfaRecord,
  ResumenSaldoRecord,
} from '../types';
import {
  applyEquivalence,
  cleanLaboratoryName,
  normalizeMonodrogaKey,
  normalizeTextKey,
} from './calculations';
import { formatCurrencyARS, formatDateAR, formatPercentAR } from './format';

const EXCEL_ERRORS = new Set([
  '#N/A',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#ERROR!',
  '#NULL!',
  'N/A',
  'NA',
]);

function cleanCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim().replace(/\s+/g, ' ');
  if (EXCEL_ERRORS.has(str.toUpperCase())) return '';
  return str;
}

function normalizeHeader(val: unknown): string {
  return cleanCell(val)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[._/\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCodeKey(val: unknown): string {
  const s = cleanCell(val).toUpperCase().replace(/\s+/g, '');
  // Strip leading zeros only if purely numeric and > 0
  if (/^\d+$/.test(s)) {
    return s.replace(/^0+(?=\d)/, '');
  }
  return s;
}

export function normalizeDetailForCompare(val: unknown): string {
  return cleanCell(val)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detailsMatch(a: string, b: string): boolean {
  const na = normalizeDetailForCompare(a);
  const nb = normalizeDetailForCompare(b);
  if (!na || !nb) return true;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;

  // Token overlap (Jaccard / containment) to avoid false positives from minor abbreviations
  const tokensA = new Set(na.split(' ').filter((t) => t.length >= 2));
  const tokensB = new Set(nb.split(' ').filter((t) => t.length >= 2));
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  let shared = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) shared++;
  }
  const minSize = Math.min(tokensA.size, tokensB.size);
  return shared / minSize >= 0.7;
}

function parseExcelNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  let str = String(val).trim();
  if (!str || EXCEL_ERRORS.has(str.toUpperCase())) return null;
  str = str.replace(/\$/g, '').replace(/\s+/g, '');
  const lastComma = str.lastIndexOf(',');
  const lastDot = str.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    str = lastComma > lastDot ? str.replace(/\./g, '').replace(',', '.') : str.replace(/,/g, '');
  } else if (lastComma > -1) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > -1) {
    const parts = str.split('.');
    if (parts.length > 2) str = str.replace(/\./g, '');
  }
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function parseExcelDateISO(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number' && val > 1000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = cleanCell(val);
  if (!str) return '';
  const dmy4 = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmy4) {
    return `${dmy4[3]}-${dmy4[2].padStart(2, '0')}-${dmy4[1].padStart(2, '0')}`;
  }
  const dmy2 = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/.exec(str);
  if (dmy2) {
    const yy = Number(dmy2[3]);
    const yyyy = yy >= 70 ? 1900 + yy : 2000 + yy;
    return `${yyyy}-${dmy2[2].padStart(2, '0')}-${dmy2[1].padStart(2, '0')}`;
  }
  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(str);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return '';
}

function normalizePeriodoFromSheet(
  sheetName: string,
  fallbackDateIso: string
): { periodo: string; anio: number; mes: number } | null {
  const cleaned = sheetName.trim().toUpperCase().replace(/[._/\s]+/g, '-');

  const mmYy = /^(\d{1,2})-(\d{2})$/.exec(cleaned);
  if (mmYy) {
    const mes = Number(mmYy[1]);
    const yy = Number(mmYy[2]);
    if (mes >= 1 && mes <= 12) {
      const anio = yy >= 70 ? 1900 + yy : 2000 + yy;
      return {
        periodo: `${String(mes).padStart(2, '0')}-${String(yy).padStart(2, '0')}`,
        anio,
        mes,
      };
    }
  }

  const mmYyyy = /^(\d{1,2})-(\d{4})$/.exec(cleaned);
  if (mmYyyy) {
    const mes = Number(mmYyyy[1]);
    const anio = Number(mmYyyy[2]);
    if (mes >= 1 && mes <= 12 && anio >= 2000) {
      return {
        periodo: `${String(mes).padStart(2, '0')}-${String(anio % 100).padStart(2, '0')}`,
        anio,
        mes,
      };
    }
  }

  const yyyyMm = /^(\d{4})-(\d{1,2})$/.exec(cleaned);
  if (yyyyMm) {
    const anio = Number(yyyyMm[1]);
    const mes = Number(yyyyMm[2]);
    if (mes >= 1 && mes <= 12 && anio >= 2000) {
      return {
        periodo: `${String(mes).padStart(2, '0')}-${String(anio % 100).padStart(2, '0')}`,
        anio,
        mes,
      };
    }
  }

  const monthMap: Record<string, number> = {
    ENE: 1, ENERO: 1,
    FEB: 2, FEBRERO: 2,
    MAR: 3, MARZO: 3,
    ABR: 4, ABRIL: 4,
    MAY: 5, MAYO: 5,
    JUN: 6, JUNIO: 6,
    JUL: 7, JULIO: 7,
    AGO: 8, AGOSTO: 8,
    SEP: 9, SEPT: 9, SEPTIEMBRE: 9,
    OCT: 10, OCTUBRE: 10,
    NOV: 11, NOVIEMBRE: 11,
    DIC: 12, DICIEMBRE: 12,
  };
  const named = /^([A-Z]+)-(\d{2,4})$/.exec(cleaned);
  if (named && monthMap[named[1]]) {
    const mes = monthMap[named[1]];
    const yr = Number(named[2]);
    const anio = yr < 100 ? 2000 + yr : yr;
    return {
      periodo: `${String(mes).padStart(2, '0')}-${String(anio % 100).padStart(2, '0')}`,
      anio,
      mes,
    };
  }

  const dateMatch = /^(\d{4})-(\d{2})-\d{2}$/.exec(fallbackDateIso);
  if (dateMatch) {
    const anio = Number(dateMatch[1]);
    const mes = Number(dateMatch[2]);
    if (mes >= 1 && mes <= 12) {
      return {
        periodo: `${String(mes).padStart(2, '0')}-${String(anio % 100).padStart(2, '0')}`,
        anio,
        mes,
      };
    }
  }
  return null;
}

function periodoFromIso(iso: string): string {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(iso);
  if (!m) return '';
  return `${m[2]}-${m[1].slice(2)}`;
}

function normalizeListaVersion(val: unknown): string {
  const raw = cleanCell(val).toUpperCase().replace(/\s+/g, '');
  if (!raw) return '';
  return raw;
}

/**
 * Unifies known deposit name typos (e.g. LICIIT.ESPEC -> LICIT.ESPECI).
 */
export function normalizeDepositoName(raw: string): string {
  const base = cleanCell(raw).toUpperCase().replace(/\s+/g, ' ');
  if (!base) return 'SIN DEPÓSITO';
  // Match variants like LICIIT.ESPEC, LICIT.ESPEC, LICIT ESPEC, LICIT.ESPECI, LICIT.ESPECIAL, etc.
  if (/^LICI+T[\s.]*ESPEC[A-Z]*$/.test(base)) {
    return 'LICIT.ESPECI';
  }
  if (/^LICI+T[\s.]*GRAL|^LICI+T[\s.]*GEN/.test(base)) {
    return 'LICIT.GRAL';
  }
  return base.replace(/\s*\.\s*/g, '.');
}

function findHeaderRow(
  rows: unknown[][],
  matchers: Record<string, (h: string) => boolean>,
  requiredGroups: string[],
  maxScan = 25
): { headerRowIdx: number; colMap: Record<string, number> } | null {
  let bestIdx = -1;
  let bestMap: Record<string, number> = {};
  let bestScore = 0;

  const limit = Math.min(rows.length, maxScan);
  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const colMap: Record<string, number> = {};
    for (let c = 0; c < row.length; c++) {
      const h = normalizeHeader(row[c]);
      if (!h) continue;
      for (const [key, fn] of Object.entries(matchers)) {
        if (colMap[key] !== undefined) continue;
        if (fn(h)) {
          colMap[key] = c;
          break;
        }
      }
    }
    const score = Object.keys(colMap).length;
    const hasRequired = requiredGroups.every((g) => colMap[g] !== undefined);
    if (hasRequired && score > bestScore) {
      bestScore = score;
      bestIdx = i;
      bestMap = colMap;
    }
  }

  if (bestIdx === -1) return null;
  return { headerRowIdx: bestIdx, colMap: bestMap };
}

export interface ListaPreciosParsePreview {
  nombreArchivo: string;
  cargaId: string;
  records: ListaPrecioRecord[];
  sheets: ListaPrecioSheetSummary[];
  hojasVaciasOmitidas: string[];
  advertencias: string[];
  laboratoriosUnicos: number;
}

const LISTA_PRECIOS_MATCHERS: Record<string, (h: string) => boolean> = {
  codigo: (h) =>
    h === 'CODIGO' ||
    h === 'COD' ||
    h === 'COD ART' ||
    h === 'COD PRODUCTO' ||
    h === 'COD PROD' ||
    h === 'ARTICULO' ||
    h === 'ID ARTICULO',
  detalle: (h) =>
    h === 'DETALLE' ||
    h === 'DESCRIPCION' ||
    h === 'PRODUCTO' ||
    h === 'MARCA' ||
    h === 'ARTICULO DESC' ||
    h === 'NOMBRE',
  monodroga: (h) =>
    h === 'MONODROGA' ||
    h === 'DROGA' ||
    h === 'PRINCIPIO ACTIVO' ||
    h === 'GENERICO',
  laboratorio: (h) =>
    h === 'LABORATORIO' ||
    h === 'LABORATORI' ||
    h === 'LAB' ||
    h.startsWith('LABORATORI'),
  listaVersion: (h) =>
    h === 'L VR' ||
    h === 'LVR' ||
    h === 'VERSION' ||
    h === 'LISTA VER' ||
    h === 'L VER' ||
    h === 'VER' ||
    h === 'LISTA' ||
    h === 'LISTA VERSION',
  desde: (h) =>
    h === 'DESDE' ||
    h === 'F DESDE' ||
    h === 'FECHA DESDE' ||
    h === 'VIGENCIA DESDE' ||
    h === 'VIG DESDE',
  hasta: (h) =>
    h === 'HASTA' ||
    h === 'F HASTA' ||
    h === 'FECHA HASTA' ||
    h === 'VIGENCIA HASTA' ||
    h === 'VIG HASTA',
  costo: (h) =>
    h === 'COSTO' ||
    h === 'COSTO UNIT' ||
    h === 'COSTO UNITARIO' ||
    h === 'P COSTO' ||
    h === 'PRECIO COSTO' ||
    h === 'COSTO META' ||
    h === 'COSTO NETO' ||
    h === 'NETO' ||
    h === 'P NETO',
  precioLista: (h) =>
    h === 'PRECIO LISTA' ||
    h === 'P LISTA' ||
    h === 'PRECIO' ||
    h === 'PVP' ||
    h === 'PRECIO PUBLICO' ||
    h === 'LISTA $' ||
    h === 'IMP LISTA',
};

export async function parseListaPreciosExcel(
  file: File,
  userEmail: string,
  equivalences: EquivalenceRule[]
): Promise<ListaPreciosParsePreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const nowIso = new Date().toISOString();
  const stamp = nowIso.replace(/[-:TZ.]/g, '').slice(0, 14);
  const cargaId = `LP-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const records: ListaPrecioRecord[] = [];
  const sheets: ListaPrecioSheetSummary[] = [];
  const hojasVaciasOmitidas: string[] = [];
  const advertencias: string[] = [];
  const labSet = new Set<string>();

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) {
      hojasVaciasOmitidas.push(sheetName);
      continue;
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (!rows || rows.length === 0) {
      hojasVaciasOmitidas.push(sheetName);
      continue;
    }

    const headerInfo = findHeaderRow(rows, LISTA_PRECIOS_MATCHERS, ['detalle'], 30) ??
      findHeaderRow(rows, LISTA_PRECIOS_MATCHERS, ['codigo'], 30);

    if (!headerInfo) {
      // Check if sheet actually has non-empty cells
      const hasAnyData = rows.some((r) => Array.isArray(r) && r.some((c) => cleanCell(c) !== ''));
      if (!hasAnyData) {
        hojasVaciasOmitidas.push(sheetName);
      } else {
        advertencias.push(`Hoja "${sheetName}" omitida: no se detectaron encabezados compatibles.`);
      }
      continue;
    }

    const { headerRowIdx, colMap } = headerInfo;
    const sheetRecords: ListaPrecioRecord[] = [];
    let minDesde = '';
    let maxHasta = '';

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;

      const codigo = colMap.codigo !== undefined ? cleanCell(row[colMap.codigo]).toUpperCase() : '';
      const detalle = colMap.detalle !== undefined ? cleanCell(row[colMap.detalle]) : '';
      const monodroga =
        colMap.monodroga !== undefined ? cleanCell(row[colMap.monodroga]).toUpperCase() : '';
      const labOriginal =
        colMap.laboratorio !== undefined ? cleanCell(row[colMap.laboratorio]) : '';
      const listaVersion =
        colMap.listaVersion !== undefined ? normalizeListaVersion(row[colMap.listaVersion]) : '';
      const desde = colMap.desde !== undefined ? parseExcelDateISO(row[colMap.desde]) : '';
      const hasta = colMap.hasta !== undefined ? parseExcelDateISO(row[colMap.hasta]) : '';
      const costo = colMap.costo !== undefined ? parseExcelNumber(row[colMap.costo]) : null;
      const precioLista =
        colMap.precioLista !== undefined ? parseExcelNumber(row[colMap.precioLista]) : null;

      // Ignore empty rows or stray headers
      if (!codigo && !detalle) continue;
      if (costo === null && precioLista === null && !codigo) continue;

      const labNormRaw = labOriginal
        ? applyEquivalence(cleanLaboratoryName(labOriginal), 'laboratorio', equivalences)
        : '';
      const labNorm = labNormRaw || cleanLaboratoryName(labOriginal);
      if (labNorm) labSet.add(labNorm);

      const perInfo =
        normalizePeriodoFromSheet(sheetName, desde || hasta) ??
        normalizePeriodoFromSheet('', desde || hasta) ?? {
          periodo: sheetName.trim().toUpperCase().slice(0, 7) || 'S/F',
          anio: 0,
          mes: 0,
        };

      if (desde && (!minDesde || desde < minDesde)) minDesde = desde;
      if (hasta && (!maxHasta || hasta > maxHasta)) maxHasta = hasta;

      sheetRecords.push({
        id: `${cargaId}-${sheetName}-${r}`,
        cargaId,
        periodo: perInfo.periodo,
        anio: perInfo.anio,
        mes: perInfo.mes,
        desde,
        hasta,
        listaVersion,
        codigo,
        detalle,
        monodroga,
        laboratorio: labNorm,
        laboratorioOriginal: labOriginal,
        costo: costo !== null ? costo : precioLista,
        precioLista,
        hojaOrigen: sheetName,
        nombreArchivo: file.name,
        fechaCarga: nowIso,
        usuario: userEmail,
      });
    }

    if (sheetRecords.length === 0) {
      hojasVaciasOmitidas.push(sheetName);
      continue;
    }

    const first = sheetRecords[0];
    sheets.push({
      periodo: first.periodo,
      anio: first.anio,
      mes: first.mes,
      hojaOrigen: sheetName,
      nombreArchivo: file.name,
      filas: sheetRecords.length,
      desde: minDesde,
      hasta: maxHasta,
      fechaCarga: nowIso,
      usuario: userEmail,
      cargaId,
    });
    records.push(...sheetRecords);
  }

  return {
    nombreArchivo: file.name,
    cargaId,
    records,
    sheets,
    hojasVaciasOmitidas,
    advertencias,
    laboratoriosUnicos: labSet.size,
  };
}

/**
 * Merges newly uploaded monthly price sheets into existing state without deleting unrelated months.
 * Re-uploading the same MM-AA period updates only that period cleanly.
 */
export function mergeListaPreciosState(
  current: ListaPreciosDatabaseState,
  previews: ListaPreciosParsePreview[],
  userEmail: string
): ListaPreciosDatabaseState {
  const incomingPeriodos = new Set<string>();
  const newRecords: ListaPrecioRecord[] = [];
  const newSheets: ListaPrecioSheetSummary[] = [];

  for (const p of previews) {
    for (const s of p.sheets) incomingPeriodos.add(s.periodo);
    newRecords.push(...p.records);
    newSheets.push(...p.sheets);
  }

  const keptRecords = current.records.filter((r) => !incomingPeriodos.has(r.periodo));
  const keptSheets = current.sheets.filter((s) => !incomingPeriodos.has(s.periodo));

  const mergedSheets = [...keptSheets, ...newSheets].sort((a, b) => {
    if (a.anio !== b.anio) return b.anio - a.anio;
    if (a.mes !== b.mes) return b.mes - a.mes;
    return a.periodo.localeCompare(b.periodo);
  });

  return {
    records: [...keptRecords, ...newRecords],
    sheets: mergedSheets,
    ultimaActualizacion: new Date().toISOString(),
    usuario: userEmail,
  };
}

export interface ResumenSaldosParsePreview {
  nombreArchivo: string;
  cargaId: string;
  hojaLeida: string;
  hasHojaPrecios: boolean;
  records: ResumenSaldoRecord[];
  depositosNormalizados: number;
  advertencias: string[];
}

const SALDOS_MATCHERS: Record<string, (h: string) => boolean> = {
  deposito: (h) => h === 'DEPOSITO' || h === 'DEP' || h.startsWith('DEPOSITO'),
  rubro: (h) => h === 'RUBRO' || h === 'LINEA' || h === 'CATEGORIA',
  proveedor: (h) =>
    h === 'NOM PROV' ||
    h === 'NOM_PROV' ||
    h === 'PROVEEDOR' ||
    h === 'PROV' ||
    h.startsWith('NOM PROV') ||
    h.startsWith('PROVEEDOR'),
  codDto: (h) => h === 'CODDTO' || h === 'COD DTO' || h === 'CODDEP' || h === 'COD DEP',
  laboratorio: (h) =>
    h === 'LABORATORIO' || h === 'LABORATORI' || h === 'LAB' || h.startsWith('LABORATORI'),
  codigo: (h) =>
    h === 'CODIGO' || h === 'COD' || h === 'COD ART' || h === 'COD PROD' || h === 'ARTICULO',
  codBarra1: (h) =>
    h === 'COD BARRA1' ||
    h === 'COD BARRA 1' ||
    h === 'CODBARRA1' ||
    h === 'COD BARRA' ||
    h === 'EAN' ||
    h === 'BARRA',
  detalle: (h) =>
    h === 'DETALLE' || h === 'DESCRIPCION' || h === 'PRODUCTO' || h === 'ARTICULO DESC',
  monodroga: (h) => h === 'MONODROGA' || h === 'DROGA' || h === 'PRINCIPIO ACTIVO',
  lote: (h) => h === 'LOTE' || h === 'PARTIDA' || h === 'NRO LOTE',
  vto: (h) =>
    h === 'VTO' ||
    h === 'VENCIMIENTO' ||
    h === 'FECHA VTO' ||
    h === 'F VTO' ||
    h === 'FEC VTO' ||
    h === 'VENC',
  vtoRecep: (h) =>
    h === 'VTORECEP' || h === 'VTO RECEP' || h === 'VTO RECEPCION' || h === 'VENC RECEP',
  saldo: (h) =>
    h === 'SALDO' ||
    h === 'SALDO ' ||
    h === 'STOCK' ||
    h === 'CANTIDAD' ||
    h === 'CANT' ||
    h === 'UNIDADES' ||
    h.startsWith('SALDO'),
  fechaRece: (h) =>
    h === 'FECHA RECE' ||
    h === 'FECHA RECEP' ||
    h === 'FECHA RECEPCION' ||
    h === 'F RECEP' ||
    h === 'FEC RECEP' ||
    h.startsWith('FECHA REC'),
  listaRec: (h) =>
    h === 'LISTA REC' || h === 'LISTA_REC' || h === 'LISTAREC' || h.startsWith('LISTA REC'),
  listaVer: (h) =>
    h === 'LISTA VER' ||
    h === 'LISTA_VER' ||
    h === 'LISTAVER' ||
    h === 'L VR' ||
    h === 'LVR' ||
    h === 'VERSION' ||
    h === 'LISTA' ||
    h.startsWith('LISTA VER'),
  costo: (h) =>
    h === 'COSTO' ||
    h === 'P COSTO' ||
    h === 'PRECIO COSTO' ||
    h === 'COSTO UNIT' ||
    h === 'PRECIO',
};

export async function parseResumenSaldosExcel(
  file: File,
  equivalences: EquivalenceRule[]
): Promise<ResumenSaldosParsePreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const nowIso = new Date().toISOString();
  const stamp = nowIso.replace(/[-:TZ.]/g, '').slice(0, 14);
  const cargaId = `RS-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const advertencias: string[] = [];

  // Optional auxiliary PRECIOS sheet lookup by normalized CODIGO
  const preciosSheetName = workbook.SheetNames.find(
    (s) => s.trim().toUpperCase() === 'PRECIOS'
  );
  const hojaPreciosByCode = new Map<string, number>();
  if (preciosSheetName) {
    const pWs = workbook.Sheets[preciosSheetName];
    if (pWs) {
      const pRows = XLSX.utils.sheet_to_json<unknown[]>(pWs, { header: 1, defval: '' });
      const pHeader = findHeaderRow(pRows, LISTA_PRECIOS_MATCHERS, ['codigo'], 20);
      if (pHeader) {
        for (let r = pHeader.headerRowIdx + 1; r < pRows.length; r++) {
          const row = pRows[r];
          if (!Array.isArray(row)) continue;
          const code = normalizeCodeKey(
            pHeader.colMap.codigo !== undefined ? row[pHeader.colMap.codigo] : ''
          );
          const c =
            pHeader.colMap.costo !== undefined
              ? parseExcelNumber(row[pHeader.colMap.costo])
              : pHeader.colMap.precioLista !== undefined
              ? parseExcelNumber(row[pHeader.colMap.precioLista])
              : null;
          if (code && c !== null && c > 0) {
            hojaPreciosByCode.set(code, c);
          }
        }
      }
    }
  }

  // Strictly read raw "Hoja1" (ignoring the pivot table on the first tab)
  const targetSheetName = workbook.SheetNames.find(
    (s) => s.trim().toUpperCase() === 'HOJA1'
  );

  if (!targetSheetName || !workbook.Sheets[targetSheetName]) {
    throw new Error(
      `No se encontró la hoja obligatoria "Hoja1" (datos en crudo) en "${file.name}". Hojas detectadas: ${workbook.SheetNames.join(
        ', '
      )}.`
    );
  }

  const ws = workbook.Sheets[targetSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const headerInfo =
    findHeaderRow(rows, SALDOS_MATCHERS, ['detalle', 'saldo'], 25) ??
    findHeaderRow(rows, SALDOS_MATCHERS, ['codBarra1', 'detalle'], 25) ??
    findHeaderRow(rows, SALDOS_MATCHERS, ['detalle'], 25) ??
    findHeaderRow(rows, SALDOS_MATCHERS, ['codBarra1'], 25);

  if (!headerInfo) {
    throw new Error(
      `No se detectaron los encabezados esperados (COD_BARRA1, DETALLE, VTO, LOTE, SALDO_, DEPOSITO) en "${targetSheetName}".`
    );
  }

  const { headerRowIdx, colMap } = headerInfo;
  const records: ResumenSaldoRecord[] = [];
  let depositosNormalizados = 0;

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const codBarra1 =
      colMap.codBarra1 !== undefined ? cleanCell(row[colMap.codBarra1]).toUpperCase() : '';
    const rawCodigo =
      colMap.codigo !== undefined ? cleanCell(row[colMap.codigo]).toUpperCase() : '';
    const codigo = rawCodigo || codBarra1;
    const detalle = colMap.detalle !== undefined ? cleanCell(row[colMap.detalle]) : '';
    const saldoRaw = colMap.saldo !== undefined ? parseExcelNumber(row[colMap.saldo]) : null;
    const vto = colMap.vto !== undefined ? parseExcelDateISO(row[colMap.vto]) : '';

    // Skip empty or subtotal/footer rows
    if (!codBarra1 && !codigo && !detalle) continue;
    if (/^TOTAL\b/i.test(detalle) && !codBarra1 && !codigo && !vto) continue;
    const saldo = saldoRaw ?? 0;
    if (saldo <= 0) continue;

    const depositoOriginal =
      colMap.deposito !== undefined ? cleanCell(row[colMap.deposito]) : '';
    const deposito = normalizeDepositoName(depositoOriginal);
    if (depositoOriginal && deposito !== depositoOriginal.trim().toUpperCase()) {
      depositosNormalizados++;
    }

    const labOriginal =
      colMap.laboratorio !== undefined ? cleanCell(row[colMap.laboratorio]) : '';
    const labNormRaw = labOriginal
      ? applyEquivalence(cleanLaboratoryName(labOriginal), 'laboratorio', equivalences)
      : '';
    const laboratorio = labNormRaw || cleanLaboratoryName(labOriginal);

    const codeKey = normalizeCodeKey(codBarra1 || codigo);
    const costoInline = colMap.costo !== undefined ? parseExcelNumber(row[colMap.costo]) : null;
    const costoHojaPrecios =
      costoInline !== null && costoInline > 0
        ? costoInline
        : codeKey
        ? hojaPreciosByCode.get(codeKey) ?? null
        : null;

    records.push({
      id: `${cargaId}-${r + 1}`,
      filaExcel: r + 1,
      cargaId,
      deposito,
      depositoOriginal,
      rubro: colMap.rubro !== undefined ? cleanCell(row[colMap.rubro]).toUpperCase() : '',
      proveedor:
        colMap.proveedor !== undefined ? cleanCell(row[colMap.proveedor]).toUpperCase() : '',
      laboratorio,
      laboratorioOriginal: labOriginal,
      codigo,
      codBarra1,
      detalle,
      monodroga:
        colMap.monodroga !== undefined ? cleanCell(row[colMap.monodroga]).toUpperCase() : '',
      lote: colMap.lote !== undefined ? cleanCell(row[colMap.lote]).toUpperCase() : '',
      vto,
      vtoRecep: colMap.vtoRecep !== undefined ? parseExcelDateISO(row[colMap.vtoRecep]) : '',
      codDto: colMap.codDto !== undefined ? cleanCell(row[colMap.codDto]).toUpperCase() : '',
      listaRec:
        colMap.listaRec !== undefined ? normalizeListaVersion(row[colMap.listaRec]) : '',
      saldo,
      fechaRece: colMap.fechaRece !== undefined ? parseExcelDateISO(row[colMap.fechaRece]) : '',
      listaVer:
        colMap.listaVer !== undefined ? normalizeListaVersion(row[colMap.listaVer]) : '',
      costoHojaPrecios,
    });
  }

  if (records.length === 0) {
    advertencias.push('No se encontraron filas con saldo positivo en la hoja leída.');
  }

  return {
    nombreArchivo: file.name,
    cargaId,
    hojaLeida: targetSheetName,
    hasHojaPrecios: Boolean(preciosSheetName),
    records,
    depositosNormalizados,
    advertencias,
  };
}

export type StockTrafficStatus = 'CRITICO' | 'ALERTA' | 'NORMAL' | 'SIN_FECHA';

export function computeStockTrafficLight(
  vtoIso: string,
  today: Date = new Date()
): { dias: number | null; estado: StockTrafficStatus } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(vtoIso || '');
  if (!m) return { dias: null, estado: 'SIN_FECHA' };
  const vtoDate = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.round((vtoDate.getTime() - todayMid.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 90) return { dias: diffDays, estado: 'CRITICO' };
  if (diffDays <= 180) return { dias: diffDays, estado: 'ALERTA' };
  return { dias: diffDays, estado: 'NORMAL' };
}

export interface QuotingContextEntry {
  bases: Array<'Comparativas' | 'OSFA' | 'DADSE'>;
  pcioRef: number;
  fecha: string;
  proceso: string;
  cliente: string;
}

export interface EnrichedResumenSaldoRow extends ResumenSaldoRecord {
  diasVto: number | null;
  estadoVto: StockTrafficStatus;
  costoRecep: number | null;
  costoRecepFuente: string;
  ultCosto: number | null;
  ultCostoFecha: string;
  difPesos: number | null;
  difPct: number | null;
  quotingContext: QuotingContextEntry | null;
  hasCodeDetailAlert: boolean;
  alertReasons: string[];
  cotizadorRefDetalle: string;
  listaRefDetalle: string;
}

export function enrichResumenSaldosRows(
  saldos: ResumenSaldoRecord[],
  listaRecords: ListaPrecioRecord[],
  cotizadorRecords: CotizadorRecord[],
  compartidaRecords: EnrichedTenderRecord[],
  dadseRecords: EnrichedTenderRecord[],
  osfaRecords: OsfaRecord[]
): EnrichedResumenSaldoRow[] {
  const today = new Date();
  const hasLista = listaRecords.length > 0;
  const hasCotizador = cotizadorRecords.length > 0;

  // 1. Index Lista de Precios by concatenated keys (CODE|LISTA_VER, CODE|PERIODO) + CODE + DETALLE
  const listaByCodeVer = new Map<string, ListaPrecioRecord>();
  const listaByCodePeriodo = new Map<string, ListaPrecioRecord>();
  const listaByCode = new Map<string, ListaPrecioRecord[]>();
  const listaByDetail = new Map<string, ListaPrecioRecord[]>();
  for (const r of listaRecords) {
    const ck = normalizeCodeKey(r.codigo);
    const ver = normalizeListaVersion(r.listaVersion);
    if (ck) {
      if (ver && !listaByCodeVer.has(`${ck}|${ver}`)) {
        listaByCodeVer.set(`${ck}|${ver}`, r);
      }
      if (r.periodo && !listaByCodePeriodo.has(`${ck}|${r.periodo}`)) {
        listaByCodePeriodo.set(`${ck}|${r.periodo}`, r);
      }
      const bucket = listaByCode.get(ck);
      if (bucket) bucket.push(r);
      else listaByCode.set(ck, [r]);
    }
    const dk = normalizeDetailForCompare(r.detalle);
    if (dk) {
      const bucket = listaByDetail.get(dk);
      if (bucket) bucket.push(r);
      else listaByDetail.set(dk, [r]);
    }
  }

  // 2. Index active COTIZADOR by concatenated key (CODE|DETALLE) + CODE + DETALLE
  const cotByCodeDetail = new Map<string, CotizadorRecord>();
  const cotByCode = new Map<string, CotizadorRecord>();
  const cotByDetail = new Map<string, CotizadorRecord>();
  for (const c of cotizadorRecords) {
    if (!c.vigente) continue;
    const ck = normalizeCodeKey(c.codigo);
    const dk = normalizeDetailForCompare(c.detalle);
    if (ck && dk && !cotByCodeDetail.has(`${ck}|${dk}`)) {
      cotByCodeDetail.set(`${ck}|${dk}`, c);
    }
    if (ck && !cotByCode.has(ck)) cotByCode.set(ck, c);
    if (dk && !cotByDetail.has(dk)) cotByDetail.set(dk, c);
  }

  // 3. Build quoting context map across Comparativas, OSFA and DADSE (MONODROGA / DETALLE / CODIGO)
  const contextMap = new Map<string, QuotingContextEntry>();
  const contextByDetail = new Map<string, QuotingContextEntry>();
  const contextByCode = new Map<string, QuotingContextEntry>();

  const registerContext = (
    targetMap: Map<string, QuotingContextEntry>,
    key: string,
    base: 'Comparativas' | 'OSFA' | 'DADSE',
    pcioRef: number,
    fecha: string,
    proceso: string,
    cliente: string
  ) => {
    if (!key) return;
    const existing = targetMap.get(key);
    if (!existing) {
      targetMap.set(key, { bases: [base], pcioRef, fecha, proceso, cliente });
      return;
    }
    if (!existing.bases.includes(base)) {
      existing.bases.push(base);
    }
    if (pcioRef > 0 && fecha && (!existing.fecha || fecha > existing.fecha)) {
      existing.pcioRef = pcioRef;
      existing.fecha = fecha;
      existing.proceso = proceso;
      existing.cliente = cliente;
    }
  };

  for (const r of compartidaRecords) {
    if (!r.pcio1 || r.pcio1 <= 0) continue;
    const mk = normalizeMonodrogaKey(r.monodroga);
    const dk = normalizeDetailForCompare(r.detalle);
    const ck = normalizeCodeKey(r.codigo);
    if (mk) registerContext(contextMap, mk, 'Comparativas', r.pcio1, r.fApertura, r.proceso, r.nombreCliente);
    if (dk) registerContext(contextByDetail, dk, 'Comparativas', r.pcio1, r.fApertura, r.proceso, r.nombreCliente);
    if (ck) registerContext(contextByCode, ck, 'Comparativas', r.pcio1, r.fApertura, r.proceso, r.nombreCliente);
  }
  for (const r of dadseRecords) {
    if (!r.pcio1 || r.pcio1 <= 0) continue;
    const mk = normalizeMonodrogaKey(r.monodroga);
    const dk = normalizeDetailForCompare(r.detalle);
    const ck = normalizeCodeKey(r.codigo);
    if (mk) registerContext(contextMap, mk, 'DADSE', r.pcio1, r.fApertura, r.proceso, r.nombreCliente || 'DADSE');
    if (dk) registerContext(contextByDetail, dk, 'DADSE', r.pcio1, r.fApertura, r.proceso, r.nombreCliente || 'DADSE');
    if (ck) registerContext(contextByCode, ck, 'DADSE', r.pcio1, r.fApertura, r.proceso, r.nombreCliente || 'DADSE');
  }
  for (const o of osfaRecords) {
    if (!o.importe || o.importe <= 0) continue;
    const mk = normalizeMonodrogaKey(o.monodroga);
    const dk = normalizeDetailForCompare(o.detalle);
    if (mk) registerContext(contextMap, mk, 'OSFA', o.importe, o.diaPlanilla, o.compulsa, 'OSFA');
    if (dk) registerContext(contextByDetail, dk, 'OSFA', o.importe, o.diaPlanilla, o.compulsa, 'OSFA');
  }

  return saldos.map((row) => {
    const { dias, estado } = computeStockTrafficLight(row.vto, today);
    // Prioritize COD_BARRA1 from Hoja1 as primary cross-reference key
    const codeKey = normalizeCodeKey(row.codBarra1 || row.codigo);
    const altCodeKey = normalizeCodeKey(row.codigo);
    const detailKey = normalizeDetailForCompare(row.detalle);
    const recePeriodo = periodoFromIso(row.fechaRece);
    const rowVer = normalizeListaVersion(row.listaVer || row.listaRec);

    // Concatenated lookup for COSTO RECEP in Lista de Precios: COD_BARRA1 + LISTA_VER / MM-AA(FECHA_RECE)
    const listaExactVer =
      (codeKey && rowVer ? listaByCodeVer.get(`${codeKey}|${rowVer}`) : undefined) ??
      (altCodeKey && rowVer ? listaByCodeVer.get(`${altCodeKey}|${rowVer}`) : undefined);
    const listaExactPeriodo =
      (codeKey && recePeriodo ? listaByCodePeriodo.get(`${codeKey}|${recePeriodo}`) : undefined) ??
      (altCodeKey && recePeriodo ? listaByCodePeriodo.get(`${altCodeKey}|${recePeriodo}`) : undefined);

    const listaMatchesByCode =
      (codeKey ? listaByCode.get(codeKey) : undefined) ??
      (altCodeKey ? listaByCode.get(altCodeKey) : undefined) ??
      [];
    const listaMatchesByDetail = detailKey ? listaByDetail.get(detailKey) ?? [] : [];
    const candidates = listaMatchesByCode.length > 0 ? listaMatchesByCode : listaMatchesByDetail;

    let chosenLista: ListaPrecioRecord | null = listaExactVer ?? listaExactPeriodo ?? null;
    if (!chosenLista && candidates.length > 0) {
      chosenLista =
        (row.fechaRece
          ? candidates.find(
              (c) => c.desde && c.hasta && row.fechaRece >= c.desde && row.fechaRece <= c.hasta
            )
          : undefined) ??
        [...candidates].sort((a, b) => {
          if (a.anio !== b.anio) return b.anio - a.anio;
          return b.mes - a.mes;
        })[0] ??
        null;
    }

    const listaCosto = chosenLista ? chosenLista.costo ?? chosenLista.precioLista : null;
    const costoRecep =
      listaCosto !== null && listaCosto > 0
        ? listaCosto
        : row.costoHojaPrecios !== null && row.costoHojaPrecios > 0
        ? row.costoHojaPrecios
        : null;

    const costoRecepFuente =
      listaCosto !== null && listaCosto > 0 && chosenLista
        ? `${chosenLista.periodo}${chosenLista.listaVersion ? ` · ${chosenLista.listaVersion}` : ''}`
        : row.costoHojaPrecios !== null && row.costoHojaPrecios > 0
        ? 'Hoja PRECIOS'
        : '—';

    // Concatenated lookup for ULT COSTO in active COTIZADOR: COD_BARRA1 + DETALLE
    const cotExactConcat =
      (codeKey && detailKey ? cotByCodeDetail.get(`${codeKey}|${detailKey}`) : undefined) ??
      (altCodeKey && detailKey ? cotByCodeDetail.get(`${altCodeKey}|${detailKey}`) : undefined);
    const cotMatchByCode =
      (codeKey ? cotByCode.get(codeKey) : undefined) ??
      (altCodeKey ? cotByCode.get(altCodeKey) : undefined);
    const cotMatchByDetail = detailKey ? cotByDetail.get(detailKey) : undefined;
    const cotMatch = cotExactConcat ?? cotMatchByCode ?? cotMatchByDetail;
    const ultCosto = cotMatch?.costo ?? null;
    const ultCostoFecha = cotMatch?.fechaVigencia ?? '';

    const difPesos =
      ultCosto !== null && costoRecep !== null ? ultCosto - costoRecep : null;
    const difPct =
      difPesos !== null && costoRecep !== null && costoRecep > 0
        ? difPesos / costoRecep
        : null;

    // Cross-check COD_BARRA1 + DETALLE across Hoja1, Lista de Precios and COTIZADOR
    const alertReasons: string[] = [];
    if (hasLista) {
      if (listaMatchesByCode.length === 0) {
        alertReasons.push('COD_BARRA1 no coincide en Lista de Precios');
      } else {
        const refDet = chosenLista?.detalle || listaMatchesByCode[0].detalle;
        if (refDet && row.detalle && !detailsMatch(row.detalle, refDet)) {
          alertReasons.push(`DETALLE no coincide con Lista de Precios ("${refDet}")`);
        }
      }
    }
    if (hasCotizador) {
      if (!cotMatchByCode && !cotExactConcat) {
        alertReasons.push('COD_BARRA1 no coincide en COTIZADOR');
      } else if (
        cotMatchByCode &&
        !cotExactConcat &&
        cotMatchByCode.detalle &&
        row.detalle &&
        !detailsMatch(row.detalle, cotMatchByCode.detalle)
      ) {
        alertReasons.push(`DETALLE no coincide con COTIZADOR ("${cotMatchByCode.detalle}")`);
      }
    }

    const monoKey = normalizeMonodrogaKey(
      row.monodroga || cotMatch?.monodroga || chosenLista?.monodroga || ''
    );
    const quotingContext =
      (codeKey ? contextByCode.get(codeKey) : undefined) ??
      (monoKey ? contextMap.get(monoKey) : undefined) ??
      (detailKey ? contextByDetail.get(detailKey) : undefined) ??
      null;

    return {
      ...row,
      diasVto: dias,
      estadoVto: estado,
      costoRecep,
      costoRecepFuente,
      ultCosto,
      ultCostoFecha,
      difPesos,
      difPct,
      quotingContext,
      hasCodeDetailAlert: alertReasons.length > 0,
      alertReasons,
      cotizadorRefDetalle: cotMatch?.detalle ?? '',
      listaRefDetalle: chosenLista?.detalle ?? listaMatchesByCode[0]?.detalle ?? '',
    };
  });
}

export function exportListaPreciosToExcel(rows: ListaPrecioRecord[]): void {
  const data = rows.map((r) => ({
    Período: r.periodo,
    Desde: formatDateAR(r.desde),
    Hasta: formatDateAR(r.hasta),
    'L.VR': r.listaVersion,
    Código: r.codigo,
    Detalle: r.detalle,
    Monodroga: r.monodroga,
    Laboratorio: r.laboratorio,
    Costo: r.costo ?? '',
    'P. Lista': r.precioLista ?? '',
    Hoja: r.hojaOrigen,
    Archivo: r.nombreArchivo,
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Lista de Precios');
  XLSX.writeFile(wb, `META_Lista_Precios_Consolidada.xlsx`);
}

export function exportResumenSaldosToExcel(rows: EnrichedResumenSaldoRow[]): void {
  const data = rows.map((r) => ({
    VTO: formatDateAR(r.vto),
    'Días p/Vto': r.diasVto ?? '',
    Semáforo:
      r.estadoVto === 'CRITICO'
        ? 'Crítico (<=90d)'
        : r.estadoVto === 'ALERTA'
        ? 'Alerta (91-180d)'
        : r.estadoVto === 'NORMAL'
        ? 'Normal (>180d)'
        : 'Sin fecha',
    Código: r.codigo,
    'Cód. Barra': r.codBarra1,
    Detalle: r.detalle,
    Monodroga: r.monodroga,
    Laboratorio: r.laboratorio,
    Lote: r.lote,
    Rubro: r.rubro,
    Proveedor: r.proveedor,
    Depósito: r.deposito,
    'Saldo (u.)': r.saldo,
    'Fecha Recepción': formatDateAR(r.fechaRece),
    'Lista Ver': r.listaVer,
    'Costo Recep': r.costoRecep !== null ? formatCurrencyARS(r.costoRecep) : '',
    'Fuente Costo Recep': r.costoRecepFuente,
    'Últ. Costo': r.ultCosto !== null ? formatCurrencyARS(r.ultCosto) : '',
    'Dif. $ vs Hoy': r.difPesos !== null ? formatCurrencyARS(r.difPesos) : '',
    'Dif. % vs Hoy': r.difPct !== null ? formatPercentAR(r.difPct) : '',
    'Bases donde cotiza': r.quotingContext ? r.quotingContext.bases.join(', ') : '',
    'Ref. Proceso / Cliente': r.quotingContext
      ? `${r.quotingContext.proceso || '—'} · ${r.quotingContext.cliente || '—'}`
      : '',
    'Alerta código/detalle': r.hasCodeDetailAlert ? r.alertReasons.join(' | ') : 'OK',
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen Saldos');
  XLSX.writeFile(wb, `META_Resumen_Saldos.xlsx`);
}

export function normalizeLabFilterValue(value: string): string {
  return normalizeTextKey(value);
}
