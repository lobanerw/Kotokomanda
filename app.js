const SUPABASE_URL = "https://wgkiyagovkuardpurerf.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_2_WoxlAzbUVM0g1HWNExIA_JLWkunTf";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const $ = (id) => document.getElementById(id);
const state = { mode: "login", user: null, busy: false };

const AGENT_NAMES = {
  planner: "Планировщик",
  entertainment: "Развлекательный агент",
  learning: "Учебный агент",
  weather: "Агент погоды",
  projects: "Агент личных проектов",
  ideas: "Генератор идей",
  game_developer: "Разработчик игр"
};

function toast(message) {
  const element = $("toast");
  element.textContent = message;
  element.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => element.classList.remove("show"), 3200);
}

function setMode(mode) {
  state.mode = mode;
  const login = mode === "login";
  $("login-tab").classList.toggle("active", login);
  $("signup-tab").classList.toggle("active", !login);
  $("login-tab").setAttribute("aria-selected", String(login));
  $("signup-tab").setAttribute("aria-selected", String(!login));
  $("auth-title").textContent = login ? "С возвращением" : "Создать аккаунт";
  $("auth-description").textContent = login
    ? "Войди, чтобы продолжить работу с агентами."
    : "Зарегистрируйся, чтобы сохранять задачи и результаты.";
  $("auth-submit").textContent = login ? "Войти" : "Зарегистрироваться";
  $("password").autocomplete = login ? "current-password" : "new-password";
  $("auth-message").textContent = "";
}

function showApp(user) {
  state.user = user;
  $("auth-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  $("account-bar").classList.remove("hidden");
  $("user-email").textContent = user.email || "Аккаунт";
  loadHistory();
}

function showAuth() {
  state.user = null;
  $("app-view").classList.add("hidden");
  $("account-bar").classList.add("hidden");
  $("auth-view").classList.remove("hidden");
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (busy) {
    button.dataset.originalLabel = button.textContent;
    button.textContent = label;
  } else if (button.dataset.originalLabel) {
    button.textContent = button.dataset.originalLabel;
    delete button.dataset.originalLabel;
  }
}

function addAuditCard(audit) {
  const card = document.createElement("article");
  card.className = "audit-card";
  const title = document.createElement("strong");
  title.textContent = audit.name;
  const body = document.createElement("p");
  body.textContent = audit.review;
  card.append(title, body);
  $("audit-list").append(card);
}

function showResult(result) {
  $("result-section").classList.remove("hidden");
  $("result-agent").textContent = result.agent?.name || "Агент";
  $("result-reason").textContent = result.routingReason || "";
  $("result-answer").textContent = result.answer || "Ответ отсутствует.";
  $("audit-list").replaceChildren();
  for (const audit of result.audits || []) addAuditCard(audit);
  $("result-status").textContent = "Выполнено";
  $("result-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadHistory() {
  if (!state.user) return;
  $("history-list").textContent = "Загружаем историю...";
  const { data, error } = await client
    .from("tasks")
    .select("id,input,status,selected_agent,created_at,result,error_message")
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    $("history-list").textContent = "Не удалось загрузить историю.";
    toast(error.message);
    return;
  }

  const list = $("history-list");
  list.replaceChildren();
  if (!data?.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Пока нет задач. Отправь первую выше.";
    list.append(empty);
    return;
  }

  for (const task of data) {
    const item = document.createElement("article");
    item.className = "history-item";
    const main = document.createElement("div");
    main.className = "history-main";
    const title = document.createElement("strong");
    title.textContent = task.input;
    const meta = document.createElement("small");
    const date = new Date(task.created_at).toLocaleString("ru-RU");
    const agent = AGENT_NAMES[task.selected_agent] || "Агент не выбран";
    meta.textContent = `${date} · ${agent} · ${task.status}`;
    main.append(title, meta);

    const actions = document.createElement("div");
    actions.className = "history-actions";
    if (task.status === "completed") {
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = "Открыть";
      open.addEventListener("click", () => openTask(task.id));
      actions.append(open);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-task";
    remove.textContent = "Удалить";
    remove.addEventListener("click", () => deleteTask(task.id));
    actions.append(remove);

    item.append(main, actions);
    list.append(item);
  }
}

async function openTask(id) {
  const [taskResult, runResult, auditResult] = await Promise.all([
    client.from("tasks").select("*").eq("id", id).single(),
    client.from("agent_runs").select("agent_name,output").eq("task_id", id).maybeSingle(),
    client.from("audit_reviews").select("auditor_name,review,auditor_key").eq("task_id", id).order("created_at")
  ]);
  if (taskResult.error) return toast("Не удалось открыть задачу.");
  const task = taskResult.data;
  const agentRun = runResult.data;
  showResult({
    agent: {
      name: agentRun?.agent_name || AGENT_NAMES[task.selected_agent] || "Агент"
    },
    routingReason: task.routing_reason || "",
    answer: agentRun?.output || task.result || "Результат отсутствует.",
    audits: (auditResult.data || []).map((item) => ({
      name: item.auditor_name,
      review: item.review
    }))
  });
}

async function deleteTask(id) {
  if (!window.confirm("Удалить эту задачу и её результаты?")) return;
  const { error } = await client.from("tasks").delete().eq("id", id);
  if (error) return toast("Не удалось удалить задачу: " + error.message);
  if (!$("result-section").classList.contains("hidden")) {
    $("result-section").classList.add("hidden");
  }
  await loadHistory();
}

$("login-tab").addEventListener("click", () => setMode("login"));
$("signup-tab").addEventListener("click", () => setMode("signup"));

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("auth-submit");
  const email = $("email").value.trim();
  const password = $("password").value;
  setBusy(button, true, "Подожди...");
  $("auth-message").textContent = "";

  try {
    if (state.mode === "login") {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      showApp(data.user);
    } else {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session && data.user) {
        showApp(data.user);
      } else {
        $("auth-message").textContent = "Аккаунт создан. Проверь почту и подтверди адрес, затем войди.";
      }
    }
  } catch (error) {
    $("auth-message").textContent = error.message || "Не удалось выполнить вход.";
  } finally {
    setBusy(button, false);
  }
});

