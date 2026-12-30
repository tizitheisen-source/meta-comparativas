import { ChangeEvent, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { CotizadorImportPreview, CotizadorRecord, EquivalenceRule } from '../types';
import { COSTO_ESTIMATIVO_NOTA } from '../utils/calculations';
import { downloadCotizadorTemplate, parseCotizadorExcelForPreview } from '../utils/excel';
import { formatDateTimeAR, formatNumberAR } from '../utils/format';

interface CotizadorUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingActiveRecords: CotizadorRecord[];
  equivalences: EquivalenceRule[];
  onConfirmImport: (preview: CotizadorImportPreview) => void;
}

export function CotizadorUploadModal({
  isOpen,
  onClose,
  existingActiveRecords,
  equivalences,
  onConfirmImport,
}: CotizadorUploadModalProps) {
  const [loading, setLoading] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CotizadorImportPreview | null>(null);
  const [acknowledgeWarning, setAcknowledgeWarning] = useState(false);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setPreview(null);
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
    setAcknowledgeWarning(false);
    try {
      const result = await parseCotizadorExcelForPreview(
        file,
        existingActiveRecords,
        equivalences
      );
      setPreview(result);
    } catch (err) {
      setParseError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo Excel. Verificá que sea un .xlsx o .xls válido.'
      );
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const requiresAck = Boolean(preview && preview.columnasFaltantes.length > 0);
  const canConfirm = Boolean(
    preview && preview.filasUnicas.length > 0 && (!requiresAck || acknowledgeWarning)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162C56]/50 p-4 print-screen-only"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cotizador-upload-title"
    >
      <div className="bg-white border border-[#D8E2EC] rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#D8E2EC] bg-gradient-to-r from-[#162C56] to-[#0B4F8A] text-white">
          <div>
            <h2 id="cotizador-upload-title" className="text-lg font-bold tracking-tight">
              COTIZADOR — Actualizar costos diarios
            </h2>
            <p className="text-xs text-[#C9DAEC] mt-0.5">
              Actualización diaria de costos de marcas y monodrogas con historial sin borrado físico.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Cerrar ventana"
            className="p-2 text-[#C9DAEC] hover:text-white rounded-md hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="px-4 py-2.5 rounded-md bg-[#F0F7FC] border border-[#0070B8]/30 text-xs text-[#162C56]">
            <strong>Mapeo flexible y nomenclador único:</strong> acepta encabezados{' '}
            <code className="font-mono">LISTA</code>, <code className="font-mono">CODIGO</code>,{' '}
            <code className="font-mono">DETALLE</code>, <code className="font-mono">MONODROGA</code>,{' '}
            <code className="font-mono">LABORATORIO</code> y <code className="font-mono">COSTO</code>{' '}
            (variantes: <code className="font-mono">PRECIO</code>,{' '}
            <code className="font-mono">COSTO BASE</code>,{' '}
            <code className="font-mono">COSTO UNITARIO</code>). Al confirmar, se actualizan
            automáticamente <strong>COTIZADOR / SIMULADOR</strong> y los cruces de alternativas en
            Comparativas, OSFA y DADSE.
          </div>

          <div className="border border-dashed border-[#0070B8]/40 rounded-lg p-6 bg-[#F0F4F8]/70 text-center">
            <FileSpreadsheet className="w-9 h-9 text-[#0070B8] mx-auto mb-2.5" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#162C56]">
              Seleccioná el archivo Excel diario del COTIZADOR (.xlsx / .xls)
            </p>
            <p className="text-xs text-[#566885] mt-1 max-w-lg mx-auto leading-relaxed">
              Se limpia formato (<code className="font-mono">****</code> y espacios dobles) y se
              aplica el nomenclador depurado vigente (<strong>MONTE VERDE → ADIUM</strong>,{' '}
              <strong>MONTPELLIER</strong>, <strong>ROFINA</strong>, <strong>GLOBALF</strong>, etc.).
              Los códigos ausentes en la nueva carga pasan a estado{' '}
              <strong>&quot;No vigente&quot;</strong> sin eliminarse.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#0070B8] hover:bg-[#0B4F8A] text-white text-sm font-semibold rounded-md cursor-pointer transition-colors">
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Procesando archivo...' : 'Elegir archivo .xlsx / .xls'}</span>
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
                onClick={downloadCotizadorTemplate}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#D8E2EC] hover:bg-slate-50 text-[#162C56] text-sm font-medium rounded-md cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Descargar plantilla COTIZADOR</span>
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

          {preview && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2EC] pb-2.5">
                <div className="text-sm font-bold text-[#162C56]">
                  Vista previa: {preview.nombreArchivo}
                </div>
                <div className="text-xs text-[#566885] tabular-nums">
                  Vigencia:{' '}
                  <strong className="font-mono text-[#162C56]">
                    {formatDateTimeAR(preview.fechaVigencia)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 border border-[#D8E2EC] rounded-md bg-white">
                  <div className="text-xs text-[#566885]">Filas leídas</div>
                  <div className="text-xl font-bold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(preview.filasLeidas)}
                  </div>
                </div>
                <div className="p-3 border border-[#82C31A]/50 rounded-md bg-[#F5FAEF]">
                  <div className="text-xs text-[#3A5E3B]">Productos nuevos</div>
                  <div className="text-xl font-bold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(preview.productosNuevos)}
                  </div>
                </div>
                <div className="p-3 border border-[#0070B8]/40 rounded-md bg-[#F0F7FC]">
                  <div className="text-xs text-[#0B4F8A]">Costos actualizados</div>
                  <div className="text-xl font-bold text-[#162C56] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(preview.costosActualizados)}
                  </div>
                </div>
                <div className="p-3 border border-[#D8E2EC] rounded-md bg-slate-50">
                  <div className="text-xs text-[#566885]">Pasan a no vigentes</div>
                  <div className="text-xl font-bold text-[#566885] font-mono tabular-nums mt-0.5">
                    {formatNumberAR(preview.codigosNoVigentes)}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-md border border-[#D8E2EC] bg-[#F8FAFC]">
                <div className="meta-label text-[#566885] mb-2">Mapeo de columnas detectado</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {preview.mapeoColumnas.map((m) => (
                    <div
                      key={m.campo}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-white border border-[#D8E2EC]"
                    >
                      <span className="font-semibold text-[#162C56]">{m.campo}</span>
                      <span
                        className={`font-mono text-[11px] truncate ${
                          m.encabezadoDetectado ? 'text-[#3A5E3B]' : 'text-[#D97706]'
                        }`}
                      >
                        {m.encabezadoDetectado ?? 'No detectada'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-[#566885]">
                <span>
                  Sin cambios:{' '}
                  <strong className="font-mono text-[#162C56]">
                    {formatNumberAR(preview.sinCambios)}
                  </strong>
                </span>
                <span>
                  Duplicados omitidos:{' '}
                  <strong className="font-mono text-[#162C56]">
                    {formatNumberAR(preview.duplicadosEliminados)}
                  </strong>
                </span>
                <span>
                  Únicos a cargar:{' '}
                  <strong className="font-mono text-[#162C56]">
                    {formatNumberAR(preview.filasUnicas.length)}
                  </strong>
                </span>
              </div>

              {preview.laboratoriosNuevos.length > 0 && (
                <div className="p-3 rounded-md bg-white border border-[#D8E2EC] text-xs text-[#162C56]">
                  <span className="font-semibold">
                    Laboratorios nuevos detectados ({preview.laboratoriosNuevos.length}):
                  </span>{' '}
                  <span className="text-[#566885]">
                    {preview.laboratoriosNuevos.slice(0, 12).join(', ')}
                    {preview.laboratoriosNuevos.length > 12 ? '…' : ''}
                  </span>
                </div>
              )}

              {preview.advertencias.length > 0 && (
                <div className="p-3.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] space-y-1.5 text-xs text-[#92400E]">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Observaciones de la carga</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {preview.advertencias.map((adv, idx) => (
                      <li key={idx}>{adv}</li>
                    ))}
                  </ul>
                </div>
              )}

              {requiresAck && (
                <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acknowledgeWarning}
                    onChange={(e) => setAcknowledgeWarning(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Entiendo que faltan columnas recomendadas y deseo confirmar igualmente esta
                    actualización del COTIZADOR.
                  </span>
                </label>
              )}

              <div className="text-[11px] text-[#566885] italic">{COSTO_ESTIMATIVO_NOTA}</div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#D8E2EC] bg-[#F8FAFC]">
          <button
            type="button"
            onClick={resetAndClose}
            className="px-4 py-2 text-xs font-semibold text-[#162C56] bg-white border border-[#D8E2EC] hover:bg-slate-50 rounded-md cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => {
              if (!preview) return;
              onConfirmImport(preview);
              resetAndClose();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#0070B8] hover:bg-[#0B4F8A] disabled:opacity-45 disabled:cursor-not-allowed rounded-md cursor-pointer transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>Confirmar actualización COTIZADOR</span>
          </button>
        </div>
      </div>
    </div>
  );
}
