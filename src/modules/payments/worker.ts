// F03 — PaymentWorker (P-F03-5, concurrency-and-gateway.md §2.2 e §3). Uma transação por job:
//   SELECT job vencido FOR UPDATE OF j SKIP LOCKED → evento FOR SHARE (serializa com o cancelamento)
//   → transição condicional T1/T2 → job done (mudou) | discarded (resposta tardia: ticket não está pending).
// Erro inesperado: ROLLBACK e, em outra transação, attempts+1, last_error e nova tentativa em 5 s.
import type { SeatQueries } from '../../shared/contracts/events.ts';
import type { PaymentWorker, TicketTransitions } from '../../shared/contracts/tickets.ts';
import type { Db } from '../../shared/db/index.ts';

interface ClaimedJob {
  id: string;
  ticket_id: string;
  outcome: 'approve' | 'decline';
  event_id: string;
}

/** Subconjunto do logger usado pelo worker (compatível com o logger do Fastify/pino). */
export interface WorkerLog {
  info(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}
const fallbackLog: WorkerLog = {
  info() {},
  error(obj, msg) {
    console.error(`[worker] ${msg}`, obj);
  },
};

export const RETRY_DELAY_SECONDS = 5;

export function createPaymentWorker(deps: {
  db: Db;
  transitions: TicketTransitions;
  seats: SeatQueries;
  pollMs: number;
  batch?: number;
  log?: WorkerLog;
}): PaymentWorker {
  const { db, transitions, seats, pollMs } = deps;
  const batch = deps.batch ?? 20;
  const log = deps.log ?? fallbackLog;
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<unknown> | null = null;
  let stopped = true;

  /** Processa UM job vencido. `null` = não havia job disponível. */
  async function processOne(): Promise<'done' | 'discarded' | 'error' | null> {
    let claimed: ClaimedJob | null = null;
    try {
      return await db.withTransaction(async (tx) => {
        const res = await tx.query<ClaimedJob>(
          `SELECT j.id, j.ticket_id, j.outcome, t.event_id
             FROM payment_jobs j JOIN tickets t ON t.id = j.ticket_id
            WHERE j.status = 'queued' AND j.available_at <= now()
            ORDER BY j.available_at
            LIMIT 1
            FOR UPDATE OF j SKIP LOCKED`,
        );
        claimed = res.rows[0] ?? null;
        if (!claimed) return null;
        await seats.lockEventForShare(tx, claimed.event_id); // ordem de locks: events → tickets
        const changed = await transitions.applyGatewayResult(tx, claimed.ticket_id, claimed.outcome);
        const status = changed ? 'done' : 'discarded';
        await tx.query(
          `UPDATE payment_jobs SET status = $2, processed_at = now(), attempts = attempts + 1, last_error = NULL
            WHERE id = $1 AND status = 'queued'`,
          [claimed.id, status],
        );
        if (!changed) {
          log.info({ jobId: claimed.id, ticketId: claimed.ticket_id }, 'resposta tardia descartada');
        }
        return status;
      });
    } catch (err) {
      const job = claimed as ClaimedJob | null;
      if (!job) throw err;
      log.error({ err, jobId: job.id }, 'falha ao processar job de pagamento; nova tentativa agendada');
      await db
        .query(
          `UPDATE payment_jobs SET attempts = attempts + 1, last_error = $2,
                  available_at = now() + make_interval(secs => $3)
            WHERE id = $1 AND status = 'queued'`,
          [job.id, String((err as Error)?.message ?? err).slice(0, 500), RETRY_DELAY_SECONDS],
        )
        .catch((e: unknown) => log.error({ err: e, jobId: job.id }, 'falha ao registrar erro do job'));
      return 'error';
    }
  }

  async function runOnce(limit = batch): Promise<{ done: number; discarded: number }> {
    const result = { done: 0, discarded: 0 };
    for (let i = 0; i < limit; i++) {
      const outcome = await processOne();
      if (outcome === null) break;
      if (outcome === 'done') result.done += 1;
      if (outcome === 'discarded') result.discarded += 1;
    }
    return result;
  }

  function schedule(): void {
    if (stopped) return;
    timer = setTimeout(() => {
      timer = null;
      running = runOnce()
        .catch((err: unknown) => log.error({ err }, 'erro no ciclo do worker'))
        .finally(() => {
          running = null;
          schedule();
        });
    }, pollMs);
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      // Primeiro ciclo imediato: jobs vencidos durante uma queda são processados logo (F03-AC15).
      running = runOnce()
        .catch((err: unknown) => log.error({ err }, 'erro no ciclo do worker'))
        .finally(() => {
          running = null;
          schedule();
        });
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (running) await running;
    },
    runOnce,
  };
}
