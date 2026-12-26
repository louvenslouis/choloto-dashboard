import { useEffect, useRef, useState } from "react";
import { LoaderCircle, UsersRound } from "lucide-react";
import {
  loadActiveProfiles,
  loadAudience,
  loadRealtime,
  type AudienceOverview,
  type AudienceDays,
} from "../services/audience";
import LineChart from "./TrendChart";

const periods = [1, 7, 30, 90] as const;
const format = (n?: number | null) => n?.toLocaleString("fr-HT") ?? "—";

function RecentUsers({ refresh }: { refresh: Date }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const update = async () => {
      if (document.hidden || pending) return;
      pending = true;
      const next = await loadRealtime(controller.signal).catch(() => null);
      pending = false;
      if (!controller.signal.aborted) setCount(next);
    };
    void update();
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      clearInterval(timer);
      controller.abort();
    };
  }, [refresh]);
  return (
    <span className="audience-recent">
      {count !== null && <i />} <b>{format(count)}</b>{" "}
      {count !== null && count < 2 ? "actif" : "actifs"} · 30 min
    </span>
  );
}

export default function AudiencePanel({ refresh }: { refresh: Date }) {
  const panel = useRef<HTMLElement>(null);
  // Keep the four period reports in this panel only. Manual refresh bypasses them.
  const reports = useRef(
    new Map<
      AudienceDays,
      { data: AudienceOverview | null; time: number; refresh: Date }
    >(),
  );
  const [visible, setVisible] = useState(false);
  const [days, setDays] = useState<AudienceDays>(30);
  const [data, setData] = useState<AudienceOverview | null>();
  const [profiles, setProfiles] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setVisible(entry.contentRect.width > 0);
    });
    observer.observe(panel.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    setProfiles(null);
    setFailed(false);
    loadActiveProfiles(days, new Date()).then(
      (count) => {
        if (!signal.aborted) setProfiles(count);
      },
      () => {
        if (!signal.aborted) setProfiles(null);
      },
    );
    const cached = reports.current.get(days);
    if (cached?.refresh === refresh && Date.now() - cached.time < 60_000) {
      setData(cached.data);
      return () => controller.abort();
    }
    setData(undefined);
    loadAudience(days, signal)
      .then((result) => {
        if (signal.aborted) return;
        reports.current.set(days, { data: result, time: Date.now(), refresh });
        setData(result);
      })
      .catch(() => {
        if (signal.aborted) return;
        setData(null);
        setFailed(true);
      });
    return () => controller.abort();
  }, [visible, days, refresh, retry]);

  const memberPercent = data?.visitors
    ? Math.round((100 * data.signedIn) / data.visitors)
    : null;
  return (
    <section ref={panel} className="audience" aria-label="Utilisateurs">
      <div className="audience-heading">
        <h2>
          <UsersRound size={20} aria-hidden="true" /> Utilisateurs
        </h2>
        {visible && <RecentUsers refresh={refresh} />}
        <div
          className="audience-periods"
          role="group"
          aria-label="Période utilisateurs"
        >
          {periods.map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={days === period}
              onClick={() => setDays(period)}
            >
              {period === 1 ? "Aujourd’hui" : `${period} jours`}
            </button>
          ))}
        </div>
      </div>
      {data === undefined ? (
        <div
          className="audience-loading"
          role="status"
          aria-label="Chargement des visiteurs"
        >
          <LoaderCircle className="spin" size={22} aria-hidden="true" />
        </div>
      ) : (
        <>
          <div className="audience-body">
            <dl className="audience-summary">
              <div>
                <dt>Visiteurs uniques</dt>
                <dd className="legacy-stat-value">{format(data?.visitors)}</dd>
              </div>
              <div>
                <dt>Sans connexion</dt>
                <dd>
                  {format(data?.signedOut)}
                  {memberPercent !== null && (
                    <span>{100 - memberPercent} %</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Avec compte</dt>
                <dd>
                  {format(data?.signedIn)}
                  {memberPercent !== null && <span>{memberPercent} %</span>}
                </dd>
              </div>
            </dl>
            {data && data.visitors > 0 && (
              <div className="legacy-chart">
                <LineChart
                  height={144}
                  start={data.trend.start}
                  hourly={days === 1}
                  values={data.trend.signedOut}
                  valueLabel="Sans connexion"
                  comparison={{
                    values: data.trend.signedIn,
                    label: "Avec compte",
                    color: "var(--audience-member)",
                  }}
                  ariaLabel={`Visiteurs sans connexion et avec compte par ${days === 1 ? "heure" : "jour"}`}
                />
              </div>
            )}
            {failed && (
              <div className="audience-error">
                <span role="alert">Visites indisponibles</span>
                <button type="button" onClick={() => setRetry((n) => n + 1)}>
                  Réessayer
                </button>
              </div>
            )}
          </div>
          <dl className="audience-metrics">
            <div>
              <dt>Mode invité</dt>
              <dd>{format(data?.guests)}</dd>
            </div>
            <div>
              <dt>Nouveaux visiteurs</dt>
              <dd>{format(data?.newUsers)}</dd>
            </div>
            <div>
              <dt>Profils actifs</dt>
              <dd>{format(profiles)}</dd>
            </div>
            <div>
              <dt>Sessions</dt>
              <dd>{format(data?.sessions)}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
