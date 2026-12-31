import { StrictMode } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PublicationHistory } from "../pages/Publications";
import { loadVoice, saveWithVoice } from "../services/predictionAudio";

const info = { id: "revision1", duration_ms: 84000, wave: "QUJD" };
const saved = {
  info,
  bytes: Uint8Array.of(1, 2, 3),
  cues: { favori: 0, soutni: 32000 },
};
vi.mock("../services/firebase", () => ({ auth: {}, db: {} }));
vi.mock("../services/data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/data")>()),
  useCollection: () => ({
    loading: false,
    rows: [
      { id: "text-only", periode: "Midi" },
      { id: "recording", periode: "Matin", vip_audio: info },
    ],
  }),
}));
vi.mock("../services/predictionAudio", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/predictionAudio")>()),
  loadVoice: vi.fn(),
  saveWithVoice: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadVoice).mockResolvedValue(saved);
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  Object.assign(URL, {
    createObjectURL: vi.fn(() => "blob:vip"),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function button(name: string) {
  return screen.getByRole("button", { name });
}

function openAudio() {
  render(
    <StrictMode>
      <PublicationHistory kind="prediction" />
    </StrictMode>,
  );
  expect(loadVoice).not.toHaveBeenCalled();
  fireEvent.click(button("Audio · 1:24"));
}

it("opens only the selected recording and saves its cues without editing the prediction", async () => {
  openAudio();
  const player = await screen.findByLabelText<HTMLAudioElement>("Audio VIP");
  expect(loadVoice).toHaveBeenCalledExactlyOnceWith("recording", info);
  expect(button("Enregistrer")).toBeDisabled();
  fireEvent.click(button("Aller au repère Soutni à 0:32"));
  expect(player.currentTime).toBe(32);
  fireEvent.click(button("Mariage"));
  expect(screen.getByRole("alert")).toHaveTextContent("Un repère existe déjà");
  expect(button("Enregistrer")).toBeDisabled();
  player.currentTime = 43.25;
  fireEvent.click(button("Mariage"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(button("Aller au repère Mariage à 0:43")).toBeVisible();
  fireEvent.click(button("Effacer le repère Soutni"));
  player.currentTime = 1.75;
  fireEvent.click(button("Favori"));
  expect(screen.getByLabelText("Audio VIP")).toBe(player);
  fireEvent.click(button("Enregistrer"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saveWithVoice).toHaveBeenCalledExactlyOnceWith(
    "recording",
    {},
    { ...saved, cues: { favori: 1750, mariage: 43250 } },
    info.id,
  );
  expect(loadVoice).toHaveBeenCalledTimes(1);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:vip");
});

it("does not write when cues are restored or the editor is cancelled", async () => {
  openAudio();
  await screen.findByLabelText("Audio VIP");
  fireEvent.click(button("Effacer le repère Favori"));
  expect(button("Enregistrer")).toBeEnabled();
  fireEvent.click(button("Favori"));
  expect(button("Enregistrer")).toBeDisabled();
  fireEvent.click(button("Effacer le repère Soutni"));
  fireEvent.click(button("Annuler"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(saveWithVoice).not.toHaveBeenCalled();
});

it("allows retry after a failed load and retains the draft if saving fails", async () => {
  vi.mocked(loadVoice).mockRejectedValueOnce(new Error("Audio indisponible"));
  vi.mocked(saveWithVoice).mockRejectedValueOnce(
    new Error("Enregistrement impossible"),
  );
  openAudio();
  fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }));
  await screen.findByLabelText("Audio VIP");
  fireEvent.click(button("Effacer le repère Soutni"));
  fireEvent.click(button("Enregistrer"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enregistrement impossible",
  );
  expect(button("Soutni")).toHaveAttribute("aria-pressed", "false");
  expect(button("Enregistrer")).toBeEnabled();
  expect(loadVoice).toHaveBeenCalledTimes(2);
});
