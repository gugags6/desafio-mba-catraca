import { createHash } from 'node:crypto';

/** SHA-256 hex da chave de parceiro. Só o hash é persistido (security.md §4). */
export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}
