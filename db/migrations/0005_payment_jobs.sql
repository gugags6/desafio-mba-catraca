-- 0005_payment_jobs.sql — gerada a partir de docs/architecture/data-model.md §5. Imutável após merge (ADR-04).
CREATE TABLE payment_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    uuid NOT NULL UNIQUE REFERENCES tickets(id),
  card_last4   char(4) NOT NULL,
  outcome      text NOT NULL CHECK (outcome IN ('approve','decline')),
  available_at timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','done','discarded')),
  attempts     integer NOT NULL DEFAULT 0,
  last_error   text,
  processed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_jobs_due_idx ON payment_jobs (available_at) WHERE status = 'queued';
