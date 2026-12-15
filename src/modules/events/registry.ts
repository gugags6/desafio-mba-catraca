// F02 — registro onEventCancelled (P-F02-3). Handlers rodam em ordem, DENTRO da tx do cancelamento.
import type {
  EventCancellationRegistry,
  EventCancelledHandler,
  EventRecord,
} from '../../shared/contracts/events.ts';
import type { Tx } from '../../shared/db/index.ts';

export interface CancellationRegistry extends EventCancellationRegistry {
  /** Executa os handlers na ordem de registro. Uma exceção propaga e desfaz a transação (F02-AC12). */
  runHandlers(tx: Tx, event: EventRecord): Promise<void>;
}

export function createCancellationRegistry(): CancellationRegistry {
  const handlers: EventCancelledHandler[] = [];
  return {
    onEventCancelled(handler) {
      handlers.push(handler);
    },
    async runHandlers(tx, event) {
      for (const handler of handlers) await handler(tx, event);
    },
  };
}
