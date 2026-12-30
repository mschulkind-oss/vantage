/**
 * Error handling in `idbScanStore` (`frontend/src/planningScan/store.ts`):
 * synchronous throws inside IDB `onsuccess` handlers must abort the
 * transaction and reject the promise instead of escaping to crash the worker.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { scanCache } from "./cache";
import { idbScanStore } from "./store";

type Fault = "openFor-put" | "transact-body" | "collect-delete" | null;

function fakeIdbFactory(fault: Fault) {
  let aborted = 0;
  const stores: Record<string, Map<string, unknown>> = {
    meta: new Map(),
    stamps: new Map(),
    documents: new Map(),
    cards: new Map(),
  };

  const makeReq = <T>(result?: T): IDBRequest<T> =>
    ({
      result,
      error: null,
      onsuccess: null,
      onerror: null,
    }) as unknown as IDBRequest<T>;

  const factory = {
    open: () => {
      const req = {
        result: null as unknown as IDBDatabase,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onblocked: null as (() => void) | null,
      };
      queueMicrotask(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          close: () => {},
          onversionchange: null,
          transaction: (names: string[]) => {
            let pending = 0;
            const settle = () => {
              if (pending === 0 && aborted === 0) tx.oncomplete?.();
            };
            const tx = {
              error: null as DOMException | null,
              oncomplete: null as (() => void) | null,
              onerror: null as (() => void) | null,
              onabort: null as (() => void) | null,
              abort: () => {
                aborted += 1;
                queueMicrotask(() => tx.onabort?.());
              },
              objectStore: (name: string) => {
                if (
                  fault === "transact-body" &&
                  name === "stamps" &&
                  stores.meta.has(JSON.stringify("scanner"))
                ) {
                  throw new Error("boom in body(tx)");
                }
                const map = stores[name] ?? new Map();
                return {
                  get: (key: string) => {
                    pending += 1;
                    const r = makeReq(map.get(JSON.stringify(key)));
                    queueMicrotask(() => {
                      r.onsuccess?.(new Event("success"));
                      pending -= 1;
                      settle();
                    });
                    return r;
                  },
                  put: (val: unknown, key: unknown) => {
                    if (fault === "openFor-put" && name === "meta") {
                      throw new Error("boom in openFor put");
                    }
                    map.set(JSON.stringify(key), val);
                    return makeReq(key);
                  },
                  clear: () => {
                    map.clear();
                    return makeReq(undefined);
                  },
                  delete: (key: unknown) => {
                    if (fault === "collect-delete") {
                      throw new Error("boom in collect delete");
                    }
                    map.delete(JSON.stringify(key));
                    return makeReq(undefined);
                  },
                  openKeyCursor: () => {
                    pending += 1;
                    const cursor = {
                      primaryKey: ["", "stale.md"],
                      continue: () => {},
                    };
                    const r = makeReq(cursor);
                    queueMicrotask(() => {
                      r.onsuccess?.(new Event("success"));
                      pending -= 1;
                      settle();
                    });
                    return r;
                  },
                };
              },
            };
            void names;
            return tx as unknown as IDBTransaction;
          },
        };
        req.result = db as unknown as IDBDatabase;
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req as unknown as IDBOpenDBRequest;
    },
    deleteDatabase: () => makeReq(undefined),
  };

  return {
    factory: factory as unknown as IDBFactory,
    aborted: () => aborted,
  };
}

const originalKeyRange = globalThis.IDBKeyRange;

afterEach(() => {
  globalThis.IDBKeyRange = originalKeyRange;
});

describe("idbScanStore onsuccess error handling", () => {
  it("aborts and rejects when openFor server.onsuccess throws", async () => {
    globalThis.IDBKeyRange = {
      bound: (lower: unknown, upper: unknown) => ({ lower, upper }),
    } as unknown as typeof IDBKeyRange;
    const { factory, aborted } = fakeIdbFactory("openFor-put");
    const store = idbScanStore(factory);
    await expect(store.open({ scanner: "s1", server: "srv1" })).rejects.toThrow(
      "boom in openFor put",
    );
    expect(aborted()).toBeGreaterThanOrEqual(1);
  });

  it("aborts and rejects when transact server.onsuccess body(tx) throws, disabling scanCache", async () => {
    globalThis.IDBKeyRange = {
      bound: (lower: unknown, upper: unknown) => ({ lower, upper }),
    } as unknown as typeof IDBKeyRange;
    const { factory, aborted } = fakeIdbFactory("transact-body");
    const store = idbScanStore(factory);
    const log = vi.fn();
    const cache = scanCache(store, "s1", log);
    await cache.bind("srv1");
    expect(cache.enabled).toBe(true);

    await cache.stamps("");
    expect(aborted()).toBeGreaterThanOrEqual(1);
    expect(cache.enabled).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("aborts and rejects when collect cursor.onsuccess throws, disabling scanCache", async () => {
    globalThis.IDBKeyRange = {
      bound: (lower: unknown, upper: unknown) => ({ lower, upper }),
    } as unknown as typeof IDBKeyRange;
    const { factory, aborted } = fakeIdbFactory("collect-delete");
    const store = idbScanStore(factory);
    const log = vi.fn();
    const cache = scanCache(store, "s1", log);
    await cache.bind("srv1");
    expect(cache.enabled).toBe(true);

    await cache.collect("", new Set(["keep.md"]));
    expect(aborted()).toBeGreaterThanOrEqual(1);
    expect(cache.enabled).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
