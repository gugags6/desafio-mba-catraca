# F06 — Event Tickets · Spec

| Campo | Valor |
|---|---|
| PRD | §6 F06 (F06-AC01…AC10) · cross-feature X16, X17, X18 |
| Wave | 4, em paralelo com F07 (PRD §8.2) |
| Módulos | `src/modules/event-tickets/**` (posse exclusiva) · testes em `tests/{unit,integration}/event-tickets/**` |
| Arquitetura | [web-routes.md §2](../../architecture/web-routes.md), [security.md](../../architecture/security.md), [data-model.md](../../architecture/data-model.md) (tabela `tickets`), [contracts.md §3](../../architecture/contracts.md) (`EventPages`) |

## 1. Objetivo e limites

O objetivo é mostrar ao organizador, na página de gestão do evento, **todos os ingressos daquele evento**, de ambos os canais, com o estado atual de cada um. A feature é **somente leitura**.

| Inclui | Não inclui |
|---|---|
| Seção "Ingressos" na página de gestão, registrada por `EventPages.addManagementSection` | Qualquer escrita em `tickets` ou `events` |
| Consulta `listForEvent` com filtro de dono na SQL | Exportação CSV/PDF, paginação, busca por texto, ordenação configurável |
| Filtro `?ticketStatus=<status>` na própria URL da gestão | Rota nova: a seção vive em `GET /organizer/events/:id` (R04) |
| Formulário GET para escolher o filtro | Dados de pagamento e identificadores internos |

## 2. Regras de negócio relacionadas

| Regra | Implementação |
|---|---|
| R04 | A lista é uma seção da página de gestão do evento, na mesma URL. |
| R03 | O preço exibido é `tickets.price_cents`, **nunca** `events.price_cents`. |
| R09 | O código exibido é `tickets.code`, sem transformação. |
| R13 | A página de gestão já prova a posse com `getForOwner` (F02) antes de renderizar seções. A consulta de F06 **repete** o filtro de dono na SQL (defesa em profundidade). |
| A15 | `checked_in` é exibido como está, inclusive em ingressos `refunded`. |

## 3. Dependências e contratos consumidos

| De | Item |
|---|---|
| F01 | Guarda do prefixo `/organizer` (`requireRole('organizer')`) e `request.auth` (`P-F01-1`, `P-F01-2`). F06 não registra rota própria, então herda a guarda. |
| F02 | `events.pages.addManagementSection(render)` (`P-F02-4`). O `render` recebe `{ event, request }`, com `event` já carregado por `getForOwner`. |
| F03 | Esquema da tabela `tickets` e o modelo `TicketRecord` (`P-F03-6`): `id`, `event_id`, `code`, `status`, `price_cents`, `channel`, `buyer_email`, `checked_in`, `created_at`. Somente leitura. |
| B0 | `Db`, `html` (escape), `SafeHtml`. |

F06 **não** importa `tickets`, `checkin`, `dashboard` nem `partner-api`. Ela lê a tabela `tickets` com a própria SQL, como F04 faz no painel.

## 4. Interfaces e dados fornecidos

```ts
// src/modules/event-tickets/index.ts
export type TicketStatusFilter = TicketStatus | 'all';

export interface EventTicketRow {
  id: string;
  code: string;
  status: TicketStatus;
  channel: Channel;          // 'web' | 'partner'
  buyerEmail: string;
  checkedIn: boolean;
  priceCents: number;        // HISTÓRICO (tickets.price_cents)
  createdAt: Date;
}

export interface EventTicketsQuery {                              // P-F06-1
  listForEvent(ownerId: string, eventId: string, filter: TicketStatusFilter): Promise<EventTicketRow[]>;
}

export interface EventTicketsModule {
  query: EventTicketsQuery;
  /** Registra a seção "Ingressos" na gestão de F02 (P-F06-2). Registre DEPOIS do check-in. */
  register(): void;
}

export function createEventTicketsModule(deps: { db: Db; events: EventsModule }): EventTicketsModule;
```

`parseStatusFilter(value: unknown): TicketStatusFilter` é uma função pura: devolve o status se for um dos 5 literais, e `'all'` em qualquer outro caso (ausente, vazio, `all`, inválido, array).

**Registro em `src/app.ts`** (única linha fora do módulo, depois de `checkin.register(...)`):

```ts
createEventTicketsModule({ db, events }).register(); // F06 — seção "Ingressos" na gestão
```

**Marcadores HTML (contrato com os avaliadores).** A **ordem dos atributos** de `<tr data-event-ticket …>` é fixa, porque o contrato a extrai com `sed`:

```html
<section data-event-tickets-section>
  <h2>Ingressos</h2>
  <form method="get" action="/organizer/events/<eventId>" data-ticket-filter-form>
    <select name="ticketStatus"> <option value="all">Todos</option> … 5 status … </select>
    <button type="submit">Filtrar</button>
  </form>
  <p data-ticket-count="4" data-ticket-filter="all">4 ingressos</p>
  <table data-event-tickets>
    <thead>…Código · Canal · Comprador · Status · Check-in · Preço pago · Comprado em…</thead>
    <tbody>
      <tr data-event-ticket data-ticket-id="<uuid>" data-ticket-code="CAT-…" data-ticket-status="confirmed" data-ticket-channel="web" data-checked-in="true" data-price-cents="10000">
        <td>CAT-…</td><td>Vitrine</td><td>participante@catraca.local</td><td>Confirmado</td><td>Sim</td><td>R$ 100,00</td><td>17/12/2026 10:00</td>
      </tr>
    </tbody>
  </table>
</section>
```

