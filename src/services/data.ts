import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  Timestamp,
  type DocumentData,
  type DocumentReference,
} from "firebase/firestore";
import { db } from "./firebase";
export type Row = DocumentData & { id: string };
export function useCollection(
  path: string | null,
  sort = "date",
  count = 100,
  after = 0,
  equalField = "",
  equalValue = "",
  revision = 0,
  through = 0,
) {
  const [state, setState] = useState<{
    rows: Row[];
    loading: boolean;
    error: string;
  }>({ rows: [], loading: true, error: "" });
  useEffect(() => {
    setState({ rows: [], loading: true, error: "" });
    if (!path) return;
    return onSnapshot(
      query(
        collection(db, path),
        ...(equalField ? [where(equalField, "==", equalValue)] : []),
        ...(sort ? [orderBy(sort, "desc")] : []),
        ...(count > 0 ? [limit(count)] : []),
        ...(after ? [where(sort, ">=", Timestamp.fromMillis(after))] : []),
        ...(through ? [where(sort, "<=", Timestamp.fromMillis(through))] : []),
      ),
      (snapshot) =>
        setState({
          rows: snapshot.docs.map((d) => ({ ...d.data(), id: d.id })),
          loading: false,
          error: "",
        }),
      (error) => setState({ rows: [], loading: false, error: error.message }),
    );
  }, [path, sort, count, after, equalField, equalValue, revision, through]);
  return state;
}
export function useDocument(path: string | null, confirmMissing = false) {
  const ref = useMemo(() => (path ? doc(db, path) : null), [path]);
  const [state, setState] = useState<{
    ref: DocumentReference;
    data: Row | null;
    error: string;
  } | null>(null);
  useEffect(() => {
    if (!ref) return;
    return onSnapshot(
      ref,
      { includeMetadataChanges: confirmMissing },
      (snapshot) => {
        if (
          confirmMissing &&
          !snapshot.exists() &&
          (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
        )
          return;
        setState({
          ref,
          data: snapshot.exists()
            ? { ...snapshot.data(), id: snapshot.id }
            : null,
          error: "",
        });
      },
      (error) => setState({ ref, data: null, error: error.message }),
    );
  }, [ref, confirmMissing]);
  return state && state.ref === ref
    ? { data: state.data, loading: false, error: state.error }
    : { data: null, loading: Boolean(path), error: "" };
}
export function asDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof value.toDate === "function"
  )
    return value.toDate();
  return null;
}
export function dateLabel(value: unknown, time = false) {
  const d = asDate(value);
  return d
    ? new Intl.DateTimeFormat("fr-HT", {
        dateStyle: "medium",
        ...(time ? { timeStyle: "short" as const } : {}),
      }).format(d)
    : "—";
}
export const numberLabel = (value: number) =>
  new Intl.NumberFormat("fr-HT").format(value);
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Opération impossible. Réessayez.";
export function localDateInput(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
