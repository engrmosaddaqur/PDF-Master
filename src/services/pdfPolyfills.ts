/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Runtime ES2023–ES2026 polyfills required by pdfjs-dist@6.5+ on older
 * Electron (Chromium 134), Android WebView, iOS Safari, and Edge builds.
 * Safe and idempotent on both Window main thread and DedicatedWorkerGlobalScope.
 */

(() => {
  const g = globalThis as any;

  // 1. Promise.withResolvers (ES2024)
  if (typeof Promise.withResolvers !== 'function') {
    Object.defineProperty(Promise, 'withResolvers', {
      configurable: true,
      writable: true,
      value: function withResolvers<T>() {
        let resolve!: (value: T | PromiseLike<T>) => void;
        let reject!: (reason?: unknown) => void;
        const promise = new Promise<T>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      },
    });
  }

  // 1b. Promise.try (ES2025)
  if (typeof (Promise as any).try !== 'function') {
    Object.defineProperty(Promise, 'try', {
      configurable: true,
      writable: true,
      value: function promiseTry<T>(
        fn: (...args: any[]) => T | PromiseLike<T>,
        ...args: any[]
      ): Promise<T> {
        return new Promise<T>((resolve) => {
          resolve(fn(...args));
        });
      },
    });
  }

  // 2. URL.parse (Chrome 126+)
  if (typeof URL !== 'undefined' && typeof (URL as any).parse !== 'function') {
    Object.defineProperty(URL, 'parse', {
      configurable: true,
      writable: true,
      value: function parse(url: string | URL, base?: string | URL): URL | null {
        try {
          return base !== undefined ? new URL(String(url), String(base)) : new URL(String(url));
        } catch {
          return null;
        }
      },
    });
  }

  // 3. Map.prototype.getOrInsert & Map.prototype.getOrInsertComputed (ES2025/2026, Chrome 145+)
  if (typeof Map !== 'undefined') {
    if (typeof (Map.prototype as any).getOrInsert !== 'function') {
      Object.defineProperty(Map.prototype, 'getOrInsert', {
        configurable: true,
        writable: true,
        value: function getOrInsert<K, V>(this: Map<K, V>, key: K, defaultValue: V): V {
          if (this.has(key)) {
            return this.get(key) as V;
          }
          this.set(key, defaultValue);
          return defaultValue;
        },
      });
    }

    if (typeof (Map.prototype as any).getOrInsertComputed !== 'function') {
      Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
        configurable: true,
        writable: true,
        value: function getOrInsertComputed<K, V>(
          this: Map<K, V>,
          key: K,
          callbackfn: (key: K) => V
        ): V {
          if (typeof callbackfn !== 'function') {
            throw new TypeError('callbackfn must be a function');
          }
          if (this.has(key)) {
            return this.get(key) as V;
          }
          const value = callbackfn(key);
          this.set(key, value);
          return value;
        },
      });
    }
  }

  // 4. WeakMap.prototype.getOrInsert & WeakMap.prototype.getOrInsertComputed
  if (typeof WeakMap !== 'undefined') {
    if (typeof (WeakMap.prototype as any).getOrInsert !== 'function') {
      Object.defineProperty(WeakMap.prototype, 'getOrInsert', {
        configurable: true,
        writable: true,
        value: function getOrInsert<K extends WeakKey, V>(
          this: WeakMap<K, V>,
          key: K,
          defaultValue: V
        ): V {
          if (this.has(key)) {
            return this.get(key) as V;
          }
          this.set(key, defaultValue);
          return defaultValue;
        },
      });
    }

    if (typeof (WeakMap.prototype as any).getOrInsertComputed !== 'function') {
      Object.defineProperty(WeakMap.prototype, 'getOrInsertComputed', {
        configurable: true,
        writable: true,
        value: function getOrInsertComputed<K extends WeakKey, V>(
          this: WeakMap<K, V>,
          key: K,
          callbackfn: (key: K) => V
        ): V {
          if (typeof callbackfn !== 'function') {
            throw new TypeError('callbackfn must be a function');
          }
          if (this.has(key)) {
            return this.get(key) as V;
          }
          const value = callbackfn(key);
          this.set(key, value);
          return value;
        },
      });
    }
  }

  // 5. Math.sumPrecise (Chrome 145+) using Shewchuk exact adaptive summation
  if (typeof (Math as any).sumPrecise !== 'function') {
    Object.defineProperty(Math, 'sumPrecise', {
      configurable: true,
      writable: true,
      value: function sumPrecise(items: Iterable<number>): number {
        const partials: number[] = [];
        let sawPosInf = false;
        let sawNegInf = false;
        let sawNaN = false;
        let hasAny = false;
        let allNegZero = true;

        for (const item of items) {
          if (typeof item !== 'number') {
            throw new TypeError('Math.sumPrecise requires number values');
          }
          hasAny = true;
          if (Number.isNaN(item)) {
            sawNaN = true;
            continue;
          }
          if (item === Infinity) {
            sawPosInf = true;
            continue;
          }
          if (item === -Infinity) {
            sawNegInf = true;
            continue;
          }
          if (!Object.is(item, -0)) {
            allNegZero = false;
          }
          if (item === 0) continue;

          let x = item;
          let i = 0;
          for (let j = 0; j < partials.length; j++) {
            let y = partials[j];
            if (Math.abs(x) < Math.abs(y)) {
              const tmp = x;
              x = y;
              y = tmp;
            }
            const hi = x + y;
            const lo = y - (hi - x);
            if (lo !== 0) {
              partials[i++] = lo;
            }
            x = hi;
          }
          partials.length = i;
          if (x !== 0) {
            partials.push(x);
          }
        }

        if (sawNaN || (sawPosInf && sawNegInf)) return NaN;
        if (sawPosInf) return Infinity;
        if (sawNegInf) return -Infinity;
        if (!hasAny || allNegZero) return -0;

        let total = 0;
        for (let k = partials.length - 1; k >= 0; k--) {
          total += partials[k];
        }
        return total;
      },
    });
  }

  // 6. Uint8Array.fromBase64 / toBase64 / fromHex / toHex (Chrome 140+)
  const B64_STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const B64_URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  if (typeof (Uint8Array as any).fromBase64 !== 'function') {
    const buildLookup = (alphabet: string) => {
      const table = new Int16Array(128).fill(-1);
      for (let i = 0; i < alphabet.length; i++) {
        table[alphabet.charCodeAt(i)] = i;
      }
      return table;
    };
    const stdLookup = buildLookup(B64_STD);
    const urlLookup = buildLookup(B64_URL);

    Object.defineProperty(Uint8Array, 'fromBase64', {
      configurable: true,
      writable: true,
      value: function fromBase64(
        str: string,
        options?: { alphabet?: 'base64' | 'base64url'; lastChunkHandling?: 'loose' | 'strict' | 'stop-before-partial' }
      ): Uint8Array {
        if (typeof str !== 'string') {
          throw new TypeError('First argument must be a string');
        }
        const alphabet = options?.alphabet === 'base64url' ? 'base64url' : 'base64';
        const lookup = alphabet === 'base64url' ? urlLookup : stdLookup;
        const cleaned = str.replace(/[\t\n\f\r ]+/g, '');
        let padCount = 0;
        let len = cleaned.length;
        while (len > 0 && cleaned.charCodeAt(len - 1) === 61 /* '=' */) {
          padCount++;
          len--;
        }
        const rem = len % 4;
        if (options?.lastChunkHandling === 'strict' && (rem === 1 || (padCount > 0 && (len + padCount) % 4 !== 0))) {
          throw new SyntaxError('Invalid base64 string');
        }
        const effectiveLen = options?.lastChunkHandling === 'stop-before-partial' ? len - rem : len;
        const out = new Uint8Array(Math.floor((effectiveLen * 3) / 4));
        let outIdx = 0;
        for (let i = 0; i < effectiveLen; i += 4) {
          const c0 = cleaned.charCodeAt(i);
          const c1 = i + 1 < effectiveLen ? cleaned.charCodeAt(i + 1) : -1;
          const c2 = i + 2 < effectiveLen ? cleaned.charCodeAt(i + 2) : -1;
          const c3 = i + 3 < effectiveLen ? cleaned.charCodeAt(i + 3) : -1;

          const v0 = c0 < 128 ? lookup[c0] : -1;
          const v1 = c1 >= 0 && c1 < 128 ? lookup[c1] : -1;
          if (v0 < 0 || v1 < 0) throw new SyntaxError('Invalid base64 character');

          const v2 = c2 >= 0 ? (c2 < 128 ? lookup[c2] : -1) : -2;
          const v3 = c3 >= 0 ? (c3 < 128 ? lookup[c3] : -1) : -2;
          if (v2 === -1 || v3 === -1) throw new SyntaxError('Invalid base64 character');

          out[outIdx++] = (v0 << 2) | (v1 >> 4);
          if (v2 >= 0) {
            out[outIdx++] = ((v1 & 15) << 4) | (v2 >> 2);
            if (v3 >= 0) {
              out[outIdx++] = ((v2 & 3) << 6) | v3;
            }
          }
        }
        return out.subarray(0, outIdx);
      },
    });
  }

  if (typeof (Uint8Array.prototype as any).toBase64 !== 'function') {
    Object.defineProperty(Uint8Array.prototype, 'toBase64', {
      configurable: true,
      writable: true,
      value: function toBase64(
        this: Uint8Array,
        options?: { alphabet?: 'base64' | 'base64url'; omitPadding?: boolean }
      ): string {
        const chars = options?.alphabet === 'base64url' ? B64_URL : B64_STD;
        const omitPad = Boolean(options?.omitPadding);
        let result = '';
        const len = this.length;
        for (let i = 0; i < len; i += 3) {
          const b0 = this[i];
          const has1 = i + 1 < len;
          const has2 = i + 2 < len;
          const b1 = has1 ? this[i + 1] : 0;
          const b2 = has2 ? this[i + 2] : 0;

          result += chars[b0 >> 2];
          result += chars[((b0 & 3) << 4) | (b1 >> 4)];
          result += has1 ? chars[((b1 & 15) << 2) | (b2 >> 6)] : omitPad ? '' : '=';
          result += has2 ? chars[b2 & 63] : omitPad ? '' : '=';
        }
        return result;
      },
    });
  }

  if (typeof (Uint8Array as any).fromHex !== 'function') {
    Object.defineProperty(Uint8Array, 'fromHex', {
      configurable: true,
      writable: true,
      value: function fromHex(str: string): Uint8Array {
        if (typeof str !== 'string' || str.length % 2 !== 0) {
          throw new SyntaxError('Invalid hex string');
        }
        const out = new Uint8Array(str.length / 2);
        for (let i = 0; i < str.length; i += 2) {
          const byte = parseInt(str.slice(i, i + 2), 16);
          if (Number.isNaN(byte)) throw new SyntaxError('Invalid hex character');
          out[i / 2] = byte;
        }
        return out;
      },
    });
  }

  if (typeof (Uint8Array.prototype as any).toHex !== 'function') {
    Object.defineProperty(Uint8Array.prototype, 'toHex', {
      configurable: true,
      writable: true,
      value: function toHex(this: Uint8Array): string {
        let out = '';
        for (let i = 0; i < this.length; i++) {
          out += this[i].toString(16).padStart(2, '0');
        }
        return out;
      },
    });
  }

  // 7. Array.prototype ES2023 helpers for legacy WebViews
  if (typeof Array.prototype.findLast !== 'function') {
    Object.defineProperty(Array.prototype, 'findLast', {
      configurable: true,
      writable: true,
      value: function findLast<T>(this: T[], predicate: (val: T, idx: number, obj: T[]) => unknown, thisArg?: unknown) {
        for (let i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return this[i];
        }
        return undefined;
      },
    });
  }

  if (typeof Array.prototype.findLastIndex !== 'function') {
    Object.defineProperty(Array.prototype, 'findLastIndex', {
      configurable: true,
      writable: true,
      value: function findLastIndex<T>(this: T[], predicate: (val: T, idx: number, obj: T[]) => unknown, thisArg?: unknown) {
        for (let i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return i;
        }
        return -1;
      },
    });
  }

  if (typeof (Array.prototype as any).toSorted !== 'function') {
    Object.defineProperty(Array.prototype, 'toSorted', {
      configurable: true,
      writable: true,
      value: function toSorted<T>(this: T[], compareFn?: (a: T, b: T) => number): T[] {
        return [...this].sort(compareFn);
      },
    });
  }

  if (typeof (Array.prototype as any).toReversed !== 'function') {
    Object.defineProperty(Array.prototype, 'toReversed', {
      configurable: true,
      writable: true,
      value: function toReversed<T>(this: T[]): T[] {
        return [...this].reverse();
      },
    });
  }

  // 8. Object.groupBy & Map.groupBy (ES2024)
  if (typeof (Object as any).groupBy !== 'function') {
    Object.defineProperty(Object, 'groupBy', {
      configurable: true,
      writable: true,
      value: function groupBy<T, K extends PropertyKey>(
        items: Iterable<T>,
        keySelector: (item: T, index: number) => K
      ) {
        const res = Object.create(null) as Record<K, T[]>;
        let idx = 0;
        for (const item of items) {
          const key = keySelector(item, idx++);
          if (!res[key]) res[key] = [];
          res[key].push(item);
        }
        return res;
      },
    });
  }

  if (typeof (Map as any).groupBy !== 'function') {
    Object.defineProperty(Map, 'groupBy', {
      configurable: true,
      writable: true,
      value: function groupBy<T, K>(items: Iterable<T>, keySelector: (item: T, index: number) => K) {
        const res = new Map<K, T[]>();
        let idx = 0;
        for (const item of items) {
          const key = keySelector(item, idx++);
          let list = res.get(key);
          if (!list) {
            list = [];
            res.set(key, list);
          }
          list.push(item);
        }
        return res;
      },
    });
  }

  void g;
})();
