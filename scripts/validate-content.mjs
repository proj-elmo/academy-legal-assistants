#!/usr/bin/env node
// Validates all structured educational content against docs/CONTENT_SCHEMA.md and
// docs/SIMULATION_SCHEMA.md. Usage:
//   node scripts/validate-content.mjs            # everything
//   node scripts/validate-content.mjs m05        # one module only
//   node scripts/validate-content.mjs sims       # firms + simulations only
//   node scripts/validate-content.mjs --strict   # treat count shortfalls as errors
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const C = join(ROOT, "content");
const args = process.argv.slice(2);
const strict = args.includes("--strict");
const only = args.find((a) => !a.startsWith("--"));

const errors = [];
const warnings = [];
const err = (f, m) => errors.push(`${f}: ${m}`);
const warn = (f, m) => warnings.push(`${f}: ${m}`);
const short = (f, m) => (strict ? err : warn)(f, m);

const COMPETENCIES = [
  "profession", "terminology", "conduct", "communication", "compliance", "documents", "matters",
  "deadlines", "finance", "disputes", "transactions", "personal", "technology", "infosec",
  "organisation", "judgement",
];
const QFORMATS = ["mcq", "msq", "tf", "order", "match", "fill"];
const POOLS = ["practice", "assessment", "exam"];
const BLOCKS = ["text", "callout", "example", "diagram", "check", "activity", "flashcards", "summary"];
const CALLOUTS = ["note", "practice", "caution", "escalate", "variation"];
const DIAGRAMS = ["flow", "hierarchy", "cycle", "timeline", "layers", "matrix"];
const ACTIVITIES = ["match", "sequence", "classify", "spot-error", "fill-blank", "prioritise", "branching", "email-compose", "compare", "decision-tree"];
const TASKS = ["prioritise", "select", "choose", "classify", "sequence", "proofread", "fields", "schedule", "reconcile", "compose", "branching"];
const FIRM_KINDS = ["international", "regional", "litigation-boutique", "private-client", "conveyancing", "employment"];
const PLACEHOLDER = /\b(TBD|TODO|lorem ipsum|placeholder|xxx+)\b|\.\.\.\s*$/i;

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    err(rel(file), `invalid JSON: ${e.message}`);
    return null;
  }
}
const rel = (f) => f.replace(ROOT + "/", "");
const isStr = (v) => typeof v === "string" && v.trim().length > 0;

function scanText(file, obj, path = "") {
  if (typeof obj === "string") {
    if (PLACEHOLDER.test(obj)) err(file, `placeholder-like text at ${path}: "${obj.slice(0, 60)}"`);
    if (/<\s*(script|iframe|style)/i.test(obj)) err(file, `raw HTML at ${path}`);
    return;
  }
  if (Array.isArray(obj)) obj.forEach((v, i) => scanText(file, v, `${path}[${i}]`));
  else if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) scanText(file, v, path ? `${path}.${k}` : k);
}

