import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Share2,
  Ticket,
  UsersRound,
  Trophy,
} from "lucide-react";
import {
  dateLabel,
  numberLabel,
  useCollection,
  useDocument,
  type Row,
} from "../services/data";
import {
  posterStats,
  posterAuthors,
  type PosterAuthor,
  sources,
  type PosterLink,
  type PosterMetrics,
  type Source,
} from "../services/posterStats";
import { LuckyCross } from "./LuckyCross";
import {
  collection,
  documentId,
  getDocsFromServer,
  query,
  where,
} from "firebase/firestore";
import { db } from "../services/firebase";
import { Status } from "./ui";
import "./PosterPanel.css";

const labels = {
  bingo: "Bingo",
  croix: "Croix de la chance",
  draw: "Tirages",
  community: "Communauté",
};
const icons = {
  bingo: Trophy,
  croix: LuckyCross,
  draw: Ticket,
  community: UsersRound,
};
const pageSize = 5;

function Revenue({ cents }: Pick<PosterMetrics, "cents">) {
  return cents.USD || cents.GDS ? (
    <>
      {cents.GDS > 0 && <span>{numberLabel(cents.GDS / 100)} GDS</span>}
      {cents.USD > 0 && <span>{numberLabel(cents.USD / 100)} USD</span>}
    </>
  ) : (
    "0"
  );
}

function Figures({
  stats,
  children,
}: {
  stats: PosterMetrics;
  children: ReactNode;
}) {
  return (
    <div className="poster-figures">
      <div className="poster-name">{children}</div>
      <dl>
        <div>
          <dt>Partages lancés</dt>
          <dd>{numberLabel(stats.sends)}</dd>
        </div>
        <div>
          <dt>Clics</dt>
          <dd>{numberLabel(stats.clicks)}</dd>
        </div>
        <div>
          <dt>Visiteurs uniques</dt>
          <dd>{numberLabel(stats.visitors.size)}</dd>
        </div>
        <div>
          <dt>Comptes</dt>
          <dd>{numberLabel(stats.accounts.size)}</dd>
        </div>
        <div>
          <dt>Abonnements</dt>
          <dd>{numberLabel(stats.subscriptions)}</dd>
        </div>
        <div>
          <dt>Renouvellements</dt>
          <dd>{numberLabel(stats.renewals)}</dd>
        </div>
        <div>
          <dt>Revenus</dt>
          <dd>
            <Revenue cents={stats.cents} />
          </dd>
        </div>
      </dl>
    </div>
  );
}

function SourceLabel({ source }: { source: Source }) {
  const Icon = icons[source];
  return (
    <span className={`poster-label ${source}`}>
      <Icon size={17} />
      {labels[source]}
    </span>
  );
}

function LinkRow({ link }: { link: PosterLink }) {
  const share = useDocument(link.created ? null : `posterShares/${link.id}`);
  const uid = link.author ?? share.data?.author_uid;
  const profile = useDocument(uid ? `user/${uid}` : null);
  const author = uid
    ? profile.data?.display_name ||
      profile.data?.code_personnel ||
      uid.slice(0, 8)
    : link.created || share.data
      ? "Invité"
      : "—";
  const target = link.publication || link.id;
  return (
    <Figures stats={link.stats}>
      <SourceLabel source={link.source} />
      <span>
        {author} · <code title={target}>{target.slice(0, 8)}</code>
        {link.source === "bingo" &&
          link.ticket != null &&
          ` · #${link.ticket + 1}`}
      </span>
      <small>{dateLabel(link.created ?? share.data?.created_at, true)}</small>
    </Figures>
  );
}

function AuthorRow({ author: { uid, stats } }: { author: PosterAuthor }) {
  const profile = useDocument(uid ? `user/${uid}` : null);
  const name = uid
    ? profile.data?.display_name || profile.data?.email || "Membre"
    : uid === null
      ? "Invités"
      : "Auteur inconnu";
  return (
    <Figures stats={stats}>
      <strong>{name}</strong>
      {uid && (
        <small title={uid}>
          {profile.data?.code_personnel || uid.slice(0, 10)}
        </small>
      )}
    </Figures>
  );
}

