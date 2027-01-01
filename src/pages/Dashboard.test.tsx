import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Dashboard from "./Dashboard";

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

afterEach(() => vi.unstubAllGlobals());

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
  listen.mockImplementation((path, receive) => {
    receive({ docs: path === "bingo/date" ? [bingo] : [] });
    return vi.fn();
  });
  reactions.mockResolvedValue({ a: { won: 1, lost: 0 } });
  activity.mockResolvedValue({ a: { reactions: 1, comments: 0 } });
  await act(async () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
  });
  const stats = () =>
    listen.mock.calls
      .map(([path]) => path)
      .filter((path) => /^(user|payment_transactions)\//.test(path));
  expect(stats()).toEqual([]);
  expect(reactions).not.toHaveBeenCalled();
  expect(activity).toHaveBeenCalledWith(["a"]);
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
    "payment_transactions/created_at",
    "user/created_time",
  ]);
  expect(reactions).toHaveBeenCalledWith(["a"]);
  await show(0);
  await show(376);
  expect(stats()).toHaveLength(3);
  expect(reactions).toHaveBeenCalledTimes(1);
});
