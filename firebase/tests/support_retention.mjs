// Run under the demo project's Auth and Firestore emulators with Node 22+:
// node --experimental-strip-types firebase/tests/support_retention.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
} from "firebase/auth";
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  query,
  serverTimestamp,
  terminate,
  Timestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  cleanInactiveConversations,
  removeSupportConversation,
} from "../../src/services/supportRetention.ts";

const projectId = "demo-choloto";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
const host = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
for (const address of [host, authHost])
  assert.match(address ?? "", /^(localhost|127\.0\.0\.1):\d+$/);
const [hostname, port] = host.split(":");
const app = initializeApp({ projectId, apiKey: "demo-only" });
const seedApp = initializeApp({ projectId, apiKey: "demo-only" }, "seed");
const auth = getAuth(app);
connectAuthEmulator(auth, "http://" + authHost, { disableWarnings: true });
const db = getFirestore(app),
  seed = getFirestore(seedApp);
connectFirestoreEmulator(db, hostname, Number(port));
connectFirestoreEmulator(seed, hostname, Number(port), {
  mockUserToken: "owner",
});

try {
  // The verified admin role is attached inside the Auth emulator only.
  const { user } = await createUserWithEmailAndPassword(
    auth,
    randomUUID() + "@example.test",
    "demo-password",
  );
  const grant = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer owner",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        localId: user.uid,
        customAttributes: JSON.stringify({ admin: true }),
      }),
    },
  );
  assert.equal(grant.status, 200);
  const token = await user.getIdTokenResult(true);
  assert.equal(token.claims.admin, true);
  const now = Date.parse(token.issuedAtTime);
  const daysAgo = (days) => Timestamp.fromMillis(now - days * 86400000);
  const cutoff = daysAgo(15),
    waitingCutoff = daysAgo(60);
  const old = daysAgo(61),
    recent = daysAgo(1);
  const guest = randomUUID();
  const waitingGuest = randomUUID();
  const fixtures = [
    ["open-old", "open", old, 15],
    [guest, "treated", daysAgo(16), 3],
    [waitingGuest, "open", daysAgo(59), 2],
    ["waiting-at-15", "open", cutoff, 2],
    ["waiting-at-60", "open", waitingCutoff, 2],
    ["answered-at-15", "open", cutoff, 2, "admin"],
    ["answered-recent", "open", daysAgo(14), 2, "admin"],
    ["boundary", "treated", cutoff, 1],
    ["open-recent", "open", recent, 2],
    ["treated-recent", "treated", recent, 1],
    ["interrupted", "deleting", recent, 4],
    ["empty", "open", old, 0],
    ["active-during-scan", "open", old, 1],
    ...Array.from({ length: 21 }, (_, i) => ["paged-" + i, "open", old, 0]),
  ];
  const batch = writeBatch(seed);
  for (const [id, status, updated_at, count, role = "user"] of fixtures) {
    const ref = doc(seed, "support_conversations", id);
    batch.set(ref, {
      user_uid: id,
      topic: "subscription",
      status,
      created_at: old,
      updated_at,
      last_message: "Message",
      last_message_id: "m0",
      last_sender_role: role,
      ...(id === guest || id === waitingGuest ? { guest_access: true } : {}),
    });
    for (let i = 0; i < count; i++) {
      const message = doc(ref, "messages", "m" + i);
      const type = i % 2 === 0 ? "image" : "audio";
      batch.set(message, {
        sender_uid: role === "admin" ? user.uid : id,
        sender_role: role,
        text: "Message",
        attachment_type: type,
        ...(i === 2 ? {} : { created_at: updated_at }),
      });
      batch.set(doc(message, "attachments", type), { base64: "YQ==" });
    }
  }
  await batch.commit();
  // Replay the real race between candidate selection and the first delete.
  const candidates = await getDocsFromServer(
    query(
      collection(db, "support_conversations"),
      where("updated_at", "<=", cutoff),
    ),
  );
  const changed = candidates.docs.find(
    (x) => x.id === "active-during-scan",
  ).ref;
  const reply = writeBatch(db);
  reply.set(doc(changed, "messages", "new"), {
    sender_uid: user.uid,
    sender_role: "admin",
    text: "Réponse",
    created_at: serverTimestamp(),
  });
  reply.update(changed, {
    status: "open",
    last_message_id: "new",
    last_sender_role: "admin",
    last_message: "Réponse",
    updated_at: serverTimestamp(),
  });
  await reply.commit();
  const cutoffs = { standard: cutoff, awaitingReply: waitingCutoff };
  await removeSupportConversation(changed, auth, user.uid, cutoffs);
  // Recheck the longer deadline inside the transaction even with a stale candidate.
  const stillWaiting = doc(db, "support_conversations", waitingGuest);
  await removeSupportConversation(stillWaiting, auth, user.uid, cutoffs);
  assert.ok((await getDocFromServer(stillWaiting)).exists());
  assert.ok((await getDocFromServer(doc(changed, "messages", "m0"))).exists());

  await Promise.all([
    cleanInactiveConversations(db, auth, user.uid),
    cleanInactiveConversations(db, auth, user.uid),
  ]);
  for (const [id, , , count] of fixtures) {
    const retained = [
      waitingGuest,
      "waiting-at-15",
      "answered-recent",
      "open-recent",
      "treated-recent",
      "active-during-scan",
    ].includes(id);
    const ref = doc(seed, "support_conversations", id);
    assert.equal((await getDocFromServer(ref)).exists(), retained, ref.path);
    for (let i = 0; i < count; i++) {
      const message = doc(ref, "messages", "m" + i);
      for (const item of [
        message,
        doc(message, "attachments", i % 2 === 0 ? "image" : "audio"),
      ]) {
        assert.equal(
          (await getDocFromServer(item)).exists(),
          retained,
          item.path,
        );
      }
    }
  }
  assert.ok((await getDocFromServer(doc(changed, "messages", "new"))).exists());
  console.log(
    "Support retention passed: 60 days awaiting a reply, 15 days answered or treated, guest, media, pagination, interrupted deletion, concurrent runs and fresh replies.",
  );
} finally {
  await Promise.all([terminate(db), terminate(seed)]);
  await Promise.all([deleteApp(app), deleteApp(seedApp)]);
}
