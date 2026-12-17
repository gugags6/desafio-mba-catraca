// F07 — validação dos parâmetros de busca (spec §4–5). Função pura: sem banco, sem relógio.

export interface SearchCriteria {
  /** Normalizado: sem acentos, minúsculo, sem espaços nas pontas ('' = sem filtro). */
  q: string;
  /** 'AAAA-MM-DD' (data local de America/Sao_Paulo), inclusivo. */
  from: string | null;
  /** 'AAAA-MM-DD' (data local de America/Sao_Paulo), inclusivo. */
  to: string | null;
  /** true somente com `available=1`. */
  onlyAvailable: boolean;
}

export type SearchField = 'q' | 'from' | 'to';

export type ParseResult =
  { ok: true; criteria: SearchCriteria } | { ok: false; errors: Partial<Record<SearchField, string>> };

/** Valores como enviados (para re-renderizar o formulário). */
export interface RawSearchValues {
  q: string;
  from: string;
  to: string;
  available: string;
}

export const SEARCH_MESSAGES = {
  invalidDate: 'Informe uma data válida (AAAA-MM-DD).',
  toBeforeFrom: 'A data final deve ser igual ou posterior à inicial.',
  qTooLong: 'A busca deve ter no máximo 100 caracteres.',
} as const;

export const MAX_QUERY_LENGTH = 100;

/** Remove acentos, passa para minúsculas e tira espaços das pontas (spec §5). */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Parâmetro repetido → primeiro valor; ausente ou não-string → ''. */
function first(value: unknown): string {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === 'string' ? v : '';
}

export function rawSearchValues(query: unknown): RawSearchValues {
  const q = typeof query === 'object' && query !== null ? (query as Record<string, unknown>) : {};
  return { q: first(q.q), from: first(q.from), to: first(q.to), available: first(q.available) };
}

/** `AAAA-MM-DD` e data existente no calendário (rejeita `2030-02-30`). */
export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function parseSearchCriteria(query: unknown): ParseResult {
  const raw = rawSearchValues(query);
  const errors: Partial<Record<SearchField, string>> = {};

  const qTrimmed = raw.q.trim();
  if (qTrimmed.length > MAX_QUERY_LENGTH) errors.q = SEARCH_MESSAGES.qTooLong;

  const from = raw.from === '' ? null : raw.from;
  const to = raw.to === '' ? null : raw.to;
  if (from !== null && !isValidDate(from)) errors.from = SEARCH_MESSAGES.invalidDate;
  if (to !== null && !isValidDate(to)) errors.to = SEARCH_MESSAGES.invalidDate;
  if (from !== null && to !== null && !errors.from && !errors.to && from > to) {
    errors.to = SEARCH_MESSAGES.toBeforeFrom;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    criteria: { q: normalizeText(qTrimmed), from, to, onlyAvailable: raw.available === '1' },
  };
}
