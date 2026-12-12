import { describe, expect, it } from "vitest";
import { parsePostedStudyArea } from "@/utils/postedStudyArea";

const point = {
  type: "Feature",
  properties: {},
  geometry: { type: "Point", coordinates: [-107.971802, 36.048799] },
};
const polygon = {
  type: "Polygon",
  coordinates: [
    [
      [-108, 36],
      [-107, 36],
      [-107, 37],
      [-108, 36],
    ],
  ],
};

// The body CyberSW's "View in SKOPE" sent on 2026-12-11: a four-corner
// polygon wrapped as a one-part MultiPolygon.
const cyberswRing = [
  [-111.53320312500001, 35.10193405724608],
  [-111.37939453125001, 34.41597338448189],
  [-110.830078125, 34.813803317113155],
  [-110.98388671875001, 35.53222622770337],
  [-111.53320312500001, 35.10193405724608],
];
const cyberswArea = {
  properties: {},
  type: "Feature",
  geometry: { type: "MultiPolygon", coordinates: [[cyberswRing]] },
};

describe("posted study areas", () => {
  it("accepts CyberSW's MultiPolygon form post as a polygon", () => {
    const body = new URLSearchParams({
      studyArea: JSON.stringify(cyberswArea),
    }).toString();
    expect(parsePostedStudyArea(body)).toEqual({
      ...cyberswArea,
      geometry: { type: "Polygon", coordinates: [cyberswRing] },
    });
  });

  it("keeps a MultiPolygon of several parts", () => {
    const geometry = {
      type: "MultiPolygon",
      coordinates: [polygon.coordinates, polygon.coordinates],
    };
    expect(
      parsePostedStudyArea(JSON.stringify({ studyArea: geometry })),
    ).toEqual({ type: "Feature", properties: {}, geometry });
  });

  it.each([
    ["", "no studyArea"],
    ["studyArea=oops", "not valid JSON"],
    [
      `studyArea=${JSON.stringify({ type: "Point", coordinates: [181, 0] })}`,
      "longitude",
    ],
  ])("says why it rejects %j", (body, reason) => {
    expect(() => parsePostedStudyArea(body)).toThrow(reason);
  });

  it("accepts the original CyberSW curl body regardless of its Content-Type", () => {
    expect(parsePostedStudyArea(`studyArea=${JSON.stringify(point)}`)).toEqual(
      point,
    );
  });

  it("decodes a browser form without losing special characters in properties", () => {
    const feature = { ...point, properties: { name: "A+B & C </script>" } };
    const body = new URLSearchParams({ studyArea: JSON.stringify(feature) });
    expect(parsePostedStudyArea(body.toString())).toEqual(feature);
  });

  it.each([point, JSON.stringify(point)])(
    "accepts a JSON studyArea field (%j)",
    (studyArea) => {
      expect(parsePostedStudyArea(JSON.stringify({ studyArea }))).toEqual(
        point,
      );
    },
  );

  it("normalizes a polygon geometry and a single-feature collection", () => {
    expect(
      parsePostedStudyArea(JSON.stringify({ studyArea: polygon })),
    ).toEqual({
      type: "Feature",
      properties: {},
      geometry: polygon,
    });
    expect(
      parsePostedStudyArea(
        JSON.stringify({
          studyArea: {
            type: "FeatureCollection",
            features: [point],
          },
        }),
      ),
    ).toEqual(point);
  });

  it.each([
    "",
    "studyArea=oops",
    "{}",
    "studyArea=null",
    JSON.stringify({
      studyArea: {
        type: "FeatureCollection",
        features: [point, point],
      },
    }),
    JSON.stringify({ studyArea: { type: "Point", coordinates: [] } }),
  ])(
    "rejects missing, malformed, empty, or multiple study features (%s)",
    (body) => expect(() => parsePostedStudyArea(body)).toThrow(),
  );
});
