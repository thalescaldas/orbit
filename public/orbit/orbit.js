const storageKey = "astromelya.orbit.v1";
const empty = () => ({ version: 1, tasks: [], areas: [], goals: [], history: [], mission: null });
const labels = { today: "Hoje", areas: "Tarefas", goals: "Metas", progress: "Progresso" };
const priorities = ["Baixa", "Normal", "Alta"];
const repeats = { none: "Não repetir", daily: "Diariamente", weekly: "Semanalmente" };
const suggested = ["Casa", "Estudos", "Saúde", "Projetos"];
const $ = (selector) => document.querySelector(selector);
const editor = $("#editor");
const headerDate = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const formatDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });
const weekdayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const weekdayShort = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const monthShort = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLong = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dayKey = (date = new Date()) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
const dateFrom = (key) => new Date(key + "T12:00:00");
const shiftDay = (key, days) => {
  const date = dateFrom(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
const displayDay = (key) => formatDate.format(dateFrom(key));
const shortDay = (key) => {
  const date = dateFrom(key);
  return weekdayShort[date.getDay()] + " " + date.getDate() + " " + monthShort[date.getMonth()];
};
const longDay = (key) => {
  const date = dateFrom(key);
  return weekdayNames[date.getDay()] + ", " + date.getDate() + " de " + monthLong[date.getMonth()];
};
const isoWeek = (key) => {
  const date = dateFrom(key);
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7));
  const first = new Date(date.getFullYear(), 0, 4, 12);
  return 1 + Math.round(((date - first) / 864e5 - 3 + ((first.getDay() + 6) % 7)) / 7);
};
const plural = (count, one, many) => count + " " + (count === 1 ? one : many);
const CHECK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.3 4.8 9 10 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const id = () => crypto.randomUUID();
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function validBackup(data) {
  const identifier = (value) => typeof value === "string" && /^[a-z0-9-]{1,80}$/i.test(value);
  const title = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 120;
  const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(dateFrom(value).getTime()) && dayKey(dateFrom(value)) === value;
  const collection = (items, check) => Array.isArray(items) && items.every((item) => item && check(item));
  const reference = (value) => value === "" || identifier(value);
  const unique = (items, key) => new Set(items.map(key)).size === items.length;
  return data?.version === 1 &&
    collection(data.areas, (a) => identifier(a.id) && title(a.title)) &&
    collection(data.tasks, (t) => identifier(t.id) && title(t.title) && reference(t.area) &&
      [0, 1, 2].includes(t.priority) && [10, 20, 30].includes(t.xp) &&
      Object.hasOwn(repeats, t.repeat) && (date(t.due) || (t.repeat === "none" && t.due === ""))) &&
    collection(data.goals, (g) => identifier(g.id) && title(g.title) && reference(g.area) &&
      Number.isInteger(g.target) && g.target >= 1 && g.target <= 99) &&
    collection(data.history, (h) => identifier(h.task) && title(h.title) && reference(h.area) &&
      (h.occurrence === "once" || date(h.occurrence)) && date(h.day) && [10, 20, 30].includes(h.xp)) &&
    [data.areas, data.tasks, data.goals].every((items) => unique(items, (item) => item.id)) &&
    unique(data.history, (h) => h.task + "/" + h.occurrence) &&
    (data.mission === null || (identifier(data.mission?.task) && date(data.mission?.day)));
}

function readState() {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return empty();
  const parsed = JSON.parse(raw);
  if (!validBackup(parsed)) throw new Error("Dados inválidos");
  return parsed;
}

let state = empty();
let view = "today";
let areaFilter = "all";
let selectedDay = dayKey();
let calendarMonth = selectedDay.slice(0, 7);
const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
let editing;
let noticeTimeout;
let displayedDay;
let loadError = false;
try {
  state = readState();
} catch {
  loadError = true;
}

function notify(message) {
  $("#notice").textContent = message;
  $("#editor-notice").textContent = editor.open ? message : "";
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { $("#notice").textContent = ""; $("#editor-notice").textContent = ""; }, 3400);
}

