import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AudiencePanel from "./AudiencePanel";

const { report, count } = vi.hoisted(() => ({
  report: vi.fn(),
  count: vi.fn(),
}));
vi.mock("../services/firebase", () => ({ db: {} }));
vi.mock("../services/admin", () => ({
  callAdmin: (_: string, data: { days?: number }) =>
    data.days ? report(data.days) : Promise.resolve({ active: 3 }),
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getCountFromServer: count,
}));
vi.mock("./TrendChart", () => ({ default: () => null }));

function overview(visitors: number) {
  return {
    visitors,
    signedIn: 1,
    guests: 0,
    newUsers: 0,
    sessions: visitors,
    trend: { start: "2026-12-26", signedIn: [1], signedOut: [visitors - 1] },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(
        private callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe() {
        this.callback([{ contentRect: { width: 350 } }]);
      }
      disconnect() {}
    },
  );
  count.mockResolvedValue({ data: () => ({ count: 6 }) });
  report.mockImplementation(async (days) => overview(days));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function visit(name: string, expected: number) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  expect(document.querySelector(".audience-summary dd")).toHaveTextContent(
    String(expected),
  );
}

it("affiche 30, 7 et 1 jours avec un seul appel et conserve l’actualisation et l’expiration", async () => {
  report.mockResolvedValueOnce({
    ...overview(30),
    shorter: { 1: overview(2), 7: overview(8), 90: overview(99) },
  });
  const panel = render(<AudiencePanel refresh={new Date()} />);
  await act(async () => {});
  await visit("7 jours", 8);
  await visit("Aujourd’hui", 2);
  await visit("30 jours", 30);
  expect(report.mock.calls).toEqual([[30]]);
  expect(count).toHaveBeenCalledTimes(3);
  await visit("90 jours", 90);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  await visit("7 jours", 7);
  await act(async () => panel.rerender(<AudiencePanel refresh={new Date()} />));
  expect(report.mock.calls).toEqual([[30], [90], [7], [7]]);
  expect(count).toHaveBeenCalledTimes(6);
});

it("ignore les périodes incorrectes et fonctionne avec l’ancienne réponse", async () => {
  report.mockResolvedValueOnce({
    ...overview(30),
    shorter: { 7: { ...overview(8), signedIn: 23 } },
  });
  render(<AudiencePanel refresh={new Date()} />);
  await act(async () => {});
  await visit("7 jours", 7);
  await visit("Aujourd’hui", 1);
  await visit("30 jours", 30);
  expect(report.mock.calls).toEqual([[30], [7], [1]]);
});
