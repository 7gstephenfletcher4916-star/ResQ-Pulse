import React, { useEffect, useMemo, useState } from 'react';
import { Crosshair, Layers, LocateFixed, Minus, Plus, RotateCcw } from 'lucide-react';
import type {
  AdjacentPropertyDistance,
  LayerVisibility,
  MapLayerMode,
  RescueRoute,
  ScenarioDataset,
  SelectedTarget,
  SeverityLevel,
} from '../types/disaster';
import { formatDistance, geoToNorm } from '../engine/geospatial';

interface TacticalMapProps {
  sector: ScenarioDataset;
  mapLayerMode: MapLayerMode;
  onMapLayerModeChange: (mode: MapLayerMode) => void;
  layers: LayerVisibility;
  selectedTarget: SelectedTarget;
  onSelectTarget: (target: SelectedTarget) => void;
  activeRoute: RescueRoute;
  adjacentProperties: AdjacentPropertyDistance[];
}

const VIEW_W = 800;
const VIEW_H = 520;

const ZONE_STYLE: Record<SeverityLevel, { fill: string; stroke: string }> = {
  Critical: { fill: 'rgba(239, 68, 68, 0.30)', stroke: '#F87171' },
  High: { fill: 'rgba(245, 158, 11, 0.24)', stroke: '#FBBF24' },
  Moderate: { fill: 'rgba(56, 189, 248, 0.20)', stroke: '#38BDF8' },
  Low: { fill: 'rgba(34, 197, 94, 0.16)', stroke: '#4ADE80' },
};

/**
 * Crisp vector/SVG interactive geospatial tactical map.
 * Works 100% offline/online with zero external tile failures and supports
 * Tactical Street & GIS vs. Satellite & Flood Overlay modes, pan/zoom,
 * live coordinates, safe rescue routing, and spatial distance readouts.
 */
