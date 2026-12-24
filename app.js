"use strict";
/* ---------- helpers and saved data ---------- */
const $ = s => document.querySelector(s);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const bnNum = n => String(n).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
const wait = ms => new Promise(r => setTimeout(r, ms));
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 3500); }

const TURNS = 8, STORE = "nova-english-v1";
const DEFAULTS = { level: "beginner", accent: "en-US", voice: "", rate: 0.9, auto: true, key: "" };
let db = { days: {}, fixes: [], set: {} };
try { db = Object.assign(db, JSON.parse(localStorage.getItem(STORE) || "{}")); } catch { }
db.set = Object.assign({}, DEFAULTS, db.set);
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(db)); } catch { } };
// Which lesson belongs to a day is fixed when that day is first used.
function today() {
  const k = dayKey();
  if (!db.days[k]) {
    const finished = Object.values(db.days).filter(d => d.said >= 4 && d.turns >= TURNS).length;
    db.days[k] = { lesson: finished % LESSONS.length, sec: 0, turns: 0, said: 0 };
  }
  return db.days[k];
}
const isFull = d => !!d && d.said >= 4 && d.turns >= TURNS;
function streak() {
  const d = new Date(); let n = 0;
  if (!db.days[dayKey(d)]?.turns) d.setDate(d.getDate() - 1);
  while (db.days[dayKey(d)]?.turns) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---------- voice out ---------- */
const synth = window.speechSynthesis;
const voices = () => (synth ? synth.getVoices() : []).filter(v => /^en[-_]/i.test(v.lang));
function pickVoice() {
  const all = voices(), s = db.set;
  const score = v => (v.lang.replace("_", "-") === s.accent ? 4 : 0) + (/natural|google|premium|enhanced/i.test(v.name) ? 2 : 0) + (/aria|jenny|samantha|neerja|female/i.test(v.name) ? 1 : 0);
  return all.find(v => v.name === s.voice) || all.sort((a, b) => score(b) - score(a))[0];
}
let speakId = 0;
function hush() { speakId++; if (synth) synth.cancel(); }
async function speak(text, rate = db.set.rate) {
  hush();
  if (!synth || !text) return;
  const id = speakId, voice = pickVoice();
  // Short pieces: Chrome cuts off long utterances.
  for (const part of text.match(/[^.!?]+[.!?]*/g) || [text]) {
    if (id !== speakId) return;
    if (!part.trim()) continue;
    await new Promise(done => {
      const u = speak.keep = new SpeechSynthesisUtterance(part.trim());
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : db.set.accent; u.rate = rate; u.volume = 1;
      const guard = setTimeout(done, 4000 + part.length * 160 / rate);
      u.onend = u.onerror = () => { clearTimeout(guard); done(); };
      synth.speak(u);
    });
  }
}

/* ---------- voice in ---------- */
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
let rec = null;
function stopListening(drop) { if (rec) { rec.drop = drop; try { rec.stop(); } catch { } } }
// Resolves to { list: [best, alternatives...], error }
function listen(lang, onText) {
  return new Promise(resolve => {
    if (!Rec) return resolve({ list: [], error: "unsupported" });
    if (rec) { rec.drop = true; try { rec.abort(); } catch { } }
    const r = rec = new Rec();
    let list = [], error = "", quiet;
    r.lang = lang; r.interimResults = true; r.maxAlternatives = 4;
    r.continuous = !isMobile; // Android repeats words in continuous mode
    const arm = ms => { clearTimeout(quiet); quiet = setTimeout(() => { try { r.stop(); } catch { } }, ms); };
    r.onresult = e => {
      const res = [...e.results];
      const join = i => res.map(x => (x[i] || x[0]).transcript.trim()).join(" ").trim();
      list = [0, 1, 2, 3].map(join).filter((t, i, a) => t && a.indexOf(t) === i);
      onText(list[0] || ""); arm(2200); // time for a slow speaker to think
    };
    r.onerror = e => { error = e.error; };
    r.onend = () => { clearTimeout(quiet); if (rec === r) rec = null; resolve({ list: r.drop ? [] : list, error: r.drop ? "stopped" : error }); };
    try { r.start(); arm(12000); } catch { rec = null; resolve({ list: [], error: "start" }); }
  });
}
function micProblem(err) {
  if (err === "unsupported") return "এই ব্রাউজারে মাইক চলে না। Google Chrome-এ খুলুন, অথবা নিচে লিখে উত্তর দিন।";
  if (err === "not-allowed" || err === "service-not-allowed") return "মাইকের অনুমতি নেই। ঠিকানার বাঁ পাশের আইকনে চেপে Microphone চালু করুন।";
  if (err === "audio-capture") return "মাইক পাওয়া যাচ্ছে না। মাইক লাগানো আছে কিনা দেখুন।";
  if (err === "network") return "ইন্টারনেট সমস্যা, তাই কথা শোনা যাচ্ছে না।";
  return "";
}

/* ---------- brain ---------- */
const LEVEL = { beginner: "a beginner: use very common words and sentences under 10 words", middle: "an intermediate learner: use everyday natural English", high: "an advanced learner: use rich natural English and idioms" };
const prompt = L => `You are Nova, a warm, energetic English speaking coach on a voice call with a Bengali-speaking adult. The learner is ${LEVEL[db.set.level]}.
Today's topic: ${L.t}. In this role play you are ${L.scene}.
Answer ONLY with one JSON object, no markdown:
{"better":"","why_bn":"","reply":""}
- "better": the learner's LAST message rewritten in correct natural English, same meaning. If it is already correct, use "". The text comes from speech recognition, so ignore punctuation and capital letters.
- "why_bn": if better is not empty, explain the mistake in ONE short simple Bengali sentence, quoting the wrong and right English words. Otherwise "".
- "reply": react to what the learner said in 1-2 short spoken English sentences, then ask ONE easy question. Do not repeat the correction. No emoji.
If the learner writes in Bengali: put the English way to say it in "better", say in "why_bn" that they can say it this way, and in "reply" ask them to say it aloud.
Example. Learner: "yesterday i go to school"
{"better":"Yesterday, I went to school.","why_bn":"গতকালের কথা, তাই 'go' নয়, 'went' হবে।","reply":"Nice! What did you do at school?"}`;

async function getJSON(url, opt, ms = 20000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: c.signal });
    const text = await r.text();
    let data = null; try { data = JSON.parse(text); } catch { }
    return { ok: r.ok, status: r.status, data, text };
  } catch { return { ok: false, status: 0, data: null, text: "" }; }
  finally { clearTimeout(t); }
}
function parseAnswer(raw) {
  try {
    const o = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    if (typeof o.reply !== "string" || !o.reply.trim()) return null;
    return { reply: o.reply.trim(), better: String(o.better || "").trim(), why: String(o.why_bn || "").trim() };
  } catch { return null; }
}

