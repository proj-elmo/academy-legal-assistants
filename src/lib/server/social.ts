import library from "../../../content/social/library.json";
import walkthroughs from "../../../content/social/walkthroughs.json";
import captures from "../../../content/social/walkthrough-captures.json";
import { MODULES, getLesson } from "~/lib/content";
import { all, first } from "~/lib/server/db";
import { appUrl } from "~/lib/server/env";
import { fillVars, flowVars } from "~/lib/server/flows";

/**
 * Social media asset generator (Admin → Social media). Deterministic, no runtime AI: posts are built from
 * the copy library in content/social/library.json, real lesson summaries (awareness) and published
 * Insights articles (blog). Prices, counts and thresholds come from settings and content via flowVars.
 * This module produces a spec; the admin page renders it to canvas and exports PNG, PDF, ZIP or video.
 */

export type FormatId = "static" | "carousel" | "video" | "story" | "walkthrough";
export type ContentType = "informative" | "awareness" | "benefits" | "credibility" | "comprehensive" | "fees" | "work" | "sales" | "free" | "blog";
export type SlideKind = "cover" | "point" | "list" | "stat" | "price" | "cta";

interface PlatformDef {
  label: string;
  sizes: Partial<Record<FormatId, [number, number]>>;
  hashtags: number;
  /** Where the link goes: in the caption, or "link in bio" (Instagram, TikTok). */
  linkInCaption: boolean;
  captionMax: number;
  notes: Partial<Record<FormatId, string>>;
}

export const PLATFORMS: Record<string, PlatformDef> = {
  linkedin: {
    label: "LinkedIn", hashtags: 3, linkInCaption: true, captionMax: 3000,
    sizes: { static: [1080, 1350], carousel: [1080, 1350], video: [1080, 1350] },
    notes: {
      carousel: "Upload the PDF as a document post (Add a document) so it shows as a swipeable carousel. Give the document a title when LinkedIn asks.",
      static: "Portrait 4:5 takes the most space in the feed. Put the link in the post text, or in the first comment if you prefer.",
      video: "LinkedIn plays video muted by default, which is why the text is on screen.",
    },
  },
  instagram: {
    label: "Instagram", hashtags: 8, linkInCaption: false, captionMax: 2200,
    sizes: { static: [1080, 1350], carousel: [1080, 1350], video: [1080, 1920], story: [1080, 1920] },
    notes: {
      carousel: "Upload the slides from the ZIP in order (up to 20). Keep the first slide as the cover.",
      video: "Post as a Reel. Choose a cover frame from the first scene, or upload the cover PNG. Add music in Instagram if you want it; the file is silent.",
      story: "Add a link sticker pointing to the link below.",
      static: "Links in captions are not clickable on Instagram, so the caption says 'link in bio'.",
    },
  },
  facebook: {
    label: "Facebook", hashtags: 2, linkInCaption: true, captionMax: 3000,
    sizes: { static: [1080, 1350], carousel: [1080, 1080], video: [1080, 1920], story: [1080, 1920] },
    notes: {
      carousel: "Create a post with several photos, or a carousel ad in Ads Manager with one link per card.",
      video: "Post as a Reel. The file is silent; add music in Facebook if you want it.",
    },
  },
  x: {
    label: "X", hashtags: 2, linkInCaption: true, captionMax: 280,
    sizes: { static: [1600, 900], carousel: [1080, 1080], video: [1080, 1080] },
    notes: { carousel: "X shows up to 4 images per post. Use the first four slides, or split the rest into a thread.", static: "Posts are limited to 280 characters; a link counts as 23." },
  },
  tiktok: {
    label: "TikTok", hashtags: 5, linkInCaption: false, captionMax: 2200,
    sizes: { carousel: [1080, 1920], video: [1080, 1920] },
    notes: { carousel: "Post the slides as a photo carousel.", video: "TikTok favours native sound: add a track or voiceover in the app before posting." },
  },
  youtube: {
    label: "YouTube Shorts", hashtags: 3, linkInCaption: true, captionMax: 5000,
    sizes: { video: [1080, 1920] },
    notes: { video: "Upload as a Short (vertical, under 60 seconds). Use the title line as the video title." },
  },
  threads: {
    label: "Threads", hashtags: 1, linkInCaption: true, captionMax: 500,
    sizes: { static: [1080, 1350], carousel: [1080, 1350], video: [1080, 1920] },
    notes: {},
  },
  pinterest: {
    label: "Pinterest", hashtags: 0, linkInCaption: true, captionMax: 500,
    sizes: { static: [1000, 1500], video: [1080, 1920] },
    notes: { static: "Add the link as the pin's destination URL." },
  },
};
export type PlatformId = keyof typeof PLATFORMS;

