import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  feedbackDestination,
  feedbackEnvelope,
} from "@/server/utils/feedbackEnvelope";
import { MAX_SCREENSHOT_BYTES } from "@/utils/bugReport";

const eventId = "a".repeat(32);
const feedback = JSON.stringify({
  type: "feedback",
  event_id: eventId,
  contexts: { feedback: { message: "Map slider stuck" } },
});
const diagnostics = Buffer.from('{\n  "page": "https://app.openskope.org/"\n}');

function report() {
  return Buffer.concat([
    Buffer.from(
      `${JSON.stringify({ event_id: eventId, dsn: "https://other.example/9" })}\n{"type":"feedback"}\n${feedback}\n`,
    ),
    Buffer.from(
      `${JSON.stringify({ type: "attachment", filename: "skope-diagnostics.json", content_type: "application/json", length: diagnostics.length })}\n`,
    ),
    diagnostics,
  ]);
}

function screenshot(payload: Buffer, length = payload.length) {
  return Buffer.concat([
    Buffer.from(
      `\n{"type":"attachment","filename":"screenshot.png","content_type":"image/png","length":${length}}\n`,
    ),
    payload,
  ]);
}

describe("same-origin feedback envelopes", () => {
  it("uses the configured DSN and discards the client-supplied destination", () => {
    expect(
      feedbackDestination("https://public@example.com/sentry/4").href,
    ).toBe(
      "https://example.com/sentry/api/4/envelope/?sentry_key=public&sentry_version=7",
    );
    expect(feedbackEnvelope(report()).toString()).toBe(
      report().toString().replace(',"dsn":"https://other.example/9"', ""),
    );
  });

  it("preserves binary screenshots with embedded newlines", () => {
    const image = Buffer.from([137, 10, 255, 0, 10, 4]);
    const result = feedbackEnvelope(
      Buffer.concat([report(), screenshot(image)]),
    );
    expect(result.subarray(-image.length).equals(image)).toBe(true);
  });

  it("rejects truncated, oversized, and extra attachment payloads", () => {
    const image = screenshot(Buffer.from([137]));
    for (const payload of [
      screenshot(Buffer.from([137]), 2),
      screenshot(Buffer.from([137]), MAX_SCREENSHOT_BYTES + 1),
      Buffer.concat([image, image]),
    ])
      expect(() =>
        feedbackEnvelope(Buffer.concat([report(), payload])),
      ).toThrow();
  });

  it("rejects unrelated Sentry events", () => {
    const event = Buffer.from(
      report().toString().replace('"type":"feedback"', '"type":"transaction"'),
    );
    expect(() => feedbackEnvelope(event)).toThrow();
  });
});