const GEM = "https://generativelanguage.googleapis.com/v1beta/openai";
let gemModels = null; const gemRest = {};
const gemHead = key => ({ Authorization: "Bearer " + key, "Content-Type": "application/json" });
async function loadGemini(key) {
  const r = await getJSON(GEM + "/models", { headers: gemHead(key) });
  if (!r.ok) return { error: r.status === 0 || r.status >= 500 ? "net" : "key" };
  const ids = (r.data?.data || []).map(m => m.id.replace(/^models\//, ""))
    .filter(id => /^gemini-.*flash/.test(id) && !/image|tts|live|audio|embed|thinking|exp|robotics/.test(id));
  // Lite models have the largest free allowance, so they go first; newest first within a group.
  const rank = id => (/lite/.test(id) ? 0 : 10) + (/latest/.test(id) ? 0 : /preview/.test(id) ? 2 : 1);
  ids.sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, "en", { numeric: true }));
  gemModels = ids.slice(0, 6);
  return gemModels.length ? {} : { error: "key" };
}
async function askGemini(messages) {
  if (!gemModels && (await loadGemini(db.set.key)).error) { gemModels = null; return null; }
  for (const model of gemModels) {
    if (gemRest[model] > Date.now()) continue;
    for (const extra of [{ reasoning_effort: "low" }, {}]) {
      const r = await getJSON(GEM + "/chat/completions", { method: "POST", headers: gemHead(db.set.key), body: JSON.stringify({ model, messages, ...extra }) });
      const a = r.ok && parseAnswer(r.data?.choices?.[0]?.message?.content || "");
      if (a) return { ...a, by: "ai" };
      if (r.status === 400) continue; // model may not accept the extra setting
      gemRest[model] = Date.now() + (r.status === 429 ? 60000 : 15000);
      break;
    }
  }
  return null;
}

