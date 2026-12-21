const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export async function askGroq({ messages, temperature = 0.3, responseFormat }) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    const error = new Error("GROQ_API_KEY is not configured on the server.");
    error.statusCode = 503;
    throw error;
  }

  const payload = {
    model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
    messages,
    temperature
  };
  if (responseFormat) payload.response_format = responseFormat;

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Groq request failed: ${response.status}`);
    error.statusCode = response.status === 429 ? 429 : 502;
    throw error;
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    const error = new Error("Groq returned an empty response.");
    error.statusCode = 502;
    throw error;
  }
  return content.trim();
}
