import { describe, expect, it } from 'vitest';
import { parseLogin, parseSignUp, safeNext } from '../../../src/modules/identity/validation.ts';

const valid = { name: 'Ana', email: 'ana@example.com', password: 'senha-forte-1' };

describe('F01 validação de cadastro (backend)', () => {
  it('F01-AC03 nome vazio ou só com espaços é rejeitado', () => {
    for (const name of ['', '   ']) {
      const r = parseSignUp({ ...valid, name });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(Object.keys(r.fields)).toEqual(['name']);
    }
  });

  it('F01-AC03 e-mail inválido é rejeitado', () => {
    for (const email of ['nao-e-email', 'a@', '@b.co', '']) {
      const r = parseSignUp({ ...valid, email });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.fields.email).toBeDefined();
    }
  });

  it('F01-AC03 senha vazia ou com menos de 8 caracteres é rejeitada', () => {
    for (const password of ['', 'curta', '1234567']) {
      const r = parseSignUp({ ...valid, password });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.fields.password).toBeDefined();
    }
  });

  it('F01-AC03 campos ausentes, corpo nulo ou valores não-string são rejeitados', () => {
    for (const body of [undefined, null, 'texto', {}, { name: ['a', 'b'], email: 1, password: true }]) {
      const r = parseSignUp(body);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(Object.keys(r.fields).sort()).toEqual(['email', 'name', 'password']);
    }
  });

  it('F01-AC08 campo role injetado é ignorado (não chega ao serviço)', () => {
    const r = parseSignUp({ ...valid, role: 'organizer' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toEqual(valid);
  });

  it('normaliza e-mail (trim + minúsculas) e nome (trim)', () => {
    const r = parseSignUp({ name: '  Ana  ', email: '  Ana@Example.COM ', password: 'senha-forte-1' });
    expect(r.ok && r.data).toEqual({ name: 'Ana', email: 'ana@example.com', password: 'senha-forte-1' });
  });

  it('limites: nome > 100, e-mail > 254, senha > 200 são rejeitados', () => {
    expect(parseSignUp({ ...valid, name: 'x'.repeat(101) }).ok).toBe(false);
    expect(parseSignUp({ ...valid, email: `${'a'.repeat(250)}@b.co` }).ok).toBe(false);
    expect(parseSignUp({ ...valid, password: 'x'.repeat(201) }).ok).toBe(false);
    expect(parseSignUp({ ...valid, name: 'x'.repeat(100), password: 'x'.repeat(200) }).ok).toBe(true);
  });
});

describe('F01 login e next seguro', () => {
  it('parseLogin normaliza e-mail e tolera campos ausentes', () => {
    expect(parseLogin({ email: ' A@X.COM ', password: 'p', next: '/a' })).toEqual({
      email: 'a@x.com',
      password: 'p',
      next: '/a',
    });
    expect(parseLogin(undefined)).toEqual({ email: '', password: '', next: undefined });
  });

  it('safeNext aceita só caminhos internos', () => {
    expect(safeNext('/organizer/events')).toBe('/organizer/events');
    expect(safeNext('/events/1?x=1')).toBe('/events/1?x=1');
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'evil', '', '/a\nb', undefined, 1]) {
      expect(safeNext(bad)).toBeNull();
    }
  });
});
