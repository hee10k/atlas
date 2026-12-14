import test from "node:test";
import assert from "node:assert/strict";
import { embedJson } from "../../scripts/embed.ts";

test("JSON을 script 태그 안에 넣는다", () => {
  const html = embedJson({ a: 1 });
  assert.equal(html, '<script type="application/json" id="atlas-data">{"a":1}</script>');
});

test("</script가 들어 있으면 닫는 태그를 깨지 않게 바꾼다", () => {
  const html = embedJson({ s: "</script><script>alert(1)</script>" });
  assert.ok(!html.includes("</script><script>"));
  assert.ok(html.endsWith("</script>"));
});
