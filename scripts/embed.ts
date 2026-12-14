/** JSON을 <script> 안에 안전하게 넣는다. "<"를 이스케이프하면 HTML 파서가 내용을 태그로 보지 않는다. */
export function embedJson(value: unknown): string {
  const json = JSON.stringify(value).replace(/</g, "\\u003c");
  return `<script type="application/json" id="atlas-data">${json}</script>`;
}
