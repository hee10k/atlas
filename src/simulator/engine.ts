import type { EvidenceCase, EvidenceDiffRow } from "../types.ts";

export type SimulatorActionKind = "normal" | "fault" | "repair" | "reset";

export interface SimulatorAction {
  id: string;
  label: string;
  kind?: SimulatorActionKind;
}

export interface SimulatorDownload {
  filename: string;
  bytes: Uint8Array;
  mime: string;
}

export interface SimulatorResult<S = unknown> {
  state: S;
  headline: string;
  diff: EvidenceDiffRow[];
  terminal: string;
  traceSteps: string[];
  overlay: EvidenceCase;
  download?: SimulatorDownload;
}

export interface SimulatorPlugin<S = unknown> {
  id: string;
  topicId: string;
  title: string;
  summary: string;
  mapId: string;
  initial(): SimulatorResult<S>;
  actions(state: S): SimulatorAction[];
  dispatch(state: S, actionId: string): SimulatorResult<S>;
}

const BuiltInMap = globalThis.Map;

export class SimulatorRegistry {
  private readonly plugins = new BuiltInMap<string, SimulatorPlugin<unknown>>();

  register<S>(plugin: SimulatorPlugin<S>): void {
    this.plugins.set(plugin.id, plugin as unknown as SimulatorPlugin<unknown>);
  }

  byTopic(topicId: string): SimulatorPlugin[] {
    const list: SimulatorPlugin[] = [];
    for (const plugin of this.plugins.values()) {
      if (plugin.topicId === topicId) list.push(plugin);
    }
    return list;
  }

  get(id: string): SimulatorPlugin | undefined {
    return this.plugins.get(id);
  }
}

export const simulatorRegistry = new SimulatorRegistry();

export function computeDiff(before: Record<string, string>, after: Record<string, string>): EvidenceDiffRow[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const key of Object.keys(before)) {
    seen.add(key);
    keys.push(key);
  }
  for (const key of Object.keys(after)) {
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys.map((field) => {
    const prev = Object.hasOwn(before, field) ? before[field]! : "";
    const next = Object.hasOwn(after, field) ? after[field]! : "";
    return {
      field,
      before: prev,
      after: next,
      changed: prev !== next,
    };
  });
}
