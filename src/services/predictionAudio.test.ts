import { beforeEach, expect, it, vi } from "vitest";
import {
  deleteWithVoice,
  encodeVoice,
  loadVoice,
  saveWithVoice,
} from "./predictionAudio";

const backend = vi.hoisted(() => ({
  set: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  commit: vi.fn(),
  get: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("./firebase", () => ({ db: "demo-choloto" }));
vi.mock("firebase/storage", () => ({
  getStorage: () => "demo-choloto",
  ref: (_: unknown, fullPath: string) => ({ fullPath }),
  uploadBytes: backend.upload,
  getBytes: backend.download,
  deleteObject: backend.remove,
}));
vi.mock("firebase/firestore", () => ({
  runTransaction: async (
    _: unknown,
    run: (tx: typeof backend) => Promise<unknown>,
  ) => {
    const previous = await run(backend);
    await backend.commit();
    return previous;
  },
  getDocFromServer: backend.get,
  collection: () => ({ path: "prediction" }),
  doc: (base: { path?: string }, ...segments: string[]) => {
    const path = [base.path, ...(segments.length ? segments : ["new"])]
      .filter(Boolean)
      .join("/");
    return { path, id: path.split("/").at(-1) };
  },
  deleteField: () => "DELETE",
  serverTimestamp: () => "SERVER_TIME",
}));
const info = { id: "evening", duration_ms: 84000, wave: "QUJD" };
const voice = {
  info,
  bytes: Uint8Array.from([1, 2, 3]),
  cues: { favori: 0, soutni: 32000 },
};
const fields = { created_by: "owner", periode: "Soir", pourcentage: 80 };
const oldFile = { fullPath: "vipAudio/old/evening.mp3" };

beforeEach(() => {
  vi.resetAllMocks();
  backend.get.mockResolvedValue({ data: () => ({ vip_audio: info }) });
});

it("uploads an MP3 before publishing the prediction, then loads it from Storage", async () => {
  await saveWithVoice(undefined, fields, voice);
  const revision = backend.set.mock.calls[0][1].vip_audio;
  const path = "vipAudio/new/" + revision.id + ".mp3";
  expect(backend.upload).toHaveBeenCalledWith({ fullPath: path }, voice.bytes, {
    contentType: "audio/mpeg",
    cacheControl: "private,no-store",
  });
  expect(backend.upload).toHaveBeenCalledBefore(backend.set);
  expect(backend.set).toHaveBeenNthCalledWith(
    1,
    { path: "prediction/new", id: "new" },
    {
      ...fields,
      date: "SERVER_TIME",
      vip_audio: { ...info, id: revision.id },
    },
  );
  const [child, data] = backend.set.mock.calls[1];
  expect(child.path).toBe("prediction/new/vipAudio/voice");
  expect(data).toEqual({ id: revision.id, path, cues: voice.cues });
  expect(backend.commit).toHaveBeenCalledTimes(1);
  backend.get.mockResolvedValue({ data: () => data });
  backend.download.mockResolvedValue(voice.bytes.buffer);
  expect(await loadVoice("new", revision)).toEqual({
    ...voice,
    info: revision,
  });
  expect(backend.download).toHaveBeenCalledWith({ fullPath: path }, 950001);
  await expect(loadVoice("new", info)).rejects.toThrow("indisponible");
  await expect(loadVoice("other", revision)).rejects.toThrow("indisponible");
  expect(backend.download).toHaveBeenCalledTimes(1);
});

it("replaces a clip without changing date, removes only the old file after commit", async () => {
  await saveWithVoice("old", fields, voice);
  const revision = backend.update.mock.calls[0][1].vip_audio;
  expect(revision.id).not.toBe(info.id);
  expect(backend.update.mock.calls[0][1]).toEqual({
    ...fields,
    vip_audio: revision,
  });
  expect(backend.set.mock.calls[0][0].path).toBe(
    "prediction/old/vipAudio/voice",
  );
  expect(backend.remove).toHaveBeenCalledWith(oldFile);
  expect(backend.commit).toHaveBeenCalledBefore(backend.remove);
});

it("detaches the marker and removes the file", async () => {
  await saveWithVoice("old", fields, null);
  expect(backend.update.mock.calls[0][1]).toEqual({
    ...fields,
    vip_audio: "DELETE",
  });
  expect(backend.delete.mock.calls[0][0].path).toBe(
    "prediction/old/vipAudio/voice",
  );
  expect(backend.remove).toHaveBeenCalledWith(oldFile);
  expect(backend.upload).not.toHaveBeenCalled();
});

it("deletes both documents before removing the file", async () => {
  await deleteWithVoice("old");
  expect(backend.delete.mock.calls.map(([ref]) => ref.path)).toEqual([
    "prediction/old/vipAudio/voice",
    "prediction/old",
  ]);
  expect(backend.remove).toHaveBeenCalledWith(oldFile);
  expect(backend.commit).toHaveBeenCalledBefore(backend.remove);
});

it("keeps the old file if upload or Firestore commit fails", async () => {
  backend.upload.mockRejectedValueOnce(new Error("upload"));
  await expect(saveWithVoice("old", fields, voice)).rejects.toThrow("upload");
  expect(backend.commit).not.toHaveBeenCalled();
  expect(backend.remove).not.toHaveBeenCalled();
  backend.commit.mockRejectedValueOnce(new Error("offline"));
  await expect(saveWithVoice("old", fields, voice)).rejects.toThrow("offline");
  expect(backend.remove).toHaveBeenCalledExactlyOnceWith(
    backend.upload.mock.calls[1][0],
  );
  expect(backend.remove).not.toHaveBeenCalledWith(oldFile);
});

it("rejects an empty file before decoding", async () => {
  await expect(encodeVoice(new Blob([]))).rejects.toThrow("vide");
});

it("updates only the audio revision when saving new markers on a published prediction", async () => {
  const edited = { ...voice, cues: { favori: 0, extra: 83000 } };
  await saveWithVoice("old", {}, edited, info.id);
  const revision = backend.update.mock.calls[0][1].vip_audio;
  expect(revision.id).not.toBe(info.id);
  expect(backend.update).toHaveBeenCalledExactlyOnceWith(
    { path: "prediction/old", id: "old" },
    { vip_audio: revision },
  );
  expect(backend.set.mock.calls[0][1].cues).toEqual(edited.cues);
  expect(backend.upload.mock.calls[0][1]).toBe(voice.bytes);
  expect(backend.commit).toHaveBeenCalledBefore(backend.remove);
  expect(backend.remove).toHaveBeenCalledExactlyOnceWith(oldFile);
});

it("refuses stale markers if the recording was replaced or removed during editing", async () => {
  for (const current of [{ vip_audio: { id: "newer" } }, {}, undefined]) {
    backend.get.mockResolvedValueOnce({ data: () => current });
    await expect(saveWithVoice("old", {}, voice, info.id)).rejects.toThrow(
      "Le vocal a changé",
    );
    expect(backend.remove).toHaveBeenLastCalledWith(
      backend.upload.mock.lastCall![0],
    );
  }
  expect(backend.commit).not.toHaveBeenCalled();
  expect(backend.update).not.toHaveBeenCalled();
  expect(backend.set).not.toHaveBeenCalled();
  expect(backend.remove).not.toHaveBeenCalledWith(oldFile);
});
