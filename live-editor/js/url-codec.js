/**
 * URL `#v1=` Share Codec (deflate-raw + base64url with strict size limits).
 */

export const MAX_HASH_ENCODED_BYTES = 128 * 1024;
export const MAX_HASH_DECOMPRESSED_BYTES = 512 * 1024;

export function uint8ToBase64Url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToUint8(b64url) {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function deflateRawBase64Url(text) {
  const input = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const [buf] = await Promise.all([
      new Response(cs.readable).arrayBuffer(),
      writer.write(input).then(() => writer.close()),
    ]);
    const compressed = new Uint8Array(buf);
    return { encoded: uint8ToBase64Url(compressed), compressedBytes: compressed.length, codec: 'deflate-raw' };
  }
  return { encoded: uint8ToBase64Url(input), compressedBytes: input.length, codec: 'raw' };
}

export async function inflateRawBase64Url(encoded) {
  if (typeof encoded !== 'string') {
    throw new Error('Shared URL payload must be a string');
  }
  if (encoded.length > MAX_HASH_ENCODED_BYTES) {
    throw new Error(
      `Shared URL payload exceeds maximum encoded size (${MAX_HASH_ENCODED_BYTES} bytes)`
    );
  }
  const bytes = base64UrlToUint8(encoded);
  if (bytes.byteLength > MAX_HASH_ENCODED_BYTES) {
    throw new Error(
      `Shared URL payload exceeds maximum encoded size (${MAX_HASH_ENCODED_BYTES} bytes)`
    );
  }
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();
    let abortedForSize = false;
    let writeError = null;

    const writePromise = writer
      .write(bytes)
      .then(() => writer.close())
      .catch((err) => {
        if (!abortedForSize) {
          writeError = err;
        }
      });

    const chunks = [];
    let totalBytes = 0;
    let readError = null;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_HASH_DECOMPRESSED_BYTES) {
            abortedForSize = true;
            await Promise.allSettled([
              reader.cancel('decompressed size limit exceeded'),
              writer.abort('decompressed size limit exceeded'),
            ]);
            throw new Error(
              `Shared URL payload exceeds maximum decompressed size (${MAX_HASH_DECOMPRESSED_BYTES} bytes)`
            );
          }
          chunks.push(value);
        }
      }
    } catch (err) {
      readError = err;
    } finally {
      await writePromise;
    }

    if (abortedForSize) {
      throw readError || new Error(
        `Shared URL payload exceeds maximum decompressed size (${MAX_HASH_DECOMPRESSED_BYTES} bytes)`
      );
    }

    if (!readError && !writeError) {
      const plain = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        plain.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return new TextDecoder().decode(plain);
    }
    // Fall back to strict UTF-8 decoding only when input was uncompressed raw text.
  }
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(decoded)) {
    throw new Error('Shared URL payload is corrupted or contains non-text binary bytes');
  }
  return decoded;
}
