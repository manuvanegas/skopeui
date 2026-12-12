import { parsePostedStudyArea } from "../../utils/postedStudyArea";

export default defineEventHandler(async (event) => {
  if (
    event.method !== "POST" ||
    !/^\/dataset\/\w+\/?$/.test(getRequestURL(event).pathname)
  )
    return;

  try {
    const body = await readRawBody(event);
    event.context.postedStudyArea = parsePostedStudyArea(body || "");
  } catch (error) {
    // The status line holds only Latin-1 text, so the reason, which can
    // contain "−", goes in the message; the error page shows both.
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid study area",
      message:
        `The study area could not be opened. ${error instanceof Error ? error.message : ""}`.trim(),
    });
  }
  // Continue rendering the dataset page. Nuxt carries the feature to the
  // browser in its escaped payload, without cookies or shared server state.
  setResponseHeader(event, "Cache-Control", "no-store");
});
