/**
 * Multi-agent AI triage and tactical response engine for ResQ-Pulse.
 * Produces explainable outputs from four specialized disaster-response agents:
 * 1. Scene/Vision Agent (multimodal UAV + satellite target detection fusion)
 * 2. Hydro-Access Agent (flood velocity, depth, water rise trend, safe corridor routing)
 * 3. Triage Priority Agent (life-safety risk ranking & nearest rescue asset assignment)
 * 4. Tactical Response Agent (extraction steps + victim & adjacent property protection plan)
 */

import type {
  AdjacentPropertyDistance,
  AgentOutput,
  DetectedHuman,
  DetectedProperty,
  GeoreferencingMetrics,
  MultiAgentAssessment,
  RescueRoute,
  ScenarioDataset,
  SelectedTarget,
  SeverityLevel,
  TacticalGuidancePlan,
} from '../types/disaster';
import { formatDistance, haversineDistanceMeters } from './geospatial';

function findNearestFlowInfo(
  coord: { lat: number; lon: number },
  sector: ScenarioDataset
) {
  let nearest = sector.flowVectors[0];
  let bestDist = nearest ? haversineDistanceMeters(coord, nearest.coord) : 0;

  for (let i = 1; i < sector.flowVectors.length; i++) {
    const d = haversineDistanceMeters(coord, sector.flowVectors[i].coord);
    if (d < bestDist) {
      bestDist = d;
      nearest = sector.flowVectors[i];
    }
  }
  return nearest;
}