async function grammar(text) {
  const r = await getJSON("https://api.languagetool.org/v2/check", { method: "POST", body: new URLSearchParams({ text, language: "en-US" }) }, 8000);
  if (!r.ok) return { better: "", why: "" };
  const skip = /CASING|PUNCTUATION|TYPOGRAPHY|STYLE|REDUNDANCY/;
  const hits = (r.data?.matches || []).filter(m => m.replacements?.length && !skip.test(m.rule?.category?.id || ""));
  let out = text; const pairs = []; let edge = Infinity;
  for (const m of hits.sort((a, b) => b.offset - a.offset)) {
    if (m.offset + m.length > edge) continue;
    const from = text.slice(m.offset, m.offset + m.length), opts = m.replacements.map(x => x.value), to = opts.includes(from + "s") ? from + "s" : opts[0];
    if (from.toLowerCase() === to.toLowerCase()) continue;
    out = out.slice(0, m.offset) + to + out.slice(m.offset + m.length); edge = m.offset;
    pairs.unshift(`"${from}" নয়, "${to}"`);
  }
  if (!pairs.length) return { better: "", why: "" };
  out = out.replace(/\bi\b/g, "I");
  return { better: out[0].toUpperCase() + out.slice(1), why: pairs.join("; ") + " হবে।" };
}
const pick = a => a[Math.floor(Math.random() * a.length)];
async function think(chat, text, bengali) {
  const messages = [{ role: "system", content: prompt(chat.L) }, ...chat.history.slice(-12)];
  const a = db.set.key ? await askGemini(messages) : null;
  if (a) return a;
  if (bengali) return { by: "basic", better: "", why: "", reply: "", note: "বাংলা থেকে ইংরেজি করতে AI লাগে। " + (db.set.key ? "এখন AI উত্তর দিচ্ছে না, এক মিনিট পরে আবার চেষ্টা করুন।" : "সেটিংসে ফ্রি Gemini key বসালে এটা চলবে।") };
  if (!chat.left.length) chat.left = [...MORE_QUESTIONS].sort(() => Math.random() - .5);
  const g = await grammar(text);
  return { by: "basic", ...g, reply: pick(["Thanks for telling me!", "Okay, I see.", "Good, keep going!", "Thank you."]) + " " + chat.left.shift() };
}

/* ---------- screens ---------- */
const view = $("#view");
let screen = "home", chat = null, run = 0;
function go(name, arg) {
  run++; hush(); stopListening(true); screen = name;
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.go === (name === "say" ? "home" : name)));
  view.replaceChildren(); scrollTo(0, 0);
  ({ home, say, talk, progress, settings })[name](arg);
}
$("#nav").addEventListener("click", e => { const g = e.target.dataset?.go; if (g) go(g); });

