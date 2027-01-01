import { beforeEach, expect, it, vi } from "vitest";
import { defaultGifts, loadGifts, saveGifts, validateGifts } from "./gifts";

const mock = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const get = vi.fn(async (path: string) => ({
    exists: () => store.has(path),
    data: () => store.get(path),
  }));
  const set = vi.fn((path: string, value: unknown) => store.set(path, value));
  return { store, get, set };
});
vi.mock("./firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...segments: string[]) => segments.join("/"),
  getDocFromServer: mock.get,
  runTransaction: (_db: unknown, work: (tx: unknown) => Promise<void>) =>
    work({ get: mock.get, set: mock.set }),
}));

const catalog = "giftSettings/config";
const bot = "support_bot/config";
const htg = {
  id: "moncash",
  name: "MonCash",
  currency: "HTG",
  account: "test-htg",
  recipient: "Test recipient",
  amountMinor: 43210,
  enabled: true,
};
const usd = {
  ...htg,
  id: "usd",
  currency: "USD",
  name: "Zelle",
  account: "test-usd",
};

beforeEach(() => {
  vi.clearAllMocks();
  mock.store.clear();
  mock.store.set(bot, { paymentMethods: [htg, usd] });
});

it("prépare les deux grilles et ne publie que les liens choisis", async () => {
  const initial = await loadGifts();
  const { gifts, htg: local, usd: us } = initial.catalog;
  expect(gifts.map((g) => g.htgMinor / 100)).toEqual([
    250, 500, 750, 1000, 1500, 2500,
  ]);
  expect(gifts.map((g) => g.usdMinor / 100)).toEqual([5, 10, 15, 20, 30, 50]);
  expect(local).toEqual({
    enabled: true,
    paymentMethodId: "moncash",
    minimumMinor: 25000,
  });
  expect(us).toEqual({
    enabled: false,
    paymentMethodId: "",
    minimumMinor: 500,
  });
  await saveGifts(initial, initial.catalog);
  expect(mock.set).not.toHaveBeenCalled();
  expect(mock.get).toHaveBeenCalledTimes(2);
  const draft = {
    ...initial.catalog,
    usd: { ...us, enabled: true, paymentMethodId: usd.id },
  };
  await saveGifts(initial, draft);
  expect(mock.set).toHaveBeenCalledExactlyOnceWith(catalog, {
    ...draft,
    revision: 1,
  });
  expect(mock.store.get(bot)).toEqual({ paymentMethods: [htg, usd] });
  expect((await loadGifts()).catalog).toEqual({ ...draft, revision: 1 });
});

it("retrouve un ancien identifiant MonCash unique uniquement avant la première publication", async () => {
  mock.store.set(bot, { paymentMethods: [{ ...htg, id: "legacy-id" }] });
  const initial = await loadGifts();
  expect(initial.catalog.htg.paymentMethodId).toEqual("legacy-id");
  await saveGifts(initial, { ...initial.catalog, customEnabled: false });
  mock.store.set(bot, { paymentMethods: [htg] });
  const reopened = await loadGifts();
  expect(reopened.catalog.htg.paymentMethodId).toEqual("legacy-id");
  await expect(
    saveGifts(reopened, { ...reopened.catalog, customEnabled: true }),
  ).rejects.toThrow("actif en HTG");
});

it("refuse les liens absents, désactivés ou dans une autre devise", async () => {
  for (const value of [
    undefined,
    { revision: 1 },
    { paymentMethods: [{ ...htg, enabled: false }] },
    { paymentMethods: [{ ...htg, currency: "USD" }] },
  ]) {
    mock.store.set(bot, value);
    const initial = await loadGifts();
    await expect(
      saveGifts(initial, { ...initial.catalog, customEnabled: false }),
    ).rejects.toThrow("actif en HTG");
  }
  expect(mock.set).not.toHaveBeenCalled();
});

it("évite les conflits sur le catalogue et les coordonnées entre ouverture et sauvegarde", async () => {
  const initial = await loadGifts();
  const draft = { ...initial.catalog, customEnabled: false };
  mock.store.set(bot, { paymentMethods: [{ ...htg, account: "changed" }] });
  await expect(saveGifts(initial, draft)).rejects.toThrow("a changé");
  mock.store.set(catalog, { ...initial.catalog, revision: 1 });
  await expect(saveGifts(initial, draft)).rejects.toThrow("ailleurs");
  expect(mock.set).not.toHaveBeenCalled();
});

it("rejette un catalogue vide, des centimes invalides et une activation USD sans moyen", () => {
  for (const patch of [
    { gifts: [] },
    {
      customEnabled: false,
      gifts: defaultGifts.gifts.map((g) => ({ ...g, enabled: false })),
    },
    { htg: { ...defaultGifts.htg, minimumMinor: 0 } },
    { usd: { ...defaultGifts.usd, enabled: true } },
    { gifts: defaultGifts.gifts.map((g) => ({ ...g, htgMinor: 1.1 })) },
    { gifts: defaultGifts.gifts.map((g) => ({ ...g, cr: "" })) },
  ])
    expect(() => validateGifts({ ...defaultGifts, ...patch })).toThrow();
});
