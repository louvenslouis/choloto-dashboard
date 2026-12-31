import { expect, it, vi } from "vitest";
vi.mock("./data", () => ({
  asDate: (value: unknown) => (value instanceof Date ? value : null),
}));
import { posterAuthors, posterStats } from "./posterStats";

const date = (day: number) => new Date(2026, 9, day);
const since = date(1).getTime();
const link = {
  id: "a",
  source: "bingo",
  created_at: date(1),
  author_uid: "sender",
};
const visit = {
  id: "click",
  source: "bingo",
  share_id: "a",
  visitor_hash: "browser",
  opened_at: date(2),
  bound_at: date(3),
  user_uid: "member",
};
const cross = {
  ...visit,
  id: "click2",
  source: "croix",
  share_id: "b",
  opened_at: date(6),
  bound_at: date(6),
};
const receipt = {
  id: "receipt",
  user_uid: "member",
  created_at: date(4),
  transaction_type: "renewal",
  member_time_before: 0,
  amount: 500.25,
  currency: "GDS",
};

it("ranks authors across both visual types, keeping unique visitors and accounts", () => {
  const other = { ...link, id: "c", author_uid: "other" };
  const result = posterStats(
    [
      link,
      { ...link, id: "b", source: "croix" },
      other,
      { ...link, id: "d", author_uid: null },
    ],
    [
      visit,
      cross,
      { ...cross, id: "click3", visitor_hash: "reader2", user_uid: "second" },
      {
        ...visit,
        id: "old",
        share_id: "c",
        opened_at: date(1),
        bound_at: date(1),
      },
    ],
    [
      receipt,
      {
        ...receipt,
        id: "r2",
        created_at: date(9),
        member_time_before: 1,
        amount: 5,
        currency: "USD",
      },
      { ...receipt, id: "r3", created_at: date(8), user_uid: "second" },
    ],
    since,
  );
  const authors = posterAuthors(result.links, new Map());
  expect(authors.map((a) => a.uid)).toEqual(["sender", "other", null]);
  expect(authors[0].stats).toMatchObject({
    sends: 2,
    clicks: 3,
    subscriptions: 2,
    renewals: 1,
    cents: { GDS: 100050, USD: 500 },
  });
  expect(authors[0].stats.accounts.size).toBe(2);
  expect(authors[0].stats.visitors.size).toBe(2);
  expect(authors[1].stats.subscriptions).toBe(0);
  expect(authors[2].stats.sends).toBe(1);
});

it("counts payments from older links without counting their creation or misidentifying missing authors", () => {
  const result = posterStats(
    [link],
    [visit, cross, { ...cross, id: "missing", share_id: "x", user_uid: null }],
    [
      receipt,
      { ...receipt, id: "r2", created_at: date(8), member_time_before: 1 },
    ],
    since,
  );
  const authors = posterAuthors(result.links, new Map([["b", "sender"]]));
  expect(authors[0].stats).toMatchObject({
    sends: 1,
    subscriptions: 1,
    renewals: 1,
  });
  expect(authors[1].uid).toBeUndefined();
  const guests = posterAuthors(
    result.links,
    new Map([
      ["x", null],
      ["b", null],
    ]),
  );
  expect(guests[1].uid).toBeNull();
  expect(guests[1].stats).toMatchObject({ sends: 0, clicks: 2, renewals: 1 });
});

it("counts guests and repeat clicks, excluding the author and deduplicating across sources", () => {
  const result = posterStats(
    [link, { ...link, id: "c" }],
    [
      visit,
      cross,
      { ...visit, id: "anon", user_uid: null, visitor_hash: "guest" },
      { ...visit, id: "mine", visitor_hash: "owner-device", self: true },
    ],
    [],
    since,
  );
  expect(result.total).toMatchObject({
    sends: 2,
    clicks: 3,
    subscriptions: 0,
    renewals: 0,
  });
  expect(result.total.visitors.size).toBe(2);
  expect(result.total.accounts.size).toBe(1);
  expect(result.channels.bingo.clicks).toBe(2);
  expect(result.channels.croix.clicks).toBe(1);
  expect(result.links.map((l) => l.id)).toEqual(["b", "a", "c"]);
});

