const now = new Date();
const stamp = { toDate: () => now };
const rows: Record<string, Record<string, unknown>[]> = {
  resultats: [
    {
      id: "draw-1",
      tirage: "ny",
      periode: "02:30 PM",
      date: stamp,
      numeros: ["031", "04", "25"],
    },
    {
      id: "draw-2",
      tirage: "fl",
      periode: "01:34 PM",
      date: stamp,
      numeros: ["03", "124", "26", "07"],
    },
  ],
  bingo: [
    {
      id: "bingo-1",
      date: stamp,
      dataStack: [
        { tirage: "NEW YORK", periode: "Midi", boul: "31", valeur: "1er lot" },
      ],
    },
  ],
  "bingo/bingo-1/bingostats": [
    { id: "reaction-1", user: "member-1", gain: true },
    { id: "reaction-2", user: "member-2", gain: true },
    { id: "reaction-3", user: "member-3", gain: false },
  ],
  "bingo/bingo-1/comments": [
    { id: "comment-1", user: "member-1", text: "Bravo !", createdAt: stamp },
  ],
  prediction: [
    {
      id: "prediction-1",
      date: stamp,
      periode: "Matin",
      pourcentage: 85,
      boloto: { boul: ["12", "24", "36", "48"] },
    },
  ],
  user: [
    {
      id: "member-1",
      display_name: "Membre Test",
      email: "membre@example.test",
      code_personnel: "CH-0001",
      created_time: stamp,
      end_sub: { toDate: () => new Date(Date.now() + 864000000) },
      member_time: 1,
    },
  ],
  payment_requests: [
    {
      id: "request-1",
      created_at: stamp,
      user_uid: "member-1",
      status: "pending",
      amount: 500,
      currency: "GDS",
      payment_method: "moncash",
    },
  ],
  payment_transactions: [
    {
      id: "payment-1",
      user_uid: "member-1",
      transaction_type: "renewal",
      payment_method: "moncash",
      receipt_code: "CH-payment-1",
      user_display_name: "Membre Test",
      user_email: "membre@example.test",
      amount: 500,
      currency: "GDS",
      created_at: stamp,
      new_end_sub: stamp,
    },
  ],
  support_conversations: [
    {
      id: "member-1",
      user_uid: "member-1",
      user_display_name: "Membre Test",
      updated_at: stamp,
      last_message: "Bonjour, comment renouveler ?",
      last_sender_role: "user",
      status: "open",
    },
  ],
  "support_conversations/member-1/messages": [
    {
      id: "admin-message",
      sender_role: "admin",
      text: "Bonjour, nous allons vous aider.",
      created_at: stamp,
    },
    {
      id: "message-1",
      sender_role: "user",
      text: "Bonjour, comment renouveler ?",
      created_at: stamp,
    },
  ],
};
if (new URLSearchParams(location.search).has("gift-fixture")) {
  rows.support_bot = [
    {
      id: "config",
      paymentMethods: [
        {
          id: "htg-ref",
          name: "MonCash",
          currency: "HTG",
          enabled: true,
          account: "Compte test",
          recipient: "Test",
        },
        {
          id: "usd-ref",
          name: "Zelle",
          currency: "USD",
          enabled: true,
          account: "gift@example.invalid",
          recipient: "Test",
        },
        {
          id: "disabled",
          name: "Cash App",
          currency: "USD",
          enabled: false,
          account: "Disabled",
          recipient: "Test",
        },
      ],
    },
  ];
}
if (new URLSearchParams(location.search).has("poster-fixture")) {
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600000);
  rows.user.push({
    id: "member-2",
    display_name: "Alex Joseph",
    code_personnel: "CH-0002",
  });
  const sources = ["bingo", "croix", "community", "draw"];
  rows.posterShares = Array.from({ length: 8 }, (_, i) => ({
    id: "send_" + i,
    share_id: "af34210" + i,
    publication_id: "af34210" + i,
    source: sources[i % 4],
    created_at: ago(i === 7 ? 250 : 24 + i),
    link_created_at: ago(i === 7 ? 250 : 48),
    author_uid: i < 5 ? (i % 2 ? "member-2" : "member-1") : null,
  }));
  rows.posterShares.push({
    ...rows.posterShares[0],
    id: "send_repeat",
    created_at: ago(3),
  });
  rows.posterVisits = Array.from({ length: 21 }, (_, i) => ({
    id: "visit-" + i,
    share_id: "af34210" + (i % 7),
    source: sources[(i % 7) % 4],
    opened_at: ago(i + 1),
    visitor_hash: "browser-" + (i % 17),
    ...(i < 6 ? { user_uid: "reader-" + i, bound_at: ago(1) } : {}),
  }));
  rows.posterVisits.push(
    { ...rows.posterVisits[0], id: "repeat-visit" },
    {
      ...rows.posterVisits[0],
      id: "owner",
      visitor_hash: "owner",
      user_uid: "member-1",
    },
  );
  rows.payment_transactions.push(
    ...[0, 1, 2].map((i) => ({
      id: "receipt-" + i,
      user_uid: "reader-" + i,
      transaction_type: "renewal",
      member_time_before: i === 1 ? 2 : 0,
      amount: i === 1 ? 5 : 500,
      currency: i === 1 ? "USD" : "GDS",
      created_at: stamp,
      new_end_sub: ago(-720),
    })),
  );
}
if (new URLSearchParams(location.search).has("member-list-fixture")) {
  const member = rows.user[0];
  for (let i = 1; i <= 36; i++) {
    rows.user.push({
      ...member,
      id: `directory-${i}`,
      display_name: `Annuaire ${i}`,
      email: `annuaire${i}@example.test`,
      end_sub: i % 3 === 0 ? null : member.end_sub,
    });
  }
}
if (new URLSearchParams(location.search).has("vip-duration-fixture")) {
  const daysAgo = (days: number) => ({
    toDate: () => new Date(+now - days * 86_400_000),
  });
  rows.user[0].created_time = daysAgo(60);
  rows.user[0].end_sub = daysAgo(-10);
  Object.assign(rows.payment_transactions[0], {
    created_at: daysAgo(35),
    new_end_sub: rows.user[0].end_sub,
    transaction_type: "subscription",
    member_time_before: 0,
    member_time_after: 1,
  });
}
if (new URLSearchParams(location.search).has("free-badge-fixture")) {
  const day = 86_400_000;
  const end = new Date(+now - day);
  rows.user.push({ id: "free", display_name: "Profil gratuit" });
  for (const [id, label, duration] of [
    ["expired-14", "Profil ancien 14 jours", 14 * day],
    [
      "expired-14-plus",
      "Profil ancien 14 jours et une heure",
      14 * day + 3_600_000,
    ],
  ] as const) {
    rows.user.push({ id, display_name: label, end_sub: end, member_time: 1 });
    rows.payment_transactions.push({
      id: "receipt-" + id,
      user_uid: id,
      created_at: new Date(+end - duration),
      new_end_sub: end,
      transaction_type: "subscription",
      member_time_before: 0,
      member_time_after: 1,
    });
  }
}
if (new URLSearchParams(location.search).has("support-badge-fixture")) {
  for (const member of rows.user.slice(1)) {
    rows.support_conversations.push({
      id: member.id,
      user_display_name: member.display_name,
      updated_at: stamp,
    });
  }
  rows.support_conversations.push({
    id: "guest-chat",
    guest_access: true,
    updated_at: stamp,
  });
  const legacy = rows.payment_transactions.find(
    (row) => row.user_uid === "expired-14-plus",
  );
  if (legacy) {
    legacy.user_ref = { id: legacy.user_uid, path: "user/" + legacy.user_uid };
    delete legacy.user_uid;
  }
}
if (new URLSearchParams(location.search).has("expiring-badge-fixture")) {
  rows.user[0].end_sub = new Date(+now + 10_000);
  if (new URLSearchParams(location.search).has("vip-duration-fixture"))
    rows.payment_transactions[0].new_end_sub = rows.user[0].end_sub;
}
if (new URLSearchParams(location.search).has("reaction-fixture")) {
  for (const [i, [offset, wins, misses]] of [
    [-30, 50, 50],
    [-29, 1, 3],
    [-29, 2, 1],
    [-23, 7, 2],
    [-17, 5, 3],
    [-12, 1, 4],
    [-5, 8, 6],
    [-2, 2, 3],
    [1, 50, 50],
  ].entries()) {
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
    );
    const id = `bingo-history-${i}`;
    rows.bingo.push({ id, date: { toDate: () => date } });
    rows[`bingo/${id}/bingostats`] = Array.from(
      { length: wins + misses },
      (_, n) => ({
        id: `reaction-${n}`,
        gain: n < wins,
      }),
    );
  }
}
if (new URLSearchParams(location.search).has("compensation-fixture")) {
  const id = `compensation_operation1_${"member".repeat(20)}`;
  rows.payment_transactions.push({
    id,
    user_uid: "member-1",
    transaction_type: "adjustment",
    receipt_code: `CH-${id}`,
    user_display_name: "Membre Test",
    user_email: "membre@example.test",
    created_at: stamp,
    previous_end_sub: stamp,
    new_end_sub: { toDate: () => new Date(+now + 3 * 86400000) },
  });
}
export const collection = (base: unknown, ...path: string[]) => ({
  path: [
    typeof base === "object" && base && "path" in base ? base.path : "",
    ...path,
  ]
    .filter(Boolean)
    .join("/"),
});
export const doc = (base: unknown, ...path: string[]) => {
  const ref = collection(base, ...path);
  return { ...ref, id: ref.path.split("/").at(-1) };
};
export const query = (ref: { path: string }, ...filters: unknown[][]) => ({
  ...ref,
  filters,
});
export const where = (...args: unknown[]) => args;
export const documentId = () => "__name__";
export const or = (...filters: unknown[][]) => ["or", ...filters];
export const orderBy = (...args: unknown[]) => args;
export const limit = (...args: unknown[]) => args;
export const startAfter = (...args: unknown[]) => ["startAfter", ...args];
export const endAt = (...args: unknown[]) => ["endAt", ...args];
export const Timestamp = {
  now: () => stamp,
  fromDate: (date: Date) => ({ toDate: () => date }),
  fromMillis: (n: number) => ({ toDate: () => new Date(n) }),
};
export const serverTimestamp = () => stamp;
export const deleteField = () => null;
const snapshot = (path: string) => ({
  metadata: { fromCache: false, hasPendingWrites: false },
  docs: (rows[path] || []).map((row) => ({
    id: row.id,
    ref: doc({}, path, String(row.id)),
    data: () => row,
  })),
  empty: !rows[path]?.length,
});
const badgeConfigPath = "vip_badges/config";
const badgeStorageKey = "e2e.vipBadgeConfig";
const communityPath = "communitySettings/config";
const communityListeners = new Set<() => void>();
function documentSnapshot(path: string) {
  const segments = path.split("/");
  const id = segments.pop();
  const name = segments.join("/");
  const row =
    path === badgeConfigPath
      ? JSON.parse(sessionStorage.getItem(badgeStorageKey) || "null")
      : path === communityPath
        ? JSON.parse(sessionStorage.getItem(communityPath) || "null")
        : rows[name]?.find((r) => r.id === id);
  return {
    id,
    exists: () => !!row,
    data: () => row,
    metadata: { fromCache: false, hasPendingWrites: false },
  };
}
export const getDocFromServer = async (ref: { path: string }) =>
  documentSnapshot(ref.path);
