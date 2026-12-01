/**
 * Shared real diagnostic & unit-test assertion runner used both inside the
 * interactive "Run Diagnostics & Unit Tests" modal and by the automated Node test suite.
 */

import type { DiagnosticCheckResult, LayerVisibility } from '../types/disaster';
import {
  computeGeoreferencingMetrics,
  computeSafeRescueRoute,
  findAdjacentProperties,
  haversineDistanceMeters,
} from './geospatial';
import { SCENARIOS } from './scenarios';
import { runMultiAgentAssessment } from './triageAgents';
import {
  buildCsvExport,
  buildGeoJsonExport,
  neutralizeCsvCell,
  sanitizeText,
  validateCoordinates,
  validateCustomMarkerInput,
  validateUploadedImageFile,
} from './validation';

function runCheck(
  id: string,
  category: DiagnosticCheckResult['category'],
  name: string,
  fn: () => string
): DiagnosticCheckResult {
  const start = performance.now();
  try {
    const detail = fn();
    return {
      id,
      category,
      name,
      passed: true,
      detail,
      durationMs: Number((performance.now() - start).toFixed(2)),
    };
  } catch (err) {
    return {
      id,
      category,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
      durationMs: Number((performance.now() - start).toFixed(2)),
    };
  }
}

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * Executes the complete ResQ-Pulse verification suite covering:
 * 1. Georeferencing <= 10m accuracy verification
 * 2. Haversine spatial distance math
 * 3. Input validation, XSS sanitization, and CSV formula neutralization
 * 4. GeoJSON & CSV export schema integrity
 * 5. Layer visibility filtering, safe rescue route pathfinding, and multi-agent triage
 */
