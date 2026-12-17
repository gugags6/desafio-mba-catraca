# Rotas web (HTML renderizado no servidor)

Todas as páginas são renderizadas no servidor. As mutações são formulários `POST` com redirecionamento `303` (padrão PRG, Post/Redirect/Get). **Toda autorização é verificada no servidor, em cada rota.** O menu esconde links apenas por conveniência.

Legenda de acesso: 🌐 público · 👤 `requireRole('participant')` · 🏢 `requireRole('organizer')` + filtro de dono na consulta (R13).

## 1. Vitrine e conta

| Método | Caminho | Acesso | Feature | Comportamento |
|---|---|:-:|---|---|
| GET | `/` | 🌐 | F02 | Vitrine: `EventService.listPublic()`, com nome, data, local, preço e vagas |
| GET | `/events/:id` | 🌐 | F02 | Detalhe público. Inexistente, `draft` ou `cancelled` → 404 genérico |
| GET | `/search` | 🌐 | F07 | Busca na vitrine (`q`, `from`, `to`, `available=1`) sobre `EventService.listPublic()`. 200 com resultados; 422 com `data-search-error` e sem resultados. Marcadores em [F07 spec §4](../features/F07-showcase-search/spec.md) |
| POST | `/events/:id/purchase` | 👤 | F03 | Campos `cardNumber` e `buyerEmail` (pré-preenchido com o e-mail da conta, D01) → `PurchaseService.purchase({channel:'web'})` → **303 `/my-tickets?highlight=<ticketId>`**. Erros → re-renderiza o detalhe com 422, 404 ou 409 e a mensagem da §3. Visitante → 303 `/login?next=/events/:id` |
| GET | `/my-tickets` | 👤 | F03 | "Meus ingressos": evento, data, status, código e `checkedIn`. Somente `buyer_user_id = ctx.userId` |
| GET | `/signup` · POST `/signup` | 🌐 | F01 | Cadastro de participante → cria sessão → 303 `/` |
| GET | `/login` · POST `/login` | 🌐 | F01 | Login → 303 para `next` (somente caminhos relativos internos) ou para `/` (participante) ou `/organizer/events` (organizador) |
| POST | `/logout` | 👤/🏢 | F01 | Destrói a sessão no banco, limpa o cookie → 303 `/` |

## 2. Área do organizador (prefixo `/organizer`)

O prefixo inteiro é protegido por `requireRole('organizer')`, registrado como hook do plugin no prefixo, e não rota a rota. Assim, uma rota nova nunca nasce desprotegida.

| Método | Caminho | Feature | Comportamento |
|---|---|---|---|
| GET | `/organizer/events` | F02 | `listForOwner(ctx)` |
| GET | `/organizer/events/new` | F02 | Formulário de criação |
| POST | `/organizer/events` | F02 | `create` → 303 `/organizer/events/:id` |
| GET | **`/organizer/events/:id`** | F02 + F04 + F06 | **Página de gestão (R04).** Dados do evento, ações (editar, publicar, cancelar), **painel** (F04), **formulário de check-in** (F04) e **lista de ingressos** (F06, filtro opcional `?ticketStatus=<status>`) |
| GET | `/organizer/events/:id/edit` | F02 | Formulário de edição (não disponível se cancelado) |
| POST | `/organizer/events/:id` | F02 | `update` → 303 gestão. Erros → 422 com mensagens por campo |
| POST | `/organizer/events/:id/publish` | F02 | `publish` → 303 gestão |
| POST | `/organizer/events/:id/cancel` | F02 | `cancel` (cascata F03 na mesma tx) → 303 gestão. O formulário pede confirmação |
| POST | `/organizer/events/:id/checkin` | F04 | Campo `code` → `CheckinService.checkIn` → re-renderiza a gestão com a mensagem exata (R10) em `<p data-checkin-result="<outcome>">` |

Para **qualquer** `:id` de evento inexistente ou de outro organizador, a resposta é **404 com a página genérica "Página não encontrada"**, byte a byte igual nos dois casos. Não aparece nome, número, status nem ingresso (R13, D03).

### Marcadores para testes (contrato com F04 e avaliadores)

O HTML do painel expõe as métricas em atributos estáveis, para que os testes HTTP não dependam do layout:

```html
<dl data-dashboard>
  <dt>Confirmados</dt>        <dd data-metric="confirmed">2</dd>
  <dt>Pendentes</dt>          <dd data-metric="pending">1</dd>
  <dt>Check-ins</dt>          <dd data-metric="checkIns">1</dd>
  <dt>Vagas disponíveis</dt>  <dd data-metric="availableSeats">7</dd>
  <dt>Receita</dt>            <dd data-metric="revenueCents" data-value="25000">R$ 250,00</dd>
  <dt>Estornados</dt>         <dd data-metric="refunded">0</dd>
</dl>
```

Outros marcadores: `data-event-status`, `data-available-seats` (vitrine), `data-ticket-code`, `data-ticket-status` ("Meus ingressos").

Marcadores da Wave 4 (v1.2): lista de ingressos da gestão (`data-event-tickets-section`, `data-ticket-count`, `<tr data-event-ticket …>` com ordem fixa de atributos) em [F06 spec §4](../features/F06-event-tickets/spec.md); busca (`data-page="search"`, `data-search-form`, `data-search-count`, `data-search-empty`, `data-search-error`) em [F07 spec §4](../features/F07-showcase-search/spec.md). O menu ganha o link `<a href="/search">Buscar</a>` (F07).

## 3. Mensagens da vitrine e dos formulários (provisórias, A10)

O roteiro não fixa estes textos. Estes valores **não** se confundem com os textos fixos de R10 nem com os códigos da API.

| Situação | Mensagem |
|---|---|
| Cartão inválido (compra web) | "Informe um cartão com exatamente 16 dígitos." |
| E-mail inválido | "Informe um e-mail válido." |
| Evento indisponível | "Este evento não está disponível para compra." |
| Esgotado | "Ingressos esgotados." |
| Compra aceita (em "Meus ingressos") | "Compra recebida! Pagamento em processamento." |
| Login inválido | "E-mail ou senha inválidos." |
| E-mail já cadastrado | "Este e-mail já está cadastrado." |
| Início no passado | "A data de início deve estar no futuro." |
| Lotação abaixo das ocupadas | "A lotação não pode ser menor que as vagas já ocupadas (N)." |

## 4. Saúde

| GET | `/health` | 🌐 | B0 | `200 {"status":"ok","db":"ok"}` (faz `SELECT 1`). Usado pelo `up` e pelo teste de health check da Sessão 3 |