$("logout-button").addEventListener("click", async () => {
  const { error } = await client.auth.signOut();
  if (error) return toast(error.message);
  showAuth();
});

$("task-input").addEventListener("input", () => {
  $("char-count").textContent = `${$("task-input").value.length} / 12000`;
});

$("task-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const task = $("task-input").value.trim();
  if (!task || state.busy) return;
  const button = $("task-submit");
  state.busy = true;
  setBusy(button, true, "Команда работает...");
  $("result-section").classList.remove("hidden");
  $("result-status").textContent = "Выполняется";
  $("result-agent").textContent = "Координатор выбирает специалиста";
  $("result-reason").textContent = "";
  $("result-answer").textContent = "Задача передана команде. Специалист готовит ответ, аудиторы проверяют результат.";
  $("audit-list").replaceChildren();

  try {
    const { data, error } = await client.functions.invoke("kotokomanda", {
      body: { task }
    });
    if (error) {
      let message = error.message || "Ошибка вызова функции.";
      if (error.context && typeof error.context.json === "function") {
        const detail = await error.context.json().catch(() => null);
        if (detail?.error) message = detail.error;
      }
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    showResult(data);
    $("task-input").value = "";
    $("char-count").textContent = "0 / 12000";
    await loadHistory();
  } catch (error) {
    $("result-status").textContent = "Ошибка";
    $("result-answer").textContent = error.message || "Не удалось выполнить задачу.";
    $("audit-list").replaceChildren();
    toast(error.message || "Ошибка выполнения задачи.");
  } finally {
    state.busy = false;
    setBusy(button, false);
  }
});

$("refresh-history").addEventListener("click", loadHistory);

client.auth.onAuthStateChange((_event, session) => {
  if (session?.user) showApp(session.user);
  else showAuth();
});

(async function init() {
  const { data, error } = await client.auth.getSession();
  if (error) {
    toast("Не удалось проверить сессию.");
    showAuth();
    return;
  }
  if (data.session?.user) showApp(data.session.user);
  else showAuth();
})();
