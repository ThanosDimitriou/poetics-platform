import { useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { QrCode, Download, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import QRCode from 'qrcode';
import poeticsLogoWhite from '@/assets/poetics-logo-white.png';


interface QrPosterGeneratorProps {
  eventName: string;
  eventDate: string;
  bookingUrl: string;
  onEnsureUrl?: () => Promise<string | null>;
}

type PosterVariant = 'dark' | 'light';

const POSTER_WIDTH = 1050;
const POSTER_HEIGHT = 1485;

const VARIANTS = {
  dark: {
    bgStops: ['#0a0a0a', '#111111', '#0a0a0a'],
    borderColor: 'rgba(255,255,255,0.08)',
    lineColor: 'rgba(255,255,255,0.15)',
    titleColor: '#ffffff',
    dateColor: 'rgba(255,255,255,0.6)',
    qrDark: '#ffffff',
    qrLight: '#00000000',
    qrBoxBg: 'rgba(255,255,255,0.05)',
    scanTextColor: 'rgba(255,255,255,0.5)',
    fallbackTextColor: '#ffffff',
  },
  light: {
    bgStops: ['#ffffff', '#f5f5f5', '#ffffff'],
    borderColor: 'rgba(0,0,0,0.1)',
    lineColor: 'rgba(0,0,0,0.15)',
    titleColor: '#0a0a0a',
    dateColor: 'rgba(0,0,0,0.5)',
    qrDark: '#0a0a0a',
    qrLight: '#00000000',
    qrBoxBg: 'rgba(0,0,0,0.04)',
    scanTextColor: 'rgba(0,0,0,0.45)',
    fallbackTextColor: '#0a0a0a',
  },
};

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function stripDaySuffix(name: string): string {
  return name.replace(/\s*-?\s*Day\s*\d+$/i, '').trim();
}

async function generatePoster(
  eventName: string,
  eventDate: string,
  bookingUrl: string,
  variant: PosterVariant
): Promise<string> {
  const v = VARIANTS[variant];
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const ctx = canvas.getContext('2d')!;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, 0, POSTER_HEIGHT);
  grad.addColorStop(0, v.bgStops[0]);
  grad.addColorStop(0.5, v.bgStops[1]);
  grad.addColorStop(1, v.bgStops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // Border
  ctx.strokeStyle = v.borderColor;
  ctx.lineWidth = 2;
  ctx.strokeRect(50, 50, POSTER_WIDTH - 100, POSTER_HEIGHT - 100);

  // Logo — always load the white version then invert for light variant
  try {
    const logo = await loadImage(poeticsLogoWhite);
    const logoWidth = 320;
    const logoHeight = (logo.height / logo.width) * logoWidth;
    const lx = (POSTER_WIDTH - logoWidth) / 2;
    const ly = 120;

    if (variant === 'light') {
      // Draw white logo then use difference blend to invert it to black
      ctx.save();
      ctx.globalCompositeOperation = 'difference';
      ctx.drawImage(logo, lx, ly, logoWidth, logoHeight);
      ctx.restore();
    } else {
      ctx.drawImage(logo, lx, ly, logoWidth, logoHeight);
    }
  } catch {
    ctx.fillStyle = v.fallbackTextColor;
    ctx.font = 'bold 44px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POETICS', POSTER_WIDTH / 2, 180);
  }

  // Decorative line
  ctx.strokeStyle = v.lineColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(POSTER_WIDTH / 2 - 140, 320);
  ctx.lineTo(POSTER_WIDTH / 2 + 140, 320);
  ctx.stroke();

  // Event name
  const cleanName = stripDaySuffix(eventName);
  ctx.fillStyle = v.titleColor;
  ctx.textAlign = 'center';
  ctx.font = 'bold 56px "Space Grotesk", sans-serif';

  const words = cleanName.split(' ');
  const lines: string[] = [];
  let currentLine = '';
  const maxWidth = POSTER_WIDTH - 160;
  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);

  const lineHeight = 72;
  const textStartY = 420;
  lines.forEach((line, i) => {
    ctx.fillText(line, POSTER_WIDTH / 2, textStartY + i * lineHeight);
  });

  // Date
  const dateY = textStartY + lines.length * lineHeight + 30;
  ctx.fillStyle = v.dateColor;
  ctx.font = '32px "Space Grotesk", sans-serif';
  ctx.fillText(eventDate, POSTER_WIDTH / 2, dateY);

  // QR code
  const qrSize = 560;
  const qrDataUrl = await QRCode.toDataURL(bookingUrl, {
    width: qrSize,
    margin: 2,
    color: { dark: v.qrDark, light: v.qrLight },
    errorCorrectionLevel: 'M',
  });
  const qrImage = await loadImage(qrDataUrl);

  const qrBoxSize = qrSize + 60;
  const qrX = (POSTER_WIDTH - qrBoxSize) / 2;
  const qrY = POSTER_HEIGHT - qrBoxSize - 180;

  ctx.fillStyle = v.qrBoxBg;
  ctx.beginPath();
  ctx.roundRect(qrX, qrY, qrBoxSize, qrBoxSize, 24);
  ctx.fill();

  ctx.drawImage(qrImage, qrX + 30, qrY + 30, qrSize, qrSize);

  // Scan text
  ctx.fillStyle = v.scanTextColor;
  ctx.font = '28px "Space Grotesk", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Scan to book your experience', POSTER_WIDTH / 2, qrY + qrBoxSize + 50);

  return canvas.toDataURL('image/png');
}

