-- 0004_tickets.sql — gerada a partir de docs/architecture/data-model.md §5. Imutável após merge (ADR-04).
CREATE TABLE tickets (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          uuid NOT NULL REFERENCES events(id),
  code              text NOT NULL UNIQUE,
  status            text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  price_cents       integer NOT NULL CHECK (price_cents > 0),
  channel           text NOT NULL CHECK (channel IN ('web','partner')),
  buyer_email       text NOT NULL,
  buyer_user_id     uuid REFERENCES users(id),
  partner_key_id    uuid REFERENCES partner_api_keys(id),
  checked_in        boolean NOT NULL DEFAULT false,
  checked_in_at     timestamptz,
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((channel = 'web' AND buyer_user_id IS NOT NULL)
      OR (channel = 'partner' AND partner_key_id IS NOT NULL)),
  CHECK (NOT checked_in OR status IN ('confirmed','refunded')),
  CHECK (checked_in = (checked_in_at IS NOT NULL))
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_buyer_idx        ON tickets (buyer_user_id, created_at DESC);
