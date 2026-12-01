/**
 * Input validation, XSS sanitization, CSV formula-injection neutralization,
 * and RFC 7946 GeoJSON / RFC 4180 CSV export builders for ResQ-Pulse.
 */

import type {
  CustomMarkerDraft,
  GeoreferencingMetrics,
  LayerVisibility,
  RescueRoute,
  ScenarioDataset,
  SeverityLevel,
} from '../types/disaster';
import { findNearestRescueUnit } from './geospatial';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const VALID_SEVERITIES = new Set<SeverityLevel>(['Low', 'Moderate', 'High', 'Critical']);

/**
 * Sanitizes untrusted user text to prevent XSS injection and control-character abuse.
 */
export function sanitizeText(raw: string, maxLength = 80): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/(?:javascript|vbscript|data)\s*:/gi, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates WGS84 latitude [-90, 90] and longitude [-180, 180].
 */
export function validateCoordinates(
  lat: number,
  lon: number
): { valid: boolean; error?: string } {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { valid: false, error: 'Coordinates must be valid finite decimal numbers.' };
  }
  if (lat < -90 || lat > 90) {
    return { valid: false, error: 'Latitude must be between -90 and 90 degrees.' };
  }
  if (lon < -180 || lon > 180) {
    return { valid: false, error: 'Longitude must be between -180 and 180 degrees.' };
  }
  return { valid: true };
}

/**
 * Validates and sanitizes a user-submitted custom field marker before adding to state.
 */
export function validateCustomMarkerInput(draft: CustomMarkerDraft): {
  valid: boolean;
  error?: string;
  sanitized?: {
    kind: 'human' | 'property';
    label: string;
    lat: number;
    lon: number;
    headcount: number;
    severity: SeverityLevel;
  };
} {
  const label = sanitizeText(draft.label, 64);
  if (label.length < 2) {
    return { valid: false, error: 'Marker label must contain at least 2 valid characters.' };
  }

  const lat = Number(draft.lat.trim());
  const lon = Number(draft.lon.trim());
  if (draft.lat.trim() === '' || draft.lon.trim() === '') {
    return { valid: false, error: 'Latitude and longitude are required.' };
  }

  const coordCheck = validateCoordinates(lat, lon);
  if (!coordCheck.valid) {
    return { valid: false, error: coordCheck.error };
  }

  const headcount = draft.kind === 'human' ? Number.parseInt(draft.headcount, 10) : 1;
  if (draft.kind === 'human' && (!Number.isInteger(headcount) || headcount < 1 || headcount > 50)) {
    return { valid: false, error: 'Stranded headcount must be a whole number between 1 and 50.' };
  }

  const severity: SeverityLevel = VALID_SEVERITIES.has(draft.severity) ? draft.severity : 'High';

  return {
    valid: true,
    sanitized: {
      kind: draft.kind,
      label,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      headcount,
      severity,
    },
  };
}

/**
 * Validates an uploaded drone/satellite frame image file against MIME allowlist and size cap.
 */
export function validateUploadedImageFile(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string; safeName?: string } {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return {
      valid: false,
      error: 'Unsupported file type. Upload a PNG, JPEG, or WebP aerial image.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      error: 'Image size must be greater than 0 bytes and at most 10 MB.',
    };
  }
  const safeName = sanitizeText(file.name.replace(/[^a-zA-Z0-9._ -]/g, '_'), 60) || 'custom_frame.png';
  return { valid: true, safeName };
}

/**
 * Neutralizes CSV formula injection (=, +, -, @, tab, CR) and quotes per RFC 4180.
 */
export function neutralizeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const cleaned = raw.replace(/\r?\n/g, ' ');
  const trimmedLeading = cleaned.trimStart();
  const startsWithFormulaTrigger =
    trimmedLeading.length > 0 && /^[=+\-@\t\r]/.test(trimmedLeading);

  const safeValue = startsWithFormulaTrigger ? `'${cleaned}` : cleaned;
  const escaped = safeValue.replace(/"/g, '""');
  return `"${escaped}"`;
}

