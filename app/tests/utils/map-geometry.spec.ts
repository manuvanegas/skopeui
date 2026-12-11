import { expect, it } from "vitest";
import geometryContract from "@/tests/fixtures/geometry-contract.json";
import { studyAreaFitBounds, wrapLongitudes } from "@/utils/maplibre/geometry";
import { parseTimeseriesRequest } from "@/utils/savedAnalysis";

function polygon(ring: number[][]) {
  return {
    type: "Feature",
    properties: { name: "kept" },
    geometry: { type: "Polygon", coordinates: [ring] },
  };
}

it("returns a shape already in -180..180 as it is", () => {
  const shape = polygon([
    [-110, 36],
    [-107, 36],
    [-107, 38],
    [-110, 36],
  ]);
  expect(wrapLongitudes(shape)).toBe(shape);
});

it.each([1, -1, 2])("moves a shape drawn %i worlds away back", (turns) => {
  const ring: [number, number][] = [
    [-110, 36],
    [-107, 36],
    [-107, 38],
    [-110, 36],
  ];
  const drawn = polygon(ring.map(([x, y]) => [x + 360 * turns, y]));
  expect(wrapLongitudes(drawn)).toEqual(polygon(ring));
});

it.each([180, -180])("leaves a point on the %i° meridian where it is", (x) => {
  const point = { type: "Point", coordinates: [x, 37] };
  expect(wrapLongitudes(point)).toBe(point);
});

// Drawn one world east, across the seam: 165..185 once moved back.
const acrossTheSeam = {
  type: "Feature",
  properties: { name: "kept", __gm_shape: "rectangle", __gm_center: [535, 5] },
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [525, 0],
        [545, 0],
        [545, 10],
        [525, 0],
      ],
    ],
  },
};
const splitAtTheSeam = geometryContract.cases.find(
  ({ name }) => name === "multipolygon split at the antimeridian",
)!.geometry;

it("cuts a shape that crosses ±180 into pieces on either side", () => {
  const wrapped = wrapLongitudes(acrossTheSeam);

  expect(wrapped.geometry).toEqual(splitAtTheSeam);
  // It's no longer a rectangle for Geoman, but other properties stay.
  expect(wrapped.properties).toEqual({ name: "kept" });
  expect(
    parseTimeseriesRequest({
      ...geometryContract.request,
      selected_area: wrapped,
    }).selected_area,
  ).toEqual(wrapped);
});

it("fits the view to a shape cut at ±180 as one piece, around the seam", () => {
  const [[west], [east]] = studyAreaFitBounds({
    type: "FeatureCollection",
    features: [wrapLongitudes(acrossTheSeam) as any],
  });

  expect(west).toBeGreaterThanOrEqual(165);
  expect(east).toBeGreaterThan(185);
  expect(east).toBeLessThan(195);
});

it("merges the earlier cut when a shape cut at ±180 is dragged", () => {
  const move = (coordinates: any, by: number): any =>
    typeof coordinates[0] === "number"
      ? [coordinates[0] + by, coordinates[1]]
      : coordinates.map((child: any) => move(child, by));
  const drag = (shape: any, by: number) => ({
    ...shape,
    geometry: {
      ...shape.geometry,
      coordinates: move(shape.geometry.coordinates, by),
    },
  });

  // Geoman moves both pieces 10° east; the old cut is now at -170.
  const dragged = wrapLongitudes(drag(wrapLongitudes(acrossTheSeam), 10));

  expect(dragged.geometry).toEqual(
    wrapLongitudes(drag(acrossTheSeam, 10)).geometry,
  );
  expect(dragged.geometry.coordinates).toHaveLength(2);
});

it("fits a shape cut at ±180 whose western piece reaches past 0°", () => {
  const wide = polygon([
    [100, 0],
    [400, 0],
    [400, 5],
    [100, 5],
    [100, 0],
  ]);
  const [[west], [east]] = studyAreaFitBounds({
    type: "FeatureCollection",
    features: [wrapLongitudes(wide) as any],
  });

  expect(west).toBeCloseTo(100);
  expect(east).toBeCloseTo(400);
});

it("leaves a shape it can't cut as it is, without throwing", () => {
  const malformed = {
    type: "Polygon",
    coordinates: [
      [
        [525, 0],
        [545, 0],
        [545, 10],
        [525, 0],
      ],
      [
        [null, 1],
        [530, 1],
        [530, 2],
        [null, 1],
      ],
    ],
  };

  expect(wrapLongitudes(malformed).coordinates[0]).toEqual([
    [165, 0],
    [185, 0],
    [185, 10],
    [165, 0],
  ]);
});

it.each([
  ["Geoman kept in range", -109],
  ["drawn with its shape", -469],
])(
  "keeps a circle's center next to its outline (center %s)",
  (_, centerLongitude) => {
    const ring = Array.from({ length: 9 }, (_, i) => [
      -469 + Math.cos((i * Math.PI) / 4),
      37 + Math.sin((i * Math.PI) / 4),
    ]);
    const drawn = {
      ...polygon(ring),
      properties: { __gm_shape: "circle", __gm_center: [centerLongitude, 37] },
    };

    const wrapped = wrapLongitudes(drawn);

    expect(wrapped.properties).toEqual({
      __gm_shape: "circle",
      __gm_center: [-109, 37],
    });
    expect(wrapped.geometry.coordinates[0]![0]![0]).toBeCloseTo(-108);
  },
);

it("handles a ring with more positions than a function call takes arguments", () => {
  const ring = Array.from({ length: 150_001 }, (_, i) => {
    const angle = (2 * Math.PI * (i % 150_000)) / 150_000;
    return [252 + Math.cos(angle), 37 + Math.sin(angle)];
  });

  const wrapped = wrapLongitudes(polygon(ring));

  expect(wrapped.geometry.coordinates[0]).toHaveLength(150_001);
  expect(wrapped.geometry.coordinates[0]![0]![0]).toBeCloseTo(-107);
});

it("keeps altitudes and moves every geometry of a collection together", () => {
  const drawn = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [250, 5, 7] },
      },
      {
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [240, 0],
                [245, 0],
                [245, 5],
                [240, 0],
              ],
            ],
          ],
        },
      },
    ],
  };
  expect(wrapLongitudes(drawn)).toEqual({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [-110, 5, 7] },
      },
      {
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [-120, 0],
                [-115, 0],
                [-115, 5],
                [-120, 0],
              ],
            ],
          ],
        },
      },
    ],
  });
});

it("does not change the shape Geoman handed over", () => {
  const drawn = { type: "Point", coordinates: [-468, 37] };
  wrapLongitudes(drawn);
  expect(drawn.coordinates).toEqual([-468, 37]);
});

it.each([null, {}, { type: "Point", coordinates: [] }])(
  "leaves a value without positions alone: %j",
  (value) => {
    expect(wrapLongitudes(value)).toBe(value);
  },
);
