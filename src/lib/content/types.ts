export type CompetencyId =
  | "profession" | "terminology" | "conduct" | "communication" | "compliance" | "documents" | "matters" | "deadlines"
  | "finance" | "disputes" | "transactions" | "personal" | "technology" | "infosec" | "organisation" | "judgement";

export interface Competency { id: CompetencyId; label: string; short: string; group: string }

export interface Source { id: string; title: string; publisher: string; url: string; accessed?: string }
export interface Flashcard { id: string; front: string; back: string; competency?: CompetencyId; lesson?: string }

export interface ModuleMeta {
  id: string; number: number; title: string; slug: string; summary: string; description: string; outcomes: string[];
  competencies: CompetencyId[]; estimatedMinutes: number; lessons: string[]; jurisdiction: string; reviewedOn: string;
  version: string; sources: Source[]; flashcards: Flashcard[];
}

export interface Option { id: string; text: string }
export interface Question {
  id: string; module?: string; lesson?: string; competency: CompetencyId; difficulty: 1 | 2 | 3;
  format: "mcq" | "msq" | "tf" | "order" | "match" | "fill"; pools?: ("practice" | "assessment" | "exam")[];
  stem: string; options?: Option[]; targets?: Option[]; answer: string[]; explanation: string; sources?: string[]; version?: number;
}

export interface DiagramNode { id: string; label: string; detail: string; parent?: string; group?: string; meta?: string }
export type Block =
  | { type: "text"; md: string }
  | { type: "callout"; variant: "note" | "practice" | "caution" | "escalate" | "variation"; title?: string; md: string }
  | { type: "example"; title: string; scenario: string; steps?: { label: string; md: string }[]; takeaway?: string }
  | { type: "diagram"; id: string; kind: "flow" | "hierarchy" | "cycle" | "timeline" | "layers" | "matrix"; title: string; caption?: string; nodes: DiagramNode[]; axes?: { x: string[]; y: string[] } }
  | { type: "check"; question: Question }
  | { type: "activity"; activity: Activity }
  | { type: "flashcards"; cards: string[] }
  | { type: "summary"; points: string[] };

export interface Activity { id: string; kind: string; title: string; instructions: string; competency?: CompetencyId; timeLimitSeconds?: number; [k: string]: unknown }

export interface Lesson {
  id: string; module: string; number: number; title: string; summary: string; estimatedMinutes: number; competency: CompetencyId;
  preview?: boolean; keyTerms?: { term: string; definition: string }[]; sources?: string[]; blocks: Block[];
}

export interface DailyItem { id: string; competency: CompetencyId; title: string; scenario: string; question: Question; module?: string }

export interface Firm {
  id: string; name: string; kind: string; tagline: string; description: string; offices: string[]; domain: string; practiceAreas: string[];
  conventions?: { matterRef?: string; fileNaming?: string; timeUnits?: string; notes?: string[] };
  people: { id: string; name: string; role: string; team?: string; email?: string; phone?: string; rate?: number }[];
  clients: { id: string; name: string; type: string; contact?: string; email?: string; notes?: string }[];
  matters: { id: string; ref: string; client: string; title: string; practiceArea: string; feeEarner: string; status: string; opened?: string }[];
}

export interface SimTask { id: string; kind: string; title: string; instructions: string; weight: number; rubric: string; modelAnswer: string; [k: string]: any }
export interface Simulation {
  id: string; title: string; summary: string; firm: string; module: string; competencies: CompetencyId[]; difficulty: 1 | 2 | 3;
  estimatedMinutes: number; certification: boolean; you: string; briefing: string; variables?: Record<string, string[]>;
  workspace: { emails?: any[]; documents?: any[]; calendar?: any[]; tasks?: any[]; matters?: string[]; billing?: any[]; chat?: any[] };
  tasks: SimTask[]; debrief: string;
}

export interface Resource { id: string; title: string; summary: string; module: string; competency: string; kind: string; body: string }

/** A CPD unit: a self-contained 20–40 minute update with an automatically marked assessment. */
export interface CpdUnit {
  id: string;                      // cpd-001
  category: string;                // catalogue category id
  title: string;
  summary: string;
  estimatedMinutes: number;
  competencies: CompetencyId[];
  objectives: string[];            // "By the end of this unit you will be able to…"
  keyTerms?: { term: string; definition: string }[];
  blocks: Block[];                 // same block types as lessons
  /** Assessment bank (server only, never sent to the client). A paper draws settings.cpd.questionCount. */
  questions: Question[];
  sources: Source[];
  reviewedOn: string;              // YYYY-MM
  version: number;
}
export interface CpdCatalogue { categories: { id: string; label: string }[]; units: { id: string; category: string; title: string }[] }