export interface GeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: Array<[number, number]> }
    | { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
  properties: Record<string, string | number | boolean>;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  metadata: {
    generator: string;
    sectorId: string;
    sectorName: string;
    exportedAtIso: string;
    meanPositionalErrorM: number;
    withinTenMeterTarget: boolean;
    alignmentSummary: string;
  };
  features: GeoJsonFeature[];
}

/**
 * Builds an RFC 7946 GeoJSON FeatureCollection of all georeferenced detections,
 * flood zones, rescue units, and the active safe rescue route.
 */
export function buildGeoJsonExport(
  sector: ScenarioDataset,
  layers: LayerVisibility,
  activeRoute: RescueRoute | null,
  georef: GeoreferencingMetrics
): GeoJsonFeatureCollection {
  const features: GeoJsonFeature[] = [];

  if (layers.humans) {
    for (const h of sector.humans) {
      const nearest = findNearestRescueUnit(h.coord, sector.rescueUnits);
      features.push({
        type: 'Feature',
        id: h.id,
        geometry: {
          type: 'Point',
          coordinates: [h.coord.lon, h.coord.lat],
        },
        properties: {
          layer: 'humans',
          label: sanitizeText(h.label, 80),
          confidencePct: h.confidence,
          headcount: h.headcount,
          severity: h.severity,
          urgencyStatus: sanitizeText(h.urgencyStatus, 80),
          positionalErrorM: h.positionalErrorM,
          nearestUnit: nearest.unit.callsign,
          nearestUnitDistanceM: Math.round(nearest.distanceM),
        },
      });
    }
  }

  if (layers.properties) {
    for (const p of sector.properties) {
      const nearest = findNearestRescueUnit(p.coord, sector.rescueUnits);
      features.push({
        type: 'Feature',
        id: p.id,
        geometry: {
          type: 'Point',
          coordinates: [p.coord.lon, p.coord.lat],
        },
        properties: {
          layer: 'properties',
          assetId: sanitizeText(p.assetId, 40),
          structureType: sanitizeText(p.structureType, 60),
          ownerRef: sanitizeText(p.ownerRef, 60),
          exposureLevel: p.exposureLevel,
          waterDepthM: p.waterDepthM,
          positionalErrorM: p.positionalErrorM,
          nearestUnit: nearest.unit.callsign,
          nearestUnitDistanceM: Math.round(nearest.distanceM),
        },
      });
    }
  }

  if (layers.floodwater) {
    for (const zone of sector.floodZones) {
      const ring: Array<[number, number]> = zone.polygonGeo.map((c) => [c.lon, c.lat]);
      if (ring.length > 0) {
        ring.push(ring[0]);
      }
      features.push({
        type: 'Feature',
        id: zone.id,
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
        properties: {
          layer: 'floodwater',
          name: sanitizeText(zone.name, 80),
          severity: zone.severity,
          meanDepthM: zone.meanDepthM,
          peakVelocityMs: zone.peakVelocityMs,
          riseTrendCmHr: zone.riseTrendCmHr,
        },
      });
    }
  }

  for (const unit of sector.rescueUnits) {
    features.push({
      type: 'Feature',
      id: unit.id,
      geometry: {
        type: 'Point',
        coordinates: [unit.coord.lon, unit.coord.lat],
      },
      properties: {
        layer: 'rescue_unit',
        callsign: sanitizeText(unit.callsign, 40),
        unitType: unit.unitType,
        capacityPax: unit.capacityPax,
        status: unit.status,
      },
    });
  }

  if (activeRoute) {
    features.push({
      type: 'Feature',
      id: `route-${activeRoute.unit.id}-${activeRoute.targetId}`,
      geometry: {
        type: 'LineString',
        coordinates: activeRoute.waypointsGeo.map((c) => [c.lon, c.lat]),
      },
      properties: {
        layer: 'rescue_route',
        fromUnit: activeRoute.unit.callsign,
        targetId: activeRoute.targetId,
        directDistanceM: activeRoute.directDistanceM,
        routeDistanceM: activeRoute.routeDistanceM,
        estimatedMinutes: activeRoute.estimatedMinutes,
        corridorRisk: activeRoute.corridorRisk,
        avoidedHazards: activeRoute.avoidedHazardZones.join('; '),
      },
    });
  }

  return {
    type: 'FeatureCollection',
    metadata: {
      generator: 'ResQ-Pulse Command Center',
      sectorId: sector.id,
      sectorName: sector.name,
      exportedAtIso: new Date().toISOString(),
      meanPositionalErrorM: georef.meanErrorM,
      withinTenMeterTarget: georef.withinTenMeterTarget,
      alignmentSummary: georef.alignmentSummary,
    },
    features,
  };
}