export const TacticalMap: React.FC<TacticalMapProps> = ({
  sector,
  mapLayerMode,
  onMapLayerModeChange,
  layers,
  selectedTarget,
  onSelectTarget,
  activeRoute,
  adjacentProperties,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cursorCoord, setCursorCoord] = useState(activeRoute.targetCoord);

  // Smoothly center selected target when user switches target while zoomed in.
  const selectedNorm = useMemo(() => {
    if (selectedTarget.kind === 'human') {
      const h = sector.humans.find((item) => item.id === selectedTarget.id) ?? sector.humans[0];
      return geoToNorm(h.coord, sector.bounds);
    }
    const p = sector.properties.find((item) => item.id === selectedTarget.id) ?? sector.properties[0];
    return geoToNorm(p.coord, sector.bounds);
  }, [sector, selectedTarget]);

  useEffect(() => {
    setCursorCoord(activeRoute.targetCoord);
    if (zoom > 1.05) {
      const targetPxX = selectedNorm.x * VIEW_W;
      const targetPxY = selectedNorm.y * VIEW_H;
      setPan({
        x: Math.max(-220, Math.min(220, (VIEW_W / 2 - targetPxX) * 0.65)),
        y: Math.max(-160, Math.min(160, (VIEW_H / 2 - targetPxY) * 0.65)),
      });
    }
  }, [selectedNorm, activeRoute.targetCoord, zoom]);

  const handleCenterOnSelected = () => {
    const nextZoom = Math.max(zoom, 1.45);
    setZoom(nextZoom);
    const targetPxX = selectedNorm.x * VIEW_W;
    const targetPxY = selectedNorm.y * VIEW_H;
    setPan({
      x: Math.max(-240, Math.min(240, (VIEW_W / 2 - targetPxX) * 0.85)),
      y: Math.max(-180, Math.min(180, (VIEW_H / 2 - targetPxY) * 0.85)),
    });
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const lat = sector.bounds.north - ny * (sector.bounds.north - sector.bounds.south);
    const lon = sector.bounds.west + nx * (sector.bounds.east - sector.bounds.west);
    setCursorCoord({ lat, lon });
  };

  const routePathD = useMemo(() => {
    return activeRoute.waypointsNorm
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${(pt.x * VIEW_W).toFixed(1)} ${(pt.y * VIEW_H).toFixed(1)}`)
      .join(' ');
  }, [activeRoute]);

  const riverPathD = useMemo(() => {
    return sector.river.pointsNorm
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${(pt.x * VIEW_W).toFixed(1)} ${(pt.y * VIEW_H).toFixed(1)}`)
      .join(' ');
  }, [sector]);

  const activeLayerKey = [
    layers.humans ? 'humans' : '',
    layers.properties ? 'properties' : '',
    layers.floodwater ? 'floodwater' : '',
  ]
    .filter(Boolean)
    .join(',');

  const nearestNeighbor = adjacentProperties[0];

  return (
    <section
      aria-label="Interactive Geospatial Tactical Flood Map"
      className="flex flex-col bg-[#0C121D] border border-slate-800 rounded-lg overflow-hidden"
    >
      {/* Compact single-row Map Header & Layer Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 bg-[#0A0F19]">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
            Geospatial Tactical Map
          </h2>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div
            role="group"
            aria-label="Map base layer switcher"
            className="flex items-center bg-[#070B12] border border-slate-800 rounded-md p-0.5"
          >
            <button
              type="button"
              onClick={() => onMapLayerModeChange('tactical')}
              aria-pressed={mapLayerMode === 'tactical'}
              aria-label="Tactical Street and GIS Map"
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                mapLayerMode === 'tactical'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Tactical GIS
            </button>
            <button
              type="button"
              onClick={() => onMapLayerModeChange('satellite')}
              aria-pressed={mapLayerMode === 'satellite'}
              aria-label="Satellite and Flood Overlay"
              className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                mapLayerMode === 'satellite'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Satellite Overlay
            </button>
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="Map zoom controls">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in map"
              className="inline-flex items-center justify-center w-8 h-8 text-slate-200 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out map"
              className="inline-flex items-center justify-center w-8 h-8 text-slate-200 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleCenterOnSelected}
              aria-label="Center map on selected target"
              className="inline-flex items-center justify-center w-8 h-8 text-cyan-300 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md"
            >
              <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset map zoom and pan"
              className="inline-flex items-center justify-center w-8 h-8 text-slate-300 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive SVG Map Surface */}
      <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] lg:aspect-[16/10] bg-[#080E18] overflow-hidden">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          data-testid="tactical-map"
          data-mode={mapLayerMode}
          data-layers={activeLayerKey}
          data-route-target={activeRoute.targetId}
          onMouseMove={handleSvgMouseMove}
          role="img"
          aria-label={`Interactive ${mapLayerMode} geospatial map of ${sector.name}. Active safe rescue route from ${activeRoute.unit.callsign} to ${activeRoute.targetId}, distance ${formatDistance(activeRoute.routeDistanceM)}.`}
          className="w-full h-full block select-none cursor-crosshair"
        >
          <defs>
            <pattern id="gis-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke={mapLayerMode === 'tactical' ? 'rgba(51, 65, 85, 0.42)' : 'rgba(148, 163, 184, 0.16)'}
                strokeWidth="0.75"
              />
            </pattern>
            <linearGradient id="sat-terrain" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#12211D" />
              <stop offset="50%" stopColor="#0E1B24" />
              <stop offset="100%" stopColor="#14231F" />
            </linearGradient>
            <marker
              id="flow-arrow-critical"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#F87171" />
            </marker>
            <marker
              id="flow-arrow-high"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#FBBF24" />
            </marker>
            <marker
              id="flow-arrow-moderate"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38BDF8" />
            </marker>
          </defs>

          <g
            transform={`translate(${VIEW_W / 2 + pan.x}, ${VIEW_H / 2 + pan.y}) scale(${zoom}) translate(${-VIEW_W / 2}, ${-VIEW_H / 2})`}
          >
            {/* Base layer: Tactical GIS vs. Satellite Terrain */}
            <rect
              x="0"
              y="0"
              width={VIEW_W}
              height={VIEW_H}
              fill={mapLayerMode === 'tactical' ? '#0A111D' : 'url(#sat-terrain)'}
            />

            {mapLayerMode === 'satellite' && (
              <g opacity="0.65">
                <ellipse cx="140" cy="110" rx="130" ry="70" fill="#183026" />
                <ellipse cx="640" cy="100" rx="150" ry="85" fill="#192D24" />
                <ellipse cx="660" cy="410" rx="140" ry="90" fill="#172A23" />
                <ellipse cx="150" cy="430" rx="135" ry="75" fill="#142622" />
                {/* Elevation hillshade contours */}
                <path
                  d="M 20 90 Q 260 40 520 120 T 790 95"
                  fill="none"
                  stroke="rgba(148,163,184,0.18)"
                  strokeWidth="1.2"
                />
                <path
                  d="M 10 420 Q 280 370 540 450 T 790 410"
                  fill="none"
                  stroke="rgba(148,163,184,0.18)"
                  strokeWidth="1.2"
                />
              </g>
            )}

            <rect x="0" y="0" width={VIEW_W} height={VIEW_H} fill="url(#gis-grid)" />

            {/* River channel */}
            <path
              d={riverPathD}
              fill="none"
              stroke={mapLayerMode === 'tactical' ? '#122E44' : '#0E334B'}
              strokeWidth={sector.river.widthNorm * VIEW_H * 1.3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={riverPathD}
              fill="none"
              stroke="rgba(56, 189, 248, 0.22)"
              strokeWidth="2"
              strokeDasharray="10 10"
            />

            {/* Road network */}
            {sector.roads.map((road) => {
              const d = road.pointsNorm
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * VIEW_W} ${p.y * VIEW_H}`)
                .join(' ');
              const mid = road.pointsNorm[Math.floor(road.pointsNorm.length / 2)];
              return (
                <g key={road.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={road.passable ? '#475569' : '#7F1D1D'}
                    strokeWidth={road.kind === 'bridge' ? 8 : 5}
                    strokeLinecap="round"
                    strokeDasharray={road.passable ? undefined : '8 6'}
                  />
                  <text
                    x={mid.x * VIEW_W + 6}
                    y={mid.y * VIEW_H - 8}
                    fill={road.passable ? '#94A3B8' : '#FCA5A5'}
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {road.name}
                  </text>
                </g>
              );
            })}

            {/* Layer 3: Floodwater polygons & directional flow vectors */}
            {layers.floodwater && (
              <g data-testid="map-layer-floodwater">
                {sector.floodZones.map((zone) => {
                  const pts = zone.polygonNorm
                    .map((p) => `${(p.x * VIEW_W).toFixed(1)},${(p.y * VIEW_H).toFixed(1)}`)
                    .join(' ');
                  const style = ZONE_STYLE[zone.severity];
                  const cx =
                    (zone.polygonNorm.reduce((acc, p) => acc + p.x, 0) / zone.polygonNorm.length) *
                    VIEW_W;
                  const cy =
                    (zone.polygonNorm.reduce((acc, p) => acc + p.y, 0) / zone.polygonNorm.length) *
                    VIEW_H;
                  return (
                    <g key={zone.id}>
                      <polygon
                        points={pts}
                        fill={style.fill}
                        stroke={style.stroke}
                        strokeWidth="1.5"
                        strokeDasharray="6 4"
                      />
                      <text
                        x={cx}
                        y={cy - 12}
                        textAnchor="middle"
                        fill={style.stroke}
                        fontSize="10"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {zone.severity.toUpperCase()} · {zone.meanDepthM.toFixed(1)}m
                      </text>
                    </g>
                  );
                })}

                {sector.flowVectors.map((fv) => {
                  const rad = ((fv.bearingDeg - 90) * Math.PI) / 180;
                  const x1 = fv.nx * VIEW_W - Math.cos(rad) * 14;
                  const y1 = fv.ny * VIEW_H - Math.sin(rad) * 14;
                  const x2 = fv.nx * VIEW_W + Math.cos(rad) * 16;
                  const y2 = fv.ny * VIEW_H + Math.sin(rad) * 16;
                  const markerId =
                    fv.severity === 'Critical'
                      ? 'url(#flow-arrow-critical)'
                      : fv.severity === 'High'
                      ? 'url(#flow-arrow-high)'
                      : 'url(#flow-arrow-moderate)';
                  const stroke = ZONE_STYLE[fv.severity].stroke;
                  return (
                    <g key={fv.id}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={stroke}
                        strokeWidth="2.2"
                        markerEnd={markerId}
                      />
                      <text
                        x={fv.nx * VIEW_W}
                        y={fv.ny * VIEW_H + 22}
                        textAnchor="middle"
                        fill="#E2E8F0"
                        fontSize="9.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {fv.velocityMs.toFixed(1)} m/s
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Spatial distance measurement lines to top 2 adjacent properties */}
            {layers.properties &&
              adjacentProperties.slice(0, 2).map((adj) => {
                const pNorm = geoToNorm(adj.property.coord, sector.bounds);
                const x1 = selectedNorm.x * VIEW_W;
                const y1 = selectedNorm.y * VIEW_H;
                const x2 = pNorm.x * VIEW_W;
                const y2 = pNorm.y * VIEW_H;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                return (
                  <g key={`dist-${adj.property.id}`} pointerEvents="none">
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#38BDF8"
                      strokeWidth="1.25"
                      strokeDasharray="3 3"
                      opacity="0.75"
                    />
                    <rect
                      x={mx - 22}
                      y={my - 8}
                      width="44"
                      height="15"
                      rx="3"
                      fill="#070B12"
                      stroke="#38BDF8"
                      strokeWidth="0.75"
                    />
                    <text
                      x={mx}
                      y={my + 2.5}
                      textAnchor="middle"
                      fill="#BAE6FD"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatDistance(adj.distanceM)}
                    </text>
                  </g>
                );
              })}

            {/* Highlighted Safe Rescue Path */}
            <g data-testid="map-rescue-route">
              <path
                d={routePathD}
                fill="none"
                stroke="rgba(16, 185, 129, 0.35)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={routePathD}
                fill="none"
                stroke="#34D399"
                strokeWidth="3"
                strokeDasharray="10 6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {activeRoute.waypointsNorm.length >= 2 && (() => {
                const midPt =
                  activeRoute.waypointsNorm[Math.floor(activeRoute.waypointsNorm.length / 2)];
                const mx = midPt.x * VIEW_W;
                const my = midPt.y * VIEW_H;
                return (
                  <g pointerEvents="none">
                    <rect
                      x={mx - 62}
                      y={my - 26}
                      width="124"
                      height="18"
                      rx="3"
                      fill="#06281E"
                      stroke="#34D399"
                      strokeWidth="1"
                    />
                    <text
                      x={mx}
                      y={my - 14}
                      textAnchor="middle"
                      fill="#A7F3D0"
                      fontSize="9.5"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      SAFE ROUTE · {formatDistance(activeRoute.routeDistanceM)}
                    </text>
                  </g>
                );
              })()}
            </g>

            {/* Rescue Boats / Staging Points */}
            {sector.rescueUnits.map((unit) => {
              const uNorm = geoToNorm(unit.coord, sector.bounds);
              const ux = uNorm.x * VIEW_W;
              const uy = uNorm.y * VIEW_H;
              const isAssigned = unit.id === activeRoute.unit.id;
              return (
                <g key={unit.id}>
                  <polygon
                    points={`${ux},${uy - 10} ${ux + 10},${uy} ${ux},${uy + 10} ${ux - 10},${uy}`}
                    fill={isAssigned ? '#10B981' : '#065F46'}
                    stroke="#A7F3D0"
                    strokeWidth={isAssigned ? 2.2 : 1.2}
                  />
                  <rect
                    x={ux - 54}
                    y={uy + 13}
                    width="108"
                    height="15"
                    rx="2"
                    fill="rgba(7, 11, 18, 0.88)"
                  />
                  <text
                    x={ux}
                    y={uy + 23.5}
                    textAnchor="middle"
                    fill="#A7F3D0"
                    fontSize="9"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {unit.callsign}
                  </text>
                </g>
              );
            })}

            {/* Layer 2: Property / Structures Markers */}
            {layers.properties && (
              <g data-testid="map-layer-properties">
                {sector.properties.map((prop) => {
                  const pt = geoToNorm(prop.coord, sector.bounds);
                  const px = pt.x * VIEW_W;
                  const py = pt.y * VIEW_H;
                  const isSelected =
                    selectedTarget.kind === 'property' && selectedTarget.id === prop.id;
                  return (
                    <g
                      key={prop.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Select property ${prop.assetId} ${prop.structureType}, exposure ${prop.exposureLevel}`}
                      onClick={() => onSelectTarget({ kind: 'property', id: prop.id })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectTarget({ kind: 'property', id: prop.id });
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {isSelected && (
                        <rect
                          x={px - 14}
                          y={py - 14}
                          width="28"
                          height="28"
                          rx="4"
                          fill="rgba(34, 211, 238, 0.22)"
                          stroke="#67E8F9"
                          strokeWidth="2"
                        />
                      )}
                      <rect
                        x={px - 8}
                        y={py - 8}
                        width="16"
                        height="16"
                        rx="2"
                        fill="#083344"
                        stroke="#22D3EE"
                        strokeWidth={isSelected ? 2.4 : 1.6}
                      />
                      <rect x={px - 3} y={py - 3} width="6" height="6" fill="#22D3EE" />
                      <text
                        x={px + 12}
                        y={py + 3}
                        fill="#A5F3FC"
                        fontSize="9.5"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {prop.assetId}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Layer 1: Humans Pulsing Markers */}
            {layers.humans && (
              <g data-testid="map-layer-humans">
                {sector.humans.map((human) => {
                  const pt = geoToNorm(human.coord, sector.bounds);
                  const hx = pt.x * VIEW_W;
                  const hy = pt.y * VIEW_H;
                  const isSelected =
                    selectedTarget.kind === 'human' && selectedTarget.id === human.id;
                  const ringColor = human.severity === 'Critical' ? '#F87171' : '#FBBF24';

                  return (
                    <g
                      key={human.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Select human detection ${human.id}, ${human.headcount} stranded, ${human.confidence}% confidence`}
                      onClick={() => onSelectTarget({ kind: 'human', id: human.id })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectTarget({ kind: 'human', id: human.id });
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <circle
                        cx={hx}
                        cy={hy}
                        r={isSelected ? 19 : 13}
                        fill={
                          human.severity === 'Critical'
                            ? 'rgba(239, 68, 68, 0.28)'
                            : 'rgba(245, 158, 11, 0.24)'
                        }
                        stroke={ringColor}
                        strokeWidth={isSelected ? 2 : 1.1}
                        strokeDasharray={isSelected ? '4 3' : undefined}
                      />
                      <circle
                        cx={hx}
                        cy={hy}
                        r="8"
                        fill={human.severity === 'Critical' ? '#DC2626' : '#D97706'}
                        stroke="#FEF2F2"
                        strokeWidth={isSelected ? 2.2 : 1.3}
                      />
                      <text
                        x={hx}
                        y={hy + 3.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {human.headcount}
                      </text>
                      <rect
                        x={hx - 36}
                        y={hy - 29}
                        width="72"
                        height="14"
                        rx="2"
                        fill="rgba(7, 11, 18, 0.92)"
                        stroke={ringColor}
                        strokeWidth="0.75"
                      />
                      <text
                        x={hx}
                        y={hy - 19}
                        textAnchor="middle"
                        fill="#FEF2F2"
                        fontSize="8.8"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {human.id} · {human.confidence}%
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
          </g>

          {/* Scale bar (top-left overlay) */}
          <g transform="translate(14, 14)" pointerEvents="none">
            <rect width="128" height="22" rx="3" fill="rgba(7, 11, 18, 0.85)" stroke="#334155" strokeWidth="0.8" />
            <line x1="10" y1="15" x2="70" y2="15" stroke="#E2E8F0" strokeWidth="2" />
            <line x1="10" y1="11" x2="10" y2="15" stroke="#E2E8F0" strokeWidth="1.5" />
            <line x1="70" y1="11" x2="70" y2="15" stroke="#E2E8F0" strokeWidth="1.5" />
            <text x="78" y="15" fill="#CBD5E1" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
              {Math.round(250 / zoom)} m
            </text>
          </g>
        </svg>
      </div>

      {/* Live Coordinates & Spatial Distance Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs border-t border-slate-800 bg-[#0A0F19] font-mono tabular-nums">
        <div className="flex items-center gap-1.5 text-slate-300 whitespace-nowrap">
          <Crosshair className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>
            {cursorCoord.lat.toFixed(4)}°, {cursorCoord.lon.toFixed(4)}°
          </span>
        </div>
        <div className="text-emerald-300 whitespace-nowrap">
          {activeRoute.unit.callsign.split(' ').slice(-2).join(' ')}: {formatDistance(activeRoute.routeDistanceM)} safe ({formatDistance(activeRoute.directDistanceM)} direct)
        </div>
        <div className="text-sky-300 whitespace-nowrap">
          {nearestNeighbor
            ? `Adj. ${nearestNeighbor.property.assetId}: ${formatDistance(nearestNeighbor.distanceM)}`
            : 'No adjacent asset'}
        </div>
      </div>
    </section>
  );
};
