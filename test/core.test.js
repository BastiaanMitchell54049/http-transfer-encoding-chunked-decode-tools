import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeChunked, ChunkedDecodeError } from '../src/index.js';

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

function assertBytes(actual, expected) {
  assert.equal(actual instanceof Uint8Array, true);
  assert.deepEqual(Array.from(actual), Array.from(expected));
}

test('decodes a single chunk', () => {
  assertBytes(decodeChunked(enc('5\r\nhello\r\n0\r\n\r\n')), enc('hello'));
});

test('decodes multiple chunks', () => {
  assertBytes(decodeChunked(enc('5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n')), enc('hello world'));
});

test('decodes empty body', () => {
  assertBytes(decodeChunked(enc('0\r\n\r\n')), new Uint8Array(0));
});

test('accepts bare LF line endings', () => {
  assertBytes(decodeChunked(enc('5\nhello\n0\n\n')), enc('hello'));
});

test('accepts a chunk whose data is followed by bare LF', () => {
  assertBytes(decodeChunked(enc('3\r\nabc\n0\r\n\r\n')), enc('abc'));
});

test('ignores chunk extensions', () => {
  assertBytes(decodeChunked(enc('5;foo=bar\r\nhello\r\n0\r\n\r\n')), enc('hello'));
});

test('ignores trailer headers after the final chunk', () => {
  assertBytes(decodeChunked(enc('5\r\nhello\r\n0\r\nX-Trailer: value\r\n\r\n')), enc('hello'));
});

test('preserves arbitrary binary bytes including NUL', () => {
  const body = new Uint8Array([0x00, 0xff, 0x0a, 0x0d, 0x80]);
  const framed = new Uint8Array([
    0x35, 0x0d, 0x0a,
    ...body,
    0x0d, 0x0a,
    0x30, 0x0d, 0x0a, 0x0d, 0x0a,
  ]);
  assertBytes(decodeChunked(framed), body);
});

test('accepts uppercase and lowercase hex sizes', () => {
  assertBytes(decodeChunked(enc('A\r\n0123456789\r\n0\r\n\r\n')), enc('0123456789'));
  assertBytes(decodeChunked(enc('a\r\n0123456789\r\n0\r\n\r\n')), enc('0123456789'));
});

test('rejects a chunk size line without a terminator', () => {
  assert.throws(() => decodeChunked(enc('5')), ChunkedDecodeError);
});

test('rejects a non-hex chunk size', () => {
  assert.throws(() => decodeChunked(enc('5z\r\nhello\r\n0\r\n\r\n')), ChunkedDecodeError);
});

test('rejects a chunk whose declared size exceeds the input', () => {
  assert.throws(() => decodeChunked(enc('5\r\nhi\r\n0\r\n\r\n')), ChunkedDecodeError);
});

test('rejects a chunk missing its trailing delimiter', () => {
  assert.throws(() => decodeChunked(enc('5\r\nhello')), ChunkedDecodeError);
});

test('rejects a malformed delimiter after chunk data', () => {
  assert.throws(() => decodeChunked(enc('5\r\nhelloXX0\r\n\r\n')), ChunkedDecodeError);
});

test('rejects a missing final chunk', () => {
  assert.throws(() => decodeChunked(enc('5\r\nhello\r\n')), ChunkedDecodeError);
});

test('rejects a non-Uint8Array input', () => {
  assert.throws(() => decodeChunked('5\r\nhello\r\n0\r\n\r\n'), TypeError);
});

test('exposes the byte offset of the failure', () => {
  try {
    decodeChunked(enc('5z\r\nhello\r\n0\r\n\r\n'));
    assert.fail('expected an error');
  } catch (err) {
    assert.equal(err instanceof ChunkedDecodeError, true);
    assert.equal(err.offset, 1);
  }
});

test('round-trips a large body split across chunks', () => {
  const part = 'abcdefghij';
  let framed = '';
  for (let i = 0; i < 100; i++) {
    framed += 'a\r\n' + part + '\r\n';
  }
  framed += '0\r\n\r\n';
  const out = decodeChunked(enc(framed));
  assert.equal(out.length, 1000);
  assert.equal(dec(out), part.repeat(100));
});
