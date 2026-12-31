import type { Page } from '@playwright/test';
import { PacketReader, connectPacket, encodeString, packet } from '../../src/core/mqtt';

/** Публічний MQTT-сервер у пам'яті тесту: зберігає останнє повідомлення кожної теми. */
export class Broker {
  readonly retained = new Map<string, Uint8Array>();
  private readonly listeners = new Set<(topic: string, body: Uint8Array) => void>();

  async attach(page: Page): Promise<void> {
    await page.routeWebSocket(/wss:\/\/broker\./, (ws) => {
      const reader = new PacketReader();
      const deliver = (topic: string, body: Uint8Array) =>
        ws.send(Buffer.from(packet(0x30, encodeString(topic), body)));
      ws.onMessage((message) => {
        for (const p of reader.push(new Uint8Array(Buffer.from(message)))) {
          if (p.type === connectPacket('')[0] >> 4) {
            ws.send(Buffer.from([0x20, 2, 0, 0]));
          } else if (p.type === 8) {
            this.listeners.add(deliver);
            this.retained.forEach((body, topic) => deliver(topic, body));
          } else if (p.type === 3) {
            if (p.payload.length) this.retained.set(p.topic, p.payload);
            else this.retained.delete(p.topic);
            this.listeners.forEach((send) => send(p.topic, p.payload));
          }
        }
      });
      ws.onClose(() => this.listeners.delete(deliver));
    });
  }

  /** Усе, що бачить власник сервера. */
  everything(): string {
    return [...this.retained].map(([t, b]) => t + Buffer.from(b).toString('latin1')).join('\n');
  }
}
