import React, { useState } from 'react';
import {
  BrainCircuit,
  Download,
  FileSpreadsheet,
  LifeBuoy,
  Route,
  ShieldCheck,
} from 'lucide-react';
import type {
  ConnectivityMode,
  MultiAgentAssessment,
  RescueRoute,
  SeverityLevel,
} from '../types/disaster';
import { formatDistance } from '../engine/geospatial';

interface AgentTriagePanelProps {
  assessment: MultiAgentAssessment;
  activeRoute: RescueRoute;
  connectivityMode: ConnectivityMode;
  onExportGeoJson: () => void;
  onExportCsv: () => void;
}

const STATUS_COLOR: Record<SeverityLevel | 'Nominal', string> = {
  Critical: 'text-rose-400',
  High: 'text-amber-300',
  Moderate: 'text-sky-300',
  Low: 'text-emerald-300',
  Nominal: 'text-emerald-300',
};

const STATUS_GLYPH: Record<SeverityLevel | 'Nominal', string> = {
  Critical: '▲',
  High: '◆',
  Moderate: '●',
  Low: '○',
  Nominal: '●',
};

/**
 * Displays the 4-agent explainable AI triage decision panel alongside
 * prioritized step-by-step Life-Safety Extraction and Victim/Adjacent Property
 * Protection guidance, plus one-click GeoJSON and CSV export actions.
 */
export const AgentTriagePanel: React.FC<AgentTriagePanelProps> = ({
  assessment,
  activeRoute,
  connectivityMode,
  onExportGeoJson,
  onExportCsv,
}) => {
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const handleGeoJsonClick = () => {
    onExportGeoJson();
    setExportNotice(
      connectivityMode === 'offline-queue'
        ? 'GeoJSON package exported & queued for offline field sync.'
        : 'Georeferenced GeoJSON FeatureCollection exported.'
    );
  };

  const handleCsvClick = () => {
    onExportCsv();
    setExportNotice('Sanitized RFC 4180 CSV report exported (formula-injection protected).');
  };

  const { agents, guidance } = assessment;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 min-w-0">
      {/* Left: Multi-Agent Explainable Decision Panel */}
      <section
        aria-labelledby="multi-agent-heading"
        className="xl:col-span-5 bg-[#0C121D] border border-slate-800 rounded-lg p-3.5 flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
          <h2 id="multi-agent-heading" className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <BrainCircuit className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            Multi-Agent AI Triage Decisions
          </h2>
          <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
            4 Active Agents
          </span>
        </div>

        <div className="divide-y divide-slate-800/80 mt-1">
          {agents.map((agent) => (
            <article key={agent.agentName} className="py-2.5 first:pt-2 last:pb-0">
              <div className="flex items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-slate-100 truncate">
                    {agent.agentName}
                  </h3>
                  <p className="text-[11px] text-slate-400">{agent.role}</p>
                </div>
                <span
                  className={`text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 ${STATUS_COLOR[agent.status]}`}
                >
                  {STATUS_GLYPH[agent.status]} {agent.status}
                </span>
              </div>
              <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">{agent.summary}</p>
              <ul className="mt-1.5 space-y-0.5 text-[11px] font-mono text-slate-400">
                {agent.evidence.map((line, i) => (
                  <li key={i} className="leading-snug">
                    · {line}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {/* Right: Tactical Rescue Path, Life-Safety Extraction & Property Protection Guidance */}
      <section
        aria-labelledby="tactical-plan-heading"
        className="xl:col-span-7 bg-[#0C121D] border border-slate-800 rounded-lg p-3.5 flex flex-col justify-between gap-3"
      >
        <div>
          {/* Target & Route Summary Header */}
          <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                <Route className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Tactical Response Plan</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${STATUS_COLOR[guidance.dangerRating]}`}>
                  {STATUS_GLYPH[guidance.dangerRating]} Danger: {guidance.dangerRating}
                </span>
              </div>
              <h2 id="tactical-plan-heading" className="text-base font-semibold text-slate-100 mt-0.5">
                {guidance.targetTitle}
              </h2>
              <p className="text-xs text-amber-200/90 mt-0.5">{guidance.urgencyLabel}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleGeoJsonClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-cyan-100 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export GeoJSON</span>
              </button>
              <button
                type="button"
                onClick={handleCsvClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#131C2B] hover:bg-[#1B273B] border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {exportNotice && (
            <div
              role="status"
              aria-live="polite"
              className="mt-2 px-3 py-1.5 text-xs font-mono text-emerald-200 bg-emerald-950/40 border border-emerald-800/60 rounded"
            >
              {exportNotice}
            </div>
          )}

          {/* Safe Route Telemetry Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 py-2.5 border-b border-slate-800/80 text-xs">
            <div>
              <div className="text-[11px] text-slate-400">Assigned Unit</div>
              <div className="font-mono font-semibold text-emerald-300 truncate">
                {activeRoute.unit.callsign}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Safe Path / Direct</div>
              <div className="font-mono tabular-nums text-slate-100">
                {formatDistance(activeRoute.routeDistanceM)} / {formatDistance(activeRoute.directDistanceM)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Transit ETA</div>
              <div className="font-mono tabular-nums text-slate-100">
                {activeRoute.estimatedMinutes} min ({activeRoute.corridorRisk} risk)
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Hazards Avoided</div>
              <div className="font-mono text-amber-200 leading-snug">
                {activeRoute.avoidedHazardZones[0] ?? 'Clear Corridor'}
              </div>
            </div>
          </div>

          {/* Two-column Guidance Grid: Life Safety + Property Protection */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3">
            {/* Life-Safety Extraction Steps */}
            <div>
              <h3 className="text-xs font-semibold text-rose-300 flex items-center gap-1.5 mb-2">
                <LifeBuoy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                01. Life-Safety Extraction Steps
              </h3>
              <ol className="space-y-2">
                {guidance.lifeSafetySteps.map((item) => (
                  <li
                    key={item.step}
                    className="bg-[#090E17] border border-slate-800/90 rounded-md p-2.5"
                  >
                    <div className="text-xs font-medium text-slate-100 leading-snug">
                      <span className="font-mono text-rose-400 mr-1.5">0{item.step}.</span>
                      {item.action}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                      {item.rationale}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            {/* Prioritized Property & Adjacent Neighbor Protection Actions */}
            <div>
              <h3 className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5 mb-2">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                02. Property &amp; Adjacent Asset Protection
              </h3>
              <ol className="space-y-2">
                {guidance.propertyProtectionSteps.map((item) => (
                  <li
                    key={`${item.step}-${item.assetRef}`}
                    className="bg-[#090E17] border border-slate-800/90 rounded-md p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono mb-1">
                      <span className="text-cyan-300 font-semibold">{item.assetRef}</span>
                      <span className="text-slate-400 tabular-nums">
                        {item.scope} · {item.distanceM === 0 ? 'On-site' : formatDistance(item.distanceM)} ·{' '}
                        <span className={STATUS_COLOR[item.exposure]}>{item.exposure}</span>
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-snug">{item.action}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
