// F02 — parsing do formulário e validação de R01 (spec §4). A validação roda SEMPRE no backend.
import type { EventInput } from '../../shared/contracts/events.ts';

export type EventField = 'name' | 'venue' | 'startsAt' | 'capacity' | 'price';
export type FieldErrors = Partial<Record<EventField, string>>;

export const EVENT_MESSAGES = {
  name: 'Informe o nome do evento (até 120 caracteres).',
  venue: 'Informe o local (até 200 caracteres).',
  startsAt: 'Informe a data e a hora de início.',
  startsAtPast: 'A data de início deve estar no futuro.',
  capacity: 'A lotação deve ser um número inteiro entre 1 e 100000.',
  price: 'Informe um preço maior que zero (ex.: 150,00).',
  cancelled: 'Evento cancelado não pode ser alterado.',
  notDraft: 'Somente rascunhos podem ser publicados.',
} as const;

export function capacityBelowOccupiedMessage(occupied: number): string {
  return `A lotação não pode ser menor que as vagas já ocupadas (${occupied}).`;
}

/** Fuso de entrada e exibição (A16). O Brasil não tem horário de verão desde 2019: offset fixo −03:00. */
export const EVENT_TIME_ZONE = 'America/Sao_Paulo';
const SAO_PAULO_OFFSET = '-03:00';
export const MAX_CAPACITY = 100_000;
export const MAX_PRICE_CENTS = 1_000_000_000;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function validParts(y: number, mo: number, d: number, h: number, mi: number, s: number): boolean {
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || s > 59) return false;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

/**
 * `startsAt`: ISO 8601 com `Z`/offset, ou `datetime-local` (`YYYY-MM-DDTHH:MM[:SS]`) interpretado em
 * America/Sao_Paulo. Datas impossíveis (30/02, 25h) são recusadas em vez de "rolar".
 */
export function parseStartsAt(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  const iso = ISO_RE.exec(v);
  const local = iso ? null : LOCAL_RE.exec(v);
  const m = iso ?? local;
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const s = Number(m[6] ?? 0);
  if (!validParts(y, mo, d, h, mi, s)) return null;
  const date = new Date(iso ? v : `${v.length === 16 ? `${v}:00` : v}${SAO_PAULO_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `capacity`: inteiro decimal 1..100000 (sem sinal, ponto ou espaço). */
export function parseCapacity(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[0-9]{1,7}$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= 1 && n <= MAX_CAPACITY ? n : null;
}

/** `price` em reais (`150`, `150.5`, `150,00`) → centavos inteiros, 1..10⁹. */
export function parsePriceCents(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^([0-9]{1,8})(?:[.,]([0-9]{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= MAX_PRICE_CENTS ? cents : null;
}

function str(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  return typeof v === 'string' ? v : '';
}

export type EventFormParse = { ok: true; input: EventInput } | { ok: false; fields: FieldErrors };

/** Converte o formulário em `EventInput` (formato). A regra "início no futuro" é de `validateEventInput`. */
export function parseEventForm(body: unknown): EventFormParse {
  const b = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const fields: FieldErrors = {};
  const name = str(b, 'name').trim();
  const venue = str(b, 'venue').trim();
  const startsAt = parseStartsAt(b.startsAt);
  const capacity = parseCapacity(b.capacity);
  const priceCents = parsePriceCents(b.price);
  if (name.length < 1 || name.length > 120) fields.name = EVENT_MESSAGES.name;
  if (venue.length < 1 || venue.length > 200) fields.venue = EVENT_MESSAGES.venue;
  if (!startsAt) fields.startsAt = EVENT_MESSAGES.startsAt;
  if (capacity === null) fields.capacity = EVENT_MESSAGES.capacity;
  if (priceCents === null) fields.price = EVENT_MESSAGES.price;
  if (Object.keys(fields).length > 0 || !startsAt || capacity === null || priceCents === null) {
    return { ok: false, fields };
  }
  return { ok: true, input: { name, venue, startsAt, capacity, priceCents } };
}

/** R01 no domínio: vale para qualquer chamador do serviço (não só o formulário). */
export function validateEventInput(input: EventInput, now: Date): FieldErrors {
  const fields: FieldErrors = {};
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const venue = typeof input.venue === 'string' ? input.venue.trim() : '';
  if (name.length < 1 || name.length > 120) fields.name = EVENT_MESSAGES.name;
  if (venue.length < 1 || venue.length > 200) fields.venue = EVENT_MESSAGES.venue;
  if (!(input.startsAt instanceof Date) || Number.isNaN(input.startsAt.getTime())) {
    fields.startsAt = EVENT_MESSAGES.startsAt;
  } else if (input.startsAt.getTime() <= now.getTime()) {
    fields.startsAt = EVENT_MESSAGES.startsAtPast;
  }
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > MAX_CAPACITY) {
    fields.capacity = EVENT_MESSAGES.capacity;
  }
  if (!Number.isInteger(input.priceCents) || input.priceCents < 1 || input.priceCents > MAX_PRICE_CENTS) {
    fields.price = EVENT_MESSAGES.price;
  }
  return fields;
}

// ---- formatação (exibição e preenchimento do formulário) ----
const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: EVENT_TIME_ZONE,
});
const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatDateTime(date: Date): string {
  return dateFmt.format(date);
}
export function formatPrice(cents: number): string {
  return moneyFmt.format(cents / 100);
}
/** Valor para `<input type="datetime-local">` em America/Sao_Paulo. */
export function toLocalInput(date: Date): string {
  return new Date(date.getTime() - 3 * 3600_000).toISOString().slice(0, 16);
}
/** Valor para o campo de preço (`150,00`). */
export function toPriceInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
}
