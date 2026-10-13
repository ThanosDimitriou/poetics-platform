import { describe, expect, it } from 'vitest';

const domWindow = (globalThis as unknown as {
  jsdom: { window: Pick<Window, 'localStorage' | 'sessionStorage'> };
}).jsdom.window;

describe('browser storage environment', () => {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    it(`${key} uses the current JSDOM window, not Node process storage`, () => {
      const storage = globalThis[key];
      expect(storage).toBe(domWindow[key]);
      storage.setItem('environment-probe', 'browser-value');
      expect(domWindow[key].getItem('environment-probe')).toBe('browser-value');
      domWindow[key].removeItem('environment-probe');
      expect(storage.getItem('environment-probe')).toBeNull();
    });
  }
});
