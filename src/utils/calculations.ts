import {
  EnrichedTenderRecord,
  EquivalenceRule,
  FilterState,
  LabImprovementDetail,
  LabImprovementGroup,
  LostClassification,
  MarcaMonodrogaRecord,
  MarketReferenceEntry,
  OsfaFilterState,
  OsfaGroupBy,
  OsfaKPIs,
  OsfaRecord,
  OsfaSummaryRow,
  RentaMinimaRule,
  ResolvedRentaMinima,
  SourceFilterId,
  TenderRecord,
} from '../types';
import { formatCurrencyARS, formatPercentAR, MONTH_NAMES } from './format';

export const LAB1_MISSING_LABEL = 'N/A';
export const MIN_ANALYSIS_YEAR = 2026;
export const COSTO_ESTIMATIVO_NOTA =
  'Costo estimativo: calculado con descuento de base, sin consultar descuento actualizado al laboratorio.';

/**
 * 7 laboratories excluded from UI selectors while keeping every row and raw audit field intact.
 */
export const EXCLUDED_SELECTOR_LABORATORIES: readonly string[] = [
  'B-LIFE S.A.',
  'CONIFARMA',
  'DROGUERIA DROSER SA',
  'JUSTESA IMAGEN X CTA.GOBBI',
  'LABORATORIO PRETORIA SRL',
  'MERZ ARGENTINA SA',
  'TUTEUR S.A. (URUGUAY)',
];

const EXCLUDED_SELECTOR_LAB_KEYS = new Set(
  EXCLUDED_SELECTOR_LABORATORIES.map((name) =>
    name.replace(/^\*+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase()
  )
);

export function isExcludedSelectorLaboratory(name: string | null | undefined): boolean {
  if (!name) return false;
  const key = name.replace(/^\*+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
  return EXCLUDED_SELECTOR_LAB_KEYS.has(key);
}

const LAB1_EMPTY_TOKENS = new Set([
  '',
  'N/A',
  'NA',
  'N.A.',
  '-',
  '–',
  '—',
  '#N/A',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NAME?',
  '#NUM!',
  '#ERROR!',
  '#NULL!',
  'N/A (SIN DATO)',
  LAB1_MISSING_LABEL,
]);

export function normalizeTextKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Cleans laboratory names (LABORATORIO / Marcas-Monodrogas / identifiable LAB 1):
 * removes leading asterisks (e.g. "****"), collapses repeated spaces, trims and uppercases.
 * Always keep the untouched raw value in audit fields (*Original).
 */
export function cleanLaboratoryName(value: string): string {
  return value.replace(/^\*+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

export function normalizeLab1(rawValue: string | null | undefined): string {
  const cleaned = cleanLaboratoryName(rawValue ?? '');
  if (LAB1_EMPTY_TOKENS.has(cleaned)) return LAB1_MISSING_LABEL;
  return cleaned;
}

export function applyEquivalence(
  rawValue: string,
  tipo: 'cliente' | 'laboratorio',
  rules: EquivalenceRule[]
): string {
  const cleaned = tipo === 'laboratorio' ? cleanLaboratoryName(rawValue) : normalizeTextKey(rawValue);
  if (!cleaned) return '';
  const match = rules.find((rule) => {
    if (rule.tipo !== tipo) return false;
    const ruleKey =
      tipo === 'laboratorio'
        ? cleanLaboratoryName(rule.valorOriginal)
        : normalizeTextKey(rule.valorOriginal);
    return ruleKey === cleaned;
  });
  if (!match) return cleaned;
  return tipo === 'laboratorio'
    ? cleanLaboratoryName(match.valorNormalizado)
    : normalizeTextKey(match.valorNormalizado);
}

/**
 * Normalizes LAB 1 (strictly keeping "N/A" isolated for empty/N/A/dash/errors) and
 * applies laboratory cleaning + equivalence rules to identifiable winner labs.
 */
export function resolveLab1(
  rawValue: string | null | undefined,
  equivalences: EquivalenceRule[] = []
): string {
  const normalized = normalizeLab1(rawValue);
  if (normalized === LAB1_MISSING_LABEL) return LAB1_MISSING_LABEL;
  if (normalized === 'LAB 1') return 'LAB 1';
  if (equivalences.length === 0) return normalized;
  return applyEquivalence(normalized, 'laboratorio', equivalences);
}

/**
 * Builds the single deduplicated "Laboratorio" dropdown list combining normalized
 * LABORATORIO (META) and LAB 1 (winner), excluding the 7 removed labs and keeping
 * Bagó / Abbott / Roche / Aspen / Tuteur SACIFIA strictly separate and N/A at the end.
 */
export function buildUnifiedLaboratoriosList(records: EnrichedTenderRecord[]): string[] {
  const uniqueSet = new Set<string>();
  for (const row of records) {
    if (row.laboratorio && !isExcludedSelectorLaboratory(row.laboratorio)) {
      uniqueSet.add(row.laboratorio);
    }
    if (row.lab1 && !isExcludedSelectorLaboratory(row.lab1)) {
      uniqueSet.add(row.lab1);
    }
  }
  uniqueSet.add(LAB1_MISSING_LABEL);
  return Array.from(uniqueSet).sort((a, b) => {
    if (a === LAB1_MISSING_LABEL) return 1;
    if (b === LAB1_MISSING_LABEL) return -1;
    return a.localeCompare(b, 'es-AR');
  });
}

/**
 * Unified laboratory participation filter:
 * - "N/A" matches rows where the comparative does not specify a winning lab (LAB 1).
 * - Any named lab matches rows where it participated as META quoted lab OR winning LAB 1.
 */
export function matchesUnifiedLaboratorio(
  row: Pick<EnrichedTenderRecord, 'laboratorio' | 'lab1'>,
  selectedLab: string
): boolean {
  if (!selectedLab) return true;
  if (selectedLab === LAB1_MISSING_LABEL) {
    return row.lab1 === LAB1_MISSING_LABEL;
  }
  return row.laboratorio === selectedLab || row.lab1 === selectedLab;
}

/**
 * Builds the cleaned, deduplicated "Laboratorio" dropdown list from product LABORATORIO values,
 * excluding the 7 removed labs and N/A (keeping Bagó/Abbott/Roche/Aspen/Tuteur SACIFIA separate).
 */
export function buildProductLaboratoriosList(records: EnrichedTenderRecord[]): string[] {
  const uniqueSet = new Set<string>();
  for (const row of records) {
    if (
      row.laboratorio &&
      row.laboratorio !== LAB1_MISSING_LABEL &&
      !isExcludedSelectorLaboratory(row.laboratorio)
    ) {
      uniqueSet.add(row.laboratorio);
    }
  }
  return Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, 'es-AR'));
}

/**
 * Builds the dynamic "Ganador" dropdown list from real winners/bidders present in the loaded
 * file (LAB 1 and GANADOR columns), deduplicated, sorted alphabetically, keeping META clearly
 * selectable and N/A isolated at the end.
 */
export function buildUniqueGanadoresList(records: EnrichedTenderRecord[]): string[] {
  const uniqueSet = new Set<string>();
  for (const row of records) {
    const rawGanador = normalizeTextKey(row.ganador || '');
    if (rawGanador && !LAB1_EMPTY_TOKENS.has(rawGanador)) {
      uniqueSet.add(rawGanador);
    }
    const rawLab1 = normalizeTextKey(row.lab1 || '');
    if (rawLab1 && !LAB1_EMPTY_TOKENS.has(rawLab1)) {
      uniqueSet.add(rawLab1);
    }
  }
  uniqueSet.add(LAB1_MISSING_LABEL);
  return Array.from(uniqueSet).sort((a, b) => {
    if (a === LAB1_MISSING_LABEL) return 1;
    if (b === LAB1_MISSING_LABEL) return -1;
    return a.localeCompare(b, 'es-AR');
  });
}

/**
 * Matches the "Ganador" filter against LAB 1 / GANADOR columns:
 * - "N/A": rows without a specified winner/LAB 1.
 * - "META": all rows won by META.
 * - Any other name: matches normalized LAB 1 or GANADOR.
 */
export function matchesGanadorFilter(
  row: Pick<EnrichedTenderRecord, 'ganador' | 'lab1' | 'ganado'>,
  selectedGanador: string
): boolean {
  if (!selectedGanador) return true;
  const key = normalizeTextKey(selectedGanador);
  if (key === LAB1_MISSING_LABEL) {
    const ganNorm = normalizeTextKey(row.ganador || '');
    return row.lab1 === LAB1_MISSING_LABEL || !ganNorm || LAB1_EMPTY_TOKENS.has(ganNorm);
  }
  if (key === 'META') {
    return (
      row.ganado ||
      normalizeTextKey(row.ganador || '') === 'META' ||
      normalizeTextKey(row.lab1 || '') === 'META'
    );
  }
  return (
    normalizeTextKey(row.lab1 || '') === key ||
    normalizeTextKey(row.ganador || '') === key
  );
}

export function buildUniqueClientsList(
  records: TenderRecord[],
  equivalences: EquivalenceRule[]
): string[] {
  const uniqueSet = new Set<string>();
  for (const row of records) {
    const raw = row.nombreClienteOriginal || row.nombreCliente || '';
    const normalized = applyEquivalence(raw, 'cliente', equivalences);
    if (normalized) {
      uniqueSet.add(normalized);
    }
  }
  return Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, 'es-AR'));
}