function checkQuestion(file, q, { requirePools = true, mod = null, lessons = null, sources = null } = {}) {
  const at = `${file} [${q?.id ?? "?"}]`;
  if (!q || typeof q !== "object") return err(file, "question is not an object");
  if (!isStr(q.id)) err(at, "missing id");
  if (!isStr(q.stem)) err(at, "missing stem");
  if (!QFORMATS.includes(q.format)) err(at, `bad format ${q.format}`);
  if (!COMPETENCIES.includes(q.competency)) err(at, `bad competency ${q.competency}`);
  if (![1, 2, 3].includes(q.difficulty)) err(at, `bad difficulty ${q.difficulty}`);
  if (!isStr(q.explanation)) err(at, "missing explanation");
  if (!Array.isArray(q.answer) || q.answer.length === 0) err(at, "missing answer");
  if (requirePools) {
    if (!Array.isArray(q.pools) || q.pools.length !== 1 || !POOLS.includes(q.pools[0])) err(at, `pools must be exactly one of ${POOLS}`);
    if (mod && q.module !== mod) err(at, `module ${q.module} != ${mod}`);
    if (lessons && q.lesson && !lessons.has(q.lesson)) err(at, `unknown lesson ${q.lesson}`);
  }
  if (sources && Array.isArray(q.sources)) for (const s of q.sources) if (!sources.has(s)) warn(at, `source ${s} not declared in module sources`);
  const opts = Array.isArray(q.options) ? q.options : [];
  const ids = new Set(opts.map((o) => o.id));
  if (ids.size !== opts.length) err(at, "duplicate option ids");
  for (const o of opts) if (!isStr(o.id) || !isStr(o.text)) err(at, "option missing id/text");
  switch (q.format) {
    case "mcq":
      if (opts.length < 3 || opts.length > 5) err(at, "mcq needs 3–5 options");
      if (q.answer?.length !== 1) err(at, "mcq needs exactly one answer");
      break;
    case "msq":
      if (opts.length < 4 || opts.length > 6) err(at, "msq needs 4–6 options");
      if ((q.answer?.length ?? 0) < 2) err(at, "msq needs ≥2 answers");
      if (q.answer?.length === opts.length) err(at, "msq cannot have every option correct");
      break;
    case "tf":
      if (opts.length !== 2 || !ids.has("t") || !ids.has("f")) err(at, "tf options must be t/f");
      if (q.answer?.length !== 1) err(at, "tf needs one answer");
      break;
    case "order":
      if (opts.length < 3) err(at, "order needs ≥3 options");
      if (JSON.stringify(q.answer) !== JSON.stringify(opts.map((o) => o.id))) err(at, "order answer must equal option ids in listed order");
      break;
    case "match": {
      const t = Array.isArray(q.targets) ? q.targets : [];
      if (t.length < 3) err(at, "match needs ≥3 targets");
      const tids = new Set(t.map((x) => x.id));
      for (const a of q.answer ?? []) {
        const [l, r] = String(a).split(":");
        if (!ids.has(l) || !tids.has(r)) err(at, `bad match pair ${a}`);
      }
      if ((q.answer?.length ?? 0) !== opts.length) err(at, "match answer must pair every left item");
      break;
    }
    case "fill":
      if (!q.stem.includes("____")) err(at, "fill stem must contain ____");
      break;
  }
  if (q.format !== "fill" && q.format !== "match" && q.format !== "order")
    for (const a of q.answer ?? []) if (!ids.has(a)) err(at, `answer ${a} not an option`);
}

function checkActivity(file, a, kinds) {
  const at = `${file} [${a?.id ?? "activity"}]`;
  if (!a || !ACTIVITIES.includes(a.kind)) return err(at, `bad activity kind ${a?.kind}`);
  kinds.add(a.kind);
  if (!isStr(a.id)) err(at, "activity missing id");
  if (!isStr(a.title)) err(at, "activity missing title");
  if (!isStr(a.instructions)) err(at, "activity missing instructions");
  if (a.competency && !COMPETENCIES.includes(a.competency)) err(at, `bad competency ${a.competency}`);
  const need = (cond, m) => cond || err(at, m);
  switch (a.kind) {
    case "match": need(Array.isArray(a.pairs) && a.pairs.length >= 3 && a.pairs.every((p) => isStr(p.left) && isStr(p.right)), "match needs ≥3 pairs"); break;
    case "sequence": need(Array.isArray(a.items) && a.items.length >= 3 && a.items.every(isStr), "sequence needs ≥3 string items"); break;
    case "classify":
      need(Array.isArray(a.categories) && a.categories.length >= 2, "classify needs ≥2 categories");
      need(Array.isArray(a.items) && a.items.length >= 4 && a.items.every((i) => isStr(i.text) && a.categories.includes(i.category)), "classify items must use declared categories");
      break;
    case "spot-error": {
      const segs = a.segments ?? [];
      const errs = segs.filter((s) => s.error);
      need(segs.length >= 6 && errs.length >= 2, "spot-error needs ≥6 segments and ≥2 errors");
      need(errs.every((s) => isStr(s.error.fix) && isStr(s.error.why)), "errors need fix + why");
      break;
    }
    case "fill-blank": {
      const bl = a.blanks ?? [];
      need(isStr(a.text) && bl.length >= 1, "fill-blank needs text and blanks");
      for (const b of bl) {
        need(a.text.includes(`[[${b.id}]]`), `blank [[${b.id}]] missing from text`);
        need(Array.isArray(b.options) && b.options.includes(b.answer), `blank ${b.id} answer must be an option`);
      }
      break;
    }
    case "prioritise": need(Array.isArray(a.items) && a.items.length >= 3 && a.items.every((i) => isStr(i.text)), "prioritise needs ≥3 items"); break;
    case "branching": checkBranching(at, a); break;
    case "email-compose":
      need(Array.isArray(a.parts) && a.parts.length >= 2, "email-compose needs ≥2 parts");
      for (const p of a.parts ?? []) need(Array.isArray(p.options) && p.options.some((o) => o.correct), `part ${p.label} needs a correct option`);
      break;
    case "compare": need(Array.isArray(a.rows) && a.rows.length >= 4 && a.rows.some((r) => r.changed), "compare needs ≥4 rows with a change"); break;
    case "decision-tree": {
      const n = a.nodes ?? {};
      need(n[a.start], "decision-tree start node missing");
      for (const [k, v] of Object.entries(n)) {
        if (v.options) for (const o of v.options) need(n[o.next], `decision-tree ${k} → ${o.next} missing`);
        else need(isStr(v.outcome), `decision-tree node ${k} needs options or outcome`);
      }
      for (const s of a.scenarios ?? []) need(n[s.expected]?.outcome, `scenario expected ${s.expected} is not an outcome`);
      break;
    }
  }
}