export function QrPosterGenerator({ eventName, eventDate, bookingUrl, onEnsureUrl }: QrPosterGeneratorProps) {
  const [open, setOpen] = useState(false);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [variant, setVariant] = useState<PosterVariant>('dark');

  const generate = useCallback(async (v: PosterVariant) => {
    setGenerating(true);
    try {
      const resolvedUrl = onEnsureUrl ? (await onEnsureUrl() || bookingUrl) : bookingUrl;
      const url = await generatePoster(eventName, eventDate, resolvedUrl, v);
      setPosterUrl(url);
    } catch (err) {
      console.error('Failed to generate poster:', err);
      toast.error('Failed to generate poster');
    } finally {
      setGenerating(false);
    }
  }, [eventName, eventDate, bookingUrl, onEnsureUrl]);

  const handleOpen = useCallback(async () => {
    setOpen(true);
    await generate(variant);
  }, [generate, variant]);

  const handleVariantChange = useCallback(async (v: string) => {
    const newVariant = v as PosterVariant;
    setVariant(newVariant);
    await generate(newVariant);
  }, [generate]);

  const handleDownload = useCallback(() => {
    if (!posterUrl) return;
    const a = document.createElement('a');
    a.href = posterUrl;
    a.download = `${eventName.replace(/[^a-zA-Z0-9]/g, '_')}_poster_${variant}.png`;
    a.click();
  }, [posterUrl, eventName, variant]);

  return (
    <>
      <Button variant="outline" size="sm" onClick={handleOpen} disabled={generating}>
        {generating && !open ? (
          <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Generating...</>
        ) : (
          <><QrCode className="w-3.5 h-3.5 mr-1.5" /> QR Poster</>
        )}
      </Button>

      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setPosterUrl(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Event QR Poster</DialogTitle>
            <DialogDescription>Download and print this poster for your event.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4">
            <Tabs value={variant} onValueChange={handleVariantChange} className="w-full">
              <TabsList className="w-full">
                <TabsTrigger value="dark" className="flex-1">Black</TabsTrigger>
                <TabsTrigger value="light" className="flex-1">White</TabsTrigger>
              </TabsList>
            </Tabs>

            {generating ? (
              <div className="flex items-center justify-center h-64">
                <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
              </div>
            ) : posterUrl ? (
              <>
                <img
                  src={posterUrl}
                  alt="Event QR Poster"
                  className="w-full rounded-lg border border-border shadow-md"
                />
                <Button onClick={handleDownload} className="w-full">
                  <Download className="w-4 h-4 mr-2" /> Download Poster
                </Button>
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
