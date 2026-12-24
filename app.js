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
const wait = ms => new Promise(r => setTimeout(r, ms));
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 3500); }

const TURNS = 8, STORE = "nova-english-v1";
const DEFAULTS = { level: "beginner", accent: "en-US", voice: "", rate: 0.9, pause: 1800, key: "" };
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
const glue = (a, b) => (a + " " + b).trim();
// A sentence that stops on one of these words is probably not finished.
const UNFINISHED = /\b(and|but|or|so|because|if|when|that|which|the|a|an|my|your|his|her|our|their|to|of|in|on|at|for|with|from|i|we|he|she|they|is|am|are|was|were|very|um|uh)$/i;
let mic = null;
function closeMic() { if (mic) mic.close(); mic = null; }
/* Keeps listening until close(). Browsers end recognition by themselves after a pause,
   so every ending is followed by a restart and the words heard so far are kept.
   onTurn fires only when the speaker has really been quiet for a while. */
function openMic(lang, { onText, onTurn, onFail }) {
  closeMic();
  let dead = false, r = null, base = "", cur = [], quiet, again, netFails = 0;
  const text = () => glue(base, cur[0] || "");
  const kill = () => { if (!r) return; const old = r; r = null; old.onresult = old.onerror = old.onend = null; try { old.abort(); } catch { } };
  const me = mic = {
    close() { dead = true; clearTimeout(quiet); clearTimeout(again); kill(); if (mic === me) mic = null; },
    flush() {
      clearTimeout(quiet);
      const list = (cur.length ? cur : [""]).map(t => glue(base, t)).filter(Boolean);
      base = ""; cur = [];
      if (!list.length || dead) return;
      kill(); clearTimeout(again); again = setTimeout(start, 80); // fresh session, so old words cannot come back
      onTurn(list);
    }
  };
  const fail = e => { me.close(); onFail(e); };
  function start() {
    if (dead) return;
    const s = r = new Rec();
    let error = "";
    s.lang = lang; s.interimResults = true; s.maxAlternatives = 4;
    s.continuous = !isMobile; // Android repeats words in continuous mode
    s.onresult = e => {
      const res = [...e.results], join = i => res.map(x => (x[i] || x[0]).transcript.trim()).join(" ").trim();
      cur = [0, 1, 2, 3].map(join).filter((t, i, a) => t && a.indexOf(t) === i);
      if (!text()) return;
      netFails = 0; onText(text());
      clearTimeout(quiet); quiet = setTimeout(me.flush, Number(db.set.pause) + (UNFINISHED.test(text()) ? 1500 : 0));
    };
    s.onerror = e => { error = e.error; };
    s.onend = () => {
      if (dead || r !== s) return;
      base = text(); cur = []; r = null;
      if (["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported"].includes(error)) return fail(error);
      if (error === "network" && ++netFails > 4) return fail(error);
      again = setTimeout(start, error === "network" ? 1000 : error === "aborted" ? 600 : 80);
    };
    try { s.start(); } catch { r = null; again = setTimeout(start, 500); }
  }
  if (!Rec) setTimeout(() => fail("unsupported"));
  else start();
  return me;
}
const MIC_HELP = {
  unsupported: "This browser cannot hear you. Please open this page in Google Chrome.",
  "not-allowed": "The microphone is blocked. Tap the icon left of the address and allow Microphone.",
  "audio-capture": "No microphone found. Please check that it is connected.",
  network: "No internet for voice. Check your connection and start again."
};
const micHelp = e => MIC_HELP[e] || MIC_HELP["not-allowed"];

/* ---------- brain ---------- */
const LEVEL = { beginner: "a beginner: use very common words and sentences under 10 words", middle: "an intermediate learner: use everyday natural English", high: "an advanced learner: use rich natural English and idioms" };
const prompt = L => `You are Nova, a warm, energetic English speaking coach on a live voice call with a Bengali-speaking adult. The learner is ${LEVEL[db.set.level]}.
Today's topic: ${L.t}. In this role play you are ${L.scene}. If the learner changes the topic, follow them.
Answer ONLY with one JSON object, no markdown, keys in this order:
{"reply":"","better":"","why_bn":""}
- "reply": answer or react to what the learner said in 1-2 short spoken English sentences, then ask ONE easy question. Do not repeat the correction. No emoji.
- "better": the learner's LAST message rewritten in correct natural English, same meaning. If it is already correct, use "". The text comes from speech recognition, so ignore punctuation and capital letters.
- "why_bn": if better is not empty, the reason in ONE very short simple Bengali sentence (under 10 words), quoting the English words. Otherwise "".
If the learner writes in Bengali: put the English way to say it in "better", leave "why_bn" empty, and in "reply" ask them to say it aloud.
Example. Learner: "yesterday i go to school"
{"reply":"Nice! What did you do at school?","better":"Yesterday, I went to school.","why_bn":"গতকালের কথা, তাই 'go' নয়, 'went'।"}`;

