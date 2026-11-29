import {
  Bytes,
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  type Transaction,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import { dateLabel, type Row } from "./data";
import { downloadReceiptPdf, receiptBytes } from "./receipt";

function receiptFile(transactionId: string) {
  return doc(db, "payment_transactions", transactionId, "files", "receipt");
}

// Call before staging other writes. Firestore retries the entire payment and
// message together if the profile or conversation changes before commit.
export async function addSupportReceipt(
  tx: Transaction,
  row: Row,
  messageId: string,
  historical = false,
) {
  const uid = row.user_uid ?? row.user_ref?.id;
  if (!uid || (row.user_ref && row.user_ref.path !== `user/${uid}`))
    throw new Error("Le membre de ce paiement est introuvable.");
  const chat = doc(db, "support_conversations", uid);
  const message = doc(db, "support_conversations", uid, "messages", messageId);
  const conversation = await tx.get(chat);
  const data = conversation.data();
  if (
    data &&
    (data.user_uid !== uid || data.guest_access || data.status === "deleting")
  )
    throw new Error(
      "La conversation de ce membre est indisponible. Réessayez.",
    );
  const file = receiptFile(row.id);
  if (historical) {
    const existing = await tx.get(message);
    if (existing.exists()) {
      if (
        existing.data().receipt_id === row.id &&
        existing.data().sender_role === "admin"
      )
        return;
      throw new Error("Ce message existe déjà.");
    }
  }
  if (!historical || !(await tx.get(file)).exists()) {
    const pdf = await receiptBytes(row);
    if (!pdf.length || pdf.length > 900000)
      throw new Error("Le reçu PDF est trop volumineux.");
    tx.set(file, { pdf: Bytes.fromUint8Array(pdf) });
  }
  const amount =
    row.amount == null
      ? ""
      : [Number(row.amount).toLocaleString("fr-FR"), row.currency]
          .filter(Boolean)
          .join(" ");
  const title = historical ? "Reçu de paiement" : "Abonnement renouvelé";
  const text = [
    title,
    amount,
    row.new_end_sub && `Échéance du ${dateLabel(row.new_end_sub)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const summary = {
    status: "open",
    updated_at: serverTimestamp(),
    last_message: text,
    last_message_id: messageId,
    last_sender_role: "admin",
  };
  if (conversation.exists()) tx.update(chat, summary);
  else
    tx.set(chat, {
      user_uid: uid,
      topic: "subscription",
      created_at: serverTimestamp(),
      ...(row.user_email && { user_email: row.user_email }),
      ...(row.user_display_name && {
        user_display_name: row.user_display_name,
      }),
      ...summary,
    });
  tx.set(message, {
    text,
    sender_role: "admin",
    sender_uid: auth.currentUser!.uid,
    created_at: serverTimestamp(),
    attachment_type: "pdf",
    receipt_id: row.id,
  });
}

export async function sendHistoricalReceipt(
  transactionId: string,
  messageId: string,
) {
  await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(
      doc(db, "payment_transactions", transactionId),
    );
    const data = snapshot.data();
    if (!data || ["adjustment", "cancellation"].includes(data.transaction_type))
      throw new Error("Ce paiement ne dispose pas de reçu à envoyer.");
    await addSupportReceipt(
      tx,
      { ...data, id: transactionId },
      messageId,
      true,
    );
  });
}

export async function downloadSupportReceipt(transactionId: string) {
  const file = (await getDocFromServer(receiptFile(transactionId))).data()?.pdf;
  if (!(file instanceof Bytes)) throw new Error("Le reçu est indisponible.");
  downloadReceiptPdf(file.toUint8Array(), `CH-${transactionId}`);
}
