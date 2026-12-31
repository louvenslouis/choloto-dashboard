import { asDate, type Row } from "./data";

export const sources = ["bingo", "croix", "draw", "community"] as const;
export type Source = (typeof sources)[number];
const attributionWindow = 30 * 86400000;
const time = (value: unknown) => asDate(value)?.getTime() ?? 0;
const uidOf = (row: Row) => row.user_uid || row.user_ref?.id;
const metrics = () => ({
  sends: 0,
  clicks: 0,
  rawSends: 0,
  rawClicks: 0,
  visitors: new Set<string>(),
  accounts: new Set<string>(),
  subscriptions: 0,
  renewals: 0,
  cents: { GDS: 0, USD: 0 },
});
export type PosterMetrics = ReturnType<typeof metrics>;
export type PosterLink = {
  id: string;
  source: Source;
  created: Date | null;
  author?: string | null;
  referral?: string;
  publication?: string;
  ticket?: number;
  lastActivity: number;
  stats: PosterMetrics;
};

export type PosterAuthor = {
  uid: string | null | undefined;
  stats: PosterMetrics;
  rank: number | null;
};

function compareResults(a: PosterMetrics, b: PosterMetrics) {
  return (
    b.subscriptions - a.subscriptions ||
    b.renewals - a.renewals ||
    b.accounts.size - a.accounts.size
  );
}

export function posterAuthors(
  links: PosterLink[],
  older: ReadonlyMap<string, string | null> = new Map(),
): PosterAuthor[] {
  const authors = new Map<PosterAuthor["uid"], PosterMetrics>();
  for (const link of links) {
    const uid = link.author !== undefined ? link.author : older.get(link.id);
    const group = authors.get(uid) ?? metrics();
    const { stats } = link;
    group.sends += stats.sends;
    group.clicks += stats.clicks;
    group.rawSends += stats.rawSends;
    group.rawClicks += stats.rawClicks;
    group.subscriptions += stats.subscriptions;
    group.renewals += stats.renewals;
    group.cents.GDS += stats.cents.GDS;
    group.cents.USD += stats.cents.USD;
    for (const id of stats.visitors) group.visitors.add(id);
    for (const id of stats.accounts) group.accounts.add(id);
    authors.set(uid, group);
  }
  const rows = [...authors]
    .map<PosterAuthor>(([uid, stats]) => ({ uid, stats, rank: null }))
    .sort(
      (a, b) =>
        Number(!a.uid) - Number(!b.uid) ||
        compareResults(a.stats, b.stats) ||
        (a.uid ?? "").localeCompare(b.uid ?? ""),
    );
  rows.forEach((author, i) => {
    if (!author.uid || !author.stats.accounts.size) return;
    const previous = rows[i - 1];
    author.rank =
      previous && compareResults(previous.stats, author.stats) === 0
        ? previous.rank
        : i + 1;
  });
  return rows;
}

