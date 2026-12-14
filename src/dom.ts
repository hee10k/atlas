type Attrs = Record<string, string | number | boolean | undefined | null | ((event: Event) => void)>;

export function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined));
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  setAttrs(el, attrs);
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined));
  return el;
}

function setAttrs(el: Element, attrs: Attrs): void {
  for (const [key, value] of Object.entries(attrs)) {
    if (typeof value === "function") {
      // onclick 같은 처리 함수는 속성이 아니라 이벤트로 연결한다.
      if (key.startsWith("on")) el.addEventListener(key.slice(2).toLowerCase(), value);
      continue;
    }
    if (value === false || value === null || value === undefined) el.removeAttribute(key);
    else el.setAttribute(key, String(value));
  }
}

export function on(target: Element, type: string, handler: (event: Event) => void): void {
  target.addEventListener(type, handler);
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}
