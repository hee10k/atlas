import test from "node:test";
import assert from "node:assert/strict";
import { escapeForScript } from "../../scripts/embed.ts";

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
