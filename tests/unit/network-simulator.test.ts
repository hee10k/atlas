import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildPcapBytes,
  networkPacketSimulator,
  stepNetworkState,
  type PacketFrame,
} from "../../src/simulator/network-packet.ts";

function loadC201GraphSets(): { nodes: Set<string>; edges: Set<string> } {
  const c201 = JSON.parse(
    fs.readFileSync(new URL("../../content/topics/network/maps/C2-01.json", import.meta.url), "utf8"),
  ) as {
    id: string;
    diagram: {
      nodes: Array<{ id: string }>;
      edges: Array<{ from: string; to: string }>;
    };
  };
  return {
    nodes: new Set(c201.diagram.nodes.map((n) => n.id)),
    edges: new Set(c201.diagram.edges.map((e) => `${e.from}--${e.to}`)),
  };
}

function assertValidOverlay(overlay: {
  highlightNodes?: string[];
  highlightEdges?: string[];
  faultNodes?: string[];
  faultBadges?: Record<string, string>;
}): void {
  const { nodes, edges } = loadC201GraphSets();
  for (const id of overlay.highlightNodes ?? []) assert.ok(nodes.has(id), `unknown node: ${id}`);
  for (const id of overlay.faultNodes ?? []) assert.ok(nodes.has(id), `unknown fault node: ${id}`);
  for (const id of Object.keys(overlay.faultBadges ?? {})) assert.ok(nodes.has(id), `unknown badge node: ${id}`);
  for (const id of overlay.highlightEdges ?? []) assert.ok(edges.has(id), `unknown edge: ${id}`);
}

function ipv4Checksum(header: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < header.length; i += 2) {
    sum += (header[i]! << 8) | header[i + 1]!;
  }
  while (sum >>> 16) sum = (sum & 0xffff) + (sum >>> 16);
  return (~sum) & 0xffff;
}

