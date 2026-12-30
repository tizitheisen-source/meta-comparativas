import * as XLSX from 'xlsx';
import {
  CotizadorImportPreview,
  CotizadorRecord,
  DATA_SOURCE_LABELS,
  DataSourceId,
  EnrichedTenderRecord,
  EquivalenceRule,
  ImportPreview,
  LabImprovementGroup,
  MarcaMonodrogaRecord,
  OsfaImportPreview,
  OsfaKPIs,
  OsfaRecord,
  OsfaSummaryRow,
  TenderRecord,
} from '../types';
import {
  applyEquivalence,
  classifyOsfaAdjudicado,
  DashboardMetrics,
  LAB1_MISSING_LABEL,
  MIN_ANALYSIS_YEAR,
  normalizeMonodrogaKey,
  normalizeOsfaTipo,
  normalizeTextKey,
  resolveLab1,
} from './calculations';
import { formatDateAR, formatPercentAR, MONTH_NAMES } from './format';

export const EXPECTED_SHEET_NAME = 'TABLA CRUDO';

export const EXPECTED_COLUMNS_A_TO_U = [
  'F APERTURA',
  'NOMBRE_CLIENTE',
  'PROCESO',
  'R',
  'C. ENV',
  'C.UNIT',
  'LISTA',
  'CODIGO',
  'DETALLE',
  'MONODROGA',
  'LABORATORIO',
  'Costo META',
  'C TOTAL',
  'Pcio VENTA',
  'Precio Total',
  'GANADOR',
  'LAB 1',
  'PCIO 1',
  'R[%]',
  'AÑO',
  'MES',
] as const;

const REQUIRED_INDICES = [0, 1, 2, 8, 10, 11, 13, 14, 15, 19, 20];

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

function cleanCellString(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val).trim().replace(/\s+/g, ' ');
  if (EXCEL_ERRORS.has(str.toUpperCase())) return '';
  return str;
}

function parseExcelNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  let str = String(val).trim();
  if (!str || EXCEL_ERRORS.has(str.toUpperCase())) return null;
  str = str.replace(/\$/g, '').replace(/\s+/g, '');
  // Handle Argentine format "1.234.567,89" vs US "1,234,567.89"
  const lastComma = str.lastIndexOf(',');
  const lastDot = str.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    str = str.replace(',', '.');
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
  if (typeof val === 'number') {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = cleanCellString(val);
  if (!str) return '';
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(str);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return str;
}

