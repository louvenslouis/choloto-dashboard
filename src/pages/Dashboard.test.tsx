import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Dashboard from "./Dashboard";
import { MemberDirectoryProvider } from "../services/MemberDirectory";

const { listen, reactions, activity } = vi.hoisted(() => ({
  listen: vi.fn(),
  reactions: vi.fn(),
  activity: vi.fn(),
}));
vi.mock("../components/AudiencePanel", () => ({ default: () => null }));
vi.mock("../components/PosterPanel", () => ({ default: () => null }));
vi.mock("../components/CommunitySwitch", () => ({ default: () => null }));
vi.mock("../components/TrendChart", () => ({ default: () => null }));
vi.mock("../services/firebase", () => ({
  auth: { currentUser: { uid: "admin" } },
  db: {},
}));
vi.mock("../services/bingoActivityCounts", () => ({
  loadReactionCounts: reactions,
  loadActivityCounts: activity,
}));
vi.mock("firebase/firestore", () => ({
  collection: (_: unknown, path: string) => path,
  query: (path: string, sort: string) => path + "/" + sort,
  orderBy: (field: string) => field,
  limit: vi.fn(),
  where: vi.fn(),
  Timestamp: { fromMillis: Number },
  onSnapshot: listen,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("diffère les statistiques masquées sans relancer les abonnements au retour", async () => {
  let resize: (entries: { contentRect: { width: number } }[]) => void;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: typeof resize) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const bingo = {
    id: "a",
    data: () => ({ date: new Date(Date.now() - 1000) }),
  };
  listen.mockImplementation((path, options, callback) => {
    const receive = typeof options === "function" ? options : callback;
    receive({
      metadata: { fromCache: false, hasPendingWrites: false },
      docs: path === "bingo/date" ? [bingo] : [],
    });
    return vi.fn();
  });
  reactions.mockResolvedValue({ a: { won: 1, lost: 0 } });
  activity.mockResolvedValue({ a: { reactions: 1, comments: 0 } });
  await act(async () => {
    render(
      <MemoryRouter>
        <MemberDirectoryProvider uid="admin">
          <Dashboard />
        </MemberDirectoryProvider>
      </MemoryRouter>,
    );
  });
  const stats = () =>
    listen.mock.calls
      .map(([path]) => path)
      .filter((path) => /^(user\/|payment_transactions)/.test(path));
  expect(stats()).toEqual([]);
  expect(reactions).not.toHaveBeenCalled();
  expect(activity).toHaveBeenCalledWith(["a"]);
  expect(
    listen.mock.calls.filter(([path]) => path === "bingo/date"),
  ).toHaveLength(2);
  const show = async (width: number) => {
    fireEvent.click(
      screen.getByRole("button", {
        name: width ? "Statistiques" : "À traiter",
      }),
    );
    await act(async () => resize([{ contentRect: { width } }]));
  };
  await show(376);
  expect(stats()).toEqual([
    "user/end_sub",
    "payment_transactions",
    "user/created_time",
  ]);
  expect(reactions).toHaveBeenCalledWith(["a"]);
  await show(0);
  await show(376);
  expect(stats()).toHaveLength(3);
  expect(reactions).toHaveBeenCalledTimes(1);
});

it("reuses the newest ten Bingo while both statistics panels are off screen", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const ids = Array.from({ length: 35 }, (_, i) => String(i));
  listen.mockImplementation((path, receive) => {
    receive({
      docs:
        path === "bingo/date"
          ? ids.map((id) => ({ id, data: () => ({ date: new Date() }) }))
          : [],
    });
    return vi.fn();
  });
  activity.mockResolvedValue({});
  await act(async () => {
    render(
      <MemoryRouter>
        <MemberDirectoryProvider uid="admin">
          <Dashboard />
        </MemberDirectoryProvider>
      </MemoryRouter>,
    );
  });
  expect(activity).toHaveBeenCalledWith(ids.slice(0, 10));
  expect(
    listen.mock.calls.filter(([path]) => path === "bingo/date"),
  ).toHaveLength(1);
  expect(
    listen.mock.calls.some(([path]) => path.startsWith("payment_transactions")),
  ).toBe(false);
  expect(reactions).not.toHaveBeenCalled();
});