function parsePcapFrames(bytes: Uint8Array): { magic: number[]; versionMajor: number; versionMinor: number; linkType: number; packetLengths: number[]; frames: Uint8Array[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = [bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!];
  const versionMajor = view.getUint16(4, true);
  const versionMinor = view.getUint16(6, true);
  const linkType = view.getUint32(20, true);
  const packetLengths: number[] = [];
  const frames: Uint8Array[] = [];
  let offset = 24;
  while (offset < bytes.byteLength) {
    assert.ok(offset + 16 <= bytes.byteLength, "truncated packet header");
    const inclLen = view.getUint32(offset + 8, true);
    const origLen = view.getUint32(offset + 12, true);
    assert.equal(inclLen, origLen, "incl_len must equal orig_len");
    offset += 16;
    assert.ok(offset + inclLen <= bytes.byteLength, "truncated frame payload");
    packetLengths.push(inclLen);
    frames.push(bytes.slice(offset, offset + inclLen));
    offset += inclLen;
  }
  assert.equal(offset, bytes.byteLength, "pcap trailing garbage");
  return { magic, versionMajor, versionMinor, linkType, packetLengths, frames };
}

function assertValidPcap(frames: PacketFrame[], pcap: Uint8Array): void {
  const parsed = parsePcapFrames(pcap);
  assert.deepEqual(parsed.magic, [0xd4, 0xc3, 0xb2, 0xa1]);
  assert.equal(parsed.versionMajor, 2);
  assert.equal(parsed.versionMinor, 4);
  assert.equal(parsed.linkType, 1);
  assert.equal(parsed.frames.length, frames.length);
  for (const frameBytes of parsed.frames) {
    assert.ok(frameBytes.length >= 42, "Ethernet(14) + IPv4(20) + L4(>=8)");
    const etherType = (frameBytes[12]! << 8) | frameBytes[13]!;
    assert.equal(etherType, 0x0800, "EtherType must be IPv4");
    const ipHeader = frameBytes.slice(14, 34);
    assert.equal(ipHeader[0], 0x45, "IPv4 version=4, IHL=5");
    assert.equal(ipv4Checksum(ipHeader), 0, "IPv4 header checksum must validate to 0");
    const ipTotalLen = (ipHeader[2]! << 8) | ipHeader[3]!;
    assert.equal(14 + ipTotalLen, frameBytes.length, "Ethernet frame length matches IP total length");
  }
}

test("networkPacketSimulator 메타데이터와 필수 액션 및 초기 정상 경로가 유효하다", () => {
  assert.equal(networkPacketSimulator.id, "network-packet");
  assert.equal(networkPacketSimulator.topicId, "network");
  assert.equal(networkPacketSimulator.mapId, "C2-01");

  const init = networkPacketSimulator.initial();
  assert.equal(init.state.status, "OK");
  assert.equal(init.state.httpResponse, "HTTP/1.1 200 OK");
  assert.ok(init.state.hops.length >= 5);
  assert.ok(init.state.frames.length >= 6);
  const frame6 = init.state.frames[5]!;
  assert.equal(frame6.srcIp, "10.10.20.11");
  assert.equal(frame6.dstIp, "203.0.113.10");
  assert.equal(frame6.srcPort, 8080);
  assert.equal(frame6.dstPort, 52340);
  assert.equal(frame6.seq, 5002);
  assert.equal(frame6.ack, 1002 + new TextEncoder().encode(init.state.frames[4]!.payload!).length);
  assert.equal(init.download?.filename, "atlas-capture.pcap");
  assert.equal(init.download?.mime, "application/vnd.tcpdump.pcap");
  assertValidPcap(init.state.frames, init.download!.bytes);
  assertValidOverlay(init.overlay);

  const ids = networkPacketSimulator.actions(init.state).map((a) => a.id);
  for (const required of ["normal", "drop-fw-443", "break-dns", "mtu-blackhole", "nat-snat-trace", "reset"]) {
    assert.ok(ids.includes(required), `missing action: ${required}`);
  }
});

test("방화벽 443 차단 주입 시 방화벽 홉에서 드롭되고 정상 복구 시 200 OK를 반환한다", () => {
  const init = networkPacketSimulator.initial();
  const dropped = networkPacketSimulator.dispatch(init.state, "drop-fw-443");
  assert.equal(dropped.state.status, "BLOCKED");
  assert.ok(dropped.overlay.faultNodes?.includes("firewall"));
  assert.equal(dropped.overlay.faultBadges?.firewall, "TCP 443 차단");
  assert.match(dropped.terminal, /SYN/);
  assert.match(dropped.terminal, /DROP|timeout|443/i);
  assertValidOverlay(dropped.overlay);
  assertValidPcap(dropped.state.frames, buildPcapBytes(dropped.state.frames));

  const pcap = buildPcapBytes(dropped.state.frames);
  assert.equal(pcap[0], 0xd4);
  assert.equal(pcap[1], 0xc3);
  assert.equal(pcap[2], 0xb2);
  assert.equal(pcap[3], 0xa1);

  const restored = networkPacketSimulator.dispatch(dropped.state, "normal");
  assert.equal(restored.state.status, "OK");
  assert.equal(restored.state.httpResponse, "HTTP/1.1 200 OK");
  assert.equal(restored.overlay.faultNodes?.length ?? 0, 0);
  assertValidOverlay(restored.overlay);
});

test("break-dns 시 NXDOMAIN으로 차단되고 dns_resolver가 장애 노드로 표시된다", () => {
  const init = networkPacketSimulator.initial();
  const dnsFail = networkPacketSimulator.dispatch(init.state, "break-dns");
  assert.equal(dnsFail.state.status, "BLOCKED");
  assert.ok(dnsFail.overlay.faultNodes?.includes("dns_resolver"));
  assert.match(dnsFail.terminal, /NXDOMAIN/);
  assert.match(dnsFail.terminal, /curl: \(6\) Could not resolve host/);
  assertValidOverlay(dnsFail.overlay);
  assertValidPcap(dnsFail.state.frames, dnsFail.download!.bytes);
});

test("mtu-blackhole 시 TCP 핸드셰이크는 통과하지만 1500B DF 패킷이 nat_router에서 정체된다", () => {
  const init = networkPacketSimulator.initial();
  const mtu = networkPacketSimulator.dispatch(init.state, "mtu-blackhole");
  assert.equal(mtu.state.status, "TIMEOUT");
  assert.ok(mtu.overlay.faultNodes?.includes("nat_router"));
  assert.match(mtu.terminal, /1400/);
  assert.match(mtu.terminal, /1500/);
  assert.match(mtu.terminal, /DF|Fragmentation/i);
  assertValidOverlay(mtu.overlay);
  assertValidPcap(mtu.state.frames, mtu.download!.bytes);
});

test("nat-snat-trace는 SNAT/DNAT 홉별 주소 변환(192.168.1.10 -> 203.0.113.10 -> 10.10.20.11)을 diff에 노출한다", () => {
  const init = networkPacketSimulator.initial();
  const trace = networkPacketSimulator.dispatch(init.state, "nat-snat-trace");
  assert.equal(trace.state.status, "OK");
  assert.equal(trace.overlay.faultNodes?.length ?? 0, 0);
  const diffText = trace.diff.map((d) => `${d.field} ${d.before} ${d.after}`).join("\n");
  assert.match(diffText, /192\.168\.1\.10/);
  assert.match(diffText, /203\.0\.113\.10/);
  assert.match(diffText, /10\.10\.20\.11/);
  assertValidOverlay(trace.overlay);
  assertValidPcap(trace.state.frames, trace.download!.bytes);
});

test("시나리오 전환 시 이전 장애 상태가 누출되지 않고 stepNetworkState는 입력 상태를 변이시키지 않는다", () => {
  const init = networkPacketSimulator.initial();
  const snapshot = structuredClone(init.state);
  const { next } = stepNetworkState(init.state, "drop-fw-443");
  assert.deepEqual(init.state, snapshot);
  assert.equal(next.status, "BLOCKED");

  const dns = networkPacketSimulator.dispatch(next, "break-dns");
  assert.equal(dns.overlay.faultNodes?.includes("firewall"), false);
  assert.ok(dns.overlay.faultNodes?.includes("dns_resolver"));

  const mtu = networkPacketSimulator.dispatch(dns.state, "mtu-blackhole");
  assert.equal(mtu.overlay.faultNodes?.includes("dns_resolver"), false);
  assert.ok(mtu.overlay.faultNodes?.includes("nat_router"));

  const reset = networkPacketSimulator.dispatch(mtu.state, "reset");
  assert.equal(reset.state.status, "OK");
  assert.equal(reset.state.httpResponse, "HTTP/1.1 200 OK");
  assert.equal(reset.overlay.faultNodes?.length ?? 0, 0);
  assertValidOverlay(reset.overlay);
});
