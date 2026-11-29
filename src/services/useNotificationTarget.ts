import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useDocument, type Row } from "./data";

export function useNotificationTarget(
  parameter: string,
  collection: string,
  rows: Row[],
  whenMissing: "showError" | "clearSelection" = "showError",
) {
  const [params, setParams] = useSearchParams();
  const raw = params.get(parameter);
  const id =
    raw &&
    !raw.includes("/") &&
    raw !== "." &&
    raw !== ".." &&
    new TextEncoder().encode(raw).length <= 1500
      ? raw
      : null;
  const listed = rows.find((row) => row.id === id);
  const clearMissing = whenMissing === "clearSelection";
  const lookup = useDocument(
    id && !listed ? collection + "/" + id : null,
    clearMissing,
  );
  const row = listed ?? (id && lookup.data?.id === id ? lookup.data : null);
  const select = useCallback(
    (value: string | null) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (value) next.set(parameter, value);
          else next.delete(parameter);
          return next;
        },
        { replace: true },
      );
    },
    [parameter, setParams],
  );
  const missing = !!id && !row && !lookup.loading && !lookup.error;
  useEffect(() => {
    if (missing && clearMissing) select(null);
  }, [missing, clearMissing, select]);
  return {
    id,
    row,
    select,
    error:
      lookup.error ||
      (missing && !clearMissing ? "Ce dossier n’est plus disponible." : ""),
  };
}
