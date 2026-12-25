import { strFromU8, unzipSync } from 'fflate';
import { expect, test } from 'vitest';
import { openXmind, saveXmind } from '../src/index.ts';
import { buildXmind, fixture } from './helpers.ts';

const contentOf = (bytes: Uint8Array) => JSON.parse(strFromU8(unzipSync(bytes)['content.json']!));

test.each(['xmind-2026', 'xmind-zen'])('%s survives open and save', name => {
  const before = fixture(name);
  const after = saveXmind(openXmind(before));
  expect(contentOf(after)).toEqual(contentOf(before));
  expect(openXmind(after).entries).toEqual(openXmind(before).entries);
});

test('keeps fields and files it does not know', () => {
  const sheets = [{ rootTopic: { title: 'r', children: null, futureField: { a: [1, null] } }, other: 7 }];
  const after = saveXmind(openXmind(buildXmind(sheets, { 'future/data.bin': new Uint8Array([9, 8]) })));
  expect(contentOf(after)).toEqual(sheets);
  expect(unzipSync(after)['future/data.bin']).toEqual(new Uint8Array([9, 8]));
});

test('saving twice gives identical bytes', () => {
  const wb = openXmind(fixture('xmind-2026'));
  expect(saveXmind(wb)).toEqual(saveXmind(wb));
});

test('saves after the time zone was set to one further west', () => {
  const { TZ } = process.env;
  try {
    const bytes = ['Asia/Tokyo', 'Pacific/Pago_Pago'].map(zone => {
      process.env.TZ = zone;
      return saveXmind({ sheets: [{ rootTopic: { title: 'x' } }], entries: {} });
    });
    expect(bytes[1]).toEqual(bytes[0]);
  } finally {
    if (TZ === undefined) delete process.env.TZ;
    else process.env.TZ = TZ;
  }
});
