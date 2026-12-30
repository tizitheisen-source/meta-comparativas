export type CorporateRole = 'Administrador' | 'Ejecutivo' | 'Licitaciones' | 'Ventas' | 'Comercial';

export type UserSession = {
  email: string;
  role: CorporateRole;
  isAdmin: boolean;
  loginAt: string; // ISO string
};

export type DataSourceId = 'compartida' | 'osfa' | 'dadse';

export type SourceFilterId = DataSourceId | 'todas';

export const DATA_SOURCE_LABELS: Record<DataSourceId, string> = {
  compartida: 'Base compartida',
  osfa: 'OSFA',
  dadse: 'DADSE',
};

export const SOURCE_FILTER_LABELS: Record<SourceFilterId, string> = {
  compartida: 'Base compartida',
  osfa: 'OSFA',
  dadse: 'DADSE',
  todas: 'Todas',
};

export type AppView =
  | 'comparativas'
  | 'dashboard'
  | 'osfa'
  | 'cotizador'
  | 'informe-ejecutivo'
  | 'pedido-laboratorio'
  | 'revisar-datos'
  | 'control-verificacion'
  | 'lista-precios'
  | 'resumen-saldos'
  | 'administracion';

export interface TenderRecord {
  id: string;
  filaExcel: number;
  fApertura: string; // ISO yyyy-mm-dd
  nombreCliente: string;
  nombreClienteOriginal: string;
  proceso: string;
  r: string; // renglón, e.g. "1" or "32 ALT."
  cEnv: number | null;
  cUnit: number | null;
  lista: string;
  codigo: string;
  detalle: string;
  monodroga: string;
  laboratorio: string;
  laboratorioOriginal: string;
  costoMeta: number | null;
  cTotal: number | null;
  pcioVenta: number | null;
  precioTotal: number | null;
  ganador: string;
  lab1: string;
  lab1Original?: string;
  pcio1: number | null;
  anio: number;
  mes: number; // 1..12
  cargaId?: string;
  source?: DataSourceId;
  editadoPor?: string;
  editadoFecha?: string;
}

export type LostClassification =
  | 'Bajar nuestro precio'
  | 'Pedir mejora al laboratorio'
  | 'Otra causa'
  | 'Revisar datos';

export interface EnrichedTenderRecord extends TenderRecord {
  ganado: boolean;
  revisarPrecio: boolean;
  motivosPrecio: string[];
  revisarCantidad: boolean;
  motivosCantidad: string[];
  tieneAlerta: boolean;
  diferenciaVs1: number | null; // ratio e.g. 0.045 = 4.5%
  rentaActual: number | null; // ratio e.g. 0.12 = 12%
  rentaObjetivo: number | null; // ratio e.g. 0.06 = 6%
  importeAPrecioGanador: number | null;
  perdidoMenos1Pct: boolean;
  clasificacionPerdido: LostClassification | null;
}

export interface EquivalenceRule {
  id: string;
  tipo: 'cliente' | 'laboratorio';
  valorOriginal: string;
  valorNormalizado: string;
}

export interface RentaMinimaRule {
  id: string;
  source: DataSourceId;
  cliente: string; // '' = default for the entire source base
  valor: number; // ratio e.g. 0.08 = 8,0%
  valorAnterior: number; // previous resolved default before this version
  usuario: string;
  fecha: string; // ISO string
}

export interface ResolvedRentaMinima {
  valor: number;
  alcance: 'cliente_base' | 'base' | 'global';
  rule?: RentaMinimaRule;
}

export interface LoadHistoryEntry {
  id: string;
  cargaId?: string;
  source?: DataSourceId;
  fecha: string; // ISO string
  usuario: string;
  nombreArchivo: string;
  cantidadFilas: number;
  anios: number[];
  esInicial?: boolean;
  advertencias: number;
  duplicadosEliminados: number;
  rowIds?: string[];
  snapshot?: TenderRecord[];
}

export interface SourceDatabaseState {
  source: DataSourceId;
  historicalRecords: TenderRecord[]; // append-only: rows are never deleted
  activeCargaId: string | null;
  history: LoadHistoryEntry[];
}

export interface FilterState {
  cliente: string; // '' = Todos
  busqueda: string; // searches DETALLE & MONODROGA
  laboratorio: string; // '' = Todos (nomenclador depurado de producto)
  ganador: string; // '' = Todos (ganadores/oferentes dinámicos de LAB 1 / GANADOR, incluye META y N/A)
  lab1: string; // legacy optional field kept for compatibility
  anio: number | 'TODOS';
  meses: number[]; // empty = all months
  resultado: 'TODOS' | 'GANADOS' | 'PERDIDOS';
}

