import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  MapPinPlus,
  ShieldAlert,
} from 'lucide-react';
import type {
  CustomMarkerDraft,
  GeoreferencingMetrics,
  LayerVisibility,
  ScenarioDataset,
  SelectedTarget,
  SeverityLevel,
} from '../types/disaster';
import { findNearestRescueUnit, formatDistance } from '../engine/geospatial';
import { validateCustomMarkerInput } from '../engine/validation';

interface LayerTelemetryPanelProps {
  sector: ScenarioDataset;
  layers: LayerVisibility;
  onToggleLayer: (layer: keyof LayerVisibility) => void;
  georef: GeoreferencingMetrics;
  selectedTarget: SelectedTarget;
  onSelectTarget: (target: SelectedTarget) => void;
  onAddCustomMarker: (marker: {
    kind: 'human' | 'property';
    label: string;
    lat: number;
    lon: number;
    headcount: number;
    severity: SeverityLevel;
  }) => void;
}

const SEVERITY_TEXT_CLASS: Record<SeverityLevel, string> = {
  Critical: 'text-rose-400',
  High: 'text-amber-300',
  Moderate: 'text-sky-300',
  Low: 'text-emerald-300',
};

const SEVERITY_SYMBOL: Record<SeverityLevel, string> = {
  Critical: '▲',
  High: '◆',
  Moderate: '●',
  Low: '○',
};

const SEVERITY_ORDER: Record<SeverityLevel, number> = {
  Critical: 0,
  High: 1,
  Moderate: 2,
  Low: 3,
};

/**
 * Left command-center rail containing:
 * 1. Three independent accessible AI detection layer checkboxes
 * 2. Georeferencing Telemetry & Accuracy (<= 10m target) verification panel
 * 3. Priority Incident List (humans & properties)
 * 4. Validated Field Marker submission form
 */
