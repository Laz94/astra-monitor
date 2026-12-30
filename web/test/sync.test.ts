import { describe, expect, it } from 'vitest';
import { cipherOf, isBackup, open, openBackup, seal, sealBackup, topicOf } from '../src/core/crypto';
import { mergeByTime } from '../src/core/merge';
import { PacketReader, PacketType, encodeLength, publishPacket } from '../src/core/mqtt';

const KEY = '00112233445566778899aabbccddeeff';

describe('MQTT', () => {
  it.each([
    [0, [0]],
    [127, [127]],
    [128, [0x80, 1]],
    [16384, [0x80, 0x80, 1]],
  ])('довжина %i', (n, bytes) => expect(encodeLength(n)).toEqual(bytes));

  it('збирає пакети, розрізані як завгодно', () => {
    const payload = new Uint8Array(400).map((_, i) => i);
    const stream = [
      ...publishPacket('astra/x/one', payload),
      0x20,
      2,
      0,
      0,
      ...publishPacket('astra/x/two', payload),
    ];
    for (const size of [1, 7, 300, stream.length]) {
      const reader = new PacketReader();
      const got = [];
      for (let i = 0; i < stream.length; i += size)
        got.push(...reader.push(new Uint8Array(stream.slice(i, i + size))));
      expect(got.map((p) => p.type)).toEqual([PacketType.Publish, PacketType.Connack, PacketType.Publish]);
      expect(got[2].topic).toBe('astra/x/two');
      expect(got[2].payload).toEqual(payload);
    }
  });
});

describe('шифрування', () => {
  it('туди й назад, щоразу з новим вектором', async () => {
    const key = await cipherOf(KEY);
    const [a, b] = [await seal(key, { km: 1 }), await seal(key, { km: 1 })];
    expect(await open(key, a)).toEqual({ km: 1 });
    expect(a).not.toEqual(b);
  });

  it('у шифротексті немає відкритих даних', async () => {
    const sealed = await seal(await cipherOf(KEY), { vin: 'TESTVIN1234567890' });
    expect(new TextDecoder('latin1').decode(sealed)).not.toContain('TESTVIN');
  });

  it('чужий ключ і змінений байт відхиляються', async () => {
    const sealed = await seal(await cipherOf(KEY), { km: 1 });
    await expect(open(await cipherOf(KEY.replace('0', '1')), sealed)).rejects.toThrow();
    sealed[20] ^= 1;
    await expect(open(await cipherOf(KEY), sealed)).rejects.toThrow();
  });

  it('тема та сама, що й в Android-оболонці, і не містить ключа', async () => {
    const topic = await topicOf(KEY);
    // те саме значення перевіряє MqttTest.java
    expect(topic).toBe('astra/7ff6de64dab8c84cf9c1e05456672ce0/');
    expect(topic).not.toContain(KEY.slice(0, 8));
  });
});

describe('резервна копія', () => {
  it('відкривається лише своїм паролем', async () => {
    const file = await sealBackup('пароль 123', { garage: { n: 1 } });
    expect(isBackup(file)).toBe(true);
    expect(await openBackup('пароль 123', file)).toEqual({ garage: { n: 1 } });
    await expect(openBackup('пароль 124', file)).rejects.toThrow('Неправильний пароль');
    await expect(openBackup('x', '{"a":1}')).rejects.toThrow('не резервна копія');
  });
});

describe('злиття записів', () => {
  it('лишає довшу поїздку й новіші записи', () => {
    const merged = mergeByTime(
      [{ t: 5, e: 10, km: 3 }],
      [
        { t: 5, e: 20, km: 7 },
        { t: 9, km: 1 },
      ],
      0,
      100,
    );
    expect(merged.map((x) => x.km)).toEqual([7, 1]);
  });
  it('порядок злиття не впливає на результат', () => {
    const [a, b] = [
      [{ t: 1 }, { t: 3 }],
      [{ t: 2 }, { t: 3 }],
    ];
    expect(mergeByTime(a, b, 0, 9)).toEqual(mergeByTime(b, a, 0, 9));
  });
  it('очищене не повертається, найстаріше витісняється', () => {
    expect(mergeByTime([{ t: 1 }, { t: 2 }, { t: 3 }, { t: 4 }], undefined, 1, 2)).toEqual([
      { t: 3 },
      { t: 4 },
    ]);
  });
});
