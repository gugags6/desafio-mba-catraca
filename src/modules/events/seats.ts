// F02 — FONTE ÚNICA de R05 (P-F02-2). Nenhum outro módulo reimplementa esta fórmula.
import type { ComputeAvailableSeats } from '../../shared/contracts/events.ts';

/** Ticket statuses que ocupam vaga (R05). `declined`, `cancelled` e `refunded` não ocupam. */
export const OCCUPYING_STATUSES = ['pending', 'confirmed'] as const;

export const computeAvailableSeats: ComputeAvailableSeats = (capacity, occupied, status) =>
  status === 'cancelled' ? 0 : Math.max(0, capacity - occupied);