export interface ImportPreview {
  nombreArchivo: string;
  filasLeidas: number;
  filasUnicas: TenderRecord[];
  filasNuevas: number;
  filasEliminadas: number;
  duplicadosEliminados: number;
  advertencias: string[];
  columnasFaltantes: string[];
  aniosPresentes: number[];
  clientesNuevos: string[];
  laboratoriosNuevos: string[];
  caidaDrastica: boolean;
  filasAnterioresEnAnios: number;
  filasPrevias2026: number;
  advertenciasPorFila: { filaExcel: number; detalle: string }[];
}

export interface LabImprovementDetail {
  id: string;
  fApertura: string; // ISO yyyy-mm-dd
  proceso: string;
  r: string;
  cliente: string;
  cantidad: number;
  costoActual: number;
  costoNecesario: number;
  pcio1: number;
  importe: number;
  source?: DataSourceId;
}

export interface LabImprovementGroup {
  key: string;
  codigo: string;
  detalle: string;
  monodroga: string;
  laboratorio: string;
  cantidadTotal: number;
  vecesPerdido: number;
  costoActualPromedio: number;
  costoNecesarioPromedio: number;
  descuentoSolicitado: number; // ratio e.g. 0.075 = 7.5%
  importeEnJuego: number;
  clientesUnicos: string[];
  pcio1Promedio: number;
  pcio1Minimo: number;
  procesos: string[];
  perdidasDetalle: LabImprovementDetail[];
}

export interface OsfaRecord {
  id: string;
  filaExcel: number;
  cargaId?: string;
  tipo: string; // normalized trim + uppercase (e.g. "AC")
  tipoOriginal: string;
  compulsa: string;
  cantidad: number | null;
  detalle: string;
  monodroga: string;
  laboratorio: string; // normalized via lab nomenclature
  laboratorioOriginal: string; // untouched raw value for audit
  costo: number | null; // taken verbatim from Excel COSTO
  rPorcOriginal?: string; // read-only literal display from Excel R [%]; NEVER used in calculations
  importe: number | null; // taken verbatim from Excel Importe (unitario)
  totalCotizado: number | null; // taken verbatim from Excel Total Cotizado
  asignado: string;
  diaPlanilla: string; // ISO yyyy-mm-dd
  anio: number; // extracted from diaPlanilla
  mesPlanilla: number; // 1..12
  mesPlanillaLabel: string; // raw or month name for reference
  ocIosfa: string;
  nvEmitida: string;
  remito: string;
  montoAdjudicado: number; // taken verbatim from Excel $$ Adjudicado (0 when empty)
  adjudicado: boolean; // true iff montoAdjudicado > 0 && ocIosfa norm !== 'NO ADJUDICADO'
}

export interface MarcaMonodrogaRecord {
  id: string;
  cargaId?: string;
  codigo: string;
  detalle: string;
  monodroga: string;
  monodrogaNorm: string;
  laboratorio: string; // normalized via lab nomenclature
  laboratorioOriginal: string;
  lista: string;
}

export interface MarcasDatabaseState {
  records: MarcaMonodrogaRecord[];
  nombreArchivo: string;
  fechaCarga: string;
  usuario: string;
  cargaId: string;
}

export interface MarketReferenceEntry {
  monodrogaNorm: string;
  pcio1: number;
  fApertura: string; // ISO yyyy-mm-dd
  cliente: string;
  ganador: string;
  lab1: string;
  detalle: string;
  proceso?: string;
}

export interface OsfaDatabaseState {
  historicalRecords: OsfaRecord[]; // append-only: rows are never deleted
  activeCargaId: string | null;
  history: LoadHistoryEntry[];
}

export interface OsfaImportPreview {
  nombreArchivo: string;
  filasLeidas: number;
  filasUnicas: OsfaRecord[];
  filasAdjudicadas: number;
  filasNoAdjudicadas: number;
  filasNuevas: number;
  filasEliminadas: number;
  duplicadosEliminados: number;
  advertencias: string[];
  columnasFaltantes: string[];
  aniosPresentes: number[];
  laboratoriosNuevos: string[];
  caidaDrastica: boolean;
  filasAnterioresEnAnios: number;
  filasPrevias2026: number;
  advertenciasPorFila: { filaExcel: number; detalle: string }[];
}

export type OsfaGroupBy = 'laboratorio' | 'monodroga' | 'mesPlanilla' | 'tipo';

export interface OsfaFilterState {
  estado: 'TODOS' | 'ADJUDICADO' | 'NO_ADJUDICADO';
  laboratorio: string;
  monodroga: string;
  anio: number | 'TODOS';
  mesPlanilla: number | 'TODOS';
  fechaDesde: string; // ISO yyyy-mm-dd or ''
  fechaHasta: string; // ISO yyyy-mm-dd or ''
  busqueda: string; // Compulsa / Detalle / OC IOSFA
}

export interface OsfaKPIs {
  totalRenglones: number;
  adjudicados: number;
  noAdjudicados: number;
  pctAdjudicados: number;
  pctNoAdjudicados: number;
  montoTotalCotizado: number;
  montoTotalAdjudicado: number;
  efectividadPesos: number;
  cantidadTotalCotizada: number;
  promedioCantidad: number;
  promedioImporteUnitario: number;
  promedioTotalCotizado: number;
  promedioAdjudicadoSobreAdj: number;
  promedioAdjudicadoSobreTotal: number;
}

