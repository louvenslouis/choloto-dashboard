// Run with Node 22 under the demo Firestore emulator and the mobile app's rules.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { initializeApp, deleteApp } from "firebase/app";
import {
  getFirestore,
  connectFirestoreEmulator,
  terminate,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  setDoc,
  writeBatch,
  Timestamp,
  serverTimestamp,
} from "firebase/firestore";
import { CommunityModerationStore } from "../../src/services/communityStore.ts";

const projectId = "demo-choloto";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(
  process.env.FIRESTORE_EMULATOR_HOST,
  /^(127\.0\.0\.1|localhost):\d+$/,
);
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
const sessions = [];
function connect(name, token) {
  const app = initializeApp({ projectId, apiKey: "demo" }, name),
    db = getFirestore(app);
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: token });
  sessions.push({ app, db });
  return db;
}
const moderator = connect("moderator", { sub: "demo-admin", admin: true });
const member = connect("member", {
  sub: "direct-member",
  firebase: { sign_in_provider: "password" },
});
const commenter = connect("commenter", {
  sub: "direct-member-2",
  firebase: { sign_in_provider: "password" },
});
const guest = connect("guest", null);
const seed = connect("seed", "owner");
const store = new CommunityModerationStore(moderator);
const sha = (value) => createHash("sha256").update(value).digest("hex");
const day = 86400000,
  now = Date.now();
const id = sha("moderation integration"),
  cid = sha("comment"),
  actor = "direct-member",
  commenterId = "direct-member-2";
