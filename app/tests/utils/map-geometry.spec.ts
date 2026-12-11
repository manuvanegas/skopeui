import { expect, it } from "vitest";
import geometryContract from "@/tests/fixtures/geometry-contract.json";
import {
  isCutAtSeam,
  mergePieces,
  studyAreaFitBounds,
  wrapLongitudes,
} from "@/utils/maplibre/geometry";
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

// The map shows one world, so the pieces of a cut shape sit at its two edges.
it.each([
  ["the eastern", acrossTheSeam, 165, 185],
  [
    "the western",
    polygon([
      [100, 0],
      [400, 0],
      [400, 5],
      [100, 5],
      [100, 0],
    ]),
    -180,
    40,
  ],
])(
  "fits a shape cut at ±180 to its larger piece, %s one",
  (_, shape, expectedWest, expectedEast) => {
    const [[west], [east]] = studyAreaFitBounds({
      type: "FeatureCollection",
      features: [wrapLongitudes(shape) as any],
    });

    expect(west).toBeCloseTo(expectedWest);
    expect(east).toBeCloseTo(expectedEast);
  },
);

it("finds a shape cut at ±180", () => {
  expect(isCutAtSeam(wrapLongitudes(acrossTheSeam))).toBe(true);
});

it.each([
  ["a point on the 180° meridian", { type: "Point", coordinates: [180, 37] }],
  [
    "a band around the whole world",
    {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [-180, 0],
            [180, 0],
            [180, 5],
            [-180, 5],
            [-180, 0],
          ],
        ],
      ],
    },
  ],
  [
    "pieces that reach only -180",
    {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [-180, 0],
            [-170, 0],
            [-170, 5],
            [-180, 0],
          ],
        ],
        [
          [
            [-100, 0],
            [-90, 0],
            [-90, 5],
            [-100, 0],
          ],
        ],
      ],
    },
  ],
  [
    "malformed pieces",
    { type: "MultiPolygon", coordinates: [null, [[null]], [[[180, 0]]]] },
  ],
  ["no area", null],
])("doesn't take %s for a cut shape", (_, area) => {
  expect(isCutAtSeam(area)).toBe(false);
});

it("fits every piece of a multipolygon that isn't cut at ±180", () => {
  const [[west], [east]] = studyAreaFitBounds({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [-180, 0],
                [-170, 0],
                [-170, 5],
                [-180, 0],
              ],
            ],
            [
              [
                [-100, 0],
                [-90, 0],
                [-90, 5],
                [-100, 0],
              ],
            ],
          ],
        },
      },
    ],
  });

  expect(west).toBeLessThanOrEqual(-180);
  expect(east).toBeGreaterThanOrEqual(-90);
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

  // Both pieces move 10° east, past 180; the old cut is now at -170.
  const dragged = wrapLongitudes(drag(wrapLongitudes(acrossTheSeam), 10));

  expect(dragged.geometry).toEqual(
    wrapLongitudes(drag(acrossTheSeam, 10)).geometry,
  );
  expect(dragged.geometry.coordinates).toHaveLength(2);
});

// What Geoman reported after dragging the rectangle 170..190 × 10..20, saved
// cut at ±180, 15° west: it keeps each vertex's distance and bearing from the
// pointer, so the far piece comes back next to the near one, inside -180..180,
// and the edges they share differ by about 1e-14°.
const draggedBack = {
  type: "MultiPolygon",
  coordinates: [
    [
      [
        [165.00000000000003, 10.000000000000002],
        [175.00000000000003, 9.999999999999998],
        [175.00000000000003, 20],
        [165.00000000000003, 20],
        [165.00000000000003, 10.000000000000002],
      ],
    ],
    [
      [
        [155, 9.999999999999986],
        [165.00000000000003, 10.00000000000001],
        [165.00000000000003, 19.999999999999993],
        [155, 20.000000000000014],
        [155, 9.999999999999986],
      ],
    ],
  ],
};

it("merges the pieces Geoman drags back side by side", () => {
  const merged = mergePieces({
    type: "Feature",
    properties: { kept: true },
    geometry: draggedBack,
  });

  expect(merged.properties).toEqual({ kept: true });
  expect(merged.geometry.type).toBe("Polygon");
  const longitudes = (
    merged.geometry.coordinates as unknown as number[][][]
  )[0]!.map(([longitude]) => longitude!);
  expect(Math.min(...longitudes)).toBeCloseTo(155);
  expect(Math.max(...longitudes)).toBeCloseTo(175);
});

it.each([
  [
    "a polygon",
    polygon([
      [-110, 36],
      [-107, 36],
      [-107, 38],
      [-110, 36],
    ]),
  ],
  ["pieces that don't meet", wrapLongitudes(acrossTheSeam)],
  [
    "malformed pieces",
    { type: "MultiPolygon", coordinates: [[[[null, 1]]], [[[2, 3]]]] },
  ],
])("leaves %s to merge as it is", (_, area) => {
  expect(mergePieces(area)).toBe(area);
});

it("cuts a dragged shape whose shared edges are 1e-14° apart", () => {
  // Reported by a Geoman drag of a rectangle cut at ±180; clipping it unsnapped
  // threw, and it was saved past 180.
  const reported = {
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [175.44502562507012, 42.29178528349378],
          [189.759311442306, 42.288203693864126],
          [189.7742967488155, 58.6289717554652],
          [175.4508794919671, 58.63255561817936],
          [175.44502562507012, 42.29178528349378],
        ],
      ],
      [
        [
          [165.6122447099665, 42.29239601261312],
          [175.44502562507012, 42.291785283493795],
          [175.4508794919671, 58.63255561817933],
          [165.61157874307585, 58.63316675126236],
          [165.6122447099665, 42.29239601261312],
        ],
      ],
    ],
  };

  const saved = wrapLongitudes(mergePieces(reported));

  expect(saved.coordinates).toHaveLength(2);
  for (const [longitude] of saved.coordinates.flat(2))
    expect(Math.abs(longitude!)).toBeLessThanOrEqual(180);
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
