import {
  deleteField,
  doc,
  getDocFromServer,
  collection,
  serverTimestamp,
  runTransaction,
} from "firebase/firestore";
import {
  deleteObject,
  getBytes,
  getStorage,
  ref,
  uploadBytes,
} from "firebase/storage";
import { db } from "./firebase";

export const maxSeconds = 180;
const sampleRate = 24000;
const maxBytes = 950000;
export const sections = {
  favori: "Favori",
  soutni: "Soutni",
  boloto: "Boloto",
  mariage: "Mariage",
  chif3: "3 chiffres",
  chif4: "4 chiffres",
  extra: "Extra",
};
export type Section = keyof typeof sections;
export type AudioInfo = { id: string; duration_ms: number; wave: string };
export type Voice = {
  info: AudioInfo;
  bytes: Uint8Array;
  cues: Partial<Record<Section, number>>;
};

// Normalize imported files and MediaRecorder output locally. 40 kb/s mono
// keeps a three-minute MP3 below the Storage limit, including encoder padding.
export async function encodeVoice(blob: Blob): Promise<Voice> {
  if (!blob.size || blob.size > 32 * 1024 * 1024)
    throw new Error("Fichier vide ou supérieur à 32 Mo.");
  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
  if (decoded.duration > maxSeconds || decoded.duration < 0.1)
    throw new Error("Durée autorisée de 0,1 seconde à 3 minutes.");
  const context = new OfflineAudioContext(1, decoded.length, sampleRate);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  const samples = (await context.startRendering()).getChannelData(0);
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const encoder = new Mp3Encoder(1, sampleRate, 40);
  const peaks = new Float32Array(96);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < samples.length; i += 1152) {
    const pcm = new Int16Array(Math.min(1152, samples.length - i));
    for (let j = 0; j < pcm.length; j++) {
      const v = Math.min(1, Math.max(-1, samples[i + j]));
      pcm[j] = v * 32767;
      const bin = Math.floor(((i + j) * peaks.length) / samples.length);
      peaks[bin] = Math.max(peaks[bin], Math.abs(v));
    }
    parts.push(encoder.encodeBuffer(pcm));
    if (i % (1152 * 100) === 0)
      await new Promise((resolve) => setTimeout(resolve, 0));
  }
  parts.push(encoder.flush());
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  if (!bytes.length || bytes.length > maxBytes)
    throw new Error("Fichier audio trop volumineux.");
  const peak = Math.max(0.001, ...peaks);
  return {
    info: {
      id: crypto.randomUUID(),
      duration_ms: Math.round(decoded.duration * 1000),
      wave: btoa(
        String.fromCharCode(...peaks.map((v) => Math.round((255 * v) / peak))),
      ),
    },
    bytes,
    cues: {},
  };
}

function audioFile(predictionId: string, id: string) {
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(predictionId) ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(id)
  )
    throw new Error("Audio indisponible.");
  return ref(getStorage(), `vipAudio/${predictionId}/${id}.mp3`);
}

export async function loadVoice(
  predictionId: string,
  info: AudioInfo,
): Promise<Voice> {
  const snapshot = await getDocFromServer(
    doc(db, "prediction", predictionId, "vipAudio", "voice"),
  );
  const data = snapshot.data();
  const file = audioFile(predictionId, info.id);
  if (!data || data.id !== info.id || data.path !== file.fullPath)
    throw new Error("Audio indisponible. Rouvrez la publication.");
  const bytes = new Uint8Array(await getBytes(file, maxBytes + 1));
  if (!bytes.length || bytes.length > maxBytes)
    throw new Error("Fichier audio invalide.");
  return { info, bytes, cues: data.cues };
}

// Cleanup is best effort. Storage rules refuse deletion of an attached file,
// even when the server committed but the browser lost the acknowledgement.
async function discard(predictionId: string, id?: string) {
  if (!id) return;
  try {
    await deleteObject(audioFile(predictionId, id));
  } catch (error) {
    console.warn("Nettoyage du vocal VIP incomplet.", error);
  }
}

export async function saveWithVoice(
  predictionId: string | undefined,
  fields: Record<string, unknown>,
  voice: Voice | null,
  expectedVoiceId?: string | null,
) {
  const parent = predictionId
    ? doc(db, "prediction", predictionId)
    : doc(collection(db, "prediction"));
  const clip = doc(parent, "vipAudio", "voice");
  // Allocate a new object on every attempt, including retries and cue edits.
  const info = voice && { ...voice.info, id: crypto.randomUUID() };
  const file = info && audioFile(parent.id, info.id);
  if (file && voice) {
    await uploadBytes(file, voice.bytes, {
      contentType: "audio/mpeg",
      cacheControl: "private,no-store",
    });
  }

  let previous: string | undefined;
  try {
    previous = await runTransaction(db, async (tx) => {
      const current = predictionId ? (await tx.get(parent)).data() : undefined;
      if (
        predictionId &&
        expectedVoiceId !== undefined &&
        (current?.vip_audio?.id ?? null) !== expectedVoiceId
      ) {
        throw new Error("Le vocal a changé. Rouvrez la publication.");
      }
      // Keep the timestamp on edits. Creation triggers the existing notification.
      if (predictionId) {
        tx.update(parent, { ...fields, vip_audio: info ?? deleteField() });
      } else {
        tx.set(parent, {
          ...fields,
          date: serverTimestamp(),
          ...(info && { vip_audio: info }),
        });
      }
      if (voice && info && file) {
        tx.set(clip, { id: info.id, path: file.fullPath, cues: voice.cues });
      } else if (current?.vip_audio) {
        tx.delete(clip);
      }
      return current?.vip_audio?.id;
    });
  } catch (error) {
    await discard(parent.id, info?.id);
    throw error;
  }
  await discard(parent.id, previous);
}

export async function deleteWithVoice(id: string) {
  const parent = doc(db, "prediction", id);
  const previous = await runTransaction(db, async (tx) => {
    const current = (await tx.get(parent)).data();
    if (current?.vip_audio) tx.delete(doc(parent, "vipAudio", "voice"));
    tx.delete(parent);
    return current?.vip_audio?.id;
  });
  await discard(id, previous);
}