function checkBranching(at, a) {
  const n = a.nodes ?? {};
  if (!n[a.start]) return err(at, "branching start node missing");
  let ends = 0;
  for (const [k, v] of Object.entries(n)) {
    if (!isStr(v.text)) err(at, `branching node ${k} missing text`);
    if (v.end) { ends++; continue; }
    if (!Array.isArray(v.choices) || v.choices.length < 2) err(at, `branching node ${k} needs ≥2 choices or end:true`);
    for (const c of v.choices ?? []) {
      if (!n[c.next]) err(at, `branching ${k} → ${c.next} missing`);
      if (![0, 1, 2].includes(c.score)) err(at, `branching ${k} choice score must be 0–2`);
    }
  }
  if (!ends) err(at, "branching needs an end node");
}

const diagramIds = new Set();
function checkDiagram(file, d) {
  const at = `${file} [${d.id ?? "diagram"}]`;
  if (!DIAGRAMS.includes(d.kind)) err(at, `bad diagram kind ${d.kind}`);
  if (!isStr(d.id) || !isStr(d.title)) err(at, "diagram needs id/title");
  if (diagramIds.has(d.id)) err(at, "duplicate diagram id");
  diagramIds.add(d.id);
  const nodes = d.nodes ?? [];
  if (nodes.length < 3) err(at, "diagram needs ≥3 nodes");
  for (const n of nodes) if (!isStr(n.id) || !isStr(n.label) || !isStr(n.detail)) err(at, `node ${n.id} needs id/label/detail`);
  if (d.kind === "hierarchy") {
    const roots = nodes.filter((n) => !n.parent);
    if (roots.length !== 1) err(at, "hierarchy needs exactly one root");
    const ids = new Set(nodes.map((n) => n.id));
    for (const n of nodes) if (n.parent && !ids.has(n.parent)) err(at, `unknown parent ${n.parent}`);
  }
  if (d.kind === "matrix") {
    if (!d.axes?.x || !d.axes?.y) err(at, "matrix needs axes");
    for (const n of nodes) if (!["q1", "q2", "q3", "q4"].includes(n.group)) err(at, `matrix node ${n.id} needs group q1–q4`);
  }
}

const allQuestionIds = new Set();
const summary = { cpdUnits: 0, cpdQuestions: 0, cpdMinutes: 0, modules: 0, lessons: 0, questions: 0, flashcards: 0, daily: 0, diagrams: 0, activities: 0, simulations: 0, firms: 0, minutes: 0, revalidation: 0, resources: 0 };

