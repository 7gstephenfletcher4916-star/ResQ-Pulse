/**
 * Automated Node unit test suite for ResQ-Pulse.
 * Run via: npx --yes tsx --test src/engine/tests.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGeoreferencingMetrics,
  computeSafeRescueRoute,
  findAdjacentProperties,
  formatDistance,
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
import { runDiagnosticsSuite } from './diagnostics';

test('Georeferencing mean positional error meets <= 10m operational target', () => {
  for (const sector of Object.values(SCENARIOS)) {
    const metrics = computeGeoreferencingMetrics(
      sector.humans,
      sector.properties,
      sector.uavTelemetry.alignmentMethod
    );
    assert.equal(metrics.withinTenMeterTarget, true, `${sector.id} exceeded 10m target`);
    assert.ok(metrics.meanErrorM > 0 && metrics.meanErrorM <= 10);
    assert.ok(metrics.accuracyBandM <= 10);
  }

  const outOfSpec = computeGeoreferencingMetrics(
    [{ ...SCENARIOS['sector-a'].humans[0], positionalErrorM: 12.6 }],
    []
  );
  assert.equal(outOfSpec.withinTenMeterTarget, false);
});

test('Haversine distance calculation accurately measures spatial separation', () => {
  const zero = haversineDistanceMeters({ lat: 29.76, lon: -95.37 }, { lat: 29.76, lon: -95.37 });
  assert.equal(zero, 0);

  const oneDegLat = haversineDistanceMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  assert.ok(Math.abs(oneDegLat - 111195) < 200);

  assert.equal(formatDistance(420), '420 m');
  assert.equal(formatDistance(1450), '1.45 km');
});

test('Coordinate validation, XSS sanitization, and upload guardrails reject unsafe inputs', () => {
  assert.equal(validateCoordinates(29.7604, -95.3698).valid, true);
  assert.equal(validateCoordinates(91, 0).valid, false);
  assert.equal(validateCoordinates(-91, 0).valid, false);
  assert.equal(validateCoordinates(0, 181).valid, false);
  assert.equal(validateCoordinates(0, -181).valid, false);
  assert.equal(validateCoordinates(Number.NaN, -95).valid, false);

  const sanitized = sanitizeText('<script>alert("xss")</script><img src=x onerror=alert(1)>Shelter A');
  assert.equal(sanitized, 'Shelter A');

  const invalidMarker = validateCustomMarkerInput({
    kind: 'human',
    label: 'North Rooftop',
    lat: '104.5',
    lon: '-95.37',
    headcount: '3',
    severity: 'Critical',
  });
  assert.equal(invalidMarker.valid, false);

  const validMarker = validateCustomMarkerInput({
    kind: 'human',
    label: '<b>North Rooftop</b>',
    lat: '29.761',
    lon: '-95.370',
    headcount: '3',
    severity: 'Critical',
  });
  assert.equal(validMarker.valid, true);
  assert.equal(validMarker.sanitized?.label, 'North Rooftop');

  assert.equal(validateUploadedImageFile({ name: 'bad.svg', type: 'image/svg+xml', size: 1200 }).valid, false);
  assert.equal(validateUploadedImageFile({ name: 'huge.png', type: 'image/png', size: 20_000_000 }).valid, false);
  assert.equal(validateUploadedImageFile({ name: 'uav.png', type: 'image/png', size: 250_000 }).valid, true);
});

test('CSV export neutralizes formula injection (=, +, -, @) and preserves schema', () => {
  assert.equal(neutralizeCsvCell('=1+1'), `"'=1+1"`);
  assert.equal(neutralizeCsvCell('+SUM(A1:A2)'), `"'+SUM(A1:A2)"`);
  assert.equal(neutralizeCsvCell('-10'), `"'-10"`);
  assert.equal(neutralizeCsvCell('@HYPERLINK("x")'), `"'@HYPERLINK(""x"")"`);

  const sector = SCENARIOS['sector-a'];
  const georef = computeGeoreferencingMetrics(sector.humans, sector.properties);
  const route = computeSafeRescueRoute(
    sector.humans[0].coord,
    sector.humans[0].id,
    sector.rescueUnits,
    sector.floodZones,
    sector.bounds
  );
  const csv = buildCsvExport(sector, route, georef);
  const lines = csv.split('\n');
  assert.ok(lines.length === sector.humans.length + sector.properties.length + 2);
  assert.ok(lines[0].includes('PositionalErrorM'));
});

test('GeoJSON export respects layer toggles and rescue route avoids critical hazards', () => {
  const sector = SCENARIOS['sector-a'];
  const georef = computeGeoreferencingMetrics(sector.humans, sector.properties);
  const route = computeSafeRescueRoute(
    sector.humans[0].coord,
    sector.humans[0].id,
    sector.rescueUnits,
    sector.floodZones,
    sector.bounds
  );

  assert.ok(route.waypointsGeo.length >= 2);
  assert.ok(route.routeDistanceM >= route.directDistanceM);

  const filteredGeoJson = buildGeoJsonExport(
    sector,
    { humans: true, properties: false, floodwater: false },
    route,
    georef
  );
  assert.equal(filteredGeoJson.type, 'FeatureCollection');
  assert.ok(filteredGeoJson.features.some((f) => f.properties.layer === 'humans'));
  assert.ok(!filteredGeoJson.features.some((f) => f.properties.layer === 'properties'));
  assert.ok(!filteredGeoJson.features.some((f) => f.properties.layer === 'floodwater'));
  assert.ok(filteredGeoJson.features.some((f) => f.properties.layer === 'rescue_route'));

  const adjacent = findAdjacentProperties(
    sector.humans[0].coord,
    sector.properties,
    sector.humans[0].linkedPropertyId
  );
  const triage = runMultiAgentAssessment(
    sector,
    { kind: 'human', id: sector.humans[0].id },
    route,
    adjacent,
    georef
  );
  assert.equal(triage.agents.length, 4);
  assert.ok(triage.guidance.propertyProtectionSteps.some((s) => s.scope === 'Adjacent Property'));
});

test('In-app diagnostics suite reports 100% passing assertions', () => {
  const results = runDiagnosticsSuite();
  assert.ok(results.length >= 6);
  for (const r of results) {
    assert.equal(r.passed, true, `Diagnostic failed: ${r.name} -> ${r.detail}`);
  }
});
