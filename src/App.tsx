/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  FlaskConical,
  Layers,
  Map,
  Radio,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  ConnectivityMode,
  DetectedHuman,
  DetectedProperty,
  LayerVisibility,
  MapLayerMode,
  MobileTabId,
  ScenarioDataset,
  ScenarioId,
  SelectedTarget,
  SeverityLevel,
} from './types/disaster';
import { SCENARIOS } from './engine/scenarios';
import {
  computeGeoreferencingMetrics,
  computeSafeRescueRoute,
  findAdjacentProperties,
  geoToNorm,
} from './engine/geospatial';
import { runMultiAgentAssessment } from './engine/triageAgents';
import { buildCsvExport, buildGeoJsonExport } from './engine/validation';
import { DroneVisionCanvas } from './components/DroneVisionCanvas';
import { TacticalMap } from './components/TacticalMap';
import { LayerTelemetryPanel } from './components/LayerTelemetryPanel';
import { AgentTriagePanel } from './components/AgentTriagePanel';
import { DiagnosticsModal } from './components/DiagnosticsModal';

const CONNECTIVITY_OPTIONS: Array<{
  id: ConnectivityMode;
  label: string;
  shortLabel: string;
}> = [
  { id: 'online', label: 'Online Live Sync', shortLabel: 'Online Sync' },
  { id: 'low-bandwidth', label: 'Low-Bandwidth GeoJSON Mode', shortLabel: 'Low-BW GeoJSON' },
  { id: 'offline-queue', label: 'Offline Cached Queue', shortLabel: 'Offline Queue' },
];

function triggerBrowserDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * ResQ-Pulse: Natural Disaster & Flood Response Command Center.
 * Opens immediately into the active operational command dashboard with zero login gate.
 */
