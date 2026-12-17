// F07 — rota pública GET /search (spec §4). Valida o formato, chama `listPublic()` de F02 e filtra.
import type { FastifyInstance } from 'fastify';
import type { EventService } from '../../shared/contracts/events.ts';
import { sendPage } from '../../shared/http/html.ts';
import { parseSearchCriteria, rawSearchValues } from './criteria.ts';
import { filterEvents } from './filter.ts';
import { searchPage } from './page.ts';

export function registerSearchRoutes(app: FastifyInstance, deps: { service: EventService }): void {
  app.get('/search', async (request, reply) => {
    const auth = request.auth ?? null;
    const values = rawSearchValues(request.query);
    const parsed = parseSearchCriteria(request.query);
    // 422: formulário com os valores originais e as mensagens; listPublic() não é chamado.
    if (!parsed.ok)
      return sendPage(reply, 422, searchPage({ auth, values, results: null, errors: parsed.errors }));
    const results = filterEvents(await deps.service.listPublic(), parsed.criteria);
    return sendPage(reply, 200, searchPage({ auth, values, results }));
  });
}
