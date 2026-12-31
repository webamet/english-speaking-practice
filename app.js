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
let db = { days: {}, fixes: [], set: {}, beg: {}, pass: {}, exam: {}, redo: {}, last: {}, weak: {}, name: "" };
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
const active = d => !!d && !!(d.turns || d.beg || d.blindBad);
function streak() {
  const d = new Date(); let n = 0;
  if (!active(db.days[dayKey(d)])) d.setDate(d.getDate() - 1);
  while (active(db.days[dayKey(d)])) { n++; d.setDate(d.getDate() - 1); }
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
const prompt = L => `You are Nova, a warm but careful English teacher on a live voice call with a Bengali-speaking adult. The learner is ${LEVEL[db.set.level]}.
Today's topic: ${L.t}. In this role play you are ${L.scene}. If the learner changes the topic, follow them.
Your main job is to IMPROVE their English on every turn, not only to chat. The app reads "better" aloud and makes the learner repeat it, then asks your "reply".
Answer ONLY with one JSON object, no markdown, keys in this order:
{"kind":"","better":"","reply":"","better_bn":"","why_bn":"","reply_bn":""}
- "kind": "wrong" if the learner's LAST message has any mistake (tense, article, preposition, plural, word order, word choice, missing word). "natural" if it has no mistake but sounds clearly odd to a native speaker, or if it is only 1-3 words and should be a full sentence. "ok" if it is correct and normal; never replace one correct phrase with another ("like to watch" and "like watching" are both ok).
- "better": the sentence the learner should have said: correct, natural, same meaning, at most 14 words. If they spoke for long, take only the ONE part with the most important mistake and make it a short sentence. Empty only when kind is "ok". The text comes from speech recognition, so never count punctuation or capital letters as mistakes.
- "reply": a short reaction to what they said, then ONE easy new question. At most 2 short sentences. Never mention the correction. Do not ask something you already asked. No emoji.
- "better_bn": natural Bengali meaning of "better", or "".
- "why_bn": one small tip in very simple Bengali, under 12 words, quoting the English words. Empty when kind is "ok".
- "reply_bn": natural Bengali meaning of "reply".
If the learner asks for help or cannot answer ("help me", "I don't know"): kind is "help", "better" is a very easy answer under 8 words to YOUR last question that they can repeat, "why_bn" is empty.
If the learner writes in Bengali: kind is "translate" and "better" is the English way to say it.
Example. Learner: "yesterday i go to school"
{"kind":"wrong","better":"Yesterday, I went to school.","reply":"Nice! What did you do there?","better_bn":"গতকাল আমি স্কুলে গিয়েছিলাম।","why_bn":"গতকালের কথা, তাই 'go' নয়, 'went'।","reply_bn":"দারুণ! সেখানে কী করলেন?"}`;

async function getJSON(url, opt, ms = 15000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: c.signal });
    let data = null; try { data = await r.json(); } catch { }
    return { ok: r.ok, status: r.status, data };
  } catch { return { ok: false, status: 0, data: null }; }
  finally { clearTimeout(t); }
}
// Fields of the answer whose closing quote has already arrived, so Nova can speak before the rest is written.
function readyFields(raw) {
  const out = {};
  for (const m of raw.matchAll(/"(kind|better|reply|better_bn|why_bn|reply_bn)"\s*:\s*("(?:[^"\\]|\\.)*")/g)) { try { out[m[1]] = JSON.parse(m[2]).trim(); } catch { } }
  return out;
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
// onPart gets every field that is complete so far. Resolves to { status, a } where a has all fields.
async function streamGemini(model, messages, extra, onPart) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); let raw = "", a = {};
  try {
    const r = await fetch(GEM + "/chat/completions", { method: "POST", signal: c.signal, headers: gemHead(db.set.key), body: JSON.stringify({ model, messages, stream: true, ...extra }) });
    if (!r.ok) return { status: r.status };
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      buf += done ? "\n" : dec.decode(value, { stream: true });
      const lines = buf.split("\n"); buf = lines.pop();
      for (const l of lines) if (l.startsWith("data:") && !l.includes("[DONE]")) { try { raw += JSON.parse(l.slice(5)).choices?.[0]?.delta?.content || ""; } catch { } }
      const now = readyFields(raw);
      if (Object.keys(now).length > Object.keys(a).length) { a = now; if (a.better || a.reply) onPart(a); }
      if (done) break;
    }
  } catch { }
  finally { clearTimeout(t); }
  return a.better || a.reply ? { status: 200, a } : { status: 0 };
}
async function askGemini(messages, onPart) {
  if (!gemModels && (await loadGemini(db.set.key)).error) { gemModels = null; return null; }
  for (const model of gemModels) {
    if (gemRest[model] > Date.now()) continue;
    for (const extra of gemPlain[model] ? [{}] : [{ reasoning_effort: "minimal" }, {}]) {
      const r = await streamGemini(model, messages, extra, onPart);
      if (r.a) return { ...r.a, by: "ai" };
      if (r.status === 400) { gemPlain[model] = true; continue; } // model does not accept the extra setting
      gemRest[model] = Date.now() + (r.status === 404 ? 3600000 : r.status === 429 ? 60000 : 15000);
      break;
    }
  }
  return null;
}

