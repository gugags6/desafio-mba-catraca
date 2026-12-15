// F01 — páginas /signup e /login (HTML no servidor, sempre via `html` com escape).
import type { AuthContext } from '../../shared/contracts/identity.ts';
import { html, layout, type SafeHtml } from '../../shared/http/html.ts';
import type { SignUpField } from './validation.ts';

export const LOGIN_ERROR_MESSAGE = 'E-mail ou senha inválidos.';

function fieldError(field: SignUpField, message: string | undefined): SafeHtml | null {
  return message ? html`<p class="field-error" data-field-error="${field}">${message}</p>` : null;
}

export interface SignUpPageInput {
  auth: AuthContext | null;
  values?: { name?: string; email?: string };
  errors?: Partial<Record<SignUpField, string>>;
}

export function signUpPage({ auth, values = {}, errors = {} }: SignUpPageInput): string {
  return layout({
    title: 'Criar conta',
    auth,
    body: html`<h1 data-page="signup">Criar conta de participante</h1>
<form method="post" action="/signup" novalidate>
  <label>Nome <input name="name" value="${values.name ?? ''}" maxlength="100" required></label>
  ${fieldError('name', errors.name)}
  <label>E-mail <input name="email" type="email" value="${values.email ?? ''}" maxlength="254" required></label>
  ${fieldError('email', errors.email)}
  <label>Senha <input name="password" type="password" minlength="8" maxlength="200" required></label>
  ${fieldError('password', errors.password)}
  <button type="submit">Criar conta</button>
</form>
<p>Já tem conta? <a href="/login">Entrar</a></p>`,
  });
}

export interface LoginPageInput {
  auth: AuthContext | null;
  email?: string;
  next?: string | null;
  error?: boolean;
}

export function loginPage({ auth, email = '', next = null, error = false }: LoginPageInput): string {
  return layout({
    title: 'Entrar',
    auth,
    body: html`<h1 data-page="login">Entrar</h1>
${error ? html`<p class="form-error" data-login-error>${LOGIN_ERROR_MESSAGE}</p>` : null}
<form method="post" action="/login">
  <label>E-mail <input name="email" type="email" value="${email}" required></label>
  <label>Senha <input name="password" type="password" required></label>
  ${next ? html`<input type="hidden" name="next" value="${next}">` : null}
  <button type="submit">Entrar</button>
</form>
<p>Participante novo? <a href="/signup">Criar conta</a></p>`,
  });
}
