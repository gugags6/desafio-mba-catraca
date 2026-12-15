// F05 — PartnerKeyService: lookup pelo SHA-256 da chave (só o hash é persistido, security.md §4).

import type { PartnerKeyService } from '../../shared/contracts/partner.ts';
import { hashApiKey } from '../../shared/crypto/api-key.ts';
import type { Db } from '../../shared/db/index.ts';

/** Chaves reais têm dezenas de caracteres; nada acima disso precisa ir ao banco. */
const MAX_KEY_LENGTH = 512;

export function createPartnerKeyService(db: Db): PartnerKeyService {
  return {
    async authenticate(rawKey) {
      if (typeof rawKey !== 'string') return null;
      const key = rawKey.trim();
      if (!key || key.length > MAX_KEY_LENGTH) return null;
      const [row] = await db.query<{ id: string }>(
        'SELECT id FROM partner_api_keys WHERE key_hash = $1 AND revoked_at IS NULL',
        [hashApiKey(key)],
      );
      return row ? { partnerKeyId: row.id } : null;
    },
  };
}