function Pages<T>({
  items,
  render,
  people = false,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  people?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const last = Math.ceil(items.length / pageSize) - 1;
  const page = Math.min(index, last);
  return (
    <>
      {items.slice(page * pageSize, (page + 1) * pageSize).map(render)}
      {last > 0 && (
        <div className="poster-pages">
          <button
            aria-label={people ? "Personnes précédentes" : "Liens précédents"}
            disabled={page === 0}
            onClick={() => setIndex(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          {page + 1} / {last + 1}
          <button
            aria-label={people ? "Personnes suivantes" : "Liens suivants"}
            disabled={page === last}
            onClick={() => setIndex(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  );
}

function Authors({ links }: { links: PosterLink[] }) {
  const key = JSON.stringify(
    links
      .filter((l) => l.author === undefined)
      .map((l) => l.id)
      .sort(),
  );
  const [legacy, setLegacy] = useState<{
    key: string;
    owners: Map<string, string | null>;
    error?: string;
  }>();
  useEffect(() => {
    let active = true;
    async function load() {
      const ids: string[] = JSON.parse(key);
      const owners = new Map<string, string | null>();
      for (let i = 0; active && i < ids.length; i += 30) {
        const docs = await getDocsFromServer(
          query(
            collection(db, "posterShares"),
            where(documentId(), "in", ids.slice(i, i + 30)),
          ),
        );
        for (const doc of docs.docs)
          owners.set(doc.id, doc.data().author_uid ?? null);
      }
      if (active) setLegacy({ key, owners });
    }
    void load().catch(() => {
      if (active)
        setLegacy({ key, owners: new Map(), error: "Auteurs indisponibles." });
    });
    return () => {
      active = false;
    };
  }, [key]);
  if (legacy?.key !== key) return <Status loading />;
  if (legacy.error) return <Status error={legacy.error} />;
  return (
    <Pages
      people
      items={posterAuthors(links, legacy.owners)}
      render={(a) => (
        <AuthorRow key={a.uid ? "member-" + a.uid : String(a.uid)} author={a} />
      )}
    />
  );
}

function LinkDetails({ links }: { links: PosterLink[] }) {
  const [view, setView] = useState<"people" | "links" | null>(null);
  return (
    <div className="poster-details">
      {(["people", "links"] as const).map((tab) => (
        <button
          key={tab}
          type="button"
          aria-expanded={view === tab}
          onClick={() => setView(view === tab ? null : tab)}
        >
          {tab === "people" ? "Par personne" : "Détail par lien"}{" "}
          <ChevronDown size={16} />
        </button>
      ))}
      {view === "people" && <Authors links={links} />}
      {view === "links" && (
        <Pages
          items={links}
          render={(link) => <LinkRow key={link.id} link={link} />}
        />
      )}
    </div>
  );
}

export default function PosterPanel({
  today,
  payments,
}: {
  today: number;
  payments: { rows: Row[]; loading: boolean; error: string };
}) {
  const [days, setDays] = useState(30);
  const panel = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setVisible(entry.contentRect.width > 0),
    );
    observer.observe(panel.current!);
    return () => observer.disconnect();
  }, []);
  const start = new Date(today);
  const since = start.setDate(start.getDate() - days + 1);
  const links = useCollection(
    visible ? "posterShares" : null,
    "created_at",
    0,
    since,
  );
  const visits = useCollection(
    visible ? "posterVisits" : null,
    "opened_at",
    0,
    since,
  );
  const loading = payments.loading || links.loading || visits.loading;
  const error = payments.error || links.error || visits.error;
  const stats = useMemo(
    () => posterStats(links.rows, visits.rows, payments.rows, since),
    [links.rows, visits.rows, payments.rows, since],
  );
  return (
    <section
      ref={panel}
      className="panel poster-stats"
      aria-labelledby="poster-title"
    >
      <div className="panel-heading">
        <h2 id="poster-title">
          <Share2 size={18} />
          Partages
        </h2>
        <select
          value={days}
          aria-label="Période des partages"
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              {n} jours
            </option>
          ))}
        </select>
      </div>
      {loading || error ? (
        <Status
          loading={loading}
          error={error && "Suivi des partages indisponible."}
        />
      ) : (
        <>
          <div className="poster-summary">
            <Figures stats={stats.total}>Total</Figures>
            {sources.map((source) => (
              <Figures key={source} stats={stats.channels[source]}>
                <SourceLabel source={source} />
              </Figures>
            ))}
          </div>
          {stats.links.length > 0 && (
            <LinkDetails key={days} links={stats.links} />
          )}
        </>
      )}
    </section>
  );
}
