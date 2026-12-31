import "./communityModeration.css";
import CommunitySwitch from "../components/CommunitySwitch";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Flag,
  MessageSquare,
  Play,
  RefreshCw,
  ShieldBan,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  Field,
  Modal,
  Panel,
  Status,
  Submit,
  useAction,
} from "../components/ui";
import { moderate } from "../services/communityModeration";
import {
  communityMediaUrl,
  loadModerationMedia,
} from "../services/communityMedia";
import type { CommunityAuthor } from "../services/communityStore";

type View = "reported" | "all" | "suspensions";
type Content = {
  id: string;
  text: string;
  media?: "image" | "voice";
  restrictedMedia?: boolean;
  createdAt: number;
  expiresAt?: number;
  author?: CommunityAuthor;
  authorRef: string | null;
  commentCount: number;
  reportCount: number;
  reportVersion: number;
};
type Suspension = {
  id: string;
  author?: CommunityAuthor;
  until: number;
  startedAt: number;
};
type Decision =
  | {
      type: "suspend" | "remove" | "resolve";
      postId: string;
      content: Content;
      comment?: boolean;
    }
  | { type: "lift"; suspension: Suspension };
const labels = {
  reported: "Signalements",
  all: "Publications",
  suspensions: "Suspensions",
};
const date = (ms: number) =>
  new Date(ms).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  });

function useExpiry(deadline: number | undefined, expire: () => void) {
  useEffect(() => {
    if (deadline === undefined || !Number.isFinite(deadline)) return;
    const timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()));
    const onResume = () => {
      if (Date.now() >= deadline) expire();
    };
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [deadline, expire]);
}

function useModerationPage<T extends { id: string; expiresAt?: number }>(
  view: View | "comments",
  postId = "",
) {
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const load = useCallback(
    async (after: string | null = null) => {
      const version = ++generation.current;
      setLoading(true);
      setError("");
      if (!after) {
        setItems([]);
        setCursor(null);
      }
      try {
        const action =
          view === "comments" || view === "suspensions" ? view : "posts";
        const result = await moderate(action, {
          ...(view === "comments" ? { id: postId } : {}),
          ...(view === "reported" ? { reported: true } : {}),
          cursor: after,
        });
        if (version !== generation.current) return;
        // Translate server deadlines to the browser clock once, on receipt.
        const receivedAt = Date.now();
        const offset =
          result.serverTime == null ? 0 : receivedAt - result.serverTime;
        setItems((old) => {
          const list = after
            ? new Map(old.map((item) => [item.id, item]))
            : new Map<string, T>();
          for (const item of result.items as T[]) {
            if (item.expiresAt == null) list.set(item.id, item);
            else if (item.expiresAt + offset > receivedAt)
              list.set(item.id, {
                ...item,
                expiresAt: item.expiresAt + offset,
              });
          }
          return [...list.values()];
        });
        setCursor(result.nextCursor);
      } catch {
        if (version === generation.current) setError("Chargement impossible.");
      } finally {
        if (version === generation.current) setLoading(false);
      }
    },
    [view, postId],
  );
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [load]);
  const nextExpiry = items.reduce(
    (next, item) => Math.min(next, item.expiresAt ?? Infinity),
    Infinity,
  );
  useExpiry(nextExpiry, () =>
    setItems((current) =>
      current.filter((item) => (item.expiresAt ?? Infinity) > Date.now()),
    ),
  );
  return { items, cursor, loading, error, load };
}

function PageFooter({ feed }: { feed: ReturnType<typeof useModerationPage> }) {
  return (
    <>
      <Status
        loading={feed.loading}
        error={feed.error}
        empty={!feed.items.length && !feed.loading}
      />
      {feed.error ? (
        <button onClick={() => void feed.load(feed.cursor)}>Réessayer</button>
      ) : (
        feed.cursor && (
          <button
            disabled={feed.loading}
            onClick={() => void feed.load(feed.cursor)}
          >
            Voir plus
          </button>
        )
      )}
    </>
  );
}

function AuthorIdentity({ item }: { item: Content | Suspension }) {
  const { author } = item;
  const uid = author?.uid ?? ("until" in item ? item.id : item.authorRef);
  const label = author?.name || author?.contact;
  const created = "createdAt" in item ? date(item.createdAt) : null;
  if (!uid) return created && <small>{created}</small>;
  return (
    <div className="comment-identity moderation-author">
      <span className="avatar" aria-hidden="true">
        {label ? label[0].toUpperCase() : <UserRound size={17} />}
      </span>
      <div>
        <strong>{label || `Compte · ${uid}`}</strong>
        {author?.name && author.contact !== author.name && (
          <small>{author.contact || uid}</small>
        )}
        {created && <small>{created}</small>}
      </div>
    </div>
  );
}

