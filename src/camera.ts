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
  private readonly content: { width: number; height: number };

  constructor(canvas: HTMLElement, world: HTMLElement, content: { width: number; height: number }) {
    this.canvas = canvas;
    this.world = world;
    this.content = content;
    this.fit();
    this.bind();
  }

  private apply(): void {
    const { x, y, scale } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  /** 콘텐츠 전체가 화면에 들어오도록 맞춘다. */
  fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    // 화면에 그려지기 전에는 크기가 0이다. 이때 건드리면 확대 값이 NaN이 된다.
    if (w === 0 || h === 0) return;
    const scale = Math.min(w / this.content.width, h / this.content.height, 1.5) * 0.92;
    this.fitScale = scale;
    this.view = {
      scale,
      x: (w - this.content.width * scale) / 2,
      y: (h - this.content.height * scale) / 2,
    };
    this.apply();
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const min = this.fitScale * 0.25;
    const max = this.fitScale * 8;
    const scale = Math.min(max, Math.max(min, this.view.scale * factor));
    const ratio = scale / this.view.scale;
    this.view = { scale, x: px - (px - this.view.x) * ratio, y: py - (py - this.view.y) * ratio };
    this.apply();
  }

  /** 외부에서 정한 확대·이동 값을 화면에 반영한다. 계층 전환 애니메이션이 쓴다. */
  setView(view: View): void {
    this.view = view;
    this.apply();
  }

  /** 커서 아래의 요소를 화면 가운데로 놓는다. 노드가 화면을 벗어났을 때 쓴다. */
  centerOn(point: { x: number; y: number }): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const s = this.view.scale;
    this.view = { scale: s, x: w / 2 - point.x * s, y: h / 2 - point.y * s };
    this.apply();
  }

  /** 이벤트 처리기를 모아 둔다. 지도를 바꿀 때 destroy()가 이것들을 떼어 내어 처리기가 쌓이지 않게 한다. */
  private readonly handlers: [EventTarget, string, EventListener][] = [];

  private listen(target: EventTarget, type: string, handler: EventListener, options?: AddEventListenerOptions): void {
    target.addEventListener(type, handler, options);
    this.handlers.push([target, type, handler]);
  }

  /** 이 카메라가 등록한 이벤트 처리기를 모두 떼어 낸다. 지도를 다시 그리기 전에 부른다. */
  destroy(): void {
    for (const [target, type, handler] of this.handlers) target.removeEventListener(type, handler);
    this.handlers.length = 0;
    this.onZoom = null;
  }

  private bind(): void {
    const el = this.canvas;
    let drag: { px: number; py: number; x: number; y: number } | null = null;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;

    const track = (): number => {
      const [a, b] = [...pointers.values()];
      return b ? Math.hypot(a!.x - b.x, a!.y - b.y) : 0;
    };

    this.listen(el, "wheel", ((e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const before = this.view.scale;
      this.zoomAt(e.clientX, e.clientY, Math.pow(1.2, e.deltaY < 0 ? 1 : -1));
      // 확대가 한도에 막혀 아무 변화가 없으면 알리지 않는다.
      if (this.view.scale !== before) this.onZoom?.(e.deltaY < 0, e.clientX, e.clientY);
    }) as EventListener, { passive: false });

    this.listen(el, "pointerdown", (e) => {
      const pe = e as PointerEvent;
      if (pe.pointerType === "mouse" && pe.button !== 0) return;
      pointers.set(pe.pointerId, { x: pe.clientX, y: pe.clientY });
      if (pointers.size === 2) pinch = track();
      drag = { px: pe.clientX, py: pe.clientY, x: this.view.x, y: this.view.y };
    });

    this.listen(el, "pointermove", (e) => {
      const pe = e as PointerEvent;
      if (!pointers.has(pe.pointerId)) return;
      pointers.set(pe.pointerId, { x: pe.clientX, y: pe.clientY });
      // 포인터를 누르는 것만으로는 붙잡지 않는다. 붙잡으면 click이 캔버스로 돌아가 노드와 선이 눌리지 않는다.
      // 움직여서 끌기가 시작될 때 붙잡는다. 그래야 캔버스 밖으로 나가도 끌기가 이어진다.
      if (!el.hasPointerCapture(pe.pointerId)) el.setPointerCapture(pe.pointerId);
      if (pointers.size === 2) {
        const now = track();
        if (pinch > 0) {
          const rect = el.getBoundingClientRect();
          this.zoomAt(rect.left + el.clientWidth / 2, rect.top + el.clientHeight / 2, now / pinch);
        }
        pinch = now;
        return;
      }
      if (drag) {
        this.view.x = drag.x + (pe.clientX - drag.px);
        this.view.y = drag.y + (pe.clientY - drag.py);
        this.apply();
      }
    });

    const up = (e: Event): void => {
      const pe = e as PointerEvent;
      pointers.delete(pe.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (pointers.size === 0) {
        drag = null;
        return;
      }
      // 핀치가 끝나고 손가락 하나가 남으면 그 손가락 기준으로 드래그를 다시 시작한다. 그렇지 않으면 지도가 튄다.
      const rest = [...pointers.values()][0]!;
      drag = { px: rest.x, py: rest.y, x: this.view.x, y: this.view.y };
    };
    this.listen(el, "pointerup", up);
    this.listen(el, "pointercancel", up);
    this.listen(window, "resize", () => this.fit());
  }

  /** 휠로 확대·축소할 때마다 불린다. 줌 인으로 하위 지도를 여는 데 쓴다. */
  onZoom: ((zoomIn: boolean, clientX: number, clientY: number) => void) | null = null;
}
