// Клиент чата с моделями студии «Ёшкин кот»
const MICE = {
  "claude-sonnet-5-5": 6,
  "claude-opus-5-5": 15,
  "gpt-5.1": 5,
  "gpt-5.4": 8,
  "gpt-6.3-astra": 6,
  "qwen3.8-omni-flash": 3,
  "qwen4-max": 6
};
const LABELS = {
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-opus-5-5": "Claude Opus 5.5",
  "gpt-5.1": "GPT 5.1",
  "gpt-5.4": "GPT 5.4",
  "gpt-6.3-astra": "GPT 6.3 Astra",
  "qwen3.8-omni-flash": "Qwen 3.8 Omni Flash",
  "qwen4-max": "Qwen 4 Max"
};
const $ = (s) => document.querySelector(s);
const form = $("#send-form");
const input = $("#msg-input");
const sel = $("#model-select");
const web = $("#web-toggle");
const list = $("#chat-list");
const hint = $("#owner-hint");
const pwBox = $("#pw-box");
const pwInp = $("#pw-input");

Object.keys(MICE).forEach((k) => {
  const o = document.createElement("option");
  o.value = k;
  o.textContent = LABELS[k] + " · " + MICE[k] + "🐭";
  sel.appendChild(o);
});

function addMsg(role, text, extra) {
  const d = document.createElement("div");
  d.className = "msg " + role;
  const who = document.createElement("div");
  who.className = "who";
  who.textContent = role === "user" ? "Ты" : "Ассистент";
  const t = document.createElement("div");
  t.className = "text";
  t.textContent = text || "";
  d.appendChild(who);
  d.appendChild(t);
  if (extra && extra.sources && extra.sources.length) {
    const s = document.createElement("div");
    s.className = "sources";
    s.innerHTML = "<b>Источники:</b> " + extra.sources.map((u) => "<a href=\"" + u + "\" target=\"_blank\" rel=\"noopener\">" + u + "</a>").join(" · ");
    d.appendChild(s);
  }
  if (extra && extra.error) {
    const e = document.createElement("div");
    e.className = "err";
    e.textContent = "Ошибка: " + extra.error;
    d.appendChild(e);
  }
  if (extra && extra.model) {
    const m = document.createElement("div");
    m.className = "meta";
    m.textContent = "Модель: " + (LABELS[extra.model] || extra.model) + (extra.mice ? " · " + extra.mice + "🐭" : "") + (extra.web ? " · с интернетом" : "");
    d.appendChild(m);
  }
  list.appendChild(d);
  list.scrollTop = list.scrollHeight;
  return d;
}

let history = [];
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  const content = [{ type: "text", text: text }];
  addMsg("user", text);
  history.push({ role: "user", content: content });
  input.value = "";
  const loading = addMsg("assistant", "Думаю…");
  const payload = {
    model: sel.value,
    messages: history,
    withWeb: web.checked,
    adminPassword: pwInp.value || ""
  };
  try {
    const r = await fetch("/api/chat.js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const d = await r.json().catch(() => ({}));
    loading.remove();
    if (!r.ok || d.error) {
      if (d.code === "owner-only") {
        hint.style.display = "block";
        pwBox.style.display = "block";
      }
      addMsg("assistant", "", { error: d.error || ("HTTP " + r.status) });
      history.pop();
      return;
    }
    history.push({ role: "assistant", content: d.reply });
    addMsg("assistant", d.reply, { model: d.model, mice: d.mice, web: d.withWeb, sources: d.sources });
  } catch (err) {
    loading.remove();
    addMsg("assistant", "", { error: String(err) });
    history.pop();
  }
});
