// F01 — rotas /signup /login /logout pela app REAL (buildApp), via app.inject.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../../../db/seed/seed.ts';
import { buildApp } from '../../../src/app.ts';
import { createTestDb, resetDb, testConfig } from '../../helpers/db.ts';
import {
  FORM,
  form,
  loginCookie,
  loginRequest,
  sessionCookie,
  signupRequest,
} from '../../helpers/identity.ts';

const config = testConfig();
const db = createTestDb();
const app = buildApp({ config, db });
const count = async (sql: string, params: unknown[] = []) =>
  Number((await db.query<{ n: string }>(sql, params))[0]?.n);

beforeAll(() => app.ready());
beforeEach(async () => {
  await resetDb(db);
  await runSeed(db, config);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe('F01 cadastro', () => {
  it('F01-AC01 POST /signup cria participant com hash, abre sessão e redireciona 303 /', async () => {
    const res = await signupRequest(app, {
      name: 'Novo Usuário',
      email: 'Novo@Example.com',
      password: 'senha-forte-1',
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/');
    const cookie = sessionCookie(res);
    expect(cookie).not.toBeNull();
    const [u] = await db.query<{ role: string; email: string; password_hash: string }>(
      "SELECT role, email, password_hash FROM users WHERE email = 'novo@example.com'",
    );
    expect(u?.role).toBe('participant');
    expect(u?.password_hash).toMatch(/^scrypt\$/);
    expect(u?.password_hash).not.toContain('senha-forte-1');
    // a sessão criada é válida: GET /signup com o cookie redireciona (usuário já logado)
    const logged = await app.inject({ url: '/signup', headers: { cookie: cookie ?? '' } });
    expect(logged.statusCode).toBe(303);
    expect(logged.body).not.toContain('data-page="signup"');
  });

  it('F01-AC01 GET /signup mostra o formulário; usuário logado é redirecionado', async () => {
    const page = await app.inject({ url: '/signup' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('data-page="signup"');
    const cookie = await loginCookie(app, config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD);
    const logged = await app.inject({ url: '/signup', headers: { cookie } });
    expect(logged.statusCode).toBe(303);
    expect(logged.headers.location).toBe('/');
  });

  it('F01-AC02 e-mail duplicado (case-insensitive) → 409 sem novo registro', async () => {
    await signupRequest(app, { name: 'A', email: 'dup@example.com', password: 'senha-forte-1' });
    const res = await signupRequest(app, { name: 'B', email: 'DUP@EXAMPLE.COM', password: 'senha-forte-2' });
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Este e-mail já está cadastrado.');
    expect(res.body).toContain('data-field-error="email"');
    expect(sessionCookie(res)).toBeNull();
    expect(await count("SELECT count(*) AS n FROM users WHERE email = 'dup@example.com'")).toBe(1);
  });

  it('F01-AC02 e-mail de conta seed também é recusado', async () => {
    const res = await signupRequest(app, {
      name: 'X',
      email: config.SEED_ORGANIZER_A_EMAIL,
      password: 'senha-forte-1',
    });
    expect(res.statusCode).toBe(409);
  });

  it('F01-AC03 nome vazio, e-mail inválido, senha vazia ou curta → 422 pelo backend, nada criado', async () => {
    const bodies = [
      'name=&email=x1@example.com&password=senha-forte-1',
      'name=X&email=nao-e-email&password=senha-forte-1',
      'name=X&email=x2@example.com&password=',
      'name=X&email=x3@example.com&password=curta',
      '',
    ];
    const fields = ['name', 'email', 'password', 'password', 'name'];
    for (const [i, payload] of bodies.entries()) {
      const res = await app.inject({ method: 'POST', url: '/signup', headers: FORM, payload });
      expect(res.statusCode, payload).toBe(422);
      expect(res.body).toContain(`data-field-error="${fields[i]}"`);
      expect(sessionCookie(res)).toBeNull();
    }
    expect(await count("SELECT count(*) AS n FROM users WHERE email LIKE 'x_@example.com'")).toBe(0);
  });

  it('F01-AC03 corpo JSON também é validado no backend', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/signup',
      payload: { name: '', email: 'x', password: '' },
    });
    expect(res.statusCode).toBe(422);
  });

  it('F01-AC03 valores re-renderizados são escapados (sem XSS)', async () => {
    const res = await signupRequest(app, {
      name: '<script>alert(1)</script>',
      email: 'bad',
      password: 'senha-forte-1',
    });
    expect(res.statusCode).toBe(422);
    expect(res.body).not.toContain('<script>alert(1)</script>');
    expect(res.body).toContain('&lt;script&gt;');
  });

  it('F01-AC08 role=organizer injetado cria participant', async () => {
    const res = await signupRequest(app, {
      name: 'Hacker',
      email: 'h@example.com',
      password: 'senha-forte-1',
      role: 'organizer',
    });
    expect(res.statusCode).toBe(303);
    const [u] = await db.query<{ role: string }>("SELECT role FROM users WHERE email = 'h@example.com'");
    expect(u?.role).toBe('participant');
  });

  it('F01-AC08 não existe rota de cadastro de organizador', async () => {
    for (const url of ['/organizer/signup', '/signup/organizer', '/organizers', '/register']) {
      const res = await app.inject({
        method: 'POST',
        url,
        headers: FORM,
        payload: form({ name: 'X', email: 'o@x.com', password: 'senha-forte-1' }),
      });
      expect(res.statusCode, url).toBe(404);
    }
    expect(await count("SELECT count(*) AS n FROM users WHERE role = 'organizer'")).toBe(2); // só os da seed
  });
});

describe('F01 login e logout', () => {
  it('F01-AC04 login das 3 contas seed → 303 com destino por papel e cookie seguro', async () => {
    const cases = [
      [config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD, '/organizer/events'],
      [config.SEED_ORGANIZER_B_EMAIL, config.SEED_ORGANIZER_B_PASSWORD, '/organizer/events'],
      [config.SEED_PARTICIPANT_EMAIL, config.SEED_PARTICIPANT_PASSWORD, '/'],
    ] as const;
    for (const [email, password, dest] of cases) {
      const res = await loginRequest(app, email, password);
      expect(res.statusCode, email).toBe(303);
      expect(res.headers.location).toBe(dest);
      const setCookie = String(res.headers['set-cookie']);
      expect(setCookie).toMatch(/^catraca_session=[A-Za-z0-9_-]{43};/);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Lax');
      expect(setCookie).toContain('Path=/');
      expect(setCookie).toContain(`Max-Age=${7 * 24 * 3600}`);
      expect(setCookie).not.toContain('Secure'); // só em produção
    }
  });

  it('F01-AC04 senha errada e e-mail inexistente → 401 com a MESMA mensagem genérica', async () => {
    const wrong = await loginRequest(app, config.SEED_ORGANIZER_A_EMAIL, 'errada');
    const missing = await loginRequest(app, 'ninguem@catraca.local', 'errada');
    const empty = await app.inject({ method: 'POST', url: '/login', headers: FORM, payload: '' });
    for (const res of [wrong, missing, empty]) {
      expect(res.statusCode).toBe(401);
      expect(res.body).toContain('E-mail ou senha inválidos.');
      expect(sessionCookie(res)).toBeNull();
    }
    const strip = (b: string) => b.replace(/value="[^"]*"/g, '');
    expect(strip(wrong.body)).toBe(strip(missing.body));
  });

  it('F01-AC04 login respeita next interno e ignora next externo', async () => {
    const ok = await loginRequest(
      app,
      config.SEED_PARTICIPANT_EMAIL,
      config.SEED_PARTICIPANT_PASSWORD,
      '/events/abc',
    );
    expect(ok.headers.location).toBe('/events/abc');
    for (const next of ['//evil.com', 'https://evil.com/x', '/\\evil.com']) {
      const res = await loginRequest(
        app,
        config.SEED_ORGANIZER_A_EMAIL,
        config.SEED_ORGANIZER_A_PASSWORD,
        next,
      );
      expect(res.headers.location, next).toBe('/organizer/events');
    }
  });

  it('GET /login carrega next seguro no formulário', async () => {
    const res = await app.inject({ url: '/login?next=%2Forganizer%2Fevents' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('name="next" value="/organizer/events"');
    const evil = await app.inject({ url: '/login?next=%2F%2Fevil.com' });
    expect(evil.body).not.toContain('name="next"');
  });

  it('F01-AC05 após logout o cookie anterior não autentica mais e a sessão some do banco', async () => {
    const cookie = await loginCookie(app, config.SEED_ORGANIZER_A_EMAIL, config.SEED_ORGANIZER_A_PASSWORD);
    expect(await count('SELECT count(*) AS n FROM sessions')).toBe(1);
    expect((await app.inject({ url: '/signup', headers: { cookie } })).statusCode).toBe(303);
    const out = await app.inject({ method: 'POST', url: '/logout', headers: { cookie } });
    expect(out.statusCode).toBe(303);
    expect(out.headers.location).toBe('/');
    expect(String(out.headers['set-cookie'])).toMatch(/^catraca_session=;.*Max-Age=0/);
    expect(await count('SELECT count(*) AS n FROM sessions')).toBe(0);
    // antes do logout o cookie autenticava (GET /signup → 303); depois, é visitante (200 com formulário)
    const again = await app.inject({ url: '/signup', headers: { cookie } });
    expect(again.statusCode).toBe(200);
    expect(again.body).toContain('data-page="signup"');
    // logout sem sessão ou repetido: 303 sem erro
    expect((await app.inject({ method: 'POST', url: '/logout', headers: { cookie } })).statusCode).toBe(303);
    expect((await app.inject({ method: 'POST', url: '/logout' })).statusCode).toBe(303);
  });

  it('menu mostra o nome do usuário logado, escapado', async () => {
    await signupRequest(app, { name: '<b>Zé</b>', email: 'ze@example.com', password: 'senha-forte-1' });
    const cookie = await loginCookie(app, 'ze@example.com', 'senha-forte-1');
    const page = await app.inject({ url: '/login', headers: { cookie } });
    expect(page.body).toContain('&lt;b&gt;Zé&lt;/b&gt;');
    expect(page.body).toContain('data-current-user="ze@example.com"');
  });
});

describe('F01 CSRF: checagem de Origin (D08)', () => {
  it('POST com Origin de outro host → 403; mesmo host ou sem Origin → segue', async () => {
    const payload = form({
      email: config.SEED_PARTICIPANT_EMAIL,
      password: config.SEED_PARTICIPANT_PASSWORD,
    });
    const cross = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { ...FORM, origin: 'https://evil.com' },
      payload,
    });
    expect(cross.statusCode).toBe(403);
    expect(sessionCookie(cross)).toBeNull();
    const bad = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { ...FORM, origin: 'null' },
      payload,
    });
    expect(bad.statusCode).toBe(403);
    const otherPort = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { ...FORM, origin: 'http://localhost:3001', host: 'localhost:3000' },
      payload,
    });
    expect(otherPort.statusCode).toBe(403);
    const same = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { ...FORM, origin: 'http://localhost:80', host: 'localhost:80' },
      payload,
    });
    expect(same.statusCode).toBe(303);
    expect((await app.inject({ method: 'POST', url: '/login', headers: FORM, payload })).statusCode).toBe(
      303,
    );
  });

  it('GET com Origin estranho não é afetado; /api/partner é isento', async () => {
    expect((await app.inject({ url: '/login', headers: { origin: 'https://evil.com' } })).statusCode).toBe(
      200,
    );
    const api = await app.inject({
      method: 'POST',
      url: '/api/partner/x',
      headers: { origin: 'https://evil.com' },
    });
    expect(api.statusCode).toBe(404); // rota inexistente nesta wave, mas não bloqueada pelo hook
  });
});

describe('F01 sessão via cookie', () => {
  it('cookie adulterado, inexistente ou malformado → visitante (sem 500)', async () => {
    for (const cookie of [
      'catraca_session=nao-existe',
      'catraca_session=',
      'outro=1',
      'catraca_session=%E0%A4%A',
    ]) {
      const res = await app.inject({ url: '/signup', headers: { cookie } });
      expect(res.statusCode, cookie).toBe(200); // visitante vê o formulário
    }
  });

  it('usuário removido com sessão ativa vira visitante (ON DELETE CASCADE)', async () => {
    await signupRequest(app, { name: 'Tmp', email: 'tmp@example.com', password: 'senha-forte-1' });
    const cookie = await loginCookie(app, 'tmp@example.com', 'senha-forte-1');
    await db.query("DELETE FROM users WHERE email = 'tmp@example.com'");
    const res = await app.inject({ url: '/signup', headers: { cookie } });
    expect(res.statusCode).toBe(200);
  });
});