function validateModule(dir) {
  const id = dir.split("/").pop();
  const mfile = join(dir, "module.json");
  if (!existsSync(mfile)) return err(rel(dir), "missing module.json");
  const m = readJson(mfile);
  if (!m) return;
  const f = rel(mfile);
  summary.modules++;
  scanText(f, m);
  for (const k of ["id", "title", "slug", "summary", "description", "version", "reviewedOn"]) if (!isStr(m[k])) err(f, `missing ${k}`);
  if (m.id !== id) err(f, `id ${m.id} != folder ${id}`);
  if (!Array.isArray(m.outcomes) || m.outcomes.length < 3) err(f, "needs ≥3 outcomes");
  if (!Array.isArray(m.competencies) || !m.competencies.every((c) => COMPETENCIES.includes(c))) err(f, "bad competencies");
  const sources = new Set();
  for (const s of m.sources ?? []) {
    if (!isStr(s.id) || !isStr(s.title) || !isStr(s.publisher) || !/^https:\/\//.test(s.url ?? "")) err(f, `bad source ${s.id}`);
    sources.add(s.id);
  }
  if (sources.size < 2) warn(f, "fewer than 2 sources");
  const cards = new Set();
  for (const c of m.flashcards ?? []) {
    if (!isStr(c.id) || !isStr(c.front) || !isStr(c.back)) err(f, `bad flashcard ${c.id}`);
    if (cards.has(c.id)) err(f, `duplicate flashcard ${c.id}`);
    cards.add(c.id);
  }
  summary.flashcards += cards.size;
  if (cards.size < 20) short(f, `only ${cards.size} flashcards (target 20)`);

  const lessons = new Set(m.lessons ?? []);
  if (lessons.size < 6) short(f, `only ${lessons.size} lessons (target ≥6)`);
  const kinds = new Set();
  let diagrams = 0;
  let minutes = 0;
  for (const lid of m.lessons ?? []) {
    const lf = join(dir, "lessons", `${lid}.json`);
    if (!existsSync(lf)) { err(f, `lesson file missing: ${lid}`); continue; }
    const l = readJson(lf);
    if (!l) continue;
    const r = rel(lf);
    summary.lessons++;
    scanText(r, l);
    if (l.id !== lid || l.module !== id) err(r, "id/module mismatch");
    for (const k of ["title", "summary"]) if (!isStr(l[k])) err(r, `missing ${k}`);
    if (!COMPETENCIES.includes(l.competency)) err(r, `bad competency ${l.competency}`);
    if (!(l.estimatedMinutes >= 8 && l.estimatedMinutes <= 45)) err(r, "estimatedMinutes should be 8–45");
    minutes += l.estimatedMinutes || 0;
    const blocks = l.blocks ?? [];
    if (blocks.length < 8) short(r, `only ${blocks.length} blocks`);
    let words = 0, checks = 0, acts = 0;
    for (const b of blocks) {
      if (!BLOCKS.includes(b.type)) { err(r, `bad block type ${b.type}`); continue; }
      const textOf = [b.md, b.scenario, b.takeaway, ...(b.steps ?? []).map((s) => s.md)].filter(Boolean).join(" ");
      words += textOf.split(/\s+/).filter(Boolean).length;
      if (b.type === "text" && !isStr(b.md)) err(r, "text block needs md");
      if (b.type === "callout" && (!CALLOUTS.includes(b.variant) || !isStr(b.md))) err(r, `bad callout ${b.variant}`);
      if (b.type === "example" && (!isStr(b.title) || !isStr(b.scenario))) err(r, "example needs title + scenario");
      if (b.type === "diagram") { diagrams++; summary.diagrams++; checkDiagram(r, b); }
      if (b.type === "check") { checks++; checkQuestion(r, { ...b.question, pools: undefined }, { requirePools: false }); }
      if (b.type === "activity") { acts++; summary.activities++; checkActivity(r, b.activity, kinds); }
      if (b.type === "flashcards") for (const c of b.cards ?? []) if (!cards.has(c)) err(r, `unknown flashcard ${c}`);
      if (b.type === "summary" && !(Array.isArray(b.points) && b.points.length >= 2)) err(r, "summary needs ≥2 points");
    }
    if (words < 700) short(r, `only ~${words} words of reading (target 1,000+)`);
    if (!checks) err(r, "needs ≥1 check block");
    if (!acts) err(r, "needs ≥1 activity block");
  }
  summary.minutes += minutes;
  if (diagrams < 3) short(f, `only ${diagrams} diagrams (target ≥3)`);
  if (kinds.size < 5) short(f, `only ${kinds.size} activity kinds (target ≥5)`);

  const qf = join(dir, "questions.json");
  if (!existsSync(qf)) err(f, "missing questions.json");
  else {
    const qd = readJson(qf);
    const qs = qd?.questions ?? [];
    scanText(rel(qf), qd);
    const pools = { practice: 0, assessment: 0, exam: 0 };
    for (const q of qs) {
      checkQuestion(rel(qf), q, { mod: id, lessons, sources });
      if (allQuestionIds.has(q.id)) err(rel(qf), `duplicate question id ${q.id}`);
      allQuestionIds.add(q.id);
      if (q.pools?.[0] in pools) pools[q.pools[0]]++;
    }
    summary.questions += qs.length;
    if (qs.length < 55) short(rel(qf), `only ${qs.length} questions (target ≥55)`);
    if (pools.assessment < 12) short(rel(qf), `only ${pools.assessment} assessment questions (target 15)`);
    if (pools.exam < 15) short(rel(qf), `only ${pools.exam} exam questions (target 20)`);
  }

  const df = join(dir, "daily.json");
  if (!existsSync(df)) short(f, "missing daily.json");
  else {
    const dd = readJson(df);
    scanText(rel(df), dd);
    for (const it of dd?.items ?? []) {
      if (!isStr(it.id) || !isStr(it.title) || !isStr(it.scenario)) err(rel(df), `bad daily item ${it.id}`);
      checkQuestion(rel(df), { ...it.question, competency: it.question?.competency ?? it.competency }, { requirePools: false });
    }
    summary.daily += dd?.items?.length ?? 0;
    if ((dd?.items?.length ?? 0) < 8) short(rel(df), "fewer than 8 daily items");
  }
}

const firms = new Map();
function validateFirm(file) {
  const fm = readJson(file);
  if (!fm) return;
  const r = rel(file);
  summary.firms++;
  scanText(r, fm);
  if (!FIRM_KINDS.includes(fm.kind)) err(r, `bad firm kind ${fm.kind}`);
  if (!isStr(fm.domain) || !fm.domain.endsWith(".example")) err(r, "domain must end in .example");
  const people = new Set((fm.people ?? []).map((p) => p.id));
  const clients = new Set((fm.clients ?? []).map((c) => c.id));
  for (const p of fm.people ?? []) if (p.email && !p.email.endsWith(".example")) err(r, `email ${p.email} must end .example`);
  for (const c of fm.clients ?? []) if (c.email && !c.email.endsWith(".example")) err(r, `client email ${c.email} must end .example`);
  for (const mt of fm.matters ?? []) {
    if (!clients.has(mt.client)) err(r, `matter ${mt.id} unknown client ${mt.client}`);
    if (!people.has(mt.feeEarner)) err(r, `matter ${mt.id} unknown fee earner ${mt.feeEarner}`);
  }
  if (people.size < 6) warn(r, "fewer than 6 people");
  firms.set(fm.id, { people, clients, matters: new Set((fm.matters ?? []).map((m) => m.id)) });
}

const DATE_RE = /^D[+-]\d+( \d{2}:\d{2})?$/;
function validateSim(file) {
  const s = readJson(file);
  if (!s) return;
  const r = rel(file);
  summary.simulations++;
  scanText(r, s);
  for (const k of ["id", "title", "summary", "firm", "module", "you", "briefing", "debrief"]) if (!isStr(s[k])) err(r, `missing ${k}`);
  if (`${s.id}.json` !== file.split("/").pop()) err(r, "id must match filename");
  if (!/^m(0[1-9]|1\d|20)$/.test(s.module ?? "")) err(r, `bad module ${s.module}`);
  if (!Array.isArray(s.competencies) || !s.competencies.length || !s.competencies.every((c) => COMPETENCIES.includes(c))) err(r, "bad competencies");
  const firm = firms.get(s.firm);
  if (!firm) err(r, `unknown firm ${s.firm}`);
  const ws = s.workspace ?? {};
  const docIds = new Set((ws.documents ?? []).map((d) => d.id));
  const billIds = new Set((ws.billing ?? []).map((b) => b.id));
  const who = (v) => v === "you" || firm?.people.has(v) || /<[^>]+@[^>]+\.example>/.test(v ?? "") || /^[^<@]+$/.test(v ?? "");
  for (const e of ws.emails ?? []) {
    if (!isStr(e.subject) || !isStr(e.body)) err(r, `email ${e.id} needs subject/body`);
    if (!DATE_RE.test(e.received ?? "")) err(r, `email ${e.id} bad date ${e.received}`);
    if (!who(e.from)) err(r, `email ${e.id} bad from ${e.from}`);
    if (/@(?![^\s>]*\.example\b)[\w.-]+\.\w+/.test(e.from ?? "")) err(r, `email ${e.id} from address must be .example`);
    for (const a of e.attachments ?? []) if (!docIds.has(a)) err(r, `email ${e.id} unknown attachment ${a}`);
  }
  for (const d of ws.documents ?? []) if (!isStr(d.title) || !isStr(d.body)) err(r, `document ${d.id} needs title/body`);
  for (const c of ws.calendar ?? []) if (!DATE_RE.test(c.start ?? "") || !DATE_RE.test(c.end ?? "")) err(r, `calendar ${c.id} bad dates`);
  for (const m of ws.matters ?? []) if (firm && !firm.matters.has(m)) err(r, `unknown matter ${m}`);
  for (const b of ws.billing ?? []) if (!DATE_RE.test(b.date ?? "") || firm && !firm.people.has(b.person)) err(r, `billing ${b.id} bad date/person`);
  const panels = ["calendar", "tasks", "matters", "billing", "chat"].filter((k) => (ws[k] ?? []).length > 0).length;
  if ((ws.emails ?? []).length + (ws.documents ?? []).length < 4) err(r, "workspace needs ≥4 emails/documents");
  if (panels < 2) warn(r, "workspace should populate ≥3 panels besides inbox/documents");
  const tasks = s.tasks ?? [];
  if (tasks.length < 3 || tasks.length > 7) err(r, "needs 3–6 tasks");
  const tids = new Set();
  for (const t of tasks) {
    const at = `${r} [${t.id}]`;
    if (tids.has(t.id)) err(at, "duplicate task id");
    tids.add(t.id);
    if (!TASKS.includes(t.kind)) { err(at, `bad task kind ${t.kind}`); continue; }
    for (const k of ["title", "instructions", "rubric", "modelAnswer"]) if (!isStr(t[k])) err(at, `missing ${k}`);
    if (!(t.weight >= 1 && t.weight <= 5)) err(at, "weight 1–5");
    const opts = t.options ?? [];
    switch (t.kind) {
      case "prioritise": case "sequence": if ((t.items ?? []).length < 3) err(at, "needs ≥3 items"); break;
      case "select": if (opts.length < 4 || !opts.some((o) => o.correct)) err(at, "select needs ≥4 options incl. correct"); break;
      case "choose": if (opts.length < 3 || opts.filter((o) => o.correct).length !== 1) err(at, "choose needs ≥3 options, exactly 1 correct"); break;
      case "classify": if (!(t.items ?? []).every((i) => (t.categories ?? []).includes(i.category))) err(at, "classify categories mismatch"); break;
      case "proofread": if ((t.segments ?? []).filter((g) => g.error).length < 2) err(at, "proofread needs ≥2 errors"); if (t.document && !docIds.has(t.document)) err(at, "unknown document"); break;
      case "fields": for (const fl of t.fields ?? []) if (!(fl.options ?? []).includes(fl.answer)) err(at, `field ${fl.id} answer not in options`); break;
      case "schedule": {
        const sl = new Set((t.slots ?? []).map((x) => x.id));
        for (const it of t.items ?? []) if (!(it.valid ?? []).every((v) => sl.has(v)) || !(it.valid ?? []).includes(it.best)) err(at, `schedule item ${it.id} slots invalid`);
        break;
      }
      case "reconcile": for (const e of t.entries ?? []) { if (!billIds.has(e.id)) err(at, `unknown billing entry ${e.id}`); if (!(t.actions ?? []).includes(e.answer)) err(at, `answer ${e.answer} not an action`); } break;
      case "compose": for (const p of t.parts ?? []) if (!(p.options ?? []).some((o) => o.correct)) err(at, `part ${p.label} needs a correct option`); break;
      case "branching": checkBranching(at, t); break;
    }
  }
  const vars = Object.keys(s.variables ?? {});
  const txt = JSON.stringify(s);
  for (const m of txt.matchAll(/\{\{([\w:+-]+)\}\}/g)) {
    const k = m[1];
    if (k.startsWith("date:") || k.startsWith("day:")) { if (!DATE_RE.test(k.split(":")[1])) err(r, `bad date token ${k}`); continue; }
    if (!vars.includes(k)) err(r, `unknown variable {{${k}}}`);
  }
  summary.minutes += s.estimatedMinutes || 0;
}

// ---- run ----
const modsDir = join(C, "course/acla/modules");
if (!only || /^m\d\d$/.test(only)) {
  const dirs = existsSync(modsDir) ? readdirSync(modsDir).filter((d) => /^m\d\d$/.test(d)).sort() : [];
  for (const d of dirs) if (!only || only === d) validateModule(join(modsDir, d));
}
if (!only || only === "sims") {
  const fd = join(C, "firms");
  if (existsSync(fd)) for (const f of readdirSync(fd).filter((x) => x.endsWith(".json"))) validateFirm(join(fd, f));
  const sd = join(C, "simulations");
  if (existsSync(sd)) for (const f of readdirSync(sd).filter((x) => x.endsWith(".json"))) validateSim(join(sd, f));
}
if (!only || only === "reval") {
  const rf = join(C, "revalidation/questions.json");
  if (existsSync(rf)) {
    const rd = readJson(rf);
    for (const q of rd?.questions ?? []) {
      checkQuestion(rel(rf), q, { requirePools: false });
      if (allQuestionIds.has(q.id)) err(rel(rf), `duplicate id ${q.id}`);
      allQuestionIds.add(q.id);
    }
    summary.revalidation = rd?.questions?.length ?? 0;
  }
}
if (!only || only === "cpd" || /^cpd-\d{3}$/.test(only)) {
  const catFile = join(C, "cpd/catalogue.json");
  const cat = existsSync(catFile) ? readJson(catFile) : null;
  const catIds = new Set((cat?.categories ?? []).map((c) => c.id));
  const planned = new Map((cat?.units ?? []).map((u) => [u.id, u]));
  const ud = join(C, "cpd/units");
  const files = existsSync(ud) ? readdirSync(ud).filter((x) => x.endsWith(".json")).sort() : [];
  for (const fn of files) {
    if (only && only !== "cpd" && fn !== `${only}.json`) continue;
    const file = join(ud, fn);
    const u = readJson(file);
    if (!u) continue;
    const r = rel(file);
    summary.cpdUnits++;
    scanText(r, u);
    const plan = planned.get(u.id);
    if (`${u.id}.json` !== fn) err(r, "file name must match id");
    if (!plan) err(r, `id ${u.id} is not in content/cpd/catalogue.json`);
    else {
      if (plan.title !== u.title) err(r, `title must match the catalogue: "${plan.title}"`);
      if (plan.category !== u.category) err(r, `category must match the catalogue: ${plan.category}`);
    }
    if (!catIds.has(u.category)) err(r, `unknown category ${u.category}`);
    for (const k of ["title", "summary", "reviewedOn"]) if (!isStr(u[k])) err(r, `missing ${k}`);
    if (!(u.estimatedMinutes >= 15 && u.estimatedMinutes <= 60)) err(r, "estimatedMinutes should be 15–60");
    summary.cpdMinutes += u.estimatedMinutes || 0;
    if (!Array.isArray(u.competencies) || !u.competencies.length || u.competencies.some((c) => !COMPETENCIES.includes(c))) err(r, "competencies must be ≥1 valid competency id");
    if (!Array.isArray(u.objectives) || u.objectives.length < 3) err(r, "needs ≥3 learning objectives");
    if (!Array.isArray(u.sources) || !u.sources.length) err(r, "needs ≥1 source");
    const sourceIds = new Set((u.sources ?? []).map((x) => x.id));
    for (const src of u.sources ?? []) if (!isStr(src.id) || !isStr(src.title) || !/^https:\/\//.test(src.url ?? "")) err(r, `bad source ${src.id}`);
    const kinds = new Set();
    let words = 0, checks = 0, acts = 0, diagrams = 0, examples = 0;
    for (const b of u.blocks ?? []) {
      if (!BLOCKS.includes(b.type) || b.type === "flashcards") { err(r, `bad block type ${b.type}`); continue; }
      const textOf = [b.md, b.scenario, b.takeaway, ...(b.steps ?? []).map((x) => x.md)].filter(Boolean).join(" ");
      words += textOf.split(/\s+/).filter(Boolean).length;
      if (b.type === "text" && !isStr(b.md)) err(r, "text block needs md");
      if (b.type === "callout" && (!CALLOUTS.includes(b.variant) || !isStr(b.md))) err(r, `bad callout ${b.variant}`);
      if (b.type === "example") { examples++; if (!isStr(b.title) || !isStr(b.scenario)) err(r, "example needs title + scenario"); }
      if (b.type === "diagram") { diagrams++; summary.diagrams++; checkDiagram(r, b); }
      if (b.type === "check") {
        checks++;
        checkQuestion(r, { ...b.question, pools: undefined }, { requirePools: false });
        if (allQuestionIds.has(b.question.id)) err(r, `duplicate question id ${b.question.id}`);
        allQuestionIds.add(b.question.id);
        if (!String(b.question.id).startsWith(u.id + "-")) err(r, `check id ${b.question.id} must start with ${u.id}-`);
      }
      if (b.type === "activity") { acts++; checkActivity(r, b.activity, kinds); if (!String(b.activity.id).startsWith(u.id + "-")) err(r, `activity id must start with ${u.id}-`); }
      if (b.type === "summary" && !(Array.isArray(b.points) && b.points.length >= 3)) err(r, "summary needs ≥3 points");
    }
    if (words < 1100) short(r, `only ~${words} words of reading (target 1,400+)`);
    if (!diagrams) err(r, "needs ≥1 diagram block (interactive graphic)");
    if (!acts) err(r, "needs ≥1 activity block (interactive exercise)");
    if (!checks) err(r, "needs ≥1 check block");
    if (!examples) err(r, "needs ≥1 example block (practical scenario)");
    if ((u.blocks ?? []).at(-1)?.type !== "summary") err(r, "last block must be a summary");
    const qs = u.questions ?? [];
    if (qs.length < 12) err(r, `assessment bank has ${qs.length} questions (need ≥12)`);
    summary.cpdQuestions += qs.length;
    const fmts = new Set();
    for (const q of qs) {
      checkQuestion(r, { ...q, pools: undefined }, { requirePools: false });
      fmts.add(q.format);
      if (!String(q.id).startsWith(u.id + "-q")) err(r, `question id ${q.id} must start with ${u.id}-q`);
      if (allQuestionIds.has(q.id)) err(r, `duplicate question id ${q.id}`);
      allQuestionIds.add(q.id);
      for (const sid of q.sources ?? []) if (!sourceIds.has(sid)) err(r, `question ${q.id} cites unknown source ${sid}`);
    }
    if (fmts.size < 3) short(r, `assessment uses only ${fmts.size} question formats (target ≥3)`);
  }
}
if (!only || only === "resources") {
  const rd = join(C, "resources");
  if (existsSync(rd)) for (const f of readdirSync(rd).filter((x) => x.endsWith(".md"))) {
    const t = readFileSync(join(rd, f), "utf8");
    summary.resources++;
    if (!/^---\n(?:[\s\S]*?\n)?title: .+[\s\S]*?\n---\n/.test(t)) err(`content/resources/${f}`, "needs front matter with title");
    if (PLACEHOLDER.test(t.replace(/\.\.\.\s*$/gm, ""))) warn(`content/resources/${f}`, "placeholder-like text");
  }
}

console.log("Content summary:", JSON.stringify({ ...summary, hours: +(summary.minutes / 60).toFixed(1) }));
if (warnings.length) console.log(`\n${warnings.length} warning(s):\n  ` + warnings.slice(0, 200).join("\n  "));
if (errors.length) {
  console.log(`\n${errors.length} error(s):\n  ` + errors.slice(0, 300).join("\n  "));
  process.exit(1);
}
console.log("\nOK — no errors.");
