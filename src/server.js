import { createServer } from "node:http";
import { runTask } from "./coordinator.js";

const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const MAX_BODY_BYTES = 32 * 1024;

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
  }
  try {
    return JSON.parse(body || "{}");
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

  if (request.method === "GET" && url.pathname === "/health") {
    return sendJson(response, 200, {
      status: "ok",
      service: "kotokomanda",
      groqConfigured: Boolean(process.env.GROQ_API_KEY)
    });
  }

  if (request.method === "POST" && url.pathname === "/api/task") {
    try {
      const body = await readJson(request);
      const task = typeof body.task === "string" ? body.task.trim() : "";
      if (!task) return sendJson(response, 400, { error: "Поле task обязательно." });
      if (task.length > 12000) {
        return sendJson(response, 413, { error: "Задача слишком длинная (максимум 12000 символов)." });
      }

      const result = await runTask(task);
      return sendJson(response, 200, result);
    } catch (error) {
      const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
      console.error("Task request failed:", error.message);
      return sendJson(response, status, {
        error: status === 500 ? "Внутренняя ошибка сервера." : error.message
      });
    }
  }

  return sendJson(response, 404, { error: "Маршрут не найден." });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Kotokomanda API listening on port ${PORT}`);
});