export const FORMATS: Record<FormatId, string> = { static: "Static image", carousel: "Carousel", video: "Animated slides video", story: "Story (9:16)", walkthrough: "Platform walkthrough video" };

export const CONTENT_TYPES: Record<ContentType, { label: string; hint: string }> = {
  informative: { label: "Informative", hint: "What certification involves and how it works" },
  awareness: { label: "Awareness (practice notes)", hint: "Useful points from real lessons, for legal assistants generally" },
  benefits: { label: "Benefits", hint: "Keeping up with what firms expect in 2027, a stronger CV, study around work, practical skills" },
  credibility: { label: "Credibility", hint: "Who developed it and the England and Wales practice it is built on" },
  comprehensive: { label: "Comprehensive course", hint: "The syllabus and the platform" },
  fees: { label: "Affordable fees", hint: "Prices, instalments and membership, from settings" },
  work: { label: "Getting work (directory)", hint: "The directory, for legal assistants and legal VAs" },
  sales: { label: "Salesy (enrol now)", hint: "Direct calls to enrol" },
  free: { label: "Free lesson", hint: "Lead generation: the free interactive lesson" },
  blog: { label: "Blog article", hint: "Promote a published ALA Insights article" },
};

export const SCREENS: Record<string, string> = {
  "desktop-dashboard": "the learner dashboard with the next lesson and certification progress",
  "desktop-lesson": "a lesson page",
  "desktop-pathway": "the learning pathway of modules",
  "desktop-skills": "the skills page with competency scores",
  "desktop-flashcards": "the flashcards page with decks for each module",
  "desktop-simulations": "the list of simulated law firm assignments",
  "desktop-simulation": "the briefing for a completion day simulation",
  "desktop-module": "a module page with its lessons",
  "mobile-dashboard": "the learner dashboard on a phone",
  "mobile-lesson": "a lesson on a phone",
  "mobile-simulation": "a simulation briefing on a phone",
  "mobile-flashcards": "flashcards on a phone",
  "mobile-skills": "the skills page on a phone",
};

export interface Slide {
  kind: SlideKind;
  eyebrow?: string;
  title?: string;
  body?: string;
  bullets?: string[];
  stat?: string;
  screen?: string;
  theme: "green" | "ivory";
}

export type VideoLength = "short" | "full";
export const VIDEO_LENGTHS: Record<VideoLength, string> = { short: "Short and fast (about 15 to 20 seconds)", full: "Full length" };
/** Platforms whose video format is short-form by nature: Short is the default there. */
const SHORT_FIRST: PlatformId[] = ["tiktok", "youtube", "instagram"];
export const defaultLength = (pid: PlatformId): VideoLength => (SHORT_FIRST.includes(pid) ? "short" : "full");
/** Short clips play the same animation faster, with only the key steps or slides. */
const SHORT_SPEED = { walkthrough: 1.75, video: 1.5 };

export interface SocialSpec {
  length?: VideoLength; speed?: number;
  walk?: { vw: number; vh: number; title: string; steps: { id: string; img: string; caption: string; target: unknown; zoom: unknown; scroll?: boolean; hold?: number }[] };
  platform: PlatformId; platformLabel: string; format: FormatId; type: ContentType;
  w: number; h: number;
  topic: string; topicLabel: string; variant: number; variants: number;
  slides: Slide[];
  caption: string; title: string | null;
  altText: string[];
  link: string; linkLabel: string; cta: string;
  filename: string; notes: string[];
}

interface Angle {
  id: string; type: ContentType; link: string; cta: string;
  slides: Omit<Slide, "theme">[];
  caption: string; short: string; hashtags: string[];
  label?: string;
}

const LIB = library as unknown as { awarenessLessons: string[]; angles: Angle[] };

export const formatsFor = (p: PlatformId): FormatId[] => {
  const f = Object.keys(PLATFORMS[p]!.sizes) as FormatId[];
  return f.includes("video") ? [...f, "walkthrough"] : f;
};

interface WalkDef { id: string; title: string; link: string; cta: string; caption: string; short: string; hashtags: string[]; steps: { id: string; caption: string; scroll?: boolean; hold?: number; short?: boolean }[] }
interface Capture { vw: number; vh: number; steps: { id: string; img: string; target: { x: number; y: number; w: number; h: number } | null; zoom: { x: number; y: number; w: number; h: number } | null }[] }
const WALKS = (walkthroughs as unknown as { walkthroughs: WalkDef[] }).walkthroughs;
const CAPTURES = captures as unknown as Record<string, Capture>;
/** How the content type changes a walkthrough post: an extra caption line, and the call to action and link. */
const WALK_TONES = (walkthroughs as unknown as { tones: Partial<Record<ContentType, { line?: string; short?: string; cta?: string; link?: string }>> }).tones;

