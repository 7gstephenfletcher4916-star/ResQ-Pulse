import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Upload, Video, X } from 'lucide-react';
import type {
  LayerVisibility,
  ScenarioDataset,
  ScenarioId,
  SelectedTarget,
  SeverityLevel,
} from '../types/disaster';
import { validateUploadedImageFile } from '../engine/validation';

interface DroneVisionCanvasProps {
  sector: ScenarioDataset;
  activeScenarioId: ScenarioId;
  layers: LayerVisibility;
  selectedTarget: SelectedTarget;
  onSelectTarget: (target: SelectedTarget) => void;
  onScenarioChange: (scenario: ScenarioId) => void;
}

const SEVERITY_FILL: Record<SeverityLevel, string> = {
  Critical: 'rgba(239, 68, 68, 0.28)',
  High: 'rgba(245, 158, 11, 0.24)',
  Moderate: 'rgba(56, 189, 248, 0.20)',
  Low: 'rgba(34, 197, 94, 0.16)',
};

const SEVERITY_STROKE: Record<SeverityLevel, string> = {
  Critical: '#F87171',
  High: '#FBBF24',
  Moderate: '#38BDF8',
  Low: '#4ADE80',
};

/**
 * Self-contained HTML5 Canvas UAV & Satellite Vision Processing Engine.
 * Renders procedural aerial flood surveillance scenes or a validated uploaded
 * image frame with real-time AI bounding boxes and animated flow vectors.
 */
