import { expect, it } from "vitest";
import { featureCollection, multiPolygon } from "@turf/turf";
import { studyAreaFitBounds } from "@/utils/maplibre/geometry";
import { hasStudyArea } from "@/utils/studyArea";

it.each([
  null,
  false,
  "old data",
  {},
  { type: "FeatureCollection", features: [] },
  { type: "FeatureCollection" },
  { type: "Feature", geometry: null },
  { type: "Point", coordinates: [] },
  { type: "Polygon", coordinates: [[]] },
  { type: "Point", coordinates: [NaN, 0] },
])("does not count an empty or invalid saved value as an area: %j", (area) => {
  expect(hasStudyArea(area)).toBe(false);
});

it.each([
  { type: "Point", coordinates: [-108.5, 37] },
  { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] } },
  {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ],
          ],
        },
      },
    ],
  },
])("recognizes an existing drawable area: %j", (area) => {
  expect(hasStudyArea(area)).toBe(true);
});

it("weights disconnected polygons by filled area and subtracts holes of either winding", () => {
  const rectangle = (west: number, east: number, latitude: number) => [
    [west, -latitude],
    [east, -latitude],
    [east, latitude],
    [west, latitude],
    [west, -latitude],
  ];
  const shell = rectangle(0, 6, 2);
  const hole = rectangle(3, 5, 1);
  const island = rectangle(8, 10, 1);

  for (const interior of [hole, [...hole].reverse()]) {
    const [[west, south], [east, north]] = studyAreaFitBounds(
      featureCollection([multiPolygon([[shell, interior], [island]])]),
    );
    // The equal-sized hole and island move fill five degrees east.
    // Their height is nearly half the shell's at these latitudes.
    expect((west + east) / 2).toBeCloseTo(3 + 5 / 6, 3);
    expect(east).toBeCloseTo(10);
    expect(south).toBeCloseTo(-2);
    expect(north).toBeCloseTo(2);
  }
});