async function getJSON(url, opt, ms = 15000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: c.signal });
    let data = null; try { data = await r.json(); } catch { }
    return { ok: r.ok, status: r.status, data };
  } catch { return { ok: false, status: 0, data: null }; }
  finally { clearTimeout(t); }
}
function parseAnswer(raw) {
  try {
    const o = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    if (typeof o.reply !== "string" || !o.reply.trim()) return null;
    return { reply: o.reply.trim(), better: String(o.better || "").trim(), why: String(o.why_bn || "").trim() };
  } catch { return null; }
}
// The reply can be spoken as soon as its closing quote arrives, before the correction is written.
function earlyReply(raw) {
  const m = raw.match(/"reply"\s*:\s*("(?:[^"\\]|\\.)*")/);
  try { return m ? JSON.parse(m[1]).trim() : ""; } catch { return ""; }
}

const GEM = "https://generativelanguage.googleapis.com/v1beta/openai";
let gemModels = null; const gemRest = {}, gemPlain = {};
const gemHead = key => ({ Authorization: "Bearer " + key, "Content-Type": "application/json" });
async function loadGemini(key) {
  const r = await getJSON(GEM + "/models", { headers: gemHead(key) });
  if (!r.ok) return { error: r.status === 0 || r.status >= 500 ? "net" : "key" };
  const ids = (r.data?.data || []).map(m => m.id.replace(/^models\//, ""))
    .filter(id => /^gemini-.*flash/.test(id) && !/image|tts|live|audio|embed|thinking|exp|robotics/.test(id));
  // Lite models are fastest and have the largest free allowance, so they go first.
  const rank = id => (/lite/.test(id) ? 0 : 10) + (/latest/.test(id) ? 0 : /preview/.test(id) ? 2 : 1);
  ids.sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, "en", { numeric: true }));
  gemModels = ids.slice(0, 6);
  return gemModels.length ? {} : { error: "key" };
}
async function streamGemini(model, messages, extra, onReply) {
  const c = new AbortController(); let t = setTimeout(() => c.abort(), 12000), raw = "", said = "";
  try {
    const r = await fetch(GEM + "/chat/completions", { method: "POST", signal: c.signal, headers: gemHead(db.set.key), body: JSON.stringify({ model, messages, stream: true, ...extra }) });
    if (!r.ok) return { status: r.status };
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      buf += done ? "\n" : dec.decode(value, { stream: true });
      const lines = buf.split("\n"); buf = lines.pop();
      for (const l of lines) if (l.startsWith("data:") && !l.includes("[DONE]")) { try { raw += JSON.parse(l.slice(5)).choices?.[0]?.delta?.content || ""; } catch { } }
      if (!said && (said = earlyReply(raw))) onReply(said);
      if (done) break;
    }
  } catch { if (!said) return { status: 0 }; }
  finally { clearTimeout(t); }
  const a = parseAnswer(raw) || (said ? { reply: said, better: "", why: "" } : null);
  if (a && !said) onReply(a.reply);
  return a ? { status: 200, a } : { status: 0 };
}
async function askGemini(messages, onReply) {
  if (!gemModels && (await loadGemini(db.set.key)).error) { gemModels = null; return null; }
  for (const model of gemModels) {
    if (gemRest[model] > Date.now()) continue;
    for (const extra of gemPlain[model] ? [{}] : [{ reasoning_effort: "low" }, {}]) {
      const r = await streamGemini(model, messages, extra, onReply);
      if (r.a) return { ...r.a, by: "ai" };
      if (r.status === 400) { gemPlain[model] = true; continue; } // model does not accept the extra setting
      gemRest[model] = Date.now() + (r.status === 429 ? 60000 : 15000);
      break;
    }
  }
  return null;
}

