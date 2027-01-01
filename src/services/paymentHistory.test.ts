import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPaymentHistory } from "./paymentHistory";

const { listen, fetchPage } = vi.hoisted(() => ({
  listen: vi.fn(),
  fetchPage: vi.fn(),
}));
vi.mock("./firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, path: string) => path,
  doc: (_: unknown, path: string, id: string) => ({
    path: path + "/" + id,
    id,
  }),
  query: (_: string, filters: unknown) => filters,
  where: (...args: unknown[]) => args,
  or: (...args: unknown[]) => args,
  onSnapshot: listen,
  getDocsFromServer: fetchPage,
}));

type Data = Record<string, unknown>;
const snapshot = (
  rows: Data[],
  fromCache = false,
  hasPendingWrites = false,
) => ({
  docs: rows.map((r) => ({ id: r.id, data: () => r })),
  metadata: { fromCache, hasPendingWrites },
});
const legacy = { id: "legacy", user_ref: { id: "a" } };
const renewal = { id: "renewal", user_uid: "a", created_at: new Date(200) };
const cancel = {
  id: "cancel",
  user_uid: "a",
  created_at: new Date(300),
  transaction_type: "cancellation",
};
const receive = (index: number, value: ReturnType<typeof snapshot>) =>
  listen.mock.calls[index][2](value);

beforeEach(() => {
  listen.mockReset().mockImplementation(() => vi.fn());
  fetchPage.mockReset();
});
afterEach(() => vi.useRealTimers());

it("loads disjoint groups of up to 15 with both receipt keys and no duplicate listeners", () => {
  const ledger = createPaymentHistory();
  const ids = Array.from({ length: 31 }, (_, i) => "m" + i);
  ledger.load(ids.slice(0, 15));
  ledger.load(ids);
  ledger.load([...ids].reverse());
  expect(listen).toHaveBeenCalledTimes(3);
  const groups = listen.mock.calls.map(([predicates]) => predicates[0][2]);
  expect(groups.map((group) => group.length)).toEqual([15, 15, 1]);
  expect(groups.flat()).toEqual(ids);
  expect(listen.mock.calls[2][0]).toEqual([
    ["user_uid", "in", ["m30"]],
    ["user_ref", "in", [{ path: "user/m30", id: "m30" }]],
  ]);
  receive(2, snapshot([]));
  expect(ledger.read().byMember.get("m30")).toEqual([]);
  expect(ledger.read().byMember.has("m1")).toBe(false);
  expect(ledger.read().loading).toBe(true);
  receive(0, snapshot([]));
  receive(1, snapshot([]));
  expect(ledger.read().loading).toBe(false);
});

it("never interprets an unconfirmed, removed or failed history as verified VIP time", async () => {
  const ledger = createPaymentHistory();
  ledger.load(["a", "b"]);
  for (const s of [snapshot([legacy], true), snapshot([legacy], false, true)]) {
    receive(0, s);
    expect(ledger.read().byMember.has("a")).toBe(false);
    await expect(ledger.forExport(["a"])).rejects.toThrow();
  }
  receive(0, snapshot([cancel, legacy, renewal]));
  expect(ledger.read().byMember.get("a")).toEqual([legacy, renewal, cancel]);
  receive(0, snapshot([renewal]));
  expect(ledger.read().byMember.get("a")).toEqual([renewal]);
  listen.mock.calls[0][3](new Error("refus"));
  expect(ledger.read().byMember.size).toBe(0);
  expect(ledger.read().error).toBe("refus");
  ledger.reset();
  ledger.load(["b"]);
  receive(0, snapshot([renewal]));
  expect(ledger.read().byMember.has("a")).toBe(false);
  receive(1, snapshot([]));
  expect(ledger.read().byMember.get("b")).toEqual([]);
});

it("reuses the single full stream across statistics, charts, members and exports", async () => {
  const ledger = createPaymentHistory();
  ledger.load(["a"]);
  ledger.loadAll();
  expect(listen.mock.results[0].value).toHaveBeenCalledOnce();
  ledger.load(["b"]);
  ledger.loadAll();
  expect(listen).toHaveBeenCalledTimes(2);
  expect(listen.mock.calls[1][0]).toBe("payment_transactions");
  receive(1, snapshot([legacy, renewal, cancel]));
  receive(0, snapshot([]));
  expect(ledger.read().all).toEqual([cancel, renewal]);
  expect(ledger.read().byMember.get("a")).toEqual([legacy, renewal, cancel]);
  expect((await ledger.forExport(["a", "b"])).get("b")).toEqual([]);
  expect(fetchPage).not.toHaveBeenCalled();
  receive(1, snapshot([renewal], true));
  expect(ledger.read().byMember.size).toBe(0);
  await expect(ledger.forExport(["a"])).rejects.toThrow();
});

it("fills only missing export rows and rejects a response after logout", async () => {
  const ledger = createPaymentHistory();
  ledger.load(["a"]);
  receive(0, snapshot([legacy]));
  const hidden = { id: "paid", user_ref: { id: "b" } };
  fetchPage.mockResolvedValue(snapshot([hidden]));
  const rows = await ledger.forExport(["a", "b"]);
  expect(fetchPage.mock.calls[0][0][0][2]).toEqual(["b"]);
  expect(rows.get("a")).toEqual([legacy]);
  expect(rows.get("b")).toEqual([hidden]);
  expect(listen).toHaveBeenCalledTimes(1);
  const pending = ledger.forExport(["a", "b"]);
  ledger.reset();
  await expect(pending).rejects.toThrow();
});

it("retains the subscription briefly on navigation and releases all data on timeout", () => {
  vi.useFakeTimers();
  const ledger = createPaymentHistory();
  const stop = ledger.subscribe(vi.fn());
  ledger.loadAll();
  receive(0, snapshot([renewal]));
  stop();
  vi.advanceTimersByTime(119_000);
  const next = ledger.subscribe(vi.fn());
  ledger.loadAll();
  vi.advanceTimersByTime(2000);
  expect(listen).toHaveBeenCalledOnce();
  const unsubscribe = listen.mock.results[0].value;
  expect(unsubscribe).not.toHaveBeenCalled();
  next();
  vi.advanceTimersByTime(120_000);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(ledger.read().all).toBeNull();
  expect(ledger.read().byMember.size).toBe(0);
});