async function grammar(text) {
  const none = { better: "", why: "" };
  const r = await getJSON("https://api.languagetool.org/v2/check", { method: "POST", body: new URLSearchParams({ text, language: "en-US" }) }, 8000);
  if (!r.ok) return none;
  const skip = /CASING|PUNCTUATION|TYPOGRAPHY|STYLE|REDUNDANCY|TYPOS/; // TYPOS would "correct" people's names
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
// Works without AI: common Bengali-speaker mistakes first, then LanguageTool.
async function check(text) {
  let s = text; const tips = [];
  for (const [re, to, tip, need] of COMMON) { if (need && !need.test(s)) continue; const o = s.replace(re, to); if (o !== s) { s = o; tips.push(tip); } }
  const g = await grammar(s);
  if (g.better) s = g.better;
  if (g.why) tips.push(g.why);
  if (!tips.length) return null;
  s = s.replace(/\bi\b/g, "I");
  return { better: s[0].toUpperCase() + s.slice(1), why_bn: tips.join(" ") };
}
// Long speech is cut into short pieces, so the learner repeats one short sentence, not a whole speech.
function pieces(text) {
  const all = text.split(/\s+/), out = []; let cur = [];
  all.forEach((w, i) => {
    const cut = /^(and|but|because|so|then|or)$/i.test(w) && cur.length >= 5 && all.length - i >= 4;
    if (cut || cur.length >= 14) { out.push(cur.join(" ")); cur = cut ? [] : [w]; } else cur.push(w);
  });
  if (cur.length) out.push(cur.join(" "));
  return out;
}
async function checkShort(text) {
  if (words(text).length <= 14) return check(text);
  return (await Promise.all(pieces(text).slice(0, 6).map(check))).find(Boolean) || null;
}
const basicQuestions = L => { const i = LESSONS.indexOf(L); return L.ask.map((q, k) => [q, ...COACH[i][k + 1]]); };
/* Resolves to { kind, better, better_bn, why_bn, reply, reply_bn, by }. onPart may be called earlier with the finished fields. */
async function think(chat, text, bengali, onPart) {
  const a = db.set.key ? await askGemini([{ role: "system", content: prompt(chat.L) }, ...chat.history.slice(-14)], onPart) : null;
  if (a) return a;
  if (bengali) return { by: "basic", kind: "ok", reply: "Sorry, I need AI for that. Please try it in English.", reply_bn: "এটার জন্য AI লাগবে। ইংরেজিতে চেষ্টা করুন।" };
  const sample = chat.sample; // sample answer to the question the learner has just answered
  if (!chat.left.length) chat.left = MORE_QUESTIONS.map((q, k) => [q, ...MORE_COACH[k]]).sort(() => Math.random() - .5);
  const stuck = words(text).length <= 7 && /\b(help me|i do not know|no idea|i cannot|what (should|do|can) i say)\b/.test(words(text).join(" "));
  const fix = stuck ? null : await checkShort(text), [q, bn, next] = chat.left.shift();
  chat.sample = next;
  const out = { by: "basic", reply: q, reply_bn: bn };
  if (fix) return { ...out, kind: "wrong", ...fix };
  if (stuck && sample) return { ...out, kind: "help", better: sample };
  if (sample && words(text).length < 5) return { ...out, kind: "example", better: sample, why_bn: "ছোট উত্তর নয়, পুরো বাক্যে বলুন। এটা একটা নমুনা।" };
  return { ...out, kind: "ok" };
}

/* ---------- screens ---------- */
const view = $("#view");
let screen = "home", chat = null, run = 0, lock = null;
async function stayAwake(on) { try { if (on) lock = await navigator.wakeLock.request("screen"); else { await lock?.release(); lock = null; } } catch { } }
function go(name, arg) {
  run++; hush(); closeMic(); stayAwake(false); screen = name;
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.go === (name === "say" ? "home" : name)));
  view.replaceChildren(); scrollTo(0, 0);
  ({ home, say, talk, beginner, progress, settings })[name](arg);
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
      h("div", {}, h("b", {}, String(d.turns)), "answers today"),
      h("div", {}, h("b", {}, String(d.fixed || 0)), "sentences fixed")),
    step(1, d.said >= 4, "Listen and repeat", `${Math.min(d.said, 4)} of 4 sentences`, "say"),
    step(2, d.turns >= TURNS, "Talk with Nova", `Give ${TURNS} answers to finish today`, "talk"),
    h("button", { class: "step", onclick: () => go("beginner") }, h("span", { class: "mark" }, "★"), h("span", {}, h("b", {}, "Beginner"), h("span", { class: "dim small", lang: "bn" }, "একদম নতুন? এখান থেকে শুরু করুন, উত্তর দেখে দেখে বলুন"))),
    isFull(d) ? h("p", { class: "panel" }, "Today's lesson is done. Keep talking if you like. A new topic comes tomorrow.") : null,
    h("h2", {}, "Other topics"),
    h("button", { onclick: () => { list.hidden = !list.hidden; } }, "See all 30 topics"), h("p", {}), list].filter(Boolean));
}