/**
 * Builds an RFC 4180 CSV export with CSV formula-injection neutralization.
 */
export function buildCsvExport(
  sector: ScenarioDataset,
  activeRoute: RescueRoute | null,
  georef: GeoreferencingMetrics
): string {
  const headers = [
    'RecordType',
    'ID',
    'Label',
    'Severity',
    'Latitude',
    'Longitude',
    'PositionalErrorM',
    'ConfidenceOrDepth',
    'HeadcountOrAssetId',
    'NearestUnit',
    'DistanceToUnitM',
    'Notes',
  ];

  const rows: string[] = [headers.map((h) => neutralizeCsvCell(h)).join(',')];

  for (const h of sector.humans) {
    const nearest = findNearestRescueUnit(h.coord, sector.rescueUnits);
    rows.push(
      [
        'HUMAN',
        h.id,
        sanitizeText(h.label, 80),
        h.severity,
        h.coord.lat.toFixed(6),
        h.coord.lon.toFixed(6),
        h.positionalErrorM.toFixed(1),
        `${h.confidence}%`,
        `${h.headcount} pax`,
        nearest.unit.callsign,
        Math.round(nearest.distanceM),
        sanitizeText(`${h.urgencyStatus} — ${h.locationContext}`, 120),
      ]
        .map((cell) => neutralizeCsvCell(cell))
        .join(',')
    );
  }

  for (const p of sector.properties) {
    const nearest = findNearestRescueUnit(p.coord, sector.rescueUnits);
    rows.push(
      [
        'PROPERTY',
        p.id,
        sanitizeText(`${p.structureType} (${p.ownerRef})`, 80),
        p.exposureLevel,
        p.coord.lat.toFixed(6),
        p.coord.lon.toFixed(6),
        p.positionalErrorM.toFixed(1),
        `${p.waterDepthM.toFixed(1)} m depth`,
        p.assetId,
        nearest.unit.callsign,
        Math.round(nearest.distanceM),
        sanitizeText(p.protectionActions[0] ?? 'Monitor perimeter', 120),
      ]
        .map((cell) => neutralizeCsvCell(cell))
        .join(',')
    );
  }

  if (activeRoute) {
    rows.push(
      [
        'RESCUE_ROUTE',
        `ROUTE-${activeRoute.targetId}`,
        `${activeRoute.unit.callsign} to ${activeRoute.targetId}`,
        activeRoute.corridorRisk,
        activeRoute.targetCoord.lat.toFixed(6),
        activeRoute.targetCoord.lon.toFixed(6),
        georef.meanErrorM.toFixed(1),
        `${activeRoute.estimatedMinutes} min ETA`,
        `${activeRoute.routeDistanceM} m safe path`,
        activeRoute.unit.callsign,
        activeRoute.directDistanceM,
        `Avoided hazards: ${activeRoute.avoidedHazardZones.join('; ') || 'None'}`,
      ]
        .map((cell) => neutralizeCsvCell(cell))
        .join(',')
    );
  }

  return rows.join('\n');
}
