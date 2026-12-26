import type { EvidenceCase, EvidenceDiffRow } from "../types.ts";
import { computeDiff, type SimulatorAction, type SimulatorPlugin, type SimulatorResult } from "./engine.ts";

export type NetworkStatus = "OK" | "BLOCKED" | "TIMEOUT";

export type NetworkFault = "none" | "drop-fw-443" | "break-dns" | "mtu-blackhole" | "nat-snat-trace";

export interface PacketHop {
  hop: number;
  node: string;
  srcMac: string;
  dstMac: string;
  srcIp: string;
  dstIp: string;
  srcPort: number;
  dstPort: number;
  mtu: number;
  flag: string;
  action: string;
}

export interface PacketFrame {
  tsSec: number;
  tsUsec: number;
  srcMac: string;
  dstMac: string;
  srcIp: string;
  dstIp: string;
  protocol: "tcp" | "udp" | "icmp";
  srcPort: number;
  dstPort: number;
  seq?: number;
  ack?: number;
  flags?: string;
  df?: boolean;
  ttl?: number;
  icmpType?: number;
  icmpCode?: number;
  nextHopMtu?: number;
  payload?: string;
  payloadLength?: number;
}

export interface NetworkSimState {
  status: NetworkStatus;
  fault: NetworkFault;
  httpResponse: string;
  summary: string;
  hops: PacketHop[];
  frames: PacketFrame[];
  lastAction: string;
}

const CLIENT_MAC = "02:42:ac:11:00:0a";
const ROUTER_LAN_MAC = "00:50:56:c0:00:01";
const ROUTER_WAN_MAC = "00:50:56:c0:00:02";
const FW_MAC = "00:1b:17:00:01:02";
const PROXY_MAC = "02:00:0a:0a:14:05";
const APP_MAC = "02:00:0a:0a:14:0b";

const CLIENT_IP = "192.168.1.10";
const PUBLIC_NAT_IP = "203.0.113.10";
const DNS_IP = "198.51.100.53";
const VIP_IP = "203.0.113.20";
const APP_IP = "10.10.20.11";

const SRC_PORT = 52340;
const BASE_TS = 1766750400;

const encoder = new TextEncoder();

function parseMac(mac: string): Uint8Array {
  const parts = mac.split(":");
  const out = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    out[i] = Number.parseInt(parts[i] ?? "0", 16) & 0xff;
  }
  return out;
}

function parseIp(ip: string): Uint8Array {
  const parts = ip.split(".");
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    out[i] = Number.parseInt(parts[i] ?? "0", 10) & 0xff;
  }
  return out;
}