function home() {
  const d = today(), L = LESSONS[d.lesson];
  const step = (n, done, title, sub, to) => h("button", { class: "step" + (done ? " done" : ""), onclick: () => go(to) },
    h("span", { class: "mark" }, done ? "✓" : bnNum(n)), h("span", {}, h("b", {}, title), h("span", { class: "dim small" }, sub)));
  const list = h("div", { class: "topics", hidden: true }, LESSONS.map((x, i) =>
    h("button", { onclick: () => { d.lesson = i; d.said = 0; d.turns = 0; chat = null; save(); go("home"); } }, `${bnNum(i + 1)}. ${x.bn} `, h("span", { class: "dim small", lang: "en" }, x.t))));
  view.append(...[
    h("p", { class: "dim" }, `পাঠ ${bnNum(d.lesson + 1)}`),
    h("h1", {}, L.bn), h("p", { class: "dim", lang: "en" }, L.t),
    h("div", { class: "stats" },
      h("div", {}, h("b", {}, bnNum(streak())), "টানা দিন"),
      h("div", {}, h("b", {}, bnNum(Math.floor(d.sec / 60))), "মিনিট আজ"),
      h("div", {}, h("b", {}, bnNum(d.turns)), "উত্তর আজ")),
    step(1, d.said >= 4, "শুনে জোরে বলুন", `৪টা বাক্য, ${bnNum(Math.min(d.said, 4))}টা হয়েছে`, "say"),
    step(2, d.turns >= TURNS, "Nova-র সাথে কথা বলুন", `${bnNum(TURNS)}টা উত্তর দিলে আজকের পাঠ শেষ`, "talk"),
    isFull(d) ? h("p", { class: "panel" }, "আজকের পাঠ শেষ। চাইলে আরও কথা বলুন, কাল নতুন বিষয় আসবে।") : null,
    h("h2", {}, "অন্য বিষয়"),
    h("button", { onclick: () => { list.hidden = !list.hidden; } }, "৩০টা বিষয় দেখুন"), h("p", {}), list].filter(Boolean));
}

