import { html } from "../dom.ts";
import type { EvidenceCase } from "../types.ts";
import type { SimulatorDownload, SimulatorPlugin, SimulatorRegistry, SimulatorResult } from "./engine.ts";

const BuiltInMap = globalThis.Map;

export interface SimulatorPanelOptions {
  sidebarEl: HTMLElement;
  casebarEl: HTMLElement;
  registry: SimulatorRegistry;
  onResult: (result: SimulatorResult<unknown>, plugin: SimulatorPlugin) => void;
  onBackToMap: () => void;
}

export function downloadBlob(download: SimulatorDownload): void {
  const copy = new Uint8Array(download.bytes);
  const blob = new Blob([copy], { type: download.mime });
  const url = URL.createObjectURL(blob);
  const anchor = html("a", { href: url, download: download.filename });
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class SimulatorPanel {
  private readonly sidebarEl: HTMLElement;
  private readonly casebarEl: HTMLElement;
  private readonly registry: SimulatorRegistry;
  private readonly onResult: (result: SimulatorResult<unknown>, plugin: SimulatorPlugin) => void;
  private readonly onBackToMap: () => void;

  private activeTopicId: string | null = null;
  private activePluginId: string | null = null;
  private currentResult: SimulatorResult<unknown> | null = null;
  private readonly resultsByPlugin = new BuiltInMap<string, SimulatorResult<unknown>>();

  constructor(options: SimulatorPanelOptions) {
    this.sidebarEl = options.sidebarEl;
    this.casebarEl = options.casebarEl;
    this.registry = options.registry;
    this.onResult = options.onResult;
    this.onBackToMap = options.onBackToMap;
  }

  activePlugin(): SimulatorPlugin | null {
    return this.activePluginId ? (this.registry.get(this.activePluginId) ?? null) : null;
  }

  activeOverlay(): EvidenceCase | null {
    return this.currentResult?.overlay ?? null;
  }

  activate(topicId: string, preferredPluginId?: string): void {
    const plugins = this.registry.byTopic(topicId);
    this.activeTopicId = topicId;
    if (plugins.length === 0) {
      this.activePluginId = null;
      this.currentResult = null;
      this.renderEmpty();
      this.renderCasebar();
      return;
    }
    const preferred = preferredPluginId ? plugins.find((p) => p.id === preferredPluginId) : undefined;
    const plugin = preferred ?? (this.activePluginId ? plugins.find((p) => p.id === this.activePluginId) : undefined) ?? plugins[0]!;
    this.selectPlugin(plugin.id, plugins);
  }

  sync(topicId: string): void {
    if (this.activeTopicId !== topicId) {
      this.activate(topicId);
      return;
    }
    const plugins = this.registry.byTopic(topicId);
    if (plugins.length === 0) {
      if (!this.sidebarEl.querySelector(".sim-empty")) this.renderEmpty();
      this.renderCasebar();
      return;
    }
    const plugin = plugins.find((p) => p.id === this.activePluginId) ?? plugins[0]!;
    if (!this.currentResult) {
      this.selectPlugin(plugin.id, plugins);
      return;
    }
    const rendered = this.sidebarEl.querySelector<HTMLElement>(".sim-dock");
    if (rendered?.dataset.simPluginId !== plugin.id) {
      this.renderPlugin(plugin, plugins, this.currentResult);
    }
    this.renderCasebar();
  }

  renderCasebar(): void {
    if (!this.activePluginId || !this.currentResult) {
      this.casebarEl.hidden = true;
      this.casebarEl.replaceChildren();
      return;
    }
    const plugin = this.registry.get(this.activePluginId);
    if (!plugin) {
      this.casebarEl.hidden = true;
      this.casebarEl.replaceChildren();
      return;
    }
    const statusText = this.currentResult.overlay.statusStrip || this.currentResult.headline;
    this.casebarEl.replaceChildren(
      html("span", { class: "sim-case-label" }, plugin.title),
      html("span", { class: "status-strip", role: "status", "aria-live": "polite" }, statusText),
    );
    this.casebarEl.hidden = false;
  }

  private selectPlugin(pluginId: string, topicPlugins?: SimulatorPlugin[]): void {
    const plugins = topicPlugins ?? (this.activeTopicId ? this.registry.byTopic(this.activeTopicId) : []);
    const plugin = plugins.find((p) => p.id === pluginId) ?? this.registry.get(pluginId);
    if (!plugin) return;

    let result = this.resultsByPlugin.get(plugin.id);
    if (!result) {
      result = plugin.initial();
      this.resultsByPlugin.set(plugin.id, result);
    }
    this.activePluginId = plugin.id;
    this.currentResult = result;
    this.renderPlugin(plugin, plugins, result);
    this.renderCasebar();
    this.onResult(result, plugin);
  }

  private dispatch(actionId: string): void {
    if (!this.activePluginId || !this.currentResult || !this.activeTopicId) return;
    const plugins = this.registry.byTopic(this.activeTopicId);
    const plugin = plugins.find((p) => p.id === this.activePluginId) ?? this.registry.get(this.activePluginId);
    if (!plugin) return;

    const next = plugin.dispatch(this.currentResult.state, actionId);
    this.resultsByPlugin.set(plugin.id, next);
    this.currentResult = next;
    this.renderPlugin(plugin, plugins, next);
    this.renderCasebar();
    this.onResult(next, plugin);
  }

  private renderEmpty(): void {
    this.sidebarEl.replaceChildren(
      html(
        "div",
        { class: "sim-dock sim-empty" },
        html("h1", {}, "시뮬레이터 모드"),
        html("p", { class: "meta" }, "준비 중"),
        html("p", {}, "이 주제에 등록된 상태 변화 시뮬레이터가 아직 없습니다. 상단 보기 모드 또는 아래 버튼으로 지도로 돌아갈 수 있습니다."),
        html("p", {}, html("button", { type: "button", class: "primary", onclick: () => this.onBackToMap() }, "지도로 돌아가기")),
      ),
    );
  }

  private renderPlugin(plugin: SimulatorPlugin, plugins: SimulatorPlugin[], result: SimulatorResult<unknown>): void {
    const { sidebarEl } = this;
    const focused = document.activeElement;
    let focusSelector: string | null = null;
    let wasActionFocus = false;
    if (focused instanceof HTMLElement && sidebarEl.contains(focused)) {
      if (focused.dataset.simAction) {
        wasActionFocus = true;
        focusSelector = `[data-sim-action="${CSS.escape(focused.dataset.simAction)}"]`;
      } else if (focused.dataset.simPlugin) {
        focusSelector = `[data-sim-plugin="${CSS.escape(focused.dataset.simPlugin)}"]`;
      } else if (focused.dataset.simDownload) {
        focusSelector = `[data-sim-download]`;
      }
    }

    const dock = html("div", { class: "sim-dock", "data-sim-plugin-id": plugin.id });

    if (plugins.length > 1) {
      dock.append(
        html(
          "div",
          { class: "sim-plugins", role: "group", "aria-label": "시뮬레이터 선택" },
          ...plugins.map((p) =>
            html(
              "button",
              {
                type: "button",
                class: "case-btn",
                "data-sim-plugin": p.id,
                "aria-pressed": String(p.id === plugin.id),
                onclick: () => this.selectPlugin(p.id),
              },
              p.title,
            ),
          ),
        ),
      );
    }

    dock.append(
      html("h1", {}, plugin.title),
      html("p", { class: "meta" }, `시뮬레이터 모드 · 대상 지도 ${plugin.mapId}`),
      html("p", {}, plugin.summary),
    );

    const actions = plugin.actions(result.state);
    if (actions.length) {
      dock.append(
        html(
          "div",
          { class: "sim-actions", role: "group", "aria-label": "시뮬레이터 동작" },
          ...actions.map((action) =>
            html(
              "button",
              {
                type: "button",
                class: "sim-action",
                "data-sim-action": action.id,
                "data-kind": action.kind ?? "normal",
                onclick: () => this.dispatch(action.id),
              },
              action.label,
            ),
          ),
        ),
      );
    }

    dock.append(html("p", { class: "sim-headline", role: "status", "aria-live": "polite" }, result.headline));

    if (result.traceSteps.length) {
      dock.append(
        html("h2", {}, "실행 추적"),
        html(
          "ol",
          { class: "sim-trace" },
          ...result.traceSteps.map((step) => html("li", {}, step)),
        ),
      );
    }

    dock.append(
      html(
        "pre",
        { class: "evidence-term", tabindex: 0, "aria-label": "시뮬레이터 터미널 출력" },
        html("code", {}, result.terminal),
      ),
    );

    if (result.diff.length) {
      dock.append(
        html(
          "table",
          { class: "diff-table" },
          html(
            "thead",
            {},
            html(
              "tr",
              {},
              html("th", { scope: "col" }, "항목"),
              html("th", { scope: "col" }, "변경 전"),
              html("th", { scope: "col" }, "변경 후"),
            ),
          ),
          html(
            "tbody",
            {},
            ...result.diff.map((row) =>
              html(
                "tr",
                { class: row.changed ? "changed" : undefined },
                html("th", { scope: "row" }, row.changed ? `${row.field} (변경)` : row.field),
                html("td", {}, row.before),
                html("td", {}, row.after),
              ),
            ),
          ),
        ),
      );
    }

    if (result.download) {
      const dl = result.download;
      dock.append(
        html(
          "div",
          { class: "sim-download-row" },
          html(
            "button",
            {
              type: "button",
              class: "sim-download primary",
              "data-sim-download": "true",
              onclick: () => downloadBlob(dl),
            },
            `${dl.filename} 내려받기`,
          ),
        ),
      );
    }

    if (result.overlay.nextCheck) {
      dock.append(
        html(
          "div",
          { class: "callout-next" },
          html("strong", {}, "다음 확인"),
          html("p", {}, result.overlay.nextCheck),
        ),
      );
    }

    sidebarEl.replaceChildren(dock);

    if (focusSelector) {
      const target = sidebarEl.querySelector<HTMLElement>(focusSelector);
      if (target) target.focus();
      else if (wasActionFocus) sidebarEl.querySelector<HTMLElement>(".sim-action")?.focus();
    }
  }
}
