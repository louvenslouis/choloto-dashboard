import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
  where,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
} from "firebase/firestore";

const day = 86400000;
const size = 30;
const children = ["body", "comments", "likes", "proofs", "reports", "review"];
type Fields = Record<string, unknown>;
export type CommunityAuthor = { uid: string; name?: string; contact?: string };
type Row = { id: string; author?: CommunityAuthor; [key: string]: unknown };
type Result = { items: Row[]; nextCursor: string | null; serverTime: number };
function authorFields(uid: unknown) {
  if (typeof uid !== "string" || !uid || uid.includes("/"))
    return { authorRef: null };
  return { authorRef: uid.slice(0, 8), author: { uid } };
}
function profileText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
async function digest(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function stamp(ms: number) {
  return Timestamp.fromMillis(ms);
}
function active(s: DocumentSnapshot, now: number) {
  return (
    s.exists() && !s.get("removed") && s.get("createdAt").toMillis() + day > now
  );
}
function total(ref: Query) {
  return getCountFromServer(ref).then((s) => s.data().count);
}
function visibleComments(ref: DocumentReference) {
  return query(collection(ref, "comments"), where("createdAt", ">", stamp(0)));
}

// Each visited document advances the cursor, even when a report is resolved
// or a post expires while the moderator is paging.
async function list(
  source: Query,
  field: string,
  cursor: unknown,
  now: number,
  row: (item: DocumentSnapshot) => Promise<Row | null>,
): Promise<Result> {
  const ordered = query(
    source,
    orderBy(field, "desc"),
    orderBy(documentId(), "desc"),
  );
  const items: Row[] = [];
  let after = typeof cursor === "string" ? cursor : null;
  for (;;) {
    const page = await getDocsFromServer(
      query(
        ordered,
        ...(after ? [startAfter(...decodeCursor(after))] : []),
        limit(size + 1),
      ),
    );
    for (const item of page.docs) {
      if (items.length === size)
        return { items, nextCursor: after, serverTime: now };
      const value = await row(item);
      if (value) items.push(value);
      const ts = item.get(field) as Timestamp;
      after = JSON.stringify([ts.seconds, ts.nanoseconds, item.id]);
    }
    if (page.size <= size) return { items, nextCursor: null, serverTime: now };
  }
}
function decodeCursor(value: string) {
  const [sec, nanos, id] = JSON.parse(value);
  return [new Timestamp(sec, nanos), id];
}

export class CommunityModerationStore {
  private db: Firestore;
  constructor(db: Firestore) {
    this.db = db;
  }
  private post(id: unknown) {
    if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
      throw new Error("Publication introuvable.");
    return doc(this.db, "communityFeed", id);
  }
  async list(action: string, fields: Fields, now: number): Promise<Result> {
    const page = await this.listPage(action, fields, now);
    const uids = new Set(
      page.items.flatMap(({ author }) => (author ? [author.uid] : [])),
    );
    if (!uids.size) return page;

    // One lookup per page (at most 30 distinct accounts). Only the dashboard
    // receives these fields, never the public content or the archive.
    const profiles = await getDocsFromServer(
      query(collection(this.db, "user"), where(documentId(), "in", [...uids])),
    ).catch(() => null);
    // Keep moderation available by UID if the directory is unavailable.
    if (!profiles) return page;
    const byUid = new Map(
      profiles.docs.map((profile) => [profile.id, profile.data()]),
    );
    for (const { author } of page.items) {
      if (!author) continue;
      const profile = byUid.get(author.uid);
      if (!profile || ("uid" in profile && profile.uid !== author.uid))
        continue;
      const name = profileText(profile.display_name);
      const contact =
        profileText(profile.email) || profileText(profile.phone_number);
      if (name) author.name = name;
      if (contact) author.contact = contact;
    }
    return page;
  }
  private async listPage(
    action: string,
    fields: Fields,
    now: number,
  ): Promise<Result> {
    if (action === "suspensions")
      return list(
        query(
          collection(this.db, "communityBans"),
          where("until", ">", stamp(now)),
        ),
        "until",
        fields.cursor,
        now,
        async (item) => ({
          id: item.id,
          author: { uid: item.id },
          until: item.get("until").toMillis(),
          startedAt: item.get("startedAt").toMillis(),
        }),
      );
    if (action === "comments") {
      const post = this.post(fields.id);
      const parent = await getDocFromServer(post);
      if (!active(parent, now)) throw new Error("Publication indisponible.");
      return list(
        visibleComments(post),
        "createdAt",
        fields.cursor,
        now,
        async (item) => {
          return {
            id: item.id,
            text: item.get("text"),
            createdAt: item.get("createdAt").toMillis(),
            expiresAt: parent.get("createdAt").toMillis() + day,
            ...authorFields(item.get("uid")),
            commentCount: 0,
            reportCount: 0,
            reportVersion: 0,
          };
        },
      );
    }
    if (action !== "posts") throw new Error("Action inconnue.");
    return list(
      query(
        collection(this.db, "communityFeed"),
        where("createdAt", ">", stamp(now - day)),
      ),
      "createdAt",
      fields.cursor,
      now,
      async (item) => {
        if (!active(item, now)) return null;
        const ref = item.ref;
        const [reports, review] = await Promise.all([
          total(collection(ref, "reports")),
          getDocFromServer(doc(ref, "review", "reports")),
        ]);
        const outstanding = Math.max(
          0,
          reports - (review.data()?.resolvedCount ?? 0),
        );
        if (fields.reported && !outstanding) return null;
        const [body, commentCount] = await Promise.all([
          getDocFromServer(doc(ref, "body", "post")),
          total(visibleComments(ref)),
        ]);
        if (!body.exists()) return null;
        return {
          id: ref.id,
          text:
            body.get("text") === body.get("mediaFallback")
              ? ""
              : body.get("text"),
          media: body.get("media"),
          // A suspended author's post is still available for moderation.
          // Its root is marked null until the suspension is lifted.
          restrictedMedia: item.get("removed") === null,
          createdAt: item.get("createdAt").toMillis(),
          expiresAt: item.get("createdAt").toMillis() + day,
          ...authorFields(body.get("uid")),
          commentCount,
          reportCount: outstanding,
          reportVersion: reports,
        };
      },
    );
  }
  async decide(action: string, fields: Fields, now: number) {
    if (action === "lift") {
      const ref = doc(this.db, "communityBans", String(fields.id));
      await runTransaction(this.db, async (tx) => {
        const ban = await tx.get(ref);
        if (!ban.exists()) return;
        if (ban.get("until").toMillis() !== fields.until)
          throw new Error("La suspension a changé.");
        tx.delete(ref);
      });
      return;
    }
    const post = this.post(fields.id);
    const commentId =
      typeof fields.commentId === "string" ? fields.commentId : undefined;
    await runTransaction(this.db, async (tx) => {
      const parent = await tx.get(post);
      if (!active(parent, now)) throw new Error("Publication indisponible.");
      const comment = commentId ? doc(post, "comments", commentId) : null;
      if (comment && !(await tx.get(comment)).data()?.text)
        throw new Error("Commentaire indisponible.");
      if (action === "remove") {
        if (comment) tx.set(comment, { removed: true });
        else {
          tx.update(post, { removed: true });
          tx.delete(doc(post, "body", "post"));
        }
      } else if (action === "resolve") {
        const resolved = doc(post, "review", "reports");
        const previous = await tx.get(resolved);
        const reports = await total(collection(post, "reports"));
        if (
          reports !== fields.reportVersion ||
          reports <= (previous.data()?.resolvedCount ?? 0)
        )
          throw new Error("Les signalements ont changé.");
        tx.set(resolved, { resolvedCount: reports });
      } else if (action === "suspend") {
        const uid = (await tx.get(comment ?? doc(post, "body", "post"))).data()
          ?.uid as string | undefined;
        const days = Number(fields.days);
        if (!uid || !Number.isSafeInteger(days) || days < 1)
          throw new Error("Suspension invalide.");
        const ban = doc(this.db, "communityBans", uid);
        if ((await tx.get(ban)).data()?.until?.toMillis() > now)
          throw new Error("Suspension déjà active.");
        tx.set(ban, {
          startedAt: serverTimestamp(),
          until: stamp(now + days * day),
        });
      } else throw new Error("Action inconnue.");
    });
  }

  async purge(now: number, stillAdmin: () => boolean) {
    const feed = collection(this.db, "communityFeed");
    for (const condition of [
      where("removed", "==", true),
      where("createdAt", "<=", stamp(now - day)),
    ]) {
      while (stillAdmin()) {
        const page = await getDocsFromServer(query(feed, condition, limit(12)));
        for (const item of page.docs) {
          if (!stillAdmin()) return;
          await this.purgePost(item.ref, now, stillAdmin);
        }
        if (page.size < 12) break;
      }
    }
  }
  private async purgePost(
    post: DocumentReference,
    now: number,
    stillAdmin: () => boolean,
  ) {
    // Freeze all public writes before counting. The receipt and root survive
    // partial cleanup so two tabs or a later visit cannot double-count.
    const frozen = await runTransaction(this.db, async (tx) => {
      const data = await tx.get(post);
      if (!data.exists() || active(data, now)) return false;
      if (!data.get("removed")) tx.update(post, { removed: true });
      return true;
    });
    if (!frozen || !stillAdmin()) return;
    const archive = doc(
      this.db,
      "communityArchives",
      await digest("community-stats:" + post.id),
    );
    if (!(await getDocFromServer(archive)).exists()) {
      const [likes, comments, reports] = await Promise.all([
        total(query(collection(post, "likes"), where("liked", "==", true))),
        total(collection(post, "comments")),
        total(collection(post, "reports")),
      ]);
      await runTransaction(this.db, async (tx) => {
        const [receipt, parent] = await Promise.all([
          tx.get(archive),
          tx.get(post),
        ]);
        if (receipt.exists() || !parent.exists()) return;
        tx.set(archive, {
          publicationDay: parent
            .get("createdAt")
            .toDate()
            .toISOString()
            .slice(0, 10),
          publications: 1,
          likes,
          comments,
          reports,
        });
      });
    }
    for (const child of children) {
      while (stillAdmin()) {
        const page = await getDocsFromServer(
          query(collection(post, child), limit(250)),
        );
        if (page.empty) break;
        const batch = writeBatch(this.db);
        for (const item of page.docs) batch.delete(item.ref);
        await batch.commit();
        if (page.size < 250) break;
      }
      if (!stillAdmin()) return;
    }
    const batch = writeBatch(this.db);
    batch.delete(post);
    await batch.commit();
  }
}
