/**
 * Core domain types for ResQ-Pulse: Natural Disaster & Flood Response Command Center.
 */

export type SeverityLevel = 'Low' | 'Moderate' | 'High' | 'Critical';

export type MapLayerMode = 'tactical' | 'satellite';

export type ConnectivityMode = 'online' | 'low-bandwidth' | 'offline-queue';

export type ScenarioId = 'sector-a' | 'sector-b' | 'custom-frame';

export type MobileTabId = 'map-feed' | 'layers-telemetry' | 'rescue-plan';

export interface GeoCoord {
  /** Latitude in decimal degrees [-90, 90] */
  lat: number;
  /** Longitude in decimal degrees [-180, 180] */
  lon: number;
}

export interface NormalizedPoint {
  /** Horizontal normalized coordinate [0..1] (0 = West, 1 = East) */
  x: number;
  /** Vertical normalized coordinate [0..1] (0 = North, 1 = South) */
  y: number;
}

export interface NormalizedBox {
  /** Left edge in normalized [0..1] frame space */
  x: number;
  /** Top edge in normalized [0..1] frame space */
  y: number;
  /** Width in normalized [0..1] space */
  w: number;
  /** Height in normalized [0..1] space */
  h: number;
}

export interface LayerVisibility {
  humans: boolean;
  properties: boolean;
  floodwater: boolean;
}

export interface DetectedHuman {
  id: string;
  kind: 'human';
  label: string;
  confidence: number;
  headcount: number;
  coord: GeoCoord;
  /** Positional error in meters from GNSS + IMU + Satellite GCP alignment */
  positionalErrorM: number;
  frameBox: NormalizedBox;
  severity: SeverityLevel;
  urgencyStatus: string;
  locationContext: string;
  medicalNotes: string;
  linkedPropertyId?: string;
}

export interface DetectedProperty {
  id: string;
  kind: 'property';
  structureType: string;
  assetId: string;
  ownerRef: string;
  coord: GeoCoord;
  positionalErrorM: number;
  frameBox: NormalizedBox;
  exposureLevel: SeverityLevel;
  waterDepthM: number;
  criticalAssets: string[];
  protectionActions: string[];
}

export interface FlowVector {
  id: string;
  nx: number;
  ny: number;
  coord: GeoCoord;
  /** Bearing in degrees clockwise from true North (0 = N, 90 = E, 180 = S, 270 = W) */
  bearingDeg: number;
  velocityMs: number;
  depthM: number;
  severity: SeverityLevel;
}

export interface FloodZone {
  id: string;
  name: string;
  polygonNorm: NormalizedPoint[];
  polygonGeo: GeoCoord[];
  meanDepthM: number;
  peakVelocityMs: number;
  severity: SeverityLevel;
  hazardCost: number;
  riseTrendCmHr: number;
}

export interface RescueUnit {
  id: string;
  callsign: string;
  unitType: 'Swift-Water Boat' | 'Amphibious Craft' | 'Forward Staging Base';
  coord: GeoCoord;
  capacityPax: number;
  status: 'Ready' | 'Deployed';
}

export interface RoadSegment {
  id: string;
  name: string;
  kind: 'highway' | 'arterial' | 'residential' | 'bridge';
  pointsNorm: NormalizedPoint[];
  passable: boolean;
}

export interface RiverChannel {
  pointsNorm: NormalizedPoint[];
  widthNorm: number;
}

export interface GeoBounds {
  north: number;
  south: number;
  west: number;
  east: number;
}

export interface ScenarioDataset {
  id: ScenarioId;
  name: string;
  shortName: string;
  regionLabel: string;
  bounds: GeoBounds;
  uavTelemetry: {
    platform: string;
    altitudeM: number;
    gsdCmPx: number;
    gnssSatellites: number;
    gcpCount: number;
    alignmentMethod: string;
  };
  river: RiverChannel;
  roads: RoadSegment[];
  humans: DetectedHuman[];
  properties: DetectedProperty[];
  floodZones: FloodZone[];
  flowVectors: FlowVector[];
  rescueUnits: RescueUnit[];
}

export type SelectedTarget =
  | { kind: 'human'; id: string }
  | { kind: 'property'; id: string };

export interface GeoreferencingMetrics {
  meanErrorM: number;
  rmseM: number;
  accuracyBandM: number;
  maxErrorM: number;
  withinTenMeterTarget: boolean;
  sampleCount: number;
  alignmentSummary: string;
}

export interface RescueRoute {
  unit: RescueUnit;
  targetCoord: GeoCoord;
  targetId: string;
  waypointsGeo: GeoCoord[];
  waypointsNorm: NormalizedPoint[];
  directDistanceM: number;
  routeDistanceM: number;
  estimatedMinutes: number;
  avoidedHazardZones: string[];
  corridorRisk: SeverityLevel;
}

export interface AdjacentPropertyDistance {
  property: DetectedProperty;
  distanceM: number;
  isPrimaryOwnerAsset: boolean;
}

export interface AgentOutput {
  agentName: string;
  role: string;
  status: SeverityLevel | 'Nominal';
  summary: string;
  evidence: string[];
}

export interface TacticalGuidancePlan {
  targetTitle: string;
  targetId: string;
  targetKind: 'human' | 'property';
  dangerRating: SeverityLevel;
  urgencyLabel: string;
  lifeSafetySteps: Array<{
    step: number;
    action: string;
    rationale: string;
  }>;
  propertyProtectionSteps: Array<{
    step: number;
    assetRef: string;
    scope: 'Victim Asset' | 'Adjacent Property';
    distanceM: number;
    exposure: SeverityLevel;
    action: string;
  }>;
}

export interface MultiAgentAssessment {
  agents: AgentOutput[];
  guidance: TacticalGuidancePlan;
}

export interface DiagnosticCheckResult {
  id: string;
  category: 'Georeferencing' | 'Spatial Math' | 'Security & Validation' | 'Export Schema' | 'Routing & Layers';
  name: string;
  passed: boolean;
  detail: string;
  durationMs: number;
}

export interface CustomMarkerDraft {
  kind: 'human' | 'property';
  label: string;
  lat: string;
  lon: string;
  headcount: string;
  severity: SeverityLevel;
}
