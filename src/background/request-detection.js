export const promptRequestUrls = [
  "*://chatgpt.com/backend-api/f/conversation",
  "*://chat.openai.com/backend-api/f/conversation"
];

export function readPromptSignal(details) {
  if (details.method !== "POST") return null;

  const bodyText = readRequestBody(details.requestBody);
  if (!bodyText) return null;

  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return null;
  }

  if (body.action !== "next" || !Array.isArray(body.messages)) return null;

  const userMessage = body.messages.find((message) => {
    return message?.author?.role === "user" && message?.content?.content_type;
  });
  if (!userMessage) return null;

  return {
    messageId: userMessage.id || null,
    model: typeof body.model === "string" ? body.model : null
  };
}

function readRequestBody(requestBody) {
  const raw = requestBody?.raw;
  if (!raw || !raw.length) return "";

  const decoder = new TextDecoder("utf-8");
  let text = "";
  for (const part of raw) {
    if (part.bytes) text += decoder.decode(part.bytes, { stream: true });
  }
  text += decoder.decode();
  return text;
}
