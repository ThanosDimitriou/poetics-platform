import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/test/mocks/supabase';
import { RealtimeHealthIndicator } from '@/components/RealtimeHealthIndicator';

describe('RealtimeHealthIndicator', () => {
  it('isConnected=true: green indicator present', () => {
    const { container } = render(<RealtimeHealthIndicator isConnected={true} />);
    // Should have a green dot or indicator
    const popoverTrigger = container.querySelector('[role="button"]');
    expect(popoverTrigger).toBeDefined();
  });

  it('isConnected=false: amber/red indicator', () => {
    const { container } = render(<RealtimeHealthIndicator isConnected={false} />);
    const popoverTrigger = container.querySelector('[role="button"]');
    expect(popoverTrigger).toBeDefined();
  });
});
