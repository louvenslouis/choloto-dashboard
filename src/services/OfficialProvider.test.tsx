import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OfficialProvider, useOfficial } from "./OfficialProvider";

const { fetchOfficial, history, publish } = vi.hoisted(() => ({
  fetchOfficial: vi.fn(),
  history: vi.fn(),
  publish: vi.fn(),
}));
vi.mock("./firebase", () => ({
  auth: { currentUser: { uid: "admin" } },
  db: {},
}));
vi.mock("./official", () => ({ fetchOfficial }));
vi.mock("./publications", () => ({
  publishOfficial: publish,
  matchesPublished: (row: { id: string }) => row.id === "legacy",
}));
vi.mock("firebase/firestore", () => ({
  collection: () => "resultats",
  query: () => "history",
  where: vi.fn(),
  Timestamp: { fromMillis: Number },
  getDocsFromServer: history,
}));

const interval = 600_000;
const proposal = { id: "result", date: new Date() };
function Controls() {
  const { refresh, setAutomatic, automatic, loading } = useOfficial();
  return (
    <>
      <Link to="/tirages">Tirages</Link>
      <Link to="/dashboard">Accueil</Link>
      <button onClick={() => setAutomatic(!automatic)}>Auto</button>
      <button onClick={refresh} disabled={loading}>
        Actualiser
      </button>
    </>
  );
}
async function open() {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <OfficialProvider uid="admin">
          <Controls />
        </OfficialProvider>
      </MemoryRouter>,
    );
  });
}
const click = (label: string) =>
  act(async () => {
    fireEvent.click(screen.getByText(label));
  });
const advance = (ms: number) =>
  act(async () => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fetchOfficial.mockResolvedValue({ proposals: [proposal], warnings: [] });
  history.mockResolvedValue({ docs: [] });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it("réserve les lectures manuelles aux tirages et réutilise la vérification récente", async () => {
  await open();
  await advance(3 * interval);
  expect(history).not.toHaveBeenCalled();
  expect(fetchOfficial).not.toHaveBeenCalled();
  await click("Tirages");
  expect(history).toHaveBeenCalledTimes(1);
  await click("Accueil");
  await advance(interval - 1);
  await click("Tirages");
  expect(history).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(history).toHaveBeenCalledTimes(2);
  await click("Actualiser");
  expect(history).toHaveBeenCalledTimes(3);
  await click("Accueil");
  await advance(2 * interval);
  expect(history).toHaveBeenCalledTimes(3);
  expect(publish).not.toHaveBeenCalled();
});

it("préserve le mode automatique Flutter hors Tirages et la détection des anciens résultats", async () => {
  localStorage.setItem("flutter.tirages_automatic_publication_admin", "true");
  history.mockResolvedValueOnce({ docs: [{ id: "legacy", data: () => ({}) }] });
  await open();
  expect(history).toHaveBeenCalledTimes(1);
  expect(publish).not.toHaveBeenCalled();
  await advance(interval);
  expect(history).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenCalledWith(proposal, true);
  await click("Tirages");
  await click("Auto");
  await click("Accueil");
  await advance(interval);
  expect(history).toHaveBeenCalledTimes(2);
});

it("évite la lecture serveur quand on quitte Tirages pendant le chargement manuel", async () => {
  let complete!: () => void;
  fetchOfficial.mockReturnValueOnce(
    new Promise((resolve) => {
      complete = () => resolve({ proposals: [proposal], warnings: [] });
    }),
  );
  await open();
  await click("Tirages");
  await click("Accueil");
  await act(async () => complete());
  expect(history).not.toHaveBeenCalled();
  await click("Tirages");
  expect(history).toHaveBeenCalledTimes(1);
});

it("revérifie les résultats après une désactivation pendant la publication", async () => {
  let complete!: () => void;
  publish.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      complete = resolve;
    }),
  );
  await open();
  await click("Tirages");
  await click("Auto");
  expect(publish).toHaveBeenCalledTimes(1);
  await click("Auto");
  await click("Accueil");
  await act(async () => complete());
  await click("Tirages");
  expect(screen.getByText("Actualiser")).toBeEnabled();
  expect(history).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenCalledTimes(1);
});
