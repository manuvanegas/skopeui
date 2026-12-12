import { Buffer } from "node:buffer";
import { FEEDBACK_ENVELOPE_TYPE } from "../../utils/bugReport";
import {
  feedbackDestination,
  feedbackEnvelope,
  MAX_FEEDBACK_BYTES,
} from "../utils/feedbackEnvelope";

export default defineEventHandler(async (event) => {
  const dsn = useRuntimeConfig(event).public.sentryDsn;
  if (!dsn)
    throw createError({
      statusCode: 503,
      statusMessage: "Feedback is disabled",
    });

  const fetchSite = getRequestHeader(event, "sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin")
    throw createError({ statusCode: 403 });
  if (
    getRequestHeader(event, "content-type") !== FEEDBACK_ENVELOPE_TYPE ||
    getRequestHeader(event, "content-encoding")
  )
    throw createError({ statusCode: 415 });
  if (Number(getRequestHeader(event, "content-length")) > MAX_FEEDBACK_BYTES)
    throw createError({ statusCode: 413 });

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of event.node.req.iterator({
    destroyOnReturn: false,
  })) {
    size += chunk.length;
    if (size > MAX_FEEDBACK_BYTES) throw createError({ statusCode: 413 });
    chunks.push(chunk);
  }

  let body: Buffer<ArrayBuffer>;
  try {
    body = feedbackEnvelope(Buffer.concat(chunks, size));
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid feedback envelope",
    });
  }

  let response: Response;
  try {
    response = await fetch(feedbackDestination(dsn), {
      method: "POST",
      headers: { "Content-Type": FEEDBACK_ENVELOPE_TYPE },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: "Feedback service unavailable",
    });
  }

  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    if (retryAfter) event.node.res.setHeader("Retry-After", retryAfter);
    throw createError({ statusCode: 429 });
  }
  if (!response.ok)
    throw createError({
      statusCode: 502,
      statusMessage: "Feedback service rejected the report",
    });

  setResponseStatus(event, 204);
  return null;
});