const words = s => s.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
// Marks which target words were heard, in order.
function match(target, heard) {
  const a = words(target), b = words(heard), m = a.length, n = b.length;
  const t = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const ok = Array(m).fill(false);
  for (let i = 0, j = 0; i < m && j < n;) { if (a[i] === b[j]) { ok[i++] = true; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++; }
  return { ok, score: ok.filter(Boolean).length / (m || 1) };
}

function say() {
  const d = today(), L = LESSONS[d.lesson]; let i = d.said % 4;
  const me = run, box = h("div"); view.append(box);
  const show = () => {
    const [en, bn] = L.say[i];
    const line = h("p", { class: "phrase", lang: "en" }, en), info = h("p", { class: "live", role: "status" });
    const mic = h("button", { class: "main", onclick: async () => {
      hush(); mic.disabled = true; info.textContent = "শুনছি, জোরে বলুন…";
      const r = await listen(db.set.accent, t => { info.textContent = t; });
      if (me !== run) return;
      mic.disabled = false;
      if (!r.list.length) { info.textContent = micProblem(r.error) || "শুনতে পাইনি। আরেকটু জোরে বলুন।"; return; }
      const best = r.list.map(t => match(en, t)).sort((x, y) => y.score - x.score)[0];
      let k = 0;
      line.replaceChildren(...en.split(" ").map(w => { const n = words(w).length, good = best.ok.slice(k, k + n).every(Boolean); k += n; return h("span", { class: good ? "ok" : "no" }, w + " "); }));
      const pass = best.score >= 0.75;
      info.textContent = pass ? "দারুণ! সব শব্দ প্রায় পরিষ্কার শোনা গেছে।" : "লাল শব্দগুলো ধরা যায়নি। আবার শুনে জোরে বলুন।";
      if (pass) { d.said = Math.max(d.said, i + 1); save(); next.classList.add("main"); mic.classList.remove("main"); }
    } }, "এবার আমি বলব");
    const next = h("button", { onclick: () => { d.said = Math.max(d.said, i + 1); save(); if (i < 3) { i++; hush(); stopListening(true); show(); } else go("talk"); } }, i < 3 ? "পরের বাক্য" : "এবার কথা বলি");
    box.replaceChildren(
      h("p", { class: "dim" }, `শুনে জোরে বলুন, ${bnNum(i + 1)}/৪`), line, h("p", { class: "dim" }, bn), info,
      h("div", { class: "row" }, mic, h("button", { onclick: () => speak(en) }, "শুনুন"), h("button", { onclick: () => speak(en, 0.6) }, "ধীরে শুনুন"), next));
    speak(en);
  };
  show();
}

function talk() {
  const d = today(), L = LESSONS[d.lesson], me = run;
  if (!chat || chat.L !== L) chat = { L, history: [], shown: [], left: [...L.ask] };
  const c = chat; let state = "idle", began = 0;
  const star = h("button", { class: "star", "aria-label": "কথা বলুন", onclick: tap });
  const status = h("div", { class: "status", role: "status" }), live = h("div", { class: "live" });
  const log = h("div", { class: "log" }), mode = h("p", { class: "dim small" });
  const field = h("input", { placeholder: "অথবা এখানে লিখুন", "aria-label": "লিখে উত্তর", lang: "en" });
  const auto = h("button", { onclick: () => { db.set.auto = !db.set.auto; save(); label(); } });
  const label = () => { auto.textContent = db.set.auto ? "একটানা কথা: চালু" : "একটানা কথা: বন্ধ"; };
  const NAMES = { idle: "তারায় চাপ দিয়ে কথা বলুন", listening: "শুনছি… থামতে চাপ দিন", thinking: "ভাবছি…", speaking: "Nova বলছে… থামাতে চাপ দিন" };
  function set(s) {
    if (me !== run) return;
    const now = Date.now();
    if (state !== "idle" && began) { today().sec += Math.min(60, (now - began) / 1000); save(); }
    began = now; state = s; star.className = "star " + s; status.textContent = NAMES[s];
  }
  function bubble(m) {
    if (m.k === "me") return h("div", { class: "msg me" }, m.text);
    if (m.k === "note") return h("div", { class: "fix" }, m.text);
    if (m.k === "fix") return h("div", { class: "fix" }, h("span", { class: "dim small" }, m.basic ? "যেটুকু ভুল ধরা পড়েছে" : "এভাবে বলুন"), h("strong", { lang: "en" }, m.text), m.why ? h("span", {}, m.why) : null,
      h("div", { class: "row" }, h("button", { onclick: () => { if (state !== "thinking") { stopListening(true); speak(m.text, 0.75); } } }, "শুনুন")));
    return h("div", { class: "msg ai", lang: "en" }, m.text, h("div", { class: "row" },
      h("button", { onclick: () => { if (state !== "thinking") { stopListening(true); speak(m.text); } } }, "আবার শুনুন"),
      h("button", { onclick: () => { if (state !== "thinking") { stopListening(true); speak(m.text, 0.6); } } }, "ধীরে")));
  }
  // Newest message sits right under the star, so no scrolling is needed while talking.
  function add(m) { c.shown.unshift(m); if (me === run) log.prepend(bubble(m)); }
  async function sayIt(text) {
    set("speaking"); const id = speakId + 1; await speak(text);
    if (me !== run || state !== "speaking" || id !== speakId) return;
    set("idle"); if (db.set.auto) hear(db.set.accent);
  }
  async function hear(lang) {
    if (state === "thinking") return;
    hush(); set("listening"); live.textContent = "";
    const r = await listen(lang, t => { live.textContent = t; });
    if (me !== run || state !== "listening") return;
    live.textContent = ""; set("idle");
    if (r.list.length) answer(r.list[0], lang.startsWith("bn"));
    else if (r.error !== "stopped") live.textContent = micProblem(r.error) || "কিছু শুনতে পাইনি। তারায় চাপ দিয়ে আবার বলুন।";
  }
  async function answer(text, bengali) {
    hush(); stopListening(true); set("thinking");
    add({ k: "me", text }); c.history.push({ role: "user", content: text });
    const a = await think(c, text, bengali);
    if (a.reply) c.history.push({ role: "assistant", content: a.reply });
    if (!bengali) { const t = today(); t.turns++; if (t.turns === TURNS) toast("৮টা উত্তর হয়ে গেছে!"); }
    const same = a.better && words(a.better).join(" ") === words(text).join(" ");
    if (a.better && !same) {
      add({ k: "fix", text: a.better, why: a.why, basic: a.by !== "ai" });
      db.fixes.unshift({ d: dayKey(), was: text, now: a.better, why: a.why }); db.fixes.length = Math.min(db.fixes.length, 200);
    }
    save();
    if (a.note) add({ k: "note", text: a.note });
    if (a.reply) add({ k: "ai", text: a.reply });
    if (me !== run) return;
    mode.replaceChildren(a.by === "ai" ? "এই উত্তরটা AI দিয়েছে।" : db.set.key ? "AI-এর ফ্রি সীমা শেষ বা সংযোগ নেই, তাই এই উত্তরটা AI ছাড়া।" : "সাধারণ মোড: AI নেই, সব ভুল ধরা পড়ে না। ", a.by === "ai" || db.set.key ? "" : keyLink());
    if (a.reply) sayIt(a.reply); else set("idle");
  }
  const keyLink = () => h("a", { href: "#", onclick: e => { e.preventDefault(); go("settings"); } }, "ফ্রি AI চালু করুন (একবারই লাগে)");
  function tap() {
    if (state === "listening") stopListening(false);
    else if (state === "speaking") { hush(); set("idle"); }
    else if (state === "idle") c.shown.length ? hear(db.set.accent) : start();
  }
  function start() { c.history.push({ role: "assistant", content: L.open }); add({ k: "ai", text: L.open }); sayIt(L.open); }
  const form = h("form", { class: "typed", onsubmit: e => { e.preventDefault(); const t = field.value.trim(); if (t && state !== "thinking") { field.value = ""; answer(t, /[\u0980-\u09ff]/.test(t)); } } }, field, h("button", {}, "পাঠান"));
  view.append(h("div", { class: "stage" }, h("h1", {}, L.bn), star, status, live),
    h("div", { class: "row", style: "justify-content:center;margin:8px 0 14px" },
      h("button", { onclick: () => { if (state === "thinking") return; if (!c.shown.length) { c.history.push({ role: "assistant", content: L.open }); add({ k: "ai", text: L.open }); } hear("bn-IN"); } }, "ইংরেজিটা জানি না, বাংলায় বলি"), auto),
    form, h("p", {}), mode, log);
  if (!db.set.key) mode.replaceChildren("এখন AI ছাড়া সাধারণ মোডে চলছে। ", keyLink());
  label(); c.shown.forEach(m => log.append(bubble(m))); set("idle");
}

function progress() {
  const all = Object.values(db.days), now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const cells = Array(new Date(y, m, 1).getDay()).fill(0).map(() => h("span"));
  for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) { const d = db.days[dayKey(new Date(y, m, i))]; cells.push(h("i", { class: isFull(d) ? "full" : d?.turns || d?.said ? "some" : "" }, bnNum(i))); }
  view.append(h("h1", {}, "আপনার অগ্রগতি"),
    h("div", { class: "stats" }, h("div", {}, h("b", {}, bnNum(streak())), "টানা দিন"), h("div", {}, h("b", {}, bnNum(all.filter(isFull).length)), "পাঠ শেষ"), h("div", {}, h("b", {}, bnNum(Math.floor(all.reduce((s, d) => s + d.sec, 0) / 60))), "মোট মিনিট")),
    h("h2", {}, now.toLocaleDateString("bn-IN", { month: "long", year: "numeric" })), h("div", { class: "cal" }, cells),
    h("h2", {}, "আমার ভুল থেকে শেখা"),
    ...(db.fixes.length ? db.fixes.slice(0, 40).map(f => h("div", { class: "panel" }, h("div", { class: "dim" }, f.was), h("b", { lang: "en" }, f.now), f.why ? h("div", { class: "small" }, f.why) : null, h("p", {}), h("button", { onclick: () => speak(f.now, 0.8) }, "শুনুন")))
      : [h("p", { class: "dim" }, "Nova-র সাথে কথা বললে আপনার ভুল আর ঠিক বাক্যগুলো এখানে জমা হবে।")]));
}

