import { AGENTS, AUDITORS, COORDINATOR_SYSTEM } from "./agents.js";
import { askGroq } from "./groq.js";

function parseCoordinatorChoice(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && Object.hasOwn(AGENTS, parsed.agentId)) {
      return {
        agentId: parsed.agentId,
        reason: typeof parsed.reason === "string" ? parsed.reason : ""
      };
    }
  } catch {
    // Invalid coordinator output is rejected rather than guessed.
  }
  throw new Error("Координатор вернул некорректный выбор специалиста.");
}

export async function runTask(task) {
  const routing = await askGroq({
    messages: [
      { role: "system", content: COORDINATOR_SYSTEM },
      { role: "user", content: task }
    ],
    temperature: 0,
    responseFormat: { type: "json_object" }
  });

  const choice = parseCoordinatorChoice(routing);
  const agent = AGENTS[choice.agentId];

  const answer = await askGroq({
    messages: [
      { role: "system", content: agent.system },
      { role: "user", content: task }
    ],
    temperature: 0.4
  });

  let audits = [];
  if (process.env.AUDIT_RESPONSES !== "false") {
    audits = await Promise.all(AUDITORS.map(async (auditor) => {
      const review = await askGroq({
        messages: [
          { role: "system", content: auditor.system },
          {
            role: "user",
            content: `Задача пользователя:\n${task}\n\nОтвет специалиста (${agent.name}):\n${answer}`
          }
        ],
        temperature: 0.1
      });
      return { id: auditor.id, name: auditor.name, review };
    }));
  }

  return {
    agent: { id: choice.agentId, name: agent.name },
    routingReason: choice.reason,
    answer,
    audits
  };
}
