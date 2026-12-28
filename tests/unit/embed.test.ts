import test from "node:test";
import assert from "node:assert/strict";
import { embedAssets, escapeForScript } from "../../scripts/embed.ts";

test("JSON을 script 태그 안에 넣는다", () => {
  assert.equal(escapeForScript({ a: 1 }), '{"a":1}');
});

test("모든 <를 이스케이프하여 닫는 태그를 만들 수 없게 한다", () => {
  const body = escapeForScript({ s: "</script><script>alert(1)</script>" });
  assert.equal(body, '{"s":"\\u003c/script>\\u003cscript>alert(1)\\u003c/script>"}');
  assert.ok(!body.includes("<"));
  assert.equal(JSON.parse(body).s, "</script><script>alert(1)</script>");
});

test("U+2028과 U+2029도 이스케이프한다", () => {
  const body = escapeForScript({ s: "\u2028\u2029" });
  assert.ok(!body.includes("\u2028") && !body.includes("\u2029"));
});

test("오프라인 JSON은 매니페스트 앞에 놓이며 닫는 태그와 치환 기호를 원문 그대로 복원한다", () => {
  const manifest = '<script type="application/json" id="atlas-manifest">{}</script>';
  const assets = { "topics/test.json": JSON.stringify({ text: "</script>$&$`$'$$\u2028\u2029" }) };
  const html = embedAssets(manifest, assets);
  const match = /^<script type="application\/json" id="atlas-embedded">([^<]+)<\/script>\s*/.exec(html);
  assert.ok(match);
  assert.deepEqual(JSON.parse(match[1]), assets);
  assert.equal(html.slice(match[0].length), manifest);
});