function compassDirection(bearingDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

/**
 * Generates deterministic, explainable multi-agent assessments and tactical guidance
 * for the currently selected human cluster or property asset.
 */
export function runMultiAgentAssessment(
  sector: ScenarioDataset,
  selection: SelectedTarget,
  route: RescueRoute,
  adjacentProperties: AdjacentPropertyDistance[],
  georef: GeoreferencingMetrics
): MultiAgentAssessment {
  const selectedHuman: DetectedHuman | undefined =
    selection.kind === 'human'
      ? sector.humans.find((h) => h.id === selection.id) ?? sector.humans[0]
      : undefined;

  const selectedProperty: DetectedProperty | undefined =
    selection.kind === 'property'
      ? sector.properties.find((p) => p.id === selection.id) ?? sector.properties[0]
      : undefined;

  const targetCoord = selectedHuman?.coord ?? selectedProperty?.coord ?? sector.humans[0].coord;
  const nearestFlow = findNearestFlowInfo(targetCoord, sector);
  const peakZone = sector.floodZones.reduce(
    (max, z) => (z.peakVelocityMs > max.peakVelocityMs ? z : max),
    sector.floodZones[0]
  );

  // 1. Scene/Vision Agent
  const visionAgent: AgentOutput = selectedHuman
    ? {
        agentName: 'Scene / Vision Agent',
        role: 'Multimodal UAV EO/IR + Satellite Fusion',
        status: selectedHuman.severity,
        summary: `Verified ${selectedHuman.headcount} stranded individual${selectedHuman.headcount > 1 ? 's' : ''} at ${selectedHuman.confidence}% confidence (${selectedHuman.id}) within ±${selectedHuman.positionalErrorM.toFixed(1)} m GCP accuracy.`,
        evidence: [
          `Location: ${selectedHuman.locationContext}`,
          `Coordinates: ${selectedHuman.coord.lat.toFixed(5)}°, ${selectedHuman.coord.lon.toFixed(5)}° · GSD ${sector.uavTelemetry.gsdCmPx} cm/px`,
          `Sector fusion total: ${sector.humans.reduce((acc, h) => acc + h.headcount, 0)} pax across ${sector.humans.length} clusters, ${sector.properties.length} structures`,
        ],
      }
    : {
        agentName: 'Scene / Vision Agent',
        role: 'Multimodal UAV EO/IR + Satellite Fusion',
        status: selectedProperty?.exposureLevel ?? 'Moderate',
        summary: `Locked structure ${selectedProperty?.assetId} (${selectedProperty?.structureType}) at ${selectedProperty?.waterDepthM.toFixed(1)} m flood depth within ±${selectedProperty?.positionalErrorM.toFixed(1)} m accuracy.`,
        evidence: [
          `Owner / Ref: ${selectedProperty?.ownerRef}`,
          `Critical assets identified: ${selectedProperty?.criticalAssets.join(', ')}`,
          `Mean sector positional error: ${georef.meanErrorM.toFixed(1)} m (${georef.withinTenMeterTarget ? 'PASS <= 10 m' : 'EXCEEDS 10 m'})`,
        ],
      };

  // 2. Hydro-Access Agent
  const flowBearing = nearestFlow ? compassDirection(nearestFlow.bearingDeg) : 'SE';
  const hydroAgent: AgentOutput = {
    agentName: 'Hydro-Access Agent',
    role: 'Flow Dynamics & Safe Corridor Routing',
    status: nearestFlow?.severity ?? 'High',
    summary: `Local flow ${nearestFlow?.velocityMs.toFixed(1) ?? '1.8'} m/s moving ${flowBearing} (${nearestFlow?.depthM.toFixed(1) ?? '2.0'} m depth). Safe corridor routed ${formatDistance(route.routeDistanceM)} around ${route.avoidedHazardZones.join(', ') || 'peak current'}.`,
    evidence: [
      `Direct line: ${formatDistance(route.directDistanceM)} vs. Hazard-avoiding path: ${formatDistance(route.routeDistanceM)}`,
      `Peak sector surge: ${peakZone.peakVelocityMs.toFixed(1)} m/s (+${peakZone.riseTrendCmHr} cm/hr water rise)`,
      `Assigned corridor risk: ${route.corridorRisk} · Estimated transit: ${route.estimatedMinutes} min`,
    ],
  };

  // 3. Triage Priority Agent
  const targetSeverity: SeverityLevel =
    selectedHuman?.severity ?? selectedProperty?.exposureLevel ?? 'High';
  const urgencyLabel =
    selectedHuman?.urgencyStatus ??
    `${selectedProperty?.exposureLevel ?? 'High'} Flood Exposure · Asset Preservation`;

  const triageAgent: AgentOutput = {
    agentName: 'Triage Priority Agent',
    role: 'Life-Safety Risk & Dispatch Allocation',
    status: targetSeverity,
    summary: `Assigned ${route.unit.callsign} (${route.unit.unitType}, ${route.unit.capacityPax} pax cap) — ${urgencyLabel}.`,
    evidence: selectedHuman
      ? [
          `Medical / mobility factor: ${selectedHuman.medicalNotes}`,
          `Staging unit distance: ${formatDistance(route.directDistanceM)} straight-line / ${formatDistance(route.routeDistanceM)} safe route`,
          `Priority rule: Life-safety extraction supersedes property recovery; ${adjacentProperties.length} nearby assets queued for protection.`,
        ]
      : [
          `Asset priority: ${selectedProperty?.structureType} (${selectedProperty?.assetId}) at ${selectedProperty?.waterDepthM.toFixed(1)} m depth`,
          `Nearest response unit: ${route.unit.callsign} (${formatDistance(route.routeDistanceM)} safe path)`,
          `Check adjacent life-safety clusters before committing equipment recovery crew.`,
        ],
  };

  // 4. Tactical Response Agent
  const topPropertySteps = buildPropertyProtectionSteps(selectedHuman, selectedProperty, adjacentProperties);
  const tacticalAgent: AgentOutput = {
    agentName: 'Tactical Response Agent',
    role: 'Extraction & Property Protection Planner',
    status: targetSeverity,
    summary: selectedHuman
      ? `Generated 4-step extraction sequence for ${selectedHuman.headcount} pax plus ${topPropertySteps.length} prioritized property protection actions covering victim and neighboring assets.`
      : `Generated perimeter stabilization and asset-evacuation protocol for ${selectedProperty?.assetId} and ${Math.max(0, topPropertySteps.length - 1)} adjacent structures.`,
    evidence: [
      `Primary extraction unit: ${route.unit.callsign} approaching down-current from low-velocity margin`,
      `Nearest protectable neighbor: ${adjacentProperties[0]?.property.assetId ?? 'N/A'} (${formatDistance(adjacentProperties[0]?.distanceM ?? 0)})`,
      `Outputs ready for Field GeoJSON & CSV sync`,
    ],
  };

  const lifeSafetySteps = selectedHuman
    ? [
        {
          step: 1,
          action: `Dispatch ${route.unit.callsign} along highlighted ${formatDistance(route.routeDistanceM)} safe corridor (ETA ${route.estimatedMinutes} min), bypassing ${route.avoidedHazardZones[0] ?? 'main channel surge'}.`,
          rationale: `Avoids peak ${peakZone.peakVelocityMs.toFixed(1)} m/s cross-current and submerged debris fields.`,
        },
        {
          step: 2,
          action: `Approach ${selectedHuman.id} (${selectedHuman.locationContext}) from the downstream eddy side and secure bow line to structural anchor.`,
          rationale: `Counter-current mooring prevents hull pinning against ${nearestFlow?.velocityMs.toFixed(1) ?? '2.0'} m/s ${flowBearing} flow.`,
        },
        {
          step: 3,
          action: `Fit Type-III PFDs on all ${selectedHuman.headcount} individuals; extract mobility-impaired or medically vulnerable evacuees first (${selectedHuman.medicalNotes}).`,
          rationale: `Mitigates cold-water shock and fall risk during rooftop-to-skiff transfer.`,
        },
        {
          step: 4,
          action: `Return via reverse safe corridor to ${route.unit.callsign} staging point for triage handoff and log headcount confirmation.`,
          rationale: `Maintains clear channel for secondary asset-preservation pass.`,
        },
      ]
    : [
        {
          step: 1,
          action: `Verify zero trapped occupants inside ${selectedProperty?.assetId} (${selectedProperty?.structureType}) via thermal UAV sweep prior to stabilization entry.`,
          rationale: `Life-safety verification is mandatory before utility isolation or sandbagging.`,
        },
        {
          step: 2,
          action: `Route utility crew via ${route.unit.callsign} safe corridor (${formatDistance(route.routeDistanceM)}, ETA ${route.estimatedMinutes} min) avoiding ${route.avoidedHazardZones[0] ?? 'critical surge'}.`,
          rationale: `Protects field crew from ${peakZone.peakVelocityMs.toFixed(1)} m/s swift-water hazards.`,
        },
        {
          step: 3,
          action: `Confirm electrical mains and gas isolation within 30 m radius of ${selectedProperty?.assetId} before wading or mooring.`,
          rationale: `Eliminates submerged energization and fuel ignition hazards.`,
        },
      ];

  const guidance: TacticalGuidancePlan = {
    targetTitle: selectedHuman
      ? `${selectedHuman.id} · ${selectedHuman.label}`
      : `${selectedProperty?.assetId ?? 'PROP'} · ${selectedProperty?.structureType ?? 'Structure'}`,
    targetId: selectedHuman?.id ?? selectedProperty?.id ?? '',
    targetKind: selectedHuman ? 'human' : 'property',
    dangerRating: targetSeverity,
    urgencyLabel,
    lifeSafetySteps,
    propertyProtectionSteps: topPropertySteps,
  };

  return {
    agents: [visionAgent, hydroAgent, triageAgent, tacticalAgent],
    guidance,
  };
}

function buildPropertyProtectionSteps(
  selectedHuman: DetectedHuman | undefined,
  selectedProperty: DetectedProperty | undefined,
  adjacentProperties: AdjacentPropertyDistance[]
): TacticalGuidancePlan['propertyProtectionSteps'] {
  const steps: TacticalGuidancePlan['propertyProtectionSteps'] = [];
  let stepNo = 1;

  if (selectedProperty) {
    for (const act of selectedProperty.protectionActions.slice(0, 2)) {
      steps.push({
        step: stepNo++,
        assetRef: `${selectedProperty.assetId} · ${selectedProperty.structureType}`,
        scope: 'Victim Asset',
        distanceM: 0,
        exposure: selectedProperty.exposureLevel,
        action: act,
      });
    }
  }

  for (const adj of adjacentProperties.slice(0, selectedProperty ? 2 : 3)) {
    const scope: 'Victim Asset' | 'Adjacent Property' =
      selectedHuman && adj.isPrimaryOwnerAsset ? 'Victim Asset' : 'Adjacent Property';
    const primaryAction = adj.property.protectionActions[0] ?? 'Deploy perimeter flood barriers and isolate utilities.';
    steps.push({
      step: stepNo++,
      assetRef: `${adj.property.assetId} · ${adj.property.structureType}`,
      scope,
      distanceM: adj.distanceM,
      exposure: adj.property.exposureLevel,
      action: primaryAction,
    });
    if (scope === 'Victim Asset' && adj.property.protectionActions[1]) {
      steps.push({
        step: stepNo++,
        assetRef: `${adj.property.assetId} · ${adj.property.structureType}`,
        scope: 'Victim Asset',
        distanceM: adj.distanceM,
        exposure: adj.property.exposureLevel,
        action: adj.property.protectionActions[1],
      });
    }
  }

  return steps;
}
