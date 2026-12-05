import { expect, it } from "vitest";
import { wrapLongitudes } from "@/utils/maplibre/geometry";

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

it("moves the whole shape, so one that crosses ±180 is not torn apart", () => {
  const drawn = polygon([
    [525, 0],
    [545, 0],
    [545, 10],
    [525, 0],
  ]);
  expect(wrapLongitudes(drawn)).toEqual(
    polygon([
      [165, 0],
      [185, 0],
      [185, 10],
      [165, 0],
    ]),
  );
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
