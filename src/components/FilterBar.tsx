import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, Database, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { SOURCE_FILTER_LABELS, SourceFilterId, FilterState } from '../types';
import { formatNumberAR, MONTH_NAMES, MONTH_SHORT } from '../utils/format';

interface FilterBarProps {
  activeSource: SourceFilterId;
  onChangeSource: (source: SourceFilterId) => void;
  sourceCounts: Record<SourceFilterId, number>;
  filters: FilterState;
  onChange: (next: FilterState) => void;
  clientes: string[];
  laboratorios: string[];
  ganadores: string[];
  anios: number[];
  totalFiltrados: number;
  totalBase: number;
  isAdmin?: boolean;
}

const SOURCE_ORDER: SourceFilterId[] = ['compartida', 'osfa', 'dadse', 'todas'];

export function FilterBar({
  activeSource,
  onChangeSource,
  sourceCounts,
  filters,
  onChange,
  clientes,
  laboratorios,
  ganadores,
  anios,
  totalFiltrados,
  totalBase,
  isAdmin = false,
}: FilterBarProps) {
  const [monthsOpen, setMonthsOpen] = useState(false);
  const [clientOpen, setClientOpen] = useState(false);
  const [clientQuery, setClientQuery] = useState('');
  const [ganadorOpen, setGanadorOpen] = useState(false);
  const [ganadorQuery, setGanadorQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('meta_filters_panel_open');
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // ignore storage errors
    }
    return typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
  });
  const popoverRef = useRef<HTMLDivElement>(null);
  const clientPopoverRef = useRef<HTMLDivElement>(null);
  const ganadorPopoverRef = useRef<HTMLDivElement>(null);

  const toggleFiltersPanel = () => {
    setFiltersOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('meta_filters_panel_open', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setMonthsOpen(false);
      }
      if (clientPopoverRef.current && !clientPopoverRef.current.contains(e.target as Node)) {
        setClientOpen(false);
      }
      if (ganadorPopoverRef.current && !ganadorPopoverRef.current.contains(e.target as Node)) {
        setGanadorOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMonthsOpen(false);
        setClientOpen(false);
        setGanadorOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const filteredClientOptions = clientQuery.trim()
    ? clientes.filter((c) => c.toLowerCase().includes(clientQuery.trim().toLowerCase()))
    : clientes;

  const filteredGanadorOptions = ganadorQuery.trim()
    ? ganadores.filter((g) => g.toLowerCase().includes(ganadorQuery.trim().toLowerCase()))
    : ganadores;

  const activeFilterCount =
    (filters.cliente !== '' ? 1 : 0) +
    (filters.busqueda.trim() !== '' ? 1 : 0) +
    (filters.laboratorio !== '' ? 1 : 0) +
    (filters.ganador !== '' ? 1 : 0) +
    (filters.lab1 !== '' ? 1 : 0) +
    (filters.anio !== 'TODOS' ? 1 : 0) +
    (filters.meses.length > 0 ? 1 : 0) +
    (filters.resultado !== 'TODOS' ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0;

  const toggleMonth = (m: number) => {
    const exists = filters.meses.includes(m);
    const nextMeses = exists
      ? filters.meses.filter((x) => x !== m)
      : [...filters.meses, m].sort((a, b) => a - b);
    onChange({ ...filters, meses: nextMeses });
  };

  const monthsLabel =
    filters.meses.length === 0
      ? 'Todos los meses'
      : filters.meses.length <= 2
      ? filters.meses.map((m) => MONTH_SHORT[m]).join(', ')
      : `${filters.meses.length} meses`;

  return (
    <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-[#D8E2EC] print-screen-only">
      <div className="px-3 sm:px-6 lg:px-8 py-2 border-b border-[#162C56]/8 bg-[#FAFCFE] flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={toggleFiltersPanel}
          aria-expanded={filtersOpen}
          aria-controls="global-filters-panel"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold rounded-md border transition-colors cursor-pointer whitespace-nowrap print-screen-only ${
            filtersOpen
              ? 'bg-[#162C56] text-white border-[#162C56] hover:bg-[#0070B8] hover:border-[#0070B8]'
              : activeFilterCount > 0
              ? 'bg-[#E6F2FA] text-[#0070B8] border-[#0070B8]/50 hover:bg-[#D5E9F7]'
              : 'bg-white text-[#162C56] border-[#CBD5E1] hover:bg-[#F0F4F8]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Filtros</span>
          {activeFilterCount > 0 && (
            <span
              className={`font-mono text-[10px] font-bold px-1.5 py-0.2 rounded tabular-nums ${
                filtersOpen
                  ? 'bg-[#82C31A] text-[#162C56]'
                  : 'bg-[#0070B8] text-white'
              }`}
            >
              {activeFilterCount}
            </span>
          )}
          {filtersOpen ? (
            <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>

      {filtersOpen && (
      <div id="global-filters-panel" className="px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 space-y-3">
        <div className="pb-2.5 border-b border-[#162C56]/8 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <span className="inline-flex items-center gap-1.5 meta-label mr-1">
              <Database className="w-3.5 h-3.5 text-[#0070B8]" aria-hidden="true" />
              <span>Origen de base</span>
            </span>
            <div className="overflow-x-auto max-w-full">
              <div className="inline-flex items-center gap-1 bg-[#EBF0F6] p-0.5 rounded-lg min-w-max">
                {SOURCE_ORDER.map((src) => {
                  const active = activeSource === src;
                  return (
                    <button
                      key={src}
                      type="button"
                      onClick={() => onChangeSource(src)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#0070B8] text-white shadow-xs'
                          : 'text-[#566885] hover:text-[#162C56] hover:bg-white/60'
                      }`}
                    >
                      {SOURCE_FILTER_LABELS[src]}{' '}
                      <span
                        className={`font-mono tabular-nums ${
                          active ? 'text-white/80' : 'text-[#566885]/80'
                        }`}
                      >
                        ({formatNumberAR(sourceCounts[src])})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <span className="text-[11px] text-[#566885]">
            {activeSource === 'todas'
              ? 'Vista consolidada de comparativas (Base compartida + DADSE; OSFA se analiza aparte)'
              : activeSource === 'compartida'
              ? 'Base principal compartida (aislada de OSFA y DADSE)'
              : activeSource === 'osfa'
              ? 'Base independiente OSFA (Adjudicados vs. No Adjudicados en promedios)'
              : `Base independiente ${SOURCE_FILTER_LABELS[activeSource]} (sin mezclar con otras bases)`}
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          {/* Cliente (buscable, lista completa sin recortes e independiente de otros filtros) */}
          <div className="w-full sm:w-[calc(50%-0.3125rem)] lg:w-[210px] lg:shrink-0 relative" ref={clientPopoverRef}>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1 px-0.5">
              Cliente
            </span>
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={clientOpen}
              onClick={() => setClientOpen((prev) => !prev)}
              className="w-full h-9 px-2.5 text-xs font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] hover:bg-white flex items-center justify-between gap-1.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
              title={filters.cliente || `Todos los clientes (${clientes.length})`}
            >
              <span className="truncate text-left">
                {filters.cliente || `Todos (${clientes.length})`}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#566885] shrink-0" aria-hidden="true" />
            </button>

            {clientOpen && (
              <div className="absolute left-0 mt-1.5 w-80 max-w-[90vw] bg-white border border-[#D8E2EC] rounded-xl shadow-lg z-30 overflow-hidden">
                <div className="p-2 border-b border-[#162C56]/8">
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-[#566885] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      autoFocus
                      value={clientQuery}
                      onChange={(e) => setClientQuery(e.target.value)}
                      placeholder={`Buscar entre ${clientes.length} clientes...`}
                      className="w-full h-8 pl-8 pr-2.5 text-xs bg-[#FAFCFE] border border-[#D8E2EC] rounded-md text-[#162C56] placeholder:text-[#566885]/70 focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                    />
                  </div>
                </div>
                <div
                  role="listbox"
                  aria-label="Listado completo de clientes"
                  className="max-h-72 overflow-y-auto py-1"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={filters.cliente === ''}
                    onClick={() => {
                      onChange({ ...filters, cliente: '' });
                      setClientOpen(false);
                      setClientQuery('');
                    }}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors cursor-pointer ${
                      filters.cliente === ''
                        ? 'bg-[#E6F2FA] text-[#0070B8] font-bold'
                        : 'text-[#162C56] hover:bg-[#F3F7FA] font-medium'
                    }`}
                  >
                    Todos los clientes ({clientes.length})
                  </button>
                  {filteredClientOptions.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-[#566885] text-center">
                      Sin coincidencias para &quot;{clientQuery}&quot;
                    </div>
                  ) : (
                    filteredClientOptions.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="option"
                        aria-selected={filters.cliente === c}
                        onClick={() => {
                          onChange({ ...filters, cliente: c });
                          setClientOpen(false);
                          setClientQuery('');
                        }}
                        className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer ${
                          filters.cliente === c
                            ? 'bg-[#162C56] text-white font-semibold'
                            : 'text-[#162C56] hover:bg-[#F3F7FA]'
                        }`}
                      >
                        {c}
                      </button>
                    ))
                  )}
                </div>
                <div className="px-3 py-1.5 border-t border-[#162C56]/8 bg-[#FAFCFE] text-[10px] text-[#566885] font-mono tabular-nums">
                  {filteredClientOptions.length} de {clientes.length} clientes únicos en base
                </div>
              </div>
            )}
          </div>

          {/* Detalle / Medicación */}
          <div className="w-full sm:w-[calc(50%-0.3125rem)] lg:flex-1 lg:min-w-[180px] relative">
            <label
              htmlFor="flt-busqueda"
              className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1 px-0.5"
            >
              Búsqueda
            </label>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#566885] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="flt-busqueda"
                type="text"
                value={filters.busqueda}
                onChange={(e) => onChange({ ...filters, busqueda: e.target.value })}
                placeholder="Detalle, monodroga o proceso..."
                className="w-full h-9 pl-8 pr-2.5 text-xs bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] placeholder:text-[#566885]/70 focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
              />
            </div>
          </div>

          {/* Botón 1: "Laboratorio (todos)" — nomenclador único depurado del producto */}
          <div className="w-full sm:w-[calc(50%-0.3125rem)] lg:w-[215px] lg:shrink-0">
            <label
              htmlFor="flt-laboratorio"
              className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0070B8] mb-1 px-0.5"
              title="Nomenclador único depurado de laboratorios del producto (sin duplicados ni los 7 removidos)"
            >
              <span className="truncate">Laboratorio</span>
              <span className="font-mono text-[9px] font-semibold text-[#566885] shrink-0">
                {laboratorios.length}
              </span>
            </label>
            <select
              id="flt-laboratorio"
              value={filters.laboratorio}
              onChange={(e) =>
                onChange({ ...filters, laboratorio: e.target.value, lab1: '' })
              }
              className={`w-full h-9 px-2.5 text-xs font-semibold rounded-lg text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] border ${
                filters.laboratorio
                  ? 'bg-[#F0F7FC] border-[#0070B8]'
                  : 'bg-[#FAFCFE] border-[#D8E2EC]'
              }`}
            >
              <option value="">Laboratorio (todos)</option>
              {laboratorios.map((lab) => (
                <option key={lab} value={lab}>
                  {lab}
                </option>
              ))}
            </select>
          </div>

          {/* Botón 2 (al lado): "Ganador (todos)" — desplegable searchable dinámico desde LAB 1 / GANADOR */}
          <div
            className="w-full sm:w-[calc(50%-0.3125rem)] lg:w-[215px] lg:shrink-0 relative"
            ref={ganadorPopoverRef}
          >
            <span
              className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-[#162C56] mb-1 px-0.5"
              title="Lista dinámica de ganadores y oferentes presentes en el archivo (incluye META, LAB 1 y N/A como sin info)"
            >
              <span className="truncate">Ganador</span>
              <span className="font-mono text-[9px] font-semibold text-[#566885] shrink-0">
                {ganadores.length}
              </span>
            </span>
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={ganadorOpen}
              onClick={() => setGanadorOpen((prev) => !prev)}
              className={`w-full h-9 px-2.5 text-xs font-semibold rounded-lg flex items-center justify-between gap-1.5 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] border ${
                filters.ganador === 'META'
                  ? 'bg-[#F5FAEF] border-[#82C31A] text-[#162C56]'
                  : filters.ganador
                  ? 'bg-[#F0F7FC] border-[#0070B8] text-[#162C56]'
                  : 'bg-[#FAFCFE] border-[#D8E2EC] text-[#162C56] hover:bg-white'
              }`}
              title={filters.ganador || `Ganador (todos · ${ganadores.length})`}
            >
              <span className="inline-flex items-center gap-1.5 truncate text-left">
                {filters.ganador === 'META' && (
                  <span
                    className="w-2 h-2 rounded-full bg-[#82C31A] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">
                  {filters.ganador || 'Ganador (todos)'}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#566885] shrink-0" aria-hidden="true" />
            </button>

            {ganadorOpen && (
              <div className="absolute left-0 mt-1.5 w-72 max-w-[90vw] bg-white border border-[#D8E2EC] rounded-xl shadow-lg z-30 overflow-hidden">
                <div className="p-2 border-b border-[#162C56]/8">
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-[#566885] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      autoFocus
                      value={ganadorQuery}
                      onChange={(e) => setGanadorQuery(e.target.value)}
                      placeholder={`Buscar ganador (${ganadores.length})...`}
                      className="w-full h-8 pl-8 pr-2.5 text-xs bg-[#FAFCFE] border border-[#D8E2EC] rounded-md text-[#162C56] placeholder:text-[#566885]/70 focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8]"
                    />
                  </div>
                </div>
                <div
                  role="listbox"
                  aria-label="Listado dinámico de ganadores"
                  className="max-h-72 overflow-y-auto py-1"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={filters.ganador === ''}
                    onClick={() => {
                      onChange({ ...filters, ganador: '', lab1: '' });
                      setGanadorOpen(false);
                      setGanadorQuery('');
                    }}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors cursor-pointer ${
                      filters.ganador === ''
                        ? 'bg-[#E6F2FA] text-[#0070B8] font-bold'
                        : 'text-[#162C56] hover:bg-[#F3F7FA] font-medium'
                    }`}
                  >
                    Ganador (todos)
                  </button>
                  {filteredGanadorOptions.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-[#566885] text-center">
                      Sin coincidencias para &quot;{ganadorQuery}&quot;
                    </div>
                  ) : (
                    <>
                      {filteredGanadorOptions
                        .filter((g) => g !== 'N/A')
                        .map((g) => {
                          const isMeta = g === 'META';
                          const selected = filters.ganador === g;
                          return (
                            <button
                              key={g}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => {
                                onChange({ ...filters, ganador: g, lab1: '' });
                                setGanadorOpen(false);
                                setGanadorQuery('');
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                selected
                                  ? isMeta
                                    ? 'bg-[#82C31A] text-[#162C56] font-bold'
                                    : 'bg-[#162C56] text-white font-semibold'
                                  : isMeta
                                  ? 'bg-[#F5FAEF] text-[#162C56] font-bold hover:bg-[#E7F4D5]'
                                  : 'text-[#162C56] hover:bg-[#F3F7FA]'
                              }`}
                            >
                              <span className="truncate">{g}</span>
                              {isMeta && (
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                    selected
                                      ? 'bg-[#162C56]/15 text-[#162C56]'
                                      : 'bg-[#82C31A] text-[#162C56]'
                                  }`}
                                >
                                  META
                                </span>
                              )}
                            </button>
                          );
                        })}
                      {filteredGanadorOptions.includes('N/A') && (
                        <>
                          <div className="my-1 border-t border-[#D8E2EC]" />
                          <button
                            type="button"
                            role="option"
                            aria-selected={filters.ganador === 'N/A'}
                            onClick={() => {
                              onChange({ ...filters, ganador: 'N/A', lab1: '' });
                              setGanadorOpen(false);
                              setGanadorQuery('');
                            }}
                            className={`w-full text-left px-3 py-1.5 text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              filters.ganador === 'N/A'
                                ? 'bg-[#162C56] text-white font-semibold'
                                : 'text-[#566885] hover:bg-[#F3F7FA] italic'
                            }`}
                          >
                            <span>N/A</span>
                            <span className="text-[10px] opacity-80">Sin info</span>
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
                <div className="px-3 py-1.5 border-t border-[#162C56]/8 bg-[#FAFCFE] text-[10px] text-[#566885] font-mono tabular-nums">
                  {filteredGanadorOptions.length} de {ganadores.length} ganadores en base
                </div>
              </div>
            )}
          </div>

          {/* Año + Meses multi-select */}
          <div className="w-full sm:w-[calc(60%-0.3125rem)] xl:w-[220px] xl:shrink-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1 px-0.5">
              Período (≥ 2026)
            </span>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Año (desde 2026)"
                value={filters.anio}
                onChange={(e) =>
                  onChange({
                    ...filters,
                    anio: e.target.value === 'TODOS' ? 'TODOS' : Number(e.target.value),
                  })
                }
                className="w-[82px] shrink-0 h-9 px-2 text-xs font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] font-mono tabular-nums"
              >
                <option value="TODOS">≥ 2026</option>
                {anios.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>

              <div className="relative flex-1 min-w-0" ref={popoverRef}>
                <button
                  type="button"
                  onClick={() => setMonthsOpen((prev) => !prev)}
                  className="w-full h-9 px-2.5 text-xs font-semibold bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] hover:bg-white flex items-center justify-between gap-1.5 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Calendar className="w-3.5 h-3.5 text-[#566885] shrink-0" aria-hidden="true" />
                    <span className="truncate">{monthsLabel}</span>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#566885] shrink-0" aria-hidden="true" />
                </button>

                {monthsOpen && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-60 max-w-[90vw] bg-white border border-[#D8E2EC] rounded-xl shadow-lg p-3 z-30">
                    <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-[#162C56]/8">
                      <span className="text-xs font-bold text-[#162C56]">Seleccionar meses</span>
                      {filters.meses.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onChange({ ...filters, meses: [] })}
                          className="text-[11px] font-semibold text-[#0070B8] hover:underline cursor-pointer"
                        >
                          Todos
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {Object.entries(MONTH_NAMES).map(([numStr, name]) => {
                        const num = Number(numStr);
                        const checked = filters.meses.includes(num);
                        return (
                          <button
                            key={num}
                            type="button"
                            onClick={() => toggleMonth(num)}
                            className={`text-left px-2 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#162C56] text-white font-semibold'
                                : 'text-[#162C56] hover:bg-[#F3F7FA]'
                            }`}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Resultado segmented control */}
          <div className="w-full sm:w-[calc(40%-0.3125rem)] xl:w-[155px] xl:shrink-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#566885] mb-1 px-0.5">
              Resultado
            </span>
            <div className="flex items-center bg-[#E8EEF5] p-0.5 rounded-lg h-9 w-full">
              {(['TODOS', 'GANADOS', 'PERDIDOS'] as const).map((opt) => {
                const active = filters.resultado === opt;
                const label = opt === 'TODOS' ? 'Todos' : opt === 'GANADOS' ? 'Gan.' : 'Perd.';
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onChange({ ...filters, resultado: opt })}
                    className={`flex-1 h-full text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#162C56] shadow-xs'
                        : 'text-[#566885] hover:text-[#162C56]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Summary & clear row */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#566885]">
          <div className="tabular-nums flex flex-wrap items-center gap-y-1">
            <span>
              Mostrando <strong className="text-[#162C56] font-bold">{totalFiltrados}</strong> de{' '}
              {totalBase} renglones
            </span>
            {filters.cliente && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>Cliente: <strong className="text-[#162C56]">{filters.cliente}</strong></span>
              </>
            )}
            {filters.laboratorio && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="text-[#0070B8] font-semibold">
                  Laboratorio: {filters.laboratorio}
                </span>
              </>
            )}
            {filters.ganador && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span
                  className={
                    filters.ganador === 'META'
                      ? 'px-1.5 py-0.5 rounded bg-[#82C31A] text-[#162C56] font-bold'
                      : 'text-[#162C56] font-semibold'
                  }
                >
                  Ganador: {filters.ganador}
                  {filters.ganador === 'N/A' ? ' (sin info)' : ''}
                </span>
              </>
            )}
            {filters.anio !== 'TODOS' && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>{filters.anio}</span>
              </>
            )}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="text-[#566885]">
              {clientes.length} clientes únicos desde 2026 ({totalBase} registros vigentes ≥ 2026)
            </span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  cliente: '',
                  busqueda: '',
                  laboratorio: '',
                  ganador: '',
                  lab1: '',
                  anio: 'TODOS',
                  meses: [],
                  resultado: 'TODOS',
                })
              }
              className="inline-flex items-center gap-1 text-[#0070B8] hover:text-[#0B4F8A] font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Limpiar filtros</span>
            </button>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
