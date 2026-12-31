import { adminCallableUrl, auth } from "./firebase";

export function communityMediaUrl(id: string) {
  const endpoint = adminCallableUrl(
    "communityMedia",
    "northamerica-northeast1",
  );
  return `${endpoint}?id=${encodeURIComponent(id)}`;
}

// Keep credentials out of URLs, including the native image and audio sources.
export async function loadModerationMedia(
  id: string,
  media: "image" | "voice",
  signal: AbortSignal,
) {
  const user = auth.currentUser;
  const token = await user?.getIdToken();
  if (!token || user !== auth.currentUser) throw new Error("Session expirée.");
  const response = await fetch(communityMediaUrl(id), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal,
  });
  const expected = media === "voice" ? "audio/wav" : "image/jpeg";
  if (
    !response.ok ||
    response.headers.get("Content-Type")?.split(";")[0] !== expected
  )
    throw new Error("Média indisponible.");
  return response.blob();
}
