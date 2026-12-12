import {
  area,
  bbox,
  bboxPolygon,
  featureCollection,
  intersect,
  multiPolygon,
  polygon,
  toMercator,
  toWgs84,
  union,
} from "@turf/turf";
import type {
  Feature,
  FeatureCollection,
  MultiPolygon,
  Polygon,
} from "geojson";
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
type Position = number[];

function geometryExtent(features: FeatureCollection): FitBounds {
  const [west, south, east, north] = bbox(features, { recompute: true });
  return [
    [west, south],
    [east, north],
  ];
}

// Pieces of a shape cut at ±180 (wrapLongitudes): one reaches -180 and
// another reaches 180. A single piece around the whole world isn't cut.
function isCut(pieces: unknown): boolean {
  if (!Array.isArray(pieces)) return false;
  const reaches = (rings: unknown, seam: number) =>
    Array.isArray(rings) &&
    Array.isArray(rings[0]) &&
    rings[0].some(
      (position) => Array.isArray(position) && position[0] === seam,
    );
  const only = (seam: number) =>
    pieces.some((rings) => reaches(rings, seam) && !reaches(rings, -seam));
  return only(-180) && only(180);
}

/** Whether an area is cut at ±180, so its pieces are at the map's two edges. */
export function isCutAtSeam(geoJson: unknown): boolean {
  return geometriesOf(geoJson).some(
    (geometry) =>
      geometry.type === "MultiPolygon" && isCut(geometry.coordinates),
  );
}

// Geoman drags a polygon by keeping each vertex's distance and bearing from the
// pointer, so a shape cut at ±180 comes back as pieces side by side, inside
// -180..180, where saving has nothing to cut. Merge pieces that meet, so the old
// cut doesn't stay inside the shape. Anything else is returned as it is.
export function mergePieces<T>(geoJson: T): T {
  const area = geoJson as any;
  if (area?.type === "Feature") {
    const geometry = mergePieces(area.geometry);
    return geometry === area.geometry ? geoJson : { ...area, geometry };
  }
  if (area?.type !== "MultiPolygon" || !(area.coordinates?.length > 1))
    return geoJson;
  try {
    const merged = union(
      featureCollection(
        snap(area.coordinates).map((rings: Position[][]) => polygon(rings)),
      ),
    )?.geometry;
    if (!merged) return geoJson;
    const pieces =
      merged.type === "Polygon" ? [merged.coordinates] : merged.coordinates;
    if (pieces.length === area.coordinates.length) return geoJson;
    return (
      pieces.length === 1
        ? { type: "Polygon", coordinates: pieces[0] }
        : { type: "MultiPolygon", coordinates: pieces }
    ) as T;
  } catch {
    // If the pieces can't be merged (malformed positions, say), they are
    // saved as Geoman reported them.
    return geoJson;
  }
}

