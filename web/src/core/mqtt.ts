import { concat, decoder, encoder } from './bytes';

/**
 * Мінімальний MQTT 3.1.1 поверх WebSocket: підключення, підписка, публікація.
 * Сервери публічні, тому через них іде лише шифротекст (див. crypto.ts).
 */
export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

export const PacketType = { Connack: 2, Publish: 3 } as const;

export function encodeLength(n: number): number[] {
  const out: number[] = [];
  do {
    const digit = n % 128;
    n = Math.floor(n / 128);
    out.push(n ? digit | 128 : digit);
  } while (n);
  return out;
}

export function encodeString(t: string): number[] {
  const b = encoder.encode(t);
  return [b.length >> 8, b.length & 255, ...b];
}

export function packet(head: number, ...parts: ArrayLike<number>[]): Uint8Array<ArrayBuffer> {
  const body = concat(...parts);
  return concat([head], encodeLength(body.length), body);
}

const KEEP_ALIVE = 60;
export const connectPacket = (client: string) =>
  packet(0x10, encodeString('MQTT'), [4, 2, 0, KEEP_ALIVE], encodeString(client));
export const subscribePacket = (topic: string) => packet(0x82, [0, 1], encodeString(topic), [0]);
/** Публікація з retain: сервер тримає останню, тож інший телефон отримає її пізніше. */
export const publishPacket = (topic: string, payload: Uint8Array) =>
  packet(0x31, encodeString(topic), payload);
export const pingPacket = () => new Uint8Array([0xc0, 0]);

export interface Packet {
  type: number;
  /** Код відповіді для Connack */
  code: number;
  topic: string;
  payload: Uint8Array<ArrayBuffer>;
}

/** Збирає пакети з потоку: межі повідомлень WebSocket не збігаються з межами MQTT. */
export class PacketReader {
  private buffer = new Uint8Array(0);

  push(chunk: Uint8Array): Packet[] {
    this.buffer = concat(this.buffer, chunk);
    const out: Packet[] = [];
    for (;;) {
      const frame = this.next();
      if (!frame) return out;
      out.push(frame);
    }
  }

  private next(): Packet | null {
    const b = this.buffer;
    let length = 0;
    let at = 1;
    let factor = 1;
    while (at < b.length && b[at] & 128) {
      length += (b[at++] & 127) * factor;
      factor *= 128;
    }
    if (at >= b.length) return null;
    length += b[at++] * factor;
    if (b.length < at + length) return null;
    const head = b[0];
    const body = b.slice(at, at + length);
    this.buffer = b.slice(at + length);
    const type = head >> 4;
    if (type !== PacketType.Publish) {
      return { type, code: body[1] ?? 0, topic: '', payload: new Uint8Array(0) };
    }
    const topicEnd = 2 + body[0] * 256 + body[1];
    const qos = head & 6;
    return {
      type,
      code: 0,
      topic: decoder.decode(body.slice(2, topicEnd)),
      payload: body.slice(topicEnd + (qos ? 2 : 0)),
    };
  }
}
