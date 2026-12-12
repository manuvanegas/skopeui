import { parseImportedStudyArea, singlePartAsPolygon } from "./studyArea";

/** CyberSW historically sends form data even with a JSON Content-Type. The
 *  area follows the GeoJSON upload rules. */
export function parsePostedStudyArea(body: string): unknown {
  let data: unknown;
  try {
    data = body.trim().startsWith("{")
      ? JSON.parse(body).studyArea
      : new URLSearchParams(body).get("studyArea");
    if (typeof data === "string") data = JSON.parse(data);
  } catch {
    throw new Error("studyArea is not valid JSON.");
  }
  if (data == null) throw new Error("The request has no studyArea.");
  return singlePartAsPolygon(parseImportedStudyArea(data));
}