// The map shows one world, so the pieces of a shape cut at ±180 are at its two
// edges, and no view shows both at once. Fit the larger piece; the map says
// where the rest is.
function largestPieceIfCut(
  geometry: Polygon | MultiPolygon,
): Polygon | MultiPolygon {
  if (geometry.type !== "MultiPolygon" || !isCut(geometry.coordinates))
    return geometry;
  const pieces = geometry.coordinates;
  let largest = pieces[0]!;
  let largestArea = -1;
  for (const rings of pieces) {
    const pieceArea = area(polygon(rings));
    if (pieceArea > largestArea) [largest, largestArea] = [rings, pieceArea];
  }
  return { type: "Polygon", coordinates: largest };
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

  const projected = toMercator(largestPieceIfCut(geometry));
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

// A position is the innermost array, whatever it holds: stored or posted areas
// may have malformed positions, which are passed over, not thrown on.
function eachPosition(coordinates: any, visit: (position: Position) => void) {
  if (!Array.isArray(coordinates)) return;
  if (!Array.isArray(coordinates[0])) {
    visit(coordinates);
    return;
  }
  for (const child of coordinates) eachPosition(child, visit);
}

function geometriesOf(geoJson: any): any[] {
  if (geoJson?.type === "FeatureCollection")
    return (geoJson.features ?? []).flatMap(geometriesOf);
  if (geoJson?.type === "Feature") return geometriesOf(geoJson.geometry);
  return geoJson?.coordinates ? [geoJson] : [];
}

// One pass, without spreading: an imported ring may have more positions than
// a function call takes arguments.
function longitudeRange(geometries: any[]): [number, number] | null {
  let west = Infinity;
  let east = -Infinity;
  for (const geometry of geometries)
    eachPosition(geometry.coordinates, ([longitude]) => {
      if (!Number.isFinite(longitude)) return;
      west = Math.min(west, longitude!);
      east = Math.max(east, longitude!);
    });
  return west <= east ? [west, east] : null;
}

function inRange(longitude: number) {
  return longitude >= -180 && longitude <= 180;
}

// Clipping needs edges that meet to match exactly, and Geoman's trigonometry
// leaves them about 1e-14° apart: they then stay apart, or the clip throws.
// Snap positions to 1e-9° (about 0.1 mm) before clipping.
function snap(coordinates: any): any {
  if (!Array.isArray(coordinates)) return coordinates;
  if (!Array.isArray(coordinates[0]))
    return coordinates.map((value) =>
      typeof value === "number" ? Math.round(value * 1e9) / 1e9 : value,
    );
  return coordinates.map(snap);
}

function shiftLongitudes(coordinates: any, shift: number): any {
  if (!Array.isArray(coordinates)) return coordinates;
  if (!Array.isArray(coordinates[0]))
    return typeof coordinates[0] === "number"
      ? [coordinates[0] + shift, ...coordinates.slice(1)]
      : coordinates;
  return coordinates.map((child: any) => shiftLongitudes(child, shift));
}

function wrapPosition(position: Position): Position {
  const [longitude, ...rest] = position;
  if (!Number.isFinite(longitude) || inRange(longitude!)) return position;
  return [longitude! - 360 * Math.round(longitude! / 360), ...rest];
}

// Cut polygons at ±180 and move each piece into -180..180. Edges are straight
// in longitude and latitude, so the cut along a meridian is exact. Pieces that
// meet once moved are merged, so a cut from an earlier save, which a drag has
// moved off the seam, doesn't stay inside the shape.
function splitAtSeam(
  polygons: Position[][][],
  [west, east]: [number, number],
): Position[][][] {
  const shape = multiPolygon(snap(polygons));
  const pieces: Feature<Polygon>[] = [];
  const last = Math.round(east / 360);
  for (let turns = Math.round(west / 360); turns <= last; turns++) {
    const center = 360 * turns;
    const band = bboxPolygon([center - 180, -90, center + 180, 90]);
    const part = intersect(
      featureCollection<Polygon | MultiPolygon>([shape, band]),
    )?.geometry;
    if (!part) continue;
    const parts =
      part.type === "Polygon" ? [part.coordinates] : part.coordinates;
    for (const rings of parts)
      pieces.push(polygon(shiftLongitudes(rings, -center)));
  }
  if (pieces.length < 2)
    return pieces.map((piece) => piece.geometry.coordinates);
  const merged = union(featureCollection(pieces))?.geometry;
  if (!merged) return [];
  return merged.type === "Polygon" ? [merged.coordinates] : merged.coordinates;
}

function placeGeometry(geometry: any, shift: number) {
  const coordinates = shiftLongitudes(geometry.coordinates, shift);
  if (geometry.type === "Point")
    return {
      geometry: { ...geometry, coordinates: wrapPosition(coordinates) },
    };
  if (geometry.type === "MultiPoint")
    return {
      geometry: { ...geometry, coordinates: coordinates.map(wrapPosition) },
    };
  if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")
    return { geometry: { ...geometry, coordinates } };
  const range = longitudeRange([{ coordinates }]);
  if (!range || (inRange(range[0]) && inRange(range[1])))
    return { geometry: { ...geometry, coordinates } };
  let pieces: Position[][][];
  try {
    pieces = splitAtSeam(
      geometry.type === "Polygon" ? [coordinates] : coordinates,
      range,
    );
  } catch {
    pieces = [];
  }
  if (pieces.length === 0)
    throw new Error("The polygon could not be split at the 180° meridian.");
  return {
    split: true,
    geometry:
      pieces.length === 1
        ? { type: "Polygon", coordinates: pieces[0] }
        : { type: "MultiPolygon", coordinates: pieces },
  };
}

// Geoman keeps a circle's or rectangle's center in properties, to place its
// handle when the shape is edited again. Keep it in the copy nearest the shape.
// A split shape is no longer a circle or rectangle, so Geoman's own properties
// go, and it is edited as a polygon.
function placeProperties(properties: any, split: boolean, middle: number) {
  if (!properties) return properties;
  if (split)
    return Object.fromEntries(
      Object.entries(properties).filter(([key]) => !key.startsWith("__gm_")),
    );
  const center = properties.__gm_center;
  if (!Array.isArray(center) || !Number.isFinite(center[0])) return properties;
  const longitude = center[0] - 360 * Math.round((center[0] - middle) / 360);
  return longitude === center[0]
    ? properties
    : { ...properties, __gm_center: [longitude, ...center.slice(1)] };
}

function place(geoJson: any, shift: number, middle: number): any {
  if (geoJson?.type === "FeatureCollection")
    return {
      ...geoJson,
      features: geoJson.features.map((f: any) => place(f, shift, middle)),
    };
  if (geoJson?.type === "Feature") {
    if (!geoJson.geometry?.coordinates) return geoJson;
    const { geometry, split = false } = placeGeometry(geoJson.geometry, shift);
    return {
      ...geoJson,
      geometry,
      properties: placeProperties(geoJson.properties, split, middle),
    };
  }
  return geoJson?.coordinates
    ? placeGeometry(geoJson, shift).geometry
    : geoJson;
}

// Longitudes past ±180 come from a shape dragged past the map's edge, a posted
// area, or one saved by an earlier version, which repeated the world sideways
// and saved positions in the copy a shape was drawn on (longitude -468, say).
// Move the whole shape by whole turns so its middle lands in -180..180, then
// cut any polygon that still crosses ±180 into pieces on either side.
// A shape already in -180..180 is returned as it is, so a point at 180 stays.
export function wrapLongitudes<T>(geoJson: T): T {
  const range = longitudeRange(geometriesOf(geoJson));
  if (!range || (inRange(range[0]) && inRange(range[1]))) return geoJson;
  // Legacy selections can be many world copies away. Only their span
  // determines how many bands clipping would have to visit.
  if (
    range[1] - range[0] > 360 ||
    !range.every((lon) => Number.isSafeInteger(Math.round(lon / 360)))
  )
    throw new Error("The study area exceeds the supported map extent.");
  const middle = range[0] + (range[1] - range[0]) / 2;
  const shift = -360 * Math.round(middle / 360);
  return place(geoJson, shift, middle + shift);
}