function change(update, message, replace = false) {
  try {
    const next = replace ? empty() : readState();
    update(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
    state = next;
    loadError = false;
  } catch {
    notify("Não foi possível salvar. Confira o armazenamento do navegador.");
    return false;
  }
  render();
  if (message) notify(typeof message === "function" ? message() : message);
  return true;
}

function occursToday(task, today) {
  if (task.repeat === "none") return !task.due || task.due <= today;
  if (task.due > today) return false;
  return task.repeat === "daily" || dateFrom(task.due).getDay() === dateFrom(today).getDay();
}

const occurrence = (task, today) => task.repeat === "none" ? "once" : today;
const completion = (task, today) => state.history.find((entry) =>
  entry.task === task.id && entry.occurrence === occurrence(task, today));
const areaName = (area) => state.areas.find((item) => item.id === area)?.title ?? "Sem área";
const sortTasks = (today) => (a, b) => Number(Boolean(completion(a, today))) - Number(Boolean(completion(b, today))) ||
  b.priority - a.priority || (a.due || "9999").localeCompare(b.due || "9999");

function weekStart(today) {
  return shiftDay(today, -((dateFrom(today).getDay() + 6) % 7));
}

function goalCount(goal, today) {
  const start = weekStart(today);
  return state.history.filter((entry) => entry.day >= start && entry.day <= today &&
    (!goal.area || entry.area === goal.area)).length;
}

function action(label, name, key = "", classes = "", aria = "") {
  return `<button type="button" class="${classes}" data-action="${name}" data-key="${escape(key)}"${aria ? ' aria-label="' + escape(aria) + '"' : ""}>${escape(label)}</button>`;
}

function panel(title, body, controls = "", classes = "") {
  return `<section class="panel ${classes}"><div class="section-head"><h2>${escape(title)}</h2>${controls}</div>${body}</section>`;
}

function meter(value, target, label) {
  return `<div class="meter-label"><span>${escape(label)}</span><span>${value} / ${target}</span></div>
    <progress value="${Math.min(value, target)}" max="${target}" aria-label="${escape(label)}"></progress>`;
}

const totalXP = () => state.history.reduce((total, entry) => total + entry.xp, 0);

function xpPanel() {
  const xp = totalXP();
  const level = Math.floor(xp / 100) + 1;
  return `<section class="panel xp-panel" aria-label="Seu nível">
    <div class="section-head"><h2>Nível</h2><span class="meta">${xp} XP acumulados</span></div>
    <div class="xp-heading"><strong>${String(level).padStart(2, "0")}</strong><span class="meta">${100 - (xp % 100)} XP para o nível ${level + 1}</span></div>
    ${meter(xp % 100, 100, "XP até o próximo nível")}
  </section>`;
}

// Rótulos explícitos: a cor sempre acompanha um texto.
function scheduleTag(task, today, done) {
  if (task.repeat === "daily") return '<span class="tag">Diária</span>';
  if (task.repeat === "weekly") return `<span class="tag">Semanal · ${weekdayShort[dateFrom(task.due).getDay()]}</span>`;
  if (!task.due) return '<span class="tag quiet">Sem prazo</span>';
  if (!done && task.due < today) return `<span class="tag warn">Atrasada · prazo ${shortDay(task.due)}</span>`;
  if (task.due === today) return `<span class="tag ${done ? "due" : "warn"}">Prazo hoje</span>`;
  return `<span class="tag due">Prazo ${shortDay(task.due)}</span>`;
}

function taskRow(task, today, allowToggle = true) {
  const record = completion(task, today);
  const entry = allowToggle || record?.day <= today ? record : undefined;
  const canComplete = allowToggle && (Boolean(entry) || occursToday(task, today));
  const check = canComplete
    ? `<button type="button" class="check" data-action="toggle" data-key="${escape(task.id)}" aria-pressed="${Boolean(entry)}" aria-label="${escape((entry ? "Desfazer " : "Concluir ") + task.title)}" title="${entry ? "Desfazer conclusão" : "Concluir"}">${CHECK}</button>`
    : '<span class="check-slot" aria-hidden="true"></span>';
  const tags = [
    entry ? '<span class="tag done-tag">Concluída</span>' : "",
    scheduleTag(task, today, Boolean(entry)),
    task.priority === 2 ? '<span class="tag strong">Prioridade alta</span>' : "",
  ].join("");
  return `<article class="row ${entry ? "done" : ""}">
    ${check}
    <div class="detail"><h3>${escape(task.title)}</h3><p class="meta">${tags}<span>${escape(areaName(task.area))}</span>${task.priority === 2 ? "" : `<span>Prioridade ${priorities[task.priority].toLowerCase()}</span>`}<span>${entry?.xp ?? task.xp} XP</span></p></div>
    <div class="row-actions">${action("Editar", "task", task.id, "link", "Editar " + task.title)}</div>
  </article>`;
}

function goalsPanel(today, summary) {
  const goals = summary ? state.goals.slice(0, 3) : state.goals;
  const body = goals.map((goal) => {
    const count = goalCount(goal, today);
    const met = count >= goal.target;
    return `<article class="row goal"><div class="detail"><h3>${escape(goal.title)}</h3>${meter(count, goal.target, met ? "Meta batida" : "Nesta semana")}
      <p class="meta">${met ? '<span class="tag done-tag">Meta batida</span>' : ""}<span>${goal.area ? escape(areaName(goal.area)) : "Todas as tarefas"}</span><span>Semana desde ${shortDay(weekStart(today))}</span></p></div>
      ${summary ? "" : '<div class="row-actions">' + action("Editar", "goal", goal.id, "link", "Editar " + goal.title) + "</div>"}</article>`;
  }).join("");
  return panel("Metas semanais", body || '<p class="muted">Crie uma meta para acompanhar suas conclusões na semana.</p>',
    summary && goals.length ? action("Ver metas", "view", "goals", "link") : action("+ Nova meta", "goal", "", "link"));
}

function todayTasks(today) {
  return state.tasks.filter((task) => occursToday(task, today))
    .filter((task) => !completion(task, today) || completion(task, today).day === today)
    .sort(sortTasks(today));
}

const isLate = (task, today) => task.repeat === "none" && task.due && task.due < today;

function group(title, tasks, today) {
  if (!tasks.length) return "";
  return `<div class="group"><div class="divider"><span>${title}</span><span>${tasks.length}</span></div>${tasks.map((task) => taskRow(task, today)).join("")}</div>`;
}

function upcoming(today) {
  const limit = shiftDay(today, 7);
  return state.tasks.filter((task) => task.repeat === "none" && task.due > today && task.due <= limit && !completion(task, today))
    .sort((a, b) => a.due.localeCompare(b.due));
}

function todayView(today) {
  const visible = todayTasks(today);
  const agenda = visible.filter((task) => !isLate(task, today));
  const late = visible.filter((task) => isLate(task, today));
  const planned = agenda.filter((task) => task.repeat !== "none" || task.due === today);
  const open = agenda.filter((task) => task.repeat === "none" && !task.due);
  const mission = state.mission?.day === today && visible.find((task) => task.id === state.mission.task);
  const pending = visible.some((task) => !completion(task, today));
  const next = upcoming(today);
  const list = group("Para hoje", planned, today) + group("Sem prazo", open, today);
  return `<div class="today-layout">
    <section class="agenda" aria-label="Agenda de hoje">${list || `<div class="empty"><p class="muted">Sua lista está livre. Adicione uma tarefa para começar.</p>${action(state.tasks.length ? "+ Nova tarefa" : "Criar primeira tarefa", "task", "", "primary")}</div>`}</section>
    <aside class="day-progress" aria-label="Prazos, missão e progresso">
      ${late.length ? panel("Atrasadas", late.map((task) => taskRow(task, today)).join(""), `<span class="count">${late.length}</span>`, "rail-late") : ""}
      ${panel("Próximos prazos", next.map((task) => `<article class="row deadline"><span class="date">${shortDay(task.due)}</span><div class="detail"><h3>${escape(task.title)}</h3><p class="meta"><span class="tag due">Prazo</span><span>${escape(areaName(task.area))}</span></p></div><div class="row-actions">${action("Editar", "task", task.id, "link", "Editar " + task.title)}</div></article>`).join("") ||
        '<p class="muted">Nenhum prazo nos próximos 7 dias.</p>', `<span class="count">${next.length}</span>`)}
      <section class="panel mission">
        <div class="section-head"><h2>Missão principal</h2>${mission && completion(mission, today) ? '<span class="tag done-tag">Concluída</span>' : ""}</div>
        <p class="mission-title">${mission ? escape(mission.title) : "Qual é a missão de hoje?"}</p>
        ${pending || mission ? action(mission ? "Trocar missão" : "Escolher tarefa", "mission", "", "link")
          : action(state.tasks.length ? "Criar tarefa" : "Criar primeira tarefa", "task", "", "link")}
      </section>
      ${xpPanel()}${goalsPanel(today, true)}
    </aside></div>`;
}

function scheduledOn(task, day) {
  return task.repeat === "none" ? task.due === day : occursToday(task, day);
}

function calendarPanel(tasks, today) {
  const first = calendarMonth + "-01";
  const offset = (dateFrom(first).getDay() + 6) % 7;
  const weekdays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const cells = [];
  for (let index = 0; index < offset; index++) cells.push('<span aria-hidden="true"></span>');
  for (let day = first; day.startsWith(calendarMonth); day = shiftDay(day, 1)) {
    const count = tasks.filter((task) => scheduledOn(task, day)).length;
    cells.push(`<button class="calendar-day" data-action="calendar-day" data-key="${day}"
      aria-label="${displayDay(day)} · ${count} ${count === 1 ? "tarefa" : "tarefas"}"
      aria-pressed="${day === selectedDay}"${day === today ? ' aria-current="date"' : ""}>
      <span>${Number(day.slice(-2))}</span>${count ? `<small>${count}<span class="long"> ${count === 1 ? "tarefa" : "tarefas"}</span></small>` : ""}</button>`);
  }
  const daily = tasks.filter((task) => scheduledOn(task, selectedDay)).sort(sortTasks(selectedDay));
  return `<section class="panel calendar">
    <div class="section-head"><h2>Calendário</h2>${action("Hoje", "calendar-today", "", "link")}</div>
    <div class="section-head calendar-month">
      ${action("‹", "calendar-month", "-1", "", "Mês anterior")}
      <h3 aria-live="polite">${monthLabel.format(dateFrom(first))}</h3>
      ${action("›", "calendar-month", "1", "", "Próximo mês")}
    </div>
    <div class="calendar-grid">${weekdays.map((day) => `<span class="calendar-weekday" aria-hidden="true">${day}</span>`).join("")}${cells.join("")}</div>
    <div class="calendar-agenda">
      <div class="section-head"><h3>${longDay(selectedDay)}</h3>${action("+ Agendar", "schedule", "", "link")}</div>
      ${daily.map((task) => taskRow(task, selectedDay, selectedDay === today)).join("") || '<p class="muted">Nenhuma tarefa agendada neste dia.</p>'}
    </div>
  </section>`;
}

function moveCalendar(delta) {
  const date = dateFrom(calendarMonth + "-01");
  date.setMonth(date.getMonth() + delta);
  const next = dayKey(date);
  if (!/^\d{4}-/.test(next) || next.startsWith("0000")) return;
  selectedDay = next;
  calendarMonth = next.slice(0, 7);
}

function calendarAction(command, key, update) {
  update();
  render();
  const selector = command === "calendar-day" ? '[data-action="calendar-day"][aria-pressed="true"]' :
    `[data-action="${command}"][data-key="${key}"]`;
  $(selector)?.focus({ preventScroll: true });
}

function areasView(today) {
  const choices = [["all", "Todas"], ["", "Sem área"], ...state.areas.map((area) => [area.id, area.title])];
  const filter = choices.map(([key, title]) => `<button data-action="filter" data-key="${key}" aria-pressed="${key === areaFilter}">${escape(title)}</button>`).join("");
  const suggestedButtons = suggested.filter((name) => !state.areas.some((area) => area.title.toLowerCase() === name.toLowerCase()))
    .map((name) => action("+ " + name, "suggest", name)).join("");
  const tasks = state.tasks.filter((task) => areaFilter === "all" || task.area === areaFilter).sort(sortTasks(today));
  const area = state.areas.find((item) => item.id === areaFilter);
  return `<div class="stack">${panel("Organizar por área", '<div class="chips">' + filter + "</div>" +
    (suggestedButtons ? '<p class="meta">Áreas sugeridas</p><div class="chips">' + suggestedButtons + "</div>" : ""),
      action("+ Nova área", "area", "", "link") + (area ? action("Editar área", "area", area.id, "link") : ""))}
    ${calendarPanel(tasks, today)}
    ${panel(area?.title ?? (areaFilter === "" ? "Tarefas sem área" : "Todas as tarefas"),
      tasks.map((task) => taskRow(task, today)).join("") || '<p class="muted">Nenhuma tarefa aqui ainda.</p>',
      "")}</div>`;
}

function progressView() {
  const history = [...state.history].reverse().sort((a, b) => b.day.localeCompare(a.day));
  const weeks = new Map();
  for (const entry of history) {
    const week = weekStart(entry.day);
    weeks.set(week, (weeks.get(week) ?? 0) + 1);
  }
  const productiveWeek = [...weeks.values()].some((count) => count >= 5);
  const achievements = [
    ["Primeira missão", "Conclua uma tarefa", history.length >= 1],
    ["Em movimento", "Conclua cinco tarefas", history.length >= 5],
    ["Semana produtiva", "Conclua cinco tarefas na mesma semana", productiveWeek],
  ];
  const badges = achievements.map(([title, detail, done]) =>
    `<article class="row badge"><div class="detail"><h3>${title}</h3><p class="meta"><span>${detail}</span></p></div><span class="tag ${done ? "done-tag" : "quiet"}">${done ? "Conquistada" : "Pendente"}</span></article>`).join("");
  const entries = history.map((entry) =>
    `<article class="row history"><span class="date">${shortDay(entry.day)}</span><div class="detail"><h3>${escape(entry.title)}</h3>
    <p class="meta"><span>${escape(areaName(entry.area))}</span></p></div><span class="xp">+${entry.xp} XP</span></article>`).join("");
  return `<div class="dashboard"><div class="stack">${xpPanel()}${panel("Conquistas", badges)}
    ${panel("Backup", '<p class="muted">Seus dados ficam neste navegador.</p><div class="chips">' +
      action("Exportar", "export") + action("Importar", "import") + "</div>")}</div>
    <div class="stack">${panel("Histórico", entries || '<p class="muted">Suas conclusões aparecem aqui.</p>')}</div></div>`;
}

function summary(today) {
  if (view === "today") {
    const visible = todayTasks(today);
    const done = visible.filter((task) => completion(task, today));
    const open = visible.filter((task) => !completion(task, today));
    const late = open.filter((task) => isLate(task, today)).length;
    const dueToday = open.filter((task) => task.due === today && task.repeat === "none").length;
    return `<span><b>${plural(open.length, "aberta", "abertas")}</b></span><span><b>${done.length}</b> ${done.length === 1 ? "concluída" : "concluídas"}</span>` +
      `<span><b>${open.reduce((total, task) => total + task.xp, 0)} XP</b> em jogo</span>` +
      (dueToday ? `<span class="tag warn">${plural(dueToday, "prazo hoje", "prazos hoje")}</span>` : "") +
      (late ? `<span class="tag warn">${plural(late, "atrasada", "atrasadas")}</span>` : "");
  }
  if (view === "areas") return `<span><b>${plural(state.tasks.length, "tarefa", "tarefas")}</b></span><span><b>${plural(state.areas.length, "área", "áreas")}</b></span><span>Em foco <b>${shortDay(selectedDay)}</b></span>`;
  if (view === "goals") return `<span><b>${plural(state.goals.length, "meta", "metas")}</b></span><span>Semana desde <b>${shortDay(weekStart(today))}</b></span>`;
  const xp = totalXP();
  return `<span>Nível <b>${Math.floor(xp / 100) + 1}</b></span><span><b>${xp} XP</b> acumulados</span><span><b>${plural(state.history.length, "conclusão", "conclusões")}</b></span>`;
}

function render() {
  const today = dayKey();
  displayedDay = today;
  const stamp = headerDate.format(dateFrom(today)) + " · semana " + isoWeek(today);
  $("#date").textContent = (view === "today" ? "Hoje · " : labels[view] + " · ") + stamp;
  $("#heading").textContent = view === "today" ? longDay(today) : labels[view];
  $("#summary").innerHTML = summary(today);
  document.querySelectorAll("[data-view]").forEach((button) => {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const display = { today: todayView, areas: areasView, goals: (day) => goalsPanel(day, false), progress: progressView };
  $("#content").innerHTML = (loadError ? '<p class="panel alert" role="alert">Não foi possível carregar os dados. Você pode restaurar um backup em Progresso.</p>' : "") + display[view](today);
}

function select(label, name, options, selected) {
  return `<label>${label}<select name="${name}">${options.map(([key, text]) =>
    `<option value="${escape(key)}"${String(key) === String(selected) ? " selected" : ""}>${escape(text)}</option>`).join("")}</select></label>`;
}

function editorOpen(kind, key, scheduledDay = "") {
  const task = state.tasks.find((item) => item.id === key);
  const area = state.areas.find((item) => item.id === key);
  const goal = state.goals.find((item) => item.id === key);
  const areaOptions = state.areas.map((item) => [item.id, item.title]);
  const saved = { task, area, goal }[kind];
  if (key && !saved) return;
  editing = { kind, key };
  const names = { task: "tarefa", area: "área", goal: "meta", mission: "missão principal" };
  $("#dialog-title").textContent = kind === "mission" ? "Missão principal" :
    (saved ? "Editar " : "Criar ") + names[kind];
  const title = `<label>Nome<input name="title" maxlength="120" required autofocus value="${escape(saved?.title ?? "")}"></label>`;
  const formFields = {
    task: title + select("Área", "area", [["", "Sem área"], ...areaOptions], task?.area ?? (areaFilter === "all" ? "" : areaFilter)) +
      '<div class="form-grid">' + select("Prioridade", "priority", priorities.map((text, index) => [index, text]), task?.priority ?? 1) +
      select("Esforço", "xp", [[10, "Rápido · 10 XP"], [20, "Médio · 20 XP"], [30, "Longo · 30 XP"]], task?.xp ?? 10) +
      select("Repetição", "repeat", Object.entries(repeats), task?.repeat ?? "none") +
      `<label><span id="task-date-label">Prazo</span><input type="date" name="due" aria-describedby="task-date-hint" min="0001-01-01" max="9999-12-31" value="${task?.due ?? scheduledDay}"><small id="task-date-hint"></small></label>` + "</div>",
    area: title,
    goal: title + select("Contar conclusões de", "area", [["", "Todas as tarefas"], ...areaOptions], goal?.area ?? "") +
      `<label>Conclusões por semana<input type="number" name="target" min="1" max="99" required value="${goal?.target ?? 3}"></label>`,
    mission: select("Tarefa do dia", "mission", [["", "Sem missão"], ...state.tasks.filter((item) =>
      occursToday(item, dayKey()) && (!completion(item, dayKey()) || state.mission?.task === item.id))
      .map((item) => [item.id, item.title])], state.mission?.day === dayKey() ? state.mission.task : ""),
  };
  $("#fields").innerHTML = formFields[kind] + (saved ? action("Excluir " + names[kind], "remove", key) : "");
  $("#editor-notice").textContent = "";
  if (kind === "task") updateTaskDateLabel();
  editor.showModal();
}

function updateTaskDateLabel() {
  const recurring = $("#form [name=repeat]").value !== "none";
  $("#task-date-label").textContent = recurring ? "Data de início" : "Prazo";
  $("#task-date-hint").textContent = recurring ? "Se ficar em branco, começa hoje." : "Opcional";
}

$("#form").addEventListener("change", (event) => {
  if (event.target.name === "repeat") updateTaskDateLabel();
});

$("#form").addEventListener("submit", (event) => {
  event.preventDefault();
  const { kind, key } = editing;
  const fields = new FormData(event.currentTarget);
  const title = fields.get("title")?.trim();
  if (kind !== "mission" && !title) {
    notify("Digite um nome.");
    return;
  }
  const area = fields.get("area");
  const repeat = fields.get("repeat");
  const due = fields.get("due") || (repeat !== "none" ? dayKey() : "");
  const records = { task: "tasks", area: "areas", goal: "goals" };
  if (kind === "task" && key && state.tasks.find((item) => item.id === key)?.repeat !== repeat &&
    state.history.some((entry) => entry.task === key && (entry.occurrence === "once" || repeat === "none"))) {
    notify("Crie outra tarefa para mudar entre avulsa e recorrente após uma conclusão.");
    return;
  }
  const saved = change((next) => {
    if (kind === "mission") {
      const task = fields.get("mission");
      next.mission = task ? { task, day: dayKey() } : null;
      return;
    }
    const record = { id: key || id(), title };
    if (kind === "task") Object.assign(record, { area, repeat, due, priority: Number(fields.get("priority")), xp: Number(fields.get("xp")) });
    if (kind === "goal") Object.assign(record, { area, target: Number(fields.get("target")) });
    const items = next[records[kind]];
    next[records[kind]] = key ? items.map((item) => item.id === key ? record : item) : [...items, record];
  }, "Salvo");
  if (saved) editor.close();
});

function toggle(key) {
  const today = dayKey();
  const before = totalXP();
  let message;
  const saved = change((next) => {
    const task = next.tasks.find((item) => item.id === key);
    if (!task) return;
    const current = occurrence(task, today);
    const index = next.history.findIndex((entry) => entry.task === key && entry.occurrence === current);
    if (index >= 0) {
      next.history.splice(index, 1);
      message = "Conclusão desfeita";
    } else if (occursToday(task, today)) {
      next.history.push({ task: key, occurrence: current, day: today, title: task.title, area: task.area, xp: task.xp });
      message = "+" + task.xp + " XP · Tarefa concluída";
    }
  });
  if (!saved || !message) return;
  const after = totalXP();
  const levelUp = Math.floor(after / 100) > Math.floor(before / 100);
  const button = document.querySelector(`[data-action="toggle"][data-key="${key}"]`);
  button?.focus({ preventScroll: true });
  if (after > before) {
    button?.closest(".row")?.classList.add("just-completed");
    $(".xp-panel")?.classList.add(levelUp ? "level-up" : "xp-gain");
  }
  notify(levelUp ? "Nível " + (Math.floor(after / 100) + 1) + " alcançado · +" + (after - before) + " XP" : message);
}

function remove(key) {
  const kind = editing.kind;
  const question = kind === "area" ? "Excluir esta área? Suas tarefas ficarão sem área e as metas vinculadas serão removidas." :
    kind === "task" ? "Excluir esta tarefa? O histórico de conclusões será mantido." : "Excluir esta meta?";
  if (!confirm(question)) return;
  if (kind === "area" && areaFilter === key) areaFilter = "all";
  const saved = change((next) => {
    if (kind === "area") {
      next.areas = next.areas.filter((item) => item.id !== key);
      next.tasks.forEach((task) => { if (task.area === key) task.area = ""; });
      next.goals = next.goals.filter((goal) => goal.area !== key);
    } else if (kind === "task") {
      next.tasks = next.tasks.filter((task) => task.id !== key);
      if (next.mission?.task === key) next.mission = null;
    } else {
      next.goals = next.goals.filter((goal) => goal.id !== key);
    }
  }, "Excluído");
  if (saved) editor.close();
}

function exportBackup() {
  if (loadError) return notify("Os dados atuais não puderam ser carregados.");
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "orbit-" + dayKey() + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function showView(name) {
  if (view === name) return;
  view = name;
  render();
  $("#content").animate?.([{ opacity: 0, translate: "0 7px" }, { opacity: 1, translate: "none" }],
    { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200, easing: "cubic-bezier(.22,1,.36,1)" });
  $("#heading").focus();
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-view], button[data-action]");
  if (!button) return;
  const { view: target, action: command, key } = button.dataset;
  if (target) return showView(target);
  const handlers = {
    task: () => editorOpen("task", key),
    schedule: () => editorOpen("task", "", selectedDay),
    "calendar-day": () => calendarAction(command, key, () => { selectedDay = key; }),
    "calendar-month": () => calendarAction(command, key, () => moveCalendar(Number(key))),
    "calendar-today": () => calendarAction(command, key, () => {
      selectedDay = dayKey();
      calendarMonth = selectedDay.slice(0, 7);
    }),
    area: () => editorOpen("area", key),
    goal: () => editorOpen("goal", key),
    mission: () => editorOpen("mission", ""),
    close: () => editor.close(),
    toggle: () => toggle(key),
    remove: () => remove(key),
    view: () => showView(key),
    filter: () => { areaFilter = key; render(); document.querySelector('.chips [aria-pressed="true"]')?.focus(); },
    suggest: () => change((next) => {
      if (!next.areas.some((item) => item.title.toLowerCase() === key.toLowerCase())) {
        next.areas.push({ id: id(), title: key });
      }
    }, "Área adicionada"),
    export: exportBackup,
    import: () => $("#backup").click(),
  };
  handlers[command]?.();
});

$("#backup").addEventListener("change", async (event) => {
  const input = event.currentTarget;
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  try {
    if (file.size > 5_000_000) throw new Error("Arquivo muito grande");
    const data = JSON.parse(await file.text());
    if (!validBackup(data)) throw new Error("Backup inválido");
    if (confirm("Restaurar este backup e substituir os dados atuais de iméra neste navegador?")) {
      areaFilter = "all";
      change((next) => Object.assign(next, data), "Backup restaurado", true);
    }
  } catch {
    notify("Arquivo de backup inválido.");
  }
});

window.addEventListener("storage", (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  try {
    state = readState();
    loadError = false;
  } catch {
    loadError = true;
  }
  if (areaFilter && areaFilter !== "all" && !state.areas.some((area) => area.id === areaFilter)) areaFilter = "all";
  render();
});

setInterval(() => {
  if (dayKey() !== displayedDay) render();
}, 15_000);

const themeKey = "astromelya.orbit.theme";
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const themeToggle = $("#theme-toggle");

function reflectTheme() {
  const selected = document.documentElement.dataset.theme;
  const dark = selected ? selected === "dark" : systemTheme.matches;
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.title = dark ? "Ativar modo claro" : "Ativar modo escuro";
  themeToggle.setAttribute("aria-label", dark ? "Modo claro" : "Modo escuro");
  const color = dark ? "#131626" : "#F5F6FA";
  $('meta[name="theme-color"]').setAttribute("content", color);
}
themeToggle.addEventListener("click", () => {
  const theme = themeToggle.getAttribute("aria-pressed") === "true" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(themeKey, theme); } catch {}
  reflectTheme();
});
systemTheme.addEventListener("change", reflectTheme);
window.addEventListener("storage", (event) => {
  if (event.key !== themeKey) return;
  if (event.newValue === "light" || event.newValue === "dark") document.documentElement.dataset.theme = event.newValue;
  else delete document.documentElement.dataset.theme;
  reflectTheme();
});
reflectTheme();
render();
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/orbit/sw.js", { scope: "/orbit" }).catch((error) => {
    console.warn("iméra offline:", error);
  });
}