function parseMonth(val: unknown, fAperturaISO: string): number {
  const num = parseExcelNumber(val);
  if (num !== null && num >= 1 && num <= 12) return Math.round(num);
  const str = cleanCellString(val).toUpperCase();
  const map: Record<string, number> = {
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
  if (map[str]) return map[str];
  const m = /^\d{4}-(\d{2})-\d{2}/.exec(fAperturaISO);
  if (m) return Number(m[1]);
  return 1;
}

function rowSignatureAToU(cells: unknown[]): string {
  return Array.from({ length: 21 }, (_, idx) => cleanCellString(cells[idx]).toUpperCase()).join('|');
}

function recordBusinessKey(row: TenderRecord): string {
  return [
    row.anio,
    row.mes,
    normalizeTextKey(row.nombreCliente),
    normalizeTextKey(row.proceso),
    normalizeTextKey(row.r),
    normalizeTextKey(row.codigo),
    normalizeTextKey(row.detalle),
  ].join('::');
}

export async function parseExcelForPreview(
  file: File,
  existingRecords: TenderRecord[],
  equivalences: EquivalenceRule[],
  source: DataSourceId = 'compartida'
): Promise<ImportPreview> {
  const batchRand = Math.random().toString(36).slice(2, 7);
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  const sheetName = workbook.SheetNames.find(
    (name) => name.trim().toUpperCase() === EXPECTED_SHEET_NAME
  );
  if (!sheetName) {
    throw new Error(
      `No se encontró la hoja "${EXPECTED_SHEET_NAME}" en el archivo Excel. Hojas encontradas: ${workbook.SheetNames.join(', ') || 'ninguna'}.`
    );
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    blankrows: false,
    range: undefined,
  });

  if (matrix.length === 0) {
    throw new Error(`La hoja "${EXPECTED_SHEET_NAME}" está vacía.`);
  }

  // Strictly read columns A..U (indices 0..20)
  const headerRow = (matrix[0] ?? []).slice(0, 21).map((h) => cleanCellString(h).toUpperCase());
  const columnasFaltantes: string[] = [];
  for (const reqIdx of REQUIRED_INDICES) {
    const header = headerRow[reqIdx] ?? '';
    if (!header) {
      columnasFaltantes.push(`Columna ${String.fromCharCode(65 + reqIdx)} (${EXPECTED_COLUMNS_A_TO_U[reqIdx]})`);
    }
  }

  const seenSignatures = new Set<string>();
  const filasUnicas: TenderRecord[] = [];
  const advertencias: string[] = [];
  const advertenciasPorFila: { filaExcel: number; detalle: string }[] = [];
  let duplicadosEliminados = 0;
  let filasLeidas = 0;

  for (let i = 1; i < matrix.length; i++) {
    const rawCells = (matrix[i] ?? []).slice(0, 21);
    const hasContent = rawCells.some((c) => cleanCellString(c) !== '');
    if (!hasContent) continue;

    filasLeidas += 1;
    const filaExcel = i + 1;

    const sig = rowSignatureAToU(rawCells);
    if (seenSignatures.has(sig)) {
      duplicadosEliminados += 1;
      advertenciasPorFila.push({
        filaExcel,
        detalle: 'Fila idéntica duplicada en columnas A–U (contada una sola vez).',
      });
      continue;
    }
    seenSignatures.add(sig);

    const fApertura = parseExcelDateISO(rawCells[0]);
    const nombreClienteOriginal = cleanCellString(rawCells[1]).toUpperCase();
    const fallbackClient = source === 'osfa' ? 'OSFA' : source === 'dadse' ? 'DADSE' : '';
    const nombreCliente = nombreClienteOriginal
      ? applyEquivalence(nombreClienteOriginal, 'cliente', equivalences)
      : fallbackClient;
    const proceso = cleanCellString(rawCells[2]);
    const r = cleanCellString(rawCells[3]);
    const cEnv = parseExcelNumber(rawCells[4]);
    const cUnit = parseExcelNumber(rawCells[5]);
    const lista = cleanCellString(rawCells[6]);
    const codigo = cleanCellString(rawCells[7]);
    const detalle = cleanCellString(rawCells[8]);
    const monodroga = cleanCellString(rawCells[9]).toUpperCase();
    // Preserve untouched raw audit values (including leading ****, double spaces, "N/A", "-", or empty)
    const laboratorioOriginal =
      rawCells[10] === null || rawCells[10] === undefined
        ? ''
        : String(rawCells[10]).trim();
    const laboratorio = applyEquivalence(laboratorioOriginal, 'laboratorio', equivalences);
    const costoMeta = parseExcelNumber(rawCells[11]);
    const cTotal = parseExcelNumber(rawCells[12]);
    const pcioVenta = parseExcelNumber(rawCells[13]);
    const precioTotal = parseExcelNumber(rawCells[14]);
    const ganador = cleanCellString(rawCells[15]).toUpperCase();
    const lab1Original =
      rawCells[16] === null || rawCells[16] === undefined
        ? ''
        : String(rawCells[16]).trim();
    const lab1 = resolveLab1(lab1Original, equivalences);
    const pcio1 = parseExcelNumber(rawCells[17]);
    // Column S (index 18) = R[%] -> intentionally ignored!
    let anio = Math.round(parseExcelNumber(rawCells[19]) ?? 0);
    if (!anio || anio < 2000 || anio > 2100) {
      const mY = /^(\d{4})-/.exec(fApertura);
      anio = mY ? Number(mY[1]) : new Date().getFullYear();
    }
    const mes = parseMonth(rawCells[20], fApertura);

    if (!nombreCliente || !proceso) {
      advertenciasPorFila.push({
        filaExcel,
        detalle: 'Falta NOMBRE_CLIENTE o PROCESO en la fila.',
      });
    }
    if (pcio1 === null) {
      advertenciasPorFila.push({
        filaExcel,
        detalle: 'PCIO 1 vacío o marcado como error/N/A.',
      });
    }

    filasUnicas.push({
      id: `imp-${source}-${Date.now()}-${batchRand}-${i}`,
      filaExcel,
      fApertura,
      nombreCliente,
      nombreClienteOriginal,
      proceso,
      r,
      cEnv,
      cUnit,
      lista,
      codigo,
      detalle,
      monodroga,
      laboratorio,
      laboratorioOriginal,
      costoMeta,
      cTotal,
      pcioVenta,
      precioTotal,
      ganador,
      lab1,
      lab1Original,
      pcio1,
      anio,
      mes,
      source,
    });
  }

  if (duplicadosEliminados > 0) {
    advertencias.push(
      `Se detectaron y omitieron ${duplicadosEliminados} filas exactamente duplicadas (columnas A–U).`
    );
  }
  const sinDatoLab1 = filasUnicas.filter((r) => r.lab1 === LAB1_MISSING_LABEL).length;
  if (sinDatoLab1 > 0) {
    advertencias.push(
      `${sinDatoLab1} filas tienen el dato de laboratorio ganador vacío, con guion o 'N/A': se conservan en el análisis etiquetadas de forma independiente como 'N/A' (sin info). El valor literal 'LAB 1' se mantiene aparte como oferente.`
    );
  }
  if (columnasFaltantes.length > 0) {
    advertencias.push(`Faltan encabezados en columnas obligatorias: ${columnasFaltantes.join(', ')}.`);
  }

  const aniosPresentes = Array.from(new Set(filasUnicas.map((r) => r.anio))).sort((a, b) => a - b);
  const filasPrevias2026 = filasUnicas.filter((r) => r.anio < MIN_ANALYSIS_YEAR).length;
  if (filasPrevias2026 > 0) {
    advertencias.push(
      `${filasPrevias2026} ${
        filasPrevias2026 === 1 ? 'fila es anterior' : 'filas son anteriores'
      } a ${MIN_ANALYSIS_YEAR}: se conservarán en trazabilidad histórica sin borrarse, pero quedarán fuera del análisis activo (AÑO >= ${MIN_ANALYSIS_YEAR}).`
    );
  }

  // Compare strictly against existing records belonging to the years present in this upload
  const existingSameYears = existingRecords.filter((r) => aniosPresentes.includes(r.anio));
  const existingKeys = new Set(existingSameYears.map(recordBusinessKey));
  const newKeys = new Set(filasUnicas.map(recordBusinessKey));

  const filasNuevas = filasUnicas.filter((r) => !existingKeys.has(recordBusinessKey(r))).length;
  const filasEliminadas = existingSameYears.filter((r) => !newKeys.has(recordBusinessKey(r))).length;

  const existingClientes = new Set(existingRecords.map((r) => r.nombreCliente));
  const existingLabs = new Set(existingRecords.map((r) => r.laboratorio));

  const clientesNuevos = Array.from(
    new Set(filasUnicas.map((r) => r.nombreCliente).filter((c) => c && !existingClientes.has(c)))
  ).sort();

  const laboratoriosNuevos = Array.from(
    new Set(filasUnicas.map((r) => r.laboratorio).filter((l) => l && !existingLabs.has(l)))
  ).sort();

  const filasAnterioresEnAnios = existingSameYears.length;
  const caidaDrastica =
    filasAnterioresEnAnios >= 5 && filasUnicas.length < filasAnterioresEnAnios * 0.7;

  if (caidaDrastica) {
    advertencias.push(
      `Atención: el archivo contiene ${filasUnicas.length} filas para los años ${aniosPresentes.join(', ')}, frente a ${filasAnterioresEnAnios} filas en la carga anterior (caída superior al 30%).`
    );
  }

  return {
    nombreArchivo: file.name,
    filasLeidas,
    filasUnicas,
    filasNuevas,
    filasEliminadas,
    duplicadosEliminados,
    advertencias,
    columnasFaltantes,
    aniosPresentes,
    clientesNuevos,
    laboratoriosNuevos,
    caidaDrastica,
    filasAnterioresEnAnios,
    filasPrevias2026,
    advertenciasPorFila,
  };
}

