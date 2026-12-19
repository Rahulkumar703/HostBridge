/**
 * Hermes has TextEncoder but may lack TextDecoder, which the shared chat code uses (ADR-0015).
 * This minimal UTF-8 decoder is installed only when none exists. `fatal: true` throws on bad bytes.
 */
export function decodeUtf8(bytes: Uint8Array, fatal: boolean): string {
  let out = '';
  let i = 0;
  const bad = (): string => {
    if (fatal) throw new TypeError('Invalid UTF-8');
    return '\uFFFD';
  };
  while (i < bytes.length) {
    const b = bytes[i] as number;
    let need = 0;
    let cp = 0;
    let min = 0;
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
      continue;
    } else if (b >= 0xc2 && b <= 0xdf) {
      need = 1;
      cp = b & 0x1f;
      min = 0x80;
    } else if (b >= 0xe0 && b <= 0xef) {
      need = 2;
      cp = b & 0x0f;
      min = 0x800;
    } else if (b >= 0xf0 && b <= 0xf4) {
      need = 3;
      cp = b & 0x07;
      min = 0x10000;
    } else {
      out += bad();
      i += 1;
      continue;
    }
    let ok = true;
    let j = 1;
    for (; j <= need; j++) {
      const c = bytes[i + j];
      if (c === undefined || (c & 0xc0) !== 0x80) {
        ok = false;
        break;
      }
      cp = (cp << 6) | (c & 0x3f);
    }
    if (!ok || cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += bad();
      i += Math.max(1, j);
      continue;
    }
    out += String.fromCodePoint(cp);
    i += need + 1;
  }
  return out;
}

export function installPolyfills(): void {
  const g = globalThis as { TextDecoder?: unknown };
  if (typeof g.TextDecoder === 'function') return;
  g.TextDecoder = class {
    private fatal: boolean;
    constructor(_label?: string, options?: { fatal?: boolean }) {
      this.fatal = options?.fatal === true;
    }
    decode(input?: Uint8Array | ArrayBuffer): string {
      if (!input) return '';
      return decodeUtf8(input instanceof Uint8Array ? input : new Uint8Array(input), this.fatal);
    }
  };
}
