import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { periods } from "./publications";
import { useDrawHistory, useLiveDrawIds } from "./useDrawHistory";

type Draw = ReturnType<typeof draw>;
type Source = { after?: Draw; through?: Draw; size: number; ids?: string[] };
type Watch = {
  source: Source;
  next: (value: unknown) => void;
  fail: (error: Error) => void;
  active: boolean;
  latest?: Draw[];
};
const { watches } = vi.hoisted(() => ({ watches: [] as Watch[] }));
vi.mock("./firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: () => "resultats",
  query: (_path: string, ...constraints: object[]) =>
    Object.assign({}, ...constraints),
  orderBy: (field: string, direction: string) => ({ field, direction }),
  startAfter: (after: Draw) => ({ after }),
  endAt: (through: Draw) => ({ through }),
  limit: (size: number) => ({ size }),
  documentId: () => "__name__",
  where: (field: string, op: string, ids: string[]) => ({ field, op, ids }),
  onSnapshot: (
    source: Source,
    options: Watch["next"] | object,
    next: Watch["next"],
    fail: Watch["fail"],
  ) => {
    const watch = {
      source,
      next: typeof options === "function" ? (options as Watch["next"]) : next,
      fail,
      active: true,
    };
    watches.push(watch);
    return () => {
      watch.active = false;
    };
  },
}));

function draw(n: number, date = 1, number = n) {
  return { id: String(n).padStart(4, "0"), data: () => ({ date, number }) };
}

const compare = (a: Draw, b: Draw) =>
  b.data().date - a.data().date || b.id.localeCompare(a.id);
const active = () => watches.filter((w) => w.active);
const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
let data: Draw[];
function sync() {
  // Each individual live query receives only documents within its original
  // cursor range. A changed edge can subscribe to a new interval.
  data.sort(compare);
  act(() => {
    for (const w of watches) {
      if (!w.active) continue;
      const { after, through, size, ids } = w.source;
      const docs = data
        .filter(
          (d) =>
            (!after || compare(d, after) > 0) &&
            (!through || compare(d, through) <= 0) &&
            (!ids || ids.includes(d.id)),
        )
        .slice(0, size);
      if (
        w.latest &&
        docs.length === w.latest.length &&
        docs.every((d, i) => w.latest![i] === d)
      )
        continue;
      w.latest = docs;
      w.next({ docs, metadata: { fromCache: false, hasPendingWrites: false } });
      if (watches.length > 1000) throw Error("Unbounded listeners");
    }
  });
}
beforeEach(() => {
  watches.length = 0;
  data = Array.from({ length: 703 }, (_, i) => draw(703 - i));
});

it("keeps all earlier listeners while loading disjoint pages, including tied dates", () => {
  const page = renderHook((opened: boolean) => useDrawHistory(opened), {
    initialProps: false,
  });
  expect(watches).toHaveLength(0);
  page.rerender(true);
  sync();
  for (let n = 1; n <= 8; n++) {
    expect(watches).toHaveLength(n);
    const w = watches[n - 1];
    expect(w.source).toMatchObject({
      field: "date",
      direction: "desc",
      size: 100,
    });
    expect(w.source.after).toBe(data[(n - 1) * 100 - 1]);
    expect(ids(page.result.current.rows)).toEqual(ids(data.slice(0, n * 100)));
    expect(page.result.current.more).toBe(n < 8);
    act(() => {
      page.result.current.loadMore();
      page.result.current.loadMore();
    });
    sync();
  }
  expect(active().flatMap((w) => w.latest!)).toEqual(data);
  page.unmount();
  expect(active()).toHaveLength(0);
});