export function exportComparativasToExcel(
  rows: EnrichedTenderRecord[],
  label: string,
  includeOrigen = false
): void {
  const data = rows.map((r) => ({
    'Fecha': formatDateAR(r.fApertura),
    ...(includeOrigen
      ? { 'Origen': r.source ? DATA_SOURCE_LABELS[r.source] : 'Base compartida' }
      : {}),
    'Fila Excel': r.filaExcel,
    'Cliente': r.nombreCliente,
    'Cliente Original': r.nombreClienteOriginal,
    'Proceso': r.proceso,
    'Renglón': r.r,
    'C. Env': r.cEnv ?? '',
    'C. Unit': r.cUnit ?? '',
    'Código': r.codigo,
    'Detalle': r.detalle,
    'Monodroga': r.monodroga,
    'Laboratorio': r.laboratorio,
    'Laboratorio Original': r.laboratorioOriginal,
    'Costo META': r.costoMeta ?? '',
    'Pcio VENTA': r.pcioVenta ?? '',
    'Precio Total': r.precioTotal ?? '',
    'Ganador': r.ganador,
    'Resultado': r.ganado ? 'Ganado' : 'Perdido',
    'LAB 1': r.lab1,
    'LAB 1 Original': r.lab1Original ?? '',
    'PCIO 1': r.pcio1 ?? '',
    'Dif. vs 1° (%)': r.diferenciaVs1 !== null ? Number((r.diferenciaVs1 * 100).toFixed(2)) : '',
    'Renta Actual (%)': r.rentaActual !== null ? Number((r.rentaActual * 100).toFixed(2)) : '',
    'Renta Objetivo (%)': r.rentaObjetivo !== null ? Number((r.rentaObjetivo * 100).toFixed(2)) : '',
    'Importe a Pcio Ganador': r.importeAPrecioGanador !== null ? Number(r.importeAPrecioGanador.toFixed(2)) : '',
    'Alerta Calidad': [
      ...(r.revisarPrecio ? ['Revisar precio'] : []),
      ...(r.revisarCantidad ? ['Revisar cantidad'] : []),
    ].join(' / '),
    'Año': r.anio,
    'Mes': r.mes,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Comparativas META');
  const safeName = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  XLSX.writeFile(wb, `META_Comparativas_${safeName || 'Filtrado'}.xlsx`);
}

/**
 * STRICT CONFIDENTIALITY EXPORT:
 * NEVER includes Pcio VENTA, renta actual, renta objetivo, or other laboratories.
 * Client names and PCIO 1 are included ONLY if explicitly toggled on by the user.
 */
export function exportLabRequestToExcel(
  groups: LabImprovementGroup[],
  laboratorio: string,
  periodoLabel: string,
  includeClientes: boolean,
  includePcio1: boolean,
  notaIntro: string,
  alcanceLabel = 'Base compartida'
): void {
  const rows = groups.map((g) => {
    const fechasStr = g.perdidasDetalle
      .map((d) => formatDateAR(d.fApertura))
      .filter((f) => f && f !== '—')
      .join(' | ');
    const base: Record<string, string | number> = {
      'Fecha(s) de Proceso': fechasStr || '—',
      'Código': g.codigo,
      'Producto': g.detalle,
      'Monodroga': g.monodroga,
      'Cantidad Total': g.cantidadTotal,
      'Veces Perdido': g.vecesPerdido,
      'Costo Actual': Number(g.costoActualPromedio.toFixed(2)),
      'Costo Necesario': Number(g.costoNecesarioPromedio.toFixed(2)),
      'Descuento Solicitado (%)': Number((g.descuentoSolicitado * 100).toFixed(2)),
      'Importe en Juego': Number(g.importeEnJuego.toFixed(2)),
    };
    if (includeClientes) {
      base['Organismos / Clientes'] = g.clientesUnicos.join(', ');
    }
    if (includePcio1) {
      base['Precio Ganador Ref.'] = Number(g.pcio1Promedio.toFixed(2));
    }
    return base;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pedido Mejora');

  const metaSheet = XLSX.utils.aoa_to_sheet([
    ['Droguería META — Solicitud de Mejora de Costos'],
    ['Laboratorio', laboratorio],
    ['Alcance / Base', alcanceLabel],
    ['Período', periodoLabel],
    ['Fecha de emisión', formatDateAR(new Date())],
    ['Observaciones', notaIntro],
  ]);
  XLSX.utils.book_append_sheet(wb, metaSheet, 'Presentación');

  const safeLab = laboratorio.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
  const safeScope = alcanceLabel.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 20);
  XLSX.writeFile(wb, `META_Pedido_Mejora_${safeScope}_${safeLab}.xlsx`);
}

export interface DashboardExportParams {
  metrics: DashboardMetrics;
  origenLabel: string;
  clienteLabel: string;
  periodoLabel: string;
  rentaAplicada: number;
  rentaEtiqueta: string;
  rentaBase: number;
  includeOrigen: boolean;
}

export function exportDashboardToExcel({
  metrics,
  origenLabel,
  clienteLabel,
  periodoLabel,
  rentaAplicada,
  rentaEtiqueta,
  rentaBase,
  includeOrigen,
}: DashboardExportParams): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['META Comparativas — Resumen del Dashboard Ejecutivo'],
    ['Origen de base', origenLabel],
    ['Cliente / Alcance', clienteLabel],
    ['Período', periodoLabel],
    ['Rentabilidad mínima aplicada', formatPercentAR(rentaAplicada, 1)],
    ['Estado del umbral', rentaEtiqueta],
    ['Rentabilidad base de referencia', formatPercentAR(rentaBase, 1)],
    ['Fecha de emisión', formatDateAR(new Date())],
    [''],
    ['Indicadores base (invariables al umbral)', 'Valor'],
    ['Procesos', metrics.procesos],
    ['Renglones cotizados', metrics.cotizados],
    ['Ganados (META)', metrics.ganados],
    ['Perdidos', metrics.perdidos],
    ['Efectividad (%)', Number((metrics.efectividad * 100).toFixed(1))],
    ['Total ofertado ($)', Number(metrics.totalOfertado.toFixed(2))],
    ['Importe ganado ($)', Number(metrics.importeGanado.toFixed(2))],
    ['Importe perdido ($)', Number(metrics.importePerdido.toFixed(2))],
    ['Perdidos con renta objetivo positiva', metrics.perdidosRentaPositiva],
    ['Perdidos con renta objetivo negativa', metrics.perdidosRentaNegativa],
    ['Perdidos por menos del 1%', metrics.perdidosMenos1Pct],
    ['Excluidos por "Revisar precio"', metrics.excluidosPrecio],
    [''],
    ['Clasificación según rentabilidad mínima aplicada', 'Cantidad'],
    ['Bajar nuestro precio (renta obj. >= umbral)', metrics.clasificaciones['Bajar nuestro precio']],
    ['Pedir mejora al laboratorio (renta obj. < umbral)', metrics.clasificaciones['Pedir mejora al laboratorio']],
    ['Otra causa', metrics.clasificaciones['Otra causa']],
    ['Revisar datos', metrics.clasificaciones['Revisar datos']],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen y Parámetros');

  const ganadosData = metrics.ganadosTabla.map((r) => ({
    'Fecha': formatDateAR(r.fApertura),
    ...(includeOrigen
      ? { 'Origen': r.source ? DATA_SOURCE_LABELS[r.source] : 'Base compartida' }
      : {}),
    'Proceso': r.proceso,
    'Renglón': r.r,
    'Cliente': r.nombreCliente,
    'Producto': r.detalle,
    'Laboratorio': r.laboratorio,
    'Precio META': r.pcioVenta ?? '',
    'Renta actual (%)': r.rentaActual !== null ? Number((r.rentaActual * 100).toFixed(2)) : '',
    'Brecha vs umbral (pp)':
      r.rentaActual !== null ? Number(((r.rentaActual - rentaAplicada) * 100).toFixed(2)) : '',
    'Total': r.precioTotal ?? '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(ganadosData.length > 0 ? ganadosData : [{ 'Fecha': 'Sin adjudicaciones' }]),
    'Ganados META'
  );

  const perdidosData = metrics.perdidosMinimaTabla.map((r) => {
    const estadoUmbral = r.revisarPrecio
      ? 'Revisar datos'
      : r.rentaObjetivo === null
      ? 'Sin dato'
      : r.rentaObjetivo < 0
      ? 'Renta negativa'
      : r.rentaObjetivo >= rentaAplicada
      ? 'Cumple umbral'
      : 'Bajo umbral';
    return {
      'Fecha': formatDateAR(r.fApertura),
      ...(includeOrigen
        ? { 'Origen': r.source ? DATA_SOURCE_LABELS[r.source] : 'Base compartida' }
        : {}),
      'Proceso': r.proceso,
      'Cliente': r.nombreCliente,
      'Producto': r.detalle,
      'Ganador': r.ganador,
      'LAB 1': r.lab1,
      'Precio ganador': r.pcio1 ?? '',
      'Precio META': r.pcioVenta ?? '',
      'Diferencia (%)': r.diferenciaVs1 !== null ? Number((r.diferenciaVs1 * 100).toFixed(2)) : '',
      'Renta actual (%)': r.rentaActual !== null ? Number((r.rentaActual * 100).toFixed(2)) : '',
      'Renta objetivo (%)': r.rentaObjetivo !== null ? Number((r.rentaObjetivo * 100).toFixed(2)) : '',
      'Estado vs umbral': estadoUmbral,
      'Clasificación': r.clasificacionPerdido ?? '',
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      perdidosData.length > 0 ? perdidosData : [{ 'Fecha': 'Sin renglones perdidos < 1%' }]
    ),
    'Perdidos menos 1%'
  );

  const safeClient = clienteLabel.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  const pctTag = (rentaAplicada * 100).toFixed(1).replace('.', '_');
  XLSX.writeFile(wb, `META_Dashboard_${safeClient || 'Base'}_Renta_${pctTag}pct.xlsx`);
}

export function downloadExcelTemplate(source: DataSourceId = 'compartida'): void {
  const sampleClient =
    source === 'osfa' ? 'OSFA' : source === 'dadse' ? 'DADSE' : 'M. DE SALUD DE CHACO';
  const filePrefix =
    source === 'compartida' ? 'META' : DATA_SOURCE_LABELS[source].toUpperCase();
  const sampleRow = [
    '14/01/2026',
    sampleClient,
    'LP-2026-099',
    '1',
    500,
    500,
    'HOSPITALARIA',
    'MED-1001',
    'ENOXAPARINA SODICA 40 MG JGA PRELLENADA X 10',
    'ENOXAPARINA',
    'SANOFI',
    16200,
    8100000,
    19500,
    9750000,
    'META',
    'SANOFI',
    19500,
    '',
    2026,
    1,
  ];
  const ws = XLSX.utils.aoa_to_sheet([[...EXPECTED_COLUMNS_A_TO_U], sampleRow]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, EXPECTED_SHEET_NAME);
  XLSX.writeFile(wb, `Plantilla_${filePrefix}_TABLA_CRUDO.xlsx`);
}

// ============================================================================
// DEDICATED OSFA EXCEL PARSER, TEMPLATE & EXPORTER (Adjudicados vs No Adj.)
// ============================================================================

export const OSFA_EXPECTED_HEADERS = [
  'Tipo',
  'Compulsa',
  'Cantidad',
  'Detalle',
  'Monodroga',
  'Laboratorio',
  'COSTO',
  'R [%]',
  'Importe',
  'Total Cotizado',
  'Asignado',
  'Día Planilla',
  'Mes Planilla',
  'OC IOSFA',
  'NV Emitida',
  'REMITO',
  '$$ Adjudicado',
] as const;

function normalizeOsfaHeaderKey(val: unknown): string {
  return String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function osfaRowSignature(cells: unknown[], colCount: number): string {
  return Array.from({ length: colCount }, (_, idx) => cleanCellString(cells[idx]).toUpperCase()).join('|');
}

function osfaBusinessKey(row: OsfaRecord): string {
  return [
    row.anio,
    row.mesPlanilla,
    row.diaPlanilla,
    normalizeOsfaTipo(row.tipo),
    normalizeTextKey(row.compulsa),
    normalizeTextKey(row.detalle),
    normalizeTextKey(row.ocIosfa),
    row.cantidad ?? '',
  ].join('::');
}

export async function parseOsfaExcelForPreview(
  file: File,
  existingRecords: OsfaRecord[],
  equivalences: EquivalenceRule[]
): Promise<OsfaImportPreview> {
  const batchRand = Math.random().toString(36).slice(2, 7);
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  const sheetName = workbook.SheetNames.find(
    (name) => name.trim().toUpperCase() === EXPECTED_SHEET_NAME
  );
  if (!sheetName) {
    throw new Error(
      `No se encontró la hoja "${EXPECTED_SHEET_NAME}" en el archivo Excel de OSFA. Hojas encontradas: ${workbook.SheetNames.join(', ') || 'ninguna'}.`
    );
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    blankrows: false,
  });

  if (matrix.length === 0) {
    throw new Error(`La hoja "${EXPECTED_SHEET_NAME}" del archivo OSFA está vacía.`);
  }

  // Flexible header mapping tolerating trailing spaces (e.g. "Laboratorio ", "Importe ") and accents
  const headerRow = (matrix[0] ?? []).map((h) => normalizeOsfaHeaderKey(h));
  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const target = normalizeOsfaHeaderKey(alias);
      const idx = headerRow.findIndex((h) => h === target);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colMap = {
    tipo: findCol(['Tipo']),
    compulsa: findCol(['Compulsa']),
    cantidad: findCol(['Cantidad']),
    detalle: findCol(['Detalle']),
    monodroga: findCol(['Monodroga']),
    laboratorio: findCol(['Laboratorio']),
    costo: findCol(['COSTO', 'Costo']),
    rPorc: findCol(['R [%]', 'R[%]', 'R %']), // Read-only audit display ONLY — never used to recalculate prices
    importe: findCol(['Importe', 'Importe Unitario']),
    totalCotizado: findCol(['Total Cotizado']),
    asignado: findCol(['Asignado']),
    diaPlanilla: findCol(['Día Planilla', 'Dia Planilla']),
    mesPlanilla: findCol(['Mes Planilla']),
    ocIosfa: findCol(['OC IOSFA']),
    nvEmitida: findCol(['NV Emitida']),
    remito: findCol(['REMITO', 'Remito']),
    montoAdjudicado: findCol(['$$ Adjudicado', '$ Adjudicado', 'Adjudicado']),
  };

  const requiredLabels: { key: keyof typeof colMap; label: string }[] = [
    { key: 'tipo', label: 'Tipo' },
    { key: 'compulsa', label: 'Compulsa' },
    { key: 'cantidad', label: 'Cantidad' },
    { key: 'detalle', label: 'Detalle' },
    { key: 'monodroga', label: 'Monodroga' },
    { key: 'laboratorio', label: 'Laboratorio' },
    { key: 'costo', label: 'COSTO' },
    { key: 'importe', label: 'Importe' },
    { key: 'totalCotizado', label: 'Total Cotizado' },
    { key: 'diaPlanilla', label: 'Día Planilla' },
    { key: 'mesPlanilla', label: 'Mes Planilla' },
    { key: 'ocIosfa', label: 'OC IOSFA' },
    { key: 'montoAdjudicado', label: '$$ Adjudicado' },
  ];

  const columnasFaltantes = requiredLabels
    .filter((item) => colMap[item.key] === -1)
    .map((item) => item.label);

  const readCell = (row: unknown[], idx: number): unknown => (idx >= 0 ? row[idx] : null);
  const maxColCount = Math.max(headerRow.length, 17);

  const seenSignatures = new Set<string>();
  const filasUnicas: OsfaRecord[] = [];
  const advertencias: string[] = [];
  const advertenciasPorFila: { filaExcel: number; detalle: string }[] = [];
  let duplicadosEliminados = 0;
  let filasLeidas = 0;

  for (let i = 1; i < matrix.length; i++) {
    const rawCells = matrix[i] ?? [];
    const hasContent = rawCells.some((c) => cleanCellString(c) !== '');
    if (!hasContent) continue;

    filasLeidas += 1;
    const filaExcel = i + 1;

    const sig = osfaRowSignature(rawCells, maxColCount);
    if (seenSignatures.has(sig)) {
      duplicadosEliminados += 1;
      advertenciasPorFila.push({
        filaExcel,
        detalle: 'Fila idéntica duplicada en TABLA CRUDO (contada una sola vez).',
      });
      continue;
    }
    seenSignatures.add(sig);

    const tipoOriginal = cleanCellString(readCell(rawCells, colMap.tipo));
    const tipo = normalizeOsfaTipo(tipoOriginal);
    const compulsa = cleanCellString(readCell(rawCells, colMap.compulsa));
    const cantidad = parseExcelNumber(readCell(rawCells, colMap.cantidad));
    const detalle = cleanCellString(readCell(rawCells, colMap.detalle));
    const monodroga = cleanCellString(readCell(rawCells, colMap.monodroga)).toUpperCase();

    const rawLabCell = readCell(rawCells, colMap.laboratorio);
    const laboratorioOriginal =
      rawLabCell === null || rawLabCell === undefined ? '' : String(rawLabCell).trim();
    const laboratorio = applyEquivalence(laboratorioOriginal, 'laboratorio', equivalences);

    // Strictly verbatim Excel values — NEVER recalculate from R [%]
    const costo = parseExcelNumber(readCell(rawCells, colMap.costo));
    const rawRPorc = readCell(rawCells, colMap.rPorc);
    const rPorcOriginal = (() => {
      if (rawRPorc === null || rawRPorc === undefined || rawRPorc === '') return '';
      if (typeof rawRPorc === 'number' && Number.isFinite(rawRPorc)) {
        // Excel percentages stored as decimals (e.g. 0.12) vs points (e.g. 12)
        const displayVal = Math.abs(rawRPorc) <= 1 ? rawRPorc * 100 : rawRPorc;
        return `${displayVal.toFixed(1).replace('.', ',')}%`;
      }
      return cleanCellString(rawRPorc);
    })();
    const importe = parseExcelNumber(readCell(rawCells, colMap.importe));
    const totalCotizado = parseExcelNumber(readCell(rawCells, colMap.totalCotizado));
    const asignado = cleanCellString(readCell(rawCells, colMap.asignado));

    const diaPlanilla = parseExcelDateISO(readCell(rawCells, colMap.diaPlanilla));
    const rawMes = readCell(rawCells, colMap.mesPlanilla);
    const mesPlanilla = parseMonth(rawMes, diaPlanilla);
    const mesPlanillaLabel = cleanCellString(rawMes) || MONTH_NAMES[mesPlanilla] || '';

    const ocIosfa = cleanCellString(readCell(rawCells, colMap.ocIosfa));
    const nvEmitida = cleanCellString(readCell(rawCells, colMap.nvEmitida));
    const remito = cleanCellString(readCell(rawCells, colMap.remito));

    const montoAdjRaw = parseExcelNumber(readCell(rawCells, colMap.montoAdjudicado));
    const montoAdjudicado = montoAdjRaw !== null && Number.isFinite(montoAdjRaw) ? montoAdjRaw : 0;
    const adjudicado = classifyOsfaAdjudicado(montoAdjudicado, ocIosfa);

    let anio = 0;
    const mY = /^(\d{4})-/.exec(diaPlanilla);
    if (mY) {
      anio = Number(mY[1]);
    } else {
      anio = new Date().getFullYear();
      advertenciasPorFila.push({
        filaExcel,
        detalle: 'Día Planilla vacío o con formato no reconocido; se asignó el año actual.',
      });
    }

    if (!compulsa && !detalle) {
      advertenciasPorFila.push({
        filaExcel,
        detalle: 'Fila sin Compulsa ni Detalle.',
      });
    }

    if (montoAdjudicado > 0 && !adjudicado) {
      advertenciasPorFila.push({
        filaExcel,
        detalle: `$$ Adjudicado > 0 pero OC IOSFA dice "${ocIosfa}": clasificada como No Adjudicado según regla.`,
      });
    }

    filasUnicas.push({
      id: `osfa-${Date.now()}-${batchRand}-${i}`,
      filaExcel,
      tipo,
      tipoOriginal,
      compulsa,
      cantidad,
      detalle,
      monodroga,
      laboratorio,
      laboratorioOriginal,
      costo,
      rPorcOriginal,
      importe,
      totalCotizado,
      asignado,
      diaPlanilla,
      anio,
      mesPlanilla,
      mesPlanillaLabel,
      ocIosfa,
      nvEmitida,
      remito,
      montoAdjudicado,
      adjudicado,
    });
  }

  if (duplicadosEliminados > 0) {
    advertencias.push(
      `Se detectaron y omitieron ${duplicadosEliminados} filas exactamente duplicadas en "${EXPECTED_SHEET_NAME}".`
    );
  }
  if (columnasFaltantes.length > 0) {
    advertencias.push(
      `Faltan encabezados esperados en OSFA: ${columnasFaltantes.join(', ')}.`
    );
  }

  const aniosPresentes = Array.from(new Set(filasUnicas.map((r) => r.anio))).sort((a, b) => a - b);
  const filasPrevias2026 = filasUnicas.filter((r) => r.anio < MIN_ANALYSIS_YEAR).length;
  if (filasPrevias2026 > 0) {
    advertencias.push(
      `${filasPrevias2026} ${
        filasPrevias2026 === 1 ? 'fila es anterior' : 'filas son anteriores'
      } a ${MIN_ANALYSIS_YEAR} (según Día Planilla): se conservarán en trazabilidad sin borrarse, pero quedarán fuera del análisis activo (AÑO >= ${MIN_ANALYSIS_YEAR}).`
    );
  }

  const filasAdjudicadas = filasUnicas.filter((r) => r.adjudicado).length;
  const filasNoAdjudicadas = filasUnicas.length - filasAdjudicadas;

  const existingSameYears = existingRecords.filter((r) => aniosPresentes.includes(r.anio));
  const existingKeys = new Set(existingSameYears.map(osfaBusinessKey));
  const newKeys = new Set(filasUnicas.map(osfaBusinessKey));

  const filasNuevas = filasUnicas.filter((r) => !existingKeys.has(osfaBusinessKey(r))).length;
  const filasEliminadas = existingSameYears.filter((r) => !newKeys.has(osfaBusinessKey(r))).length;

  const existingLabs = new Set(existingRecords.map((r) => r.laboratorio));
  const laboratoriosNuevos = Array.from(
    new Set(filasUnicas.map((r) => r.laboratorio).filter((l) => l && !existingLabs.has(l)))
  ).sort();

  const filasAnterioresEnAnios = existingSameYears.length;
  const caidaDrastica =
    filasAnterioresEnAnios >= 5 && filasUnicas.length < filasAnterioresEnAnios * 0.7;

  if (caidaDrastica) {
    advertencias.push(
      `Atención: el archivo contiene ${filasUnicas.length} filas para los años ${aniosPresentes.join(', ')}, frente a ${filasAnterioresEnAnios} filas en la carga anterior (caída superior al 30%).`
    );
  }

  return {
    nombreArchivo: file.name,
    filasLeidas,
    filasUnicas,
    filasAdjudicadas,
    filasNoAdjudicadas,
    filasNuevas,
    filasEliminadas,
    duplicadosEliminados,
    advertencias,
    columnasFaltantes,
    aniosPresentes,
    laboratoriosNuevos,
    caidaDrastica,
    filasAnterioresEnAnios,
    filasPrevias2026,
    advertenciasPorFila,
  };
}

export function exportOsfaToExcel(
  rows: OsfaRecord[],
  summary: OsfaSummaryRow[],
  kpis: OsfaKPIs,
  groupByLabel: string,
  periodoLabel: string
): void {
  const wb = XLSX.utils.book_new();

  const kpiSheet = XLSX.utils.aoa_to_sheet([
    ['META Comparativas — Base independiente OSFA (Adjudicados vs. No Adjudicados)'],
    ['Período analizado', periodoLabel],
    ['Agrupador de resumen', groupByLabel],
    ['Fecha de emisión', formatDateAR(new Date())],
    ['Nota de costos', 'Costo estimativo: calculado con descuento de base, sin consultar descuento actualizado al laboratorio.'],
    [''],
    ['Indicador', 'Valor'],
    ['Renglones cotizados', kpis.totalRenglones],
    ['Renglones adjudicados', kpis.adjudicados],
    ['Renglones no adjudicados', kpis.noAdjudicados],
    ['% Adjudicados (renglones)', Number((kpis.pctAdjudicados * 100).toFixed(1))],
    ['% No adjudicados (renglones)', Number((kpis.pctNoAdjudicados * 100).toFixed(1))],
    ['Monto Total Cotizado ($)', Number(kpis.montoTotalCotizado.toFixed(2))],
    ['Monto Total Adjudicado ($)', Number(kpis.montoTotalAdjudicado.toFixed(2))],
    ['Efectividad en pesos (%)', Number((kpis.efectividadPesos * 100).toFixed(1))],
    ['Cantidad promedio cotizada', Number(kpis.promedioCantidad.toFixed(2))],
    ['Importe unitario promedio cotizado ($)', Number(kpis.promedioImporteUnitario.toFixed(2))],
    ['Total cotizado promedio por renglón ($)', Number(kpis.promedioTotalCotizado.toFixed(2))],
    ['Monto adjudicado promedio (s/ adjudicados) ($)', Number(kpis.promedioAdjudicadoSobreAdj.toFixed(2))],
    ['Monto adjudicado promedio (s/ total cotizado) ($)', Number(kpis.promedioAdjudicadoSobreTotal.toFixed(2))],
  ]);
  XLSX.utils.book_append_sheet(wb, kpiSheet, 'Resumen KPI');

  const summaryData = summary.map((s) => ({
    'Fecha Desde': formatDateAR(s.fechaDesde),
    'Fecha Hasta': formatDateAR(s.fechaHasta),
    [groupByLabel]: s.agrupador,
    'Cant. Cotizada': s.cantidadCotizada,
    'Renglones Adjudicados': s.renglonesAdjudicados,
    'Renglones No Adjudicados': s.renglonesNoAdjudicados,
    '% Efectividad (Renglones)': Number((s.pctEfectividad * 100).toFixed(1)),
    'Prom. Importe Unitario ($)': Number(s.promedioImporteUnitario.toFixed(2)),
    'Prom. Total Cotizado ($)': Number(s.promedioTotalCotizado.toFixed(2)),
    'Prom. $$ Adjudicado s/ Adj. ($)': Number(s.promedioAdjudicadoSobreAdj.toFixed(2)),
    'Prom. $$ Adjudicado s/ Total ($)': Number(s.promedioAdjudicadoSobreTotal.toFixed(2)),
    'Total Cotizado ($)': Number(s.totalCotizado.toFixed(2)),
    'Total Adjudicado ($)': Number(s.totalAdjudicado.toFixed(2)),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(summaryData.length > 0 ? summaryData : [{ 'Agrupador': 'Sin datos' }]),
    'Resumen en Promedios'
  );

  const detailData = rows.map((r) => ({
    'FECHA': formatDateAR(r.diaPlanilla),
    'Estado': r.adjudicado ? 'Adjudicado' : 'No Adjudicado',
    'Compulsa': r.compulsa,
    'Tipo': r.tipo,
    'Detalle': r.detalle,
    'Monodroga': r.monodroga,
    'Laboratorio': r.laboratorio,
    'Laboratorio Original': r.laboratorioOriginal,
    'Cantidad': r.cantidad ?? '',
    'Costo est. (base)': r.costo ?? '',
    'Importe Unitario': r.importe ?? '',
    'Total Cotizado': r.totalCotizado ?? '',
    '$$ Adjudicado': r.montoAdjudicado,
    'Asignado': r.asignado,
    'OC IOSFA': r.ocIosfa,
    'NV Emitida': r.nvEmitida,
    'REMITO': r.remito,
    'Mes Planilla': r.mesPlanillaLabel || MONTH_NAMES[r.mesPlanilla] || r.mesPlanilla,
    'Año': r.anio,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(detailData.length > 0 ? detailData : [{ 'FECHA': 'Sin datos' }]),
    'Detalle OSFA'
  );

  XLSX.writeFile(wb, `META_OSFA_Analisis_Promedios.xlsx`);
}

export function downloadOsfaTemplate(): void {
  const sampleRows = [
    [
      'AC ',
      'CP-2026-104',
      120,
      'MONTELUKAST 10 MG COMP X 30',
      'MONTELUKAST',
      'DISPROF. X CO MONTPELLIER S.A',
      14500,
      '',
      18900,
      2268000,
      'SI',
      '12/02/2026',
      'FEBRERO',
      'OC-44510',
      'NV-8821',
      'REM-3304',
      2268000,
    ],
    [
      'ac',
      'CP-2026-108',
      50,
      'INSULINA ASPARTICA 100 UI/ML LAP',
      'INSULINA ASPARTICA',
      'ROFINA SAICF X CUENTA Y ORDEN',
      38000,
      '',
      46500,
      2325000,
      'NO',
      '18/02/2026',
      'FEBRERO',
      'No Adjudicado',
      '',
      '',
      0,
    ],
  ];
  const ws = XLSX.utils.aoa_to_sheet([[...OSFA_EXPECTED_HEADERS], ...sampleRows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, EXPECTED_SHEET_NAME);
  XLSX.writeFile(wb, 'Plantilla_BASE_DATOS_OSFA.xlsx');
}

/**
 * Parses a "MARCAS Y MONODROGRAS" Excel catalog for cross-referencing No Adjudicado OSFA rows.
 * Applies the official laboratory nomenclature (preserving raw laboratorioOriginal).
 */
export async function parseMarcasMonodrogasExcel(
  file: File,
  equivalences: EquivalenceRule[],
  cargaId: string
): Promise<MarcaMonodrogaRecord[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName =
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n).includes('MARCA')) ||
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n).includes('MONODROGA')) ||
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n) === EXPECTED_SHEET_NAME) ||
    workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error('El archivo de Marcas y Monodrogas no contiene hojas legibles.');
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw new Error('La hoja seleccionada de Marcas y Monodrogas no contiene filas de datos.');
  }

  const headerRow = (matrix[0] ?? []).map((h) => normalizeOsfaHeaderKey(h));
  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const target = normalizeOsfaHeaderKey(alias);
      const exact = headerRow.findIndex((h) => h === target);
      if (exact !== -1) return exact;
    }
    for (const alias of aliases) {
      const target = normalizeOsfaHeaderKey(alias);
      const partial = headerRow.findIndex((h) => h.includes(target));
      if (partial !== -1) return partial;
    }
    return -1;
  };

  const colCodigo = findCol(['CODIGO', 'COD', 'CODE']);
  const colDetalle = findCol(['DETALLE', 'PRODUCTO', 'DESCRIPCION', 'NOMBRE']);
  const colMonodroga = findCol(['MONODROGA', 'DROGA', 'PRINCIPIO ACTIVO']);
  const colLab = findCol(['LABORATORIO', 'LAB', 'MARCA']);
  const colLista = findCol(['LISTA', 'TIPO LISTA', 'CATEGORIA']);

  if (colMonodroga === -1 || colDetalle === -1) {
    throw new Error(
      'No se encontraron las columnas obligatorias MONODROGA y DETALLE en el archivo de Marcas y Monodrogas.'
    );
  }

  const out: MarcaMonodrogaRecord[] = [];
  const seen = new Set<string>();
  const rand = Math.random().toString(36).slice(2, 6);

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i] ?? [];
    const monodroga = cleanCellString(colMonodroga >= 0 ? row[colMonodroga] : '').toUpperCase();
    const detalle = cleanCellString(colDetalle >= 0 ? row[colDetalle] : '');
    if (!monodroga && !detalle) continue;

    const codigo = cleanCellString(colCodigo >= 0 ? row[colCodigo] : '');
    const rawLab = colLab >= 0 && row[colLab] !== null && row[colLab] !== undefined
      ? String(row[colLab]).trim()
      : '';
    const laboratorio = applyEquivalence(rawLab, 'laboratorio', equivalences);
    const lista = cleanCellString(colLista >= 0 ? row[colLista] : '');
    const monodrogaNorm = normalizeMonodrogaKey(monodroga);

    const sig = `${codigo}|${monodrogaNorm}|${detalle.toUpperCase()}|${laboratorio}|${lista}`;
    if (seen.has(sig)) continue;
    seen.add(sig);

    out.push({
      id: `marca-${Date.now()}-${rand}-${i}`,
      cargaId,
      codigo,
      detalle,
      monodroga,
      monodrogaNorm,
      laboratorio,
      laboratorioOriginal: rawLab,
      lista,
    });
  }

  return out;
}

