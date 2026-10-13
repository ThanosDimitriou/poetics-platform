import { vi } from 'vitest';

export const mockSelect = vi.fn().mockResolvedValue({ data: [], error: null });
export const mockInsert = vi.fn().mockResolvedValue({ data: null, error: null });
export const mockUpdate = vi.fn().mockResolvedValue({ data: null, error: null });
export const mockDelete = vi.fn().mockResolvedValue({ data: null, error: null });
export const mockUpsert = vi.fn().mockResolvedValue({ data: null, error: null });

const chainable = {
  select: () => chainable,
  insert: mockInsert,
  update: () => chainable,
  delete: () => chainable,
  upsert: mockUpsert,
  eq: () => chainable,
  neq: () => chainable,
  not: () => chainable,
  is: () => chainable,
  gte: () => chainable,
  lte: () => chainable,
  range: () => chainable,
  in: () => chainable,
  order: () => chainable,
  limit: () => chainable,
  maybeSingle: () => Promise.resolve({ data: null, error: null }),
  single: () => Promise.resolve({ data: null, error: null }),
  then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
};

export const mockFrom = vi.fn(() => chainable);

export const mockSupabase = {
  from: mockFrom,
  auth: {
    getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    signInWithPassword: vi.fn(),
    signInWithOAuth: vi.fn(),
    signOut: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  },
  channel: vi.fn(() => ({
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
    unsubscribe: vi.fn(),
    send: vi.fn(),
    track: vi.fn(),
  })),
  removeChannel: vi.fn(),
};

vi.mock('@/integrations/supabase/client', () => ({ supabase: mockSupabase }));
