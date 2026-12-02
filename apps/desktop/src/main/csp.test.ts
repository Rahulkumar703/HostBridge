import { describe, expect, it } from 'vitest';
import { buildCsp } from './csp';

const ORIGINS = ['http://127.0.0.1:8787', 'ws://127.0.0.1:7880', 'http://127.0.0.1:7880'];

describe('buildCsp', () => {
  it('is strict in production', () => {
    const csp = buildCsp(false);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('localhost');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('relaxes only what the dev server needs', () => {
    const csp = buildCsp(true);
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain('ws://localhost:*');
    expect(csp).not.toContain('unsafe-eval');
  });

  it('allows connections to exactly the given origins and nothing broader', () => {
    const csp = buildCsp(false, ORIGINS);
    expect(csp).toContain(`connect-src 'self' ${ORIGINS.join(' ')};`);
    expect(csp).not.toContain('*');
    expect(csp).not.toMatch(/connect-src[^;]*\s(https?|wss?):(\s|;)/); // no bare schemes
  });

  it.each([
    ['a wildcard', 'https://*.example.com'],
    ['a path', 'https://api.example.com/v1'],
    ['a semicolon that would add a directive', 'https://a.example.com; script-src *'],
    ['a space', 'https://a.example.com https://b.example.com'],
    ['a bare scheme', 'https:'],
    ['a non-network scheme', 'data:'],
    ['an empty value', ''],
  ])('refuses an origin with %s', (_name, origin) => {
    expect(() => buildCsp(false, [origin])).toThrow('Invalid connect-src origin');
  });
});
