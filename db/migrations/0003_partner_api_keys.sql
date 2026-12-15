-- 0003_partner_api_keys.sql — gerada a partir de docs/architecture/data-model.md §5. Imutável após merge (ADR-04).
CREATE TABLE partner_api_keys (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  key_hash   text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
