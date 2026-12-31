import { useEffect, useState } from "react";
import { Outlet, useOutletContext } from "react-router-dom";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { LoaderCircle } from "lucide-react";
import { db } from "../services/firebase";
import { Status, useAction } from "./ui";

const configRef = () => doc(db, "communitySettings", "config");

function useCommunitySetting() {
  const [enabled, setEnabled] = useState<boolean>();
  const [confirmed, setConfirmed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const action = useAction();

  useEffect(() => {
    return onSnapshot(
      configRef(),
      { includeMetadataChanges: true },
      (snapshot) => {
        const { fromCache, hasPendingWrites } = snapshot.metadata;
        setConfirmed(!fromCache && !hasPendingWrites);
        // Only a server-confirmed absence means the original, visible feed.
        if (hasPendingWrites || (fromCache && !snapshot.exists())) return;
        const value = snapshot.exists() ? snapshot.data().enabled : true;
        setFailed(typeof value !== "boolean");
        if (typeof value === "boolean") setEnabled(value);
      },
      () => setFailed(true),
    );
  }, [attempt]);

  return {
    enabled,
    confirmed,
    failed,
    action,
    retry() {
      setFailed(false);
      setEnabled(undefined);
      setAttempt((n) => n + 1);
    },
  };
}

// Keep one subscription and any pending save while moving between these pages.
export function CommunitySwitchLayout() {
  const setting = useCommunitySetting();
  return <Outlet context={setting} />;
}

export default function CommunitySwitch() {
  const { enabled, confirmed, failed, action, retry } =
    useOutletContext<ReturnType<typeof useCommunitySetting>>();
  return (
    <div className="community-control">
      {failed ? (
        <button type="button" onClick={retry}>
          Communauté · Réessayer
        </button>
      ) : (
        <label className="check">
          Communauté
          {enabled !== undefined && (
            <input
              type="checkbox"
              role="switch"
              checked={enabled}
              disabled={!confirmed || action.busy}
              onChange={(event) => {
                const next = event.currentTarget.checked;
                if (!confirmed || next === enabled) return;
                void action.run(
                  () => setDoc(configRef(), { enabled: next }),
                  "",
                );
              }}
            />
          )}
          {(enabled === undefined || action.busy) && (
            <LoaderCircle className="spin" size={16} aria-hidden />
          )}
        </label>
      )}
      <Status error={action.error && "Enregistrement impossible."} />
    </div>
  );
}
