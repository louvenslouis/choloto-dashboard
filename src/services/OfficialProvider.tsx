import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMatch } from "react-router-dom";
import {
  collection,
  getDocsFromServer,
  query,
  where,
  Timestamp,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import { fetchOfficial } from "./official";
import {
  publishOfficial,
  matchesPublished,
  type Proposal,
} from "./publications";
import { errorMessage } from "./data";
type State = {
  proposals: Proposal[];
  warnings: string[];
  published: Set<string>;
  loading: boolean;
  automatic: boolean;
  setAutomatic: (value: boolean) => void;
  refresh: () => Promise<void>;
};
const refreshInterval = 10 * 60_000;
const Context = createContext<State | null>(null);
export function OfficialProvider({
  children,
  uid,
}: {
  children: ReactNode;
  uid: string;
}) {
  const key = `choloto-auto-publication-${uid}`;
  const [automatic, setAutomaticState] = useState(
      () =>
        (localStorage.getItem(key) ??
          localStorage.getItem(
            `flutter.tirages_automatic_publication_${uid}`,
          )) === "true",
    ),
    [proposals, setProposals] = useState<Proposal[]>([]),
    [warnings, setWarnings] = useState<string[]>([]),
    [published, setPublished] = useState(new Set<string>()),
    [loading, setLoading] = useState(false);
  const enabled = Boolean(useMatch("/tirages")) || automatic;
  const auto = useRef(automatic),
    lastSuccess = useRef(0),
    pending = useRef(false),
    active = useRef(false);
  const refresh = useCallback(async () => {
    const canRead = () =>
      active.current &&
      auth.currentUser?.uid === uid &&
      (auto.current || document.visibilityState === "visible");
    if (pending.current || !canRead()) return;
    const started = Date.now();
    pending.current = true;
    lastSuccess.current = 0;
    setLoading(true);
    try {
      const result = await fetchOfficial();
      if (!canRead()) return;
      setProposals(result.proposals);
      setWarnings(result.warnings);
      if (!result.proposals.length) return;
      // Server reads are mandatory before automatic writes: cached history can miss legacy records.
      const since = Math.min(
        ...result.proposals.map((p) => {
          const midnight = new Date(p.date);
          midnight.setHours(0, 0, 0, 0);
          return Math.min(midnight.getTime(), p.date.getTime() - 18 * 3600000);
        }),
      );
      const history = await getDocsFromServer(
        query(
          collection(db, "resultats"),
          where("date", ">=", Timestamp.fromMillis(since)),
        ),
      );
      if (!active.current || auth.currentUser?.uid !== uid) return;
      const ids = new Set<string>();
      for (const p of result.proposals)
        if (
          history.docs.some((d) =>
            matchesPublished({ ...d.data(), id: d.id }, p),
          )
        )
          ids.add(p.id);
      setPublished(ids);
      for (const p of result.proposals) {
        if (!active.current || !auto.current || auth.currentUser?.uid !== uid)
          break;
        if (!ids.has(p.id)) {
          await publishOfficial(p, true);
          if (!active.current || auth.currentUser?.uid !== uid) return;
          ids.add(p.id);
          setPublished(new Set(ids));
        }
      }
      if (!result.warnings.length) lastSuccess.current = started;
    } catch (error) {
      if (active.current)
        setWarnings((previous) => [
          ...previous,
          `Publication automatique suspendue : ${errorMessage(error)}`,
        ]);
    } finally {
      pending.current = false;
      if (active.current) setLoading(false);
    }
  }, [uid]);
  useEffect(() => {
    if (!enabled) return;
    active.current = true;
    let timer: number;
    const poll = () => {
      // The user or a resumed tab may have checked since this timer was set.
      const remaining = lastSuccess.current + refreshInterval - Date.now();
      if (remaining <= 0) void refresh();
      timer = window.setTimeout(
        poll,
        remaining > 0 ? remaining : refreshInterval,
      );
    };
    poll();
    const wake = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSuccess.current >= refreshInterval
      )
        void refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      active.current = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [refresh, enabled]);
  function setAutomatic(value: boolean) {
    auto.current = value;
    setAutomaticState(value);
    localStorage.setItem(key, String(value));
    if (value) {
      lastSuccess.current = 0;
      void refresh();
    }
  }
  return (
    <Context.Provider
      value={{
        proposals,
        warnings,
        published,
        loading,
        automatic,
        setAutomatic,
        refresh,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useOfficial() {
  const context = useContext(Context);
  if (!context) throw new Error("OfficialProvider manquant");
  return context;
}
