// F03 — código do ingresso (R09): `CAT-XXXX-XXXX` em Crockford base32 (sem I, L, O, U: evita ambiguidade
// na digitação do check-in). Gerado com crypto.randomInt; a unicidade é garantida pela UNIQUE do banco.
import { randomInt } from 'node:crypto';

export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_REGEX = /^CAT-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

function block(): string {
  let out = '';
  for (let i = 0; i < 4; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function generateTicketCode(): string {
  return `CAT-${block()}-${block()}`;
}