const path = "communityFeed/" + id;
const target = (id) => doc(seed, "communityFeed", id);
async function exists(ref) {
  return (await getDocFromServer(ref)).exists();
}
try {
  const author = {
    uid: actor,
    name: "Mireille Jean",
    contact: "mireille@example.com",
  };
  const replyAuthor = {
    uid: commenterId,
    name: "Paul Louis",
    contact: "paul@example.com",
  };
  const profile = doc(member, "user", actor);
  assert.equal(await exists(profile), false);
  await setDoc(profile, {
    uid: actor,
    display_name: author.name,
    email: author.contact,
    phone_number: "not returned",
    community_hidden_authors: ["private"],
  });
  // Legacy profile with no uid field, same eight-character prefix as the publisher.
  const legacy = doc(commenter, "user", commenterId);
  assert.equal(await exists(legacy), false);
  await setDoc(legacy, {
    display_name: replyAuthor.name,
    email: replyAuthor.contact,
  });
  for (const reader of [member, guest]) {
    await assert.rejects(getDocFromServer(doc(reader, "user", commenterId)), {
      code: "permission-denied",
    });
  }
  const post = doc(member, path);
  const batch = writeBatch(member);
  batch.set(post, { removed: false, createdAt: serverTimestamp() });
  batch.set(doc(post, "body/post"), {
    uid: actor,
    text: "Bonjour",
    originalHash: sha("Bonjour"),
  });
  await batch.commit();
  const comment = doc(commenter, path, "comments", cid);
  await setDoc(comment, {
    text: "Merci",
    uid: commenterId,
    createdAt: serverTimestamp(),
  });
  const key = "m" + sha(id + ":" + actor);
  await setDoc(doc(post, "reports", key), { createdAt: serverTimestamp() });
  await setDoc(doc(post, "likes", key), { liked: true });
  const flagged = await store.list("posts", { reported: true }, Date.now());
  const item = flagged.items.find((x) => x.id === id);
  assert.equal(item.media, undefined);
  assert.deepEqual(item.author, author);
  await setDoc(
    doc(target(id), "body/post"),
    {
      media: "voice",
      mediaFallback: "Note vocale ",
      text: "Note vocale ",
    },
    { merge: true },
  );
  const voice = (
    await store.list("posts", { reported: true }, Date.now())
  ).items.find((x) => x.id === id);
  assert.equal(voice.media, "voice");
  assert.equal(voice.text, "");
  assert.deepEqual(voice.author, author);
  assert.equal(voice.restrictedMedia, false);
  // Suspension hides the story from the public feed. Moderators still need
  // its content, reports and comments until its original expiry.
  const original = (await getDocFromServer(target(id))).data();
  await setDoc(target(id), {
    ...original,
    removed: null,
    suspendedUntil: Timestamp.fromMillis(now + day),
  });
  await store.purge(Date.now(), () => true);
  const hidden = (
    await store.list("posts", { reported: true }, Date.now())
  ).items.find((x) => x.id === id);
  assert.deepEqual(hidden, { ...voice, restrictedMedia: true });
  assert.equal(
    (await store.list("comments", { id }, Date.now())).items.length,
    1,
  );
  await setDoc(target(id), original);
  assert.equal(item.authorRef, actor.slice(0, 8));
  assert.equal(item.reportCount, 1);
  assert.equal(item.commentCount, 1);
  const comments = await store.list("comments", { id }, Date.now());
  assert.equal(comments.items[0].text, "Merci");
  assert.deepEqual(comments.items[0].author, replyAuthor);
  for (const reader of [member, guest]) {
    const visible = await new CommunityModerationStore(reader).list(
      "comments",
      { id },
      now,
    );
    assert.equal(visible.items[0].text, "Merci");
    assert.deepEqual(visible.items[0].author, { uid: commenterId });
  }
  await store.decide("suspend", { id, commentId: cid, days: 2 }, now);
  const bans = await store.list("suspensions", {}, now);
  assert.equal(bans.items[0].id, commenterId);
  assert.deepEqual(bans.items[0].author, replyAuthor);
  assert.equal(bans.items[0].until, now + 2 * day);
  await assert.rejects(
    setDoc(doc(commenter, path, "comments", sha("suspended")), {
      text: "blocked",
      uid: commenterId,
      createdAt: serverTimestamp(),
    }),
  );
  await assert.rejects(
    store.decide("lift", { id: commenterId, until: now }, now),
  );
  await store.decide("lift", { id: commenterId, until: now + 2 * day }, now);
  await store.decide("remove", { id, commentId: cid }, now);
  assert.equal((await store.list("comments", { id }, now)).items.length, 0);
  await assert.rejects(store.decide("resolve", { id, reportVersion: 0 }, now));
  await store.decide("resolve", { id, reportVersion: 1 }, now);
  assert.ok(
    !(await store.list("posts", { reported: true }, now)).items.some(
      (row) => row.id === id,
    ),
  );
  const foreign = new CommunityModerationStore(member);
  await assert.rejects(foreign.decide("suspend", { id, days: 1 }, now));
  await store.decide("remove", { id }, now);
  assert.equal(await exists(doc(seed, path + "/body/post")), false);
  // Also exercise ties in pagination and cleanup after a previous tab stopped.
  const create = writeBatch(seed);
  create.set(doc(seed, "user", "page-author-0"), {
    uid: actor,
    display_name: "Wrong account",
  });
  create.set(doc(seed, "user", "page-author-1"), {
    display_name: "   ",
    phone_number: "+1 202 555 0142",
  });
  const expired = sha("expired integration"),
    intact = sha("intact integration");
  for (const [id, createdAt] of [
    [expired, now - day],
    [intact, now],
  ]) {
    create.set(target(id), {
      removed: false,
      createdAt: Timestamp.fromMillis(createdAt),
    });
    create.set(doc(target(id), "body/post"), {
      text: "test",
      uid: actor,
      originalHash: sha("test"),
    });
  }
  for (let i = 0; i < 31; i++) {
    const ref = target(sha("page-" + i));
    create.set(ref, { removed: false, createdAt: Timestamp.fromMillis(now) });
    create.set(doc(ref, "body/post"), {
      text: "page",
      uid: "page-author-" + i,
      originalHash: sha("page"),
    });
  }
  const overdue = Array.from({ length: 14 }, (_, i) =>
    target(sha("overdue-" + i)),
  );
  for (const ref of overdue)
    create.set(ref, {
      removed: false,
      createdAt: Timestamp.fromMillis(now - day - 1),
    });
  await create.commit();
  const head = await store.list("posts", {}, now);
  const tail = await store.list("posts", { cursor: head.nextCursor }, now);
  assert.equal(head.items.length, 30);
  const listed = new Map(
    [...head.items, ...tail.items].map((row) => [row.id, row.author]),
  );
  assert.deepEqual(listed.get(intact), author);
  assert.deepEqual(listed.get(sha("page-0")), { uid: "page-author-0" });
  assert.deepEqual(listed.get(sha("page-1")), {
    uid: "page-author-1",
    contact: "+1 202 555 0142",
  });
  assert.deepEqual(listed.get(sha("page-2")), { uid: "page-author-2" });
  assert.equal(
    new Set([...head.items, ...tail.items].map((i) => i.id)).size,
    32,
  );
  await Promise.all([
    store.purge(now, () => true),
    store.purge(now, () => true),
  ]);
  await store.purge(now, () => true);
  for (const gone of [id, expired]) {
    assert.equal(await exists(target(gone)), false);
    for (const child of [
      "body",
      "comments",
      "review",
      "reports",
      "likes",
      "proofs",
    ])
      assert.equal(
        (await getDocsFromServer(collection(target(gone), child))).size,
        0,
      );
    const archive = (
      await getDocFromServer(
        doc(seed, "communityArchives", sha("community-stats:" + gone)),
      )
    ).data();
    assert.deepEqual(archive, {
      publicationDay: new Date(gone === id ? now : now - day)
        .toISOString()
        .slice(0, 10),
      publications: 1,
      likes: gone === id ? 1 : 0,
      comments: gone === id ? 1 : 0,
      reports: gone === id ? 1 : 0,
    });
  }
  for (const ref of overdue) assert.equal(await exists(ref), false);
  assert.equal(await exists(target(intact)), true);
  const replay = writeBatch(member);
  replay.set(post, { removed: false, createdAt: serverTimestamp() });
  replay.set(doc(post, "body/post"), {
    text: "Bonjour",
    uid: actor,
    originalHash: sha("Bonjour"),
  });
  await assert.rejects(replay.commit());
  console.log(
    "Direct dashboard moderation, UID suspension, resolution, pagination and concurrent anonymous archiving passed.",
  );
} finally {
  await Promise.all(
    sessions.map(async ({ app, db }) => {
      await terminate(db);
      await deleteApp(app);
    }),
  );
}
