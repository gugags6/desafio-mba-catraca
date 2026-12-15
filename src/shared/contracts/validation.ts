// Esquemas de validação compartilhados por web (F03) e API de parceiros (F05) — mesmas regras nos dois canais.
import { z } from 'zod';

export const uuidSchema = z.uuid();

/** E-mail do comprador: trim + minúsculas, formato válido, até 254 caracteres. */
export const buyerEmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Cartão: string com EXATAMENTE 16 dígitos; sem espaços, hífens ou tipo number (A12). */
export const cardNumberSchema = z.string().regex(/^[0-9]{16}$/);

/** Corpo de POST /api/partner/events/{eventId}/purchases. Campos extras são ignorados. */
export const partnerPurchaseBodySchema = z.object({
  buyerEmail: buyerEmailSchema,
  cardNumber: cardNumberSchema,
});
