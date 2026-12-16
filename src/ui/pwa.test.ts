// src/ui/pwa.test.ts — п56.6 (Т.555, ADR-0303 п. 17, EARS 7): service worker ставить лише збірка з base /rubezh/
import { describe, expect, it } from 'vitest';
import { shouldRegister } from './pwa';

describe('shouldRegister', () => {
  it('збірка для Pages і e2e (base /rubezh/) — ставить', () => {
    expect(shouldRegister(true, '/rubezh/')).toBe(true);
  });
  it('прев’ю гілки (інший base) і vite dev — не ставлять', () => {
    expect(shouldRegister(true, '/rubezh/preview/claude-x/')).toBe(false);
    expect(shouldRegister(false, '/rubezh/')).toBe(false);
  });
});
