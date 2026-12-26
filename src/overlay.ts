/**
 * 통합 오버레이 접근성 관리자.
 * 모든 플로팅 드로어·팝오버·모달의 바깥 클릭, focusout, Escape 우선순위 닫기,
 * aria-expanded 동기화 및 포커스 복원을 한 곳에서 일관되게 보장한다.
 */
export interface ManagedOverlay {
  id: string;
  el: HTMLElement;
  trigger?: HTMLElement | null;
  /** 우선순위(높을수록 Escape 시 먼저 닫힌다). modal=30, popover=20, drawer=10 */
  priority: number;
  isOpen: () => boolean;
  /** true이면 바깥 클릭·focusout·Escape로 자동 닫히지 않는다(예: 핀 고정 인스펙터). */
  isPinned?: () => boolean;
  /** true이면 focusout 시 자동 닫힘을 활성화한다. */
  dismissOnFocusOut?: boolean;
  /** 바깥 클릭을 무시할 추가 요소(예: 트리거 버튼 외의 보조 컨트롤). */
  ignoreOutside?: (target: EventTarget | null) => boolean;
  close: (reason: "outside" | "focusout" | "escape" | "program") => void;
}

export class OverlayManager {
  private readonly items = new Map<string, ManagedOverlay>();
  private readonly onFallbackEscape: () => void;

  constructor(onFallbackEscape: () => void) {
    this.onFallbackEscape = onFallbackEscape;
    document.addEventListener("pointerdown", this.handlePointerDown, true);
    document.addEventListener("focusin", this.handleFocusIn, true);
    document.addEventListener("keydown", this.handleKeyDown);
  }

  register(overlay: ManagedOverlay): void {
    this.items.set(overlay.id, overlay);
    if (overlay.dismissOnFocusOut) {
      overlay.el.addEventListener("focusout", () => {
        if (!overlay.isOpen() || overlay.isPinned?.()) return;
        // DOM 재렌더나 내부 포커스 이동 직후 false-positive를 피하기 위해 다음 프레임에서 최종 activeElement를 확인한다.
        requestAnimationFrame(() => {
          if (!overlay.isOpen() || overlay.isPinned?.()) return;
          const active = document.activeElement;
          if (!active || active === document.body) return;
          if (overlay.el.contains(active)) return;
          if (overlay.trigger && overlay.trigger.contains(active)) return;
          if (overlay.ignoreOutside?.(active)) return;
          overlay.close("focusout");
        });
      });
    }
  }

  /** 다른 임시 오버레이(같은/낮은 우선순위, 미고정)를 닫고 현재 오버레이를 돋보이게 한다. */
  closeOthers(exceptId: string): void {
    for (const item of this.items.values()) {
      if (item.id === exceptId) continue;
      if (!item.isOpen() || item.isPinned?.()) continue;
      item.close("program");
    }
  }

  /** 모든 미고정 오버레이를 닫는다(예: 빈 캔버스 클릭). */
  closeUnpinned(reason: "outside" | "program" = "outside"): boolean {
    let closedAny = false;
    for (const item of this.items.values()) {
      if (!item.isOpen() || item.isPinned?.()) continue;
      item.close(reason);
      closedAny = true;
    }
    return closedAny;
  }

  hasOpenModal(): boolean {
    for (const item of this.items.values()) {
      if (item.priority >= 30 && item.isOpen()) return true;
    }
    return false;
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    const target = e.target;
    for (const item of this.items.values()) {
      if (!item.isOpen() || item.isPinned?.()) continue;
      if (target instanceof Node && item.el.contains(target)) continue;
      if (target instanceof Node && item.trigger?.contains(target)) continue;
      if (item.ignoreOutside?.(target)) continue;
      item.close("outside");
    }
  };

  private readonly handleFocusIn = (e: FocusEvent): void => {
    const target = e.target;
    if (!(target instanceof Node)) return;
    for (const item of this.items.values()) {
      if (!item.dismissOnFocusOut || !item.isOpen() || item.isPinned?.()) continue;
      if (item.el.contains(target)) continue;
      if (item.trigger?.contains(target)) continue;
      if (item.ignoreOutside?.(target)) continue;
      item.close("focusout");
    }
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    const open = [...this.items.values()]
      .filter((item) => item.isOpen() && !item.isPinned?.())
      .sort((a, b) => b.priority - a.priority);
    const top = open[0];
    if (top) {
      e.preventDefault();
      top.close("escape");
      top.trigger?.focus();
      return;
    }
    this.onFallbackEscape();
  };
}
