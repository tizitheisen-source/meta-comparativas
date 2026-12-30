export const ADMIN_EMAILS = [
  'ttheisen@meta.com.ar',
  'licitaciones@meta.com.ar',
  'tizitheisen@gmail.com',
] as const;

export const CORPORATE_EMAIL_REGEX = /^[^@\s]+@meta\.com\.ar$/;

export const CORPORATE_ROLES = [
  'Administrador',
  'Ejecutivo',
  'Licitaciones',
  'Ventas',
  'Comercial',
] as const;

export const MONTH_NAMES: Record<number, string> = {
  1: 'Enero',
  2: 'Febrero',
  3: 'Marzo',
  4: 'Abril',
  5: 'Mayo',
  6: 'Junio',
  7: 'Julio',
  8: 'Agosto',
  9: 'Septiembre',
  10: 'Octubre',
  11: 'Noviembre',
  12: 'Diciembre',
};

export const MONTH_SHORT: Record<number, string> = {
  1: 'Ene',
  2: 'Feb',
  3: 'Mar',
  4: 'Abr',
  5: 'May',
  6: 'Jun',
  7: 'Jul',
  8: 'Ago',
  9: 'Sep',
  10: 'Oct',
  11: 'Nov',
  12: 'Dic',
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isBasicEmailValid(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

export function isMetaCorporateEmail(email: string): boolean {
  return CORPORATE_EMAIL_REGEX.test(normalizeEmail(email));
}

export function isAdminEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return (ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function isAuthorizedAccessEmail(email: string): boolean {
  return isMetaCorporateEmail(email) || isAdminEmail(email);
}

/**
 * Formats numbers in Argentine currency format: "$ 1.234.567,00"
 */
export function formatCurrencyARS(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return `$ ${formatted}`;
}

/**
 * Compact ARS currency for chart axes (e.g. "$ 518,8 M")
 */
export function formatCurrencyCompact(value: number): string {
  if (!Number.isFinite(value)) return '$ 0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `$ ${(value / 1_000_000_000).toFixed(1).replace('.', ',')} MM`;
  }
  if (abs >= 1_000_000) {
    return `$ ${(value / 1_000_000).toFixed(1).replace('.', ',')} M`;
  }
  if (abs >= 1_000) {
    return `$ ${(value / 1_000).toFixed(0)} mil`;
  }
  return `$ ${Math.round(value)}`;
}

export function formatNumberAR(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/**
 * Formats ratio (e.g., 0.2222) as Argentine percentage ("22,2%")
 */
export function formatPercentAR(ratio: number | null | undefined, decimals = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  const formatted = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(ratio * 100);
  return `${formatted}%`;
}

/**
 * Formats ISO date yyyy-mm-dd or Date to dd/mm/aaaa
 */
export function formatDateAR(value: string | Date | null | undefined): string {
  if (!value) return '—';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '—';
    const d = String(value.getDate()).padStart(2, '0');
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const y = value.getFullYear();
    return `${d}/${m}/${y}`;
  }
  const str = String(value).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
  if (dmyMatch) {
    return `${dmyMatch[1].padStart(2, '0')}/${dmyMatch[2].padStart(2, '0')}/${dmyMatch[3]}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, '0');
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const y = parsed.getFullYear();
    return `${d}/${m}/${y}`;
  }
  return str;
}

export function formatDateTimeAR(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatDateAR(d)} ${hh}:${mm}`;
}

export function formatMonthSelection(anio: number | 'TODOS', meses: number[]): string {
  const yearLabel = anio === 'TODOS' ? 'Todos (≥ 2026)' : String(anio);
  if (meses.length === 0) return yearLabel;
  const sorted = [...meses].sort((a, b) => a - b);
  if (sorted.length <= 3) {
    return `${sorted.map((m) => MONTH_NAMES[m]).join(', ')} ${anio === 'TODOS' ? '(≥ 2026)' : anio}`;
  }
  return `${sorted.length} meses seleccionados · ${yearLabel}`;
}
