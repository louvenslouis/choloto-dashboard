import { act, render, renderHook } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { createPaymentHistory } from "./paymentHistory";
import {
  useVipHistory,
  usePaymentRange,
  usePaymentHistory,
} from "./useVipHistory";

const { listen } = vi.hoisted(() => ({ listen: vi.fn() }));
let payments: ReturnType<typeof createPaymentHistory>;
vi.mock("./MemberDirectory", () => ({
  useMemberDirectory: () => ({ payments, revision: 0 }),
}));
vi.mock("./firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, path: string) => path,
  doc: (_: unknown, path: string, id: string) => ({
    path: path + "/" + id,
    id,
  }),
  query: (_: string, ...filters: unknown[]) => filters,
  orderBy: (...args: unknown[]) => args,
  where: (...args: unknown[]) => args,
  or: (...args: unknown[]) => args,
  onSnapshot: listen,
  Timestamp: { fromMillis: Number },
}));

beforeEach(() => {
  payments = createPaymentHistory();
  listen.mockReset().mockReturnValue(vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  payments.reset();
});

function Cards({ ids }: { ids: string[] }) {
  const { container } = useVipHistory(ids.map((id) => ({ id })));
  return (
    <div ref={container}>
      {ids.map((id, i) => (
        <article key={id} data-member-index={i} />
      ))}
    </div>
  );
}

it("opens only visible groups in a 520-member directory and reuses them across filters and navigation", () => {
  const observers: { show: (i: number) => void }[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(fn: (entries: unknown[]) => void) {
        observers.push({
          show: (i) =>
            fn([
              {
                target: document.querySelector(
                  '[data-member-index="' + i + '"]',
                ),
                isIntersecting: true,
              },
            ]),
        });
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const ids = Array.from({ length: 520 }, (_, i) => "member-" + i);
  const cards = render(<Cards ids={ids} />);
  expect(listen).not.toHaveBeenCalled();
  act(() => observers[0].show(2));
  act(() => observers[0].show(5));
  expect(listen).toHaveBeenCalledTimes(1);
  expect(listen.mock.calls[0][0][0][0][2]).toEqual(ids.slice(0, 15));
  act(() => observers[0].show(519));
  expect(listen).toHaveBeenCalledTimes(2);
  expect(listen.mock.calls[1][0][0][0][2]).toEqual(ids.slice(510));
  cards.rerender(<Cards ids={[ids[519], ids[200]]} />);
  expect(listen.mock.calls[2][0][0][0][2]).toEqual([ids[200]]);
  cards.unmount();
  render(<Cards ids={ids.slice(0, 8)} />);
  expect(listen).toHaveBeenCalledTimes(3);
});

it("keeps time bounds for direct visits and never fetches a second history when one is already open", () => {
  const scoped = renderHook(() => usePaymentRange(100, 250, 0));
  expect(listen.mock.calls[0][0]).toEqual([
    ["created_at", "desc"],
    ["created_at", ">=", 100],
    ["created_at", "<=", 250],
  ]);
  scoped.unmount();
  const stats = renderHook(() => usePaymentHistory(true));
  expect(listen.mock.calls[1][0]).toBe("payment_transactions");
  act(() =>
    listen.mock.calls[1][2]({
      docs: [50, 120, 190, 300].map((n) => ({
        id: String(n),
        data: () => ({ created_at: new Date(n), user_uid: "a" }),
      })),
      metadata: { fromCache: false, hasPendingWrites: false },
    }),
  );
  stats.unmount();
  const range = renderHook(() => usePaymentRange(100, 250, 0));
  expect(range.result.current.rows.map((r) => r.id)).toEqual(["190", "120"]);
  range.unmount();
  const members = renderHook(() => useVipHistory([{ id: "a" }], "a"));
  expect(members.result.current.receipts("a")).toHaveLength(4);
  expect(listen).toHaveBeenCalledTimes(2);
});