async function grammar(text) {
  const none = { better: "", why: "" };
  const r = await getJSON("https://api.languagetool.org/v2/check", { method: "POST", body: new URLSearchParams({ text, language: "en-US" }) }, 8000);
  if (!r.ok) return none;
  const skip = /CASING|PUNCTUATION|TYPOGRAPHY|STYLE|REDUNDANCY/;
  const hits = (r.data?.matches || []).filter(m => m.replacements?.length && !skip.test(m.rule?.category?.id || ""));
  let out = text; const pairs = []; let edge = Infinity;
  for (const m of hits.sort((a, b) => b.offset - a.offset)) {
    if (m.offset + m.length > edge) continue;
    const from = text.slice(m.offset, m.offset + m.length), opts = m.replacements.map(x => x.value), to = opts.includes(from + "s") ? from + "s" : opts[0];
    if (from.toLowerCase() === to.toLowerCase()) continue;
    out = out.slice(0, m.offset) + to + out.slice(m.offset + m.length); edge = m.offset;
    pairs.unshift(`${from} → ${to}`);
  }
  if (!pairs.length) return none;
  out = out.replace(/\bi\b/g, "I");
  return { better: out[0].toUpperCase() + out.slice(1), why: pairs.join(", ") };
}
const pick = a => a[Math.floor(Math.random() * a.length)];
// onReply is called once, as early as possible; the correction comes back later.
async function think(chat, text, bengali, onReply) {
  const a = db.set.key ? await askGemini([{ role: "system", content: prompt(chat.L) }, ...chat.history.slice(-12)], onReply) : null;
  if (a) return a;
  if (bengali) { onReply("Sorry, I need AI for that. Please try it in English."); return { by: "basic", better: "", why: "" }; }
  if (!chat.left.length) chat.left = [...MORE_QUESTIONS].sort(() => Math.random() - .5);
  onReply(pick(["Thanks for telling me!", "Okay, I see.", "Good, keep going!", "Thank you."]) + " " + chat.left.shift());
  return { by: "basic", ...(await grammar(text)) };
}

/* ---------- screens ---------- */
const view = $("#view");
let screen = "home", chat = null, run = 0, lock = null;
async function stayAwake(on) { try { if (on) lock = await navigator.wakeLock.request("screen"); else { await lock?.release(); lock = null; } } catch { } }
function go(name, arg) {
  run++; hush(); closeMic(); stayAwake(false); screen = name;
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.go === (name === "say" ? "home" : name)));
  view.replaceChildren(); scrollTo(0, 0);
  ({ home, say, talk, progress, settings })[name](arg);
}
$("#nav").addEventListener("click", e => { const g = e.target.dataset?.go; if (g) go(g); });