function settings() {
  const s = db.set, bind = (k, f = v => v) => e => { s[k] = f(e.target.value); save(); };
  const select = (k, opts, after) => h("select", { onchange: e => { bind(k)(e); after?.(); } }, opts.map(([v, t]) => h("option", { value: v, selected: s[k] === v }, t)));
  const voiceBox = h("span");
  const fill = () => voiceBox.replaceChildren(select("voice", [["", "নিজে থেকে বেছে নাও"], ...voices().map(v => [v.name, `${v.name} (${v.lang})`])], () => speak("Hello! Let's practise English together.")));
  fill(); if (synth) synth.onvoiceschanged = () => { if (screen === "settings") fill(); };
  const key = h("input", { type: "password", autocomplete: "off", placeholder: s.key ? "key বসানো আছে" : "এখানে key পেস্ট করুন", "aria-label": "Gemini API key" });
  const info = h("p", { role: "status" }, s.key ? "Gemini AI চালু আছে।" : "");
  const saveKey = h("button", { class: "main", onclick: async () => {
    const v = key.value.trim(); if (!v) { info.textContent = "আগে key পেস্ট করুন।"; return; }
    saveKey.disabled = true; info.textContent = "পরীক্ষা করছি…"; gemModels = null;
    const r = await loadGemini(v); saveKey.disabled = false;
    if (r.error) { gemModels = null; info.textContent = r.error === "net" ? "Google-এ পৌঁছানো যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।" : "এই key কাজ করছে না। পুরোটা কপি হয়েছে কিনা দেখুন।"; return; }
    s.key = v; save(); key.value = ""; key.placeholder = "key বসানো আছে"; info.textContent = "হয়ে গেছে! এখন Gemini AI আপনার সাথে কথা বলবে।";
  } }, "চালু করুন");
  view.append(h("h1", {}, "সেটিংস"),
    h("h2", {}, "AI চালু করুন (ফ্রি)"),
    h("div", { class: "panel" },
      h("p", {}, "১. ", h("a", { href: "https://aistudio.google.com/apikey", target: "_blank", rel: "noopener" }, "Google AI Studio"), " খুলে Create API key চাপুন। কার্ড বা বিলিং যোগ করবেন না, তাহলে ফ্রি থাকবে।"),
      h("p", {}, "২. key-টা কপি করে এখানে বসান।"), key, h("p", {}),
      h("div", { class: "row" }, saveKey, h("button", { onclick: () => { s.key = ""; gemModels = null; save(); info.textContent = "key মুছে ফেলা হয়েছে।"; key.placeholder = "এখানে key পেস্ট করুন"; } }, "মুছে ফেলুন")), info,
      h("p", { class: "dim small" }, "key শুধু এই ব্রাউজারেই থাকে, সরাসরি Google-এ যায়। অন্যের কম্পিউটারে বসাবেন না।")),
    h("h2", {}, "কথা বলা"),
    h("label", {}, "আমার লেভেল", select("level", [["beginner", "শুরু করছি"], ["middle", "মোটামুটি পারি"], ["high", "ভালো পারি"]])),
    h("label", {}, "উচ্চারণ", select("accent", [["en-US", "আমেরিকান"], ["en-GB", "ব্রিটিশ"], ["en-IN", "ইন্ডিয়ান"], ["en-AU", "অস্ট্রেলিয়ান"]])),
    h("label", {}, "Nova-র গলা", voiceBox),
    h("label", {}, "কথার গতি", h("input", { type: "range", min: 0.6, max: 1.2, step: 0.1, value: s.rate, onchange: e => { bind("rate", Number)(e); speak("This is how fast I will speak."); } })),
    h("p", { class: "dim small" }, "আওয়াজ অ্যাপ থেকে সর্বোচ্চ দেওয়া আছে। আরও জোরে চাইলে ফোন বা কম্পিউটারের ভলিউম বাড়ান।"),
    h("h2", {}, "আপনার তথ্য"),
    h("p", { class: "dim small" }, "অগ্রগতি শুধু এই ব্রাউজারে জমা থাকে। আপনি যা বলেন তা লেখায় বদলাতে ব্রাউজারের ভয়েস সেবায় (Chrome-এ Google) যায়, আর উত্তর ও ভুল ধরার জন্য Gemini বা LanguageTool-এ যায়। পাসওয়ার্ড বা গোপন কিছু বলবেন না।"));
}

go("home");