it("credits each payment to its last eligible click and separates currencies and trial accounts", () => {
  const second = {
    ...receipt,
    id: "r2",
    created_at: date(8),
    member_time_before: 1,
    amount: 6.47,
    currency: "USD",
  };
  const result = posterStats(
    [link],
    [cross, visit],
    [second, receipt, receipt],
    since,
  );
  expect(result.total).toMatchObject({
    subscriptions: 1,
    renewals: 1,
    cents: { GDS: 50025, USD: 647 },
  });
  expect(result.channels.croix).toMatchObject({
    subscriptions: 0,
    renewals: 1,
  });
  expect(result.channels.bingo).toMatchObject({
    subscriptions: 1,
    renewals: 0,
  });
  expect(result.links[0].stats.cents.USD).toBe(647);
});

it("does not attribute an existing payment, a late or unverified claim, a free adjustment or a cancelled payment", () => {
  const result = posterStats(
    [link],
    [visit],
    [
      { ...receipt, id: "early", created_at: date(2) },
      { ...receipt, id: "late", created_at: date(33) },
      { ...receipt, id: "other", user_uid: "other" },
      { ...receipt, id: "bonus", transaction_type: "adjustment" },
      { ...receipt, id: "free", amount: 0 },
      { ...receipt, id: "manual", payment_cancelled: true },
      receipt,
      {
        id: "cancel",
        transaction_type: "cancellation",
        related_transaction_ref: { path: "payment_transactions/receipt" },
      },
    ],
    since,
  );
  expect(result.total).toMatchObject({
    subscriptions: 0,
    renewals: 0,
    cents: { GDS: 0, USD: 0 },
  });
  for (const invalid of [undefined, date(1), date(10)]) {
    expect(
      posterStats([], [{ ...visit, bound_at: invalid }], [receipt], since).total
        .subscriptions,
    ).toBe(0);
  }
  expect(
    posterStats([link], [visit], [receipt], date(3).getTime()).links,
  ).toEqual([]);
});

it("respects the inclusive 30-day window and historical member references", () => {
  const old = {
    ...receipt,
    id: "old",
    user_uid: undefined,
    user_ref: { id: "member" },
    transaction_type: undefined,
    created_at: date(-2),
  };
  const result = posterStats(
    [],
    [visit],
    [old, { ...receipt, created_at: date(32) }],
    since,
  );
  expect(result.total).toMatchObject({
    subscriptions: 0,
    renewals: 1,
    cents: { GDS: 50025 },
  });
});

it("does not retroactively move a sale to a visit bound after the sale", () => {
  const result = posterStats(
    [],
    [visit, { ...cross, bound_at: date(10) }],
    [{ ...receipt, created_at: date(8) }],
    since,
  );
  expect(result.channels.bingo.subscriptions).toBe(1);
  expect(result.channels.croix.subscriptions).toBe(0);
});

it("keeps one referrer across multiple sends, publications, tickets and channels", () => {
  const sends = ["bingo", "bingo", "bingo", "draw", "community", "croix"].map(
    (source, i) => ({
      ...link,
      source,
      id: "send_" + i,
      share_id: "target-" + (i === 0 ? 1 : i),
      referral: "personal",
      publication_id: "result",
      ticket: i === 2 ? 1 : 0,
    }),
  );
  const { links, total, channels } = posterStats(
    sends,
    [{ ...visit, source: "community", share_id: "target-4" }],
    [receipt],
    since,
  );
  expect(links).toHaveLength(5);
  expect(total.sends).toBe(5);
  expect(total.rawSends).toBe(6);
  expect(channels.community.subscriptions).toBe(1);
  expect(links.find((l) => l.id === "target-1")?.stats).toMatchObject({
    sends: 1,
    rawSends: 2,
  });
  const members = posterAuthors(links, new Map());
  expect(members).toHaveLength(1);
  expect(members[0].stats.subscriptions).toBe(1);
});

