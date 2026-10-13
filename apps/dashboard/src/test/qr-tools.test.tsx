import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { QrPosterGenerator } from '@/components/QrPosterGenerator';

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn() },
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const qrDataUrl = 'data:image/png;base64,cXI=';
const posterDataUrl = 'data:image/png;base64,cG9zdGVy';
const bookingUrl = 'https://example.com/book/test123';

function mockCanvas() {
  const context = {
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    fillRect: vi.fn(), strokeRect: vi.fn(),
    save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    fillText: vi.fn(), measureText: vi.fn((text: string) => ({ width: text.length * 24 })),
    roundRect: vi.fn(), fill: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(posterDataUrl);
  // jsdom does not decode images. Model successful loads, including dimensions,
  // while retaining the actual canvas composition and export code under test.
  vi.stubGlobal('Image', class {
    width = 320;
    height = 80;
    onload: (() => void) | null = null;
    private source = '';
    get src() { return this.source; }
    set src(value: string) {
      this.source = value;
      queueMicrotask(() => this.onload?.());
    }
  });
  return { context, toDataURL };
}

describe('QrPosterGenerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(QRCode.toDataURL).mockResolvedValue(qrDataUrl);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('generates a composed poster preview and downloads the exported PNG', async () => {
    const { context, toDataURL } = mockCanvas();
    const downloads: { href: string; filename: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      downloads.push({ href: this.href, filename: this.download });
    });
    render(
      <QrPosterGenerator
        eventName="Test Event"
        eventDate="2025-06-15"
        bookingUrl={bookingUrl}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /qr poster/i }));
    expect(await screen.findByRole('img', { name: 'Event QR Poster' })).toHaveAttribute('src', posterDataUrl);
    expect(QRCode.toDataURL).toHaveBeenCalledExactlyOnceWith(bookingUrl, {
      width: 560, margin: 2, errorCorrectionLevel: 'M',
      color: { dark: '#ffffff', light: '#00000000' },
    });
    expect(context.fillText).toHaveBeenCalledWith('Test Event', 525, 420);
    expect(context.fillText).toHaveBeenCalledWith('2025-06-15', 525, 522);
    expect(context.drawImage).toHaveBeenCalledWith(expect.objectContaining({ src: qrDataUrl }), 245, 715, 560, 560);
    expect(toDataURL).toHaveBeenCalledExactlyOnceWith('image/png');
    expect(toDataURL.mock.instances[0]).toMatchObject({ width: 1050, height: 1485 });

    await userEvent.click(screen.getByRole('button', { name: /download poster/i }));
    expect(downloads).toEqual([{ href: posterDataUrl, filename: 'Test_Event_poster_dark.png' }]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('regenerates the light poster with the ensured booking URL', async () => {
    const { context, toDataURL } = mockCanvas();
    const ensuredUrl = 'https://example.com/book/ensured';
    const onEnsureUrl = vi.fn().mockResolvedValue(ensuredUrl);
    render(
      <QrPosterGenerator
        eventName="Test Event - Day 2"
        eventDate="2025-06-15"
        bookingUrl={bookingUrl}
        onEnsureUrl={onEnsureUrl}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /qr poster/i }));
    expect(await screen.findByRole('img', { name: 'Event QR Poster' })).toBeInTheDocument();
    const lightPoster = 'data:image/png;base64,bGlnaHQ=';
    toDataURL.mockReturnValue(lightPoster);
    await userEvent.click(screen.getByRole('tab', { name: 'White' }));
    await waitFor(() => expect(screen.getByRole('img', { name: 'Event QR Poster' })).toHaveAttribute('src', lightPoster));
    expect(onEnsureUrl).toHaveBeenCalledTimes(2);
    expect(QRCode.toDataURL).toHaveBeenLastCalledWith(ensuredUrl, expect.objectContaining({
      color: { dark: '#0a0a0a', light: '#00000000' },
    }));
    expect(context.fillText).toHaveBeenCalledWith('Test Event', 525, 420);
    expect(context.save).toHaveBeenCalledOnce();
    expect(context.restore).toHaveBeenCalledOnce();
    expect(toDataURL).toHaveBeenCalledTimes(2);
  });

  it('reports a QR generation failure and offers no download', async () => {
    mockCanvas();
    const failure = new Error('QR encoding failed');
    vi.mocked(QRCode.toDataURL).mockRejectedValueOnce(failure);
    const loggedError = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<QrPosterGenerator eventName="Test Event" eventDate="2025-06-15" bookingUrl={bookingUrl} />);
    await userEvent.click(screen.getByRole('button', { name: /qr poster/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith('Failed to generate poster'));
    expect(loggedError).toHaveBeenCalledExactlyOnceWith('Failed to generate poster:', failure);
    expect(screen.queryByRole('img', { name: 'Event QR Poster' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download poster/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: /qr poster/i })).toBeEnabled();
  });
});
