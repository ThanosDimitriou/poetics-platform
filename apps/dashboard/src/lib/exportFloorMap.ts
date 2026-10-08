import { Pod, PodStatus } from '@/types/pod';

interface FloorMapExportOptions {
  pods: Pod[];
  widthM: number;
  lengthM: number;
  areaM2: number;
  capacity: number;
  /** Live position overrides (id -> {x,y} in 0-100 percent), falling back to pod fields. */
  positions?: Record<string, { x: number; y: number }>;
  orgName?: string;
}

const STATUS_COLORS: Record<PodStatus, { fill: string; border: string; text: string }> = {
  Active: { fill: '#0f2a1d', border: '#3ddc84', text: '#3ddc84' },
  Inactive: { fill: '#16161a', border: '#3a3a42', text: '#9a9aa4' },
  Error: { fill: '#2a1416', border: '#f87171', text: '#f87171' },
};

/** Render the floor map to a canvas. Returns the canvas and its pixel dimensions. */
function renderToCanvas(opts: FloorMapExportOptions): HTMLCanvasElement {
  const { pods, widthM, lengthM, areaM2, capacity, positions = {} } = opts;

  // Layout constants (CSS px, scaled up for crispness).
  const SCALE = 2;
  const PAD = 48;
  const HEADER_H = 96;
  const FOOTER_H = 40;

  // Keep the room rectangle within a sensible drawing area while preserving aspect.
  const maxRoomW = 1000;
  const maxRoomH = 620;
  const aspect = widthM / lengthM;
  let roomW = maxRoomW;
  let roomH = roomW / aspect;
  if (roomH > maxRoomH) {
    roomH = maxRoomH;
    roomW = roomH * aspect;
  }

  const cssW = roomW + PAD * 2;
  const cssH = HEADER_H + roomH + FOOTER_H + PAD;

  const canvas = document.createElement('canvas');
  canvas.width = cssW * SCALE;
  canvas.height = cssH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  // Background
  ctx.fillStyle = '#09090c';
  ctx.fillRect(0, 0, cssW, cssH);

  // Header
  ctx.fillStyle = '#fafafa';
  ctx.font = '600 24px Figtree, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('Floor Map — Shift Handoff', PAD, 24);

  ctx.fillStyle = '#9a9aa4';
  ctx.font = '400 14px Figtree, system-ui, sans-serif';
  const overCapacity = pods.length > capacity;
  const meta = `${widthM}m × ${lengthM}m · ${areaM2.toFixed(1)} m² · ${pods.length}/${capacity} pods`;
  ctx.fillText(meta, PAD, 58);

  const stamp = new Date().toLocaleString();
  ctx.textAlign = 'right';
  ctx.fillText(stamp, cssW - PAD, 58);
  if (opts.orgName) {
    ctx.fillStyle = '#fafafa';
    ctx.font = '500 14px Figtree, system-ui, sans-serif';
    ctx.fillText(opts.orgName, cssW - PAD, 24);
  }
  ctx.textAlign = 'left';

  // Room rectangle origin
  const roomX = PAD;
  const roomY = HEADER_H;

  // Room fill + border
  ctx.fillStyle = '#111116';
  ctx.fillRect(roomX, roomY, roomW, roomH);
  ctx.strokeStyle = overCapacity ? '#f87171' : '#2a2a32';
  ctx.lineWidth = 2;
  ctx.strokeRect(roomX, roomY, roomW, roomH);

  // Grid (4 cols x 3 rows reference, matching the editor overlay)
  ctx.strokeStyle = 'rgba(110,168,254,0.10)';
  ctx.lineWidth = 1;
  for (let c = 1; c < 4; c++) {
    const gx = roomX + (roomW / 4) * c;
    ctx.beginPath();
    ctx.moveTo(gx, roomY);
    ctx.lineTo(gx, roomY + roomH);
    ctx.stroke();
  }
  for (let r = 1; r < 3; r++) {
    const gy = roomY + (roomH / 3) * r;
    ctx.beginPath();
    ctx.moveTo(roomX, gy);
    ctx.lineTo(roomX + roomW, gy);
    ctx.stroke();
  }

  // Dimension labels
  ctx.fillStyle = '#9a9aa4';
  ctx.font = '500 12px Figtree, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${widthM} m`, roomX + roomW / 2, roomY + roomH + 10);
  ctx.save();
  ctx.translate(roomX - 16, roomY + roomH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${lengthM} m`, 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';

  // Pods
  const POD_W = 120;
  const POD_H = 56;
  for (const pod of pods) {
    const pos = positions[pod.id] ?? { x: pod.x_position, y: pod.y_position };
    const cx = roomX + (pos.x / 100) * roomW;
    const cy = roomY + (pos.y / 100) * roomH;
    const x = cx - POD_W / 2;
    const y = cy - POD_H / 2;

    const colors = STATUS_COLORS[pod.status] ?? STATUS_COLORS.Inactive;

    // Pod card
    ctx.fillStyle = colors.fill;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, POD_W, POD_H, 8);
    ctx.fill();
    ctx.stroke();

    // Name
    ctx.fillStyle = '#fafafa';
    ctx.font = '600 14px Figtree, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(truncate(ctx, pod.name, POD_W - 16), cx, y + 12);

    // Status
    ctx.fillStyle = colors.text;
    ctx.font = '500 12px Figtree, system-ui, sans-serif';
    ctx.fillText(pod.status, cx, y + 34);
    ctx.textAlign = 'left';
  }

  // Footer
  ctx.fillStyle = '#5a5a64';
  ctx.font = '400 11px Figtree, system-ui, sans-serif';
  ctx.fillText('Generated from Poetics Pods · positions to scale of room dimensions', PAD, roomY + roomH + 30);

  return canvas;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) {
    t = t.slice(0, -1);
  }
  return t + '…';
}

function fileStamp(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

export function exportFloorMapPng(opts: FloorMapExportOptions) {
  const canvas = renderToCanvas(opts);
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `floor-map-${fileStamp()}.png`;
  a.click();
}

export async function exportFloorMapPdf(opts: FloorMapExportOptions) {
  const canvas = renderToCanvas(opts);
  const imgData = canvas.toDataURL('image/png');
  const orientation = canvas.width >= canvas.height ? 'landscape' : 'portrait';
  const { default: jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation, unit: 'pt', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 24;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;
  const ratio = Math.min(availW / canvas.width, availH / canvas.height);
  const w = canvas.width * ratio;
  const h = canvas.height * ratio;
  pdf.addImage(imgData, 'PNG', (pageW - w) / 2, (pageH - h) / 2, w, h);
  pdf.save(`floor-map-${fileStamp()}.pdf`);
}