export default function App() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('sector-a');
  const [baseSectorKey, setBaseSectorKey] = useState<'sector-a' | 'sector-b'>('sector-a');
  const [mapLayerMode, setMapLayerMode] = useState<MapLayerMode>('tactical');
  const [connectivityMode, setConnectivityMode] = useState<ConnectivityMode>('online');
  const [mobileTab, setMobileTab] = useState<MobileTabId>('map-feed');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  const [layers, setLayers] = useState<LayerVisibility>({
    humans: true,
    properties: true,
    floodwater: true,
  });

  // Per-sector custom markers added via validated field reports
  const [customHumansBySector, setCustomHumansBySector] = useState<
    Record<'sector-a' | 'sector-b', DetectedHuman[]>
  >({ 'sector-a': [], 'sector-b': [] });
  const [customPropsBySector, setCustomPropsBySector] = useState<
    Record<'sector-a' | 'sector-b', DetectedProperty[]>
  >({ 'sector-a': [], 'sector-b': [] });

  const [selectedTarget, setSelectedTarget] = useState<SelectedTarget>({
    kind: 'human',
    id: SCENARIOS['sector-a'].humans[0].id,
  });

  // Active sector combining scenario seed data + any validated field markers
  const activeSector: ScenarioDataset = useMemo(() => {
    const base = SCENARIOS[baseSectorKey];
    return {
      ...base,
      humans: [...base.humans, ...customHumansBySector[baseSectorKey]],
      properties: [...base.properties, ...customPropsBySector[baseSectorKey]],
    };
  }, [baseSectorKey, customHumansBySector, customPropsBySector]);

  const handleScenarioChange = (next: ScenarioId) => {
    setScenarioId(next);
    if (next === 'sector-a' || next === 'sector-b') {
      setBaseSectorKey(next);
      setSelectedTarget({
        kind: 'human',
        id: SCENARIOS[next].humans[0].id,
      });
    }
  };

  const handleToggleLayer = (layer: keyof LayerVisibility) => {
    setLayers((prev) => ({
      ...prev,
      [layer]: !prev[layer],
    }));
  };

  const handleAddCustomMarker = (input: {
    kind: 'human' | 'property';
    label: string;
    lat: number;
    lon: number;
    headcount: number;
    severity: SeverityLevel;
  }) => {
    const norm = geoToNorm({ lat: input.lat, lon: input.lon }, activeSector.bounds);
    const frameBox = {
      x: Math.min(0.88, Math.max(0.04, norm.x - 0.04)),
      y: Math.min(0.86, Math.max(0.06, norm.y - 0.04)),
      w: 0.08,
      h: 0.08,
    };

    if (input.kind === 'human') {
      const id = `HUM-F${customHumansBySector[baseSectorKey].length + 1}`;
      const newHuman: DetectedHuman = {
        id,
        kind: 'human',
        label: `${input.label} (${input.headcount} Pax)`,
        confidence: 92,
        headcount: input.headcount,
        coord: { lat: input.lat, lon: input.lon },
        positionalErrorM: 5.4,
        frameBox,
        severity: input.severity,
        urgencyStatus: 'Field-Reported Extraction Priority',
        locationContext: `Field-verified marker at ${input.label}`,
        medicalNotes: 'Logged via responder field terminal; verify PFD and triage on arrival',
      };
      setCustomHumansBySector((prev) => ({
        ...prev,
        [baseSectorKey]: [...prev[baseSectorKey], newHuman],
      }));
      setSelectedTarget({ kind: 'human', id });
    } else {
      const id = `PROP-F${customPropsBySector[baseSectorKey].length + 1}`;
      const newProp: DetectedProperty = {
        id,
        kind: 'property',
        structureType: input.label,
        assetId: `FLD-${customPropsBySector[baseSectorKey].length + 101}`,
        ownerRef: 'Field-Logged Asset',
        coord: { lat: input.lat, lon: input.lon },
        positionalErrorM: 5.2,
        frameBox,
        exposureLevel: input.severity,
        waterDepthM: 1.3,
        criticalAssets: ['Field-reported critical equipment', 'Utility disconnect panel'],
        protectionActions: [
          'Isolate primary electrical/gas feed and sandbag vulnerable ground openings.',
          'Relocate movable high-value assets above projected flood crest.',
        ],
      };
      setCustomPropsBySector((prev) => ({
        ...prev,
        [baseSectorKey]: [...prev[baseSectorKey], newProp],
      }));
      setSelectedTarget({ kind: 'property', id });
    }
  };

  // Resolve target coordinate & linked property
  const resolvedTarget = useMemo(() => {
    if (selectedTarget.kind === 'human') {
      const h =
        activeSector.humans.find((item) => item.id === selectedTarget.id) ??
        activeSector.humans[0];
      return {
        coord: h.coord,
        id: h.id,
        linkedPropertyId: h.linkedPropertyId,
        excludePropertyId: undefined,
      };
    }
    const p =
      activeSector.properties.find((item) => item.id === selectedTarget.id) ??
      activeSector.properties[0];
    return {
      coord: p.coord,
      id: p.id,
      linkedPropertyId: undefined,
      excludePropertyId: p.id,
    };
  }, [activeSector, selectedTarget]);

  const georefMetrics = useMemo(
    () =>
      computeGeoreferencingMetrics(
        activeSector.humans,
        activeSector.properties,
        activeSector.uavTelemetry.alignmentMethod
      ),
    [activeSector]
  );

  const activeRoute = useMemo(
    () =>
      computeSafeRescueRoute(
        resolvedTarget.coord,
        resolvedTarget.id,
        activeSector.rescueUnits,
        activeSector.floodZones,
        activeSector.bounds
      ),
    [resolvedTarget, activeSector]
  );

  const adjacentProperties = useMemo(
    () =>
      findAdjacentProperties(
        resolvedTarget.coord,
        activeSector.properties,
        resolvedTarget.linkedPropertyId,
        resolvedTarget.excludePropertyId
      ),
    [resolvedTarget, activeSector.properties]
  );

  const multiAgentAssessment = useMemo(
    () =>
      runMultiAgentAssessment(
        activeSector,
        selectedTarget,
        activeRoute,
        adjacentProperties,
        georefMetrics
      ),
    [activeSector, selectedTarget, activeRoute, adjacentProperties, georefMetrics]
  );

  const handleExportGeoJson = () => {
    const payload = buildGeoJsonExport(activeSector, layers, activeRoute, georefMetrics);
    triggerBrowserDownload(
      `resq-pulse-${activeSector.id}.geojson`,
      JSON.stringify(payload, null, 2),
      'application/geo+json;charset=utf-8'
    );
  };

  const handleExportCsv = () => {
    const csv = buildCsvExport(activeSector, activeRoute, georefMetrics);
    triggerBrowserDownload(
      `resq-pulse-${activeSector.id}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  };

  const cycleConnectivityMode = () => {
    const idx = CONNECTIVITY_OPTIONS.findIndex((o) => o.id === connectivityMode);
    const next = CONNECTIVITY_OPTIONS[(idx + 1) % CONNECTIVITY_OPTIONS.length];
    setConnectivityMode(next.id);
  };

  const activeConnectivity =
    CONNECTIVITY_OPTIONS.find((o) => o.id === connectivityMode) ?? CONNECTIVITY_OPTIONS[0];

  return (
    <div className="min-h-screen flex flex-col bg-[#070B12] text-slate-100">
      {/* Compact single-row Top Command Header (50px mobile, 54px desktop) */}
      <header className="sticky top-0 z-30 h-[52px] flex items-center justify-between gap-4 px-3 lg:px-5 bg-[#0A0F19]/95 backdrop-blur-xs border-b border-slate-800">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#main-command"
          className="text-base sm:text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
        >
          ResQ-Pulse
        </a>

        {/* Zone 2: Connectivity Mode Selector (desktop segmented, mobile compact cycle button) */}
        <div className="hidden md:flex items-center gap-1 p-0.5 bg-[#070B12] border border-slate-800 rounded-md">
          {CONNECTIVITY_OPTIONS.map((opt) => {
            const active = opt.id === connectivityMode;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setConnectivityMode(opt.id)}
                aria-pressed={active}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 min-h-[32px] flex items-center gap-1.5 ${
                  active
                    ? opt.id === 'online'
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                      : opt.id === 'low-bandwidth'
                      ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                      : 'bg-slate-700/60 text-slate-100 border border-slate-600'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.id === 'online' && <Wifi className="w-3.5 h-3.5" aria-hidden="true" />}
                {opt.id === 'low-bandwidth' && <Radio className="w-3.5 h-3.5" aria-hidden="true" />}
                {opt.id === 'offline-queue' && <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile compact connectivity toggle */}
        <button
          type="button"
          onClick={cycleConnectivityMode}
          aria-label={`Connectivity mode: ${activeConnectivity.label}. Tap to switch.`}
          className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono text-slate-200 bg-[#131C2B] border border-slate-700 rounded-md whitespace-nowrap shrink-0 min-h-[36px]"
        >
          {connectivityMode === 'offline-queue' ? (
            <WifiOff className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
          ) : (
            <Wifi className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          )}
          <span>{activeConnectivity.shortLabel}</span>
        </button>

        {/* Zone 3: Diagnostics & Unit Tests Action */}
        <button
          type="button"
          onClick={() => setDiagnosticsOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-cyan-100 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/45 rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <FlaskConical className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
          <span className="hidden sm:inline">Run Diagnostics &amp; Unit Tests</span>
          <span className="sm:hidden">Diagnostics</span>
        </button>
      </header>

      {/* Main Operational Command Center Viewport */}
      <main
        id="main-command"
        className="flex-1 w-full max-w-[1680px] mx-auto px-3 lg:px-4 py-3 pb-20 lg:pb-4"
      >
        {/* Mobile Quick Layer Toggle Bar (visible only on mobile Map & Feed tab for 1-thumb access) */}
        <div
          className={`lg:hidden mb-3 ${mobileTab === 'map-feed' ? 'block' : 'hidden'}`}
          aria-label="Quick mobile detection layer toggles"
        >
          <div className="flex items-center justify-between gap-2 bg-[#0C121D] border border-slate-800 rounded-lg px-3 py-2 text-xs">
            <span className="font-mono text-emerald-300 truncate">
              Accuracy: ±{georefMetrics.accuracyBandM.toFixed(1)}m (&lt;=10m)
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleToggleLayer('humans')}
                aria-pressed={layers.humans}
                className={`px-2 py-1 rounded text-[11px] font-medium border min-h-[32px] ${
                  layers.humans
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                    : 'bg-[#070B12] border-slate-700 text-slate-400'
                }`}
              >
                Humans
              </button>
              <button
                type="button"
                onClick={() => handleToggleLayer('properties')}
                aria-pressed={layers.properties}
                className={`px-2 py-1 rounded text-[11px] font-medium border min-h-[32px] ${
                  layers.properties
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                    : 'bg-[#070B12] border-slate-700 text-slate-400'
                }`}
              >
                Property
              </button>
              <button
                type="button"
                onClick={() => handleToggleLayer('floodwater')}
                aria-pressed={layers.floodwater}
                className={`px-2 py-1 rounded text-[11px] font-medium border min-h-[32px] ${
                  layers.floodwater
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
                    : 'bg-[#070B12] border-slate-700 text-slate-400'
                }`}
              >
                Flood
              </button>
            </div>
          </div>
        </div>

        {/* Desktop Multi-Pane Operational Grid + Mobile Tab-Switched Sections */}
        <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-3 items-start">
          {/* Left Rail: Layers, Georeferencing Telemetry & Priority Incidents */}
          <div className={mobileTab === 'layers-telemetry' ? 'block lg:block' : 'hidden lg:block'}>
            <LayerTelemetryPanel
              sector={activeSector}
              layers={layers}
              onToggleLayer={handleToggleLayer}
              georef={georefMetrics}
              selectedTarget={selectedTarget}
              onSelectTarget={(t) => {
                setSelectedTarget(t);
              }}
              onAddCustomMarker={handleAddCustomMarker}
            />
          </div>

          {/* Right Operational Workspace: Map + UAV Canvas on top, Multi-Agent & Rescue Plan below */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Simultaneous Map & Drone/Satellite Vision Feed */}
            <div
              className={`grid grid-cols-1 xl:grid-cols-2 gap-3 ${
                mobileTab === 'map-feed' ? 'grid lg:grid' : 'hidden lg:grid'
              }`}
            >
              <TacticalMap
                sector={activeSector}
                mapLayerMode={mapLayerMode}
                onMapLayerModeChange={setMapLayerMode}
                layers={layers}
                selectedTarget={selectedTarget}
                onSelectTarget={setSelectedTarget}
                activeRoute={activeRoute}
                adjacentProperties={adjacentProperties}
              />

              <DroneVisionCanvas
                sector={activeSector}
                activeScenarioId={scenarioId}
                layers={layers}
                selectedTarget={selectedTarget}
                onSelectTarget={setSelectedTarget}
                onScenarioChange={handleScenarioChange}
              />
            </div>

            {/* Multi-Agent Triage + Step-by-Step Rescue & Property Protection Guidance */}
            <div className={mobileTab === 'rescue-plan' ? 'block lg:block' : 'hidden lg:block'}>
              <AgentTriagePanel
                assessment={multiAgentAssessment}
                activeRoute={activeRoute}
                connectivityMode={connectivityMode}
                onExportGeoJson={handleExportGeoJson}
                onExportCsv={handleExportCsv}
              />
            </div>
          </div>
        </div>
      </main>

      {/* Mobile Touch-Friendly Bottom Navigation Tab Bar (58px height -> 52+58 = 110px = 13% <= 15% cap) */}
      <nav
        aria-label="Mobile command center navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[58px] bg-[#0A0F19]/95 backdrop-blur-md border-t border-slate-800 grid grid-cols-3"
      >
        <button
          type="button"
          onClick={() => setMobileTab('map-feed')}
          aria-pressed={mobileTab === 'map-feed'}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-h-[48px] transition-colors ${
            mobileTab === 'map-feed' ? 'text-cyan-300 bg-cyan-500/10' : 'text-slate-400'
          }`}
        >
          <Map className="w-4 h-4" aria-hidden="true" />
          <span>Map &amp; Feed</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('layers-telemetry')}
          aria-pressed={mobileTab === 'layers-telemetry'}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-h-[48px] transition-colors ${
            mobileTab === 'layers-telemetry' ? 'text-cyan-300 bg-cyan-500/10' : 'text-slate-400'
          }`}
        >
          <Layers className="w-4 h-4" aria-hidden="true" />
          <span>Layers &amp; Telemetry</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab('rescue-plan')}
          aria-pressed={mobileTab === 'rescue-plan'}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium min-h-[48px] transition-colors ${
            mobileTab === 'rescue-plan' ? 'text-cyan-300 bg-cyan-500/10' : 'text-slate-400'
          }`}
        >
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          <span>Rescue Plan</span>
        </button>
      </nav>

      {/* Live Diagnostics & Unit Test Suite Modal */}
      <DiagnosticsModal isOpen={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
    </div>
  );
}