export const COTIZADOR_EXPECTED_HEADERS = [
  'LISTA',
  'CODIGO',
  'DETALLE',
  'MONODROGA',
  'LABORATORIO',
  'COSTO',
] as const;

function normalizeCotizadorCodeKey(codigo: string, detalle: string, lista: string): string {
  const c = codigo.trim().replace(/\s+/g, ' ').toUpperCase();
  if (c) return `COD::${c}::${lista.trim().toUpperCase()}`;
  return `DET::${detalle.trim().replace(/\s+/g, ' ').toUpperCase()}::${lista.trim().toUpperCase()}`;
}

/**
 * Parses a daily COTIZADOR Excel file (.xlsx / .xls) with flexible header mapping.
 * Applies the official laboratory nomenclature (preserving raw laboratorioOriginal),
 * computes new products, updated costs, and codes that will transition to non-current.
 */
export async function parseCotizadorExcelForPreview(
  file: File,
  existingActiveRecords: CotizadorRecord[],
  equivalences: EquivalenceRule[]
): Promise<CotizadorImportPreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const sheetName =
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n).includes('COTIZ')) ||
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n).includes('MARCA')) ||
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n).includes('LISTA')) ||
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n).includes('COSTO')) ||
    workbook.SheetNames.find((n) => normalizeOsfaHeaderKey(n) === EXPECTED_SHEET_NAME) ||
    workbook.SheetNames[0];

  if (!sheetName) {
    throw new Error('El archivo de COTIZADOR no contiene hojas legibles.');
  }

  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw new Error('La hoja seleccionada del COTIZADOR no contiene filas de datos.');
  }

  // Locate header row within the first 5 non-empty rows (handles title rows above table)
  let headerRowIdx = 0;
  let bestScore = -1;
  const probeLimit = Math.min(matrix.length, 5);
  const probeTokens = [
    'LISTA',
    'CODIGO',
    'COD',
    'DETALLE',
    'PRODUCTO',
    'MONODROGA',
    'LABORATORIO',
    'LAB',
    'COSTO',
    'PRECIO',
  ];
  for (let r = 0; r < probeLimit; r++) {
    const cells = (matrix[r] ?? []).map((h) => normalizeOsfaHeaderKey(h));
    let score = 0;
    for (const c of cells) {
      if (probeTokens.some((tok) => c === tok || c.includes(tok))) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = r;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] ?? []).map((h) =>
    h === null || h === undefined ? '' : String(h).trim().replace(/\s+/g, ' ')
  );
  const headerKeys = rawHeaders.map((h) => normalizeOsfaHeaderKey(h));

  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const target = normalizeOsfaHeaderKey(alias);
      const exact = headerKeys.findIndex((h) => h === target);
      if (exact !== -1) return exact;
    }
    for (const alias of aliases) {
      const target = normalizeOsfaHeaderKey(alias);
      const partial = headerKeys.findIndex((h) => h.includes(target));
      if (partial !== -1) return partial;
    }
    return -1;
  };

  const colLista = findCol(['LISTA', 'TIPO LISTA', 'CATEGORIA', 'CONVENIO']);
  const colCodigo = findCol(['CODIGO', 'COD.', 'COD', 'CODE', 'SKU', 'TROQUEL', 'ALFABETA']);
  const colDetalle = findCol(['DETALLE', 'PRODUCTO', 'DESCRIPCION', 'NOMBRE', 'PRESENTACION']);
  const colMonodroga = findCol(['MONODROGA', 'DROGA', 'PRINCIPIO ACTIVO', 'GENERICO']);
  const colLab = findCol(['LABORATORIO', 'LAB', 'MARCA', 'PROVEEDOR']);
  const colCosto = findCol([
    'COSTO',
    'COSTO BASE',
    'COSTO UNITARIO',
    'COSTO META',
    'PRECIO',
    'PRECIO UNITARIO',
    'COSTO LISTA',
    'P. UNIT',
    'PCIO COSTO',
  ]);

  const mapeoColumnas = [
    { campo: 'LISTA', encabezadoDetectado: colLista >= 0 ? rawHeaders[colLista] || 'LISTA' : null },
    { campo: 'CODIGO', encabezadoDetectado: colCodigo >= 0 ? rawHeaders[colCodigo] || 'CODIGO' : null },
    { campo: 'DETALLE', encabezadoDetectado: colDetalle >= 0 ? rawHeaders[colDetalle] || 'DETALLE' : null },
    {
      campo: 'MONODROGA',
      encabezadoDetectado: colMonodroga >= 0 ? rawHeaders[colMonodroga] || 'MONODROGA' : null,
    },
    {
      campo: 'LABORATORIO',
      encabezadoDetectado: colLab >= 0 ? rawHeaders[colLab] || 'LABORATORIO' : null,
    },
    { campo: 'COSTO', encabezadoDetectado: colCosto >= 0 ? rawHeaders[colCosto] || 'COSTO' : null },
  ];

  const columnasFaltantes: string[] = [];
  if (colDetalle === -1) columnasFaltantes.push('DETALLE');
  if (colMonodroga === -1) columnasFaltantes.push('MONODROGA');
  if (colLab === -1) columnasFaltantes.push('LABORATORIO');
  if (colCosto === -1) columnasFaltantes.push('COSTO (o PRECIO / COSTO BASE / COSTO UNITARIO)');

  const fechaVigencia = new Date().toISOString();
  const rand = Math.random().toString(36).slice(2, 6);
  const advertencias: string[] = [];
  const advertenciasPorFila: { filaExcel: number; detalle: string }[] = [];

  if (colCodigo === -1) {
    advertencias.push(
      'No se detectó columna CODIGO: se usará DETALLE + LISTA como clave para detectar actualizaciones.'
    );
  }
  if (colLista === -1) {
    advertencias.push('No se detectó columna LISTA: los productos se cargarán con lista general vacía.');
  }

  const existingLabsSet = new Set(
    existingActiveRecords.map((r) => r.laboratorio).filter(Boolean)
  );
  const existingByKey = new Map<string, CotizadorRecord>();
  for (const r of existingActiveRecords) {
    existingByKey.set(normalizeCotizadorCodeKey(r.codigo, r.detalle, r.lista), r);
  }

  const newLabsSet = new Set<string>();
  const seenKeys = new Set<string>();
  const filasUnicas: CotizadorRecord[] = [];
  let filasLeidas = 0;
  let duplicadosEliminados = 0;
  let productosNuevos = 0;
  let costosActualizados = 0;
  let sinCambios = 0;

  for (let i = headerRowIdx + 1; i < matrix.length; i++) {
    const row = matrix[i] ?? [];
    const hasAnyValue = row.some((c) => c !== null && c !== undefined && String(c).trim() !== '');
    if (!hasAnyValue) continue;

    const detalle = cleanCellString(colDetalle >= 0 ? row[colDetalle] : '');
    const monodroga = cleanCellString(colMonodroga >= 0 ? row[colMonodroga] : '').toUpperCase();
    const codigo = cleanCellString(colCodigo >= 0 ? row[colCodigo] : '');
    const lista = cleanCellString(colLista >= 0 ? row[colLista] : '').toUpperCase();

    if (!detalle && !monodroga && !codigo) continue;
    filasLeidas += 1;

    const rawLab =
      colLab >= 0 && row[colLab] !== null && row[colLab] !== undefined
        ? String(row[colLab]).trim()
        : '';
    const laboratorio = applyEquivalence(rawLab, 'laboratorio', equivalences);
    const costo = colCosto >= 0 ? parseExcelNumber(row[colCosto]) : null;
    const filaExcel = i + 1;

    if (colCosto >= 0 && costo === null) {
      advertenciasPorFila.push({
        filaExcel,
        detalle: `Costo vacío o inválido para "${detalle || codigo || monodroga}".`,
      });
    } else if (costo !== null && costo <= 0) {
      advertenciasPorFila.push({
        filaExcel,
        detalle: `Costo menor o igual a 0 (${costo}) para "${detalle || codigo || monodroga}".`,
      });
    }

    const key = normalizeCotizadorCodeKey(codigo, detalle, lista);
    if (seenKeys.has(key)) {
      duplicadosEliminados += 1;
      continue;
    }
    seenKeys.add(key);

    if (laboratorio && !existingLabsSet.has(laboratorio)) {
      newLabsSet.add(laboratorio);
    }

    const prev = existingByKey.get(key);
    if (!prev) {
      productosNuevos += 1;
    } else {
      const prevCosto = prev.costo;
      const changed =
        (prevCosto === null && costo !== null) ||
        (prevCosto !== null && costo === null) ||
        (prevCosto !== null && costo !== null && Math.abs(prevCosto - costo) > 0.005);
      if (changed) {
        costosActualizados += 1;
      } else {
        sinCambios += 1;
      }
    }

    filasUnicas.push({
      id: `cot-${Date.now()}-${rand}-${i}`,
      cargaId: '',
      codigo,
      detalle,
      monodroga,
      monodrogaNorm: normalizeMonodrogaKey(monodroga),
      laboratorio,
      laboratorioOriginal: rawLab,
      lista,
      costo,
      vigente: true,
      fechaVigencia,
      filaExcel,
    });
  }

  const codigosNoVigentes = existingActiveRecords.filter(
    (r) => !seenKeys.has(normalizeCotizadorCodeKey(r.codigo, r.detalle, r.lista))
  ).length;

  if (duplicadosEliminados > 0) {
    advertencias.push(
      `Se omitieron ${duplicadosEliminados} filas duplicadas dentro del mismo archivo (se conservó la primera aparición).`
    );
  }
  if (codigosNoVigentes > 0) {
    advertencias.push(
      `${codigosNoVigentes} producto(s) vigentes de la carga anterior no figuran en este archivo y pasarán a estado "No vigente" (sin eliminarse del historial).`
    );
  }
  if (advertenciasPorFila.length > 0) {
    advertencias.push(
      `${advertenciasPorFila.length} fila(s) tienen costo vacío, inválido o menor/igual a cero.`
    );
  }
  if (columnasFaltantes.length > 0) {
    advertencias.push(
      `Columnas faltantes detectadas: ${columnasFaltantes.join(', ')}. Revisá el archivo antes de confirmar.`
    );
  }

  return {
    nombreArchivo: file.name,
    fechaVigencia,
    filasLeidas,
    filasUnicas,
    productosNuevos,
    costosActualizados,
    sinCambios,
    codigosNoVigentes,
    duplicadosEliminados,
    laboratoriosNuevos: Array.from(newLabsSet).sort((a, b) => a.localeCompare(b, 'es-AR')),
    columnasFaltantes,
    advertencias,
    advertenciasPorFila,
    mapeoColumnas,
  };
}

