import { useEffect, useRef, useSyncExternalStore } from "react";
import { useMemberDirectory } from "./MemberDirectory";
import { receiptGroupSize } from "./paymentHistory";
import { asDate, useCollection, type Row } from "./data";

const inactive = () => () => {};

export function usePaymentHistory(enabled: boolean) {
  const { payments } = useMemberDirectory();
  const state = useSyncExternalStore(
    enabled ? payments.subscribe : inactive,
    payments.read,
  );
  useEffect(() => {
    if (enabled) payments.loadAll();
  }, [payments, enabled]);
  return {
    rows: state.all ?? [],
    error: enabled ? state.error : "",
    loading: !enabled || (!state.error && state.all === null),
  };
}

// A direct visit to Payments only needs the chosen date range. If statistics
// already have the full confirmed history, keep using that same live stream.
export function usePaymentRange(start: number, end: number, revision: number) {
  const { payments } = useMemberDirectory();
  const state = useSyncExternalStore(
    payments.read().all ? payments.subscribe : inactive,
    payments.read,
  );
  const reuse = state.all !== null;
  const valid = Number.isFinite(start) && Number.isFinite(end) && start <= end;
  const scoped = useCollection(
    valid && !reuse ? "payment_transactions" : null,
    "created_at",
    0,
    start,
    "",
    "",
    revision,
    end,
  );
  const rows = state.all ?? scoped.rows;
  return {
    rows: rows.filter((row) => {
      const date = asDate(row.created_at)?.getTime();
      return date !== undefined && date >= start && date <= end;
    }),
    loading: valid && (reuse ? state.loading : scoped.loading),
    error: valid && !reuse ? scoped.error : "",
    refresh: () => {
      if (state.all) payments.reset();
    },
  };
}

export function useVipHistory(rows: Row[], selectedId?: string) {
  const { payments, revision } = useMemberDirectory();
  const state = useSyncExternalStore(payments.subscribe, payments.read);
  const container = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(rows.map((r) => r.id));
  useEffect(() => {
    if (selectedId) payments.load([selectedId]);
  }, [payments, selectedId, revision]);
  useEffect(() => {
    if (state.all || state.error || !container.current) return;
    const ids: string[] = JSON.parse(key);
    if (!ids.length) return;
    if (ids.length <= receiptGroupSize) {
      payments.load(ids);
      return;
    }
    if (!("IntersectionObserver" in window)) {
      payments.loadAll();
      return;
    }
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!active) return;
        const groups = new Set<number>();
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          const index = Number(
            (entry.target as HTMLElement).dataset.memberIndex,
          );
          groups.add(index - (index % receiptGroupSize));
        }
        payments.load(
          [...groups].flatMap((i) => ids.slice(i, i + receiptGroupSize)),
        );
      },
      { rootMargin: "200px 0px" },
    );
    container.current
      .querySelectorAll("[data-member-index]")
      .forEach((card) => observer.observe(card));
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [key, payments, state.all, state.error, revision]);
  return {
    ...state,
    container,
    forExport: payments.forExport,
    receipts: (id: string) =>
      state.byMember.get(id) ?? (state.all && !state.loading ? [] : null),
  };
}