/** Walkthroughs whose capture matches their current steps (re-run scripts/capture-walkthroughs.mjs after editing steps). */
export function walkthroughTopics() {
  return WALKS.filter((w) => CAPTURES[w.id]?.steps.map((s) => s.id).join() === w.steps.map((s) => s.id).join()).map((w) => ({ id: w.id, label: w.title }));
}

/** Angles from real lesson summaries: a practice note per lesson. */
async function awarenessAngles(): Promise<Angle[]> {
  const out: Angle[] = [];
  for (const id of LIB.awarenessLessons) {
    const modId = id.split("-")[0]!;
    const mod = MODULES.find((m) => m.id === modId);
    const lesson = await getLesson(id);
    const summary = (lesson?.blocks as { type: string; points?: string[] }[] | undefined)?.find((b) => b.type === "summary");
    const points = (summary?.points ?? []).slice(0, 4);
    if (!mod || !lesson || points.length < 2) continue;
    const n = MODULES.indexOf(mod) + 1;
    out.push({
      id: `lesson-${id}`, type: "awareness", link: "/curriculum", cta: "View the syllabus", label: lesson.title,
      slides: [
        { kind: "cover", eyebrow: `Practice note · Module ${n}`, title: lesson.title, body: `${points.length} points from '${mod.title}', part of the ALA programme.` },
        ...points.map((p, i) => ({ kind: "point" as const, eyebrow: `${lesson.title} · ${i + 1} of ${points.length}`, body: p })),
      ],
      caption: `${lesson.title}, from Module ${n} of the ALA programme (${mod.title}):\n\n${points.map((p) => `• ${p}`).join("\n")}`,
      short: `${lesson.title}: ${points[0]}`,
      hashtags: ["LegalAssistant", "LegalSupport", "LawFirm", "PracticeNotes", "LegalSecretary", "EnglandAndWales", "LegalVA", "CPD"],
    });
  }
  return out;
}

interface ArticleRow { slug: string; title: string; dek: string | null; takeaways_json: string | null; reading_minutes: number | null }

/** Angles from published Insights articles, newest first. */
async function blogAngles(): Promise<Angle[]> {
  const rows = await all<ArticleRow>(
    `SELECT slug, title, dek, takeaways_json, reading_minutes FROM ins_articles WHERE status IN ('published','update-required') AND noindex = 0
     ORDER BY COALESCE(substantive_update_at, published_at) DESC LIMIT 40`,
  );
  return rows.map((a) => {
    let takeaways: string[] = [];
    try { takeaways = (JSON.parse(a.takeaways_json ?? "[]") as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 4); } catch { /* none */ }
    const dek = a.dek ?? "";
    return {
      id: `article-${a.slug}`, type: "blog" as const, link: `/insights/${a.slug}`, cta: "Read the article", label: a.title,
      slides: [
        { kind: "cover" as const, eyebrow: `ALA Insights${a.reading_minutes ? ` · ${a.reading_minutes} min read` : ""}`, title: a.title, body: dek },
        ...takeaways.map((t, i) => ({ kind: "point" as const, eyebrow: `Key point ${i + 1} of ${takeaways.length}`, body: t })),
      ],
      caption: [dek, takeaways.length ? takeaways.map((t) => `• ${t}`).join("\n") : ""].filter(Boolean).join("\n\n"),
      short: a.title,
      hashtags: ["LegalAssistant", "LegalSupport", "LawFirm", "LegalCareers", "LegalSecretary", "LegalVA"],
    };
  });
}

export async function anglesFor(type: ContentType): Promise<Angle[]> {
  if (type === "awareness") return awarenessAngles();
  if (type === "blog") return blogAngles();
  return LIB.angles.filter((a) => a.type === type);
}

export async function topicsFor(type: ContentType): Promise<{ id: string; label: string }[]> {
  return (await anglesFor(type)).map((a) => ({ id: a.id, label: a.label ?? a.slides[0]?.title ?? a.id }));
}

const hashtagLine = (tags: string[], n: number) => tags.slice(0, n).map((t) => `#${t}`).join(" ");