function PublicationMedia({
  id,
  media,
  restricted,
}: {
  id: string;
  media: "image" | "voice";
  restricted?: boolean;
}) {
  const [mode, setMode] = useState<"public" | "idle" | "private" | "failed">(
    !restricted ? "public" : media === "voice" ? "idle" : "private",
  );
  const [blobUrl, setBlobUrl] = useState<string>();
  const image = useRef<HTMLImageElement>(null);
  const playRequested = useRef(false);

  useEffect(() => {
    if (mode !== "private") return;
    const controller = new AbortController();
    let url: string | undefined;
    let observer: IntersectionObserver | undefined;
    async function load() {
      try {
        const blob = await loadModerationMedia(id, media, controller.signal);
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setBlobUrl(url);
      } catch {
        if (!controller.signal.aborted) setMode("failed");
      }
    }
    // Native lazy loading cannot defer the authenticated fetch itself.
    if (image.current && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer?.disconnect();
          void load();
        },
        { rootMargin: "200px" },
      );
      observer.observe(image.current);
    } else {
      void load();
    }
    return () => {
      observer?.disconnect();
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, media, mode]);

  function onError() {
    // A public story may have been suspended since the list was opened.
    setBlobUrl(undefined);
    if (mode !== "public") setMode("failed");
    else if (media === "voice" && !playRequested.current) setMode("idle");
    else setMode("private");
  }

  const src = mode === "public" ? communityMediaUrl(id) : blobUrl;
  if (mode === "failed")
    return (
      <button type="button" onClick={() => setMode("private")}>
        <RefreshCw size={15} /> Réessayer
      </button>
    );
  if (media === "image")
    return (
      <img
        ref={image}
        className="community-media"
        src={src}
        loading="lazy"
        alt="Photo de la publication"
        onError={onError}
      />
    );
  if (!src)
    return (
      <button
        type="button"
        aria-label="Note vocale"
        disabled={mode === "private"}
        onClick={() => setMode("private")}
      >
        <Play size={18} />
      </button>
    );
  return (
    <audio
      className="community-media"
      controls
      preload="none"
      autoPlay={!!blobUrl}
      aria-label="Note vocale"
      src={src}
      onPlay={() => {
        playRequested.current = true;
      }}
      onError={onError}
    />
  );
}

function PublicationContent({ item }: { item: Content }) {
  return (
    <>
      {item.media && (
        <PublicationMedia
          key={item.id}
          id={item.id}
          media={item.media}
          restricted={item.restrictedMedia}
        />
      )}
      {item.text && <p>{item.text}</p>}
    </>
  );
}

function ContentActions({
  item,
  postId,
  comment = false,
  decide,
}: {
  item: Content;
  postId: string;
  comment?: boolean;
  decide: (decision: Decision) => void;
}) {
  const target = { postId, content: item, comment };
  return (
    <div className="actions">
      {!comment && item.reportCount > 0 && (
        <button onClick={() => decide({ ...target, type: "resolve" })}>
          <Flag size={15} /> Classer
        </button>
      )}
      {(item.author || item.authorRef) && (
        <button onClick={() => decide({ ...target, type: "suspend" })}>
          <ShieldBan size={15} /> Suspendre l’auteur
        </button>
      )}
      <button
        className="danger"
        onClick={() => decide({ ...target, type: "remove" })}
      >
        <Trash2 size={15} /> Supprimer
      </button>
    </div>
  );
}

function Comments({
  postId,
  decide,
}: {
  postId: string;
  decide: (decision: Decision) => void;
}) {
  const feed = useModerationPage<Content>("comments", postId);
  return (
    <section className="moderation-comments" aria-label="Commentaires">
      {feed.items.map((item) => (
        <article key={item.id} className="publication">
          <AuthorIdentity item={item} />
          <p>{item.text}</p>
          <ContentActions item={item} postId={postId} comment decide={decide} />
        </article>
      ))}
      <PageFooter feed={feed} />
    </section>
  );
}

