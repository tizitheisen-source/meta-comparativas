import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  Database,
  Download,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../data/authClient';
import {
  DATA_SOURCE_LABELS,
  DataSourceId,
  EquivalenceRule,
  OsfaDatabaseState,
  RentaMinimaRule,
  SourceDatabaseState,
} from '../types';
import {
  getActiveHistoryEntry,
  getActiveOsfaHistoryEntry,
  getActiveOsfaRecords,
  getActiveRecords,
} from '../data/repository';
import { formatDateTimeAR, formatNumberAR, formatPercentAR } from '../utils/format';

interface AdminViewProps {
  rentaMinima: number;
  rentaMinimaRules: RentaMinimaRule[];
  onUpdateRentaMinima: (value: number) => void;
  equivalences: EquivalenceRule[];
  onSaveEquivalences: (rules: EquivalenceRule[]) => void;
  sources: Record<DataSourceId, SourceDatabaseState>;
  osfaState: OsfaDatabaseState;
  onRevertHistory: (source: DataSourceId, cargaId: string) => void;
  onPurgeOldHistory: (source: DataSourceId) => void;
  onOpenUpdateModal: (source: DataSourceId) => void;
  onResetSeed: () => void;
  totalClientesCompartida: number;
  excludedPre2026BySource: Record<DataSourceId, number>;
}

const SOURCE_ORDER: DataSourceId[] = ['compartida', 'osfa', 'dadse'];