function onesComplementChecksum(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let sum = 0;
  for (let i = start; i < end; i += 2) {
    const hi = bytes[i]!;
    const lo = i + 1 < end ? bytes[i + 1]! : 0;
    sum += (hi << 8) | lo;
  }
  while (sum >>> 16) {
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  return (~sum) & 0xffff;
}

function tcpFlagBits(flags = ""): number {
  let bits = 0;
  if (flags.includes("FIN")) bits |= 0x01;
  if (flags.includes("SYN")) bits |= 0x02;
  if (flags.includes("RST")) bits |= 0x04;
  if (flags.includes("PSH")) bits |= 0x08;
  if (flags.includes("ACK")) bits |= 0x10;
  return bits;
}

function encodePayload(frame: PacketFrame): Uint8Array {
  const textBytes = frame.payload ? encoder.encode(frame.payload) : new Uint8Array(0);
  const targetLen = frame.payloadLength ?? textBytes.length;
  if (targetLen <= textBytes.length) return textBytes;
  const padded = new Uint8Array(targetLen);
  padded.set(textBytes, 0);
  return padded;
}

function pseudoHeaderChecksum(srcIp: Uint8Array, dstIp: Uint8Array, proto: number, l4Bytes: Uint8Array): number {
  const buf = new Uint8Array(12 + l4Bytes.length);
  buf.set(srcIp, 0);
  buf.set(dstIp, 4);
  buf[8] = 0;
  buf[9] = proto;
  buf[10] = (l4Bytes.length >>> 8) & 0xff;
  buf[11] = l4Bytes.length & 0xff;
  buf.set(l4Bytes, 12);
  return onesComplementChecksum(buf);
}

function buildEthernetIpv4Frame(frame: PacketFrame, ident: number): Uint8Array {
  const dstMac = parseMac(frame.dstMac);
  const srcMac = parseMac(frame.srcMac);
  const srcIp = parseIp(frame.srcIp);
  const dstIp = parseIp(frame.dstIp);
  const payload = encodePayload(frame);

  let protoNum = 6;
  let l4: Uint8Array;

  if (frame.protocol === "udp") {
    protoNum = 17;
    l4 = new Uint8Array(8 + payload.length);
    const view = new DataView(l4.buffer);
    view.setUint16(0, frame.srcPort, false);
    view.setUint16(2, frame.dstPort, false);
    view.setUint16(4, l4.length, false);
    view.setUint16(6, 0, false);
    l4.set(payload, 8);
    view.setUint16(6, pseudoHeaderChecksum(srcIp, dstIp, protoNum, l4), false);
  } else if (frame.protocol === "icmp") {
    protoNum = 1;
    l4 = new Uint8Array(8 + payload.length);
    const view = new DataView(l4.buffer);
    l4[0] = frame.icmpType ?? 3;
    l4[1] = frame.icmpCode ?? 4;
    view.setUint16(2, 0, false);
    view.setUint16(4, 0, false);
    view.setUint16(6, frame.nextHopMtu ?? 0, false);
    l4.set(payload, 8);
    view.setUint16(2, onesComplementChecksum(l4), false);
  } else {
    protoNum = 6;
    l4 = new Uint8Array(20 + payload.length);
    const view = new DataView(l4.buffer);
    view.setUint16(0, frame.srcPort, false);
    view.setUint16(2, frame.dstPort, false);
    view.setUint32(4, frame.seq ?? 1000, false);
    view.setUint32(8, frame.ack ?? 0, false);
    l4[12] = 0x50;
    l4[13] = tcpFlagBits(frame.flags);
    view.setUint16(14, 64240, false);
    view.setUint16(16, 0, false);
    view.setUint16(18, 0, false);
    l4.set(payload, 20);
    view.setUint16(16, pseudoHeaderChecksum(srcIp, dstIp, protoNum, l4), false);
  }

  const ipLen = 20 + l4.length;
  const out = new Uint8Array(14 + ipLen);
  out.set(dstMac, 0);
  out.set(srcMac, 6);
  out[12] = 0x08;
  out[13] = 0x00;

  const ip = new DataView(out.buffer, 14, 20);
  out[14] = 0x45;
  out[15] = 0x00;
  ip.setUint16(2, ipLen, false);
  ip.setUint16(4, ident & 0xffff, false);
  ip.setUint16(6, frame.df ? 0x4000 : 0x0000, false);
  out[22] = frame.ttl ?? 64;
  out[23] = protoNum;
  ip.setUint16(10, 0, false);
  out.set(srcIp, 26);
  out.set(dstIp, 30);
  ip.setUint16(10, onesComplementChecksum(out, 14, 34), false);

  out.set(l4, 34);
  return out;
}

/** Wireshark/tcpdump 호환 little-endian libpcap 바이너리를 순수 TypeScript로 생성한다. */
export function buildPcapBytes(frames: PacketFrame[]): Uint8Array {
  const encodedFrames = frames.map((frame, i) => ({
    frame,
    bytes: buildEthernetIpv4Frame(frame, 100 + i),
  }));
  const totalBytes = 24 + encodedFrames.reduce((sum, item) => sum + 16 + item.bytes.length, 0);
  const buffer = new Uint8Array(totalBytes);
  const view = new DataView(buffer.buffer);

  // Global Header (24B): magic 0xa1b2c3d4 LE -> [0xd4, 0xc3, 0xb2, 0xa1]
  view.setUint32(0, 0xa1b2c3d4, true);
  view.setUint16(4, 2, true);
  view.setUint16(6, 4, true);
  view.setInt32(8, 0, true);
  view.setUint32(12, 0, true);
  view.setUint32(16, 65535, true);
  view.setUint32(20, 1, true); // LINKTYPE_ETHERNET

  let offset = 24;
  for (const { frame, bytes } of encodedFrames) {
    view.setUint32(offset, frame.tsSec >>> 0, true);
    view.setUint32(offset + 4, frame.tsUsec >>> 0, true);
    view.setUint32(offset + 8, bytes.length >>> 0, true);
    view.setUint32(offset + 12, bytes.length >>> 0, true);
    offset += 16;
    buffer.set(bytes, offset);
    offset += bytes.length;
  }

  return buffer;
}

function cloneHops(hops: PacketHop[]): PacketHop[] {
  return hops.map((h) => ({ ...h }));
}

function cloneFrames(frames: PacketFrame[]): PacketFrame[] {
  return frames.map((f) => ({ ...f }));
}

function baselineHops(): PacketHop[] {
  return [
    {
      hop: 1,
      node: "client",
      srcMac: CLIENT_MAC,
      dstMac: ROUTER_LAN_MAC,
      srcIp: CLIENT_IP,
      dstIp: VIP_IP,
      srcPort: SRC_PORT,
      dstPort: 443,
      mtu: 1500,
      flag: "SYN",
      action: "송출",
    },
    {
      hop: 2,
      node: "switch",
      srcMac: CLIENT_MAC,
      dstMac: ROUTER_LAN_MAC,
      srcIp: CLIENT_IP,
      dstIp: VIP_IP,
      srcPort: SRC_PORT,
      dstPort: 443,
      mtu: 1500,
      flag: "SYN",
      action: "L2 스위칭",
    },
    {
      hop: 3,
      node: "nat_router",
      srcMac: ROUTER_WAN_MAC,
      dstMac: FW_MAC,
      srcIp: PUBLIC_NAT_IP,
      dstIp: VIP_IP,
      srcPort: SRC_PORT,
      dstPort: 443,
      mtu: 1500,
      flag: "SYN",
      action: "SNAT",
    },
    {
      hop: 4,
      node: "firewall",
      srcMac: FW_MAC,
      dstMac: PROXY_MAC,
      srcIp: PUBLIC_NAT_IP,
      dstIp: VIP_IP,
      srcPort: SRC_PORT,
      dstPort: 443,
      mtu: 1500,
      flag: "ALLOW",
      action: "443 허용",
    },
    {
      hop: 5,
      node: "l7_proxy",
      srcMac: PROXY_MAC,
      dstMac: APP_MAC,
      srcIp: PUBLIC_NAT_IP,
      dstIp: APP_IP,
      srcPort: SRC_PORT,
      dstPort: 8080,
      mtu: 1500,
      flag: "TLS->HTTP",
      action: "DNAT",
    },
    {
      hop: 6,
      node: "app_server",
      srcMac: APP_MAC,
      dstMac: PROXY_MAC,
      srcIp: APP_IP,
      dstIp: PUBLIC_NAT_IP,
      srcPort: 8080,
      dstPort: SRC_PORT,
      mtu: 1500,
      flag: "PSH,ACK",
      action: "200 OK",
    },
  ];
}

function baselineFrames(): PacketFrame[] {
  const requestPayload = "GET /health HTTP/1.1\r\nHost: api.example.com\r\n\r\n";
  const requestByteLen = encoder.encode(requestPayload).length;
  return [
    {
      tsSec: BASE_TS,
      tsUsec: 1000,
      srcMac: CLIENT_MAC,
      dstMac: ROUTER_LAN_MAC,
      srcIp: CLIENT_IP,
      dstIp: DNS_IP,
      protocol: "udp",
      srcPort: 54120,
      dstPort: 53,
      ttl: 64,
      payload: "DNS_Q api.example.com A",
    },
    {
      tsSec: BASE_TS,
      tsUsec: 14000,
      srcMac: ROUTER_LAN_MAC,
      dstMac: CLIENT_MAC,
      srcIp: DNS_IP,
      dstIp: CLIENT_IP,
      protocol: "udp",
      srcPort: 53,
      dstPort: 54120,
      ttl: 58,
      payload: "DNS_A api.example.com 203.0.113.20",
    },
    {
      tsSec: BASE_TS,
      tsUsec: 20000,
      srcMac: ROUTER_WAN_MAC,
      dstMac: FW_MAC,
      srcIp: PUBLIC_NAT_IP,
      dstIp: VIP_IP,
      protocol: "tcp",
      srcPort: SRC_PORT,
      dstPort: 443,
      seq: 1001,
      ack: 0,
      flags: "SYN",
      df: true,
      ttl: 63,
    },
    {
      tsSec: BASE_TS,
      tsUsec: 32000,
      srcMac: FW_MAC,
      dstMac: ROUTER_WAN_MAC,
      srcIp: VIP_IP,
      dstIp: PUBLIC_NAT_IP,
      protocol: "tcp",
      srcPort: 443,
      dstPort: SRC_PORT,
      seq: 5001,
      ack: 1002,
      flags: "SYN,ACK",
      df: true,
      ttl: 57,
    },
    {
      tsSec: BASE_TS,
      tsUsec: 33000,
      srcMac: ROUTER_WAN_MAC,
      dstMac: FW_MAC,
      srcIp: PUBLIC_NAT_IP,
      dstIp: VIP_IP,
      protocol: "tcp",
      srcPort: SRC_PORT,
      dstPort: 443,
      seq: 1002,
      ack: 5002,
      flags: "ACK,PSH",
      df: true,
      ttl: 63,
      payload: requestPayload,
    },
    {
      tsSec: BASE_TS,
      tsUsec: 54000,
      srcMac: APP_MAC,
      dstMac: PROXY_MAC,
      srcIp: APP_IP,
      dstIp: PUBLIC_NAT_IP,
      protocol: "tcp",
      srcPort: 8080,
      dstPort: SRC_PORT,
      seq: 5002,
      ack: 1002 + requestByteLen,
      flags: "ACK,PSH",
      df: true,
      ttl: 62,
      payload: "HTTP/1.1 200 OK",
    },
  ];
}

function createBaselineState(): NetworkSimState {
  return {
    status: "OK",
    fault: "none",
    httpResponse: "HTTP/1.1 200 OK",
    summary: "정상 HTTPS 통과: DNS OK -> SNAT -> 443 허용 -> TLS 종료 -> DNAT -> 200 OK",
    hops: baselineHops(),
    frames: baselineFrames(),
    lastAction: "initial",
  };
}

export function stepNetworkState(
  state: NetworkSimState,
  actionId: string,
): { next: NetworkSimState; traceSteps: string[] } {
  let next: NetworkSimState;
  const traceSteps: string[] = [];

  switch (actionId) {
    case "normal":
    case "reset": {
      next = createBaselineState();
      next.lastAction = actionId;
      next.summary =
        actionId === "reset"
          ? "초기화 완료: 정상 HTTPS 6홉 경로와 200 OK 복원"
          : "정상 복구: 방화벽·DNS·MTU 정상, HTTP/1.1 200 OK";
      traceSteps.push("DNS: api.example.com -> 203.0.113.20 (A 레코드)");
      traceSteps.push("L2/L3: 192.168.1.10 -> SNAT 203.0.113.10 -> 방화벽 443 ALLOW");
      traceSteps.push("L7: L7 프록시 TLS 종료 -> DNAT 10.10.20.11:8080 -> HTTP/1.1 200 OK");
      break;
    }

    case "drop-fw-443": {
      next = createBaselineState();
      next.status = "BLOCKED";
      next.fault = "drop-fw-443";
      next.httpResponse = "curl: (28) Connection timed out";
      next.lastAction = actionId;
      next.summary = "방화벽 443 차단: TCP SYN 패킷이 firewall 홉에서 DROP되어 타임아웃 발생";
      next.hops = [
        ...baselineHops().slice(0, 3),
        {
          hop: 4,
          node: "firewall",
          srcMac: FW_MAC,
          dstMac: PROXY_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: VIP_IP,
          srcPort: SRC_PORT,
          dstPort: 443,
          mtu: 1500,
          flag: "SYN",
          action: "DROP (443 차단)",
        },
      ];
      next.frames = [
        ...baselineFrames().slice(0, 2),
        {
          tsSec: BASE_TS,
          tsUsec: 20000,
          srcMac: ROUTER_WAN_MAC,
          dstMac: FW_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: VIP_IP,
          protocol: "tcp",
          srcPort: SRC_PORT,
          dstPort: 443,
          seq: 1001,
          flags: "SYN",
          df: true,
          ttl: 63,
        },
        {
          tsSec: BASE_TS + 1,
          tsUsec: 25000,
          srcMac: ROUTER_WAN_MAC,
          dstMac: FW_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: VIP_IP,
          protocol: "tcp",
          srcPort: SRC_PORT,
          dstPort: 443,
          seq: 1001,
          flags: "SYN",
          df: true,
          ttl: 63,
        },
        {
          tsSec: BASE_TS + 3,
          tsUsec: 40000,
          srcMac: ROUTER_WAN_MAC,
          dstMac: FW_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: VIP_IP,
          protocol: "tcp",
          srcPort: SRC_PORT,
          dstPort: 443,
          seq: 1001,
          flags: "SYN",
          df: true,
          ttl: 63,
        },
      ];
      traceSteps.push("DNS: api.example.com -> 203.0.113.20 (정상)");
      traceSteps.push("L2/L3: switch -> nat_router(SNAT 203.0.113.10) 통과");
      traceSteps.push("Firewall: TCP 443 DROP -> SYN 재전송 3회 후 연결 타임아웃");
      break;
    }

    case "break-dns": {
      next = createBaselineState();
      next.status = "BLOCKED";
      next.fault = "break-dns";
      next.httpResponse = "curl: (6) Could not resolve host";
      next.lastAction = actionId;
      next.summary = "DNS 실패: 재귀 DNS가 NXDOMAIN을 반환해 TCP SYN 단계에 진입하지 못함";
      next.hops = [
        {
          hop: 1,
          node: "client",
          srcMac: CLIENT_MAC,
          dstMac: ROUTER_LAN_MAC,
          srcIp: CLIENT_IP,
          dstIp: DNS_IP,
          srcPort: 54120,
          dstPort: 53,
          mtu: 1500,
          flag: "UDP Q",
          action: "DNS 질의",
        },
        {
          hop: 2,
          node: "switch",
          srcMac: CLIENT_MAC,
          dstMac: ROUTER_LAN_MAC,
          srcIp: CLIENT_IP,
          dstIp: DNS_IP,
          srcPort: 54120,
          dstPort: 53,
          mtu: 1500,
          flag: "UDP Q",
          action: "L2 스위칭",
        },
        {
          hop: 3,
          node: "nat_router",
          srcMac: ROUTER_WAN_MAC,
          dstMac: FW_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: DNS_IP,
          srcPort: 54120,
          dstPort: 53,
          mtu: 1500,
          flag: "UDP Q",
          action: "SNAT 전달",
        },
        {
          hop: 4,
          node: "dns_resolver",
          srcMac: FW_MAC,
          dstMac: ROUTER_WAN_MAC,
          srcIp: DNS_IP,
          dstIp: PUBLIC_NAT_IP,
          srcPort: 53,
          dstPort: 54120,
          mtu: 1500,
          flag: "NXDOMAIN",
          action: "해석 실패",
        },
      ];
      next.frames = [
        {
          tsSec: BASE_TS,
          tsUsec: 1000,
          srcMac: CLIENT_MAC,
          dstMac: ROUTER_LAN_MAC,
          srcIp: CLIENT_IP,
          dstIp: DNS_IP,
          protocol: "udp",
          srcPort: 54120,
          dstPort: 53,
          ttl: 64,
          payload: "DNS_Q api.example.com A",
        },
        {
          tsSec: BASE_TS,
          tsUsec: 12000,
          srcMac: ROUTER_LAN_MAC,
          dstMac: CLIENT_MAC,
          srcIp: DNS_IP,
          dstIp: CLIENT_IP,
          protocol: "udp",
          srcPort: 53,
          dstPort: 54120,
          ttl: 58,
          payload: "DNS_RESP NXDOMAIN api.example.com",
        },
      ];
      traceSteps.push("Client: UDP 53으로 api.example.com A 레코드 질의");
      traceSteps.push("DNS Resolver: NXDOMAIN 반환 (존재하지 않는 도메인)");
      traceSteps.push("중단: 목적지 IP 미확정으로 TCP 443 핸드셰이크 미시도");
      break;
    }

    case "mtu-blackhole": {
      next = createBaselineState();
      next.status = "TIMEOUT";
      next.fault = "mtu-blackhole";
      next.httpResponse = "TLS handshake timed out (MTU blackhole)";
      next.lastAction = actionId;
      next.summary = "MTU 블랙홀: SYN/ACK는 통과하나 1500B DF 패킷이 1400B 터널(nat_router)에서 정체됨";
      next.hops = [
        ...baselineHops().slice(0, 2),
        {
          hop: 3,
          node: "nat_router",
          srcMac: ROUTER_WAN_MAC,
          dstMac: FW_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: VIP_IP,
          srcPort: SRC_PORT,
          dstPort: 443,
          mtu: 1400,
          flag: "DF=1 1500B",
          action: "폐기 (ICMP 차단)",
        },
      ];
      next.frames = [
        baselineFrames()[2]!,
        baselineFrames()[3]!,
        {
          tsSec: BASE_TS,
          tsUsec: 34000,
          srcMac: ROUTER_WAN_MAC,
          dstMac: FW_MAC,
          srcIp: PUBLIC_NAT_IP,
          dstIp: VIP_IP,
          protocol: "tcp",
          srcPort: SRC_PORT,
          dstPort: 443,
          seq: 1002,
          ack: 5002,
          flags: "ACK,PSH",
          df: true,
          ttl: 63,
          payload: "TLS1.3_LARGE_RECORD_1500B_DF",
          payloadLength: 1460,
        },
        {
          tsSec: BASE_TS,
          tsUsec: 35000,
          srcMac: FW_MAC,
          dstMac: ROUTER_WAN_MAC,
          srcIp: "203.0.113.1",
          dstIp: PUBLIC_NAT_IP,
          protocol: "icmp",
          srcPort: 0,
          dstPort: 0,
          icmpType: 3,
          icmpCode: 4,
          nextHopMtu: 1400,
          ttl: 64,
          payload: "FRAGMENTATION_NEEDED_MTU_1400_BLOCKED",
        },
      ];
      traceSteps.push("L4: 작은 60B SYN/SYN-ACK는 1400B 터널 MTU 통과");
      traceSteps.push("L3: 1500B DF=1 TLS 레코드가 nat_router 1400B 링크에서 폐기");
      traceSteps.push("PMTUD 실패: ICMP Type 3/Code 4(Fragmentation Needed) 차단 -> 타임아웃");
      break;
    }

    case "nat-snat-trace": {
      next = createBaselineState();
      next.status = "OK";
      next.fault = "nat-snat-trace";
      next.httpResponse = "HTTP/1.1 200 OK";
      next.lastAction = actionId;
      next.summary = "SNAT/DNAT 추적: 192.168.1.10 -> 203.0.113.10 -> 10.10.20.11 변환 확인";
      traceSteps.push("Hop 1->2 (L2): MAC 유지, IP 192.168.1.10 -> 203.0.113.20:443");
      traceSteps.push("Hop 2->3 (SNAT): 출발지 192.168.1.10 -> 203.0.113.10 (conntrack 기록)");
      traceSteps.push("Hop 4->5 (DNAT): 목적지 203.0.113.20:443 -> 10.10.20.11:8080 (200 OK)");
      break;
    }

    default: {
      next = {
        ...state,
        hops: cloneHops(state.hops),
        frames: cloneFrames(state.frames),
      };
      traceSteps.push(`알 수 없는 액션(${actionId}): 현재 패킷 상태를 유지한다.`);
    }
  }

  return { next, traceSteps };
}

function buildHeaderDiff(state: NetworkSimState): EvidenceDiffRow[] {
  if (state.fault === "nat-snat-trace" || state.fault === "none") {
    const base = computeDiff(
      {
        "Hop 2->3 L2 MAC": `${CLIENT_MAC} -> ${ROUTER_LAN_MAC}`,
        "Hop 2->3 출발지 IP (SNAT)": `${CLIENT_IP}:${SRC_PORT}`,
        "Hop 4->5 목적지 IP (DNAT)": `${VIP_IP}:443`,
        "HTTP 응답": "대기",
      },
      {
        "Hop 2->3 L2 MAC": `${ROUTER_WAN_MAC} -> ${FW_MAC}`,
        "Hop 2->3 출발지 IP (SNAT)": `${PUBLIC_NAT_IP}:${SRC_PORT}`,
        "Hop 4->5 목적지 IP (DNAT)": `${APP_IP}:8080`,
        "HTTP 응답": state.httpResponse,
      },
    );
    return base;
  }

  if (state.fault === "drop-fw-443") {
    return computeDiff(
      {
        "출발지 IP (SNAT)": `${CLIENT_IP} -> ${PUBLIC_NAT_IP}`,
        "방화벽 443 정책": "ALLOW TCP/443",
        "TCP 핸드셰이크": "SYN-ACK 수신",
        "HTTP 응답": "HTTP/1.1 200 OK",
      },
      {
        "출발지 IP (SNAT)": `${CLIENT_IP} -> ${PUBLIC_NAT_IP}`,
        "방화벽 443 정책": "DROP TCP/443 (firewall)",
        "TCP 핸드셰이크": "SYN 재전송 후 타임아웃",
        "HTTP 응답": state.httpResponse,
      },
    );
  }

  if (state.fault === "break-dns") {
    return computeDiff(
      {
        "DNS 응답 코드": "NOERROR (203.0.113.20)",
        "TCP 연결 시도": "203.0.113.20:443 SYN",
        "HTTP 응답": "HTTP/1.1 200 OK",
      },
      {
        "DNS 응답 코드": "NXDOMAIN (dns_resolver)",
        "TCP 연결 시도": "미시도 (IP 미확정)",
        "HTTP 응답": state.httpResponse,
      },
    );
  }

  return computeDiff(
    {
      "TCP 핸드셰이크 (60B)": "통과 (ESTABLISHED)",
      "송신 DF 패킷 / 터널 MTU": "1500B / 1500B",
      "ICMP 3/4 (Frag Needed)": "허용 (PMTUD 동작)",
      "HTTP 응답": "HTTP/1.1 200 OK",
    },
    {
      "TCP 핸드셰이크 (60B)": "통과 (ESTABLISHED)",
      "송신 DF 패킷 / 터널 MTU": "1500B / 1400B (초과)",
      "ICMP 3/4 (Frag Needed)": "차단 (블랙홀)",
      "HTTP 응답": state.httpResponse,
    },
  );
}

function formatTerminal(state: NetworkSimState): string {
  const lines: string[] = [];
  lines.push("Hop | Node         | SrcIP:Port -> DstIP:Port                | MTU  | Flag / Action");
  lines.push("----+--------------+-----------------------------------------+------+------------------");
  for (const h of state.hops) {
    const flow = `${h.srcIp}:${h.srcPort} -> ${h.dstIp}:${h.dstPort}`;
    lines.push(
      ` ${h.hop}  | ${h.node.padEnd(12)} | ${flow.padEnd(39)} | ${String(h.mtu).padEnd(4)} | ${h.flag} (${h.action})`,
    );
  }
  lines.push("");

  if (state.fault === "drop-fw-443") {
    lines.push("$ tcpdump -nn 'tcp port 443'");
    lines.push(`IP ${PUBLIC_NAT_IP}.${SRC_PORT} > ${VIP_IP}.443: Flags [S], seq 1001, DROP by firewall`);
    lines.push(`IP ${PUBLIC_NAT_IP}.${SRC_PORT} > ${VIP_IP}.443: Flags [S], seq 1001, retransmit (timeout)`);
    lines.push("$ curl -v --max-time 5 https://api.example.com/health");
    lines.push("curl: (28) Connection timed out after 5001 milliseconds");
  } else if (state.fault === "break-dns") {
    lines.push("$ dig api.example.com");
    lines.push(";; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 41822");
    lines.push("$ curl -v https://api.example.com/health");
    lines.push("curl: (6) Could not resolve host: api.example.com");
  } else if (state.fault === "mtu-blackhole") {
    lines.push("$ tcpdump -nn 'tcp port 443 or icmp'");
    lines.push(`IP ${PUBLIC_NAT_IP}.${SRC_PORT} > ${VIP_IP}.443: Flags [P.], DF, length 1460 (total 1500B)`);
    lines.push(`IP 203.0.113.1 > ${PUBLIC_NAT_IP}: ICMP Frag Needed, next-hop mtu 1400 (DROPPED)`);
    lines.push("$ curl -v https://api.example.com/health");
    lines.push("TLS handshake stalled: 1500B DF packet dropped by 1400B tunnel MTU");
  } else if (state.fault === "nat-snat-trace") {
    lines.push("$ conntrack -L -p tcp --dport 443");
    lines.push(`src=${CLIENT_IP} dst=${VIP_IP} sport=${SRC_PORT} dport=443 -> SNAT ${PUBLIC_NAT_IP} -> DNAT ${APP_IP}:8080`);
    lines.push("$ curl -sS -o /dev/null -w \"%{http_code}\\n\" https://api.example.com/health");
    lines.push("200 (HTTP/1.1 200 OK)");
  } else {
    lines.push("$ curl -sS -i https://api.example.com/health | head -n 2");
    lines.push("HTTP/1.1 200 OK");
    lines.push("server: envoy");
  }

  return lines.join("\n");
}

function buildOverlay(state: NetworkSimState): EvidenceCase {
  switch (state.fault) {
    case "drop-fw-443":
      return {
        id: "net-sim-fw443",
        label: "방화벽 443 차단",
        summary: "TCP 443 SYN이 firewall 홉에서 DROP되어 재전송 후 타임아웃된다.",
        statusStrip: "시뮬레이션: BLOCKED · firewall TCP 443 차단",
        highlightNodes: ["client", "switch", "nat_router"],
        highlightEdges: ["client--switch", "switch--nat_router", "nat_router--firewall"],
        faultNodes: ["firewall"],
        faultBadges: { firewall: "TCP 443 차단" },
        terminal: "",
        nextCheck: "atlas-capture.pcap을 내려받아 Wireshark에서 반복 SYN 프레임을 확인한다.",
      };

    case "break-dns":
      return {
        id: "net-sim-dns",
        label: "DNS 실패",
        summary: "dns_resolver가 NXDOMAIN을 반환해 TCP 연결을 시작하지 못한다.",
        statusStrip: "시뮬레이션: BLOCKED · DNS NXDOMAIN",
        highlightNodes: ["client", "switch", "nat_router"],
        highlightEdges: ["client--switch", "switch--nat_router", "nat_router--dns_resolver"],
        faultNodes: ["dns_resolver"],
        faultBadges: { dns_resolver: "NXDOMAIN" },
        terminal: "",
        nextCheck: "권한 DNS 존 레코드를 확인한 뒤 정상 HTTPS 요청으로 복구를 검증한다.",
      };

    case "mtu-blackhole":
      return {
        id: "net-sim-mtu",
        label: "MTU 블랙홀",
        summary: "SYN/ACK는 통과하나 1500B DF 패킷이 nat_router 1400B 터널에서 멈춘다.",
        statusStrip: "시뮬레이션: TIMEOUT · MTU 1400B 블랙홀",
        highlightNodes: ["client", "switch"],
        highlightEdges: ["client--switch", "switch--nat_router"],
        faultNodes: ["nat_router"],
        faultBadges: { nat_router: "MTU 1400" },
        terminal: "",
        nextCheck: "ping -M do -s 1372 확인 및 TCP MSS Clamping(1360) 적용으로 복구한다.",
      };

    case "nat-snat-trace":
      return {
        id: "net-sim-nat",
        label: "SNAT/DNAT 추적",
        summary: "192.168.1.10 -> 203.0.113.10(SNAT) -> 10.10.20.11:8080(DNAT) 변환이 정상 동작한다.",
        statusStrip: "시뮬레이션: OK · SNAT/DNAT 변환 추적 중",
        highlightNodes: ["client", "switch", "nat_router", "firewall", "l7_proxy", "app_server"],
        highlightEdges: ["client--switch", "switch--nat_router", "nat_router--firewall", "firewall--l7_proxy", "l7_proxy--app_server"],
        faultNodes: [],
        faultBadges: {},
        terminal: "",
        nextCheck: "우측 diff 표에서 홉별 L2 MAC과 L3/L4 SNAT·DNAT 주소 변화를 대조한다.",
      };

    default:
      return {
        id: "net-sim-ok",
        label: "정상 HTTPS",
        summary: "6개 홉을 정상 통과해 HTTP/1.1 200 OK를 반환한다.",
        statusStrip: "시뮬레이션: OK · HTTP/1.1 200 OK",
        highlightNodes: ["client", "switch", "dns_resolver", "nat_router", "firewall", "l7_proxy", "app_server"],
        highlightEdges: ["client--switch", "switch--nat_router", "nat_router--dns_resolver", "nat_router--firewall", "firewall--l7_proxy", "l7_proxy--app_server"],
        faultNodes: [],
        faultBadges: {},
        terminal: "",
        nextCheck: "방화벽 443 차단, DNS 실패, MTU 블랙홀 버튼을 눌러 장애 홉과 PCAP을 비교한다.",
      };
  }
}

function buildResult(next: NetworkSimState, traceSteps: string[]): SimulatorResult<NetworkSimState> {
  return {
    state: next,
    headline: next.summary,
    diff: buildHeaderDiff(next),
    terminal: formatTerminal(next),
    traceSteps,
    overlay: buildOverlay(next),
    download: {
      filename: "atlas-capture.pcap",
      bytes: buildPcapBytes(next.frames),
      mime: "application/vnd.tcpdump.pcap",
    },
  };
}

export const networkPacketSimulator: SimulatorPlugin<NetworkSimState> = {
  id: "network-packet",
  topicId: "network",
  title: "패킷 홉·장애·PCAP 시뮬레이터",
  summary: "Client -> Switch -> NAT Router -> Firewall -> L7 Proxy -> App 홉의 헤더 변화를 추적하고 장애 주입 및 .pcap 다운로드를 제공한다.",
  mapId: "C2-01",

  initial(): SimulatorResult<NetworkSimState> {
    const base = createBaselineState();
    return buildResult(base, [
      "DNS: api.example.com -> 203.0.113.20 (A 레코드)",
      "L2/L3: 192.168.1.10 -> SNAT 203.0.113.10 -> 방화벽 443 ALLOW",
      "L7: L7 프록시 TLS 종료 -> DNAT 10.10.20.11:8080 -> HTTP/1.1 200 OK",
    ]);
  },

  actions(state: NetworkSimState): SimulatorAction[] {
    return [
      { id: "normal", label: "정상 HTTPS 요청 (200 OK)", kind: state.status === "OK" ? "normal" : "repair" },
      { id: "drop-fw-443", label: "방화벽 TCP 443 차단", kind: "fault" },
      { id: "break-dns", label: "DNS 실패 (NXDOMAIN)", kind: "fault" },
      { id: "mtu-blackhole", label: "MTU 블랙홀 (1500B DF)", kind: "fault" },
      { id: "nat-snat-trace", label: "SNAT/DNAT 헤더 추적", kind: "normal" },
      { id: "reset", label: "초기화", kind: "reset" },
    ];
  },

  dispatch(state: NetworkSimState, actionId: string): SimulatorResult<NetworkSimState> {
    const { next, traceSteps } = stepNetworkState(state, actionId);
    return buildResult(next, traceSteps);
  },
};