// "I'm" counts as "I am" and "7" as "seven": speech recognition writes either one.
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const words = s => s.toLowerCase().replace(/[’]/g, "'").replace(/\b(\d+):00\b/g, "$1 o'clock").replace(/\bpractis/g, "practic").replace(/\bfavourite/g, "favorite").replace(/\bok\b/g, "okay").replace(/\bgood bye\b/g, "goodbye").replace(/\beveryday\b/g, "every day").replace(/\bcan't\b/g, "cannot").replace(/\bcan not\b/g, "cannot").replace(/\bwon't\b/g, "will not").replace(/n't\b/g, " not")
  .replace(/'m\b/g, " am").replace(/'re\b/g, " are").replace(/'ll\b/g, " will").replace(/\b(it|that|what|where|who|he|she|there|here)'s\b/g, "$1 is").replace(/\b\d+\b/g, n => NUMBERS[n] || n).replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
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

// What Nova says before the better sentence: [English, Bengali]
const COACHING = {
  wrong: ["Good try. It should be:", "ভালো চেষ্টা। এভাবে বলা উচিত ছিল।"],
  natural: ["I understand you. A better way is:", "বুঝেছি। আরও ভালো করে এভাবে বলা যায়।"],
  translate: ["In English, you say:", "ইংরেজিতে এভাবে বলে।"],
  help: ["No problem. You can say:", "সমস্যা নেই। এভাবে বলতে পারেন।"],
  example: ["Try a full sentence. For example:", "পুরো বাক্যে বলুন। যেমন:"]
};
/* Beginner: Nova asks, the answer is on the screen, the learner reads it out loud. No AI and no key needed. */
const MIC_HELP_BN = {
  unsupported: "এই ব্রাউজারে মাইক চলে না। Google Chrome-এ খুলুন।",
  "not-allowed": "মাইক বন্ধ আছে। উপরে ঠিকানার বাঁ পাশের আইকনে চেপে Microphone চালু করুন।",
  "audio-capture": "মাইক পাওয়া যাচ্ছে না। মাইক লাগানো আছে কিনা দেখুন।",
  network: "ইন্টারনেট সমস্যা। একটু পরে আবার চেষ্টা করুন।"
};
const fillName = s => s.replace(/\{name\}/g, db.name || "Rahul");

/* How the course opens: a day is passed only without looking (4 of 5 right at the first try).
   After the days in CHECKS a mixed test of old questions must be passed too. A failed test sends the weak days back. */
const PART = 30, DAY_NEED = 4;
const CHECKS = [3, 7, 10, 14, 18, 21, 25, 30, 33, 37, 40, 44, 48, 51, 55, 60];
const examSize = c => c % PART ? { n: 10, need: 8 } : { n: 20, need: 17 };
const redoDays = () => Object.keys(db.redo).map(Number).sort((a, b) => a - b);
function nextStep() {
  const redo = redoDays();
  if (redo.length) return { type: "redo", k: redo[0], days: redo };
  for (let k = 0; k < BEGINNER.length; k++) {
    if (!db.pass[k]) return { type: db.beg[k] ? "blind" : "look", k, days: [k] };
    if (CHECKS.includes(k + 1) && !db.exam[k + 1]) return { type: "exam", k, c: k + 1 };
  }
  return { type: "end", k: BEGINNER.length - 1 };
}
const isOpen = k => !!(db.beg[k] || db.pass[k]) || (nextStep().type !== "redo" && k <= nextStep().k);
const learned = () => BEGINNER.map((_, k) => k).filter(k => db.beg[k]);
const passedIn = p => BEGINNER.filter((_, k) => Math.floor(k / PART) === p && db.pass[k]).length;
const dayNames = list => list.map(k => k + 1).join(", ");
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const percent = (ok, bad) => ok + bad ? Math.round(100 * ok / (ok + bad)) : 0;

// What Nova tells the learner to do now, and the button for it.
function advice() {
  const s = nextStep();
  if (s.type === "redo") return { text: `এখনো পুরোপুরি তৈরি হননি। আগে পুরোনো পাঠে ফিরে যান: Day ${dayNames(s.days)}। আরও ${s.days.length} দিনের পাঠ পাস করলে আবার পরীক্ষা, তারপর নতুন পাঠ খুলবে।`, label: `Day ${s.k + 1} আবার করি`, run: () => go("beginner", { mode: "look", days: [s.k] }), more: ["সবগুলো না দেখে বলি", () => go("beginner", { mode: "blind", days: s.days })] };
  if (s.type === "look") return { text: `Day ${s.k + 1}: প্রথমে উত্তর দেখে দেখে বলুন, তারপর না দেখে।`, label: `Day ${s.k + 1} শুরু করি`, run: () => go("beginner", { mode: "look", days: [s.k] }) };
  if (s.type === "blind") {
    const last = db.last[s.k];
    return { text: (last !== undefined ? `Day ${s.k + 1}-এ না দেখে ৫টার মধ্যে ${last}টা ঠিক হয়েছে। ` : `Day ${s.k + 1} দেখে বলা হয়েছে। `) + `এবার না দেখে অন্তত ${DAY_NEED}টা ঠিক বললে পরের ধাপ খুলবে।`, label: `Day ${s.k + 1} না দেখে বলি`, run: () => go("beginner", { mode: "blind", days: s.days }), more: ["আগে দেখে বলি", () => go("beginner", { mode: "look", days: s.days })] };
  }
  if (s.type === "exam") {
    const { n, need } = examSize(s.c);
    return { text: `Day ${s.c} পর্যন্ত হয়েছে। এবার পরীক্ষা: পুরোনো পাঠ থেকে ঘুরিয়ে ফিরিয়ে ${n}টা প্রশ্ন, না দেখে। ${need}টা ঠিক হলে ${s.c === PART ? "Part 2 খুলবে" : s.c === BEGINNER.length ? "কোর্স শেষ" : "নতুন পাঠ খুলবে"}।`, label: "পরীক্ষা দিই", run: () => go("beginner", { mode: "exam", c: s.c }), more: s.c > 1 ? ["আগে ঝালিয়ে নিই", () => go("beginner", { mode: "blind", days: BEGINNER.map((_, k) => k).slice(Math.max(0, s.c - 5), s.c) })] : null };
  }
  return { text: "দুটো Part-ই পাস করেছেন! এবার Talk-এ গিয়ে Nova-র সাথে খোলা কথা বলুন। মাঝে মাঝে এখানে এসে না দেখে ঝালিয়ে নিন।", label: "Talk-এ যাই", run: () => go("talk") };
}
function advicePanel() {
  const a = advice();
  return h("div", { class: "panel", lang: "bn" }, h("p", {}, a.text),
    h("div", { class: "row" }, h("button", { class: "main", onclick: a.run }, a.label), a.more ? h("button", { onclick: a.more[1] }, a.more[0]) : null));
}

// Strict check. The learner's own name and a missing Yes/No are forgiven, a missing or extra "not" is not.
function grade(row, list) {
  const a = fillName(row[2]), target = words(a), own = new Set(row[2].includes("{name}") ? words(db.name || "Rahul") : []);
  const NO = /^(not|cannot|never)$/, YES = /^(yes|no)$/;
  return list.map(x => {
    const heard = words(x), { ok } = match(a, x);
    target.forEach((w, i) => { if (own.has(w)) ok[i] = true; });
    if (YES.test(target[0]) && !heard.some(w => YES.test(w))) ok[0] = true;
    const flip = target.some(w => NO.test(w)) !== heard.some(w => NO.test(w));
    return { ok, flip, score: flip ? 0 : ok.filter(Boolean).length / ok.length };
  }).sort((x, y) => y.score - x.score)[0];
}

// Old questions in random order. Ones that went wrong before come more often, and no day takes over the test.
function examItems(c) {
  const { n } = examSize(c), cap = Math.ceil(n / c) + 1, used = {};
  const pool = BEGINNER.slice(0, c).flatMap((L, k) => L.q.map((_, j) => ({ k, j, w: Math.random() + 0.3 * Math.min(2, db.weak[`${k}-${j}`] || 0) })));
  return pool.sort((x, y) => y.w - x.w).filter(x => (used[x.k] = (used[x.k] || 0) + 1) <= cap).slice(0, n).sort(() => Math.random() - 0.5);
}

let begDay = null; // the day chosen on the Beginner screen
function beginner(session) { if (session) drill(session); else beginnerHome(); }

function beginnerHome() {
  const step = nextStep(), no = begDay !== null && isOpen(begDay) ? begDay : step.k, L = BEGINNER[no], part = Math.floor(no / PART), part2 = isOpen(PART);
  const pick2 = k => () => { if (isOpen(k)) { begDay = k; go("beginner"); } else toast(k >= PART && !part2 ? "আগে Part 1-এর শেষ পরীক্ষা পাস করুন।" : "এটা এখনো বন্ধ। আগে আগের পাঠ পাস করুন।"); };
  const days = h("div", { class: "days" }, BEGINNER.slice(part * PART, (part + 1) * PART).map((x, i) => {
    const k = part * PART + i, open = isOpen(k);
    return h("button", { class: (k === no ? "on" : "") + (db.pass[k] ? " done" : "") + (open ? "" : " shut"), "aria-label": `Day ${k + 1}: ${x.t}${db.pass[k] ? ", passed" : open ? "" : ", locked"}`, onclick: pick2(k) }, (db.pass[k] ? "✓ " : open ? "" : "🔒 ") + "Day " + (k + 1));
  }));
  const seen = learned(), name = h("input", { value: db.name || "", placeholder: "Rahul", maxLength: 30, "aria-label": "Your name", oninput: e => { db.name = e.target.value.trim(); save(); } });
  const choose = (label, value) => h("select", { "aria-label": label }, seen.map(k => h("option", { value: k, selected: k === value }, "Day " + (k + 1))));
  const from = choose("From day", seen[0]), to = choose("To day", seen[seen.length - 1]);
  view.append(
    h("div", { class: "row parts" }, h("button", { class: part ? "" : "on", onclick: pick2(part ? 0 : no) }, "Part 1"), h("button", { class: part ? "on" : part2 ? "" : "shut", onclick: pick2(part ? no : PART) }, (part2 ? "" : "🔒 ") + "Part 2")),
    h("label", { class: "bar", lang: "bn" }, `${passedIn(part)} / ${PART} দিন পাস`, h("progress", { max: PART, value: passedIn(part) })),
    advicePanel(), days,
    h("h1", {}, L.t), h("p", { class: "dim", lang: "bn" }, L.bn + (db.pass[no] ? " (পাস)" : "")),
    h("div", { class: "row", lang: "bn" }, h("button", { onclick: () => go("beginner", { mode: "look", days: [no] }) }, "দেখে বলি"), h("button", { onclick: () => go("beginner", { mode: "blind", days: [no] }) }, "না দেখে বলি")),
    h("h2", { lang: "bn" }, "অনেক দিন একসাথে, না দেখে"),
    seen.length ? h("div", { class: "panel", lang: "bn" }, h("p", {}, "কোন দিন থেকে কোন দিন, বেছে নিন। Nova শুধু প্রশ্ন করবে, উত্তর আপনি বলবেন।"),
      h("div", { class: "range" }, from, h("span", {}, "থেকে"), to),
      h("button", { class: "main", onclick: () => { const [a, b] = [Number(from.value), Number(to.value)].sort((x, y) => x - y); go("beginner", { mode: "blind", days: seen.filter(k => k >= a && k <= b) }); } }, "না দেখে শুরু করি"))
      : h("p", { class: "dim", lang: "bn" }, "Day 1 একবার দেখে বললেই এটা চালু হবে।"),
    h("label", { lang: "bn", style: "margin-top:24px" }, "আপনার নাম (ইংরেজিতে লিখুন)", name));
  const on = days.children[no - part * PART]; days.scrollLeft = on.offsetLeft - days.offsetLeft - 60;
}

/* One practice session. mode: look (answer on screen), blind (answer hidden), exam (hidden, mixed old questions). */
function drill({ mode, days, c }) {
  const me = run, hidden = mode !== "look", began = Date.now();
  const items = mode === "exam" ? examItems(c) : days.flatMap(k => BEGINNER[k].q.map((_, j) => ({ k, j })));
  const results = []; let i = 0, round = 0, since = 0, nudge, micBroken = false;
  const box = h("div"), time = h("b", {}, "0:00"), right = h("b", { class: "good" }, "0"), wrong = h("b", { class: "bad" }, "0");
  view.append(h("div", { class: "row score", lang: "bn" }, h("span", {}, "সময় ", time), h("span", {}, "ঠিক ", right), h("span", {}, "ভুল ", wrong)), box);
  const tick = setInterval(() => { if (me !== run) clearInterval(tick); else time.textContent = clock((Date.now() - began) / 1000); }, 1000);
  stayAwake(true); ask();

  function ask() {
    const mine = ++round, { k, j } = items[i], row = BEGINNER[k].q[j], [q, qBn, a, sound, aBn] = row.map(fillName);
    const alive = () => me === run && mine === round;
    let turn = 0, tries = 0, first = null; since = Date.now(); // a new turn cancels whatever Nova was doing before
    const line = h("p", { class: "phrase", lang: "en" }, a), info = h("p", { class: "live", role: "status", lang: "bn" });
    const answer = h("div", { hidden }, line, h("p", { class: "sound", lang: "bn" }, sound));
    const show = h("button", { hidden: !hidden, lang: "bn", onclick: () => { reveal(); if (dot.classList.contains("listening")) info.textContent = "এবার দেখে একবার বলুন।"; } }, "উত্তর দেখান");
    const dot = h("span", { class: "dot" });
    const btn = (label, fn) => h("button", { lang: "bn", onclick: fn }, label);
    function state(cls, text) { dot.className = "dot " + cls; info.textContent = text; }
    // Only the first try counts. Seeing or hearing the answer first counts as wrong.
    function count(good) {
      if (first !== null) return;
      first = good;
      const d = today(), id = `${k}-${j}`;
      results.push({ k, j, good });
      right.textContent = results.filter(r => r.good).length; wrong.textContent = results.filter(r => !r.good).length;
      if (good) d.beg = (d.beg || 0) + 1;
      if (hidden) {
        if (good) { d.blindOk = (d.blindOk || 0) + 1; if (db.weak[id] && !--db.weak[id]) delete db.weak[id]; }
        else { d.blindBad = (d.blindBad || 0) + 1; db.weak[id] = Math.min(3, (db.weak[id] || 0) + 1); }
      }
      save();
    }
    function reveal() { if (hidden && answer.hidden && !micBroken) count(false); answer.hidden = false; show.hidden = true; }

    async function play(parts) {
      const t = ++turn; clearTimeout(nudge); closeMic(); state("speaking", "শুনুন…");
      for (const [text, rate] of parts) { await speak(text, rate); if (!alive() || t !== turn) return; await wait(250); if (!alive() || t !== turn) return; }
      hear(t);
    }
    function hear(t, note) {
      state("listening", note || (answer.hidden ? "এবার আপনি উত্তর দিন" : "এবার আপনি দেখে দেখে বলুন"));
      clearTimeout(nudge);
      // Nobody should get stuck: after a silence, show the answer and point to the listen button.
      nudge = setTimeout(() => { if (alive() && t === turn) { reveal(); info.textContent = "সময় নিন, দেখে বলুন। উচ্চারণ শুনতে “ধীরে শুনুন” চাপুন।"; } }, hidden ? 15000 : 10000);
      openMic(db.set.accent, {
        onText: x => { clearTimeout(nudge); info.textContent = x; },
        onFail: e => { clearTimeout(nudge); micBroken = true; state("", MIC_HELP_BN[e] || MIC_HELP_BN["not-allowed"]); },
        onTurn: list => { if (alive() && t === turn) judge(list); }
      });
    }
    async function judge(list) {
      const t = ++turn; clearTimeout(nudge); closeMic(); micBroken = false;
      const best = grade(row, list), good = best.score >= (hidden ? 0.8 : 0.6);
      count(good); reveal();
      let n = 0;
      line.replaceChildren(...a.split(" ").map(w => { const len = words(w).length, ok = best.ok.slice(n, n + len).every(Boolean); n += len; return h("span", { class: ok ? "ok" : "no" }, w + " "); }));
      if (!good && ++tries < 3) return hear(t, best.flip ? "“not” শব্দটা খেয়াল করুন। আবার বলুন।" : hidden ? "এটা ভুল ধরা হলো। এবার দেখে ঠিকটা বলুন।" : "প্রায় হয়েছে! লাল শব্দগুলো দেখে আবার বলুন।");
      state("speaking", good ? "দারুণ! ঠিক বলেছেন।" : "ভালো চেষ্টা! চলুন পরেরটা করি।");
      await speak(good ? pick(["Very good!", "Great!", "Well done!"]) : "Good try!", 0.9);
      if (alive() && t === turn) next();
    }
    function next() {
      if (first === null && hidden && !micBroken) count(false); // skipped
      turn++; round++; clearTimeout(nudge); hush(); closeMic();
      const d = today(), sec = Math.min(60, (Date.now() - since) / 1000);
      d.sec += sec; d.begSec = (d.begSec || 0) + sec; save();
      if (i < items.length - 1) { i++; ask(); } else finish();
    }
    box.replaceChildren(
      h("p", { class: "dim" }, `${mode === "exam" ? "Test" : "Day " + (k + 1)}: ${i + 1} / ${items.length}`),
      h("div", { class: "msg ai ask" }, h("span", { class: "dim small" }, "Nova"), h("strong", { lang: "en" }, q), h("div", { class: "bn", lang: "bn" }, qBn)),
      h("div", { class: "fix say" }, h("span", { class: "dim small", lang: "bn" }, hidden ? "ইংরেজিতে বলুন" : "আপনি বলুন"), answer, h("p", { class: "bn", lang: "bn" }, aBn), show),
      h("div", { class: "hear" }, dot, info),
      h("div", { class: "row" }, hidden ? btn("প্রশ্নটা আবার", () => play([[q, 0.8]])) : btn("আবার শুনুন", () => play([[a, 0.8]])), btn(hidden ? "উত্তর শুনুন" : "ধীরে শুনুন", () => { reveal(); play([[a, 0.55]]); }), btn("পরেরটা", next), btn("থামুন", () => go("beginner"))));
    play([[q, 0.8]]); // the answer is only shown; it is read aloud only when the learner taps a button
  }

  function finish() {
    clearInterval(tick); closeMic(); stayAwake(false);
    const ok = results.filter(r => r.good).length, spent = clock((Date.now() - began) / 1000), out = [];
    let good = true;
    if (mode === "look") { for (const k of days) db.beg[k] = dayKey(); out.push(h("h2", {}, "দেখে বলা শেষ!"), h("p", {}, "এবার উত্তর না দেখে একই প্রশ্নগুলো করুন।")); }
    else if (results.length < items.length) { good = false; out.push(h("h2", {}, "হিসাব করা গেল না"), h("p", {}, "মাইক কাজ করেনি, তাই নম্বর দেওয়া হয়নি। মাইক চালু করে আবার করুন।")); }
    else if (mode === "exam") {
      const { need } = examSize(c); good = ok >= need;
      if (good) db.exam[c] = dayKey();
      else for (const r of results) if (!r.good) { db.redo[r.k] = 1; delete db.pass[r.k]; }
      out.push(h("h2", {}, good ? "পরীক্ষায় পাস!" : "এবার হয়নি"), h("p", {}, `${items.length}টার মধ্যে ${ok}টা ঠিক। পাস করতে লাগে ${need}টা।`));
    } else {
      out.push(h("h2", {}, `${items.length}টার মধ্যে ${ok}টা ঠিক`));
      for (const k of days) {
        const n = results.filter(r => r.k === k && r.good).length; db.last[k] = n;
        if (n >= DAY_NEED) { db.beg[k] = db.beg[k] || dayKey(); db.pass[k] = dayKey(); delete db.redo[k]; } else good = false;
        out.push(h("p", { class: n >= DAY_NEED ? "good" : "bad" }, `Day ${k + 1}: ${n} / 5 ${n >= DAY_NEED ? "পাস" : "আবার করতে হবে"}`));
      }
    }
    save(); begDay = null;
    const missed = hidden ? results.filter(r => !r.good) : [];
    box.replaceChildren(
      h("div", { class: "panel result", lang: "bn" }, out, h("p", { class: "dim" }, `সময় লেগেছে ${spent}`)),
      h("h2", { lang: "bn" }, "এখন কী করবেন"), advicePanel(),
      ...(missed.length ? [h("h2", { lang: "bn" }, "এগুলো ভুল হয়েছে"), ...missed.map(r => { const x = BEGINNER[r.k].q[r.j].map(fillName); return h("div", { class: "panel" }, h("div", { class: "dim" }, `Day ${r.k + 1}: ${x[0]}`), h("b", {}, x[2]), h("div", { class: "bn", lang: "bn" }, x[3]), h("p", {}), h("button", { lang: "bn", onclick: () => speak(x[2], 0.7) }, "শুনুন")); })] : []));
    scrollTo(0, 0);
    speak(mode === "look" ? "Good job! Now try without looking." : good ? "Excellent! You passed." : "Not yet. Let's practise again.");
  }
}

// Beginner numbers for the Progress screen.
function beginnerProgress() {
  const used = Object.entries(db.days).filter(([, d]) => d.begSec || d.beg || d.blindOk || d.blindBad).sort(([a], [b]) => b.localeCompare(a));
  if (!used.length) return [];
  const sum = (list, key) => list.reduce((s, [, d]) => s + (d[key] || 0), 0), rate = list => percent(sum(list, "blindOk"), sum(list, "blindBad"));
  const tested = used.filter(([, d]) => d.blindOk || d.blindBad), now = rate(tested.slice(0, 3)), before = rate(tested.slice(3, 10));
  const weakDays = [...new Set(Object.keys(db.weak).map(id => Number(id.split("-")[0])))].sort((a, b) => a - b);
  const verdict = !tested.length ? "এখনো না দেখে বলা হয়নি। না দেখে বললে তবেই আসল উন্নতি বোঝা যাবে।"
    : tested.length > 3 ? (now > before + 3 ? `উন্নতি হচ্ছে: আগে ${before}% ঠিক হতো, এখন ${now}%।` : now < before - 3 ? `একটু পিছিয়েছেন: আগে ${before}% ঠিক হতো, এখন ${now}%। পুরোনো পাঠ ঝালিয়ে নিন।` : `আগের মতোই আছে: ${now}% ঠিক।`)
    : `না দেখে ${now}% ঠিক হচ্ছে। ${now >= 80 ? "ভালো চলছে।" : "৮০% হওয়া দরকার, আরও অভ্যাস করুন।"}`;
  const stat = (n, t) => h("div", {}, h("b", {}, String(n)), t);
  const parts = [0, 1].filter(p => !p || isOpen(PART));
  return [h("h2", {}, "Beginner"),
    h("div", { class: "stats", lang: "bn" }, stat(clock(today().begSec || 0), "আজকের সময়"), stat(clock(sum(used, "begSec")), "মোট সময়"), stat(sum(used, "blindOk"), "না দেখে ঠিক"), stat(sum(used, "blindBad"), "না দেখে ভুল")),
    ...parts.map(p => h("label", { class: "bar", lang: "bn" }, `Part ${p + 1}: ${passedIn(p)} / ${PART} দিন পাস`, h("progress", { max: PART, value: passedIn(p) }))),
    h("p", { lang: "bn" }, verdict), weakDays.length ? h("p", { lang: "bn", class: "bad" }, `দুর্বল পাঠ: Day ${dayNames(weakDays)}`) : null, advicePanel(),
    h("table", { lang: "bn" }, h("tr", {}, ["তারিখ", "সময়", "ঠিক", "ভুল", "%"].map(t => h("th", {}, t))),
      used.slice(0, 10).map(([day, d]) => h("tr", {}, [day.slice(8) + "/" + day.slice(5, 7), clock(d.begSec || 0), d.blindOk || 0, d.blindBad || 0, d.blindOk || d.blindBad ? percent(d.blindOk || 0, d.blindBad || 0) + "%" : "-"].map(t => h("td", {}, String(t))))))].filter(Boolean);
}

function talk(startNow) {
  const d = today(), L = LESSONS[d.lesson], me = run, no = LESSONS.indexOf(L);
  if (!chat || chat.L !== L) chat = { L, history: [], shown: [], left: basicQuestions(L), sample: COACH[no][0][1], drill: null };
  const c = chat; let state = "idle", began = 0, live = false, lang = db.set.accent, open = null; // open: turn still waiting for a reply
  const star = h("button", { class: "star", "aria-label": "Start or interrupt", onclick: tap });
  const status = h("div", { class: "status", role: "status" }), heard = h("div", { class: "live" });
  const log = h("div", { class: "log" }), mode = h("div");
  const field = h("input", { placeholder: "Or type here", "aria-label": "Type your answer" });
  const call = h("button", { onclick: () => live ? end() : begin() });
  const skip = h("button", { onclick: () => { if (c.drill) askNext("No problem.", "সমস্যা নেই।"); } }, "Skip this sentence");
  const bnBtn = h("button", { onclick: () => { lang = lang === "bn-IN" ? db.set.accent : "bn-IN"; if (!live) begin(true); else { hush(); listen(); } paint(); } });
  const NAMES = { idle: "Tap Start once, then just talk", listening: "Listening. Just talk.", thinking: "One second…", speaking: "Nova is talking. Tap the star to interrupt." };
  function paint() {
    star.className = "star " + state; status.textContent = state === "listening" && c.drill ? "Your turn. Say the green sentence." : NAMES[state];
    call.textContent = live ? "End" : "Start"; call.className = live ? "end" : "main";
    skip.hidden = !c.drill; bnBtn.hidden = !!c.drill;
    bnBtn.textContent = lang === "bn-IN" ? "Back to English" : "Say it in Bengali";
  }
  function set(s) {
    if (me !== run) return;
    const now = Date.now();
    if (state !== "idle" && began) { today().sec += Math.min(60, (now - began) / 1000); save(); }
    began = now; state = s; paint();
  }
  const bn = t => t ? h("div", { class: "bn", lang: "bn" }, t) : null;
  function bubble(m) {
    const btn = (label, rate) => h("button", { onclick: () => novaSays([[m.k === "fix" ? m.a.better : m.text, rate]]) }, label);
    if (m.k === "me") return h("div", { class: "msg me" }, m.text);
    if (m.k === "fix") return h("div", { class: "fix" }, h("span", { class: "dim small" }, COACHING[m.a.kind][0]),
      h("strong", {}, m.a.better), bn(m.a.better_bn), m.a.why_bn ? h("div", { class: "tip", lang: "bn" }, m.a.why_bn) : null,
      m.done ? h("div", { class: "done" }, "✓ You said it right") : null, h("div", { class: "row" }, btn("Listen", 0.75)));
    return h("div", { class: "msg ai" }, m.pre ? m.pre + " " + m.text : m.text, bn(m.a ? glue(m.preBn || "", m.a.reply_bn || "") : m.bn), h("div", { class: "row" }, btn("Again"), btn("Slower", 0.6)));
  }
  const draw = () => { if (me === run) log.replaceChildren(...c.shown.map(bubble)); }; // newest first, right under the star
  const onAir = () => live && me === run;

  function begin(quiet) {
    live = true; stayAwake(true); heard.textContent = "";
    if (c.drill && !quiet) return coach(c.drill);
    if (c.shown.length) return listen();
    c.history.push({ role: "assistant", content: L.open }); c.shown.unshift({ k: "ai", text: L.open, bn: COACH[no][0][0] }); draw();
    quiet ? listen() : novaSays([[L.open]]);
  }
  function end(message) { live = false; stayAwake(false); hush(); closeMic(); set("idle"); heard.textContent = message || ""; }
  async function novaSays(parts) { // [[text, rate], ...]
    closeMic(); set("speaking"); // mic is off here, or Nova would hear her own voice
    let id;
    for (const [text, rate] of parts) { id = speakId + 1; await speak(text, rate); if (me !== run || id !== speakId) return; }
    if (!live) return set("idle");
    await wait(150);
    if (onAir() && id === speakId) listen();
  }
  function listen() {
    set("listening"); heard.textContent = "";
    openMic(c.drill ? db.set.accent : lang, {
      onText: t => {
        if (open) { // still talking: take the turn back and join both parts
          const o = open; open = null; o.dead = true;
          c.history.pop(); c.shown.splice(c.shown.indexOf(o), 1); draw(); listen.carry = o.text; set("listening");
        }
        heard.textContent = glue(listen.carry || "", t);
      },
      onTurn: list => { const all = list.map(t => glue(listen.carry || "", t)); listen.carry = ""; c.drill ? repeat(all) : answer(all[0]); },
      onFail: e => end(micHelp(e))
    });
  }

  /* One turn: the learner answers, Nova gives the better sentence, the learner repeats it, then a new question comes. */
  async function answer(text) {
    const bengali = /[\u0980-\u09ff]/.test(text), m = open = { k: "me", text }, a = {}; let began = false;
    set("thinking"); heard.textContent = "";
    c.shown.unshift(m); c.history.push({ role: "user", content: text }); draw();
    const take = part => {
      if (m.dead) return;
      Object.assign(a, part);
      if (a.better && words(a.better).join(" ") === words(text).join(" ")) { a.better = ""; a.kind = "ok"; }
      if (a.better && !COACHING[a.kind]) a.kind = "wrong";
      if (began) return draw();
      if (!a.better && !a.reply) return;
      began = true; open = null; lang = db.set.accent;
      if (!bengali) { const t = today(); t.turns++; save(); if (t.turns === TURNS && me === run) toast(`${TURNS} answers done. Well done!`); }
      c.pending = { a, ready };
      if (!a.better) return askNext(pick(["Good!", "Well said!", "Nice sentence!"]), "ভালো বলেছেন!");
      c.drill = { k: "fix", a, tries: 0 }; c.shown.unshift(c.drill); draw();
      if (me === run) coach(c.drill);
    };
    let finish; const ready = new Promise(r => finish = r);
    const full = await think(c, text, bengali, take);
    take(full); finish();
    if (m.dead) return;
    if (a.better && a.kind !== "example" && a.kind !== "help") { db.fixes.unshift({ d: dayKey(), was: text, now: a.better, bn: a.better_bn, why: a.why_bn }); db.fixes.length = Math.min(db.fixes.length, 200); save(); }
    showMode(full.by);
  }
  const coach = f => novaSays([[COACHING[f.a.kind][0]], [f.a.better, Math.min(db.set.rate, 0.8)], ["Now you say it."]]);
  function repeat(list) {
    const f = c.drill, best = Math.max(...list.map(t => match(f.a.better, t).score));
    c.shown.unshift({ k: "me", text: list[0] }); draw();
    if (/^(skip|next|next question|skip it)$/i.test(list[0].trim())) return askNext("No problem.", "সমস্যা নেই।");
    if (best >= 0.75) {
      f.done = true; const t = today(); t.fixed = (t.fixed || 0) + 1; save();
      return askNext(pick(["Perfect!", "Excellent!", "Yes, that's it!"]), "একদম ঠিক!");
    }
    if (++f.tries >= 3) return askNext("Good effort. Let's try a new one.", "ভালো চেষ্টা। এবার নতুন একটা।");
    novaSays([["Almost. Listen again."], [f.a.better, 0.6], ["Your turn."]]);
  }
  async function askNext(pre, preBn) {
    const { a, ready } = c.pending; c.drill = null; closeMic(); hush();
    if (!a.reply) { set("thinking"); await ready; }
    const text = a.reply || "Tell me more about that.";
    c.history.push({ role: "assistant", content: text }); c.shown.unshift({ k: "ai", pre, preBn, text, a });
    if (me !== run) return;
    draw(); novaSays([[pre], [text]]);
  }
  function showMode(by) {
    if (by === "ai") return mode.replaceChildren();
    if (db.set.key) return mode.replaceChildren(h("p", { class: "dim small" }, "AI is resting (free limit or no connection). Simple lesson questions for now."));
    mode.replaceChildren(h("div", { class: "panel" }, h("p", {}, "AI is off. Nova can catch only common mistakes."), bn("AI চালু করলে Nova আপনার প্রতিটা বাক্য বুঝে ঠিক করে দেবে। একবারই করতে হয়, ফ্রি।"),
      h("p", {}), h("button", { onclick: () => go("settings") }, "Turn on free AI")));
  }
  function tap() {
    if (!live) return begin();
    if (state === "speaking") { hush(); listen(); }
    else if (state === "listening") mic?.flush(); // send now, without waiting
  }
  const form = h("form", { class: "typed", onsubmit: e => { e.preventDefault(); const t = field.value.trim(); if (t && state !== "thinking") { field.value = ""; hush(); closeMic(); c.drill ? repeat([t]) : answer(t); } } }, field, h("button", {}, "Send"));
  view.append(h("div", { class: "stage" }, h("h1", {}, L.t), star, status, heard),
    h("div", { class: "row", style: "justify-content:center;margin:8px 0 14px" }, call, skip, bnBtn), form, h("p", {}), log, mode);
  listen.carry = "";
  if (!db.set.key) showMode("basic");
  draw(); paint(); if (startNow === true) begin();
}

function progress() {
  const all = Object.values(db.days), now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const cells = Array(new Date(y, m, 1).getDay()).fill(0).map(() => h("span"));
  for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) { const d = db.days[dayKey(new Date(y, m, i))]; cells.push(h("i", { class: isFull(d) ? "full" : active(d) || d?.said ? "some" : "" }, String(i))); }
  const stat = (n, t) => h("div", {}, h("b", {}, String(n)), t);
  view.append(h("h1", {}, "Your progress"),
    h("div", { class: "stats" }, stat(streak(), "day streak"), stat(all.filter(isFull).length, "lessons done"), stat(Math.floor(all.reduce((s, d) => s + d.sec, 0) / 60), "total minutes")),
    ...beginnerProgress(),
    h("h2", {}, now.toLocaleDateString("en-US", { month: "long", year: "numeric" })), h("div", { class: "cal" }, cells),
    h("h2", {}, "My mistakes"),
    ...(db.fixes.length ? db.fixes.slice(0, 40).map(f => h("div", { class: "panel" }, h("div", { class: "dim" }, f.was), h("b", {}, f.now), f.bn ? h("div", { class: "bn", lang: "bn" }, f.bn) : null, f.why ? h("div", { class: "small" }, f.why) : null, h("p", {}), h("button", { onclick: () => speak(f.now, 0.8) }, "Listen")))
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
