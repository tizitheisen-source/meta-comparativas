import { ChangeEvent, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  DATA_SOURCE_LABELS,
  DataSourceId,
  EquivalenceRule,
  ImportPreview,
  OsfaImportPreview,
  OsfaRecord,
  TenderRecord,
} from '../types';
import {
  downloadExcelTemplate,
  downloadOsfaTemplate,
  EXPECTED_SHEET_NAME,
  parseExcelForPreview,
  parseOsfaExcelForPreview,
} from '../utils/excel';
import { formatNumberAR } from '../utils/format';

interface UpdateBaseModalProps {
  isOpen: boolean;
  source: DataSourceId;
  onClose: () => void;
  existingRecords: TenderRecord[];
  existingOsfaRecords: OsfaRecord[];
  equivalences: EquivalenceRule[];
  onConfirmImport: (source: DataSourceId, preview: ImportPreview) => void;
  onConfirmOsfaImport: (preview: OsfaImportPreview) => void;
}

export function UpdateBaseModal({
  isOpen,
  source,
  onClose,
  existingRecords,
  existingOsfaRecords,
  equivalences,
  onConfirmImport,
  onConfirmOsfaImport,
}: UpdateBaseModalProps) {
  const [loading, setLoading] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [osfaPreview, setOsfaPreview] = useState<OsfaImportPreview | null>(null);
  const [acknowledgeWarning, setAcknowledgeWarning] = useState(false);

  if (!isOpen) return null;

  const sourceLabel = DATA_SOURCE_LABELS[source];
  const isOsfa = source === 'osfa';
  const isIsolated = source === 'osfa' || source === 'dadse';

  const resetAndClose = () => {
    setPreview(null);
    setOsfaPreview(null);
    setParseError(null);
    setAcknowledgeWarning(false);
    setLoading(false);
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setParseError(null);
    setPreview(null);
    setOsfaPreview(null);
    setAcknowledgeWarning(false);
    try {
      if (isOsfa) {
        const result = await parseOsfaExcelForPreview(file, existingOsfaRecords, equivalences);
        setOsfaPreview(result);
      } else {
        const result = await parseExcelForPreview(file, existingRecords, equivalences, source);
        setPreview(result);
      }
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo Excel. Verificá que sea un .xlsx válido.'
      );
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const activePreview = isOsfa ? osfaPreview : preview;
  const requiresAck = Boolean(
    activePreview && (activePreview.caidaDrastica || activePreview.columnasFaltantes.length > 0)
  );
  const canConfirm = Boolean(
    activePreview && activePreview.filasUnicas.length > 0 && (!requiresAck || acknowledgeWarning)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162C56]/50 p-4 print-screen-only"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-base-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="update-base-title" className="text-lg font-semibold text-[#162C56]">
              {isOsfa
                ? 'Cargar / actualizar base independiente: OSFA'
                : isIsolated
                ? `Actualizar base independiente: ${sourceLabel}`
                : 'Actualizar base compartida'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isOsfa ? (
                <>
                  Lee la hoja &quot;{EXPECTED_SHEET_NAME}&quot; de{' '}
                  <strong className="text-[#162C56]">BASE DATOS - OSFA.xlsx</strong> (sin usar R[%]
                  ni recalcular precios). Se registra un nuevo{' '}
                  <code className="font-mono text-[#162C56]">carga_id</code> sin borrar filas históricas.
                </>
              ) : (
                <>
                  Lee únicamente la hoja &quot;{EXPECTED_SHEET_NAME}&quot;, columnas A a U. Se
                  registra un nuevo <code className="font-mono text-[#162C56]">carga_id</code> sin
                  borrar filas históricas.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Cerrar ventana"
            className="p-2 text-slate-500 hover:text-[#162C56] rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {isIsolated && (
            <div className="px-4 py-2.5 rounded-md bg-[#F0F7FC] border border-[#0070B8]/30 text-xs text-[#162C56]">
              {isOsfa ? (
                <>
                  <strong>Base Adjudicados vs. No Adjudicados:</strong> OSFA se almacena aislada y
                  no se mezcla con comparativas de competidores ni con DADSE. Clasifica como{' '}
                  <strong>Adjudicado</strong> cuando{' '}
                  <code className="font-mono">$$ Adjudicado &gt; 0</code> y{' '}
                  <code className="font-mono">OC IOSFA ≠ &quot;No Adjudicado&quot;</code>.
                </>
              ) : (
                <>
                  <strong>Aislamiento activo:</strong> los registros de <strong>{sourceLabel}</strong>{' '}
                  se almacenan en una base independiente con su propio historial, rollback y control de
                  calidad. Nunca se mezclan con la base compartida ni con OSFA.
                </>
              )}
            </div>
          )}

          {/* Upload dropzone */}
          <div className="border border-dashed border-slate-300 rounded-lg p-6 bg-slate-50/70 text-center">
            <FileSpreadsheet className="w-9 h-9 text-[#0070B8] mx-auto mb-2.5" aria-hidden="true" />
            <p className="text-sm font-medium text-[#162C56]">
              {isOsfa
                ? 'Seleccioná el archivo BASE DATOS - OSFA.xlsx'
                : `Seleccioná el archivo Excel de ${sourceLabel} (.xlsx)`}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto leading-relaxed">
              {isOsfa ? (
                <>
                  Se ignoran espacios sobrantes en encabezados (como{' '}
                  <strong>&quot;Laboratorio &quot;</strong> e <strong>&quot;Importe &quot;</strong>),
                  se normaliza <strong>Tipo</strong> en mayúsculas (<code>ac</code> →{' '}
                  <code>AC</code>) y se aplica el nomenclador vigente (incluyendo{' '}
                  <strong>MONTPELLIER</strong>, <strong>ADIUM</strong> y{' '}
                  <strong>NOVO NORDISK</strong>). No se usa <strong>R [%]</strong>.
                </>
              ) : (
                <>
                  Se limpiarán asteriscos iniciales y espacios dobles, se aplicarán las tablas de
                  equivalencias (incluyendo <strong>MONTE VERDE → ADIUM</strong>,{' '}
                  <strong>MONTPELLIER</strong>, <strong>ROFINA</strong>, <strong>GLOBALF</strong> y{' '}
                  <strong>N/A (sin info)</strong> manteniendo literal <strong>LAB 1</strong> como oferente) y se actualizará el puntero de vigencia para los años
                  presentes sin eliminar cargas anteriores. La columna R[%] se ignora.
                </>
              )}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#162C56] hover:bg-[#0B4F8A] text-white text-sm font-medium rounded-md cursor-pointer transition-colors">
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Procesando archivo...' : 'Elegir archivo .xlsx'}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                  disabled={loading}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={() => (isOsfa ? downloadOsfaTemplate() : downloadExcelTemplate(source))}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-[#162C56] text-sm font-medium rounded-md cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Descargar plantilla {isIsolated ? sourceLabel : ''}</span>
              </button>
            </div>
          </div>

          {parseError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#991B1B]"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{parseError}</span>
            </div>
          )}

          {activePreview && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="text-sm font-semibold text-[#162C56]">
                  Vista previa ({sourceLabel}): {activePreview.nombreArchivo}
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  Años a actualizar vigencia:{' '}
                  <strong className="text-[#162C56]">
                    {activePreview.aniosPresentes.join(', ') || 'Ninguno'}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 border border-slate-200 rounded-md bg-white">
                  <div className="text-xs text-slate-500">Filas leídas</div>
                  <div className="text-xl font-semibold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(activePreview.filasLeidas)}
                  </div>
                </div>
                {isOsfa && osfaPreview ? (
                  <>
                    <div className="p-3 border border-[#82C31A]/50 rounded-md bg-[#F5FAEF]">
                      <div className="text-xs text-[#3A5E3B]">Adjudicados</div>
                      <div className="text-xl font-semibold text-[#162C56] font-mono tabular-nums mt-0.5">
                        {formatNumberAR(osfaPreview.filasAdjudicadas)}
                      </div>
                    </div>
                    <div className="p-3 border border-slate-200 rounded-md bg-white">
                      <div className="text-xs text-slate-500">No Adjudicados</div>
                      <div className="text-xl font-semibold text-[#566885] font-mono tabular-nums mt-0.5">
                        {formatNumberAR(osfaPreview.filasNoAdjudicadas)}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-3 border border-slate-200 rounded-md bg-white">
                      <div className="text-xs text-slate-500">Filas nuevas</div>
                      <div className="text-xl font-semibold text-[#0070B8] font-mono tabular-nums mt-0.5">
                        {formatNumberAR(activePreview.filasNuevas)}
                      </div>
                    </div>
                    <div className="p-3 border border-slate-200 rounded-md bg-white">
                      <div className="text-xs text-slate-500">Fuera de nueva vigencia</div>
                      <div className="text-xl font-semibold text-[#162C56] font-mono tabular-nums mt-0.5">
                        {formatNumberAR(activePreview.filasEliminadas)}
                      </div>
                    </div>
                  </>
                )}
                <div className="p-3 border border-slate-200 rounded-md bg-white">
                  <div className="text-xs text-slate-500">Advertencias</div>
                  <div className="text-xl font-semibold text-[#D97706] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(activePreview.advertenciasPorFila.length)}
                  </div>
                </div>
              </div>

              {activePreview.filasPrevias2026 > 0 && (
                <p className="text-xs text-slate-600 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md">
                  <strong className="text-[#162C56]">Corte temporal vigente (≥ 2026):</strong>{' '}
                  {formatNumberAR(activePreview.filasPrevias2026)}{' '}
                  {activePreview.filasPrevias2026 === 1
                    ? 'fila anterior a 2026 quedará'
                    : 'filas anteriores a 2026 quedarán'}{' '}
                  conservadas en trazabilidad histórica sin borrarse, pero excluidas del análisis
                  activo.
                </p>
              )}

              {activePreview.advertencias.length > 0 && (
                <div className="p-3.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-sm text-[#92400E] space-y-1.5">
                  <div className="font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Advertencias detectadas</span>
                  </div>
                  <ul className="list-disc pl-5 text-xs space-y-1">
                    {activePreview.advertencias.map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                  </ul>
                </div>
              )}

              {((!isOsfa && preview && (preview.clientesNuevos.length > 0 || preview.laboratoriosNuevos.length > 0)) ||
                (isOsfa && osfaPreview && osfaPreview.laboratoriosNuevos.length > 0)) && (
                <div className={`grid grid-cols-1 ${isOsfa ? '' : 'sm:grid-cols-2'} gap-3 text-xs`}>
                  {!isOsfa && preview && (
                    <div className="p-3 border border-slate-200 rounded-md bg-slate-50">
                      <div className="font-semibold text-[#162C56] mb-1">
                        Clientes nuevos en {sourceLabel} ({preview.clientesNuevos.length})
                      </div>
                      <p className="text-slate-600 leading-relaxed">
                        {preview.clientesNuevos.length > 0
                          ? preview.clientesNuevos.join(', ')
                          : 'Ninguno'}
                      </p>
                    </div>
                  )}
                  <div className="p-3 border border-slate-200 rounded-md bg-slate-50">
                    <div className="font-semibold text-[#162C56] mb-1">
                      Laboratorios nuevos en {sourceLabel} ({activePreview.laboratoriosNuevos.length})
                    </div>
                    <p className="text-slate-600 leading-relaxed">
                      {activePreview.laboratoriosNuevos.length > 0
                        ? activePreview.laboratoriosNuevos.join(', ')
                        : 'Ninguno'}
                    </p>
                  </div>
                </div>
              )}

              {activePreview.advertenciasPorFila.length > 0 && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-[#162C56]">
                    Detalle de filas con advertencias (primeras 20)
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {activePreview.advertenciasPorFila.slice(0, 20).map((item, idx) => (
                      <div key={idx} className="px-3 py-1.5 flex items-start gap-3">
                        <span className="font-mono text-slate-500 shrink-0 tabular-nums">
                          Fila {item.filaExcel}
                        </span>
                        <span className="text-slate-700">{item.detalle}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {requiresAck && (
                <label className="flex items-start gap-2.5 p-3 rounded-md bg-slate-50 border border-slate-300 text-xs text-[#162C56] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acknowledgeWarning}
                    onChange={(e) => setAcknowledgeWarning(e.target.checked)}
                    className="mt-0.5 accent-[#162C56]"
                  />
                  <span>
                    Revisé las advertencias de columnas faltantes o caída significativa de filas y
                    confirmo registrar una nueva vigencia en <strong>{sourceLabel}</strong> para los
                    años {activePreview.aniosPresentes.join(', ')}. Las filas históricas se conservarán.
                  </span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={resetAndClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-[#162C56] bg-white border border-slate-300 rounded-md transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => {
              if (!canConfirm) return;
              if (isOsfa && osfaPreview) {
                onConfirmOsfaImport(osfaPreview);
              } else if (preview) {
                onConfirmImport(source, preview);
              }
              resetAndClose();
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-md transition-colors ${
              canConfirm
                ? 'bg-[#0070B8] hover:bg-[#0B4F8A] cursor-pointer'
                : 'bg-slate-300 cursor-not-allowed'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>Confirmar carga en {sourceLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

