import { isSealed, open, seal } from './secret-box';

describe('secret box', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'x'.repeat(40);
    delete process.env.DATA_KEY;
  });

  it('round-trips and does not store the value', () => {
    const sealed = seal('JBSWY3DPEHPK3PXP');
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain('JBSWY3DP');
    expect(open(sealed)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('uses a fresh IV each time', () => {
    expect(seal('a')).not.toBe(seal('a'));
  });

  it('passes through values from before sealing', () => {
    expect(open('JBSWY3DPEHPK3PXP')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('refuses altered data', () => {
    const sealed = seal('secret');
    const bytes = Buffer.from(sealed.slice('enc:v1:'.length), 'base64');
    bytes[bytes.length - 1] ^= 1;
    expect(() => open(`enc:v1:${bytes.toString('base64')}`)).toThrow();
  });

  it('cannot be opened with another key', () => {
    const sealed = seal('secret');
    process.env.DATA_KEY = 'another key entirely, long enough to use';
    expect(() => open(sealed)).toThrow();
    delete process.env.DATA_KEY;
  });
});
