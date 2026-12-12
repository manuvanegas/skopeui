import { Buffer } from "node:buffer";
import {
  MAX_DIAGNOSTICS_BYTES,
  MAX_SCREENSHOT_BYTES,
} from "../../utils/bugReport";

const MAX_EVENT_BYTES = 64 * 1024;
const MAX_HEADER_BYTES = 4 * 1024;
export const MAX_FEEDBACK_BYTES =
  MAX_DIAGNOSTICS_BYTES +
  MAX_SCREENSHOT_BYTES +
  MAX_EVENT_BYTES +
  4 * MAX_HEADER_BYTES +
  8;

export function feedbackDestination(dsn: string): URL {
  const url = new URL(dsn);
  const project = url.pathname.match(/^(.*)\/(\d+)\/?$/);
  if (url.protocol !== "https:" || !url.username || !project)
    throw new Error("Invalid feedback DSN");
  const endpoint = new URL(
    `${url.origin}${project[1]}/api/${project[2]}/envelope/`,
  );
  endpoint.searchParams.set("sentry_key", decodeURIComponent(url.username));
  endpoint.searchParams.set("sentry_version", "7");
  return endpoint;
}

/** Accept one feedback event and its attachments. Replace the client envelope header. */
export function feedbackEnvelope(body: Buffer): Buffer<ArrayBuffer> {
  let offset = 0;
  function invalid(): never {
    throw new Error("Invalid feedback envelope");
  }
  function line(maxBytes: number) {
    const end = body.indexOf(10, offset);
    if (end <= offset || end - offset > maxBytes) invalid();
    const value = JSON.parse(body.toString("utf8", offset, end));
    offset = end + 1;
    return value;
  }
  function attachment(
    header: { length?: number },
    filename: string,
    contentType: string,
    maxBytes: number,
  ) {
    const length = header.length;
    if (
      length == null ||
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > maxBytes
    )
      invalid();
    const end = offset + length;
    if (end > body.length || (end < body.length && body[end] !== 10)) invalid();
    const itemHeader = {
      type: "attachment",
      filename,
      content_type: contentType,
      length,
    };
    const parts = [
      Buffer.from(`\n${JSON.stringify(itemHeader)}\n`),
      body.subarray(offset, end),
    ];
    offset = end + 1;
    return parts;
  }

  const header = line(MAX_HEADER_BYTES);
  const eventHeader = line(MAX_HEADER_BYTES);
  const event = line(MAX_EVENT_BYTES);
  const eventId = header?.event_id;
  const message = event?.contexts?.feedback?.message;
  if (
    typeof eventId !== "string" ||
    !/^[0-9a-f]{32}$/.test(eventId) ||
    eventHeader?.type !== "feedback" ||
    event?.type !== "feedback" ||
    event.event_id !== eventId ||
    typeof message !== "string" ||
    !message.trim() ||
    message.length > 8000
  )
    invalid();

  const diagnosticsHeader = line(MAX_HEADER_BYTES);
  if (
    diagnosticsHeader?.type !== "attachment" ||
    diagnosticsHeader.filename !== "skope-diagnostics.json" ||
    diagnosticsHeader.content_type !== "application/json"
  )
    invalid();
  const parts = [
    Buffer.from(
      `${JSON.stringify({ event_id: eventId })}\n{"type":"feedback"}\n${JSON.stringify(event)}`,
    ),
    ...attachment(
      diagnosticsHeader,
      "skope-diagnostics.json",
      "application/json",
      MAX_DIAGNOSTICS_BYTES,
    ),
  ];
  if (offset < body.length) {
    const screenshotHeader = line(MAX_HEADER_BYTES);
    const filename = screenshotHeader?.filename;
    const contentType = screenshotHeader?.content_type;
    if (
      screenshotHeader?.type !== "attachment" ||
      typeof filename !== "string" ||
      !/^screenshot\.(png|jpeg|webp)$/.test(filename) ||
      contentType !== `image/${filename.split(".")[1]}`
    )
      invalid();
    parts.push(
      ...attachment(
        screenshotHeader,
        filename,
        contentType,
        MAX_SCREENSHOT_BYTES,
      ),
    );
  }
  if (offset < body.length) invalid();
  return Buffer.concat(parts);
}