function buildCaption(p: PlatformDef, pid: string, a: Angle, link: string, linkLabel: string, vars: Record<string, string>): { caption: string; title: string | null } {
  const caption = fillVars(a.caption, vars);
  const short = fillVars(a.short, vars);
  const tags = hashtagLine(a.hashtags, p.hashtags);
  const join = (...parts: string[]) => parts.filter(Boolean).join("\n\n");
  switch (pid) {
    case "x": {
      // A link counts as 23 characters on X.
      const room = 280 - 24 - (tags ? tags.length + 1 : 0);
      const text = short.length > room ? short.slice(0, room - 1).replace(/\s+\S*$/, "") + "…" : short;
      return { caption: [text, link, tags].filter(Boolean).join(" "), title: null };
    }
    case "instagram":
    case "tiktok":
      return { caption: join(caption, `${a.cta}: link in bio (${linkLabel}).`, tags), title: null };
    case "youtube":
      return { caption: join(caption, `${a.cta}: ${link}`, `${tags} #Shorts`), title: short.length > 100 ? short.slice(0, 99).replace(/\s+\S*$/, "") + "…" : short };
    case "threads": {
      const body = caption.length > 400 ? short : caption;
      return { caption: join(body, link, tags), title: null };
    }
    case "pinterest":
      return { caption: join(short, link), title: fillVars(a.slides[0]?.title ?? short, vars).slice(0, 100) };
    default:
      return { caption: join(caption, `${a.cta}: ${link}`, tags), title: null };
  }
}

function altFor(s: Slide): string {
  const text = [s.eyebrow, s.stat, s.title, s.body, ...(s.bullets ?? [])].filter(Boolean).join(". ").replace(/\.\./g, ".");
  const screen = s.screen ? ` Screenshot of ${SCREENS[s.screen] ?? "the ALA platform"}.` : "";
  return `${text}.${screen}`.replace(/\.\./g, ".").trim();
}

export class SocialInputError extends Error {}

export async function generateSocial(input: { platform?: string; type?: string; format?: string; topic?: string; variant?: number; length?: string }): Promise<SocialSpec> {
  const pid = (input.platform && input.platform in PLATFORMS ? input.platform : "linkedin") as PlatformId;
  const p = PLATFORMS[pid]!;
  const type = (input.type && input.type in CONTENT_TYPES ? input.type : "informative") as ContentType;
  const formats = formatsFor(pid);
  const format = (input.format && formats.includes(input.format as FormatId) ? input.format : formats[0]) as FormatId;
  const [w, h] = p.sizes[format === "walkthrough" ? "video" : format]!;

  const length: VideoLength = input.length === "short" || input.length === "full" ? input.length : defaultLength(pid);
  if (format === "walkthrough") return walkthroughSpec(pid, p, w, h, type, input.topic, input.variant ?? 0, length);

  const angles = await anglesFor(type);
  if (!angles.length) throw new SocialInputError(type === "blog" ? "There are no published Insights articles to promote yet." : "There is no copy for this content type yet.");

  const vars = await flowVars();
  const single = format === "static" || format === "story";
  // Static posts can use any non-list slide of any angle, so "Generate another" goes through more designs.
  const pool: { a: Angle; slide: number }[] = [];
  const chosen = input.topic ? angles.filter((a) => a.id === input.topic) : angles;
  for (const a of chosen.length ? chosen : angles) {
    if (single) a.slides.forEach((s, i) => { if (s.kind !== "list" || a.slides.length === 1) pool.push({ a, slide: i }); });
    else pool.push({ a, slide: 0 });
  }
  const variant = ((Math.trunc(input.variant ?? 0) % pool.length) + pool.length) % pool.length;
  const pick = pool[variant]!;
  const a = pick.a;

  const fill = (s: Omit<Slide, "theme">): Omit<Slide, "theme"> => ({
    ...s,
    eyebrow: s.eyebrow ? fillVars(s.eyebrow, vars) : undefined,
    title: s.title ? fillVars(s.title, vars) : undefined,
    body: s.body ? fillVars(s.body, vars) : undefined,
    stat: s.stat ? fillVars(s.stat, vars) : undefined,
    bullets: s.bullets?.map((b) => fillVars(b, vars)),
  });

  const url = new URL(appUrl(a.link));
  url.searchParams.set("utm_source", pid);
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", a.id);
  const link = url.toString();
  const linkLabel = `${url.host.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}`;

  let base: Omit<Slide, "theme">[];
  if (single) {
    // A static post stands alone: the renderer adds the call to action and link to the same image.
    base = [fill(a.slides[pick.slide]!)];
  } else {
    const max = format === "video" ? (length === "short" ? 3 : 6) : pid === "x" ? 3 : 9;
    base = a.slides.slice(0, max).map(fill);
    base.push({ kind: "cta", title: a.cta });
  }
  const slides: Slide[] = base.map((s, i) => ({ ...s, theme: s.kind === "cover" || s.kind === "cta" ? "green" : i % 2 ? "ivory" : "green" }));
  if (single) slides[0]!.theme = variant % 2 ? "ivory" : "green";

  const { caption, title } = buildCaption(p, pid, a, link, linkLabel, vars);
  const notes = [p.notes[format], caption.length > p.captionMax ? `The caption is longer than ${p.label} allows (${p.captionMax} characters); shorten it before posting.` : ""].filter(Boolean) as string[];
  return {
    platform: pid, platformLabel: p.label, format, type, w, h,
    topic: a.id, topicLabel: a.label ?? fill(a.slides[0]!).title ?? a.id, variant, variants: pool.length,
    slides, caption, title, altText: slides.map(altFor), link, linkLabel, cta: a.cta,
    filename: `ala-${pid}-${format}-${a.id}${format === "video" && length === "short" ? "-short" : ""}`.replace(/[^a-z0-9-]+/gi, "-").toLowerCase(),
    ...(format === "video" ? { length, speed: length === "short" ? SHORT_SPEED.video : 1 } : {}),
    notes,
  };
}

