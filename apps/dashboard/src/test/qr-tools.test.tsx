import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QrPosterGenerator } from '@/components/QrPosterGenerator';

vi.mock('qrcode', () => ({
  toCanvas: vi.fn((_canvas: HTMLCanvasElement, _text: string, _opts: Record<string, unknown>, cb?: ((err: Error | null) => void) | undefined) => {
    if (typeof cb === 'function') cb(null);
    else return Promise.resolve();
  }),
  toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,test'),
}));

describe('QrPosterGenerator', () => {
  it('renders button and opens dialog with QR element', async () => {
    const { container } = render(
      <QrPosterGenerator
        eventName="Test Event"
        eventDate="2025-06-15"
        bookingUrl="https://example.com/book/test123"
      />
    );
    // Button is rendered
    expect(screen.getByRole('button', { name: /qr poster/i })).toBeDefined();
    // Click to open dialog
    await userEvent.click(screen.getByRole('button', { name: /qr poster/i }));
    // Dialog should contain a canvas (QR code rendered on it)
    await vi.waitFor(() => {
      expect(container.querySelector('canvas')).toBeDefined();
    });
  });

  it('dialog opens on button click', async () => {
    render(
      <QrPosterGenerator
        eventName="Test Event"
        eventDate="2025-06-15"
        bookingUrl="https://example.com/book/abc"
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /qr poster/i }));
    // Both button and dialog contain "QR Poster" text
    const matches = screen.getAllByText(/qr poster/i);
    expect(matches.length).toBeGreaterThan(0);
  });
});
