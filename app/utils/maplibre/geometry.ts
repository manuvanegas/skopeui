import { bbox, toMercator, toWgs84 } from "@turf/turf";
import type { FeatureCollection } from "geojson";
import type { Bbox } from "@/composables/useMapInitialViewport";

export function emptyFeatureCollection() {
  return { type: "FeatureCollection", features: [] as any[] };
}

export function mapExtentPolygon([west, south, east, north]: Bbox): any {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [west, south],
              [east, south],
              [east, north],
              [west, north],
              [west, south],
            ],
          ],
        },
      },
    ],
  };
}

export function normalizeGeoJson(geoJson: any): any {
  if (!geoJson) return null;
  if (geoJson.type === "FeatureCollection") return geoJson;
  if (geoJson.type === "Feature")
    return { type: "FeatureCollection", features: [geoJson] };
  if (geoJson.type && geoJson.coordinates) {
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: geoJson,
        },
      ],
    };
  }
  return null;
}

type FitBounds = [[number, number], [number, number]];

function geometryExtent(features: FeatureCollection): FitBounds {
  const [west, south, east, north] = bbox(features, { recompute: true });
  return [
    [west, south],
    [east, north],
  ];
}

// Fit symmetric bounds around the center of the fill in map (Mercator) space.
export function studyAreaFitBounds(features: FeatureCollection): FitBounds {
  const geometry = features.features[0]?.geometry;
  if (
    features.features.length !== 1 ||
    !geometry ||
    (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")
  )
    return geometryExtent(features);

  const projected = toMercator(geometry);
  const polygons =
    projected.type === "Polygon"
      ? [projected.coordinates]
      : projected.coordinates;
  const [left, bottom, right, top] = bbox(projected, { recompute: true });
  let totalTwiceArea = 0;
  let momentX = 0;
  let momentY = 0;
  for (const rings of polygons) {
    for (const [index, ring] of rings.entries()) {
      let twiceArea = 0;
      let sumX = 0;
      let sumY = 0;
      // Translate to a local origin to retain precision for small study areas.
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1]!;
        const b = ring[i]!;
        const ax = a[0]! - left;
        const ay = a[1]! - bottom;
        const bx = b[0]! - left;
        const by = b[1]! - bottom;
        const cross = ax * by - bx * ay;
        twiceArea += cross;
        sumX += (ax + bx) * cross;
        sumY += (ay + by) * cross;
      }
      // Exterior rings add mass and holes remove it, regardless of winding.
      const sign = (index === 0 ? 1 : -1) * Math.sign(twiceArea);
      totalTwiceArea += sign * twiceArea;
      momentX += sign * sumX;
      momentY += sign * sumY;
    }
  }
  if (!(totalTwiceArea > 0)) return geometryExtent(features);
  const x = left + momentX / (3 * totalTwiceArea);
  const y = bottom + momentY / (3 * totalTwiceArea);
  const dx = Math.max(x - left, right - x);
  const dy = Math.max(y - bottom, top - y);
  return [toWgs84([x - dx, y - dy]), toWgs84([x + dx, y + dy])] as FitBounds;
}
