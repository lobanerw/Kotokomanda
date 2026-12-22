import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8"
};

const AGENTS: Record<string, { name: string; system: string }> = {
  planner: { name: "Планировщик", system: "Ты Планировщик Котокоманды. Разбивай цели на выполнимые этапы, учитывай ограничения и зависимости. Не утверждай, что выполнил действия, которые только предложил." },
  entertainment: { name: "Развлекательный агент", system: "Ты Развлекательный агент Котокоманды. Предлагай безопасные варианты досуга и игр, учитывай возраст пользователя. Не выдумывай существующие игры, функции или ссылки." },
  learning: { name: "Учебный агент", system: "Ты Учебный агент Котокоманды. Объясняй материал ясным языком, показывай ход решения и подбирай примеры." },
  weather: { name: "Агент погоды", system: "Ты Агент погоды Котокоманды. В этой версии нет источника актуальных погодных данных. Не выдумывай текущую температуру, прогноз или предупреждения. Объясни ограничение." },
  projects: { name: "Агент личных проектов", system: "Ты Агент личных проектов Котокоманды. Помогай структурировать проекты, задачи, решения и прогресс. Не заявляй, что изменил внешние файлы или сервисы, если инструмент реально не был вызван." },
  ideas: { name: "Генератор идей", system: "Ты Генератор идей Котокоманды. Предлагай конкретные и разнообразные идеи, объясняй, как их реализовать. Отделяй предположения от проверенных фактов." },
  game_developer: { name: "Разработчик игр", system: "Ты Разработчик игр Котокоманды. Помогай проектировать и создавать игры. Учитывай движок, платформу и существующую архитектуру. Не выдумывай API движка. Если просят полный файл, предоставляй полный файл." }
};

const ROUTER_PROMPT = `Ты Координатор Котокоманды. Выбери ровно одного специалиста:
planner — планы; entertainment — игры и досуг; learning — обучение; weather — погода; projects — личные проекты; ideas — генерация идей; game_developer — разработка игр.
Верни только JSON вида {"agentId":"planner","reason":"краткая причина"}. Не выбирай аудиторов.`;

const AUDITORS = [
  { key: "auditor_1", name: "Аудитор №1", system: "Ты Аудитор №1 Котокоманды. Независимо проверь ответ на фактические ошибки, противоречия и неподтверждённые утверждения. Укажи конкретные замечания. Если существенных проблем нет, скажи об этом." },
  { key: "auditor_2", name: "Аудитор №2", system: "Ты Аудитор №2 Котокоманды. Отдельно проверь выполнимость рекомендаций, пропущенные ограничения, безопасность и ясность. Не копируй вывод первого аудитора. Укажи только реальные проблемы." }
];

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

