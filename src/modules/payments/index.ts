// F03 — Pagamentos: gateway simulado e worker da outbox (P-F03-5).
export { createGatewaySimulator, DEFAULT_RULE, GATEWAY_RULES, ruleFor } from './gateway-simulator.ts';
export { createPaymentWorker, RETRY_DELAY_SECONDS } from './worker.ts';