export class Bytes {
  private constructor(private readonly value: Uint8Array) {}
  static fromUint8Array(value: Uint8Array) {
    return new Bytes(value);
  }
  toUint8Array() {
    return this.value;
  }
}
export const onSnapshot = (
  ref: { path: string; filters?: unknown[][] },
  optionsOrCallback: object | ((s: unknown) => void),
  next?: (s: unknown) => void,
) => {
  const callback =
    typeof optionsOrCallback === "function" ? optionsOrCallback : next!;
  if (ref.path === communityPath) {
    const emit = () => callback(documentSnapshot(ref.path));
    communityListeners.add(emit);
    emit();
    return () => communityListeners.delete(emit);
  }
  queueMicrotask(() => {
    if (ref.path.split("/").length % 2 === 0) {
      callback(documentSnapshot(ref.path));
    } else {
      const result = snapshot(ref.path);
      const membershipFilter = ref.filters?.find(
        (f) => f[1] === "in" || f[0] === "or",
      );
      if (membershipFilter) {
        const predicates =
          membershipFilter[0] === "or"
            ? (membershipFilter.slice(1) as unknown[][])
            : [membershipFilter];
        result.docs = result.docs.filter((d) =>
          predicates.some(([field, , values]) => {
            const value = field === "__name__" ? d.id : d.data()[String(field)];
            const comparable = (v: unknown) =>
              typeof v === "object" && v && "path" in v ? v.path : v;
            return (values as unknown[]).some(
              (item) => comparable(item) === comparable(value),
            );
          }),
        );
        result.empty = !result.docs.length;
      }
      callback(result);
    }
  });
  return () => {};
};
export const getCountFromServer = async (ref: {
  path: string;
  filters?: unknown[][];
}) => {
  if (ref.path.endsWith("/bingostats")) {
    const documents = rows[ref.path] ?? [];
    const count = documents.filter(
      (row) =>
        ref.filters?.every(
          ([field, op, value]) => op === "==" && row[String(field)] === value,
        ) ?? true,
    ).length;
    return { data: () => ({ count }) };
  }
  return { data: () => ({ count: ref.path === "user" ? 1248 : 3 }) };
};
export const getDocsFromServer = async (ref: {
  path: string;
  filters?: unknown[][];
}) => {
  const result = snapshot(ref.path);
  if (ref.path === "support_conversations") {
    result.docs = result.docs.filter((entry) =>
      (ref.filters ?? []).every(([field, op, value]) => {
        const data = entry.data();
        if (field === "status" && op === "==") return data.status === value;
        if (field === "status" && op === "in")
          return (value as string[]).includes(data.status as string);
        if (field === "updated_at" && op === "<=") {
          const stamp = data.updated_at as { toDate(): Date } | undefined;
          return (
            !!stamp && stamp.toDate() <= (value as { toDate(): Date }).toDate()
          );
        }
        return true;
      }),
    );
  }
  return { ...result, size: result.docs.length, empty: !result.docs.length };
};
export const getDocs = getDocsFromServer;
export const addDoc = async () => {
  throw new Error("Écriture désactivée dans les tests navigateur.");
};
export const updateDoc = addDoc;
export const setDoc = async (ref: { path: string }, data: unknown) => {
  if (ref.path !== communityPath) return addDoc();
  sessionStorage.setItem(communityPath, JSON.stringify(data));
  communityListeners.forEach((emit) => emit());
};
export const deleteDoc = addDoc;
export const runTransaction = async (
  _db: unknown,
  work: (tx: unknown) => Promise<void>,
) => {
  if (new URLSearchParams(location.search).has("receipt-fixture")) {
    type Ref = { path: string };
    type Data = Record<string, unknown>;
    const writes: [Ref, Data][] = [];
    await work({
      get: (ref: Ref) => documentSnapshot(ref.path),
      set: (ref: Ref, data: Data) => writes.push([ref, data]),
      update: (ref: Ref, data: Data) =>
        writes.push([ref, { ...documentSnapshot(ref.path).data(), ...data }]),
    });
    for (const [ref, data] of writes) {
      const segments = ref.path.split("/");
      const id = segments.pop();
      const group = segments.join("/");
      rows[group] = [
        { ...data, id },
        ...(rows[group] || []).filter((row) => row.id !== id),
      ];
    }
    return;
  }
  if (!new URLSearchParams(location.search).has("badge-settings-fixture"))
    return addDoc();
  type Ref = { path: string };
  const check = (ref: Ref) => {
    if (ref.path !== badgeConfigPath) throw new Error("Écriture désactivée");
  };
  await work({
    get: (ref: Ref) => {
      check(ref);
      return documentSnapshot(ref.path);
    },
    set: (ref: Ref, data: unknown) => {
      check(ref);
      sessionStorage.setItem(badgeStorageKey, JSON.stringify(data));
    },
  });
};
export const writeBatch = () => ({ delete: () => {}, commit: addDoc });
