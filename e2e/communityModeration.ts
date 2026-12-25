// UI fixture only. The Firebase emulator suite exercises the actual Firestore store.
export const communityMediaUrl = (id: string) =>
  "/fixture/community-media?id=" + id;
export async function moderate(
  action: string,
  fields: Record<string, unknown> = {},
) {
  const response = await fetch("/fixture/community-actions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer fixture-token",
    },
    body: JSON.stringify({ data: { action, ...fields } }),
  });
  return (await response.json()).result;
}
export async function cleanExpiredCommunity() {
  await moderate("purgeExpired");
}
