/**
 * JSON을 <script> 안에 넣어도 안전한 문자열로 만든다.
 * "<"를 이스케이프하면 HTML 파서가 내용을 태그로 보지 않아 닫는 태그를 만들 수 없다.
 * U+2028과 U+2029는 JavaScript 문자열 리터럴 안에서 줄 바꿈으로 취급되므로 함께 이스케이프한다.
 */
export function escapeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function embedAssets(indexHtml: string, assets: Record<string, string>): string {
  const marker = '<script type="application/json" id="atlas-manifest">';
  if (!indexHtml.includes(marker)) throw new Error("atlas-manifest 스크립트가 없다");
  return indexHtml.replace(marker, () =>
    `<script type="application/json" id="atlas-embedded">${escapeForScript(assets)}</script>\n${marker}`,
  );
}