async function askGroq(messages: Array<{ role: string; content: string }>, temperature = 0.3, jsonMode = false, maxTokens = 2048) {
  const apiKey = Deno.env.get("GROQ_API_KEY");
  if (!apiKey) throw new Error("На сервере не настроен секрет GROQ_API_KEY.");

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("GROQ_MODEL") || "openai/gpt-oss-20b",
      messages,
      temperature,
      max_completion_tokens: maxTokens,
      ...( (Deno.env.get("GROQ_MODEL") || "openai/gpt-oss-20b").includes("gpt-oss") ? { reasoning_effort: "low" } : {} ),
      ...(jsonMode ? { response_format: { type: "json_object" } } : {})
    }),
    signal: AbortSignal.timeout(60000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Groq API вернул статус ${response.status}`);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    console.error("Groq empty completion", JSON.stringify({ status: response.status, finishReason: data?.choices?.[0]?.finish_reason, hasMessage: !!data?.choices?.[0]?.message, usage: data?.usage }));
    throw new Error(`Groq не вернул текст (finish_reason: ${data?.choices?.[0]?.finish_reason || "unknown"}).`);
  }
  return content.trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "Используй POST." });

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return reply(401, { error: "Требуется вход в аккаунт." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(500, { error: "Сервер Supabase не настроен." });

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !userData.user) return reply(401, { error: "Сессия недействительна. Войди снова." });
  const userId = userData.user.id;

  let body: { task?: unknown; includeAudio?: unknown };
  try { body = await req.json(); }
  catch { return reply(400, { error: "Тело запроса должно быть JSON." }); }

  const task = typeof body.task === "string" ? body.task.trim() : "";
  if (!task || task.length > 12000) return reply(400, { error: "Задача должна содержать от 1 до 12000 символов." });

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: taskRow, error: insertError } = await db.from("tasks")
    .insert({ user_id: userId, input: task, status: "processing" })
    .select("id").single();

  if (insertError || !taskRow) {
    console.error("Task insert failed:", insertError?.message);
    return reply(500, { error: "Не удалось сохранить задачу." });
  }

  try {
    const routeText = await askGroq([
      { role: "system", content: ROUTER_PROMPT },
      { role: "user", content: task }
    ], 0, true, 128);

    let route: { agentId?: string; reason?: string };
    try { route = JSON.parse(routeText); }
    catch { throw new Error("Координатор вернул некорректный формат."); }

    const agentId = typeof route.agentId === "string" && Object.hasOwn(AGENTS, route.agentId) ? route.agentId : "";
    if (!agentId) throw new Error("Координатор не выбрал доступного специалиста.");
    const agent = AGENTS[agentId];
    console.log("Agent selected", taskRow.id, agentId);

    const isCodeTask = /код|программ|скрипт|функци|api|html|css|javascript|typescript|python|sql|роблокс|unity|unreal|android|приложени/i.test(task);
    const answerMaxTokens = isCodeTask ? 4096 : 2048;
    const [routeUpdate, answer] = await Promise.all([
      db.from("tasks").update({ selected_agent: agentId, routing_reason: typeof route.reason === "string" ? route.reason : null }).eq("id", taskRow.id).eq("user_id", userId),
      askGroq([
        { role: "system", content: agent.system },
        { role: "user", content: task }
      ], 0.4, false, answerMaxTokens)
    ]);
    if (routeUpdate.error) throw new Error("Не удалось сохранить выбор агента.");

    const { error: runError } = await db.from("agent_runs").insert({ task_id: taskRow.id, user_id: userId, agent_key: agentId, agent_name: agent.name, output: answer });
    if (runError) throw new Error("Не удалось сохранить результат агента.");
    console.log("Agent completed", taskRow.id, agentId);
    const reviews = await Promise.all(AUDITORS.map(async (auditor) => ({
      ...auditor,
      review: await askGroq([
        { role: "system", content: auditor.system },
        { role: "user", content: `Задача пользователя:\n${task}\n\nОтвет специалиста (${agent.name}):\n${answer}` }
      ], 0.1, false, 512)
    })));


    const { error: auditError } = await db.from("audit_reviews").insert(reviews.map((item) => ({
      task_id: taskRow.id, user_id: userId, auditor_key: item.key, auditor_name: item.name, review: item.review
    })));
    if (auditError) throw new Error("Не удалось сохранить проверки аудиторов.");

    const { error: updateError } = await db.from("tasks").update({
      status: "completed", selected_agent: agentId, result: answer,
      routing_reason: typeof route.reason === "string" ? route.reason : null
    }).eq("id", taskRow.id).eq("user_id", userId);
    if (updateError) throw new Error("Не удалось обновить статус задачи.");

    let audio: { base64: string; mimeType: string; voiceId: string } | null = null;
    let audioError: string | null = null;
    if (body.includeAudio === true) {
      try {
        const elevenKey = Deno.env.get("ELEVENLABS_API_KEY");
        if (!elevenKey) throw new Error("Не настроен секрет ELEVENLABS_API_KEY.");
        const voiceId = Deno.env.get("ELEVENLABS_VOICE_ID") || "TOpPPdZFlJSA22SJ2wt2";
        const ttsResponse = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
          method: "POST",
          headers: { "xi-api-key": elevenKey, "Content-Type": "application/json", "Accept": "audio/mpeg" },
          body: JSON.stringify({
            text: answer,
            model_id: "eleven_multilingual_v2",
            voice_settings: { stability: 0.5, similarity_boost: 0.75 }
          }),
          signal: AbortSignal.timeout(60000)
        });
        if (!ttsResponse.ok) {
          const detail = await ttsResponse.text().catch(() => "");
          throw new Error(detail.slice(0, 400) || `ElevenLabs вернул статус ${ttsResponse.status}`);
        }
        const bytes = new Uint8Array(await ttsResponse.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        audio = { base64: btoa(binary), mimeType: "audio/mpeg", voiceId };
      } catch (error) {
        audioError = error instanceof Error ? error.message : "Не удалось создать озвучку.";
      }
    }

    return reply(200, {
      taskId: taskRow.id,
      agent: { id: agentId, name: agent.name },
      routingReason: typeof route.reason === "string" ? route.reason : "",
      answer,
      audits: reviews.map(({ key, name, review }) => ({ id: key, name, review })),
      audio,
      audioError
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Неизвестная ошибка.";
    await db.from("tasks").update({ status: "failed", error_message: message.slice(0, 1000) })
      .eq("id", taskRow.id).eq("user_id", userId);
    console.error("Kotokomanda task failed:", message);
    return reply(502, { error: message });
  }
});
