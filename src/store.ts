export interface Settings {
  dark: boolean;
  zoomDrill: boolean;
  motion?: boolean;
  pinnedInspector?: boolean;
}

const KEY = "atlas";
const DEFAULT_SETTINGS: Settings = { dark: false, zoomDrill: true, pinnedInspector: false };

interface Stored {
  read: string[];
  marks: string[];
  settings: Settings;
  lastTopic?: string;
}

function load(): Stored {
  const fallback: Stored = { read: [], marks: [], settings: { ...DEFAULT_SETTINGS } };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    // 저장된 값이 JSON이라도 모양이 다를 수 있다. 글자열만 남기고 설정은 참·거짓만 받는다.
    const data = JSON.parse(raw) as Partial<Stored> | null;
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    const rawSettings = (data?.settings ?? {}) as Record<string, unknown>;
    const flag = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
    return {
      read: strings(data?.read),
      marks: strings(data?.marks),
      settings: {
        dark: flag(rawSettings.dark, DEFAULT_SETTINGS.dark),
        zoomDrill: flag(rawSettings.zoomDrill, DEFAULT_SETTINGS.zoomDrill),
        ...(typeof rawSettings.motion === "boolean" ? { motion: rawSettings.motion } : {}),
        ...(typeof rawSettings.pinnedInspector === "boolean" ? { pinnedInspector: rawSettings.pinnedInspector } : {}),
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
};
