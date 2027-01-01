import {
  collection,
  doc,
  getDocsFromServer,
  onSnapshot,
  or,
  query,
  where,
  type QuerySnapshot,
} from "firebase/firestore";
import { db } from "./firebase";
import { asDate, type Row } from "./data";
import { groupVipHistory } from "./vipDuration";

// Each member has two possible receipt keys, including legacy references.
export const receiptGroupSize = 15;
export function receiptQuery(ids: string[]) {
  return query(
    collection(db, "payment_transactions"),
    or(
      where("user_uid", "in", ids),
      where(
        "user_ref",
        "in",
        ids.map((id) => doc(db, "user", id)),
      ),
    ),
  );
}

const rowsOf = (snapshot: QuerySnapshot): Row[] =>
  snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));

// Preserve the former orderBy("created_at", "desc") for charts and payments.
// Badge calculations also need receipts that predate this field.
function datedRows(rows: Row[]) {
  return rows
    .filter((row) => "created_at" in row)
    .sort(
      (a, b) =>
        (asDate(b.created_at)?.getTime() ?? 0) -
          (asDate(a.created_at)?.getTime() ?? 0) ||
        (b.created_at?.nanoseconds ?? 0) - (a.created_at?.nanoseconds ?? 0) ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    );
}

type Snapshot = {
  byMember: Map<string, Row[]>;
  all: Row[] | null;
  loading: boolean;
  error: string;
};
const empty = (): Snapshot => ({
  byMember: new Map(),
  all: null,
  loading: true,
  error: "",
});

// One store per authenticated admin. Reuse live results on navigation, then
// release all listeners after two minutes away from the relevant screens.
export function createPaymentHistory() {
  const subscribers = new Set<() => void>();
  const stops: (() => void)[] = [];
  const requested = new Set<string>();
  let state = empty();
  let full = false;
  let generation = 0;
  let timer: number | undefined;
  function publish(next: Snapshot) {
    state = next;
    subscribers.forEach((fn) => fn());
  }
  function reset() {
    generation++;
    window.clearTimeout(timer);
    stops.splice(0).forEach((stop) => stop());
    requested.clear();
    full = false;
    publish(empty());
  }
  function listen(ids?: string[]) {
    const version = generation;
    const source = ids
      ? receiptQuery(ids)
      : collection(db, "payment_transactions");
    stops.push(
      onSnapshot(
        source,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (version !== generation) return;
          const confirmed =
            !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
          if (!ids) {
            const rows = rowsOf(snapshot);
            publish({
              all: datedRows(rows),
              byMember: confirmed ? groupVipHistory(rows) : new Map(),
              loading: !confirmed,
              error: "",
            });
            return;
          }
          const byMember = new Map(state.byMember);
          const received = confirmed && groupVipHistory(rowsOf(snapshot));
          for (const id of ids) {
            if (received) byMember.set(id, received.get(id) ?? []);
            else byMember.delete(id);
          }
          publish({
            ...state,
            byMember,
            loading: byMember.size !== requested.size,
          });
        },
        (error) => {
          if (version !== generation) return;
          // Never keep showing a badge based on a failed or revoked subscription.
          reset();
          publish({ ...empty(), loading: false, error: error.message });
        },
      ),
    );
  }
  function load(ids: string[]) {
    if (full || state.error) return;
    const missing = [...new Set(ids)].filter((id) => !requested.has(id));
    if (!missing.length) return;
    missing.forEach((id) => requested.add(id));
    publish({ ...state, loading: true });
    for (let i = 0; i < missing.length; i += receiptGroupSize)
      listen(missing.slice(i, i + receiptGroupSize));
  }
  function loadAll() {
    if (full) return;
    reset();
    full = true;
    listen();
  }
  async function forExport(ids: string[]) {
    const version = generation;
    const missing = full ? [] : ids.filter((id) => !requested.has(id));
    const result = new Map<string, Row[]>();
    // Only fill the gaps in the filtered export. No additional live listeners.
    const reads = [];
    for (let i = 0; i < missing.length; i += receiptGroupSize) {
      reads.push(
        getDocsFromServer(receiptQuery(missing.slice(i, i + receiptGroupSize))),
      );
    }
    const pages = await Promise.all(reads);
    if (version !== generation || state.error || state.loading)
      throw new Error(state.error || "Historique VIP indisponible. Réessayez.");
    const extra = groupVipHistory(pages.flatMap(rowsOf));
    for (const id of ids)
      result.set(id, state.byMember.get(id) ?? extra.get(id) ?? []);
    return result;
  }
  return {
    load,
    loadAll,
    reset,
    forExport,
    read: () => state,
    subscribe(fn: () => void) {
      window.clearTimeout(timer);
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
        if (!subscribers.size) timer = window.setTimeout(reset, 120_000);
      };
    },
  };
}
