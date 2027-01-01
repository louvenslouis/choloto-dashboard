import { useEffect, useRef, useState } from "react";
import {
  collection,
  documentId,
  endAt,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { db } from "./firebase";
import { errorMessage, type Row } from "./data";

type Draw = QueryDocumentSnapshot;
type Window = {
  after?: Draw;
  through?: Draw;
  size: number;
  target: number;
  docs: Draw[];
  ready: boolean;
  error: string;
  stop: () => void;
};

const pageSize = 100;
const initial = {
  rows: [] as Row[],
  loading: true,
  error: "",
  more: false,
  hasHistory: false,
};

// A snapshot cursor includes the implicit descending document ID as well as
// the timestamp (including nanoseconds). Never round the cursor to a JS Date.
function samePosition(a: Draw, b: Draw) {
  return a.id === b.id && a.data().date?.valueOf() === b.data().date?.valueOf();
}

export function useDrawHistory(opened: boolean) {
  const [state, setState] = useState(initial);
  const loadMore = useRef<() => void>(() => {});
  useEffect(() => {
    if (!opened) return;
    const draws = collection(db, "resultats");
    const windows: Window[] = [];
    let wanted = pageSize;
    let hasHistory = false;

    function trim(from: number) {
      for (const part of windows.splice(from)) part.stop();
    }

    function listen(
      index: number,
      after?: Draw,
      through?: Draw,
      size = pageSize,
    ) {
      const part: Window = {
        after,
        through,
        size,
        target: wanted,
        docs: [],
        ready: false,
        error: "",
        stop: () => {},
      };
      windows.splice(index, 0, part);
      const source = query(
        draws,
        orderBy("date", "desc"),
        ...(after ? [startAfter(after)] : []),
        ...(through ? [endAt(through)] : []),
        limit(size),
      );
      part.stop = onSnapshot(
        source,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (!windows.includes(part)) return;
          part.docs = snapshot.docs;
          part.ready =
            !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
          if (part === windows[0] && part.ready) hasHistory = true;
          reconcile();
        },
        (error) => {
          if (!windows.includes(part)) return;
          part.error = errorMessage(error);
          reconcile();
        },
      );
    }

    function reconcile() {
      const seen = new Set<string>();
      for (const [i, part] of windows.entries()) {
        // Local snapshots may be incomplete or contain tentative timestamps.
        // Keep showing them without ever using them to change server cursors.
        if (!part.ready || part.error) break;
        for (const doc of part.docs) seen.add(doc.id);
        if (part.through) {
          if (part.docs.length < pageSize) continue;
          // A whole page has moved. Replace the correction and its suffix
          // with regular pages rather than stacking an unbounded listener.
          trim(i);
          listen(i, windows[i - 1].docs.at(-1));
          break;
        }
        if (seen.size >= wanted || part.docs.length < part.size) {
          trim(i + 1);
          break;
        }
        const last = part.docs.at(-1)!;
        const next = windows[i + 1];
        if (!next) {
          // Overlapping pages after a deletion can leave a short tail.
          // Grow just that tail, never reload an earlier full page.
          if (part.size < pageSize && part.target === wanted) {
            trim(i);
            const growth = Math.max(part.size, wanted - seen.size);
            listen(
              i,
              part.after,
              undefined,
              Math.min(pageSize, part.size + growth),
            );
          } else {
            listen(
              i + 1,
              last,
              undefined,
              Math.min(pageSize, wanted - seen.size),
            );
          }
          break;
        }
        const bridge = next.through ? next : undefined;
        const following = windows[i + (bridge ? 2 : 1)];
        if (
          following.ready &&
          following.docs.length &&
          seen.has(following.docs.at(-1)!.id)
        ) {
          // A batch deletion can make an entire subsequent page redundant.
          trim(i + 1);
          listen(
            i + 1,
            last,
            undefined,
            Math.min(pageSize, wanted - seen.size),
          );
          break;
        }
        // When the window now extends into its successor, overlapping rows
        // are already covered. Otherwise listen only to the displaced range.
        if (
          samePosition(last, following.after!) ||
          following.docs.some((doc) => samePosition(doc, last))
        ) {
          if (bridge) windows.splice(i + 1, 1)[0].stop();
          continue;
        }
        // Leave a little overlap as the gap grows. A burst of insertions
        // then needs logarithmically many new ranges instead of one per row.
        if (bridge && part.docs.some((doc) => samePosition(doc, bridge.after!)))
          continue;
        const overlap = Math.min(
          bridge?.docs.length ?? 0,
          part.docs.length - 1,
        );
        if (bridge) windows.splice(i + 1, 1)[0].stop();
        listen(i + 1, part.docs.at(-1 - overlap), following.after);
        break;
      }

      const rows = new Map<string, Row>();
      for (const part of windows) {
        for (const doc of part.docs) {
          if (!rows.has(doc.id))
            rows.set(doc.id, { ...doc.data(), id: doc.id });
        }
      }
      const failed = windows.find((part) => part.error);
      const ready = windows.every((part) => part.ready);
      const more = !!failed || (ready && rows.size >= wanted);
      setState({
        rows: [...rows.values()].slice(0, wanted),
        loading: windows.some((part) => !part.ready && !part.docs.length),
        error: failed?.error ?? "",
        more,
        hasHistory,
      });
      loadMore.current = () => {
        if (!more) return;
        loadMore.current = () => {};
        if (failed) {
          const i = windows.indexOf(failed);
          windows.splice(i, 1);
          failed.stop();
          listen(i, failed.after, failed.through, failed.size);
          setState((s) => ({ ...s, more: false, loading: true, error: "" }));
        } else {
          wanted += pageSize;
          reconcile();
        }
      };
    }

    setState({ ...initial, loading: true });
    listen(0);
    return () => {
      trim(0);
      loadMore.current = () => {};
    };
  }, [opened]);
  return { ...state, loadMore: () => loadMore.current() };
}

// Before the history is opened, only the unresolved official IDs affect
// the live "Publié" buttons. Historical matches are checked by OfficialProvider.
export function useLiveDrawIds(ids: string[] | null) {
  const pending = ids && JSON.stringify([...new Set(ids)].sort());
  const [key, setKey] = useState("[]");
  // Keep a stable subscription until the automatic batch finishes.
  useEffect(() => {
    if (pending !== null) setKey(pending);
  }, [pending]);
  const [live, setLive] = useState<Set<string>>(new Set());
  useEffect(() => {
    const targets: string[] = JSON.parse(key);
    if (!targets.length) {
      setLive(new Set());
      return;
    }
    return onSnapshot(
      query(collection(db, "resultats"), where(documentId(), "in", targets)),
      (snapshot) => setLive(new Set(snapshot.docs.map((doc) => doc.id))),
      () => setLive(new Set()),
    );
  }, [key]);
  return live;
}
