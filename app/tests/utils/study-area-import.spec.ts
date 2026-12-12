import { describe, expect, it } from "vitest";
import { parseImportedStudyArea, singlePartAsPolygon } from "@/utils/studyArea";
import savedRequest from "@/tests/fixtures/saved-analysis-multipolygon.json";
import { parseSavedAnalysis } from "@/utils/savedAnalysis";

const point = { type: "Point", coordinates: [-108, 37] };
const ring = [
  [-109, 36],
  [-108, 36],
  [-108, 37],
  [-109, 36],
];
const polygon = { type: "Polygon", coordinates: [ring] };
const multipolygon = { type: "MultiPolygon", coordinates: [[ring], [ring]] };

describe("study-area imports", () => {
  it.each([point, polygon, multipolygon])(
    "wraps a valid %j geometry as one feature",
    (geometry) => {
      expect(parseImportedStudyArea(geometry)).toEqual({
        type: "Feature",
        properties: {},
        geometry,
      });
    },
  );

  it("accepts the companion study-area.geojson from a downloaded analysis", () => {
    expect(parseImportedStudyArea(savedRequest.selected_area)).toEqual(
      savedRequest.selected_area,
    );
  });

  it.each([point, polygon, multipolygon])(
    "uses the same geometry rules for saved requests and GeoJSON uploads: %j",
    (geometry) => {
      const feature = { type: "Feature", properties: {}, geometry };
      for (const area of [
        feature,
        { type: "FeatureCollection", features: [feature] },
      ]) {
        expect(
          parseSavedAnalysis({ ...savedRequest, selected_area: area })
            .selected_area,
        ).toEqual(area);
        expect(parseImportedStudyArea(area)).toEqual(feature);
      }
    },
  );

  it.each([
    { type: "Point", coordinates: [181, 0] },
    {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ],
      ],
    },
    { type: "MultiPolygon", coordinates: [[ring], [ring.slice(0, 3)]] },
  ])("rejects invalid geometry through both entry points: %j", (geometry) => {
    const area = { type: "Feature", properties: {}, geometry };
    expect(() => parseImportedStudyArea(area)).toThrow();
    expect(() =>
      parseSavedAnalysis({ ...savedRequest, selected_area: area }),
    ).toThrow();
  });

  it("preserves feature metadata and unwraps a one-feature collection", () => {
    const feature = {
      type: "Feature",
      properties: { name: "Study area" },
      geometry: point,
    };
    expect(parseImportedStudyArea(feature)).toEqual(feature);
    expect(
      parseImportedStudyArea({
        type: "FeatureCollection",
        features: [feature],
      }),
    ).toEqual(feature);
  });

  it("accepts a polygon with a closed interior ring", () => {
    const geometry = {
      ...polygon,
      coordinates: [
        ring,
        [
          [-108.8, 36.2],
          [-108.6, 36.2],
          [-108.6, 36.3],
          [-108.8, 36.2],
        ],
      ],
    };
    expect(parseImportedStudyArea(geometry)).toEqual(
      expect.objectContaining({ geometry }),
    );
  });

  it.each([
    null,
    {},
    [],
    { type: "Feature", geometry: null },
    { type: "FeatureCollection", features: [] },
    { type: "FeatureCollection", features: [point] },
    {
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: point },
        { type: "Feature", geometry: point },
      ],
    },
    {
      type: "LineString",
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    },
    { type: "Point", coordinates: [] },
    { type: "Point", coordinates: [181, 0] },
    { type: "Point", coordinates: [0, -91] },
    { type: "Point", coordinates: [NaN, 0] },
    { type: "Point", coordinates: [0, Infinity] },
    { type: "Point", coordinates: ["0", 0] },
    { type: "Polygon", coordinates: [] },
    { type: "Polygon", coordinates: [ring.slice(0, 3)] },
    { type: "Polygon", coordinates: [[...ring.slice(0, 3), [-110, 36]]] },
    { type: "Polygon", coordinates: [ring, []] },
    { type: "MultiPolygon", coordinates: [] },
    { type: "MultiPolygon", coordinates: [[ring], []] },
    { type: "MultiPolygon", coordinates: [[ring], [ring.slice(0, 3)]] },
    { type: "MultiPolygon", coordinates: [[ring], [ring, []]] },
    {
      type: "MultiPolygon",
      coordinates: [
        [ring],
        [
          [
            [0, 0],
            [1, 0],
            [181, 1],
            [0, 0],
          ],
        ],
      ],
    },
    {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [0, 0],
          [0, 0],
          [0, 0],
        ],
      ],
    },
  ])("rejects invalid or unsupported geometry: %j", (input) => {
    expect(() => parseImportedStudyArea(input)).toThrow();
  });
});

describe("one-part multipolygons", () => {
  const onePart = { type: "MultiPolygon", coordinates: [[ring]] };

  it("become a polygon, as a feature or a bare geometry", () => {
    const feature = {
      type: "Feature",
      properties: { name: "Study area" },
      geometry: onePart,
    };
    expect(singlePartAsPolygon(feature)).toEqual({
      ...feature,
      geometry: polygon,
    });
    expect(singlePartAsPolygon(onePart)).toEqual(polygon);
  });

  it("keep interior rings", () => {
    const hole = [
      [-108.8, 36.2],
      [-108.6, 36.2],
      [-108.6, 36.3],
      [-108.8, 36.2],
    ];
    expect(
      singlePartAsPolygon({
        type: "MultiPolygon",
        coordinates: [[ring, hole]],
      }),
    ).toEqual({ type: "Polygon", coordinates: [ring, hole] });
  });

  it.each([point, polygon, multipolygon, null])(
    "leave anything else as it is: %j",
    (geometry) => {
      expect(singlePartAsPolygon(geometry)).toBe(geometry);
    },
  );

  it("stay as saved in a saved analysis", () => {
    const saved = savedRequest.selected_area.geometry;
    expect([saved.type, saved.coordinates.length]).toEqual(["MultiPolygon", 1]);
    expect(parseSavedAnalysis(savedRequest).selected_area).toEqual(
      savedRequest.selected_area,
    );
  });
});
