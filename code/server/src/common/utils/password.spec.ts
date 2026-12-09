import { BadRequestException } from '@nestjs/common';
import { assertAcceptable } from './password';

describe('password policy', () => {
  it('refuses common passwords in any case', () => {
    expect(() => assertAcceptable('Password123')).toThrow(BadRequestException);
    expect(() => assertAcceptable('QWERTY123')).toThrow(BadRequestException);
  });

  it('refuses passwords made of one or two characters', () => {
    expect(() => assertAcceptable('aaaaaaaaaa')).toThrow(BadRequestException);
    expect(() => assertAcceptable('abababababab')).toThrow(BadRequestException);
  });

  it('refuses a password that contains the email name', () => {
    expect(() =>
      assertAcceptable('maria.lopez2026', { email: 'maria.lopez@example.com' }),
    ).toThrow(BadRequestException);
  });

  it('accepts an ordinary good password', () => {
    expect(() =>
      assertAcceptable('river-lamp-42-cobalt', { email: 'maria@example.com' }),
    ).not.toThrow();
  });
});
