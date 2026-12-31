import { describe, expect, it } from 'vitest';
import { fastQuery, matchReply, parseFrames } from '../src/core/isotp';

describe('parseFrames', () => {
  it('читає однокадрову відповідь і відкидає заповнення', () => {
    expect(parseFrames('7E8 03 41 05 82 00 00 00 00\r\r')).toEqual([{ id: '7E8', b: [0x41, 0x05, 0x82] }]);
  });

  it('збирає багатокадрову відповідь (VIN)', () => {
    const text = '7E8101449020157304C\r7E82150453845543133\r7E82247313233343536';
    const [reply] = parseFrames(text);
    expect(reply.b).toHaveLength(0x14);
    expect(String.fromCharCode(...reply.b.slice(3))).toBe('W0LPE8ET13G123456');
  });

  it('не змішує відповіді двох блоків, що говорять одночасно', () => {
    const text = '7E81008490A01020304\r7E91008490A11121314\r7E8210506\r7E9211516';
    expect(parseFrames(text).map((r) => [r.id, r.b[2]])).toEqual([
      ['7E8', 0x01],
      ['7E9', 0x11],
    ]);
  });

  it.each(['NO DATA', 'SEARCHING...', 'CAN ERROR', '?', '', '7E8', '7E803410'])(
    'ігнорує службовий текст %j',
    (t) => {
      expect(parseFrames(t)).toEqual([]);
    },
  );

  it('не видає неповну багатокадрову відповідь за справжню', () => {
    expect(parseFrames('7E8101449020157304C')).toEqual([]);
  });

  it('розуміє 29-бітні адреси', () => {
    expect(parseFrames('18DAF1100341057B', '7')).toEqual([{ id: '18DAF110', b: [0x41, 0x05, 0x7b] }]);
  });
});

describe('matchReply', () => {
  it('повертає лише байти даних', () => {
    expect(matchReply('010C', parseFrames('7E804410C0D20'))).toEqual([0x0d, 0x20]);
    expect(matchReply('22336A', parseFrames('7E80462336A40'))).toEqual([0x40]);
  });
  it('не приймає відповідь на інший запит', () => {
    expect(matchReply('010C', parseFrames('7E803410582'))).toBeNull();
    expect(matchReply('22336A', parseFrames('7E8037F2231'))).toBeNull();
  });
});

it('fastQuery прискорює звичайні запити, але чекає всі маски підтримки', () => {
  expect(fastQuery('010C')).toBe('010C1');
  expect(fastQuery('0100')).toBe('0100');
  expect(fastQuery('0120')).toBe('0120');
  expect(fastQuery('22336A')).toBe('22336A');
});
