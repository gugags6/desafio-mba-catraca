// F01 — validação de entrada no backend (spec §5). Campos extras (ex.: `role`) são ignorados (F01-AC08).
import { z } from 'zod';

export const FIELD_MESSAGES = {
  name: 'Informe o nome (até 100 caracteres).',
  email: 'Informe um e-mail válido.',
  password: 'A senha deve ter entre 8 e 200 caracteres.',
} as const;

export type SignUpField = keyof typeof FIELD_MESSAGES;

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const signUpSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  password: z.string().min(8).max(200),
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export type SignUpParse =
  { ok: true; data: SignUpInput } | { ok: false; fields: Partial<Record<SignUpField, string>> };

function asRecord(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

/** Valida o corpo do cadastro. Erros são devolvidos por campo, com mensagens fixas. */
export function parseSignUp(body: unknown): SignUpParse {
  const input = asRecord(body);
  const parsed = signUpSchema.safeParse({ name: input.name, email: input.email, password: input.password });
  if (parsed.success) return { ok: true, data: parsed.data };
  const fields: Partial<Record<SignUpField, string>> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if (key === 'name' || key === 'email' || key === 'password') fields[key] = FIELD_MESSAGES[key];
  }
  return { ok: false, fields };
}

export interface LoginInput {
  email: string;
  password: string;
  next: string | undefined;
}

/**
 * Login: não valida formato de e-mail (a resposta é sempre a mesma mensagem genérica, F01-AC04).
 * Campos ausentes ou não-string viram string vazia, o que leva a "credenciais inválidas".
 */
export function parseLogin(body: unknown): LoginInput {
  const input = asRecord(body);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    email: str(input.email).trim().toLowerCase().slice(0, 254),
    password: str(input.password).slice(0, 200),
    next: typeof input.next === 'string' ? input.next : undefined,
  };
}

/** Aceita somente caminhos internos: começa com `/`, não com `//`, sem `\` e sem caracteres de controle. */
export function safeNext(next: unknown): string | null {
  if (typeof next !== 'string' || next.length === 0 || next.length > 2000) return null;
  if (!next.startsWith('/') || next.startsWith('//')) return null;
  if (next.includes('\\')) return null;
  for (let i = 0; i < next.length; i++) {
    const c = next.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return null;
  }
  return next;
}