export interface OsfaSummaryRow {
  key: string;
  agrupador: string;
  fechaDesde: string; // ISO yyyy-mm-dd
  fechaHasta: string; // ISO yyyy-mm-dd
  cantidadCotizada: number;
  renglonesTotal: number;
  renglonesAdjudicados: number;
  renglonesNoAdjudicados: number;
  pctEfectividad: number;
  promedioImporteUnitario: number;
  promedioTotalCotizado: number;
  promedioAdjudicadoSobreAdj: number;
  promedioAdjudicadoSobreTotal: number;
  totalCotizado: number;
  totalAdjudicado: number;
}

export interface CotizadorRecord {
  id: string;
  cargaId: string;
  codigo: string;
  detalle: string;
  monodroga: string;
  monodrogaNorm: string;
  laboratorio: string; // normalized via lab nomenclature
  laboratorioOriginal: string; // untouched raw value for audit
  lista: string;
  costo: number | null;
  vigente: boolean;
  fechaVigencia: string; // ISO datetime string
  filaExcel?: number;
}

export interface CotizadorLoadHistoryEntry {
  id: string;
  cargaId: string;
  fecha: string; // ISO datetime string
  usuario: string;
  nombreArchivo: string;
  filasLeidas: number;
  cantidadVigentes: number;
  productosNuevos: number;
  costosActualizados: number;
  codigosNoVigentes: number;
  duplicadosEliminados: number;
  advertencias: number;
  rowIds: string[];
}

export interface CotizadorDatabaseState {
  historicalRecords: CotizadorRecord[]; // append-only: rows are never deleted
  activeCargaId: string | null;
  history: CotizadorLoadHistoryEntry[];
}

export interface CotizadorImportPreview {
  nombreArchivo: string;
  fechaVigencia: string; // ISO datetime string
  filasLeidas: number;
  filasUnicas: CotizadorRecord[];
  productosNuevos: number;
  costosActualizados: number;
  sinCambios: number;
  codigosNoVigentes: number;
  duplicadosEliminados: number;
  laboratoriosNuevos: string[];
  columnasFaltantes: string[];
  advertencias: string[];
  advertenciasPorFila: { filaExcel: number; detalle: string }[];
  mapeoColumnas: { campo: string; encabezadoDetectado: string | null }[];
}

export interface ListaPrecioRecord {
  id: string;
  cargaId: string;
  periodo: string; // MM-AA e.g. "03-25"
  anio: number; // e.g. 2025
  mes: number; // 1..12
  desde: string; // ISO yyyy-mm-dd
  hasta: string; // ISO yyyy-mm-dd
  listaVersion: string; // normalized L.VR / VERSION
  codigo: string;
  detalle: string;
  monodroga: string;
  laboratorio: string; // normalized via 82-lab nomenclature
  laboratorioOriginal: string;
  costo: number | null;
  precioLista: number | null;
  hojaOrigen: string;
  nombreArchivo: string;
  fechaCarga: string; // ISO string
  usuario: string;
}

export interface ListaPrecioSheetSummary {
  periodo: string; // MM-AA
  anio: number;
  mes: number;
  hojaOrigen: string;
  nombreArchivo: string;
  filas: number;
  desde: string;
  hasta: string;
  fechaCarga: string;
  usuario: string;
  cargaId: string;
}

export interface ListaPreciosDatabaseState {
  records: ListaPrecioRecord[];
  sheets: ListaPrecioSheetSummary[];
  ultimaActualizacion: string | null;
  usuario: string | null;
}

export interface ResumenSaldoRecord {
  id: string;
  filaExcel: number;
  cargaId: string;
  deposito: string; // unified deposit name (e.g. LICIIT.ESPEC -> LICIT.ESPECI)
  depositoOriginal: string;
  rubro: string;
  proveedor: string;
  laboratorio: string; // normalized via 82-lab nomenclature
  laboratorioOriginal: string;
  codigo: string;
  codBarra1: string;
  detalle: string;
  monodroga: string;
  lote: string;
  vto: string; // ISO yyyy-mm-dd
  saldo: number; // units
  fechaRece: string; // ISO yyyy-mm-dd
  vtoRecep?: string; // ISO yyyy-mm-dd (VTORECEP)
  codDto?: string; // CODDTO
  listaRec?: string; // LISTA_REC
  listaVer: string;
  costoHojaPrecios: number | null;
  editadoPor?: string;
  editadoFecha?: string;
}

export interface ResumenSaldosDatabaseState {
  records: ResumenSaldoRecord[];
  nombreArchivo: string | null;
  fechaCarga: string | null;
  usuario: string | null;
  cargaId: string | null;
  hojaLeida: string | null;
}


