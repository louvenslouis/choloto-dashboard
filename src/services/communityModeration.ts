import { adminCallableUrl, auth, db } from "./firebase";
import { CommunityModerationStore } from "./communityStore";

const store = new CommunityModerationStore(db);
export function communityMediaUrl(id: string) {
  const url = new URL(
    adminCallableUrl("communityMedia", "northamerica-northeast1"),
  );
  url.searchParams.set("id", id);
  return url.href;
}

async function serverNow() {
  const user = auth.currentUser;
  if (!user) throw new Error("Accès administrateur requis.");
  const token = await user.getIdTokenResult(true);
  return Date.parse(token.issuedAtTime);
}

export async function moderate(
  action: string,
  fields: Record<string, unknown> = {},
) {
  const now = await serverNow();
  if (["posts", "comments", "suspensions"].includes(action)) {
    const started = performance.now();
    const result = await store.list(action, fields, now);
    return {
      ...result,
      serverTime: now + Math.ceil(performance.now() - started),
    };
  }
  await store.decide(action, fields, now);
  return { items: [], nextCursor: null, serverTime: now };
}

export async function cleanExpiredCommunity(uid: string) {
  const stillAdmin = () => auth.currentUser?.uid === uid;
  if (stillAdmin()) await store.purge(await serverNow(), stillAdmin);
}