it("resolves a legacy author before attributing a payment, even for an older link", () => {
  const old = {
    ...link,
    created_at: date(-3),
    author_uid: "member",
    author_hash: "other-device",
  };
  const stats = posterStats(
    [old],
    [
      visit,
      {
        ...visit,
        id: "logged-out",
        user_uid: null,
        visitor_hash: "other-device",
      },
      {
        ...visit,
        id: "valid",
        user_uid: "reader",
        visitor_hash: "reader-device",
      },
    ],
    [receipt],
    since,
  );
  expect(stats.total).toMatchObject({
    sends: 0,
    rawSends: 0,
    clicks: 1,
    rawClicks: 1,
    subscriptions: 0,
  });
  expect(posterAuthors(stats.links)[0]).toMatchObject({
    uid: "member",
    rank: 1,
  });
});

it("deduplicates repeated sends and clicks, even across devices and sign-in", () => {
  const shares = Array.from({ length: 50 }, (_, i) => ({
    ...link,
    id: "send-" + i,
    share_id: "a",
    publication_id: "bingo-1",
  }));
  const clicks = Array.from({ length: 20 }, (_, i) => ({
    ...visit,
    id: "open-" + i,
    visitor_hash: i < 10 ? "mobile" : "laptop",
    user_uid: i === 0 ? null : "member",
  }));
  const guest = {
    ...visit,
    id: "guest",
    visitor_hash: "guest",
    user_uid: null,
  };
  const result = posterStats(
    [...shares, shares[0]],
    [...clicks, clicks[0], guest, { ...guest, id: "again" }],
    [receipt, receipt],
    since,
  );
  const authors = posterAuthors(result.links, new Map());
  for (const stats of [
    result.total,
    result.channels.bingo,
    result.links[0].stats,
    authors[0].stats,
  ]) {
    expect(stats).toMatchObject({
      sends: 1,
      rawSends: 50,
      clicks: 2,
      rawClicks: 22,
      subscriptions: 1,
    });
    expect(stats.accounts.size).toBe(1);
    expect(stats.visitors.size).toBe(3);
  }
});

it("counts one click on a shared phone while preserving distinct account totals", () => {
  const { total } = posterStats(
    [link],
    [visit, { ...visit, id: "second", user_uid: "other" }],
    [],
    since,
  );
  expect(total.clicks).toBe(1);
  expect(total.rawClicks).toBe(2);
  expect(total.accounts.size).toBe(2);
});

it("removes self-opens, guest repeats from a recognized device and self-payments", () => {
  const own = { ...link, author_uid: "member" };
  const marked = {
    ...visit,
    self: true,
    id: "own",
    visitor_hash: "spare",
    user_uid: null,
  };
  const stats = posterStats(
    [own],
    [visit, marked, { ...marked, id: "other", self: false }],
    [receipt],
    since,
  ).total;
  expect(stats).toMatchObject({ clicks: 0, rawClicks: 0, subscriptions: 0 });
  expect(stats.accounts.size).toBe(0);
  expect(stats.visitors.size).toBe(0);
});

it("ranks paid subscriptions, renewals and distinct accounts without a volume tie-breaker", () => {
  const people = ["spam", "real", "paid", "renew", "tie", "empty"];
  const shares = people.map((id) => ({ ...link, id, author_uid: id }));
  const openings = (owner: string, count: number, distinct: number) =>
    Array.from({ length: count }, (_, i) => ({
      ...visit,
      id: owner + i,
      share_id: owner,
      visitor_hash: owner + i,
      user_uid: distinct ? owner + (i % distinct) : null,
    }));
  const result = posterStats(
    shares,
    [
      ...openings("spam", 20, 1),
      ...openings("real", 4, 4),
      ...openings("paid", 1, 1),
      ...openings("renew", 1, 1),
      ...openings("tie", 1, 1),
      ...openings("empty", 50, 0),
    ],
    [
      { ...receipt, user_uid: "paid0" },
      { ...receipt, id: "r2", user_uid: "renew0", member_time_before: 2 },
    ],
    since,
  );
  const authors = posterAuthors(result.links, new Map());
  expect(authors.map((a) => [a.uid, a.rank])).toEqual([
    ["paid", 1],
    ["renew", 2],
    ["real", 3],
    ["spam", 4],
    ["tie", 4],
    ["empty", null],
  ]);
});
