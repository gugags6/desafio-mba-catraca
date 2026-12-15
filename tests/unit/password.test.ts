import { describe, expect, it } from 'vitest';
import { hashApiKey } from '../../src/shared/crypto/api-key.ts';
import { passwordHasher } from '../../src/shared/crypto/password.ts';

describe('B0 crypto', () => {
  it('hash de senha usa sal aleatório e verifica corretamente', async () => {
    const a = await passwordHasher.hash('uma-senha-boa');
    const b = await passwordHasher.hash('uma-senha-boa');
    expect(a).not.toBe(b);
    expect(await passwordHasher.verify('uma-senha-boa', a)).toBe(true);
    expect(await passwordHasher.verify('outra', a)).toBe(false);
    expect(await passwordHasher.verify('uma-senha-boa', 'formato-invalido')).toBe(false);
  });

  it('hash de chave de parceiro é SHA-256 hex determinístico', () => {
    expect(hashApiKey('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