export interface ClientAuditEntry {
  nombreCliente: string;
  registros: number;
  procesos: number;
  originales: string[];
}

export function buildClientSummary(
  records: TenderRecord[],
  equivalences: EquivalenceRule[]
): ClientAuditEntry[] {
  const map = new Map<
    string,
    { registros: number; procesos: Set<string>; originales: Set<string> }
  >();

  for (const row of records) {
    const raw = row.nombreClienteOriginal || row.nombreCliente || '';
    const normalized = applyEquivalence(raw, 'cliente', equivalences);
    if (!normalized) continue;
    const entry = map.get(normalized) ?? {
      registros: 0,
      procesos: new Set<string>(),
      originales: new Set<string>(),
    };
    entry.registros += 1;
    if (row.proceso) entry.procesos.add(row.proceso);
    const cleanedRaw = normalizeTextKey(raw);
    if (cleanedRaw && cleanedRaw !== normalized) {
      entry.originales.add(cleanedRaw);
    }
    map.set(normalized, entry);
  }

  return Array.from(map.entries())
    .map(([nombreCliente, data]) => ({
      nombreCliente,
      registros: data.registros,
      procesos: data.procesos.size,
      originales: Array.from(data.originales).sort((a, b) => a.localeCompare(b, 'es-AR')),
    }))
    .sort((a, b) => a.nombreCliente.localeCompare(b.nombreCliente, 'es-AR'));
}

export function enrichRecords(
  records: TenderRecord[],
  rentaMinima: number,
  equivalences: EquivalenceRule[] = []
): EnrichedTenderRecord[] {
  return records.map((row) => {
    const nombreClienteOriginal = row.nombreClienteOriginal || row.nombreCliente || '';
    const nombreCliente =
      equivalences.length > 0
        ? applyEquivalence(nombreClienteOriginal, 'cliente', equivalences)
        : normalizeTextKey(row.nombreCliente);
    const laboratorioOriginal = row.laboratorioOriginal || row.laboratorio || '';
    const laboratorio =
      equivalences.length > 0
        ? applyEquivalence(laboratorioOriginal, 'laboratorio', equivalences)
        : normalizeTextKey(row.laboratorio);
    const ganado = normalizeTextKey(row.ganador) === 'META';
    const lab1Original = row.lab1Original !== undefined ? row.lab1Original : row.lab1 ?? '';
    const lab1 = resolveLab1(lab1Original, equivalences);

    // Quality check: "Revisar precio" (ruled strictly by PCIO 1; missing LAB 1 NEVER triggers this flag)
    const motivosPrecio: string[] = [];
    if (row.pcio1 === null || row.pcio1 === undefined || !Number.isFinite(row.pcio1) || row.pcio1 <= 0) {
      motivosPrecio.push('PCIO 1 vacío o inválido');
    } else if (row.pcioVenta !== null && row.pcioVenta > 0) {
      if (row.pcio1 > 2 * row.pcioVenta) {
        motivosPrecio.push('PCIO 1 mayor al doble de Pcio VENTA (> 2×)');
      }
      if (row.pcio1 < 0.5 * row.pcioVenta) {
        motivosPrecio.push('PCIO 1 menor a la mitad de Pcio VENTA (< 0,5×)');
      }
    }
    const revisarPrecio = motivosPrecio.length > 0;

    // Quality check: "Revisar cantidad"
    const motivosCantidad: string[] = [];
    if (
      row.precioTotal !== null &&
      row.pcioVenta !== null &&
      row.pcioVenta > 0 &&
      (row.cEnv !== null || row.cUnit !== null)
    ) {
      const expectedEnv = row.cEnv !== null ? row.cEnv * row.pcioVenta : null;
      const expectedUnit = row.cUnit !== null ? row.cUnit * row.pcioVenta : null;
      const tolEnv = expectedEnv !== null ? Math.max(1, Math.abs(expectedEnv) * 0.005) : 0;
      const tolUnit = expectedUnit !== null ? Math.max(1, Math.abs(expectedUnit) * 0.005) : 0;

      const matchesEnv = expectedEnv !== null && Math.abs(row.precioTotal - expectedEnv) <= tolEnv;
      const matchesUnit = expectedUnit !== null && Math.abs(row.precioTotal - expectedUnit) <= tolUnit;

      if (!matchesEnv && !matchesUnit) {
        motivosCantidad.push(
          'Precio Total no coincide con C. ENV × Pcio VENTA ni con C.UNIT × Pcio VENTA'
        );
      }
    }
    const revisarCantidad = motivosCantidad.length > 0;

    // Dynamic calculations (NEVER using Excel R[%])
    const rentaActual =
      row.pcioVenta !== null && row.pcioVenta > 0 && row.costoMeta !== null
        ? (row.pcioVenta - row.costoMeta) / row.pcioVenta
        : null;

    // Excluded if revisarPrecio is true
    const diferenciaVs1 =
      !revisarPrecio && row.pcioVenta !== null && row.pcio1 !== null && row.pcio1 > 0
        ? row.pcioVenta / row.pcio1 - 1
        : null;

    const rentaObjetivo =
      !revisarPrecio && row.pcio1 !== null && row.pcio1 > 0 && row.costoMeta !== null
        ? (row.pcio1 - row.costoMeta) / row.pcio1
        : null;

    const importeAPrecioGanador =
      !revisarPrecio &&
      row.precioTotal !== null &&
      row.pcioVenta !== null &&
      row.pcioVenta > 0 &&
      row.pcio1 !== null &&
      row.pcio1 > 0
        ? row.precioTotal * (row.pcio1 / row.pcioVenta)
        : null;

    const perdidoMenos1Pct =
      !ganado &&
      !revisarPrecio &&
      diferenciaVs1 !== null &&
      diferenciaVs1 > 0 &&
      diferenciaVs1 < 0.01;

    // Lost classification for Executive Report & Lab Request
    let clasificacionPerdido: LostClassification | null = null;
    if (!ganado) {
      if (revisarPrecio) {
        clasificacionPerdido = 'Revisar datos';
      } else if (row.pcio1 !== null && row.pcioVenta !== null && row.pcio1 < row.pcioVenta) {
        if (rentaObjetivo !== null && rentaObjetivo >= rentaMinima) {
          clasificacionPerdido = 'Bajar nuestro precio';
        } else {
          clasificacionPerdido = 'Pedir mejora al laboratorio';
        }
      } else {
        clasificacionPerdido = 'Otra causa';
      }
    }

    return {
      ...row,
      nombreCliente,
      nombreClienteOriginal,
      laboratorio,
      laboratorioOriginal,
      lab1,
      lab1Original,
      ganado,
      revisarPrecio,
      motivosPrecio,
      revisarCantidad,
      motivosCantidad,
      tieneAlerta: revisarPrecio || revisarCantidad,
      diferenciaVs1,
      rentaActual,
      rentaObjetivo,
      importeAPrecioGanador,
      perdidoMenos1Pct,
      clasificacionPerdido,
    };
  });
}