it("keeps inserts, date edits, deletions and displaced rows live across cursors", () => {
  const { result } = renderHook(() => useDrawHistory(true));
  sync();
  act(() => result.current.loadMore());
  sync();
  const original = active();
  data.push(draw(704));
  sync();
  expect(active()).toEqual(expect.arrayContaining(original));
  expect(active().find((w) => w.source.through)?.latest).toHaveLength(1);
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
  data[100] = draw(604, 1, 999);
  sync();
  expect(result.current.rows[100].number).toBe(999);
  data[170] = draw(Number(data[170].id), 2);
  sync();
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
  data.splice(5, 8);
  sync();
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
  act(() => result.current.loadMore());
  sync();
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 300)));
});

it("bounds simultaneous listeners across sustained insertions and large deletions", () => {
  const { result } = renderHook(() => useDrawHistory(true));
  sync();
  act(() => result.current.loadMore());
  sync();
  for (let i = 0; i < 205; i++) {
    data.push(draw(704 + i));
    sync();
    expect(active().length).toBeLessThanOrEqual(3);
  }
  expect(watches.length).toBeLessThan(40);
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
  data.splice(0, 259);
  sync();
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
  expect(active().length).toBeLessThanOrEqual(3);
});

it("never advances using a partial cache or an uncommitted server timestamp", () => {
  const { result } = renderHook(() => useDrawHistory(true));
  const w = watches[0];
  for (const [fromCache, hasPendingWrites] of [
    [true, false],
    [false, true],
  ]) {
    act(() =>
      w.next({
        docs: data.slice(180, 280),
        metadata: { fromCache, hasPendingWrites },
      }),
    );
    expect(result.current.more).toBe(false);
    expect(result.current.hasHistory).toBe(false);
    act(() => result.current.loadMore());
    expect(active()).toHaveLength(1);
  }
  sync();
  expect(result.current.hasHistory).toBe(true);
  act(() => result.current.loadMore());
  expect(watches[1].source.after).toBe(data[99]);
  sync();
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
});

it("preserves prior results and retries only the failed page", () => {
  const { result } = renderHook(() => useDrawHistory(true));
  sync();
  act(() => result.current.loadMore());
  act(() => watches[1].fail(new Error("unavailable")));
  expect(result.current.error).toBe("unavailable");
  expect(result.current.rows).toHaveLength(100);
  act(() => result.current.loadMore());
  expect(watches[2].source.after).toBe(data[99]);
  sync();
  expect(result.current.error).toBe("");
  expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 200)));
});

it("waits for the end of publication and watches only missing IDs while collapsed", () => {
  // fetchOfficial keeps only one proposal per lottery and period.
  expect(Object.values(periods).flat().length).toBeLessThanOrEqual(30);
  const page = renderHook(
    ({ ids }: { ids: string[] | null }) => useLiveDrawIds(ids),
    { initialProps: { ids: null as string[] | null } },
  );
  expect(watches).toHaveLength(0);
  page.rerender({ ids: ["0704", "0703"] });
  sync();
  expect(watches[0].source).toEqual({
    field: "__name__",
    op: "in",
    ids: ["0703", "0704"],
  });
  expect([...page.result.current]).toEqual(["0703"]);
  page.rerender({ ids: null });
  page.rerender({ ids: ["0703", "0704"] });
  expect(watches).toHaveLength(1);
  data.push(draw(704));
  sync();
  expect(page.result.current.has("0704")).toBe(true);
  page.rerender({ ids: [] });
  expect(active()).toHaveLength(0);
});

it("keeps the exact order after concurrent changes on several pages", () => {
  const { result } = renderHook(() => useDrawHistory(true));
  sync();
  for (let i = 0; i < 3; i++) {
    act(() => result.current.loadMore());
    sync();
  }
  for (let i = 0; i < 100; i++) {
    data.splice((19 * i) % 400, 1);
    data.push(draw(800 + i, i % 4));
    const k = (23 * i) % data.length;
    data[k] = draw(Number(data[k].id), i % 3, 10000 + i);
    sync();
    expect(ids(result.current.rows)).toEqual(ids(data.slice(0, 400)));
    expect(result.current.rows.map((r) => r.number)).toEqual(
      data.slice(0, 400).map((d) => d.data().number),
    );
  }
});
