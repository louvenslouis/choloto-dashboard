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
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase/firestore";

const dayMs = 86400000;
const inactiveStatuses = ["open", "treated"];
type RetentionCutoffs = { standard: Timestamp; awaitingReply: Timestamp };

export function isAwaitingSupportReply(conversation: DocumentData) {
  return (
    conversation.status !== "treated" &&
    conversation.status !== "deleting" &&
    conversation.last_sender_role === "user"
  );
}

function isExpired(data: DocumentData, cutoffs: RetentionCutoffs) {
  const cutoff = isAwaitingSupportReply(data)
    ? cutoffs.awaitingReply
    : cutoffs.standard;
  return (
    inactiveStatuses.includes(data.status) &&
    data.updated_at instanceof Timestamp &&
    data.updated_at.toMillis() <= cutoff.toMillis()
  );
}

// The same lock protects a manual deletion and a conversation selected by the
// retention scan. An intervening reply changes the parent and forces a reread.
export async function removeSupportConversation(
  ref: DocumentReference,
  auth: Auth,
  uid: string,
  cutoffs?: RetentionCutoffs,
) {
  const db = ref.firestore;
  if (auth.currentUser?.uid !== uid) return;
  const locked = await runTransaction(db, async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || auth.currentUser?.uid !== uid) return false;
    if (data.status === "deleting") return true;
    if (cutoffs && !isExpired(data, cutoffs)) return false;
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
  const now = Date.parse(token.issuedAtTime);
  const cutoffs = {
    standard: Timestamp.fromMillis(now - 15 * dayMs),
    awaitingReply: Timestamp.fromMillis(now - 60 * dayMs),
  };
  const conversations = collection(db, "support_conversations");
  const pending = query(
    conversations,
    where("status", "==", "deleting"),
    limit(20),
  );
  const expired = query(
    conversations,
    where("status", "in", inactiveStatuses),
    where("updated_at", "<=", cutoffs.standard),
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
        if (candidates === expired && !isExpired(candidate.data(), cutoffs))
          continue;
        try {
          await removeSupportConversation(candidate.ref, auth, uid, cutoffs);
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
