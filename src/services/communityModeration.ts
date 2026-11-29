import { callAdmin } from "./admin";
import { auth } from "./firebase";

export function moderate(action: string, fields: Record<string, unknown> = {}) {
  return callAdmin(
    "communityModeration",
    { action, ...fields },
    "northamerica-northeast1",
  );
}

export async function cleanExpiredCommunity(uid: string) {
  while (auth.currentUser?.uid === uid) {
    const result = await moderate("purgeExpired");
    if (result.hasMore !== true) return;
  }
}