export const LayerTelemetryPanel: React.FC<LayerTelemetryPanelProps> = ({
  sector,
  layers,
  onToggleLayer,
  georef,
  selectedTarget,
  onSelectTarget,
  onAddCustomMarker,
}) => {
  const [markerFormOpen, setMarkerFormOpen] = useState(false);
  const [markerError, setMarkerError] = useState<string | null>(null);
  const [markerSuccess, setMarkerSuccess] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomMarkerDraft>({
    kind: 'human',
    label: '',
    lat: ((sector.bounds.north + sector.bounds.south) / 2).toFixed(5),
    lon: ((sector.bounds.west + sector.bounds.east) / 2).toFixed(5),
    headcount: '2',
    severity: 'High',
  });

  const totalHeadcount = sector.humans.reduce((acc, h) => acc + h.headcount, 0);
  const peakVelocity = Math.max(...sector.flowVectors.map((f) => f.velocityMs), 0);
  const peakDepth = Math.max(...sector.floodZones.map((z) => z.meanDepthM), 0);

  const sortedHumans = [...sector.humans].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
  );
  const sortedProperties = [...sector.properties].sort(
    (a, b) => SEVERITY_ORDER[a.exposureLevel] - SEVERITY_ORDER[b.exposureLevel]
  );

  const handleMarkerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = validateCustomMarkerInput(draft);
    if (!result.valid || !result.sanitized) {
      setMarkerError(result.error ?? 'Invalid marker input.');
      setMarkerSuccess(null);
      return;
    }

    onAddCustomMarker(result.sanitized);
    setMarkerError(null);
    setMarkerSuccess(`Added ${result.sanitized.label} at ${result.sanitized.lat.toFixed(4)}°, ${result.sanitized.lon.toFixed(4)}°.`);
    setDraft((prev) => ({ ...prev, label: '' }));
  };

  return (
    <aside
      aria-label="Detection Layers, Georeferencing Telemetry, and Priority Incident List"
      className="flex flex-col gap-3 min-w-0"
    >
      {/* 1. Separate AI Detection Layer Checkboxes */}
      <section
        aria-labelledby="detection-layers-heading"
        className="bg-[#0C121D] border border-slate-800 rounded-lg p-3"
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h2 id="detection-layers-heading" className="text-sm font-semibold text-slate-100">
            AI Detection Layers
          </h2>
          <span className="text-xs font-mono text-slate-400">Feed + Map Sync</span>
        </div>

        <div className="flex flex-col divide-y divide-slate-800/80">
          {/* Checkbox 1: Humans */}
          <label
            htmlFor="layer-toggle-humans"
            className="flex items-start gap-3 py-2.5 cursor-pointer min-h-[44px] hover:bg-slate-800/30 px-1.5 -mx-1.5 rounded transition-colors"
          >
            <input
              id="layer-toggle-humans"
              type="checkbox"
              checked={layers.humans}
              onChange={() => onToggleLayer('humans')}
              className="mt-0.5 w-4 h-4 accent-rose-500 rounded cursor-pointer shrink-0"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-xs bg-rose-500 border border-amber-300 shrink-0"
                    aria-hidden="true"
                  />
                  Humans
                </span>
                <span className="text-xs font-mono tabular-nums text-rose-300 whitespace-nowrap">
                  {sector.humans.length} clusters · {totalHeadcount} pax
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Red/amber boxes, confidence %, GPS &amp; headcount
              </p>
            </div>
          </label>

          {/* Checkbox 2: Property / Structures */}
          <label
            htmlFor="layer-toggle-properties"
            className="flex items-start gap-3 py-2.5 cursor-pointer min-h-[44px] hover:bg-slate-800/30 px-1.5 -mx-1.5 rounded transition-colors"
          >
            <input
              id="layer-toggle-properties"
              type="checkbox"
              checked={layers.properties}
              onChange={() => onToggleLayer('properties')}
              className="mt-0.5 w-4 h-4 accent-cyan-400 rounded cursor-pointer shrink-0"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-xs bg-cyan-400 border border-sky-200 shrink-0"
                    aria-hidden="true"
                  />
                  Property / Structures
                </span>
                <span className="text-xs font-mono tabular-nums text-cyan-300 whitespace-nowrap">
                  {sector.properties.length} assets
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Cyan boxes, structure type, asset ID &amp; exposure
              </p>
            </div>
          </label>

          {/* Checkbox 3: Floodwater & Flow Direction */}
          <label
            htmlFor="layer-toggle-floodwater"
            className="flex items-start gap-3 py-2.5 cursor-pointer min-h-[44px] hover:bg-slate-800/30 px-1.5 -mx-1.5 rounded transition-colors"
          >
            <input
              id="layer-toggle-floodwater"
              type="checkbox"
              checked={layers.floodwater}
              onChange={() => onToggleLayer('floodwater')}
              className="mt-0.5 w-4 h-4 accent-sky-400 rounded cursor-pointer shrink-0"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-100 flex items-center gap-2">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-xs bg-sky-400/70 border border-sky-300 shrink-0"
                    aria-hidden="true"
                  />
                  Floodwater &amp; Flow Direction
                </span>
                <span className="text-xs font-mono tabular-nums text-sky-300 whitespace-nowrap">
                  {peakVelocity.toFixed(1)} m/s · {peakDepth.toFixed(1)} m
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Inundation polygons, velocity vectors &amp; severity
              </p>
            </div>
          </label>
        </div>
      </section>

      {/* 2. Georeferencing Telemetry & Accuracy (<= 10m target) */}
      <section
        aria-labelledby="georef-heading"
        className="bg-[#0C121D] border border-slate-800 rounded-lg p-3"
      >
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <h2 id="georef-heading" className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            Georeferencing Telemetry
          </h2>
          <span
            className={`text-xs font-mono font-semibold whitespace-nowrap ${
              georef.withinTenMeterTarget ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {georef.withinTenMeterTarget ? '● PASS <= 10 m' : '▲ EXCEEDS 10 m'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 py-2 border-y border-slate-800/80 my-1.5">
          <div>
            <div className="text-[11px] text-slate-400">Mean Error</div>
            <div className="text-base font-mono font-bold tabular-nums text-emerald-300">
              {georef.meanErrorM.toFixed(1)} <span className="text-xs font-normal text-slate-400">m</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Accuracy</div>
            <div className="text-base font-mono font-bold tabular-nums text-slate-100">
              ±{georef.accuracyBandM.toFixed(1)} <span className="text-xs font-normal text-slate-400">m</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">RMSE / GCPs</div>
            <div className="text-base font-mono font-bold tabular-nums text-slate-100">
              {georef.rmseM.toFixed(1)}m <span className="text-xs font-normal text-slate-400">/ {sector.uavTelemetry.gcpCount}</span>
            </div>
          </div>
        </div>

        <p
          data-testid="georef-summary"
          className="text-xs font-mono text-slate-300 leading-relaxed"
        >
          {georef.alignmentSummary}
        </p>
      </section>

      {/* 3. Priority Incident List */}
      <section
        aria-labelledby="incident-list-heading"
        className="bg-[#0C121D] border border-slate-800 rounded-lg p-3 flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 id="incident-list-heading" className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            Priority Incident List
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {sector.humans.length + sector.properties.length} targets
          </span>
        </div>

        <div className="flex flex-col gap-1.5 max-h-[290px] overflow-y-auto pr-0.5">
          <div className="text-[11px] font-medium text-slate-400 pt-0.5">
            Stranded Humans ({sortedHumans.length})
          </div>
          {sortedHumans.map((h) => {
            const isSelected = selectedTarget.kind === 'human' && selectedTarget.id === h.id;
            const nearest = findNearestRescueUnit(h.coord, sector.rescueUnits);
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => onSelectTarget({ kind: 'human', id: h.id })}
                aria-pressed={isSelected}
                className={`w-full text-left p-2.5 rounded-md border transition-colors min-h-[44px] ${
                  isSelected
                    ? 'bg-rose-950/35 border-rose-500/70 text-slate-100'
                    : 'bg-[#090E17] border-slate-800/90 hover:border-slate-700 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">
                    {h.id} · {h.label}
                  </span>
                  <span
                    className={`text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 ${SEVERITY_TEXT_CLASS[h.severity]}`}
                  >
                    {SEVERITY_SYMBOL[h.severity]} {h.severity}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                  <span>{h.confidence}% conf</span>
                  <span aria-hidden="true">·</span>
                  <span>±{h.positionalErrorM.toFixed(1)}m</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-300">
                    {nearest.unit.callsign.split(' ').slice(-2).join(' ')} {formatDistance(nearest.distanceM)}
                  </span>
                </div>
              </button>
            );
          })}

          <div className="text-[11px] font-medium text-slate-400 pt-2">
            Exposed Properties &amp; Infrastructure ({sortedProperties.length})
          </div>
          {sortedProperties.map((p) => {
            const isSelected = selectedTarget.kind === 'property' && selectedTarget.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectTarget({ kind: 'property', id: p.id })}
                aria-pressed={isSelected}
                className={`w-full text-left p-2.5 rounded-md border transition-colors min-h-[44px] ${
                  isSelected
                    ? 'bg-cyan-950/35 border-cyan-500/70 text-slate-100'
                    : 'bg-[#090E17] border-slate-800/90 hover:border-slate-700 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">
                    {p.assetId} · {p.structureType}
                  </span>
                  <span
                    className={`text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 ${SEVERITY_TEXT_CLASS[p.exposureLevel]}`}
                  >
                    {SEVERITY_SYMBOL[p.exposureLevel]} {p.exposureLevel}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                  <span>Depth {p.waterDepthM.toFixed(1)}m</span>
                  <span aria-hidden="true">·</span>
                  <span>±{p.positionalErrorM.toFixed(1)}m</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{p.ownerRef}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Add Validated Field Marker (demonstrates strict coordinate & XSS validation) */}
      <section
        aria-label="Add custom field marker"
        className="bg-[#0C121D] border border-slate-800 rounded-lg overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setMarkerFormOpen((v) => !v)}
          aria-expanded={markerFormOpen}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800/40 transition-colors min-h-[44px]"
        >
          <span className="flex items-center gap-1.5">
            <MapPinPlus className="w-4 h-4 text-cyan-400" aria-hidden="true" />
            Log Field Report Marker
          </span>
          {markerFormOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
          )}
        </button>

        {markerFormOpen && (
          <form onSubmit={handleMarkerSubmit} className="p-3 pt-1 border-t border-slate-800 space-y-2.5" noValidate>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="marker-kind" className="block text-[11px] text-slate-400 mb-1">
                  Target Type
                </label>
                <select
                  id="marker-kind"
                  value={draft.kind}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, kind: e.target.value as 'human' | 'property' }))
                  }
                  className="w-full bg-[#070B12] border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100 min-h-[38px]"
                >
                  <option value="human">Stranded Human</option>
                  <option value="property">Property / Asset</option>
                </select>
              </div>
              <div>
                <label htmlFor="marker-severity" className="block text-[11px] text-slate-400 mb-1">
                  Severity
                </label>
                <select
                  id="marker-severity"
                  value={draft.severity}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, severity: e.target.value as SeverityLevel }))
                  }
                  className="w-full bg-[#070B12] border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100 min-h-[38px]"
                >
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="marker-label" className="block text-[11px] text-slate-400 mb-1">
                Location / Label
              </label>
              <input
                id="marker-label"
                type="text"
                value={draft.label}
                onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
                placeholder="e.g., East Pier Balcony"
                className="w-full bg-[#070B12] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 min-h-[38px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="marker-lat" className="block text-[11px] text-slate-400 mb-1">
                  Latitude (-90..90)
                </label>
                <input
                  id="marker-lat"
                  type="text"
                  inputMode="decimal"
                  value={draft.lat}
                  onChange={(e) => setDraft((d) => ({ ...d, lat: e.target.value }))}
                  className="w-full bg-[#070B12] border border-slate-700 rounded px-2 py-1.5 text-xs font-mono text-slate-100 min-h-[38px]"
                />
              </div>
              <div>
                <label htmlFor="marker-lon" className="block text-[11px] text-slate-400 mb-1">
                  Longitude (-180..180)
                </label>
                <input
                  id="marker-lon"
                  type="text"
                  inputMode="decimal"
                  value={draft.lon}
                  onChange={(e) => setDraft((d) => ({ ...d, lon: e.target.value }))}
                  className="w-full bg-[#070B12] border border-slate-700 rounded px-2 py-1.5 text-xs font-mono text-slate-100 min-h-[38px]"
                />
              </div>
            </div>

            {draft.kind === 'human' && (
              <div>
                <label htmlFor="marker-headcount" className="block text-[11px] text-slate-400 mb-1">
                  Estimated Headcount (1..50)
                </label>
                <input
                  id="marker-headcount"
                  type="number"
                  min={1}
                  max={50}
                  value={draft.headcount}
                  onChange={(e) => setDraft((d) => ({ ...d, headcount: e.target.value }))}
                  className="w-full bg-[#070B12] border border-slate-700 rounded px-2 py-1.5 text-xs font-mono text-slate-100 min-h-[38px]"
                />
              </div>
            )}

            {markerError && (
              <div role="alert" className="text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 rounded px-2.5 py-1.5">
                {markerError}
              </div>
            )}

            {markerSuccess && (
              <div role="status" aria-live="polite" className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/60 rounded px-2.5 py-1.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{markerSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2 px-3 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/50 text-cyan-100 text-xs font-semibold rounded-md transition-colors min-h-[40px]"
            >
              Validate &amp; Plot Marker
            </button>
          </form>
        )}
      </section>
    </aside>
  );
};