function home() {
  const d = today(), L = LESSONS[d.lesson];
  const step = (n, done, title, sub, to) => h("button", { class: "step" + (done ? " done" : ""), onclick: () => go(to, true) },
    h("span", { class: "mark" }, done ? "✓" : String(n)), h("span", {}, h("b", {}, title), h("span", { class: "dim small" }, sub)));
  const list = h("div", { class: "topics", hidden: true }, LESSONS.map((x, i) =>
    h("button", { onclick: () => { d.lesson = i; d.said = 0; d.turns = 0; chat = null; save(); go("home"); } }, `${i + 1}. ${x.t} `, h("span", { class: "dim small", lang: "bn" }, x.bn))));
  view.append(...[
    h("p", { class: "dim" }, `Lesson ${d.lesson + 1}`),
    h("h1", {}, L.t), h("p", { class: "dim", lang: "bn" }, L.bn),
    h("div", { class: "stats" },
      h("div", {}, h("b", {}, String(streak())), "day streak"),
      h("div", {}, h("b", {}, String(Math.floor(d.sec / 60))), "minutes today"),
      h("div", {}, h("b", {}, String(d.turns)), "answers today")),
    step(1, d.said >= 4, "Listen and repeat", `${Math.min(d.said, 4)} of 4 sentences`, "say"),
    step(2, d.turns >= TURNS, "Talk with Nova", `Give ${TURNS} answers to finish today`, "talk"),
    isFull(d) ? h("p", { class: "panel" }, "Today's lesson is done. Keep talking if you like. A new topic comes tomorrow.") : null,
    h("h2", {}, "Other topics"),
    h("button", { onclick: () => { list.hidden = !list.hidden; } }, "See all 30 topics"), h("p", {}), list].filter(Boolean));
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

// Hands-free: Nova says the line, listens, and moves on by itself when it is right.
function say() {
  const d = today(), L = LESSONS[d.lesson], me = run, box = h("div"); let i = d.said % 4, round = 0;
  view.append(box);
  const next = () => { d.said = Math.max(d.said, i + 1); save(); if (i < 3) { i++; show(); } else go("talk", true); };
  const show = () => {
    const [en, bn] = L.say[i];
    const line = h("p", { class: "phrase", lang: "en" }, en), info = h("p", { class: "live", role: "status" });
    async function play(rate) {
      const mine = ++round; closeMic(); info.textContent = "Listen…";
      await speak(en, rate); await wait(200);
      if (me !== run || mine !== round) return;
      info.textContent = "Your turn. Say it out loud.";
      openMic(db.set.accent, {
        onText: t => { info.textContent = t; },
        onFail: e => { info.textContent = micHelp(e); },
        onTurn: async list => {
          closeMic();
          const best = list.map(t => match(en, t)).sort((x, y) => y.score - x.score)[0];
          let k = 0;
          line.replaceChildren(...en.split(" ").map(w => { const n = words(w).length, good = best.ok.slice(k, k + n).every(Boolean); k += n; return h("span", { class: good ? "ok" : "no" }, w + " "); }));
          const pass = best.score >= 0.75;
          info.textContent = pass ? "Great!" : "Almost. Listen to the red words again.";
          await wait(pass ? 1100 : 1500);
          if (me !== run || mine !== round) return;
          pass ? next() : play(0.65);
        }
      });
    }
    box.replaceChildren(
      h("p", { class: "dim" }, `Listen and repeat, ${i + 1} of 4`), line, h("p", { class: "dim", lang: "bn" }, bn), info,
      h("div", { class: "row" }, h("button", { onclick: () => play() }, "Play again"), h("button", { onclick: () => play(0.6) }, "Slower"), h("button", { onclick: () => { round++; hush(); closeMic(); next(); } }, "Skip")));
    play();
  };
  show();
}

function talk(startNow) {
  const d = today(), L = LESSONS[d.lesson], me = run;
  if (!chat || chat.L !== L) chat = { L, history: [], shown: [], left: [...L.ask] };
  const c = chat; let state = "idle", began = 0, live = false, lang = db.set.accent, open = null; // open: turn still waiting for a reply
  const star = h("button", { class: "star", "aria-label": "Start or interrupt", onclick: tap });
  const status = h("div", { class: "status", role: "status" }), heard = h("div", { class: "live" });
  const log = h("div", { class: "log" }), mode = h("p", { class: "dim small" });
  const field = h("input", { placeholder: "Or type here", "aria-label": "Type your answer" });
  const call = h("button", { onclick: () => live ? end() : begin() });
  const bnBtn = h("button", { onclick: () => { lang = lang === "bn-IN" ? db.set.accent : "bn-IN"; if (!live) begin(); else { hush(); listen(); } paint(); } });
  const NAMES = { idle: "Tap Start once, then just talk", listening: "Listening. Just talk.", thinking: "One second…", speaking: "Nova is talking. Tap the star to interrupt." };
  function paint() {
    star.className = "star " + state; status.textContent = NAMES[state];
    call.textContent = live ? "End" : "Start"; call.className = live ? "end" : "main";
    bnBtn.textContent = lang === "bn-IN" ? "Back to English" : "Say it in Bengali";
  }
  function set(s) {
    if (me !== run) return;
    const now = Date.now();
    if (state !== "idle" && began) { today().sec += Math.min(60, (now - began) / 1000); save(); }
    began = now; state = s; paint();
  }
  function bubble(m) {
    const again = (label, rate) => h("button", { onclick: () => novaSays(m.text, rate) }, label);
    if (m.k === "me") return h("div", { class: "msg me" }, m.text);
    if (m.k === "fix") return h("div", { class: "fix" }, h("span", { class: "dim small" }, m.basic ? "Mistakes found" : "Better way to say it"), h("strong", {}, m.text), m.why ? h("span", { class: "small" }, m.why) : null,
      h("div", { class: "row" }, again("Listen", 0.75)));
    return h("div", { class: "msg ai" }, m.text, h("div", { class: "row" }, again("Again"), again("Slower", 0.6)));
  }
  const draw = () => { if (me === run) log.replaceChildren(...c.shown.map(bubble)); }; // newest first, right under the star
  const onAir = () => live && me === run;

  function begin() {
    live = true; stayAwake(true); heard.textContent = "";
    if (c.shown.length) return listen();
    c.history.push({ role: "assistant", content: L.open }); c.shown.unshift({ k: "ai", text: L.open }); draw();
    novaSays(L.open);
  }
  function end(message) { live = false; stayAwake(false); hush(); closeMic(); set("idle"); heard.textContent = message || ""; }
  async function novaSays(text, rate) {
    closeMic(); set("speaking"); // mic is off here, or Nova would hear her own voice
    const id = speakId + 1; await speak(text, rate);
    if (me !== run || id !== speakId) return;
    if (!live) return set("idle");
    await wait(150);
    if (onAir() && id === speakId) listen();
  }
  function listen() {
    set("listening"); heard.textContent = "";
    openMic(lang, {
      onText: t => {
        if (open) { // still talking: take the turn back and join both parts
          const o = open; open = null; o.dead = true;
          c.history.pop(); c.shown.splice(c.shown.indexOf(o), 1); draw(); listen.carry = o.text; set("listening");
        }
        heard.textContent = glue(listen.carry || "", t);
      },
      onTurn: list => { const t = glue(listen.carry || "", list[0]); listen.carry = ""; answer(t); },
      onFail: e => end(micHelp(e))
    });
  }
  async function answer(text) {
    const bengali = /[\u0980-\u09ff]/.test(text), m = open = { k: "me", text };
    set("thinking"); heard.textContent = "";
    c.shown.unshift(m); c.history.push({ role: "user", content: text }); draw();
    const a = await think(c, text, bengali, reply => {
      if (m.dead) return;
      open = null; c.history.push({ role: "assistant", content: reply }); c.shown.unshift({ k: "ai", text: reply });
      if (!bengali) { const t = today(); t.turns++; save(); if (t.turns === TURNS && me === run) toast(`${TURNS} answers done. Well done!`); }
      if (me !== run) return;
      if (bengali) lang = db.set.accent; // next turn: say it in English
      draw(); novaSays(reply);
    });
    if (m.dead) return;
    if (a.better && words(a.better).join(" ") !== words(text).join(" ")) {
      c.shown.splice(c.shown.indexOf(m), 0, { k: "fix", text: a.better, why: a.why, basic: a.by !== "ai" });
      db.fixes.unshift({ d: dayKey(), was: text, now: a.better, why: a.why }); db.fixes.length = Math.min(db.fixes.length, 200); save(); draw();
    }
    if (a.by === "ai") mode.replaceChildren(); else basicNote();
  }
  function basicNote() {
    if (db.set.key) return mode.replaceChildren("AI is resting (free limit or no connection). Using simple questions for now.");
    mode.replaceChildren("AI is off, so Nova only asks ready-made questions. ", h("a", { href: "#", onclick: e => { e.preventDefault(); go("settings"); } }, "Turn on free AI"));
  }
  function tap() {
    if (!live) return begin();
    if (state === "speaking") { hush(); listen(); }
    else if (state === "listening") mic?.flush(); // send now, without waiting
  }
  const form = h("form", { class: "typed", onsubmit: e => { e.preventDefault(); const t = field.value.trim(); if (t && state !== "thinking") { field.value = ""; hush(); closeMic(); answer(t); } } }, field, h("button", {}, "Send"));
  view.append(h("div", { class: "stage" }, h("h1", {}, L.t), star, status, heard),
    h("div", { class: "row", style: "justify-content:center;margin:8px 0 14px" }, call, bnBtn), form, h("p", {}), mode, log);
  listen.carry = "";
  if (!db.set.key) basicNote();
  draw(); paint(); if (startNow === true) begin();
}

function progress() {
  const all = Object.values(db.days), now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const cells = Array(new Date(y, m, 1).getDay()).fill(0).map(() => h("span"));
  for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) { const d = db.days[dayKey(new Date(y, m, i))]; cells.push(h("i", { class: isFull(d) ? "full" : d?.turns || d?.said ? "some" : "" }, String(i))); }
  const stat = (n, t) => h("div", {}, h("b", {}, String(n)), t);
  view.append(h("h1", {}, "Your progress"),
    h("div", { class: "stats" }, stat(streak(), "day streak"), stat(all.filter(isFull).length, "lessons done"), stat(Math.floor(all.reduce((s, d) => s + d.sec, 0) / 60), "total minutes")),
    h("h2", {}, now.toLocaleDateString("en-US", { month: "long", year: "numeric" })), h("div", { class: "cal" }, cells),
    h("h2", {}, "My mistakes"),
    ...(db.fixes.length ? db.fixes.slice(0, 40).map(f => h("div", { class: "panel" }, h("div", { class: "dim" }, f.was), h("b", {}, f.now), f.why ? h("div", { class: "small" }, f.why) : null, h("p", {}), h("button", { onclick: () => speak(f.now, 0.8) }, "Listen")))
      : [h("p", { class: "dim" }, "Talk with Nova and your corrected sentences will be saved here.")]));
}

