import { adminCallableUrl, auth } from "./firebase";

export async function callAdmin(
  name: string,
  data: Record<string, unknown>,
  region = "us-central1",
  signal?: AbortSignal,
) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Reconnectez-vous.");
  const response = await fetch(adminCallableUrl(name, region), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ data }),
    signal,
  });
  const payload = await response.json();
  if (!response.ok || payload.error)
    throw new Error(payload.error?.message || "Le serveur ne répond pas.");
  return payload.data ?? payload.result;
}
