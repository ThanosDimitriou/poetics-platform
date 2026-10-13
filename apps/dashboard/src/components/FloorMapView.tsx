import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { Pod, OperatorMode } from '@/types/pod';
import { FloorMapPod } from './FloorMapPod';
import { cn } from '@/lib/utils';
import { Lock, Unlock, Grid3x3, ZoomIn, ZoomOut, Maximize, Ruler, Scaling, AlertTriangle, Check, Download, FileImage, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Toggle } from '@/components/ui/toggle';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { useFloorDimensions, AREA_PER_POD_M2 } from '@/hooks/useFloorDimensions';
import { exportFloorMapPng, exportFloorMapPdf } from '@/lib/exportFloorMap';

interface FloorMapViewProps {
  pods: Pod[];
  onPodClick: (pod: Pod) => void;
  onUpdatePosition: (id: string, x: number, y: number) => void;
  operatorMode: OperatorMode;
  canEdit?: boolean;
  operatorName: string;
}

interface Pos { x: number; y: number; }

const GRID_SIZE = 5;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ZOOM_STEP = 0.25;
// A pod's footprint is assumed square: side = sqrt(area per pod).
const POD_SIDE_M = Math.sqrt(AREA_PER_POD_M2);

export function FloorMapView({
  pods,
  onPodClick,
  onUpdatePosition,
  operatorMode,
  canEdit = operatorMode === 'central',
}: FloorMapViewProps) {
  const [requestedEditMode, setEditMode] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [scaleMarkers, setScaleMarkers] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { dimensions, save: saveDimensions, isSaving } = useFloorDimensions();
  const [widthInput, setWidthInput] = useState('');
  const [lengthInput, setLengthInput] = useState('');

  // Keep the editable inputs in sync with the persisted dimensions.
  useEffect(() => {
    setWidthInput(String(dimensions.widthM));
    setLengthInput(String(dimensions.lengthM));
  }, [dimensions.widthM, dimensions.lengthM]);

  const isCentralMode = canEdit && operatorMode === 'central';
  const editMode = isCentralMode && requestedEditMode;

  // Derived room metrics.
  const { areaM2, capacity, aspectRatio, footprintWPct, footprintHPct, overCapacity } = useMemo(() => {
    const w = dimensions.widthM;
    const l = dimensions.lengthM;
    const area = w * l;
    const cap = Math.floor(area / AREA_PER_POD_M2);
    return {
      areaM2: area,
      capacity: cap,
      aspectRatio: w / l,
      footprintWPct: Math.min(60, (POD_SIDE_M / w) * 100),
      footprintHPct: Math.min(60, (POD_SIDE_M / l) * 100),
      overCapacity: pods.length > cap,
    };
  }, [dimensions.widthM, dimensions.lengthM, pods.length]);

  const dimsDirty =
    parseFloat(widthInput) !== dimensions.widthM ||
    parseFloat(lengthInput) !== dimensions.lengthM;

  const commitDimensions = useCallback(() => {
    if (!isCentralMode) return;
    const w = parseFloat(widthInput);
    const l = parseFloat(lengthInput);
    if (isNaN(w) || isNaN(l) || w <= 0 || l <= 0) {
      // Reset to last saved values on invalid input.
      setWidthInput(String(dimensions.widthM));
      setLengthInput(String(dimensions.lengthM));
      return;
    }
    const widthM = Math.min(100, Math.round(w * 10) / 10);
    const lengthM = Math.min(100, Math.round(l * 10) / 10);
    if (widthM === dimensions.widthM && lengthM === dimensions.lengthM) return;
    saveDimensions({ widthM, lengthM });
  }, [isCentralMode, widthInput, lengthInput, dimensions.widthM, dimensions.lengthM, saveDimensions]);

  // Live drag/edit positions kept in local state so we DON'T hit the database
  // on every mousemove. Persisted to the DB only when a gesture completes.
  const [livePos, setLivePos] = useState<Record<string, Pos>>({});
  const livePosRef = useRef(livePos);
  livePosRef.current = livePos;

  const mapRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingPos = useRef<Pos | null>(null);

  useEffect(() => {
    if (isCentralMode) return;
    setEditMode(false);
    setDraggingId(null);
    setSelectedId(null);
    setLivePos(previous => Object.keys(previous).length ? {} : previous);
    pendingPos.current = null;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, [isCentralMode]);

  const handleExport = useCallback(
    (format: 'png' | 'pdf') => {
      const opts = {
        pods,
        widthM: dimensions.widthM,
        lengthM: dimensions.lengthM,
        areaM2,
        capacity,
        positions: livePosRef.current,
      };
      if (format === 'png') exportFloorMapPng(opts);
      else exportFloorMapPdf(opts);
    },
    [pods, dimensions.widthM, dimensions.lengthM, areaM2, capacity]
  );


  const snap = useCallback(
    (value: number) =>
      snapEnabled ? Math.round(value / GRID_SIZE) * GRID_SIZE : Math.round(value * 2) / 2,
    [snapEnabled]
  );

  const getPos = useCallback(
    (pod: Pod): Pos => livePos[pod.id] ?? { x: pod.x_position, y: pod.y_position },
    [livePos]
  );

  // Commit a position to the database (called only on gesture end / nudge)
  const commit = useCallback(
    (id: string, x: number, y: number) => {
      if (isCentralMode) onUpdatePosition(id, x, y);
    },
    [onUpdatePosition, isCentralMode]
  );

  const handleDragStart = useCallback(
    (podId: string) => {
      if (!editMode) return;
      setSelectedId(podId);
      setDraggingId(podId);
    },
    [editMode]
  );

  const handleDragEnd = useCallback(() => {
    if (draggingId) {
      const pos = livePosRef.current[draggingId];
      if (pos) commit(draggingId, pos.x, pos.y);
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingPos.current = null;
    setDraggingId(null);
  }, [draggingId, commit]);

  const handleDrag = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (!editMode || !draggingId || !mapRef.current) return;

      const rect = mapRef.current.getBoundingClientRect();
      let clientX: number, clientY: number;
      if ('touches' in e) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else {
        clientX = e.clientX;
        clientY = e.clientY;
      }

      const rawX = ((clientX - rect.left) / rect.width) * 100;
      const rawY = ((clientY - rect.top) / rect.height) * 100;
      const x = Math.max(3, Math.min(97, snap(rawX)));
      const y = Math.max(4, Math.min(96, snap(rawY)));

      // Throttle local state updates to one per animation frame for smoothness.
      pendingPos.current = { x, y };
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          const next = pendingPos.current;
          if (next && draggingId) {
            setLivePos(prev => ({ ...prev, [draggingId]: next }));
          }
        });
      }
    },
    [editMode, draggingId, snap]
  );

  // Keyboard nudge for the selected pod (edit mode only).
  useEffect(() => {
    if (!editMode || !selectedId) return;
    const handleKey = (e: KeyboardEvent) => {
      const deltas: Record<string, Pos> = {
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
      };
      const d = deltas[e.key];
      if (!d) return;
      e.preventDefault();
      const step = (e.shiftKey ? GRID_SIZE : 1);
      const pod = pods.find(p => p.id === selectedId);
      if (!pod) return;
      const current = livePosRef.current[selectedId] ?? { x: pod.x_position, y: pod.y_position };
      const x = Math.max(3, Math.min(97, Math.round(current.x + d.x * step)));
      const y = Math.max(4, Math.min(96, Math.round(current.y + d.y * step)));
      setLivePos(prev => ({ ...prev, [selectedId]: { x, y } }));
      commit(selectedId, x, y);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [editMode, selectedId, pods, commit]);

  // Drop local overrides once the saved data matches (avoids stale ghosts).
  useEffect(() => {
    setLivePos(prev => {
      if (Object.keys(prev).length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const pod of pods) {
        const o = next[pod.id];
        if (o && pod.id !== draggingId && o.x === pod.x_position && o.y === pod.y_position) {
          delete next[pod.id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pods, draggingId]);

  const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Floor Map</h1>
          <p className="text-sm text-muted-foreground">
            {dimensions.widthM}m × {dimensions.lengthM}m · {areaM2.toFixed(1)} m² ·{' '}
            <span className={cn(overCapacity && 'text-destructive font-medium')}>
              {pods.length}/{capacity} pods
            </span>{' '}
            <span className="text-muted-foreground/60">({AREA_PER_POD_M2} m² each)</span>
          </p>
        </div>


        <div className="flex items-center gap-2 flex-wrap">
          {/* Export for shift handoff */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2" disabled={pods.length === 0}>
                <Download className="w-4 h-4" />
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleExport('pdf')} className="gap-2">
                <FileText className="w-4 h-4" />
                Export as PDF
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport('png')} className="gap-2">
                <FileImage className="w-4 h-4" />
                Export as Image (PNG)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Zoom controls */}
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setZoom(z => clampZoom(z - ZOOM_STEP))}
              disabled={zoom <= ZOOM_MIN}
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </Button>
            <button
              className="text-xs tabular-nums w-10 text-center text-muted-foreground hover:text-foreground"
              onClick={() => setZoom(1)}
              aria-label="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setZoom(z => clampZoom(z + ZOOM_STEP))}
              disabled={zoom >= ZOOM_MAX}
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </Button>
            {zoom !== 1 && (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setZoom(1)}
                aria-label="Fit to screen"
              >
                <Maximize className="w-4 h-4" />
              </Button>
            )}
          </div>

          <Toggle
            pressed={scaleMarkers}
            onPressedChange={setScaleMarkers}
            size="sm"
            aria-label="Toggle to-scale pod footprints"
            className="gap-2"
          >
            <Scaling className="w-4 h-4" />
            To scale
          </Toggle>

          {isCentralMode && editMode && (
            <Toggle
              pressed={snapEnabled}
              onPressedChange={setSnapEnabled}
              size="sm"
              aria-label="Toggle snap to grid"
              className="gap-2"
            >
              <Grid3x3 className="w-4 h-4" />
              Snap
            </Toggle>
          )}


          {isCentralMode && (
            <Button
              variant={editMode ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setEditMode(!editMode);
                setSelectedId(null);
              }}
              className="gap-2"
            >
              {editMode ? (
                <>
                  <Unlock className="w-4 h-4" />
                  Positioning Mode
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  Lock Positions
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Room dimensions editor (Central mode) */}
      {isCentralMode && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card/40 p-3">
          <Ruler className="w-4 h-4 text-muted-foreground mb-2.5" />
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Width (m)</label>
            <Input
              type="number"
              min={1}
              max={100}
              step={0.5}
              inputMode="decimal"
              value={widthInput}
              onChange={(e) => setWidthInput(e.target.value)}
              onBlur={commitDimensions}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="h-9 w-24"
            />
          </div>
          <span className="text-muted-foreground mb-2.5">×</span>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Length (m)</label>
            <Input
              type="number"
              min={1}
              max={100}
              step={0.5}
              inputMode="decimal"
              value={lengthInput}
              onChange={(e) => setLengthInput(e.target.value)}
              onBlur={commitDimensions}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="h-9 w-24"
            />
          </div>
          {dimsDirty && (
            <Button size="sm" className="mb-0.5 gap-2" onClick={commitDimensions} disabled={isSaving}>
              <Check className="w-4 h-4" />
              Apply
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2 text-sm mb-1.5">
            {overCapacity ? (
              <span className="flex items-center gap-1.5 text-destructive font-medium">
                <AlertTriangle className="w-4 h-4" />
                {pods.length} pods exceed capacity of {capacity}
              </span>
            ) : (
              <span className="text-muted-foreground">
                Fits {capacity} pods · {pods.length} placed
              </span>
            )}
          </div>
        </div>
      )}

      {/* Floor map container (scrolls when zoomed in) */}
      <div className="w-full overflow-auto rounded-lg">
        <div
          ref={mapRef}
          className={cn(
            "relative rounded-lg border-2 border-dashed origin-top-left",
            "bg-muted/30 overflow-hidden",
            editMode ? "border-primary cursor-crosshair" : "border-border",
            draggingId && "select-none"
          )}
          style={{ width: `${zoom * 100}%`, aspectRatio: aspectRatio }}
          onMouseMove={handleDrag}
          onMouseUp={handleDragEnd}
          onMouseLeave={handleDragEnd}
          onTouchMove={handleDrag}
          onTouchEnd={handleDragEnd}
          onClick={() => editMode && setSelectedId(null)}
        >
          {/* Grid overlay for positioning reference */}
          {editMode && snapEnabled && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="w-full h-full grid grid-cols-4 grid-rows-3">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="border border-primary/10" />
                ))}
              </div>
            </div>
          )}

          {/* Floor map background hint */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="text-muted-foreground/30 text-lg font-medium">
              {editMode ? 'Drag pods to position' : 'Floor Map'}
            </span>
          </div>

          {/* Pod markers */}
          {pods.map((pod) => {
            const pos = getPos(pod);
            return (
              <FloorMapPod
                key={pod.id}
                pod={pod}
                x={pos.x}
                y={pos.y}
                editMode={editMode}
                isDragging={draggingId === pod.id}
                isSelected={selectedId === pod.id}
                scaleMarkers={scaleMarkers}
                footprintWPct={footprintWPct}
                footprintHPct={footprintHPct}
                onDragStart={() => handleDragStart(pod.id)}
                onClick={() => {
                  if (editMode) {
                    setSelectedId(pod.id);
                  } else {
                    onPodClick(pod);
                  }
                }}
              />
            );
          })}
        </div>
      </div>

      {editMode && (
        <p className="text-xs text-muted-foreground text-center">
          Drag stations to reposition, or click one and use arrow keys to nudge (hold Shift for larger steps).
          Toggle <span className="font-medium">Snap</span> for free placement. Click "Lock Positions" when done.
        </p>
      )}
    </div>
  );
}