function settings() {
  const s = db.set, bind = (k, f = v => v) => e => { s[k] = f(e.target.value); save(); };
  const select = (k, opts, after) => h("select", { onchange: e => { bind(k)(e); after?.(); } }, opts.map(([v, t]) => h("option", { value: v, selected: String(s[k]) === v }, t)));
  const voiceBox = h("span");
  const fill = () => voiceBox.replaceChildren(select("voice", [["", "Choose for me"], ...voices().map(v => [v.name, `${v.name} (${v.lang})`])], () => speak("Hello! Let's practise English together.")));
  fill(); if (synth) synth.onvoiceschanged = () => { if (screen === "settings") fill(); };
  const key = h("input", { type: "password", autocomplete: "off", placeholder: s.key ? "Key saved" : "Paste your key here", "aria-label": "Gemini API key" });
  const info = h("p", { role: "status" }, s.key ? "AI is on." : "");
  const saveKey = h("button", { class: "main", onclick: async () => {
    const v = key.value.trim(); if (!v) { info.textContent = "Paste the key first."; return; }
    saveKey.disabled = true; info.textContent = "Checking…"; gemModels = null;
    const r = await loadGemini(v); saveKey.disabled = false;
    if (r.error) { gemModels = null; info.textContent = r.error === "net" ? "Cannot reach Google. Please try again soon." : "This key does not work. Check that you copied all of it."; return; }
    s.key = v; save(); key.value = ""; key.placeholder = "Key saved"; info.textContent = "Done! AI is on.";
  } }, "Turn on AI");
  view.append(h("h1", {}, "Settings"),
    h("h2", {}, "Free AI"),
    h("div", { class: "panel" },
      h("p", {}, "1. Open ", h("a", { href: "https://aistudio.google.com/apikey", target: "_blank", rel: "noopener" }, "Google AI Studio"), " and press Create API key. Do not add a card or billing, so it stays free."),
      h("p", {}, "2. Copy the key and paste it here."), key, h("p", {}),
      h("div", { class: "row" }, saveKey, h("button", { onclick: () => { s.key = ""; gemModels = null; save(); info.textContent = "Key removed."; key.placeholder = "Paste your key here"; } }, "Remove")), info,
      h("p", { class: "dim small" }, "The key stays in this browser and is sent only to Google. Do not save it on a shared computer.")),
    h("h2", {}, "Talking"),
    h("label", {}, "Nova answers after I stop for", select("pause", [["1200", "1.2 seconds (fast)"], ["1800", "1.8 seconds"], ["3000", "3 seconds (I need time to think)"]])),
    h("label", {}, "My level", select("level", [["beginner", "Beginner"], ["middle", "Intermediate"], ["high", "Advanced"]])),
    h("label", {}, "Accent", select("accent", [["en-US", "American"], ["en-GB", "British"], ["en-IN", "Indian"], ["en-AU", "Australian"]])),
    h("label", {}, "Nova's voice", voiceBox),
    h("label", {}, "Speaking speed", h("input", { type: "range", min: 0.6, max: 1.2, step: 0.1, value: s.rate, onchange: e => { bind("rate", Number)(e); speak("This is how fast I will speak."); } })),
    h("p", { class: "dim small" }, "The app already plays at full volume. For more, turn up your phone or computer."),
    h("h2", {}, "Your data"),
    h("p", { class: "dim small" }, "Progress is saved only in this browser. While a call is on, your voice goes to the browser's speech service (Google in Chrome) to become text. That text goes to Gemini or LanguageTool for answers and corrections. Do not say passwords or secrets."));
}

go("home");
