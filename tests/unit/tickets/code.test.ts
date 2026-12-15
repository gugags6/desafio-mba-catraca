import { describe, expect, it } from 'vitest';
import { CODE_REGEX, generateTicketCode } from '../../../src/modules/tickets/index.ts';

describe('F03 código do ingresso', () => {
  it('F03-AC10 formato CAT-XXXX-XXXX em Crockford base32, sem I, L, O, U', () => {
    const codes = Array.from({ length: 2000 }, generateTicketCode);
    for (const c of codes) {
      expect(c).toMatch(CODE_REGEX);
      expect(c.slice(4)).not.toMatch(/[ILOU]/);
    }
    // 32^8 combinações: 2000 códigos não devem colidir na prática
    expect(new Set(codes).size).toBe(codes.length);
  });
});