function DecisionDialog({
  decision,
  close,
  saved,
}: {
  decision: Decision;
  close: () => void;
  saved: () => void;
}) {
  useExpiry(
    decision.type === "lift" ? undefined : decision.content.expiresAt,
    close,
  );
  const [days, setDays] = useState("7");
  const action = useAction();
  const title =
    decision.type === "lift"
      ? "Lever la suspension"
      : decision.type === "suspend"
        ? "Suspendre l’auteur"
        : decision.type === "resolve"
          ? "Classer les signalements"
          : decision.comment
            ? "Supprimer le commentaire"
            : "Supprimer la publication";
  async function submit() {
    const ok = await action.run(async () => {
      if (decision.type === "lift") {
        await moderate("lift", {
          id: decision.suspension.id,
          until: decision.suspension.until,
        });
      } else {
        await moderate(decision.type, {
          id: decision.postId,
          ...(decision.comment ? { commentId: decision.content.id } : {}),
          ...(decision.type === "suspend" ? { days: Number(days) } : {}),
          ...(decision.type === "resolve"
            ? { reportVersion: decision.content.reportVersion }
            : {}),
        });
      }
    }, "");
    if (ok) saved();
  }
  return (
    <Modal title={title} onClose={close} dismissible={!action.busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <AuthorIdentity
          item={
            decision.type === "lift" ? decision.suspension : decision.content
          }
        />
        {decision.type === "lift" ? (
          <p>Fin prévue le {date(decision.suspension.until)}</p>
        ) : (
          <blockquote>
            <PublicationContent item={decision.content} />
          </blockquote>
        )}
        {decision.type === "suspend" && (
          <Field label="Durée de suspension (jours)">
            <input
              type="number"
              min="1"
              step="1"
              required
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </Field>
        )}
        {action.feedback}
        <div className="actions">
          <button type="button" disabled={action.busy} onClick={close}>
            Annuler
          </button>
          <Submit busy={action.busy}>{title}</Submit>
        </div>
      </form>
    </Modal>
  );
}

function ContentList({
  view,
  decide,
}: {
  view: View;
  decide: (d: Decision) => void;
}) {
  const feed = useModerationPage<Content>(view);
  const [expanded, setExpanded] = useState("");
  return (
    <Panel
      title={labels[view]}
      action={
        <button aria-label="Actualiser" onClick={() => void feed.load()}>
          <RefreshCw size={16} />
        </button>
      }
    >
      {feed.items.map((item) => (
        <article key={item.id} className="publication moderation-item">
          <div className="actions">
            <AuthorIdentity item={item} />
            {item.reportCount > 0 && (
              <span className="badge">
                {item.reportCount} signalement{item.reportCount > 1 ? "s" : ""}
              </span>
            )}
          </div>
          <PublicationContent item={item} />
          <button
            aria-expanded={expanded === item.id}
            onClick={() => setExpanded(expanded === item.id ? "" : item.id)}
          >
            <MessageSquare size={15} /> Commentaires ({item.commentCount})
          </button>
          <ContentActions item={item} postId={item.id} decide={decide} />
          {expanded === item.id && (
            <Comments postId={item.id} decide={decide} />
          )}
        </article>
      ))}
      <PageFooter feed={feed} />
    </Panel>
  );
}

function Suspensions({ decide }: { decide: (d: Decision) => void }) {
  const feed = useModerationPage<Suspension>("suspensions");
  return (
    <Panel
      title="Suspensions en cours"
      action={
        <button aria-label="Actualiser" onClick={() => void feed.load()}>
          <RefreshCw size={16} />
        </button>
      }
    >
      {feed.items.map((item) => (
        <article key={item.id} className="publication">
          <AuthorIdentity item={item} />
          <p>
            Du {date(item.startedAt)} au {date(item.until)}
          </p>
          <button onClick={() => decide({ type: "lift", suspension: item })}>
            Lever la suspension
          </button>
        </article>
      ))}
      <PageFooter feed={feed} />
    </Panel>
  );
}

export default function CommunityModeration() {
  const [view, setView] = useState<View>("reported");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [revision, refresh] = useState(0);
  return (
    <div className="moderation-page">
      <div className="moderation-toolbar">
        <div className="tabs">
          {(Object.keys(labels) as View[]).map((key) => (
            <button
              key={key}
              aria-pressed={view === key}
              className={view === key ? "active" : ""}
              onClick={() => setView(key)}
            >
              {labels[key]}
            </button>
          ))}
        </div>
        <CommunitySwitch />
      </div>
      {view === "suspensions" ? (
        <Suspensions key={revision} decide={setDecision} />
      ) : (
        <ContentList key={view + revision} view={view} decide={setDecision} />
      )}
      {decision && (
        <DecisionDialog
          decision={decision}
          close={() => setDecision(null)}
          saved={() => {
            setDecision(null);
            refresh((r) => r + 1);
          }}
        />
      )}
    </div>
  );
}
