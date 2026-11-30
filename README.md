# http-transfer-encoding-chunked-decode-tools

Decodes HTTP/1.1 `Transfer-Encoding: chunked` body data into the underlying content bytes.

```js
import { decodeChunked } from './src/index.js';

const framed = new TextEncoder().encode('5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n');
const content = decodeChunked(framed);
console.log(new TextDecoder().decode(content)); // "hello world"
```

## Why this exists

Chunked framing is simple on paper and fiddly in practice: chunk extensions, bare-LF
line endings, trailers, and binary payloads that contain `\r` and `\n` all show up in
real traffic. This library does one job — turn a framed body into content bytes — and
does not attempt to interpret the result as text. The trade-off is that it is a pure
byte-to-byte function with no streaming state: you hand it a complete chunked body and
get back a `Uint8Array`. That keeps the API small and the failure modes explicit.

## API

- `decodeChunked(input: Uint8Array): Uint8Array` — decodes a complete chunked body.
- `ChunkedDecodeError` — thrown on malformed framing; carries an `offset` property
  pointing at the byte where parsing failed.

## Edge cases and decisions

The parser accepts both `CRLF` and bare `LF` as line terminators, because real
servers and proxies emit both. Chunk extensions (`;name=value`) are ignored, and the
optional trailer section after the final `0` chunk is parsed and discarded — the
return value is only the concatenated chunk data. The input must contain exactly one
chunked body; trailing bytes after the terminating `0\r\n\r\n` are not consumed and
are not an error, but they are also not returned.

A common surprise: the final chunk is `0\r\n` followed by an empty line. If your
input ends after the `0\r\n` with no blank line and no trailers, the parser still
accepts it, because the zero-size chunk is self-terminating for our purposes. If you
need to enforce the full terminator sequence, check the returned length and the
original input separately.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

