import { expect, it, vi } from "vitest";
import { callAdmin } from "./admin";
import { getCountFromServer } from "firebase/firestore";
import { loadActiveProfiles, loadAudience, loadRealtime } from "./audience";

vi.mock("./admin", () => ({ callAdmin: vi.fn() }));
vi.mock("./firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, path: string) => path,
  where: (...args: unknown[]) => args,
  query: (...args: unknown[]) => args,
  getCountFromServer: vi.fn(async () => ({ data: () => ({ count: 25 }) })),
}));

const signal = new AbortController().signal;
const report = {
  visitors: 4,
  signedIn: 3,
  guests: 2,
  newUsers: 1,
  sessions: 7,
  trend: { start: "2026-03-07", signedIn: [2, 3], signedOut: [2, 0] },
};
const admin = vi.mocked(callAdmin);

it("keeps distinct visitors across a partial week and guest sign-ins", async () => {
  admin.mockResolvedValueOnce(report);
  const data = await loadAudience(7, signal);
  expect(admin).toHaveBeenCalledWith(
    "getDashboardAudience",
    { days: 7 },
    "northamerica-northeast1",
    signal,
  );
  expect(data).toEqual({
    ...report,
    signedOut: 1,
    trend: { ...report.trend, start: new Date(2026, 2, 7).getTime() },
  });
});

it("distinguishes no tracking yet from zero visitors and connection errors", async () => {
  admin
    .mockResolvedValueOnce({ visitors: null })
    .mockResolvedValueOnce({
      visitors: 0,
      signedIn: 0,
      guests: 0,
      newUsers: 0,
      sessions: 0,
      trend: { start: "2026-03-07", signedIn: [0], signedOut: [0] },
    })
    .mockRejectedValueOnce(new Error("offline"));
  await expect(loadAudience(30, signal)).resolves.toBeNull();
  await expect(loadAudience(1, signal)).resolves.toMatchObject({ visitors: 0 });
  await expect(loadAudience(1, signal)).rejects.toThrow("offline");
});

it("rejects impossible totals and misaligned series", async () => {
  for (const invalid of [
    { visitors: 1 },
    { signedIn: -2 },
    { trend: { ...report.trend, signedOut: [0] } },
  ]) {
    admin.mockResolvedValueOnce({ ...report, ...invalid });
    await expect(loadAudience(30, signal)).rejects.toThrow(/invalide/);
  }
});

it("loads the recent count separately without treating missing data as zero", async () => {
  admin.mockResolvedValueOnce({ active: 0 }).mockResolvedValueOnce({});
  await expect(loadRealtime(signal)).resolves.toBe(0);
  expect(admin).toHaveBeenLastCalledWith(
    "getDashboardAudience",
    { recent: true },
    "northamerica-northeast1",
    signal,
  );
  await expect(loadRealtime(signal)).resolves.toBeNull();
});

it("queries active profiles independently on the Haiti calendar across DST", async () => {
  const now = new Date("2026-03-10T01:00:00Z");
  await expect(loadActiveProfiles(7, now)).resolves.toBe(25);
  expect(getCountFromServer).toHaveBeenLastCalledWith([
    "user",
    ["engagement.lastActiveDay", ">=", "2026-03-03"],
    ["engagement.lastActiveDay", "<=", "2026-03-09"],
  ]);
});