export const DroneVisionCanvas: React.FC<DroneVisionCanvasProps> = ({
  sector,
  activeScenarioId,
  layers,
  selectedTarget,
  onSelectTarget,
  onScenarioChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadedImgRef = useRef<HTMLImageElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [customImageName, setCustomImageName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Store reactive props in a ref so the requestAnimationFrame loop runs without remounting.
  const stateRef = useRef({
    sector,
    activeScenarioId,
    layers,
    selectedTarget,
    isPlaying,
  });

  useEffect(() => {
    stateRef.current = {
      sector,
      activeScenarioId,
      layers,
      selectedTarget,
      isPlaying,
    };
  }, [sector, activeScenarioId, layers, selectedTarget, isPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let simTime = 0;
    let lastTimestamp = performance.now();
    let lastDrawTime = 0;
    const FRAME_INTERVAL_MS = 42; // ~24 fps smooth telemetry cadence, low CPU/battery load

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      if (document.hidden) return;
      if (lastDrawTime !== 0 && now - lastDrawTime < FRAME_INTERVAL_MS) return;

      const dt = Math.min(0.08, (now - lastTimestamp) / 1000);
      lastTimestamp = now;
      lastDrawTime = now;

      const {
        sector: curSector,
        activeScenarioId: curScenario,
        layers: curLayers,
        selectedTarget: curSelected,
        isPlaying: playing,
      } = stateRef.current;

      if (playing && !prefersReducedMotion) {
        simTime += dt;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(200, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Subtle UAV nadir gimbal drift when simulating live optical surveillance.
      const driftX = playing && !prefersReducedMotion ? Math.sin(simTime * 0.7) * 1.8 : 0;
      const driftY = playing && !prefersReducedMotion ? Math.cos(simTime * 0.55) * 1.2 : 0;

      // =========================================================================
      // ARCHITECTURAL INTEGRATION HOOK — LIVE UAV / SATELLITE INGEST
      // 1. Live RTSP/WebRTC UAV Feed:
      //    Replace drawProceduralAerialScene() with:
      //    if (liveWebRtcVideoEl?.readyState >= 2) ctx.drawImage(liveWebRtcVideoEl, 0, 0, width, height);
      // 2. Satellite Raster Tiles (COG / XYZ / WMTS):
      //    Composite georeferenced satellite orthomosaic tiles into an offscreen buffer
      //    matching curSector.bounds before overlaying AI detections below.
      // =========================================================================
      if (curScenario === 'custom-frame' && uploadedImgRef.current) {
        drawCustomUploadedFrame(ctx, uploadedImgRef.current, width, height);
      } else {
        drawProceduralAerialScene(ctx, curSector, width, height, simTime, driftX, driftY);
      }

      // Layer 3: Floodwater polygons & animated directional flow arrows
      if (curLayers.floodwater) {
        drawFloodOverlayAndVectors(ctx, curSector, width, height, simTime, driftX, driftY);
      }

      // Layer 2: Property / Structures bounding boxes (cyan/blue)
      if (curLayers.properties) {
        drawPropertyDetections(ctx, curSector, width, height, curSelected, driftX, driftY);
      }

      // Layer 1: Humans bounding boxes (red/amber)
      if (curLayers.humans) {
        drawHumanDetections(ctx, curSector, width, height, curSelected, simTime, driftX, driftY);
      }

      // Crisp UAV optical reticle, scale indicator & selected target GPS HUD bar
      drawOpticalHudOverlay(ctx, curSector, curSelected, width, height, simTime, curScenario === 'custom-frame');

      ctx.restore();
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    // Prioritize human boxes first when clicked
    if (layers.humans) {
      for (const h of sector.humans) {
        const b = h.frameBox;
        if (nx >= b.x - 0.02 && nx <= b.x + b.w + 0.02 && ny >= b.y - 0.02 && ny <= b.y + b.h + 0.02) {
          onSelectTarget({ kind: 'human', id: h.id });
          return;
        }
      }
    }

    if (layers.properties) {
      for (const p of sector.properties) {
        const b = p.frameBox;
        if (nx >= b.x - 0.02 && nx <= b.x + b.w + 0.02 && ny >= b.y - 0.02 && ny <= b.y + b.h + 0.02) {
          onSelectTarget({ kind: 'property', id: p.id });
          return;
        }
      }
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateUploadedImageFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });

    if (!validation.valid) {
      setUploadError(validation.error ?? 'Invalid aerial image file.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        uploadedImgRef.current = img;
        setCustomImageName(validation.safeName ?? 'custom_frame.png');
        setUploadError(null);
        onScenarioChange('custom-frame');
      };
      img.onerror = () => {
        setUploadError('Unable to decode image frame. Upload a valid PNG, JPEG, or WebP file.');
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const clearCustomFrame = () => {
    uploadedImgRef.current = null;
    setCustomImageName(null);
    setUploadError(null);
    onScenarioChange('sector-a');
  };

  const activeLayerKey = [
    layers.humans ? 'humans' : '',
    layers.properties ? 'properties' : '',
    layers.floodwater ? 'floodwater' : '',
  ]
    .filter(Boolean)
    .join(',');

  return (
    <section
      aria-label="Live Drone Video and Satellite Imagery Processing Feed"
      className="flex flex-col bg-[#0C121D] border border-slate-800 rounded-lg overflow-hidden"
    >
      {/* Compact single-row feed control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 bg-[#0A0F19]">
        <div className="flex items-center gap-2 min-w-0">
          <Video className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
            Live UAV / Satellite Feed
          </h2>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div
            role="group"
            aria-label="Surveillance sector switcher"
            className="flex items-center bg-[#070B12] border border-slate-800 rounded-md p-0.5"
          >
            <button
              type="button"
              onClick={() => onScenarioChange('sector-a')}
              aria-pressed={activeScenarioId === 'sector-a'}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                activeScenarioId === 'sector-a'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Sector A
            </button>
            <button
              type="button"
              onClick={() => onScenarioChange('sector-b')}
              aria-pressed={activeScenarioId === 'sector-b'}
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                activeScenarioId === 'sector-b'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Sector B
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileSelected}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            id="uav-custom-frame-input"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload custom aerial image frame"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[32px]"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Upload Frame</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause aerial feed simulation' : 'Play aerial feed simulation'}
            aria-pressed={!isPlaying}
            className="inline-flex items-center justify-center w-8 h-8 text-slate-200 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md transition-colors shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-rose-200 bg-rose-950/60 border-b border-rose-800/70"
        >
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            aria-label="Dismiss upload error"
            className="text-rose-200 hover:text-white p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeScenarioId === 'custom-frame' && customImageName && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-cyan-200 bg-cyan-950/40 border-b border-cyan-800/60">
          <span className="truncate font-mono">
            Custom Frame Active: {customImageName} · AI Detection Overlay Running
          </span>
          <button
            type="button"
            onClick={clearCustomFrame}
            className="text-xs text-cyan-300 hover:text-white underline whitespace-nowrap shrink-0"
          >
            Return to Live Feed
          </button>
        </div>
      )}

      {/* HTML5 Canvas Viewport */}
      <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] lg:aspect-[16/10] bg-[#060910]">
        <canvas
          ref={canvasRef}
          data-testid="drone-canvas"
          data-layers={activeLayerKey}
          data-scenario={activeScenarioId}
          data-selected={`${selectedTarget.kind}:${selectedTarget.id}`}
          onClick={handleCanvasClick}
          role="img"
          aria-label={`Live aerial flood surveillance feed for ${sector.name}. Active detection layers: ${activeLayerKey || 'none'}. Click any bounding box to focus target.`}
          className="w-full h-full block cursor-crosshair"
        />
      </div>

      {/* Bottom unboxed feed metadata */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-xs text-slate-400 border-t border-slate-800 bg-[#0A0F19]">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span className="text-slate-200 font-medium">{sector.shortName}</span>
          <span aria-hidden="true">·</span>
          <span>GSD {sector.uavTelemetry.gsdCmPx} cm/px</span>
          <span aria-hidden="true">·</span>
          <span>GNSS {sector.uavTelemetry.gnssSatellites} Sats / {sector.uavTelemetry.gcpCount} GCPs</span>
        </div>
        <div className="font-mono text-slate-400">
          Click any detection box to lock route &amp; triage
        </div>
      </div>
    </section>
  );
};

function drawCustomUploadedFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number
) {
  const imgRatio = img.width / Math.max(1, img.height);
  const canvasRatio = width / Math.max(1, height);
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > canvasRatio) {
    drawW = height * imgRatio;
    offsetX = (width - drawW) / 2;
  } else {
    drawH = width / imgRatio;
    offsetY = (height - drawH) / 2;
  }

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  // Subtle tactical contrast darkening scrim so bright bounding boxes stay WCAG-legible
  ctx.fillStyle = 'rgba(7, 11, 18, 0.25)';
  ctx.fillRect(0, 0, width, height);
}

function drawProceduralAerialScene(
  ctx: CanvasRenderingContext2D,
  sector: ScenarioDataset,
  width: number,
  height: number,
  simTime: number,
  driftX: number,
  driftY: number
) {
  // Base dark earth / wet urban ground plane
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  if (sector.id === 'sector-a') {
    bgGrad.addColorStop(0, '#142023');
    bgGrad.addColorStop(0.5, '#111B24');
    bgGrad.addColorStop(1, '#0F1821');
  } else {
    bgGrad.addColorStop(0, '#171E22');
    bgGrad.addColorStop(0.5, '#131A22');
    bgGrad.addColorStop(1, '#0D141C');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle satellite orthophoto ground parcels / vegetation patches
  ctx.save();
  ctx.translate(driftX, driftY);

  const parcelSeeds = [
    [0.08, 0.08, 0.14, 0.1, '#192922'],
    [0.52, 0.06, 0.16, 0.12, '#1A2B24'],
    [0.78, 0.1, 0.14, 0.12, '#172522'],
    [0.12, 0.68, 0.16, 0.16, '#182428'],
    [0.82, 0.82, 0.14, 0.12, '#1B2825'],
  ] as const;

  for (const [px, py, pw, ph, col] of parcelSeeds) {
    ctx.fillStyle = col;
    ctx.fillRect(px * width, py * height, pw * width, ph * height);
  }

  // Draw urban street blocks / roads
  for (const road of sector.roads) {
    ctx.beginPath();
    road.pointsNorm.forEach((pt, idx) => {
      const rx = pt.x * width;
      const ry = pt.y * height;
      if (idx === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    });
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = road.kind === 'bridge' ? 14 : road.kind === 'arterial' ? 9 : 6;
    ctx.strokeStyle = road.passable ? '#2B3748' : '#1E2C3E';
    ctx.stroke();

    // Center road lane dash
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = road.passable ? 'rgba(203, 213, 225, 0.45)' : 'rgba(148, 163, 184, 0.25)';
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw swollen river channel with animated murky flood current streaks
  const river = sector.river;
  ctx.beginPath();
  river.pointsNorm.forEach((pt, idx) => {
    const rx = pt.x * width;
    const ry = pt.y * height;
    if (idx === 0) ctx.moveTo(rx, ry);
    else ctx.lineTo(rx, ry);
  });
  ctx.lineWidth = river.widthNorm * Math.min(width, height) * 1.45;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#102C3D';
  ctx.stroke();

  ctx.lineWidth = river.widthNorm * Math.min(width, height) * 0.95;
  ctx.strokeStyle = '#163D54';
  ctx.stroke();

  // Animated water current filaments along river channel
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
  ctx.setLineDash([12, 18]);
  ctx.lineDashOffset = -simTime * 36;
  ctx.stroke();
  ctx.setLineDash([]);

  // Sector B bridge breach visual gap over river
  if (sector.id === 'sector-b') {
    ctx.fillStyle = '#0D2636';
    ctx.fillRect(width * 0.36, height * 0.42, width * 0.06, height * 0.08);
    // Whitewater turbulence around bridge pier
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const rippleY = ((simTime * 28 + i * 16) % 52) + height * 0.44;
      ctx.beginPath();
      ctx.arc(width * 0.47, rippleY, 8 + i * 3, 0, Math.PI);
      ctx.stroke();
    }
  }

  // Draw rooftop silhouettes for properties so aerial imagery looks grounded
  for (const prop of sector.properties) {
    const bx = prop.frameBox.x * width + 6;
    const by = prop.frameBox.y * height + 6;
    const bw = Math.max(22, prop.frameBox.w * width - 12);
    const bh = Math.max(18, prop.frameBox.h * height - 12);

    // Shadow cast on floodwater
    ctx.fillStyle = 'rgba(4, 8, 15, 0.55)';
    ctx.fillRect(bx + 4, by + 4, bw, bh);

    // Roof surface
    ctx.fillStyle =
      prop.structureType.includes('Clinic')
        ? '#334155'
        : prop.structureType.includes('Substation')
        ? '#293548'
        : '#3B4252';
    ctx.fillRect(bx, by, bw, bh);

    // Roof ridge detail
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.beginPath();
    ctx.moveTo(bx, by + bh / 2);
    ctx.lineTo(bx + bw, by + bh / 2);
    ctx.stroke();
  }

  // Draw subtle heat/optical silhouettes for stranded human clusters
  for (const human of sector.humans) {
    const cx = (human.frameBox.x + human.frameBox.w / 2) * width;
    const cy = (human.frameBox.y + human.frameBox.h / 2) * height;
    const count = Math.min(human.headcount, 5);
    for (let i = 0; i < count; i++) {
      const ox = (i - (count - 1) / 2) * 5;
      const oy = (i % 2 === 0 ? -1 : 1) * 2.5;
      ctx.fillStyle = 'rgba(254, 215, 170, 0.9)';
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawFloodOverlayAndVectors(
  ctx: CanvasRenderingContext2D,
  sector: ScenarioDataset,
  width: number,
  height: number,
  simTime: number,
  driftX: number,
  driftY: number
) {
  ctx.save();
  ctx.translate(driftX, driftY);

  // Semi-transparent flood hazard polygons
  for (const zone of sector.floodZones) {
    ctx.beginPath();
    zone.polygonNorm.forEach((pt, idx) => {
      const px = pt.x * width;
      const py = pt.y * height;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = SEVERITY_FILL[zone.severity];
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = SEVERITY_STROKE[zone.severity];
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Animated directional flow arrows with velocity & depth labels
  for (const fv of sector.flowVectors) {
    const rad = ((fv.bearingDeg - 90) * Math.PI) / 180;
    const baseX = fv.nx * width;
    const baseY = fv.ny * height;
    const cycle = (simTime * (0.45 + fv.velocityMs * 0.12)) % 1;
    const travel = (cycle - 0.5) * 18;
    const len = 18 + fv.velocityMs * 5;

    const sx = baseX + Math.cos(rad) * travel - Math.cos(rad) * (len * 0.5);
    const sy = baseY + Math.sin(rad) * travel - Math.sin(rad) * (len * 0.5);
    const ex = sx + Math.cos(rad) * len;
    const ey = sy + Math.sin(rad) * len;

    const stroke = SEVERITY_STROKE[fv.severity];
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Arrowhead
    const headLen = 7;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(
      ex - headLen * Math.cos(rad - Math.PI / 6),
      ey - headLen * Math.sin(rad - Math.PI / 6)
    );
    ctx.lineTo(
      ex - headLen * Math.cos(rad + Math.PI / 6),
      ey - headLen * Math.sin(rad + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();

    // Compact flow velocity/depth badge with dark contrast scrim
    const tag = `${fv.velocityMs.toFixed(1)}m/s · ${fv.depthM.toFixed(1)}m`;
    ctx.font = '600 10px "JetBrains Mono", monospace';
    const textW = ctx.measureText(tag).width;
    ctx.fillStyle = 'rgba(7, 11, 18, 0.82)';
    ctx.fillRect(baseX - textW / 2 - 4, baseY + 11, textW + 8, 15);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(tag, baseX - textW / 2, baseY + 22);
  }

  ctx.restore();
}

function drawPropertyDetections(
  ctx: CanvasRenderingContext2D,
  sector: ScenarioDataset,
  width: number,
  height: number,
  selectedTarget: SelectedTarget,
  driftX: number,
  driftY: number
) {
  ctx.save();
  ctx.translate(driftX, driftY);

  for (const prop of sector.properties) {
    const isSelected = selectedTarget.kind === 'property' && selectedTarget.id === prop.id;
    const x = prop.frameBox.x * width;
    const y = prop.frameBox.y * height;
    const w = prop.frameBox.w * width;
    const h = prop.frameBox.h * height;

    ctx.strokeStyle = isSelected ? '#67E8F9' : '#22D3EE';
    ctx.lineWidth = isSelected ? 2.6 : 1.5;
    ctx.strokeRect(x, y, w, h);

    if (isSelected) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.fillRect(x, y, w, h);
    }

    const shortExposure =
      prop.exposureLevel === 'Critical'
        ? 'Crit'
        : prop.exposureLevel === 'Moderate'
        ? 'Mod'
        : prop.exposureLevel;
    const label = `${prop.assetId} · ${shortExposure}`;
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    const tw = ctx.measureText(label).width;
    const boxW = tw + 8;
    const lx = Math.max(6, Math.min(width - boxW - 6, x));
    const ly = Math.min(height - 44, y + h + 3);
    ctx.fillStyle = 'rgba(7, 11, 18, 0.90)';
    ctx.fillRect(lx, ly, boxW, 14);
    ctx.strokeStyle = '#22D3EE';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(lx, ly, boxW, 14);
    ctx.fillStyle = '#A5F3FC';
    ctx.fillText(label, lx + 4, ly + 10.5);
  }

  ctx.restore();
}

function drawHumanDetections(
  ctx: CanvasRenderingContext2D,
  sector: ScenarioDataset,
  width: number,
  height: number,
  selectedTarget: SelectedTarget,
  simTime: number,
  driftX: number,
  driftY: number
) {
  ctx.save();
  ctx.translate(driftX, driftY);

  for (const h of sector.humans) {
    const isSelected = selectedTarget.kind === 'human' && selectedTarget.id === h.id;
    const x = h.frameBox.x * width;
    const y = h.frameBox.y * height;
    const w = h.frameBox.w * width;
    const hPx = h.frameBox.h * height;

    const stroke = h.severity === 'Critical' ? '#F87171' : '#FBBF24';

    // Pulsing selection target ring
    if (isSelected) {
      const pulse = 1 + Math.sin(simTime * 4) * 0.14;
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.78)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w / 2, y + hPx / 2, Math.max(w, hPx) * 0.7 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crisp bounding box
    ctx.strokeStyle = stroke;
    ctx.lineWidth = isSelected ? 2.6 : 1.8;
    ctx.strokeRect(x, y, w, hPx);

    // High-contrast clamped label bar above box (never clips outside canvas edge)
    const tag = `${h.id} · ${h.confidence}% · ${h.headcount}p`;
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    const tw = ctx.measureText(tag).width;
    const boxW = tw + 8;
    const lx = Math.max(6, Math.min(width - boxW - 6, x));
    const ly = Math.max(34, y - 17);

    ctx.fillStyle = 'rgba(7, 11, 18, 0.94)';
    ctx.fillRect(lx, ly, boxW, 15);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.strokeRect(lx, ly, boxW, 15);
    ctx.fillStyle = h.severity === 'Critical' ? '#FECACA' : '#FDE68A';
    ctx.fillText(tag, lx + 4, ly + 11);
  }

  ctx.restore();
}

function drawOpticalHudOverlay(
  ctx: CanvasRenderingContext2D,
  sector: ScenarioDataset,
  selectedTarget: SelectedTarget,
  width: number,
  height: number,
  simTime: number,
  isCustomFrame: boolean
) {
  // Subtle nadir crosshair in viewport center
  const cx = width / 2;
  const cy = height / 2;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy);
  ctx.lineTo(cx + 12, cy);
  ctx.moveTo(cx, cy - 12);
  ctx.lineTo(cx, cy + 12);
  ctx.stroke();

  // Top-left optical telemetry strip
  const mins = Math.floor(simTime / 60)
    .toString()
    .padStart(2, '0');
  const secs = Math.floor(simTime % 60)
    .toString()
    .padStart(2, '0');
  const hudText = isCustomFrame
    ? `FRAME ANALYSIS · ${sector.uavTelemetry.gcpCount} GCP LOCK`
    : `EO/IR NADIR · T+${mins}:${secs} · ${sector.uavTelemetry.altitudeM}m AGL`;

  ctx.font = '600 10px "JetBrains Mono", monospace';
  const tw = ctx.measureText(hudText).width;
  ctx.fillStyle = 'rgba(7, 11, 18, 0.85)';
  ctx.fillRect(10, 10, tw + 14, 19);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(hudText, 17, 22.5);

  // Bottom-left locked target GPS & accuracy HUD bar (prevents mid-frame text collisions)
  const targetHuman =
    selectedTarget.kind === 'human'
      ? sector.humans.find((h) => h.id === selectedTarget.id)
      : undefined;
  const targetProp =
    selectedTarget.kind === 'property'
      ? sector.properties.find((p) => p.id === selectedTarget.id)
      : undefined;

  const lockText = targetHuman
    ? `LOCK ${targetHuman.id} · ${targetHuman.coord.lat.toFixed(4)}°, ${targetHuman.coord.lon.toFixed(4)}° · ±${targetHuman.positionalErrorM.toFixed(1)}m · ${targetHuman.headcount} pax`
    : targetProp
    ? `LOCK ${targetProp.assetId} · ${targetProp.coord.lat.toFixed(4)}°, ${targetProp.coord.lon.toFixed(4)}° · ±${targetProp.positionalErrorM.toFixed(1)}m · ${targetProp.waterDepthM.toFixed(1)}m`
    : '';

  if (lockText) {
    const lw = Math.min(width - 66, ctx.measureText(lockText).width + 14);
    ctx.fillStyle = 'rgba(7, 11, 18, 0.90)';
    ctx.fillRect(10, height - 29, lw, 20);
    ctx.strokeStyle = targetHuman ? '#F87171' : '#22D3EE';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(10, height - 29, lw, 20);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(lockText, 17, height - 15.5, lw - 12);
  }

  // Bottom-right North arrow
  const nx = width - 24;
  const ny = height - 20;
  ctx.fillStyle = 'rgba(7, 11, 18, 0.84)';
  ctx.beginPath();
  ctx.arc(nx, ny, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillText('N', nx - 3.5, ny + 3.5);
}
