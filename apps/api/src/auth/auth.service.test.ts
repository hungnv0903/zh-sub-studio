import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  signToken,
  verifyPassword,
  verifyToken,
} from './auth.service';

describe('auth crypto helpers', () => {
  it('hashes and verifies passwords with random salts', () => {
    const hash1 = hashPassword('creator-secret-123');
    const hash2 = hashPassword('creator-secret-123');

    expect(hash1).not.toBe(hash2);
    expect(verifyPassword('creator-secret-123', hash1)).toBe(true);
    expect(verifyPassword('wrong-password', hash1)).toBe(false);
  });

  it('signs and verifies HMAC-SHA256 JWT tokens and rejects tampering', () => {
    const secret = 'test-secret-key';
    const token = signToken(
      { sub: 'u1', email: 'creator@example.com', exp: Date.now() + 60_000 },
      secret,
    );

    const decoded = verifyToken(token, secret);
    expect(decoded.email).toBe('creator@example.com');
    expect(() => verifyToken(token, 'wrong-secret')).toThrow();
  });
});
