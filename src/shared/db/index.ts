import pg from 'pg';

/** Cliente `pg` dentro de uma transação aberta por `withTransaction` (contracts.md §1). */
export type Tx = pg.PoolClient & { readonly __tx: unique symbol };

export interface Db {
  /** BEGIN (READ COMMITTED) → fn → COMMIT; ROLLBACK e rethrow em erro. */
  withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params?: unknown[]): Promise<R[]>;
  close(): Promise<void>;
  readonly pool: pg.Pool;
}

export function createDb(connectionString: string, opts: { max?: number } = {}): Db {
  const pool = new pg.Pool({ connectionString, max: opts.max ?? 10 });
  // Erros de conexões ociosas não podem derrubar o processo.
  pool.on('error', (err) => console.error('[db] erro em conexão ociosa:', err.message));

  return {
    pool,
    async query(sql, params) {
      const res = await pool.query(sql, params);
      return res.rows;
    },
    async withTransaction(fn) {
      const client = await pool.connect();
      try {
        // READ COMMITTED é obrigatório para a estratégia de lotação (concurrency-and-gateway.md §1.3).
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '10s'");
        const result = await fn(client as Tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}
