export interface View {
  x: number;
  y: number;
  scale: number;
}

export class Camera {
  view: View = { x: 0, y: 0, scale: 1 };
  fitScale = 1;

  private readonly canvas: HTMLElement;
  private readonly world: HTMLElement;
  readonly content: { width: number; height: number };
  private rafId: number | null = null;
  private bottomInset = 0;

  constructor(canvas: HTMLElement, world: HTMLElement, content: { width: number; height: number }) {
    this.canvas = canvas;
    this.world = world;
    this.content = content;
    this.fit();
    this.bind();
  }

  setBottomInset(px: number): void {
    this.bottomInset = Math.max(0, px);
  }

  private apply(): void {
    const { x, y, scale } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.onViewChange?.(this.view, this.fitScale);
  }

  /** 콘텐츠 전체가 화면에 들어오도록 맞춘다. 상하 플로팅 HUD 여백을 고려해 중심을 잡는다. */
  fit(): void {
    this.cancelAnimation();
    const view = this.computeFitView();
    if (!view) return;
    this.view = view;
    this.apply();
  }

  computeFitView(): View | null {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w === 0 || h === 0) return null;
    const padX = Math.max(36, Math.min(84, w * 0.06));
    const padTop = 76;
    const padBottom = Math.max(86, this.bottomInset + 20);
    const availW = Math.max(120, w - padX * 2);
    const availH = Math.max(120, h - padTop - padBottom);
    const scale = Math.min(availW / this.content.width, availH / this.content.height, 1.35);
    this.fitScale = scale;
    return {
      scale,
      x: (w - this.content.width * scale) / 2,
      y: padTop + (availH - this.content.height * scale) / 2,
    };
  }

  /** 상위 레이어에서 진입하거나 하위 레이어에서 복귀할 때 부드러운 공간 전환을 실행한다. */
  animateEntrance(direction: "in" | "out"): void {
    const target = this.computeFitView();
    if (!target) return;
    const reduced =
      document.documentElement.dataset.motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      this.view = target;
      this.apply();
      return;
    }
    const { clientWidth: cw, clientHeight: ch } = this.canvas;
    const factor = direction === "in" ? 0.86 : 1.18;
    const startScale = target.scale * factor;
    const cx = cw / 2;
    const cy = ch / 2;
    const ratio = startScale / target.scale;
    const start: View = {
      scale: startScale,
      x: cx - (cx - target.x) * ratio,
      y: cy - (cy - target.y) * ratio,
    };
    this.animateBetween(start, target, 260);
  }

  cancelAnimation(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private animateBetween(start: View, end: View, durationMs: number): void {
    this.cancelAnimation();
    const t0 = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      this.view = {
        scale: start.scale + (end.scale - start.scale) * eased,
        x: start.x + (end.x - start.x) * eased,
        y: start.y + (end.y - start.y) * eased,
      };
      this.apply();
      if (t < 1) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** 지정한 영역이나 전체 맞춤으로 부드럽게 이동한다. */
  animateTo(target: { x: number; y: number; w: number; h: number } | "fit", durationMs = 280): void {
    this.cancelAnimation();
    const { clientWidth: cw, clientHeight: ch } = this.canvas;
    if (cw === 0 || ch === 0) return;

    let end: View | null;
    if (target === "fit") {
      end = this.computeFitView();
    } else {
      const pad = 0.62;
      const padTop = 76;
      const padBottom = Math.max(86, this.bottomInset + 20);
      const availH = Math.max(120, ch - padTop - padBottom);
      const rawScale = Math.min((cw * pad) / Math.max(1, target.w), (availH * pad) / Math.max(1, target.h));
      const min = this.fitScale * 0.45;
      const max = Math.min(this.fitScale * 2.0, this.fitScale * 6);
      const scale = Math.min(max, Math.max(min, rawScale));
      const cx = target.x + target.w / 2;
      const cy = target.y + target.h / 2;
      end = { scale, x: cw / 2 - cx * scale, y: padTop + availH / 2 - cy * scale };
    }
    if (!end) return;

    const reduced =
      document.documentElement.dataset.motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || durationMs <= 0) {
      this.view = end;
      this.apply();
      return;
    }
    this.animateBetween({ ...this.view }, end, durationMs);
  }

  /** 미니맵 클릭 등 월드 좌표(wx, wy)를 화면 중심으로 부드럽게 이동한다. */
  panToWorld(wx: number, wy: number): void {
    const { clientWidth: cw, clientHeight: ch } = this.canvas;
    if (cw === 0 || ch === 0) return;
    const end: View = {
      scale: this.view.scale,
      x: cw / 2 - wx * this.view.scale,
      y: ch / 2 - wy * this.view.scale,
    };
    const reduced =
      document.documentElement.dataset.motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      this.view = end;
      this.apply();
    } else {
      this.animateBetween({ ...this.view }, end, 180);
    }
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    this.cancelAnimation();
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const min = this.fitScale * 0.52;
    const max = this.fitScale * 6;
    const scale = Math.min(max, Math.max(min, this.view.scale * factor));
    const ratio = scale / this.view.scale;
    this.view = { scale, x: px - (px - this.view.x) * ratio, y: py - (py - this.view.y) * ratio };
    this.apply();
  }

  setView(view: View): void {
    this.view = view;
    this.apply();
  }

  /** 현재 캔버스 뷰포트가 월드 좌표계에서 보여주는 사각형을 반환한다(미니맵용). */
  visibleWorldRect(): { x: number; y: number; w: number; h: number } {
    const { clientWidth: cw, clientHeight: ch } = this.canvas;
    const s = Math.max(0.001, this.view.scale);
    return {
      x: -this.view.x / s,
      y: -this.view.y / s,
      w: cw / s,
      h: ch / s,
    };
  }

  private readonly handlers: [EventTarget, string, EventListener][] = [];

  private listen(target: EventTarget, type: string, handler: EventListener, options?: AddEventListenerOptions): void {
    target.addEventListener(type, handler, options);
    this.handlers.push([target, type, handler]);
  }

  destroy(): void {
    this.cancelAnimation();
    for (const [target, type, handler] of this.handlers) target.removeEventListener(type, handler);
    this.handlers.length = 0;
    this.onZoom = null;
    this.onInteract = null;
    this.onViewChange = null;
    this.onCanvasClick = null;
  }

  private bind(): void {
    const el = this.canvas;
    let drag: { px: number; py: number; x: number; y: number; moved: boolean; startTarget: EventTarget | null } | null = null;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;

    const track = (): number => {
      const [a, b] = [...pointers.values()];
      return b ? Math.hypot(a!.x - b.x, a!.y - b.y) : 0;
    };

    this.listen(el, "wheel", ((e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      this.cancelAnimation();
      const before = this.view.scale;
      const zoomIn = e.deltaY < 0;
      this.zoomAt(e.clientX, e.clientY, Math.pow(1.18, zoomIn ? 1 : -1));
      if (this.view.scale !== before) {
        this.onInteract?.();
      }
      // 최소 배율(하한)에 닿아도 축소 의도를 시맨틱 줌아웃 콜백으로 전달한다.
      this.onZoom?.(zoomIn, e.clientX, e.clientY);
    }) as EventListener, { passive: false });

    this.listen(el, "pointerdown", (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerType === "mouse" && pe.button !== 0) return;
      // 캔버스 위에 뜬 플로팅 HUD 버튼 클릭은 팬 드래그로 가로채지 않는다.
      if (pe.target instanceof Element && pe.target.closest(".hud-island, #return-to-book")) return;
      this.cancelAnimation();
      pointers.set(pe.pointerId, { x: pe.clientX, y: pe.clientY });
      if (pointers.size === 2) pinch = track();
      drag = { px: pe.clientX, py: pe.clientY, x: this.view.x, y: this.view.y, moved: false, startTarget: pe.target };
    });

    this.listen(el, "pointermove", (e) => {
      const pe = e as PointerEvent;
      if (!pointers.has(pe.pointerId)) return;
      pointers.set(pe.pointerId, { x: pe.clientX, y: pe.clientY });
      if (drag) {
        const dx = pe.clientX - drag.px;
        const dy = pe.clientY - drag.py;
        if (!drag.moved && Math.hypot(dx, dy) < 4 && pointers.size === 1) return;
        if (!el.hasPointerCapture(pe.pointerId)) el.setPointerCapture(pe.pointerId);
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          const now = track();
          if (pinch > 0 && a && b) {
            this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, now / pinch);
            this.onInteract?.();
          }
          pinch = now;
          return;
        }
        this.view.x = drag.x + dx;
        this.view.y = drag.y + dy;
        this.apply();
        if (!drag.moved) {
          drag.moved = true;
          this.onInteract?.();
        }
      }
    });

    const up = (e: Event): void => {
      const pe = e as PointerEvent;
      const wasClick = Boolean(drag && !drag.moved && pointers.size === 1);
      const startTarget = drag?.startTarget ?? null;
      pointers.delete(pe.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (pointers.size === 0) {
        drag = null;
        if (wasClick && startTarget instanceof Element) {
          const hitInteractive = startTarget.closest("g.node, g.edge, g.drill-badge, g.portal-badge, g.parent-up-btn, g.state-node, g.state-tr, g.anat-item, .hud-island, button, a");
          if (!hitInteractive) this.onCanvasClick?.();
        }
        return;
      }
      const rest = [...pointers.values()][0]!;
      drag = { px: rest.x, py: rest.y, x: this.view.x, y: this.view.y, moved: false, startTarget: null };
    };
    this.listen(el, "pointerup", up);
    this.listen(el, "pointercancel", up);
    this.listen(window, "resize", () => this.fit());
  }

  onZoom: ((zoomIn: boolean, clientX: number, clientY: number) => void) | null = null;
  onInteract: (() => void) | null = null;
  onViewChange: ((view: View, fitScale: number) => void) | null = null;
  onCanvasClick: (() => void) | null = null;
}
