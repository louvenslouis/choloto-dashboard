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
const visibility = (state: DocumentVisibilityState) =>
  act(async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fetchOfficial.mockResolvedValue({ proposals: [proposal], warnings: [] });
  history.mockResolvedValue({ docs: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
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

it("repart du dernier contrôle manuel au lieu de relire l’historique à l’ancienne échéance", async () => {
  await open();
  await click("Tirages");
  await advance(interval - 1);
  await click("Actualiser");
  await advance(1);
  expect(history).toHaveBeenCalledTimes(2);
  await advance(interval - 1);
  expect(history).toHaveBeenCalledTimes(3);
});

it("suspend les contrôles manuels masqués et rattrape une seule fois au retour", async () => {
  await open();
  await click("Tirages");
  await visibility("hidden");
  await advance(2 * interval - 1);
  expect(fetchOfficial).toHaveBeenCalledTimes(1);
  expect(history).toHaveBeenCalledTimes(1);
  await visibility("visible");
  await advance(1);
  expect(history).toHaveBeenCalledTimes(2);
  await click("Accueil");
  await advance(interval);
  await visibility("visible");
  await click("Actualiser");
  expect(fetchOfficial).toHaveBeenCalledTimes(2);
});

it("vérifie immédiatement l’activation et continue à publier en arrière-plan", async () => {
  await open();
  await click("Tirages");
  await advance(interval - 1);
  await click("Auto");
  await click("Accueil");
  expect(history).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenCalledTimes(1);
  await visibility("hidden");
  await advance(1);
  expect(history).toHaveBeenCalledTimes(2);
  const next = { ...proposal, id: "next" };
  fetchOfficial.mockResolvedValueOnce({ proposals: [next], warnings: [] });
  await advance(interval - 1);
  expect(history).toHaveBeenCalledTimes(3);
  expect(publish).toHaveBeenLastCalledWith(next, true);
  await visibility("visible");
  expect(history).toHaveBeenCalledTimes(3);
});

it("réessaie après une erreur serveur sans publier à partir du cache", async () => {
  localStorage.setItem("choloto-auto-publication-admin", "true");
  history.mockRejectedValueOnce(new Error("hors ligne"));
  await open();
  expect(publish).not.toHaveBeenCalled();
  await visibility("visible");
  expect(history).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenCalledTimes(1);
  await visibility("visible");
  expect(history).toHaveBeenCalledTimes(2);
});

it("termine le contrôle en cours après activation et changement d’onglet sans le dupliquer", async () => {
  let complete!: () => void;
  history.mockReturnValueOnce(
    new Promise((resolve) => {
      complete = () => resolve({ docs: [] });
    }),
  );
  await open();
  await click("Tirages");
  await click("Auto");
  await click("Accueil");
  await visibility("hidden");
  await visibility("visible");
  expect(publish).not.toHaveBeenCalled();
  await act(async () => complete());
  expect(history).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledWith(proposal, true);
});

it("rattrape un contrôle automatique retardé par la mise en veille une seule fois", async () => {
  localStorage.setItem("choloto-auto-publication-admin", "true");
  await open();
  await visibility("hidden");
  await advance(interval - 1);
  vi.setSystemTime(Date.now() + interval);
  await visibility("visible");
  expect(history).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(history).toHaveBeenCalledTimes(2);
  await advance(interval - 1);
  expect(history).toHaveBeenCalledTimes(3);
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
