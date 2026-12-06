import { describe, expect, it } from 'vitest';
import { createTermCorrector, termsToHotwords } from './term-correction';
import { BUILTIN_TERM_COUNT } from './term-dictionary';

const c = createTermCorrector([]);

describe('term correction positives', () => {
  const cases: [string, string][] = [
    ['i used use effect in the component', 'i used useEffect in the component'],
    ['we use spring boot for services', 'we use Spring Boot for services'],
    ['we use spring boat for services', 'we use Spring Boot for services'],
    ['rx js operators', 'RxJS operators'],
    ['j p a repositories', 'JPA repositories'],
    ['hibernet is an orm', 'Hibernate is an ORM'],
    ['deploy on cube ernetes', 'deploy on Kubernetes'],
    ['kubernates cluster', 'Kubernetes cluster'],
    ['micro services architecture', 'Microservices architecture'],
    ['dependency injection helps', 'Dependency Injection helps'],
    ['ng module imports', 'NgModule imports'],
    ['use state and use effect.', 'useState and useEffect.'],
    ['spring security with react hooks', 'Spring Security with React hooks'],
    ['the angular framework', 'the Angular framework'],
    ['hello, spring boat, ok', 'hello, Spring Boot, ok'],
    ['node js and type script', 'Node.js and TypeScript'],
    ['postgres sql database', 'PostgreSQL database'],
    ['kubernetis pods', 'Kubernetes pods'],
  ];
  it.each(cases)('%s', (input, expected) => {
    expect(c.correct(input)).toBe(expected);
  });
});

describe('false-positive guards', () => {
  const same = [
    'the spring is nice',
    'i react quickly',
    'a stream of water',
    'angular momentum is conserved',
    'the context of the story',
    'i promise to be there',
    'hello world',
    'docket number',
    '',
    '   ',
  ];
  it.each(same)('unchanged: %j', (s) => {
    expect(c.correct(s)).toBe(s);
  });
});

describe('idempotence', () => {
  const inputs = [
    'we use spring boat with use effect and rx js',
    'kubernates and hibernet, j p a.',
    'react hooks and angular framework',
    'ng module and dependency injection',
  ];
  it.each(inputs)('%s', (s) => {
    const once = c.correct(s);
    expect(c.correct(once)).toBe(once);
  });
});

describe('user terms', () => {
  it('adds exact and fuzzy targets', () => {
    const u = createTermCorrector(['Zorbatron', 'My Cool Tool']);
    expect(u.correct('use zorbatron now')).toBe('use Zorbatron now');
    expect(u.correct('use zorbatrun now')).toBe('use Zorbatron now');
    expect(u.correct('my cool tool')).toBe('My Cool Tool');
  });
  it('ignores invalid terms', () => {
    const u = createTermCorrector(['', 'x'.repeat(61), 'bad\u0000term', 'a b c d e']);
    expect(termsToHotwords(['', 'x'.repeat(61), 'bad\u0000term', 'a b c d e'])).toEqual(
      termsToHotwords([]),
    );
    expect(u.correct('bad term')).toBe('bad term');
  });
  it('caps user terms at 200', () => {
    const many = Array.from({ length: 300 }, (_, i) => `term${i}x`);
    const extra = termsToHotwords(many).length - termsToHotwords([]).length;
    expect(extra).toBe(200);
  });
});

describe('hotwords and dictionary', () => {
  it('has a starter dictionary of about 250 entries', () => {
    expect(BUILTIN_TERM_COUNT).toBeGreaterThanOrEqual(250);
  });
  it('includes builtin and user terms without duplicates', () => {
    const h = termsToHotwords(['Spring Boot', 'Zorbatron']);
    expect(h).toContain('Spring Boot');
    expect(h).toContain('Zorbatron');
    expect(h.filter((x) => x === 'Spring Boot')).toHaveLength(1);
  });
});

describe('performance', () => {
  it('corrects 1000 chars in under 5 ms', () => {
    const base =
      'we use spring boat and use effect with the kubernates cluster and some plain words ';
    const text = base.repeat(Math.ceil(1000 / base.length)).slice(0, 1000);
    c.correct(text);
    const t0 = performance.now();
    c.correct(text);
    expect(performance.now() - t0).toBeLessThan(5);
  });
});