/**
 * Resolves the default minimum profitability for the current scope.
 * Precedence: (source + client) -> (source default) -> global default.
 * Always picks the newest entry (rules stored newest-first or sorted by fecha).
 */
export function resolveDefaultRentaMinima(
  activeSource: SourceFilterId,
  cliente: string,
  globalRentaMinima: number,
  rules: RentaMinimaRule[]
): ResolvedRentaMinima {
  if (activeSource === 'todas' || rules.length === 0) {
    return { valor: globalRentaMinima, alcance: 'global' };
  }

  const normalizedClient = cliente ? normalizeTextKey(cliente) : '';
  const sorted = [...rules].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  if (normalizedClient) {
    const exactMatch = sorted.find(
      (r) =>
        r.source === activeSource &&
        r.cliente !== '' &&
        normalizeTextKey(r.cliente) === normalizedClient
    );
    if (exactMatch) {
      return { valor: exactMatch.valor, alcance: 'cliente_base', rule: exactMatch };
    }
  }

  const sourceMatch = sorted.find((r) => r.source === activeSource && r.cliente === '');
  if (sourceMatch) {
    return { valor: sourceMatch.valor, alcance: 'base', rule: sourceMatch };
  }

  return { valor: globalRentaMinima, alcance: 'global' };
}

/**
 * Pure threshold recalculation for Dashboard scenario simulation.
 * NEVER alters raw data, base KPIs, LAB 1 ("N/A (SIN DATO)"), or "Revisar precio" exclusions.
 */
export function recalculateRowsForThreshold(
  rows: EnrichedTenderRecord[],
  rentaMinima: number
): EnrichedTenderRecord[] {
  return rows.map((row) => {
    if (row.ganado) return row;

    let clasificacionPerdido: LostClassification;
    if (row.revisarPrecio) {
      clasificacionPerdido = 'Revisar datos';
    } else if (row.pcio1 !== null && row.pcioVenta !== null && row.pcio1 < row.pcioVenta) {
      if (row.rentaObjetivo !== null && row.rentaObjetivo >= rentaMinima) {
        clasificacionPerdido = 'Bajar nuestro precio';
      } else {
        clasificacionPerdido = 'Pedir mejora al laboratorio';
      }
    } else {
      clasificacionPerdido = 'Otra causa';
    }

    if (clasificacionPerdido === row.clasificacionPerdido) return row;
    return { ...row, clasificacionPerdido };
  });
}

