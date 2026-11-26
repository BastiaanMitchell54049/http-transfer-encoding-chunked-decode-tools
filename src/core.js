export class ChunkedDecodeError extends Error {
  constructor(message, offset) {
    super(message);
    this.name = 'ChunkedDecodeError';
    this.offset = offset;
  }
}

function isHexDigit(c) {
  return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);
}

function hexValue(c) {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return -1;
}

function parseHexSize(bytes, start, end) {
  let value = 0;
  for (let i = start; i < end; i++) {
    const d = hexValue(bytes[i]);
    if (d < 0) {
      throw new ChunkedDecodeError('invalid hex digit in chunk size', i);
    }
    value = value * 16 + d;
    if (value > Number.MAX_SAFE_INTEGER) {
      throw new ChunkedDecodeError('chunk size exceeds safe integer range', i);
    }
  }
  return value;
}

function findLF(bytes, from) {
  for (let i = from; i < bytes.length; i++) {
    if (bytes[i] === 0x0a) return i;
  }
  return -1;
}

/**
 * Decode a single HTTP/1.1 chunked transfer-encoded body into its underlying
 * content bytes.
 *
 * The input is expected to contain exactly one chunked body. The optional
 * trailer section is parsed and discarded: the function returns only the
 * concatenated chunk data. A trailing CRLF after the final chunk is allowed.
 *
 * This is deliberately a pure byte-to-byte function. It does not perform any
 * character encoding interpretation, because chunked framing is defined on
 * octets, not on text.
 *
 * @param {Uint8Array} input raw chunked transfer-encoded bytes
 * @returns {Uint8Array} decoded content bytes
 * @throws {ChunkedDecodeError} on malformed framing
 */
export function decodeChunked(input) {
  if (!(input instanceof Uint8Array)) {
    throw new TypeError('decodeChunked expects a Uint8Array');
  }

  const bytes = input;
  const chunks = [];
  let pos = 0;
  let total = 0;

  for (;;) {
    const lineEnd = findLF(bytes, pos);
    if (lineEnd === -1) {
      throw new ChunkedDecodeError('unterminated chunk size line', pos);
    }

    let lineStop = lineEnd;
    if (lineStop > pos && bytes[lineStop - 1] === 0x0d) {
      lineStop -= 1;
    }

    let sizeStart = pos;
    while (sizeStart < lineStop && (bytes[sizeStart] === 0x20 || bytes[sizeStart] === 0x09)) {
      sizeStart += 1;
    }
    let sizeEnd = lineStop;
    while (sizeEnd > sizeStart && (bytes[sizeEnd - 1] === 0x20 || bytes[sizeEnd - 1] === 0x09)) {
      sizeEnd -= 1;
    }

    let size = 0;
    let hasDigit = false;
    for (let i = sizeStart; i < sizeEnd; i++) {
      const c = bytes[i];
      if (c === 0x3b) {
        break;
      }
      if (!isHexDigit(c)) {
        throw new ChunkedDecodeError('invalid character in chunk size', i);
      }
      hasDigit = true;
      size = size * 16 + hexValue(c);
      if (size > Number.MAX_SAFE_INTEGER) {
        throw new ChunkedDecodeError('chunk size exceeds safe integer range', i);
      }
    }

    if (!hasDigit) {
      throw new ChunkedDecodeError('missing chunk size', pos);
    }

    pos = lineEnd + 1;

    if (size === 0) {
      break;
    }

    if (pos + size > bytes.length) {
      throw new ChunkedDecodeError('chunk data extends past end of input', pos);
    }

    const chunk = bytes.subarray(pos, pos + size);
    chunks.push(chunk);
    total += size;
    pos += size;

    if (pos >= bytes.length) {
      throw new ChunkedDecodeError('missing CRLF after chunk data', pos);
    }
    if (bytes[pos] === 0x0d) {
      pos += 1;
      if (pos >= bytes.length || bytes[pos] !== 0x0a) {
        throw new ChunkedDecodeError('expected LF after CR in chunk delimiter', pos);
      }
      pos += 1;
    } else if (bytes[pos] === 0x0a) {
      pos += 1;
    } else {
      throw new ChunkedDecodeError('expected CRLF after chunk data', pos);
    }
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
