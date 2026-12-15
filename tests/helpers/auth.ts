// B0 — autenticação de TESTE para a Wave 1 (F02 testa rotas sem a implementação real de F01).
// Respeita a semântica contratada de AuthGuards (contracts.md §2). NUNCA usar em código de produção.
// Após o merge de F01, os critérios cross-feature X01/X02 são verificados com a implementação real.
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AuthContext, AuthGuards, Role } from '../../src/shared/contracts/identity.ts';
import { passwordHasher } from '../../src/shared/crypto/password.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { forbiddenPage, sendPage } from '../../src/shared/http/html.ts';

export const TEST_USER_HEADER = 'x-test-user-id';

/** Decora request.auth e o preenche a partir do header x-test-user-id (id de um usuário existente). */
export function installFakeAuth(app: FastifyInstance, db: Db): void {
  app.decorateRequest('auth', null);
  app.addHook('onRequest', async (request) => {
    const id = request.headers[TEST_USER_HEADER];
    if (typeof id !== 'string' || id === '') return;
    const [u] = await db.query<{ id: string; role: Role; name: string; email: string }>(
      'SELECT id, role, name, email FROM users WHERE id = $1',
      [id],
    );
    request.auth = u ? { userId: u.id, role: u.role, name: u.name, email: u.email } : null;
  });
}

function wantsJson(request: FastifyRequest): boolean {
  return request.url.startsWith('/api/') || (request.headers.accept ?? '').includes('application/json');
}

function denyVisitor(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  if (wantsJson(request)) return reply.code(401).send({ error: 'unauthenticated' });
  return reply.redirect(`/login?next=${encodeURIComponent(request.url)}`, 303);
}

export const fakeGuards: AuthGuards = {
  requireAuth: (async (request, reply) => {
    if (!request.auth) return denyVisitor(request, reply);
  }) as preHandlerHookHandler,
  requireRole(role: Role): preHandlerHookHandler {
    return (async (request, reply) => {
      if (!request.auth) return denyVisitor(request, reply);
      if (request.auth.role !== role) return sendPage(reply, 403, forbiddenPage());
    }) as preHandlerHookHandler;
  },
};

let seq = 0;
/** Cria um usuário de teste e devolve o AuthContext + header pronto para app.inject(). */
export async function createUser(
  db: Db,
  role: Role,
  opts: { email?: string; name?: string; password?: string } = {},
): Promise<AuthContext & { headers: Record<string, string> }> {
  seq += 1;
  const email = (opts.email ?? `${role}.${Date.now()}.${seq}@test.local`).toLowerCase();
  const name = opts.name ?? `${role} ${seq}`;
  const [row] = await db.query<{ id: string }>(
    'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [name, email, await passwordHasher.hash(opts.password ?? 'senha-de-teste'), role],
  );
  if (!row) throw new Error('falha ao criar usuário de teste');
  return { userId: row.id, role, name, email, headers: { [TEST_USER_HEADER]: row.id } };
}
