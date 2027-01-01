import { predictionPeriods } from "../services/publications";
import LineChart from "../components/TrendChart";
import AudiencePanel from "../components/AudiencePanel";
import CommunitySwitch from "../components/CommunitySwitch";
import PosterPanel from "../components/PosterPanel";
import { useBingoReactionHistory } from "../services/bingoReactionHistory";
import { vipPeriodStart, vipHistory } from "../services/vipHistory";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { Link } from "react-router-dom";
import {
  clearActivityCounts,
  loadActivityCounts,
  type ActivityCounts,
} from "../services/bingoActivityCounts";
import {
  Crown,
  Users,
  Trophy,
  ThumbsUp,
  Receipt,
  Headphones,
  MessageCircle,
  ChevronRight,
  CalendarDays,
  Eraser,
  ListFilter,
  Plus,
  ListChecks,
  ArrowUpRight,
  RefreshCw,
  Settings,
  Ticket,
  ChartNoAxesCombined,
} from "lucide-react";
import { LuckyCross } from "../components/LuckyCross";
import { auth } from "../services/firebase";
import { asDate, dateLabel, useCollection, type Row } from "../services/data";
import { useMemberDirectory } from "../services/MemberDirectory";
import { usePaymentHistory } from "../services/useVipHistory";
import { Status } from "../components/ui";
const day = 86400000;
const vipPeriods = [
  { days: 30, label: "30 jours" },
  { days: 90, label: "3 mois" },
  { days: 180, label: "6 mois" },
];
function readCleanedActivity(key: string): ActivityCounts {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") ?? {};
  } catch {
    return {};
  }
}
export default function Dashboard() {
  const [now, setNow] = useState(() => new Date());
  const [statistics, setStatistics] = useState(false);
  const statsPanel = useRef<HTMLElement>(null);
  const posterPanel = useRef<HTMLElement>(null);
  const [statsRequested, setStatsRequested] = useState(false);
  useEffect(() => {
    if (statsRequested) return;
    // On desktop the panels can be laid out far below the initial viewport.
    // A restored scroll position may land directly on the poster panel.
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (
            entries.some(
              (entry) =>
                entry.isIntersecting && entry.boundingClientRect.width > 0,
            )
          )
            setStatsRequested(true);
        },
        { rootMargin: "120px 0px" },
      );
      observer.observe(statsPanel.current!);
      if (posterPanel.current) observer.observe(posterPanel.current);
      return () => observer.disconnect();
    }
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.width) return;
      observer.disconnect();
      setStatsRequested(true);
    });
    observer.observe(statsPanel.current!);
    return () => observer.disconnect();
  }, [statsRequested]);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [horizon, setHorizon] = useState(30);
  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const historyStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 29,
  ).getTime();
  const directory = useMemberDirectory();
  const reuseDirectory =
    statsRequested && directory.subscribed && !directory.error;
  const vipQuery = useCollection(
    statsRequested && !reuseDirectory ? "user" : null,
    "end_sub",
    0,
    now.getTime(),
  );
  const vipTransactions = usePaymentHistory(statsRequested);
  const memberQuery = useCollection(
    statsRequested && !reuseDirectory ? "user" : null,
    "created_time",
    0,
    historyStart,
  );
  const vip = reuseDirectory ? directory : vipQuery;
  const members = reuseDirectory ? directory : memberQuery;
  const bingo = useCollection(
    "bingo",
    "date",
    0,
    Math.min(month, historyStart),
  );
  const { history: reactions, error: reactionError } = useBingoReactionHistory(
    bingo.rows,
    historyStart,
    now,
    statsRequested && !bingo.loading && !bingo.error,
  );
  const won = reactions?.won.reduce((total, count) => total + count, 0);
  const lost = reactions?.lost.reduce((total, count) => total + count, 0);
  // Both lists use the same descending date order. Only reach further back
  // when the dashboard window alone cannot supply the latest ten entries.
  const useWindow = bingo.rows.length >= 10;
  const latest = useCollection(
    !bingo.loading && !useWindow ? "bingo" : null,
    "date",
    10,
  );
  const recent = useWindow ? bingo : latest;
  const payments = useCollection(
    "payment_requests",
    "",
    0,
    0,
    "status",
    "pending",
  );
  const support = useCollection(
    "support_conversations",
    "",
    0,
    0,
    "last_sender_role",
    "user",
  );
  const draws = useCollection("resultats", "date", 0, start);
  const predictions = useCollection("prediction", "date", 0, start);
  const cross = useCollection("croix", "date", 0, start);
  const activityKey = `bingo-activity-cleaned:${auth.currentUser?.uid}`;
  const [cleanedActivity, setCleanedActivity] = useState(() =>
    readCleanedActivity(activityKey),
  );
  const [activityCounts, setActivityCounts] = useState<ActivityCounts | null>(
    null,
  );
  const activity =
    activityCounts &&
    Object.entries(activityCounts).reduce(
      (total, [id, counts]) => ({
        comments:
          total.comments +
          Math.max(0, counts.comments - (cleanedActivity[id]?.comments || 0)),
        reactions:
          total.reactions +
          Math.max(0, counts.reactions - (cleanedActivity[id]?.reactions || 0)),
      }),
      { comments: 0, reactions: 0 },
    );
  const cleanActivity = () => {
    if (!activityCounts) return;
    try {
      const next = { ...cleanedActivity, ...activityCounts };
      localStorage.setItem(activityKey, JSON.stringify(next));
      setCleanedActivity(next);
      setActivityError("");
    } catch {
      setActivityError(
        "Impossible d’enregistrer le nettoyage sur ce navigateur.",
      );
    }
  };
  const [activityError, setActivityError] = useState("");
  useEffect(() => {
    let active = true;
    setActivityCounts(null);
    setActivityError("");
    if (recent.loading || recent.error) return;
    loadActivityCounts(recent.rows.slice(0, 10).map((row) => row.id))
      .then((counts) => {
        if (active) setActivityCounts(counts);
      })
      .catch((e) => {
        if (active) setActivityError(e.message);
      });
    return () => {
      active = false;
    };
  }, [recent.rows, recent.loading, recent.error, now]);
  const registrations = new Map<string, number>();
  let registrationCount = 0;
  for (const member of members.rows) {
    const created = asDate(member.created_time);
    if (!created || created.getTime() < historyStart || created > now) continue;
    const key = created.toDateString();
    registrations.set(key, (registrations.get(key) ?? 0) + 1);
    registrationCount++;
  }
  const monthBingo = bingo.rows.filter((r) => {
    const date = asDate(r.date)?.getTime();
    return date != null && date >= month && date <= now.getTime();
  });
  const validVip = vip.rows.filter(
    (r) => (asDate(r.end_sub)?.getTime() ?? 0) >= now.getTime(),
  );
  const renewal = validVip.filter(
    (r) => (asDate(r.end_sub)?.getTime() ?? 0) <= now.getTime() + 7 * day,
  ).length;
  const waiting = support.rows.filter(
    (r) => !["treated", "deleting"].includes(r.status),
  ).length;
  const periods = new Set(
    predictions.rows.map((r) =>
      String(r.periode ?? "")
        .trim()
        .toLowerCase(),
    ),
  );
  const missingPeriods = predictionPeriods.filter(
    (p) => !periods.has(p.toLowerCase()),
  );
  const activeBingo = monthBingo.some(
    (r) => (asDate(r.expiration)?.getTime() ?? 0) > now.getTime(),
  );
  const operations = [
    {
      label: "Tirages",
      path: "/tirages",
      icon: Ticket,
      color: "#E6B800",
      ready: draws.rows.length > 0,
      detail: draws.rows[0]
        ? `${draws.rows[0].tirage?.toUpperCase()} · ${draws.rows[0].periode}`
        : "Aucun tirage aujourd’hui",
      status: draws.rows.length
        ? `${draws.rows.length} publié${draws.rows.length > 1 ? "s" : ""}`
        : "À publier",
      state: draws,
    },
    {
      label: "Prédictions",
      path: "/predictions",
      icon: ChartNoAxesCombined,
      color: "#6D5BD0",
      ready: missingPeriods.length === 0,
      detail: (missingPeriods.length ? missingPeriods : predictionPeriods).join(
        " · ",
      ),
      status:
        missingPeriods.length === 0
          ? "Complet"
          : `${predictionPeriods.length - missingPeriods.length}/${predictionPeriods.length}`,
      state: predictions,
    },
    {
      label: "BINGO",
      path: "/publications",
      icon: Trophy,
      color: "#E34D59",
      ready: activeBingo,
      detail: monthBingo[0]
        ? dateLabel(monthBingo[0].date, true)
        : "Aucune publication active",
      status: activeBingo ? "Actif" : "À publier",
      state: bingo,
    },
    {
      label: "Croix de la chance",
      path: "/croix",
      icon: LuckyCross,
      color: "#3A7CA5",
      ready: cross.rows.length > 0,
      detail: cross.rows[0]
        ? dateLabel(cross.rows[0].date, true)
        : "Aucune publication aujourd’hui",
      status: cross.rows.length ? "Publié" : "À publier",
      state: cross,
    },
  ];
  const statusesKnown = operations.every(
    ({ state }) => !state.loading && !state.error,
  );
  const remaining = operations.filter((operation) => !operation.ready);
  const filtered = pendingOnly && statusesKnown && remaining.length > 0;
  const vipStart = vipPeriodStart(now, horizon);
  const user = auth.currentUser;
  const metric = (state: { loading: boolean; error: string }, count: number) =>
    state.loading || state.error ? "—" : count.toLocaleString("fr-HT");
  return (
    <div
      className={`overview ${statistics ? "show-statistics" : "show-tasks"}`}
    >
      <div className="overview-header">
        <div>
          <h1>Vue d’ensemble</h1>
          <small>
            <CalendarDays size={14} aria-hidden="true" />
            {now.toLocaleDateString("fr-HT", { dateStyle: "full" })}
          </small>
        </div>
        <CommunitySwitch />
        <div className="actions">
          <nav className="overview-shortcuts" aria-label="Actions rapides">
            {[
              { label: "Saisir un tirage", path: "/tirages", icon: Plus },
              {
                label: "Créer une prédiction",
                path: "/predictions",
                icon: ChartNoAxesCombined,
              },
              { label: "Gérer les membres", path: "/users", icon: Users },
            ].map(({ label, path, icon: Icon }) => (
              <Link key={path} to={path} title={label} aria-label={label}>
                <Icon size={17} />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
          <button
            className="refresh-dashboard"
            aria-label="Actualiser"
            title="Actualiser"
            onClick={() => {
              clearActivityCounts();
              setNow(new Date());
            }}
          >
            <RefreshCw key={now.getTime()} size={18} />
          </button>
          <Link
            className="avatar account-link"
            to="/settings"
            aria-label="Paramètres du compte"
            title={user?.email || "Paramètres du compte"}
          >
            {(user?.email || "A")[0].toUpperCase()}
            <Settings className="account-gear" size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="mobile-segments">
        <button
          className={!statistics ? "active" : ""}
          aria-pressed={!statistics}
          onClick={() => setStatistics(false)}
        >
          <ListChecks size={16} /> À traiter
        </button>
        <button
          className={statistics ? "active" : ""}
          aria-pressed={statistics}
          onClick={() => {
            setStatsRequested(true);
            setStatistics(true);
          }}
        >
          <ChartNoAxesCombined size={16} /> Statistiques
        </button>
      </div>
      <div className="task-tiles">
        {[
          {
            title: "Paiements à traiter",
            detail: (
              <>
                <b>{metric(payments, payments.rows.length)}</b> en attente
              </>
            ),
            icon: Receipt,
            path: "/payment-reviews",
            tone: "gold",
          },
          {
            title: "Service client",
            detail: (
              <>
                <b>{metric(support, waiting)}</b> à traiter
              </>
            ),
            icon: Headphones,
            path: "/support-inbox",
            tone: "blue",
          },
          {
            title: "Activité BINGO",
            detail: activity ? (
              <>
                <span>
                  <b>{activity.comments}</b> commentaire
                  {activity.comments === 1 ? "" : "s"}
                </span>
                {" • "}
                <span>
                  <b>{activity.reactions}</b> réaction
                  {activity.reactions === 1 ? "" : "s"}
                </span>
              </>
            ) : (
              "—"
            ),
            icon: MessageCircle,
            path: "/publications/history",
            tone: "green",
          },
        ].map((item) => (
          <div className="task-tile-container" key={item.title}>
            <Link className="task-tile" to={item.path}>
              <span className={`task-icon ${item.tone}`}>
                <item.icon size={21} />
              </span>
              <div>
                <strong>{item.title}</strong>
                <small>{item.detail}</small>
              </div>
              <ChevronRight size={18} />
            </Link>
            {item.title === "Activité BINGO" && (
              <button
                className="activity-clean"
                onClick={cleanActivity}
                disabled={
                  !activity ||
                  !!activityError ||
                  (activity.comments === 0 && activity.reactions === 0)
                }
                aria-label="Clean l’activité BINGO"
                title="Remettre les compteurs à zéro"
              >
                <Eraser size={17} />
              </button>
            )}
          </div>
        ))}
      </div>
      <Status
        error={[
          payments.error,
          support.error,
          recent.error,
          activityError,
          vipTransactions.error,
          vip.error,
          members.error,
          bingo.error,
          reactionError,
          draws.error,
          predictions.error,
          cross.error,
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      <div className="overview-panels">
        <AudiencePanel refresh={now} />
        <section className="operations panel">
          <div className="operations-heading">
            <h2>Aujourd’hui</h2>
            <span className="operation-progress">
              {statusesKnown
                ? `${operations.length - remaining.length}/${operations.length}`
                : "—"}
            </span>
            <button
              type="button"
              aria-pressed={filtered}
              disabled={!statusesKnown || !remaining.length}
              onClick={() => setPendingOnly(!filtered)}
            >
              <ListFilter size={15} />À publier{" "}
              {statusesKnown ? remaining.length : "—"}
            </button>
          </div>
          <div className="operation-list">
            {(filtered ? remaining : operations).map((o) => {
              const known = !o.state.loading && !o.state.error;
              return (
                <Link className="operation-row" key={o.label} to={o.path}>
                  <span
                    className="task-icon"
                    style={{ "--icon-color": o.color } as CSSProperties}
                  >
                    <o.icon size={19} />
                  </span>
                  <div>
                    <strong>{o.label}</strong>
                    <small>{known ? o.detail : "—"}</small>
                  </div>
                  <span
                    className={`operation-status ${known ? (o.ready ? "complete" : "pending") : ""}`}
                  >
                    {known ? o.status : "—"}
                  </span>
                  <ChevronRight size={15} />
                </Link>
              );
            })}
          </div>
        </section>
      </div>
      <section
        ref={statsPanel}
        className="legacy-stats"
        aria-label="Statistiques"
        tabIndex={0}
      >
        <Stat
          title="VIP actifs"
          value={metric(vip, validVip.length)}
          detail={`${metric(vip, renewal)} à renouveler sous 7 jours`}
          color="var(--stat-vip)"
          icon={<Crown size={20} />}
          path="/users"
          footer={
            <div className="vip-periods" role="group" aria-label="Période VIP">
              {vipPeriods.map(({ days, label }) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={horizon === days}
                  onClick={() => setHorizon(days)}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          <LineChart
            height={120}
            valueLabel="VIP actifs"
            monthlyAxis={horizon !== 30}
            values={
              vipTransactions.loading || vipTransactions.error
                ? []
                : vipHistory(
                    vipTransactions.rows,
                    vipStart,
                    now,
                    validVip.length,
                  )
            }
            start={vipStart.getTime()}
          />
        </Stat>
        <Stat
          title="Bingo mensuel"
          value={metric(bingo, monthBingo.length)}
          detail={
            monthBingo.length === 1 ? "validé ce mois" : "validés ce mois"
          }
          color="var(--stat-bingo)"
          icon={<Trophy size={20} />}
          path="/publications/history"
          footer={
            <span>
              {now.toLocaleDateString("fr-FR", {
                month: "long",
                year: "numeric",
              })}
            </span>
          }
        >
          <MonthGrid now={now} rows={monthBingo} />
        </Stat>
        <Stat
          title="Réactions Bingo"
          value={
            won != null && lost != null
              ? (won + lost).toLocaleString("fr-HT")
              : "—"
          }
          detail="réactions sur 30 jours"
          color="var(--stat-reactions)"
          icon={<ThumbsUp size={20} />}
          path="/publications/history"
          footer={
            <div className="bingo-reaction-legend">
              <span>
                Gagné <b>{won?.toLocaleString("fr-HT") ?? "—"}</b>
              </span>
              <span>
                Pas gagné <b>{lost?.toLocaleString("fr-HT") ?? "—"}</b>
              </span>
            </div>
          }
        >
          <LineChart
            height={120}
            start={historyStart}
            values={reactions?.won ?? []}
            valueLabel="Gagné"
            comparison={{
              values: reactions?.lost ?? [],
              label: "Pas gagné",
              color: "var(--bingo-no-gain)",
            }}
            ariaLabel="Réactions Bingo par jour, gagné et pas gagné"
          />
        </Stat>
        <Stat
          title="Nouveaux membres"
          value={metric(members, registrationCount)}
          detail={
            registrationCount === 1
              ? "inscription sur 30 jours"
              : "inscriptions sur 30 jours"
          }
          color="var(--stat-members)"
          icon={<Users size={20} />}
          path="/users"
          footer={
            <span>
              {new Date(historyStart).toLocaleDateString("fr-FR")} –{" "}
              {now.toLocaleDateString("fr-FR")}
            </span>
          }
        >
          <LineChart
            height={120}
            values={
              members.loading || members.error
                ? []
                : Array.from({ length: 30 }, (_, i) => {
                    const date = new Date(historyStart);
                    date.setDate(date.getDate() + i);
                    return registrations.get(date.toDateString()) ?? 0;
                  })
            }
            start={historyStart}
          />
        </Stat>
      </section>
      <PosterPanel
        panel={posterPanel}
        enabled={statsRequested}
        today={start}
        payments={vipTransactions}
      />
    </div>
  );
}
function Stat({
  title,
  value,
  detail,
  color,
  icon,
  path,
  footer,
  children,
}: {
  title: string;
  value: string;
  detail: string;
  color: string;
  icon: ReactNode;
  path: string;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="legacy-stat"
      style={{ "--chart-color": color } as CSSProperties}
    >
      <Link className="legacy-stat-title" to={path}>
        <span aria-hidden="true">{icon}</span>
        <strong>{title}</strong>
        <ArrowUpRight size={18} aria-hidden="true" />
      </Link>
      <div className="legacy-stat-summary">
        <strong className="legacy-stat-value">{value}</strong>
        <small>{detail}</small>
      </div>
      <div className="legacy-chart">{children}</div>
      <div className="legacy-stat-footer">{footer}</div>
    </section>
  );
}
function MonthGrid({ now, rows }: { now: Date; rows: Row[] }) {
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const offset =
    (new Date(now.getFullYear(), now.getMonth(), 1).getDay() + 6) % 7;
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const counts = Array.from(
    { length: days },
    (_, i) => rows.filter((r) => asDate(r.date)?.getDate() === i + 1).length,
  );
  const maximum = Math.max(1, ...counts),
    weeks = Math.ceil((offset + days) / 7);
  const colors = [
    "var(--day-empty)",
    "#87d4b5",
    "#4eb68e",
    "#26936a",
    "#0b724d",
  ];
  return (
    <div
      className="interactive-chart"
      onPointerLeave={() => setActiveDay(null)}
    >
      <div className="bingo-calendar" role="group" aria-label="BINGO du mois">
        {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((label, i) => (
          <span key={label} style={{ gridColumn: i + 2, gridRow: 1 }}>
            {label}
          </span>
        ))}
        {Array.from({ length: weeks }, (_, i) => (
          <span key={i} style={{ gridColumn: 1, gridRow: i + 2 }}>
            S{i + 1}
          </span>
        ))}
        {counts.map((count, i) => {
          const d = i + 1,
            future = d > now.getDate(),
            level =
              count === 0 ? 0 : Math.min(4, Math.ceil((count / maximum) * 4));
          const label = `${String(d).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()} : ${future ? "à venir" : `${count} Bingo validé${count === 1 ? "" : "s"}`}`;
          return (
            <span
              key={d}
              role="img"
              className={`bingo-day${activeDay === d ? " is-active" : ""}`}
              tabIndex={0}
              onPointerEnter={() => setActiveDay(d)}
              onFocus={() => setActiveDay(d)}
              onBlur={() => setActiveDay(null)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setActiveDay(null);
              }}
              style={{
                gridColumn: 2 + ((offset + i) % 7),
                gridRow: 2 + Math.floor((offset + i) / 7),
                backgroundColor: future ? "transparent" : colors[level],
                borderColor:
                  d === now.getDate() ? "var(--stat-bingo)" : "var(--border)",
              }}
              aria-label={label}
            />
          );
        })}
      </div>
      {activeDay !== null && (
        <div className="chart-tooltip calendar-tooltip" role="tooltip">
          <span>
            {new Date(
              now.getFullYear(),
              now.getMonth(),
              activeDay,
            ).toLocaleDateString("fr-FR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </span>
          <strong>
            {activeDay > now.getDate()
              ? "À venir"
              : `${counts[activeDay - 1]} Bingo validé${counts[activeDay - 1] === 1 ? "" : "s"}`}
          </strong>
        </div>
      )}
    </div>
  );
}
