-- 0002_events.sql — gerada a partir de docs/architecture/data-model.md §5. Imutável após merge (ADR-04).
CREATE TABLE events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES users(id),
  name         text NOT NULL CHECK (length(trim(name)) > 0),
  venue        text NOT NULL CHECK (length(trim(venue)) > 0),
  starts_at    timestamptz NOT NULL,
  capacity     integer NOT NULL CHECK (capacity >= 1),
  price_cents  integer NOT NULL CHECK (price_cents > 0),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  published_at timestamptz,
  cancelled_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE INDEX events_owner_idx  ON events (owner_id, created_at DESC);
CREATE INDEX events_public_idx ON events (status, starts_at);