export function downloadCotizadorTemplate(): void {
  const sampleRows = [
    [
      'HOSPITALARIA',
      'MED-2001',
      'MONTELUKAST 10 MG COMP X 30',
      'MONTELUKAST',
      'DISPROF. X CO MONTPELLIER S.A',
      14200.5,
    ],
    [
      'HOSPITALARIA',
      'MED-2002',
      'INSULINA ASPARTICA 100 UI/ML LAP',
      'INSULINA ASPARTICA',
      'ROFINA SAICF X CUENTA Y ORDEN',
      37850,
    ],
    [
      'ESPECIAL',
      'MED-2003',
      'OMEPRAZOL 40 MG F.A. X 10',
      'OMEPRAZOL',
      'MONTE VERDE SA',
      9600,
    ],
  ];
  const ws = XLSX.utils.aoa_to_sheet([[...COTIZADOR_EXPECTED_HEADERS], ...sampleRows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'COTIZADOR');
  XLSX.writeFile(wb, 'Plantilla_COTIZADOR_META.xlsx');
}

export function exportCotizadorToExcel(records: CotizadorRecord[], cargaId: string | null): void {
  const rows = records.map((r) => ({
    Estado: r.vigente ? 'Vigente' : 'No vigente',
    Lista: r.lista,
    Codigo: r.codigo,
    Monodroga: r.monodroga,
    Detalle: r.detalle,
    Laboratorio: r.laboratorio,
    'Laboratorio Original': r.laboratorioOriginal,
    'Costo Estimativo ($)': r.costo ?? '',
    'Fecha Vigencia': formatDateAR(r.fechaVigencia),
    'carga_id': r.cargaId,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'COTIZADOR');
  const suffix = cargaId ? `_${cargaId}` : '';
  XLSX.writeFile(wb, `META_COTIZADOR${suffix}.xlsx`);
}