export function AdminView({
  rentaMinima,
  rentaMinimaRules,
  onUpdateRentaMinima,
  equivalences,
  onSaveEquivalences,
  sources,
  osfaState,
  onRevertHistory,
  onPurgeOldHistory,
  onOpenUpdateModal,
  onResetSeed,
  totalClientesCompartida,
  excludedPre2026BySource,
}: AdminViewProps) {
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState(false);
  const [rentaInput, setRentaInput] = useState((rentaMinima * 100).toFixed(1).replace('.', ','));
  const [rentaSaved, setRentaSaved] = useState(false);

  const [newTipo, setNewTipo] = useState<'cliente' | 'laboratorio'>('cliente');
  const [newOrig, setNewOrig] = useState('');
  const [newNorm, setNewNorm] = useState('');
  const [eqError, setEqError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historySource, setHistorySource] = useState<DataSourceId>('compartida');
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const handleDownloadBackup = async () => {
    setBackupBusy('export');
    try {
      const res = await authFetch('/api/store/backup', {
        method: 'GET',
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'No se pudo descargar el respaldo.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || `meta-respaldo-bases-${new Date().toISOString().slice(0, 10)}.json.gz`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`Respaldo completo descargado (${filename}).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Error descargando el respaldo.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleRestoreBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy('import');
    try {
      const buf = await file.arrayBuffer();
      const isJson = file.name.toLowerCase().endsWith('.json');
      const res = await authFetch('/api/store/restore', {
        method: 'POST',
        headers: {
          'Content-Type': isJson ? 'application/json' : 'application/gzip',
        },
        body: buf,
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        restoredBases?: string[];
        restoredConfigs?: string[];
      };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo restaurar el respaldo.');
      }
      const count = (data.restoredBases?.length ?? 0) + (data.restoredConfigs?.length ?? 0);
      setNotice(
        `Respaldo restaurado (${count} bases/configuraciones). Todos los usuarios conectados se actualizan automáticamente.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Error restaurando el respaldo.');
    } finally {
      setBackupBusy(null);
    }
  };

  const handleSaveRenta = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number(rentaInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 60) {
      setNotice('Ingresá un porcentaje de renta mínima válido entre 0% y 60%.');
      return;
    }
    onUpdateRentaMinima(parsed / 100);
    setRentaSaved(true);
    setNotice(`Renta mínima actualizada a ${formatPercentAR(parsed / 100, 1)}.`);
    window.setTimeout(() => setRentaSaved(false), 2500);
  };

  const handleAddEquivalence = (e: FormEvent) => {
    e.preventDefault();
    const orig = newOrig.trim().replace(/\s+/g, ' ').toUpperCase();
    const norm = newNorm.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!orig || !norm) {
      setEqError('Completá tanto el valor original del Excel como el nombre unificado.');
      return;
    }
    if (
      equivalences.some(
        (r) => r.tipo === newTipo && r.valorOriginal.toUpperCase() === orig
      )
    ) {
      setEqError('Ya existe una regla de equivalencia para ese valor original.');
      return;
    }
    setEqError(null);
    const updated: EquivalenceRule[] = [
      ...equivalences,
      {
        id: `eq-${Date.now()}`,
        tipo: newTipo,
        valorOriginal: orig,
        valorNormalizado: norm,
      },
    ];
    onSaveEquivalences(updated);
    setNewOrig('');
    setNewNorm('');
    setNotice(
      `Regla agregada y reaplicada en Base compartida, OSFA y DADSE: "${orig}" → "${norm}".`
    );
  };

  const handleDeleteEquivalence = (id: string) => {
    const updated = equivalences.filter((r) => r.id !== id);
    onSaveEquivalences(updated);
    setNotice('Regla de equivalencia eliminada y bases recalculadas sin borrar registros.');
  };

  const getSourceMeta = (src: DataSourceId) => {
    if (src === 'osfa') {
      return {
        activeCount: getActiveOsfaRecords(osfaState).length,
        historicalCount: osfaState.historicalRecords.length,
        activeEntry: getActiveOsfaHistoryEntry(osfaState),
        activeCargaId: osfaState.activeCargaId,
        history: osfaState.history,
      };
    }
    const st = sources[src];
    return {
      activeCount: getActiveRecords(st).length,
      historicalCount: st.historicalRecords.length,
      activeEntry: getActiveHistoryEntry(st),
      activeCargaId: st.activeCargaId,
      history: st.history,
    };
  };

  const selectedSourceMeta = getSourceMeta(historySource);
  const compartidaActiveCount = getActiveRecords(sources.compartida).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#162C56] tracking-tight">Administración</h1>
          <p className="text-sm text-slate-600 mt-1">
            Acceso exclusivo para el rol Administrador.
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Base compartida:{' '}
            <strong className="text-[#162C56]">{formatNumberAR(totalClientesCompartida)}</strong>{' '}
            clientes únicos ({formatNumberAR(compartidaActiveCount)} registros vigentes)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenUpdateModal('compartida')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Actualizar base</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenUpdateModal('osfa')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cargar OSFA</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenUpdateModal('dadse')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cargar DADSE</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 text-xs bg-[#E6F2FA] border border-[#0070B8]/25 text-[#162C56] rounded-md flex items-center justify-between gap-4">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[#0070B8] font-medium hover:underline cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Independent Databases Management */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {SOURCE_ORDER.map((src) => {
          const meta = getSourceMeta(src);
          const isEmpty = meta.activeCount === 0;
          return (
            <div
              key={src}
              className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#0070B8] shrink-0" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[#162C56]">
                      {DATA_SOURCE_LABELS[src]}
                    </h2>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {src === 'compartida'
                      ? 'Base principal'
                      : src === 'osfa'
                      ? 'Adj. / No Adj.'
                      : 'Aislada'}
                  </span>
                </div>

                <dl className="mt-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Vigencia activa:</dt>
                    <dd className="font-mono text-[11px] text-[#162C56] truncate">
                      {meta.activeEntry ? meta.activeEntry.cargaId || meta.activeEntry.id : 'Sin cargas'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Filas vigentes:</dt>
                    <dd className="font-mono font-semibold text-[#162C56] tabular-nums">
                      {formatNumberAR(meta.activeCount)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Histórico preservado:</dt>
                    <dd className="font-mono text-slate-700 tabular-nums">
                      {formatNumberAR(meta.historicalCount)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">Última carga:</dt>
                    <dd className="font-mono text-[11px] text-slate-600 tabular-nums">
                      {meta.activeEntry ? formatDateTimeAR(meta.activeEntry.fecha) : '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onOpenUpdateModal(src)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isEmpty ? `Cargar ${DATA_SOURCE_LABELS[src]}` : `Actualizar`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySource(src)}
                  className={`px-3 py-2 text-xs font-medium border rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                    historySource === src
                      ? 'bg-[#162C56] text-white border-[#162C56]'
                      : 'bg-white text-[#162C56] border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Historial ({meta.history.length})
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Renta mínima configuration */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-sm font-semibold text-[#162C56]">Renta mínima comercial</h2>
        <p className="text-xs text-slate-500 mt-1 max-w-2xl">
          Define el umbral que separa &quot;Bajar nuestro precio&quot; de &quot;Pedir mejora al
          laboratorio&quot; en el Informe Ejecutivo y determina el costo necesario en los pedidos a
          proveedores. Se aplica a Base compartida, OSFA y DADSE. Valor inicial: 8%.
        </p>

        <form onSubmit={handleSaveRenta} className="mt-4 flex flex-wrap items-center gap-3">
          <div className="relative w-36">
            <input
              type="text"
              aria-label="Porcentaje de renta mínima"
              value={rentaInput}
              onChange={(e) => setRentaInput(e.target.value)}
              className="w-full h-10 pl-3 pr-8 text-sm font-mono font-semibold text-[#162C56] bg-white border border-slate-300 rounded-md tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">
              %
            </span>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 h-10 text-xs font-medium bg-[#162C56] hover:bg-[#0B4F8A] text-white rounded-md transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{rentaSaved ? 'Guardado' : 'Guardar renta mínima'}</span>
          </button>
          <span className="text-xs text-slate-500 tabular-nums">
            Actual en uso: <strong className="text-[#162C56]">{formatPercentAR(rentaMinima, 1)}</strong>
          </span>
        </form>

        <div className="mt-5 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-semibold text-[#162C56]">
              Historial versionado por cliente y base ({rentaMinimaRules.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Guardados desde el Dashboard (solo administradores · sin eliminar versiones previas)
            </span>
          </div>

          {rentaMinimaRules.length === 0 ? (
            <p className="text-xs text-slate-500">
              Todavía no hay rentabilidades específicas guardadas por cliente o base. Todos los
              análisis usan el respaldo global ({formatPercentAR(rentaMinima, 1)}).
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                    <th className="py-2 px-3 whitespace-nowrap">Fecha</th>
                    <th className="py-2 px-3 whitespace-nowrap">Base</th>
                    <th className="py-2 px-3">Cliente</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Anterior</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Guardado</th>
                    <th className="py-2 px-3">Usuario</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rentaMinimaRules.map((rule) => (
                    <tr key={rule.id}>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTimeAR(rule.fecha)}
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                        {DATA_SOURCE_LABELS[rule.source]}
                      </td>
                      <td className="py-2 px-3 font-medium text-[#162C56]">
                        {rule.cliente || 'Toda la base'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        {formatPercentAR(rule.valorAnterior, 1)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[11px] font-semibold text-[#0070B8] tabular-nums whitespace-nowrap">
                        {formatPercentAR(rule.valor, 1)}
                      </td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{rule.usuario}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Equivalence tables */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-[#162C56]">
            Tablas de equivalencias (Clientes y Laboratorios)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Se aplican automáticamente en Base compartida, OSFA y DADSE (tanto en LABORATORIO como
            en LAB 1), conservando los valores originales para auditoría.
          </p>

          <form onSubmit={handleAddEquivalence} className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-2">
              <select
                value={newTipo}
                onChange={(e) => setNewTipo(e.target.value as 'cliente' | 'laboratorio')}
                className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-md text-[#162C56]"
              >
                <option value="cliente">Cliente</option>
                <option value="laboratorio">Laboratorio</option>
              </select>
            </div>
            <div className="md:col-span-4">
              <input
                type="text"
                value={newOrig}
                onChange={(e) => {
                  setNewOrig(e.target.value);
                  if (eqError) setEqError(null);
                }}
                placeholder="Valor original en Excel"
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-[#162C56]"
              />
            </div>
            <div className="md:col-span-4">
              <input
                type="text"
                value={newNorm}
                onChange={(e) => {
                  setNewNorm(e.target.value);
                  if (eqError) setEqError(null);
                }}
                placeholder="Nombre normalizado"
                className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md text-[#162C56]"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full h-9 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Agregar</span>
              </button>
            </div>
          </form>
          {eqError && <p className="mt-2 text-xs text-[#991B1B]">{eqError}</p>}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                <th className="py-2.5 px-5">Tipo</th>
                <th className="py-2.5 px-4">Valor original (Excel)</th>
                <th className="py-2.5 px-4">Nombre unificado</th>
                <th className="py-2.5 px-5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {equivalences.map((rule) => (
                <tr key={rule.id}>
                  <td className="py-2.5 px-5 text-slate-600 capitalize whitespace-nowrap">
                    {rule.tipo}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">
                    {rule.valorOriginal}
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-[#162C56]">
                    {rule.valorNormalizado}
                  </td>
                  <td className="py-2.5 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteEquivalence(rule.id)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#D9383A] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Quitar</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-source Load History & Rollback by active carga_id pointer */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0070B8] shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[#162C56]">
                Historial de cargas y rollback por vigencia ({DATA_SOURCE_LABELS[historySource]})
              </h2>
              <p className="text-xs text-slate-500">
                Cambiar la vigencia mueve el puntero <code className="font-mono">carga_id</code> sin
                borrar ninguna fila histórica.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="overflow-x-auto max-w-full">
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-md min-w-max">
                {SOURCE_ORDER.map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setHistorySource(src)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      historySource === src
                        ? 'bg-white text-[#162C56] shadow-xs'
                        : 'text-slate-600 hover:text-[#162C56]'
                    }`}
                  >
                    {DATA_SOURCE_LABELS[src]}
                  </button>
                ))}
              </div>
            </div>

            {historySource === 'compartida' && (
              <button
                type="button"
                onClick={() => {
                  onResetSeed();
                  setNotice(
                    'Se restauraron los datos de ejemplo iniciales de Base compartida (OSFA y DADSE no fueron alteradas).'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-[#162C56] bg-white border border-slate-300 rounded-md cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restaurar inicial</span>
              </button>
            )}

            {selectedSourceMeta.history.length > 1 && (
              <button
                type="button"
                onClick={() => setConfirmPurgeOpen(true)}
                title={`Quitar ${selectedSourceMeta.history.length - 1} carga(s) no vigente(s) de ${DATA_SOURCE_LABELS[historySource]}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-[#B91C1C] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] bg-white border border-slate-300 rounded-md cursor-pointer transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Quitar viejas</span>
              </button>
            )}
          </div>
        </div>

        {excludedPre2026BySource[historySource] > 0 && (
          <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
            <strong className="text-[#162C56]">Corte temporal vigente (≥ 2026):</strong>{' '}
            {formatNumberAR(excludedPre2026BySource[historySource])}{' '}
            {excludedPre2026BySource[historySource] === 1
              ? 'fila vigente anterior a 2026 se conserva'
              : 'filas vigentes anteriores a 2026 se conservan'}{' '}
            sin borrarse en {DATA_SOURCE_LABELS[historySource]}, fuera del análisis activo.
          </div>
        )}

        {selectedSourceMeta.history.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Todavía no hay cargas registradas en{' '}
              <strong>{DATA_SOURCE_LABELS[historySource]}</strong>.
            </p>
            <button
              type="button"
              onClick={() => onOpenUpdateModal(historySource)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0070B8] hover:bg-[#0B4F8A] text-white rounded-md cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Subir primer Excel de {DATA_SOURCE_LABELS[historySource]}</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600">
                  <th className="py-2.5 px-5">carga_id</th>
                  <th className="py-2.5 px-4">Fecha</th>
                  <th className="py-2.5 px-4">Usuario</th>
                  <th className="py-2.5 px-4">Archivo</th>
                  <th className="py-2.5 px-4 text-right">Filas vigentes</th>
                  <th className="py-2.5 px-4">Años</th>
                  <th className="py-2.5 px-5 text-right">Vigencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {selectedSourceMeta.history.map((entry) => {
                  const cid = entry.cargaId || entry.id;
                  const isActive = cid === selectedSourceMeta.activeCargaId;
                  return (
                    <tr key={entry.id} className={isActive ? 'bg-[#F0F7FC]/60' : ''}>
                      <td className="py-2.5 px-5 font-mono text-[11px] text-[#162C56] whitespace-nowrap">
                        {cid}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTimeAR(entry.fecha)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {entry.usuario}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#162C56]">
                        {entry.nombreArchivo}
                        {entry.esInicial && (
                          <span className="text-[11px] text-slate-500 font-normal ml-1.5">
                            · Carga inicial
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#162C56]">
                        {formatNumberAR(entry.cantidadFilas)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 tabular-nums">
                        {entry.anios.join(', ')}
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        {isActive ? (
                          <span className="text-[11px] text-[#0070B8] font-semibold">
                            Vigente
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onRevertHistory(historySource, cid);
                              setNotice(
                                `Vigencia de ${DATA_SOURCE_LABELS[historySource]} cambiada a "${cid}" (${entry.nombreArchivo}). Ninguna fila histórica fue eliminada.`
                              );
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#162C56] hover:text-[#0070B8] cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Activar vigencia</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Server Backup & Restore Card */}
      <div className="bg-white border border-[#D8E2EC] rounded-xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[#162C56] flex items-center gap-2">
            <Database className="w-4 h-4 text-[#0070B8]" aria-hidden="true" />
            <span>Respaldo completo de bases</span>
          </h3>
          <p className="text-xs text-[#566885] leading-relaxed max-w-2xl">
            Descargá una copia comprimida de todas las bases vigentes y reglas (antes o después de
            republicar) o restaurala en un clic para sincronizar a todos los usuarios.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={restoreInputRef}
            type="file"
            accept=".gz,.json,application/gzip,application/json"
            className="hidden"
            onChange={handleRestoreBackupFile}
          />
          <button
            type="button"
            disabled={backupBusy !== null}
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#162C56] hover:bg-[#0B4F8A] disabled:opacity-60 text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{backupBusy === 'export' ? 'Generando...' : 'Descargar respaldo (.gz)'}</span>
          </button>
          <button
            type="button"
            disabled={backupBusy !== null}
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white hover:bg-[#F0F4F8] disabled:opacity-60 text-[#162C56] border border-[#D8E2EC] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{backupBusy === 'import' ? 'Restaurando...' : 'Restaurar respaldo'}</span>
          </button>
        </div>
      </div>

      {confirmPurgeOpen && selectedSourceMeta.history.length > 1 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#162C56]/50 p-4 print-screen-only"
          role="dialog"
          aria-modal="true"
          aria-labelledby="purge-old-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-2.5">
              <Trash2 className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h3 id="purge-old-title" className="text-sm font-bold text-[#162C56]">
                  Quitar cargas viejas ({DATA_SOURCE_LABELS[historySource]})
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Se quitarán{' '}
                  <strong className="text-[#162C56]">
                    {selectedSourceMeta.history.length - 1}
                  </strong>{' '}
                  {selectedSourceMeta.history.length - 1 === 1
                    ? 'carga anterior no vigente'
                    : 'cargas anteriores no vigentes'}
                  . La carga <strong>&apos;Vigente&apos;</strong> actual no se verá afectada.
                  ¿Deseás continuar?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmPurgeOpen(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const removed = selectedSourceMeta.history.length - 1;
                  onPurgeOldHistory(historySource);
                  setConfirmPurgeOpen(false);
                  setNotice(
                    `Se quitaron ${removed} ${
                      removed === 1 ? 'carga anterior no vigente' : 'cargas anteriores no vigentes'
                    } de ${DATA_SOURCE_LABELS[historySource]}. La carga Vigente actual quedó intacta.`
                  );
                }}
                className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md cursor-pointer"
              >
                Sí, quitar viejas
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
