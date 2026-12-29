import type { DepthLens } from "./types.ts";

export type MasteryStatus = "done" | "review";

export interface Settings {
  dark: boolean;
  zoomDrill: boolean;
  motion?: boolean;
  pinnedInspector?: boolean;
  depthLens: DepthLens;
  dismissedWelcome?: boolean;
}

const KEY = "atlas";
const DEFAULT_SETTINGS: Settings = { dark: false, zoomDrill: true, pinnedInspector: false, depthLens: "practitioner" };

interface Stored {
  read: string[];
  marks: string[];
  mastery: Record<string, MasteryStatus>;
  wrongQuizzes: string[];
  settings: Settings;
  lastTopic?: string;
}

function isDepthLens(v: unknown): v is DepthLens {
  return v === "beginner" || v === "practitioner" || v === "expert";
}

function load(): Stored {
  const fallback: Stored = { read: [], marks: [], mastery: {}, wrongQuizzes: [], settings: { ...DEFAULT_SETTINGS } };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const data = JSON.parse(raw) as Partial<Stored> | null;
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    const rawSettings = (data?.settings ?? {}) as Record<string, unknown>;
    const flag = (v: unknown, def: boolean): boolean => (typeof v === "boolean" ? v : def);
    const mastery: Record<string, MasteryStatus> = {};
    if (data?.mastery && typeof data.mastery === "object") {
      for (const [k, v] of Object.entries(data.mastery)) {
        if (v === "done" || v === "review") mastery[k] = v;
      }
    }
    return {
      read: strings(data?.read),
      marks: strings(data?.marks),
      mastery,
      wrongQuizzes: strings(data?.wrongQuizzes),
      settings: {
        dark: flag(rawSettings.dark, DEFAULT_SETTINGS.dark),
        zoomDrill: flag(rawSettings.zoomDrill, DEFAULT_SETTINGS.zoomDrill),
        depthLens: isDepthLens(rawSettings.depthLens) ? rawSettings.depthLens : DEFAULT_SETTINGS.depthLens,
        ...(typeof rawSettings.motion === "boolean" ? { motion: rawSettings.motion } : {}),
        ...(typeof rawSettings.pinnedInspector === "boolean" ? { pinnedInspector: rawSettings.pinnedInspector } : {}),
        ...(typeof rawSettings.dismissedWelcome === "boolean" ? { dismissedWelcome: rawSettings.dismissedWelcome } : {}),
      },
      ...(typeof data?.lastTopic === "string" && data.lastTopic ? { lastTopic: data.lastTopic } : {}),
    };
  } catch {
    return fallback;
  }
}

let state = load();

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 저장할 수 없으면 이번 방문 동안에만 기억한다.
  }
}

/** 지도를 읽었는지 나타내는 키. 주제와 지도를 함께 구분한다. */
export const mapKey = (topic: string, mapId: string): string => `${topic}/${mapId}`;

export const store = {
  isRead(key: string): boolean {
    return state.read.includes(key);
  },
  markRead(key: string): void {
    if (state.read.includes(key)) return;
    state.read.push(key);
    save();
  },
  isMarked(key: string): boolean {
    return state.marks.includes(key);
  },
  toggleMark(key: string): boolean {
    state.marks = state.marks.includes(key) ? state.marks.filter((k) => k !== key) : [...state.marks, key];
    save();
    return state.marks.includes(key);
  },
  mastery(key: string): MasteryStatus | null {
    return state.mastery[key] ?? null;
  },
  setMastery(key: string, status: MasteryStatus | null): void {
    if (status === null) delete state.mastery[key];
    else state.mastery[key] = status;
    save();
  },
  recordQuizResult(key: string, correct: boolean): void {
    const has = state.wrongQuizzes.includes(key);
    if (correct && has) {
      state.wrongQuizzes = state.wrongQuizzes.filter((k) => k !== key);
      save();
    } else if (!correct && !has) {
      state.wrongQuizzes = [...state.wrongQuizzes, key];
      save();
    }
  },
  isWrongQuiz(key: string): boolean {
    return state.wrongQuizzes.includes(key);
  },
  settings(): Settings {
    return { ...state.settings };
  },
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    state.settings[key] = value;
    save();
  },
  lastTopic(): string | undefined {
    return state.lastTopic;
  },
  setLastTopic(topicId: string): void {
    if (!topicId || state.lastTopic === topicId) return;
    state.lastTopic = topicId;
    save();
  },
  summary(): { read: string[]; marks: string[]; mastery: Record<string, MasteryStatus>; wrongQuizzes: string[] } {
    return {
      read: [...state.read],
      marks: [...state.marks],
      mastery: { ...state.mastery },
      wrongQuizzes: [...state.wrongQuizzes],
    };
  },
  exportJson(): string {
    return JSON.stringify(this.summary(), null, 2);
  },
  importJson(raw: string): boolean {
    try {
      const data = JSON.parse(raw) as Partial<Stored> | null;
      if (!data || typeof data !== "object") return false;
      const strings = (v: unknown): string[] | null =>
        Array.isArray(v) && v.every((x) => typeof x === "string") ? [...new Set(v)] : null;
      const read = strings(data.read);
      const marks = strings(data.marks);
      const wrongQuizzes = strings(data.wrongQuizzes);
      if (!read || !marks || !wrongQuizzes || !data.mastery || typeof data.mastery !== "object" || Array.isArray(data.mastery)) {
        return false;
      }
      const mastery: Record<string, MasteryStatus> = {};
      for (const [k, v] of Object.entries(data.mastery)) {
        if (v !== "done" && v !== "review") return false;
        mastery[k] = v;
      }
      state = { ...state, read, marks, mastery, wrongQuizzes };
      save();
      return true;
    } catch {
      return false;
    }
  },
};
