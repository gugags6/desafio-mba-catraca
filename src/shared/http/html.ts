// B0 — renderização HTML no servidor (ADR-05, web-routes.md). Todo valor interpolado é escapado,
// exceto SafeHtml (produzido por `html` ou `raw`). Usar `raw` exige revisão em PR (security.md §5).
import type { FastifyReply } from 'fastify';
import type { AuthContext } from '../contracts/identity.ts';

export class SafeHtml {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString(): string {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** Marca uma string como HTML confiável. Somente para conteúdo gerado pelo próprio sistema. */
export function raw(value: string): SafeHtml {
  return new SafeHtml(value);
}

function render(value: unknown): string {
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  if (value === null || value === undefined || value === false) return '';
  return escapeHtml(value);
}

/** Template tag: html`<p>${userInput}</p>` escapa userInput; arrays são concatenados; null/false somem. */
export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) out += render(values[i]) + (strings[i + 1] ?? '');
  return new SafeHtml(out);
}

export interface LayoutInput {
  title: string;
  auth: AuthContext | null;
  body: SafeHtml;
}

/** Documento completo com navegação por papel. O menu é conveniência: a autorização é no servidor. */
export function layout({ title, auth, body }: LayoutInput): string {
  const nav = html`<nav>
    <a href="/">Vitrine</a>
    <a href="/search">Buscar</a>
    ${auth?.role === 'participant' ? html`<a href="/my-tickets">Meus ingressos</a>` : null}
    ${auth?.role === 'organizer' ? html`<a href="/organizer/events">Meus eventos</a>` : null}
    ${
      auth
        ? html`<span data-current-user="${auth.email}">${auth.name}</span>
          <form method="post" action="/logout" style="display:inline"><button type="submit">Sair</button></form>`
        : html`<a href="/login">Entrar</a> <a href="/signup">Criar conta</a>`
    }
  </nav>`;
  return html`<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Catraca</title></head>
<body>${nav}<main>${body}</main></body>
</html>`.value;
}

/** Página 404 genérica: IDÊNTICA para recurso inexistente e recurso de outro organizador (R13, D03). */
export const NOT_FOUND_TITLE = 'Página não encontrada';
export function notFoundPage(): string {
  return layout({
    title: NOT_FOUND_TITLE,
    auth: null,
    body: html`<h1 data-page="not-found">${NOT_FOUND_TITLE}</h1>`,
  });
}

/** Página 403 genérica (papel sem permissão, D05). Não contém dados de recurso algum. */
export const FORBIDDEN_TITLE = 'Acesso negado';
export function forbiddenPage(): string {
  return layout({
    title: FORBIDDEN_TITLE,
    auth: null,
    body: html`<h1 data-page="forbidden">${FORBIDDEN_TITLE}</h1>`,
  });
}

export function sendPage(reply: FastifyReply, statusCode: number, page: string): FastifyReply {
  return reply.code(statusCode).type('text/html; charset=utf-8').send(page);
}