- Sem ingressos (no filtro aplicado): `<p data-ticket-count="0" …>` e `<p data-event-tickets-empty>Nenhum ingresso.</p>`, sem `<table>`.
- `data-checked-in` é sempre `true` ou `false`. `data-ticket-status` e `data-ticket-channel` usam os literais do banco.
- Rótulos: canal `web` → "Vitrine", `partner` → "Parceiro". Status: `pending` Pendente, `confirmed` Confirmado, `declined` Recusado, `cancelled` Cancelado, `refunded` Estornado.

## 5. Decisões técnicas

| Decisão | Detalhe |
|---|---|
| Consulta | `SELECT t.id, t.code, t.status, t.channel, t.buyer_email, t.checked_in, t.price_cents, t.created_at FROM tickets t JOIN events e ON e.id = t.event_id WHERE t.event_id = $1 AND e.owner_id = $2 [AND t.status = $3] ORDER BY t.created_at ASC, t.id ASC`. Usa o índice `tickets_event_status_idx`. |
| Dono | `ownerId` vem de `request.auth.userId` dentro do `render` da seção. Sem `auth` de organizador, a seção não renderiza nada (defensivo: o prefixo já bloqueia). |
| Filtro | Lido de `request.query.ticketStatus` por `parseStatusFilter`. No re-render do POST de check-in não há query, e a lista vem completa. |
| Formatação | Preço com `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`. Data com `Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', dateStyle:'short', timeStyle:'short'})` (A16). Implementadas no próprio módulo: `events/validation.ts` não é API pública. |
| Escape | Todo valor passa pelo `html` de B0. Nenhuma concatenação de string crua. |
| Ordem das seções | Painel (F04) → Check-in (F04) → Ingressos (F06), pela ordem de registro em `app.ts`. |

## 6. Casos de erro e estados de borda

| Caso | Resultado |
|---|---|
| Evento sem ingressos | `data-ticket-count="0"` + `data-event-tickets-empty` |
| Filtro sem resultados (ex.: `refunded` em evento ativo) | Idem, com `data-ticket-filter="refunded"` |
| `ticketStatus=xyz`, `ticketStatus=` ou `ticketStatus=all` | Todos os ingressos, `data-ticket-filter="all"` |
| `ticketStatus` repetido na URL (array) | `all` |
| Evento cancelado | Lista exibida normalmente (antigos `confirmed` → `refunded`, `pending` → `cancelled`) |
| Ingresso `refunded` com check-in anterior | `data-checked-in="true"` (A15) |
| Evento de outro organizador ou inexistente | 404 genérico de F02, **antes** de qualquer seção. Nenhum código, e-mail ou contagem. |
| Participante / visitante | 403 / redirecionamento ao login (guarda do prefixo) |
| `buyer_email` com caracteres HTML (inserido por SQL) | Exibido escapado |

## 7. Segurança e consistência

- Não exibir `buyer_user_id`, `partner_key_id`, `card_last4` nem nada de `payment_jobs`.
- Nenhum `INSERT`, `UPDATE` ou `DELETE` no módulo. Nenhuma transação.
- Leitura sem lock: é uma fotografia do momento, consistente por instrução (`READ COMMITTED`). Pequenas diferenças entre a lista e o painel só podem ocorrer se um ingresso mudar entre as duas consultas da mesma página; os testes de consistência (F06-AC05) rodam com o sistema parado entre as etapas.
- O filtro de dono na SQL é obrigatório mesmo com a prova de posse feita por F02.

## 8. Rastreabilidade PRD → spec

| Critério | Onde a spec trata |
|---|---|
| F06-AC01 | §1, §4 (marcadores e colunas), §5 (consulta e ordem) |
| F06-AC02 | §5 (`WHERE t.event_id = $1`), §6 (evento sem ingressos) |
| F06-AC03 | §2 (R03), §5 (`t.price_cents`) |
| F06-AC04 | §4 (`parseStatusFilter`), §5 (filtro), §6 (valores inválidos) |
| F06-AC05 | §7 (consistência com o painel) |
| F06-AC06 | §2 (A15), §6 (evento cancelado) |
| F06-AC07 | §2 (R13), §3 (guarda de F01), §6 (outro organizador, participante, visitante) |
| F06-AC08 | §5 (escape), §6 (`buyer_email` com HTML) |
| F06-AC09 | §1, §7 (dados não exibidos) |
| F06-AC10 | §3, §7 (somente leitura) |
| X16 | §2 (R04), §5 (ordem das seções), §6 (404 de F02) |
| X17 | §3 (tabela de F03, ambos os canais), §6 (cancelado) |
| X18 | §3 (guarda de F01), §6 |
