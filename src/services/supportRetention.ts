import type { Auth } from "firebase/auth";
import {
  collection,
  doc,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  startAfter,
  Timestamp,
  where,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase/firestore";

const retentionMs = 15 * 86400000;
const inactiveStatuses = ["open", "treated"];

// The same lock protects a manual deletion and a conversation selected by the
// retention scan. An intervening reply changes the parent and forces a reread.
export async function removeSupportConversation(
  ref: DocumentReference,
  auth: Auth,
  uid: string,
  cutoff?: Timestamp,
) {
  const db = ref.firestore;
  if (auth.currentUser?.uid !== uid) return;
  const locked = await runTransaction(db, async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || auth.currentUser?.uid !== uid) return false;
    if (data.status === "deleting") return true;
    if (
      cutoff &&
      (!inactiveStatuses.includes(data.status) ||
        !(data.updated_at instanceof Timestamp) ||
        data.updated_at.toMillis() > cutoff.toMillis())
    ) {
      return false;
    }
    tx.update(ref, { status: "deleting" });
    return true;
  });
  if (!locked) return;

  while (auth.currentUser?.uid === uid) {
    const finished = await runTransaction(db, async (tx) => {
      if ((await tx.get(ref)).data()?.status !== "deleting") return true;
      // Read from the server while the parent is locked. If another tab
      // finishes and a new conversation reuses the path, the transaction retries.
      // Six messages keep a batch of full-size image/audio attachments below 10 MiB.
      const page = await getDocsFromServer(
        query(collection(ref, "messages"), limit(6)),
      );
      if (auth.currentUser?.uid !== uid) return true;
      if (page.empty) {
        tx.delete(ref);
        return true;
      }
      for (const message of page.docs) {
        tx.delete(doc(message.ref, "attachments", "image"));
        tx.delete(doc(message.ref, "attachments", "audio"));
        tx.delete(message.ref);
      }
      return false;
    });
    if (finished) return;
  }
}

export async function cleanInactiveConversations(
  db: Firestore,
  auth: Auth,
  uid: string,
) {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return;
  // A freshly issued token supplies server time even when the admin's clock is ahead.
  const token = await user.getIdTokenResult(true);
  const cutoff = Timestamp.fromMillis(
    Date.parse(token.issuedAtTime) - retentionMs,
  );
  const conversations = collection(db, "support_conversations");
  const pending = query(
    conversations,
    where("status", "==", "deleting"),
    limit(20),
  );
  const expired = query(
    conversations,
    where("status", "in", inactiveStatuses),
    where("updated_at", "<=", cutoff),
    limit(20),
  );
  let firstError;
  for (const candidates of [pending, expired]) {
    let cursor: QueryDocumentSnapshot | undefined;
    while (auth.currentUser?.uid === uid) {
      const page = await getDocsFromServer(
        cursor ? query(candidates, startAfter(cursor)) : candidates,
      );
      for (const candidate of page.docs) {
        if (auth.currentUser?.uid !== uid) return;
        try {
          await removeSupportConversation(candidate.ref, auth, uid, cutoff);
        } catch (error) {
          firstError ??= error;
        }
      }
      if (page.size < 20) break;
      cursor = page.docs[page.size - 1];
    }
  }
  if (firstError) throw firstError;
}
