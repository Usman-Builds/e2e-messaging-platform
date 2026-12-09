import { base32Encode, totpCode, verifyTotp } from './totp';

describe('totp', () => {
  // RFC 6238 appendix B, SHA-1, truncated to 6 digits
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it('matches the RFC test vectors', () => {
    expect(totpCode(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(secret, Math.floor(1111111109 / 30))).toBe('081804');
  });

  it('accepts one step of clock drift and rejects more', () => {
    expect(verifyTotp(secret, '287082', 59_000 + 30_000)).toBe(1);
    expect(verifyTotp(secret, '287082', 59_000 + 90_000)).toBeNull();
    expect(verifyTotp(secret, 'abc', 59_000)).toBeNull();
  });
});