export function runDiagnosticsSuite(): DiagnosticCheckResult[] {
  const sectorA = SCENARIOS['sector-a'];
  const sectorB = SCENARIOS['sector-b'];

  return [
    runCheck(
      'diag-georef-a',
      'Georeferencing',
      'Sector A & B Mean Positional Error <= 10m Target',
      () => {
        const metricsA = computeGeoreferencingMetrics(
          sectorA.humans,
          sectorA.properties,
          sectorA.uavTelemetry.alignmentMethod
        );
        const metricsB = computeGeoreferencingMetrics(
          sectorB.humans,
          sectorB.properties,
          sectorB.uavTelemetry.alignmentMethod
        );
        expect(metricsA.withinTenMeterTarget && metricsA.meanErrorM <= 10, `Sector A mean error ${metricsA.meanErrorM}m exceeds 10m`);
        expect(metricsB.withinTenMeterTarget && metricsB.meanErrorM <= 10, `Sector B mean error ${metricsB.meanErrorM}m exceeds 10m`);
        expect(metricsA.sampleCount === sectorA.humans.length + sectorA.properties.length, 'Sample count mismatch');

        // Confirm threshold detector flags > 10m error accurately
        const degraded = computeGeoreferencingMetrics(
          [{ ...sectorA.humans[0], positionalErrorM: 14.2 }],
          []
        );
        expect(degraded.withinTenMeterTarget === false, 'Failed to flag degraded > 10m positional error');

        return `Sector A: ${metricsA.meanErrorM.toFixed(1)}m (±${metricsA.accuracyBandM.toFixed(1)}m), Sector B: ${metricsB.meanErrorM.toFixed(1)}m (±${metricsB.accuracyBandM.toFixed(1)}m); >10m violation properly flagged.`;
      }
    ),

    runCheck(
      'diag-haversine',
      'Spatial Math',
      'Haversine Distance Calculation (Rescue Units -> Victims & Properties)',
      () => {
        // Known reference: 1 degree latitude at equator ~ 111,195 m
        const oneDegLat = haversineDistanceMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
        expect(Math.abs(oneDegLat - 111195) < 200, `Unexpected 1-deg latitude distance: ${oneDegLat}`);

        const zeroDist = haversineDistanceMeters(sectorA.humans[0].coord, sectorA.humans[0].coord);
        expect(zeroDist === 0, `Self-distance should be 0, got ${zeroDist}`);

        const boatToVictim = haversineDistanceMeters(
          sectorA.rescueUnits[0].coord,
          sectorA.humans[0].coord
        );
        expect(boatToVictim > 100 && boatToVictim < 5000, `Boat-to-victim distance out of sector scale: ${boatToVictim}`);

        const adjacent = findAdjacentProperties(
          sectorA.humans[0].coord,
          sectorA.properties,
          sectorA.humans[0].linkedPropertyId
        );
        expect(adjacent.length === sectorA.properties.length, 'Adjacent property list incomplete');
        expect(adjacent[0].isPrimaryOwnerAsset === true, 'Linked victim property should be prioritized first');

        return `1° lat = ${Math.round(oneDegLat)} m; Boat Alpha 1 -> HUM-A1 = ${Math.round(boatToVictim)} m; ${adjacent.length} adjacent assets ranked.`;
      }
    ),

    runCheck(
      'diag-security-coords',
      'Security & Validation',
      'Coordinate Bounds, XSS Sanitization & Upload File Guardrails',
      () => {
        expect(validateCoordinates(29.7604, -95.3698).valid === true, 'Valid coordinate rejected');
        expect(validateCoordinates(95.1, -95.3698).valid === false, 'Out-of-bounds latitude (>90) accepted');
        expect(validateCoordinates(-90.1, 10).valid === false, 'Out-of-bounds latitude (<-90) accepted');
        expect(validateCoordinates(29.7, 181.2).valid === false, 'Out-of-bounds longitude (>180) accepted');
        expect(validateCoordinates(Number.NaN, 0).valid === false, 'NaN coordinate accepted');

        const cleaned = sanitizeText('<script>alert(1)</script><b>Roof</b> javascript:evil()');
        expect(!cleaned.includes('<script>') && !cleaned.includes('<b>') && !cleaned.toLowerCase().includes('javascript:'), `XSS payload survived sanitization: ${cleaned}`);

        const badMarker = validateCustomMarkerInput({
          kind: 'human',
          label: 'Test',
          lat: '125.0',
          lon: '-95.3',
          headcount: '2',
          severity: 'High',
        });
        expect(badMarker.valid === false, 'Out-of-bounds custom marker should be rejected');

        const badUpload = validateUploadedImageFile({ name: 'evil.svg', type: 'image/svg+xml', size: 1024 });
        expect(badUpload.valid === false, 'SVG upload must be blocked');
        const goodUpload = validateUploadedImageFile({ name: 'drone_frame.jpg', type: 'image/jpeg', size: 512000 });
        expect(goodUpload.valid === true, 'Valid JPEG upload rejected');

        return 'Rejected lat=95.1/lon=181.2/NaN, stripped <script>/javascript: payloads, blocked image/svg+xml upload.';
      }
    ),

    runCheck(
      'diag-csv-injection',
      'Security & Validation',
      'CSV Formula Injection Neutralization (=, +, -, @)',
      () => {
        const payloads = ['=CMD|"/C calc"!A0', '+2+3', '-10+2', '@SUM(1+1)'];
        for (const payload of payloads) {
          const cell = neutralizeCsvCell(payload);
          expect(cell.startsWith(`"'`), `CSV injection payload not neutralized: ${cell}`);
        }

        const safeSector = {
          ...sectorA,
          humans: [{ ...sectorA.humans[0], label: '=HYPERLINK("http://evil.test","click")' }],
        };
        const georef = computeGeoreferencingMetrics(safeSector.humans, safeSector.properties);
        const csv = buildCsvExport(safeSector, null, georef);
        expect(csv.includes(`"'=HYPERLINK`), 'Exported CSV did not neutralize leading "=" formula');
        expect(!csv.includes(`"=HYPERLINK`), 'Un-neutralized formula found in exported CSV');

        return 'All =, +, -, @ payloads prefixed with single-quote guard in RFC 4180 CSV output.';
      }
    ),

    runCheck(
      'diag-export-schema',
      'Export Schema',
      'GeoJSON (RFC 7946) & CSV Export Schema Integrity',
      () => {
        const georef = computeGeoreferencingMetrics(sectorA.humans, sectorA.properties);
        const route = computeSafeRescueRoute(
          sectorA.humans[0].coord,
          sectorA.humans[0].id,
          sectorA.rescueUnits,
          sectorA.floodZones,
          sectorA.bounds
        );
        const allLayers: LayerVisibility = { humans: true, properties: true, floodwater: true };
        const geojson = buildGeoJsonExport(sectorA, allLayers, route, georef);

        expect(geojson.type === 'FeatureCollection', 'GeoJSON root type must be FeatureCollection');
        expect(geojson.metadata.withinTenMeterTarget === true, 'GeoJSON metadata missing <=10m pass flag');

        const routeFeature = geojson.features.find((f) => f.properties.layer === 'rescue_route');
        expect(Boolean(routeFeature && routeFeature.geometry.type === 'LineString'), 'GeoJSON missing rescue_route LineString');

        const polyFeature = geojson.features.find((f) => f.properties.layer === 'floodwater');
        expect(Boolean(polyFeature && polyFeature.geometry.type === 'Polygon'), 'GeoJSON missing floodwater Polygon');

        const csv = buildCsvExport(sectorA, route, georef);
        const lines = csv.split('\n');
        expect(lines.length >= sectorA.humans.length + sectorA.properties.length + 2, 'CSV missing detection or route rows');
        expect(lines[0].includes('PositionalErrorM') && lines[0].includes('DistanceToUnitM'), 'CSV missing required telemetry columns');

        return `GeoJSON valid with ${geojson.features.length} features (Points, Polygons, LineString); CSV valid with ${lines.length - 1} data rows.`;
      }
    ),

    runCheck(
      'diag-layers-routing',
      'Routing & Layers',
      'Layer Toggle State Consistency, Safe Rescue Routing & Multi-Agent Triage',
      () => {
        const georef = computeGeoreferencingMetrics(sectorA.humans, sectorA.properties);
        const route = computeSafeRescueRoute(
          sectorA.humans[0].coord,
          sectorA.humans[0].id,
          sectorA.rescueUnits,
          sectorA.floodZones,
          sectorA.bounds
        );

        expect(route.waypointsGeo.length >= 2, 'Route must contain at least 2 waypoints');
        expect(route.routeDistanceM >= route.directDistanceM, 'Safe route distance cannot be shorter than great-circle direct line');
        expect(route.avoidedHazardZones.length >= 1, 'Route must identify avoided hazard zones');

        // Verify layer visibility toggles accurately filter exported features
        const humansOnly = buildGeoJsonExport(
          sectorA,
          { humans: true, properties: false, floodwater: false },
          route,
          georef
        );
        expect(humansOnly.features.some((f) => f.properties.layer === 'humans'), 'Humans layer missing when enabled');
        expect(!humansOnly.features.some((f) => f.properties.layer === 'properties'), 'Properties layer leaked when disabled');
        expect(!humansOnly.features.some((f) => f.properties.layer === 'floodwater'), 'Floodwater layer leaked when disabled');

        const adjacent = findAdjacentProperties(
          sectorA.humans[0].coord,
          sectorA.properties,
          sectorA.humans[0].linkedPropertyId
        );
        const assessment = runMultiAgentAssessment(
          sectorA,
          { kind: 'human', id: sectorA.humans[0].id },
          route,
          adjacent,
          georef
        );
        expect(assessment.agents.length === 4, 'Expected 4 specialized agents');
        expect(assessment.guidance.lifeSafetySteps.length >= 3, 'Expected life-safety extraction steps');
        expect(
          assessment.guidance.propertyProtectionSteps.some((s) => s.scope === 'Adjacent Property'),
          'Expected adjacent property protection guidance'
        );

        return `Safe route via ${route.unit.callsign}: ${route.routeDistanceM} m (${route.waypointsGeo.length} waypoints), 4 agents active, layer filters isolated.`;
      }
    ),
  ];
}