async function walkthroughSpec(pid: PlatformId, p: PlatformDef, w: number, h: number, type: ContentType, topic: string | undefined, v: number, length: VideoLength): Promise<SocialSpec> {
  const list = walkthroughTopics();
  if (!list.length) throw new SocialInputError("No walkthrough has been captured yet. Run node scripts/capture-walkthroughs.mjs against the dev server.");
  const variant = topic && list.some((x) => x.id === topic) ? list.findIndex((x) => x.id === topic) : ((Math.trunc(v) % list.length) + list.length) % list.length;
  const def = WALKS.find((x) => x.id === list[variant]!.id)!;
  const cap = CAPTURES[def.id]!;
  const vars = await flowVars();
  const tone = WALK_TONES[type];
  const link0 = tone?.link ?? def.link, cta = tone?.cta ?? def.cta;
  const angle: Angle = {
    id: `walkthrough-${def.id}`, type, link: link0, cta,
    caption: tone?.line ? `${def.caption}\n\n${tone.line}` : def.caption,
    short: tone?.short ?? def.short,
    hashtags: def.hashtags, slides: [{ kind: "cover", title: def.title }],
  };
  const url = new URL(appUrl(link0));
  url.searchParams.set("utm_source", pid); url.searchParams.set("utm_medium", "social"); url.searchParams.set("utm_campaign", `${angle.id}-${type}`);
  const link = url.toString();
  const linkLabel = `${url.host.replace(/^www\./, "")}${url.pathname === "/" ? "" : url.pathname}`;
  const { caption, title } = buildCaption(p, pid, angle, link, linkLabel, vars);
  const all = def.steps.map((s, i) => ({ ...cap.steps[i]!, caption: fillVars(s.caption, vars), scroll: s.scroll, hold: s.hold, short: s.short }));
  // A short clip keeps only the key steps (marked "short" in walkthroughs.json); screens change by a cut, not a scroll.
  const steps = (length === "short" ? all.filter((s) => s.short).map((s) => ({ ...s, scroll: false })) : all).map(({ short: _s, ...s }) => s);
  const slides: Slide[] = [
    { kind: "cover", eyebrow: "Platform walkthrough", title: def.title, body: "Recorded on the ALA platform with a demonstration account.", theme: "green" },
    { kind: "cta", title: cta, theme: "green" },
  ];
  return {
    platform: pid, platformLabel: p.label, format: "walkthrough", type, w, h,
    topic: def.id, topicLabel: def.title, variant, variants: list.length,
    slides, caption, title,
    altText: [`Screen recording of the ALA platform: ${def.title}. ${steps.map((s) => s.caption).join(". ")}.`],
    link, linkLabel, cta,
    filename: `ala-${pid}-walkthrough-${def.id}${length === "short" ? "-short" : ""}`,
    length, speed: length === "short" ? SHORT_SPEED.walkthrough : 1,
    notes: [p.notes.video, "The video is silent with captions on screen. Add music or a voiceover in the platform's own editor if you want it."].filter(Boolean) as string[],
    walk: { vw: cap.vw, vh: cap.vh, title: def.title, steps },
  };
}

/** Used by tests: the article count shown on the page when the blog type has nothing to promote. */
export const publishedArticleCount = async () => (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM ins_articles WHERE status IN ('published','update-required')`))?.n ?? 0;
