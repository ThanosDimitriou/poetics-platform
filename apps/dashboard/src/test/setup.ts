import "@testing-library/jest-dom";
import { setTimeout as nodeSetTimeout } from 'node:timers';
import { vi } from 'vitest';

// Mock environment variables for tests
vi.stubEnv('VITE_SUPABASE_URL', 'https://test.supabase.co');
vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test-anon-key-123');

// Vitest aliases `window` to the Node global. Node >=25 supplies its own Web
// Storage globals, which Vitest 3 does not replace. Always use this test's real
// JSDOM window, including when Node has a working process-wide sessionStorage.
const domWindow = (globalThis as unknown as {
  jsdom: { window: Pick<Window, 'localStorage' | 'sessionStorage'> };
}).jsdom.window;
for (const key of ['localStorage', 'sessionStorage'] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    get: () => domWindow[key],
  });
}

// jsdom 20 predates AbortSignal.timeout. Preserve real timeout behavior for
// fetch callers while allowing Node to exit when only a timeout remains.
if (!AbortSignal.timeout) {
  AbortSignal.timeout = (milliseconds: number) => {
    const controller = new AbortController();
    nodeSetTimeout(() => {
      controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    }, milliseconds).unref();
    return controller.signal;
  };
}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// Mock ResizeObserver for recharts and other components
globalThis.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