export function filterRecords(
  records: EnrichedTenderRecord[],
  filters: FilterState
): EnrichedTenderRecord[] {
  const search = filters.busqueda.trim().toLowerCase();
  return records.filter((row) => {
    if (filters.cliente && row.nombreCliente !== filters.cliente) return false;
    if (filters.laboratorio && row.laboratorio !== filters.laboratorio) return false;
    if (filters.ganador && !matchesGanadorFilter(row, filters.ganador)) return false;
    if (filters.lab1 && row.lab1 !== filters.lab1) return false;
    if (filters.anio !== 'TODOS' && row.anio !== filters.anio) return false;
    if (filters.meses.length > 0 && !filters.meses.includes(row.mes)) return false;
    if (filters.resultado === 'GANADOS' && !row.ganado) return false;
    if (filters.resultado === 'PERDIDOS' && row.ganado) return false;
    if (search) {
      const hay = `${row.detalle} ${row.monodroga} ${row.codigo} ${row.proceso}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

export interface DashboardMetrics {
  procesos: number;
  cotizados: number;
  ganados: number;
  perdidos: number;
  efectividad: number;
  totalOfertado: number;
  importeGanado: number;
  importePerdido: number;
  fechaMin: string | null;
  fechaMax: string | null;
  perdidosRentaPositiva: number;
  perdidosRentaNegativa: number;
  perdidosMenos1Pct: number;
  excluidosPrecio: number;
  primerosPuestos: { oferente: string; cantidad: number; esMeta: boolean }[];
  rankingLab1: { lab1: string; cantidad: number; esSinDato: boolean }[];
  mensual: {
    key: string;
    label: string;
    anio: number;
    mes: number;
    ganados: number;
    perdidos: number;
  }[];
  ganadosTabla: EnrichedTenderRecord[];
  perdidosMinimaTabla: EnrichedTenderRecord[];
  clasificaciones: Record<LostClassification, number>;
}

export function computeDashboardMetrics(rows: EnrichedTenderRecord[]): DashboardMetrics {
  const procesosSet = new Set<string>();
  let ganados = 0;
  let perdidos = 0;
  let totalOfertado = 0;
  let importeGanado = 0;
  let importePerdido = 0;
  let fechaMin: string | null = null;
  let fechaMax: string | null = null;
  let perdidosRentaPositiva = 0;
  let perdidosRentaNegativa = 0;
  let perdidosMenos1Pct = 0;
  let excluidosPrecio = 0;

  const winnerMap = new Map<string, number>();
  const lab1Map = new Map<string, number>();
  const monthlyMap = new Map<string, { anio: number; mes: number; ganados: number; perdidos: number }>();

  const clasificaciones: Record<LostClassification, number> = {
    'Bajar nuestro precio': 0,
    'Pedir mejora al laboratorio': 0,
    'Otra causa': 0,
    'Revisar datos': 0,
  };

  for (const row of rows) {
    procesosSet.add(row.proceso);
    const total = row.precioTotal ?? 0;
    totalOfertado += total;

    if (row.fApertura) {
      if (!fechaMin || row.fApertura < fechaMin) fechaMin = row.fApertura;
      if (!fechaMax || row.fApertura > fechaMax) fechaMax = row.fApertura;
    }

    const winnerName = row.ganador || 'SIN INFORMAR';
    winnerMap.set(winnerName, (winnerMap.get(winnerName) ?? 0) + 1);

    const lab1Name = normalizeLab1(row.lab1);
    lab1Map.set(lab1Name, (lab1Map.get(lab1Name) ?? 0) + 1);

    const mKey = `${row.anio}-${String(row.mes).padStart(2, '0')}`;
    const mEntry = monthlyMap.get(mKey) ?? { anio: row.anio, mes: row.mes, ganados: 0, perdidos: 0 };

    if (row.ganado) {
      ganados += 1;
      importeGanado += total;
      mEntry.ganados += 1;
    } else {
      perdidos += 1;
      importePerdido += total;
      mEntry.perdidos += 1;

      if (row.clasificacionPerdido) {
        clasificaciones[row.clasificacionPerdido] += 1;
      }

      if (row.revisarPrecio) {
        excluidosPrecio += 1;
      } else {
        if (row.rentaObjetivo !== null) {
          if (row.rentaObjetivo > 0) perdidosRentaPositiva += 1;
          else if (row.rentaObjetivo < 0) perdidosRentaNegativa += 1;
        }
        if (row.perdidoMenos1Pct) {
          perdidosMenos1Pct += 1;
        }
      }
    }
    monthlyMap.set(mKey, mEntry);
  }

  const primerosPuestos = Array.from(winnerMap.entries())
    .map(([oferente, cantidad]) => ({
      oferente,
      cantidad,
      esMeta: oferente === 'META',
    }))
    .sort((a, b) => b.cantidad - a.cantidad || (a.esMeta ? -1 : 1));

  const rankingLab1 = Array.from(lab1Map.entries())
    .map(([lab1, cantidad]) => ({
      lab1,
      cantidad,
      esSinDato: lab1 === LAB1_MISSING_LABEL,
    }))
    .sort((a, b) => b.cantidad - a.cantidad || (a.esSinDato ? 1 : b.esSinDato ? -1 : a.lab1.localeCompare(b.lab1, 'es-AR')));

  const mensual = Array.from(monthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, item]) => ({
      key,
      label: `${MONTH_NAMES[item.mes]?.slice(0, 3) ?? item.mes} ${String(item.anio).slice(-2)}`,
      anio: item.anio,
      mes: item.mes,
      ganados: item.ganados,
      perdidos: item.perdidos,
    }));

  const ganadosTabla = rows
    .filter((r) => r.ganado)
    .sort((a, b) => (b.precioTotal ?? 0) - (a.precioTotal ?? 0));

  const perdidosMinimaTabla = rows
    .filter((r) => r.perdidoMenos1Pct)
    .sort((a, b) => (a.diferenciaVs1 ?? 0) - (b.diferenciaVs1 ?? 0));

  return {
    procesos: procesosSet.size,
    cotizados: rows.length,
    ganados,
    perdidos,
    efectividad: rows.length > 0 ? ganados / rows.length : 0,
    totalOfertado,
    importeGanado,
    importePerdido,
    fechaMin,
    fechaMax,
    perdidosRentaPositiva,
    perdidosRentaNegativa,
    perdidosMenos1Pct,
    excluidosPrecio,
    primerosPuestos,
    rankingLab1,
    mensual,
    ganadosTabla,
    perdidosMinimaTabla,
    clasificaciones,
  };
}

export interface ExecutiveSummaryNarrative {
  resultadoPeriodo: string;
  evolucionAnterior: string;
  principalesCompetidores: string;
  topPerdidos: EnrichedTenderRecord[];
  accionesSugeridas: string[];
}

export function buildExecutiveSummary(
  filteredRows: EnrichedTenderRecord[],
  allRows: EnrichedTenderRecord[],
  filters: FilterState,
  metrics: DashboardMetrics,
  rentaMinima: number,
  sourceLabel?: string
): ExecutiveSummaryNarrative {
  const clientLabel = filters.cliente || sourceLabel || 'todos los clientes seleccionados';
  const periodLabel =
    filters.anio === 'TODOS' ? `todos los años vigentes (desde ${MIN_ANALYSIS_YEAR})` : `el año ${filters.anio}`;

  const resultadoPeriodo =
    metrics.cotizados === 0
      ? `Sin datos reales en el archivo para los filtros seleccionados (vigencia desde ${MIN_ANALYSIS_YEAR}).`
      : `Para ${clientLabel} en ${periodLabel}, se cotizaron ${metrics.cotizados} renglones en ${metrics.procesos} procesos por un total ofertado de ${formatCurrencyARS(metrics.totalOfertado)}. Droguería META resultó adjudicataria en ${metrics.ganados} renglones (${formatPercentAR(metrics.efectividad)} de efectividad) por ${formatCurrencyARS(metrics.importeGanado)}, y no adjudicó ${metrics.perdidos} renglones por ${formatCurrencyARS(metrics.importePerdido)}.`;

  // Strictly forbid interannual comparison against years prior to MIN_ANALYSIS_YEAR (2026)
  const yearsInScope = Array.from(
    new Set(allRows.filter((r) => r.anio >= MIN_ANALYSIS_YEAR).map((r) => r.anio))
  ).sort((a, b) => a - b);

  let evolucionAnterior = `Sin datos reales en el archivo para comparar con un período anterior dentro de la vigencia desde ${MIN_ANALYSIS_YEAR} en adelante.`;
  if (filters.anio === 'TODOS') {
    if (yearsInScope.length >= 2) {
      const latestYear = yearsInScope[yearsInScope.length - 1];
      const prevYear = yearsInScope[yearsInScope.length - 2];
      const matchCommon = (r: EnrichedTenderRecord) => {
        if (filters.cliente && r.nombreCliente !== filters.cliente) return false;
        if (filters.laboratorio && r.laboratorio !== filters.laboratorio) return false;
        if (filters.ganador && !matchesGanadorFilter(r, filters.ganador)) return false;
        if (filters.lab1 && r.lab1 !== filters.lab1) return false;
        if (filters.meses.length > 0 && !filters.meses.includes(r.mes)) return false;
        return true;
      };
      const prevRows = allRows.filter((r) => r.anio === prevYear && matchCommon(r));
      const currRows = allRows.filter((r) => r.anio === latestYear && matchCommon(r));
      if (prevRows.length === 0 || currRows.length === 0) {
        evolucionAnterior = `Sin datos reales en el archivo para comparar ${prevYear} contra ${latestYear} con los filtros seleccionados.`;
      } else {
        const prevMetrics = computeDashboardMetrics(prevRows);
        const currMetrics = computeDashboardMetrics(currRows);
        const diffEf = (currMetrics.efectividad - prevMetrics.efectividad) * 100;
        const diffSign = diffEf >= 0 ? '+' : '';
        evolucionAnterior = `Entre ${prevYear} y ${latestYear} (mismos filtros, ambos ≥ ${MIN_ANALYSIS_YEAR}), la efectividad pasó de ${formatPercentAR(prevMetrics.efectividad)} (${prevMetrics.ganados}/${prevMetrics.cotizados}) a ${formatPercentAR(currMetrics.efectividad)} (${currMetrics.ganados}/${currMetrics.cotizados}), variación de ${diffSign}${diffEf.toFixed(1).replace('.', ',')} puntos porcentuales.`;
      }
    }
  } else {
    const prevYear = filters.anio - 1;
    if (prevYear < MIN_ANALYSIS_YEAR) {
      evolucionAnterior = `Sin datos reales en el archivo para comparación interanual: el análisis vigente comienza en ${MIN_ANALYSIS_YEAR} y no se compara frente a años anteriores (${prevYear}).`;
    } else {
      const prevRows = allRows.filter((r) => {
        if (r.anio !== prevYear) return false;
        if (filters.cliente && r.nombreCliente !== filters.cliente) return false;
        if (filters.laboratorio && r.laboratorio !== filters.laboratorio) return false;
        if (filters.ganador && !matchesGanadorFilter(r, filters.ganador)) return false;
        if (filters.lab1 && r.lab1 !== filters.lab1) return false;
        if (filters.meses.length > 0 && !filters.meses.includes(r.mes)) return false;
        return true;
      });
      if (prevRows.length === 0) {
        evolucionAnterior = `Sin datos reales en el archivo en ${prevYear} para los mismos filtros; no se calcula variación interanual.`;
      } else {
        const prevMetrics = computeDashboardMetrics(prevRows);
        const diffEf = (metrics.efectividad - prevMetrics.efectividad) * 100;
        const diffSign = diffEf >= 0 ? '+' : '';
        evolucionAnterior = `En ${prevYear} (mismos filtros) se cotizaron ${prevMetrics.cotizados} renglones (${prevMetrics.ganados} ganados, efectividad ${formatPercentAR(prevMetrics.efectividad)}, ganado ${formatCurrencyARS(prevMetrics.importeGanado)}). En ${filters.anio}, la efectividad varió ${diffSign}${diffEf.toFixed(1).replace('.', ',')} puntos porcentuales.`;
      }
    }
  }

  const competidores = metrics.primerosPuestos.filter((p) => !p.esMeta).slice(0, 3);
  const principalesCompetidores =
    competidores.length === 0
      ? 'No se registran competidores adjudicatarios en la selección actual.'
      : `Los principales competidores que desplazaron a META fueron: ${competidores
          .map((c) => `${c.oferente} (${c.cantidad} ${c.cantidad === 1 ? 'renglón' : 'renglones'})`)
          .join(', ')}.`;

  const topPerdidos = filteredRows
    .filter((r) => !r.ganado)
    .sort((a, b) => (b.precioTotal ?? 0) - (a.precioTotal ?? 0))
    .slice(0, 5);

  const accionesSugeridas: string[] = [];
  if (metrics.clasificaciones['Bajar nuestro precio'] > 0) {
    accionesSugeridas.push(
      `Revisar margen comercial en ${metrics.clasificaciones['Bajar nuestro precio']} renglones perdidos donde la renta objetivo supera la renta mínima (${formatPercentAR(rentaMinima, 0)}): existe espacio para ajustar el precio de oferta.`
    );
  }
  if (metrics.clasificaciones['Pedir mejora al laboratorio'] > 0) {
    accionesSugeridas.push(
      `Gestionar mejora de costo ante proveedores en ${metrics.clasificaciones['Pedir mejora al laboratorio']} renglones perdidos cuya renta objetivo quedó por debajo del ${formatPercentAR(rentaMinima, 0)}.`
    );
  }
  if (metrics.perdidosMenos1Pct > 0) {
    accionesSugeridas.push(
      `Priorizar ${metrics.perdidosMenos1Pct} renglones perdidos por menos del 1% frente al precio ganador para definir topes de cierre en próximas licitaciones.`
    );
  }
  if (metrics.excluidosPrecio > 0) {
    accionesSugeridas.push(
      `Auditar en la sección "Revisar datos" los ${metrics.excluidosPrecio} renglones marcados con alerta de precio antes de usarlos en negociaciones.`
    );
  }
  if (accionesSugeridas.length === 0) {
    accionesSugeridas.push('Mantener el seguimiento de aperturas y actualizar la base tras cada adjudicación.');
  }

  return {
    resultadoPeriodo,
    evolucionAnterior,
    principalesCompetidores,
    topPerdidos,
    accionesSugeridas,
  };
}

/**
 * STRICT CONFIDENTIALITY: Aggregates ONLY rows classified as "Pedir mejora al laboratorio"
 * for the selected laboratory and period. Never leaks Pcio VENTA or internal margins.
 */
export function buildLabImprovementGroups(
  allRows: EnrichedTenderRecord[],
  laboratorio: string,
  anio: number | 'TODOS',
  meses: number[],
  rentaMinima: number,
  clienteFilter = ''
): LabImprovementGroup[] {
  if (!laboratorio) return [];

  // Strict exclusion of other supplier laboratories (filters strictly by our `laboratorio`).
  // Rows with valid `PCIO 1` and `costoMeta` are NEVER discarded just because `LAB 1` is "N/A (SIN DATO)".
  const eligible = allRows.filter((r) => {
    if (r.laboratorio !== laboratorio) return false;
    if (clienteFilter && r.nombreCliente !== clienteFilter) return false;
    if (anio !== 'TODOS' && r.anio !== anio) return false;
    if (meses.length > 0 && !meses.includes(r.mes)) return false;
    if (r.clasificacionPerdido !== 'Pedir mejora al laboratorio') return false;
    if (r.pcio1 === null || r.pcio1 <= 0 || r.costoMeta === null || r.costoMeta <= 0) return false;
    return true;
  });

  const groupMap = new Map<
    string,
    {
      codigo: string;
      detalle: string;
      monodroga: string;
      laboratorio: string;
      cantidadTotal: number;
      vecesPerdido: number;
      sumCostoActualWeighted: number;
      sumCostoNecesarioWeighted: number;
      sumPcio1Weighted: number;
      pcio1Minimo: number;
      importeEnJuego: number;
      clientesSet: Set<string>;
      procesosSet: Set<string>;
      weightTotal: number;
      perdidasDetalle: LabImprovementDetail[];
    }
  >();

  for (const row of eligible) {
    const qty = row.cEnv && row.cEnv > 0 ? row.cEnv : row.cUnit && row.cUnit > 0 ? row.cUnit : 1;
    const key = `${row.codigo || 'SIN-COD'}::${normalizeTextKey(row.detalle)}`;
    const costoNecesario = (row.pcio1 as number) * (1 - rentaMinima);
    // Importe en juego based on winning market price × qty (does NOT expose our Pcio VENTA!)
    const importeFila = (row.pcio1 as number) * qty;

    const existing = groupMap.get(key) ?? {
      codigo: row.codigo || '—',
      detalle: row.detalle,
      monodroga: row.monodroga,
      laboratorio: row.laboratorio,
      cantidadTotal: 0,
      vecesPerdido: 0,
      sumCostoActualWeighted: 0,
      sumCostoNecesarioWeighted: 0,
      sumPcio1Weighted: 0,
      pcio1Minimo: row.pcio1 as number,
      importeEnJuego: 0,
      clientesSet: new Set<string>(),
      procesosSet: new Set<string>(),
      weightTotal: 0,
      perdidasDetalle: [],
    };

    existing.cantidadTotal += qty;
    existing.vecesPerdido += 1;
    existing.sumCostoActualWeighted += (row.costoMeta as number) * qty;
    existing.sumCostoNecesarioWeighted += costoNecesario * qty;
    existing.sumPcio1Weighted += (row.pcio1 as number) * qty;
    existing.pcio1Minimo = Math.min(existing.pcio1Minimo, row.pcio1 as number);
    existing.importeEnJuego += importeFila;
    existing.clientesSet.add(row.nombreCliente);
    existing.procesosSet.add(row.proceso);
    existing.weightTotal += qty;
    existing.perdidasDetalle.push({
      id: row.id,
      fApertura: row.fApertura,
      proceso: row.proceso,
      r: row.r,
      cliente: row.nombreCliente,
      cantidad: qty,
      costoActual: row.costoMeta as number,
      costoNecesario,
      pcio1: row.pcio1 as number,
      importe: importeFila,
      source: row.source,
    });

    groupMap.set(key, existing);
  }

  return Array.from(groupMap.entries())
    .map(([key, g]) => {
      const w = g.weightTotal || 1;
      const costoActualPromedio = g.sumCostoActualWeighted / w;
      const costoNecesarioPromedio = g.sumCostoNecesarioWeighted / w;
      const descuentoSolicitado =
        costoActualPromedio > 0 ? 1 - costoNecesarioPromedio / costoActualPromedio : 0;
      const perdidasDetalle = [...g.perdidasDetalle].sort((a, b) =>
        (b.fApertura || '').localeCompare(a.fApertura || '')
      );

      return {
        key,
        codigo: g.codigo,
        detalle: g.detalle,
        monodroga: g.monodroga,
        laboratorio: g.laboratorio,
        cantidadTotal: g.cantidadTotal,
        vecesPerdido: g.vecesPerdido,
        costoActualPromedio,
        costoNecesarioPromedio,
        descuentoSolicitado,
        importeEnJuego: g.importeEnJuego,
        clientesUnicos: Array.from(g.clientesSet),
        pcio1Promedio: g.sumPcio1Weighted / w,
        pcio1Minimo: g.pcio1Minimo,
        procesos: Array.from(g.procesosSet),
        perdidasDetalle,
      };
    })
    .sort((a, b) => b.importeEnJuego - a.importeEnJuego);
}

/**
 * Normalizes OSFA "Tipo" column (trim + collapse spaces + uppercase, e.g. "ac" / "AC " -> "AC").
 */
export function normalizeOsfaTipo(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/**
 * Official OSFA adjudication rule:
 * - Adjudicado: $$ Adjudicado > 0 AND OC IOSFA (trimmed/uppercase) !== "NO ADJUDICADO"
 * - No Adjudicado: $$ Adjudicado == 0 (or <= 0) OR OC IOSFA === "NO ADJUDICADO"
 */
export function classifyOsfaAdjudicado(
  montoAdjudicado: number,
  ocIosfa: string | null | undefined
): boolean {
  const ocNorm = (ocIosfa ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (ocNorm === 'NO ADJUDICADO') return false;
  return Number.isFinite(montoAdjudicado) && montoAdjudicado > 0;
}

export function filterOsfaRecords(
  records: OsfaRecord[],
  filters: OsfaFilterState
): OsfaRecord[] {
  const q = filters.busqueda.trim().toLowerCase();
  return records.filter((r) => {
    if (r.anio < MIN_ANALYSIS_YEAR) return false;
    if (filters.estado === 'ADJUDICADO' && !r.adjudicado) return false;
    if (filters.estado === 'NO_ADJUDICADO' && r.adjudicado) return false;
    if (filters.laboratorio && r.laboratorio !== filters.laboratorio) return false;
    if (filters.monodroga && r.monodroga !== filters.monodroga) return false;
    if (filters.anio !== 'TODOS' && r.anio !== filters.anio) return false;
    if (filters.mesPlanilla !== 'TODOS' && r.mesPlanilla !== filters.mesPlanilla) return false;
    if (filters.fechaDesde && r.diaPlanilla && r.diaPlanilla < filters.fechaDesde) return false;
    if (filters.fechaHasta && r.diaPlanilla && r.diaPlanilla > filters.fechaHasta) return false;
    if (q) {
      const hay = `${r.compulsa} ${r.detalle} ${r.ocIosfa} ${r.monodroga} ${r.laboratorio}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function computeOsfaKPIs(rows: OsfaRecord[]): OsfaKPIs {
  const totalRenglones = rows.length;
  let adjudicados = 0;
  let noAdjudicados = 0;
  let montoTotalCotizado = 0;
  let montoTotalAdjudicado = 0;
  let cantidadTotalCotizada = 0;
  let sumCantCount = 0;
  let sumImporte = 0;
  let sumImporteCount = 0;
  let sumTotalCot = 0;
  let sumTotalCotCount = 0;

  for (const r of rows) {
    if (r.adjudicado) {
      adjudicados += 1;
      montoTotalAdjudicado += r.montoAdjudicado > 0 ? r.montoAdjudicado : 0;
    } else {
      noAdjudicados += 1;
    }
    if (r.totalCotizado !== null && Number.isFinite(r.totalCotizado)) {
      montoTotalCotizado += r.totalCotizado;
      sumTotalCot += r.totalCotizado;
      sumTotalCotCount += 1;
    }
    if (r.cantidad !== null && Number.isFinite(r.cantidad)) {
      cantidadTotalCotizada += r.cantidad;
      sumCantCount += 1;
    }
    if (r.importe !== null && Number.isFinite(r.importe)) {
      sumImporte += r.importe;
      sumImporteCount += 1;
    }
  }

  return {
    totalRenglones,
    adjudicados,
    noAdjudicados,
    pctAdjudicados: totalRenglones > 0 ? adjudicados / totalRenglones : 0,
    pctNoAdjudicados: totalRenglones > 0 ? noAdjudicados / totalRenglones : 0,
    montoTotalCotizado,
    montoTotalAdjudicado,
    efectividadPesos: montoTotalCotizado > 0 ? montoTotalAdjudicado / montoTotalCotizado : 0,
    cantidadTotalCotizada,
    promedioCantidad: sumCantCount > 0 ? cantidadTotalCotizada / sumCantCount : 0,
    promedioImporteUnitario: sumImporteCount > 0 ? sumImporte / sumImporteCount : 0,
    promedioTotalCotizado: sumTotalCotCount > 0 ? sumTotalCot / sumTotalCotCount : 0,
    promedioAdjudicadoSobreAdj: adjudicados > 0 ? montoTotalAdjudicado / adjudicados : 0,
    promedioAdjudicadoSobreTotal: totalRenglones > 0 ? montoTotalAdjudicado / totalRenglones : 0,
  };
}

export function buildOsfaSummary(
  rows: OsfaRecord[],
  groupBy: OsfaGroupBy
): OsfaSummaryRow[] {
  type Acc = {
    agrupador: string;
    fechaDesde: string;
    fechaHasta: string;
    cantidadCotizada: number;
    renglonesTotal: number;
    renglonesAdjudicados: number;
    renglonesNoAdjudicados: number;
    sumImporte: number;
    countImporte: number;
    sumTotalCot: number;
    countTotalCot: number;
    totalCotizado: number;
    totalAdjudicado: number;
    sortKey: number | string;
  };

  const map = new Map<string, Acc>();

  for (const r of rows) {
    let key: string;
    let label: string;
    let sortKey: number | string;

    if (groupBy === 'laboratorio') {
      label = r.laboratorio || 'SIN ESPECIFICAR';
      key = label;
      sortKey = label;
    } else if (groupBy === 'monodroga') {
      label = r.monodroga || 'SIN ESPECIFICAR';
      key = label;
      sortKey = label;
    } else if (groupBy === 'mesPlanilla') {
      const mName = MONTH_NAMES[r.mesPlanilla] || r.mesPlanillaLabel || `Mes ${r.mesPlanilla}`;
      label = `${mName} ${r.anio}`;
      key = `${r.anio}-${String(r.mesPlanilla).padStart(2, '0')}`;
      sortKey = r.anio * 100 + r.mesPlanilla;
    } else {
      label = r.tipo || 'SIN TIPO';
      key = label;
      sortKey = label;
    }

    let acc = map.get(key);
    if (!acc) {
      acc = {
        agrupador: label,
        fechaDesde: r.diaPlanilla || '',
        fechaHasta: r.diaPlanilla || '',
        cantidadCotizada: 0,
        renglonesTotal: 0,
        renglonesAdjudicados: 0,
        renglonesNoAdjudicados: 0,
        sumImporte: 0,
        countImporte: 0,
        sumTotalCot: 0,
        countTotalCot: 0,
        totalCotizado: 0,
        totalAdjudicado: 0,
        sortKey,
      };
      map.set(key, acc);
    }

    if (r.diaPlanilla) {
      if (!acc.fechaDesde || r.diaPlanilla < acc.fechaDesde) acc.fechaDesde = r.diaPlanilla;
      if (!acc.fechaHasta || r.diaPlanilla > acc.fechaHasta) acc.fechaHasta = r.diaPlanilla;
    }

    acc.renglonesTotal += 1;
    if (r.adjudicado) {
      acc.renglonesAdjudicados += 1;
      acc.totalAdjudicado += r.montoAdjudicado > 0 ? r.montoAdjudicado : 0;
    } else {
      acc.renglonesNoAdjudicados += 1;
    }
    if (r.cantidad !== null && Number.isFinite(r.cantidad)) {
      acc.cantidadCotizada += r.cantidad;
    }
    if (r.importe !== null && Number.isFinite(r.importe)) {
      acc.sumImporte += r.importe;
      acc.countImporte += 1;
    }
    if (r.totalCotizado !== null && Number.isFinite(r.totalCotizado)) {
      acc.sumTotalCot += r.totalCotizado;
      acc.countTotalCot += 1;
      acc.totalCotizado += r.totalCotizado;
    }
  }

  const result: OsfaSummaryRow[] = Array.from(map.entries()).map(([key, acc]) => ({
    key,
    agrupador: acc.agrupador,
    fechaDesde: acc.fechaDesde,
    fechaHasta: acc.fechaHasta,
    cantidadCotizada: acc.cantidadCotizada,
    renglonesTotal: acc.renglonesTotal,
    renglonesAdjudicados: acc.renglonesAdjudicados,
    renglonesNoAdjudicados: acc.renglonesNoAdjudicados,
    pctEfectividad:
      acc.renglonesTotal > 0 ? acc.renglonesAdjudicados / acc.renglonesTotal : 0,
    promedioImporteUnitario: acc.countImporte > 0 ? acc.sumImporte / acc.countImporte : 0,
    promedioTotalCotizado: acc.countTotalCot > 0 ? acc.sumTotalCot / acc.countTotalCot : 0,
    promedioAdjudicadoSobreAdj:
      acc.renglonesAdjudicados > 0 ? acc.totalAdjudicado / acc.renglonesAdjudicados : 0,
    promedioAdjudicadoSobreTotal:
      acc.renglonesTotal > 0 ? acc.totalAdjudicado / acc.renglonesTotal : 0,
    totalCotizado: acc.totalCotizado,
    totalAdjudicado: acc.totalAdjudicado,
  }));

  if (groupBy === 'mesPlanilla') {
    return result.sort((a, b) => a.key.localeCompare(b.key));
  }
  return result.sort((a, b) => b.totalCotizado - a.totalCotizado);
}

/**
 * Normalizes a MONODROGA string for reliable cross-base lookups (trim, collapse spaces, strip accents, uppercase).
 */
export function normalizeMonodrogaKey(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Builds an informational read-only market reference map from Base compartida, DADSE and OSFA (AÑO >= 2026).
 * Picks the most recent entry (F APERTURA / Día Planilla) with a positive reference price per normalized MONODROGA.
 */
export function buildMarketReferenceMap(
  tenderRecords: EnrichedTenderRecord[],
  osfaRecords: OsfaRecord[] = []
): Map<string, MarketReferenceEntry> {
  const map = new Map<string, MarketReferenceEntry>();
  for (const r of tenderRecords) {
    if (r.anio < MIN_ANALYSIS_YEAR) continue;
    if (r.pcio1 === null || !Number.isFinite(r.pcio1) || r.pcio1 <= 0) continue;
    const key = normalizeMonodrogaKey(r.monodroga);
    if (!key) continue;
    const existing = map.get(key);
    const candidateDate = r.fApertura || '';
    if (!existing || (candidateDate && (!existing.fApertura || candidateDate > existing.fApertura))) {
      map.set(key, {
        monodrogaNorm: key,
        pcio1: r.pcio1,
        fApertura: candidateDate,
        cliente: r.nombreCliente || '',
        ganador: r.ganador || '',
        lab1: r.lab1 || '',
        detalle: r.detalle || '',
        proceso: r.proceso || '',
      });
    }
  }
  for (const o of osfaRecords) {
    if (o.anio < MIN_ANALYSIS_YEAR) continue;
    if (o.importe === null || !Number.isFinite(o.importe) || o.importe <= 0) continue;
    const key = normalizeMonodrogaKey(o.monodroga);
    if (!key) continue;
    const existing = map.get(key);
    const candidateDate = o.diaPlanilla || '';
    if (!existing || (candidateDate && (!existing.fApertura || candidateDate > existing.fApertura))) {
      map.set(key, {
        monodrogaNorm: key,
        pcio1: o.importe,
        fApertura: candidateDate,
        cliente: 'OSFA',
        ganador: o.adjudicado ? 'OSFA (Adj.)' : 'OSFA',
        lab1: o.laboratorio || '',
        detalle: o.detalle || '',
        proceso: o.compulsa || '',
      });
    }
  }
  return map;
}

/**
 * Groups MARCAS Y MONODROGRAS catalog rows by normalized MONODROGA for instant lookup on No Adjudicado rows.
 */
export function buildMarcasByMonodrogaMap(
  marcas: MarcaMonodrogaRecord[]
): Map<string, MarcaMonodrogaRecord[]> {
  const map = new Map<string, MarcaMonodrogaRecord[]>();
  for (const item of marcas) {
    const key = item.monodrogaNorm || normalizeMonodrogaKey(item.monodroga);
    if (!key) continue;
    const list = map.get(key);
    if (list) {
      list.push(item);
    } else {
      map.set(key, [item]);
    }
  }
  return map;
}

export type PresentationDevice =
  | 'JGA_PRELL'
  | 'AUTOINYECTOR'
  | 'VIAL'
  | 'LAPICERA'
  | 'AMPOLLA'
  | 'COMP'
  | 'CAPS'
  | 'SOLUCION'
  | 'SUSPENSION'
  | 'SOBRE'
  | 'POLVO'
  | 'GOTAS'
  | 'CREMA'
  | 'GEL'
  | 'SPRAY'
  | 'PARCHE';

export interface ProductSpec {
  /** Primary dose strengths normalized (e.g. ["45 MG"], ["90 MG"], ["130 MG"]) */
  strengths: string[];
  /** Explicit volumes normalized (e.g. ["0.5 ML"], ["1 ML"]) */
  volumes: string[];
  /** Presentation or delivery device inferred from DETALLE */
  device: PresentationDevice | null;
}

export interface AlternativeMatchResult {
  matches: boolean;
  warning: string | null;
}

function normalizeNumToken(raw: string): string {
  const num = Number(raw.replace(',', '.'));
  if (!Number.isFinite(num)) return raw.replace(',', '.');
  return String(num);
}

/**
 * Extracts normalized gramaje/concentración, volume and presentation/device from DETALLE.
 * Handles Argentine pharma shorthand (e.g. "45MG/0.5 ML", "90 MG / 1 ML", "JGA.PRELL.", "AUTOINYECTOR", "VIAL").
 */
export function extractProductSpec(detalle: string | null | undefined): ProductSpec {
  const text = (detalle ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) {
    return { strengths: [], volumes: [], device: null };
  }

  // Extract dose strengths (mg, mcg, g/gr, ui/u.i., meq, %)
  // Avoid matching pack counts like "X 30" or "X 1"
  const strengths: string[] = [];
  const strengthRegex = /(\d+(?:[.,]\d+)?)\s*(MG|MCG|UG|G|GR|UI|U\.I\.|MEQ|%)(?=\b|\/|\s|$)/g;
  let m: RegExpExecArray | null;
  while ((m = strengthRegex.exec(text)) !== null) {
    const val = normalizeNumToken(m[1]);
    let unit = m[2];
    if (unit === 'GR') unit = 'G';
    if (unit === 'U.I.') unit = 'UI';
    if (unit === 'UG') unit = 'MCG';
    const token = `${val} ${unit}`;
    if (!strengths.includes(token)) strengths.push(token);
  }

  // Extract explicit liquid volumes (ml, l)
  const volumes: string[] = [];
  const volRegex = /(\d+(?:[.,]\d+)?)\s*(ML)(?=\b|\/|\s|$)/g;
  while ((m = volRegex.exec(text)) !== null) {
    const val = normalizeNumToken(m[1]);
    const token = `${val} ML`;
    if (!volumes.includes(token)) volumes.push(token);
  }

  // Detect presentation / device (order matters: more specific phrases first)
  let device: PresentationDevice | null = null;
  if (/AUTO[\s.-]*INYEC|AUTOINY|\bPEN\b/.test(text)) {
    device = 'AUTOINYECTOR';
  } else if (/JERINGA\s*PRELL|JGA\.?\s*PRELL|\bPRELL\.?\b|\bJGA\.?\b/.test(text)) {
    device = 'JGA_PRELL';
  } else if (/\bVIAL\b|FRASCO\s*AMP|\bF\.?\s*A\.?\b|\bFCO\.?\s*AMP/.test(text)) {
    device = 'VIAL';
  } else if (/LAPICERA|\bLAP\.?\b/.test(text)) {
    device = 'LAPICERA';
  } else if (/AMPOLLA|\bAMP\.?\b/.test(text)) {
    device = 'AMPOLLA';
  } else if (/COMPRIMID|\bCOMP\.?\b|\bCPR\.?\b/.test(text)) {
    device = 'COMP';
  } else if (/CAPSUL|\bCAPS\.?\b/.test(text)) {
    device = 'CAPS';
  } else if (/SUSPENSION|\bSUSP\.?\b/.test(text)) {
    device = 'SUSPENSION';
  } else if (/SOLUCION|\bSOL\.?\b/.test(text)) {
    device = 'SOLUCION';
  } else if (/\bSOBRES?\b|\bSOB\.?\b/.test(text)) {
    device = 'SOBRE';
  } else if (/\bPOLVO\b|\bLIOF/.test(text)) {
    device = 'POLVO';
  } else if (/\bGOTAS?\b/.test(text)) {
    device = 'GOTAS';
  } else if (/\bCREMA\b/.test(text)) {
    device = 'CREMA';
  } else if (/\bGEL\b/.test(text)) {
    device = 'GEL';
  } else if (/\bSPRAY\b/.test(text)) {
    device = 'SPRAY';
  } else if (/\bPARCHE\b/.test(text)) {
    device = 'PARCHE';
  }

  return { strengths, volumes, device };
}

/**
 * Strict alternative matching rule:
 * - Excludes the exact same CODIGO already quoted.
 * - Requires exact normalized MONODROGA match when both specify it.
 * - Requires exact gramaje/concentración match when target specifies one (never mixes 45 MG / 90 MG / 130 MG).
 * - Requires exact volume match when both specify a volume (e.g. 0.5 ML vs 1 ML).
 * - Allows JGA.PRELL. <-> AUTOINYECTOR when gramaje & volume match, attaching the warning label.
 * - Rejects incompatible presentations (e.g. VIAL vs JGA.PRELL. or COMP vs CAPS).
 */
export function matchAlternativeProduct(
  target: { monodroga?: string; detalle?: string; codigo?: string },
  candidate: { monodroga?: string; detalle?: string; codigo?: string }
): AlternativeMatchResult {
  const tCode = (target.codigo ?? '').trim().toUpperCase();
  const cCode = (candidate.codigo ?? '').trim().toUpperCase();
  if (tCode && cCode && tCode === cCode) {
    return { matches: false, warning: null };
  }

  const tMono = normalizeMonodrogaKey(target.monodroga);
  const cMono = normalizeMonodrogaKey(candidate.monodroga);
  if (tMono && cMono && tMono !== cMono) {
    return { matches: false, warning: null };
  }

  // If no target detalle is provided (e.g., grouped Monodroga summary), keep monodroga match
  if (!target.detalle || !target.detalle.trim()) {
    return { matches: true, warning: null };
  }

  const tSpec = extractProductSpec(target.detalle);
  const cSpec = extractProductSpec(candidate.detalle);

  // Strict gramaje/concentración equality (never suggest 130 MG or 45 MG for 90 MG)
  if (tSpec.strengths.length > 0) {
    const tStr = [...tSpec.strengths].sort().join('|');
    const cStr = [...cSpec.strengths].sort().join('|');
    if (tStr !== cStr) {
      return { matches: false, warning: null };
    }
  }

  // Volume equality when both sides specify liquid volume
  if (tSpec.volumes.length > 0 && cSpec.volumes.length > 0) {
    const tVol = [...tSpec.volumes].sort().join('|');
    const cVol = [...cSpec.volumes].sort().join('|');
    if (tVol !== cVol) {
      return { matches: false, warning: null };
    }
  }

  // Presentation / device check
  if (tSpec.device && cSpec.device && tSpec.device !== cSpec.device) {
    const isJgaVsAuto =
      (tSpec.device === 'JGA_PRELL' && cSpec.device === 'AUTOINYECTOR') ||
      (tSpec.device === 'AUTOINYECTOR' && cSpec.device === 'JGA_PRELL');
    if (isJgaVsAuto) {
      return {
        matches: true,
        warning: 'Verificar dispositivo (Jga. prell. / Autoiny.)',
      };
    }
    return { matches: false, warning: null };
  }

  return { matches: true, warning: null };
}