// A permanent share_id already identifies the sender, source, publication
// and ticket. Older UUIDs without a publication can only be grouped by link.
export function posterStats(
  links: Row[],
  visits: Row[],
  payments: Row[],
  since: number,
) {
  const total = metrics();
  const channels = {
    bingo: metrics(),
    croix: metrics(),
    community: metrics(),
    draw: metrics(),
  };
  const details = new Map<string, PosterLink>();
  const registered = new Map<string, Row>();
  const byId = new Map<string, PosterLink>();
  const byAccount = new Map<string, Row[]>();
  function getLink(row: Row, id: string) {
    const existing = byId.get(id);
    if (existing) return existing;
    const owner = row.author_uid || row.referral;
    const key =
      owner && row.publication_id
        ? JSON.stringify([
            owner,
            row.source,
            row.publication_id,
            row.ticket ?? 0,
          ])
        : id;
    let link = details.get(key);
    if (!link) {
      link = {
        id,
        source: row.source,
        created:
          asDate(row.link_created_at) ?? asDate(registered.get(id)?.created_at),
        author: registered.has(id)
          ? (registered.get(id)?.author_uid ?? null)
          : row.author_uid,
        referral: row.referral,
        publication: row.publication_id,
        ticket: row.ticket,
        lastActivity: 0,
        stats: metrics(),
      };
      details.set(key, link);
    }
    byId.set(id, link);
    return link;
  }
  const groups = (link: PosterLink) => [
    total,
    channels[link.source],
    link.stats,
  ];

  const events = new Set<string>();
  for (const row of links) {
    const created = time(row.created_at);
    if (!sources.includes(row.source) || events.has(row.id)) continue;
    events.add(row.id);
    registered.set(row.share_id || row.id, row);
    if (created < since) continue;
    const link = getLink(row, row.share_id || row.id);
    link.created ??= asDate(row.created_at);
    link.author = row.author_uid ?? null;
    link.lastActivity = Math.max(link.lastActivity, created);
    for (const group of groups(link)) group.rawSends++;
  }

  // An author can be recognized after several guest opens. Exclude other
  // clicks from that installation for the same author, even before binding.
  const selfDevices = new Set<string>();
  const ownerOf = (visit: Row) =>
    registered.get(visit.share_id)?.author_uid ?? visit.author_uid;
  function deviceKey(visit: Row) {
    return JSON.stringify([
      ownerOf(visit) ?? visit.share_id,
      visit.visitor_hash,
    ]);
  }
  for (const visit of visits) {
    const author = ownerOf(visit);
    if (
      visit.self ||
      (author && author === visit.user_uid) ||
      registered.get(visit.share_id)?.author_hash === visit.visitor_hash
    ) {
      selfDevices.add(deviceKey(visit));
    }
  }
  const openedEvents = new Set<string>();
  const signedDevices = new Map<PosterLink, Map<string, string>>();
  // Retain the times of all eligible openings for last-click payment attribution.
  for (const visit of [...visits].sort(
    (a, b) => time(b.opened_at) - time(a.opened_at),
  )) {
    const opened = time(visit.opened_at);
    if (
      openedEvents.has(visit.id) ||
      selfDevices.has(deviceKey(visit)) ||
      opened < since ||
      !sources.includes(visit.source) ||
      !visit.visitor_hash ||
      !visit.share_id
    )
      continue;
    openedEvents.add(visit.id);
    const link = getLink(visit, visit.share_id);
    link.lastActivity = Math.max(link.lastActivity, opened);
    const uid = visit.user_uid;
    const bound = time(visit.bound_at);
    const identified =
      uid && bound >= opened && bound - opened <= attributionWindow;
    for (const group of groups(link)) {
      group.rawClicks++;
      group.visitors.add(visit.visitor_hash);
      if (identified) group.accounts.add(uid);
    }
    if (identified) {
      const devices = signedDevices.get(link) ?? new Map<string, string>();
      // A shared device contributes at most one click, even if accounts switch.
      // All verified accounts still remain in the separate account metric.
      if (!devices.has(visit.visitor_hash))
        devices.set(visit.visitor_hash, uid);
      signedDevices.set(link, devices);
      const previous = byAccount.get(uid) ?? [];
      previous.push(visit);
      byAccount.set(uid, previous);
    }
  }

  for (const link of details.values()) {
    const { stats } = link;
    // Count each account once across devices and each guest-only device once.
    const devices = signedDevices.get(link);
    const guestDevices = stats.visitors.size - (devices?.size ?? 0);
    const clicks = new Set(devices?.values()).size + guestDevices;
    for (const group of groups(link)) {
      if (stats.rawSends > 0) group.sends++;
      group.clicks += clicks;
    }
  }

  const cancelled = new Set(
    payments
      .filter((p) => p.transaction_type === "cancellation")
      .map(
        (p) =>
          p.related_transaction_ref?.id ??
          p.related_transaction_ref?.path?.split("/").pop(),
      ),
  );
  const seen = new Set<string>();
  const paidBefore = new Set<string>();
  const history = payments
    .filter((p) => byAccount.has(uidOf(p)))
    .sort((a, b) => time(a.created_at) - time(b.created_at));
  for (const payment of history) {
    const {
      id,
      transaction_type: type,
      amount,
      currency,
      member_time_before: count,
    } = payment;
    const paid = time(payment.created_at);
    if (
      !paid ||
      seen.has(id) ||
      cancelled.has(id) ||
      payment.payment_cancelled ||
      (type != null && type !== "subscription" && type !== "renewal") ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      (currency !== "GDS" && currency !== "USD")
    )
      continue;
    seen.add(id);
    const uid = uidOf(payment);
    // Trial profiles already have end_sub and can be billed as "renewal".
    const renewal =
      paidBefore.has(uid) || (count == null ? type === "renewal" : count > 0);
    paidBefore.add(uid);
    const visit = byAccount
      .get(uid)
      ?.find(
        (v) =>
          time(v.bound_at) <= paid &&
          paid - time(v.opened_at) <= attributionWindow,
      );
    if (!visit) continue;
    const link = byId.get(visit.share_id)!;
    for (const group of groups(link)) {
      if (renewal) group.renewals++;
      else group.subscriptions++;
      if (currency === "GDS") group.cents.GDS += Math.round(amount * 100);
      else group.cents.USD += Math.round(amount * 100);
    }
  }
  return {
    total,
    channels,
    links: [...details.values()].sort(
      (a, b) => b.lastActivity - a.lastActivity,
    ),
  };
}
