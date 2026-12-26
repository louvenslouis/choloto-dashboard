import {
  collection,
  getCountFromServer,
  query,
  where,
} from "firebase/firestore";
import { db } from "./firebase";
import { callAdmin } from "./admin";

export type AudienceDays = 1 | 7 | 30 | 90;
export type AudienceOverview = {
  visitors: number;
  signedIn: number;
  signedOut: number;
  guests: number;
  newUsers: number;
  sessions: number;
  trend: { start: number; signedIn: number[]; signedOut: number[] };
};

function report(
  data: { days: AudienceDays } | { recent: true },
  signal: AbortSignal,
) {
  return callAdmin(
    "getDashboardAudience",
    data,
    "northamerica-northeast1",
    signal,
  );
}

const count = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export async function loadRealtime(signal: AbortSignal) {
  const result = await report({ recent: true }, signal);
  return count(result?.active) ? (result.active as number) : null;
}

export async function loadAudience(
  days: AudienceDays,
  signal: AbortSignal,
): Promise<AudienceOverview | null> {
  const result = await report({ days }, signal);
  if (result?.visitors === null) return null;
  const { visitors, signedIn, guests, newUsers, sessions, trend } = result;
  const start = new Date(trend?.start + "T00:00:00").getTime();
  if (
    ![visitors, signedIn, guests, newUsers, sessions].every(count) ||
    Math.max(signedIn, guests, newUsers) > visitors ||
    !Number.isFinite(start) ||
    !Array.isArray(trend.signedIn) ||
    !Array.isArray(trend.signedOut) ||
    trend.signedIn.length !== trend.signedOut.length ||
    !trend.signedIn.length ||
    trend.signedIn.length > (days === 1 ? 24 : days) ||
    !trend.signedIn.every(count) ||
    !trend.signedOut.every(count)
  ) {
    throw new Error("Rapport de visites invalide.");
  }
  return {
    visitors,
    signedIn,
    signedOut: visitors - signedIn,
    guests,
    newUsers,
    sessions,
    trend: { start, signedIn: trend.signedIn, signedOut: trend.signedOut },
  };
}

// The historical engagement field is independent of installation tracking.
export async function loadActiveProfiles(days: AudienceDays, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Port-au-Prince",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const today = ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key)?.value)
    .join("-");
  const start = new Date(Date.parse(today) - (days - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
  const active = await getCountFromServer(
    query(
      collection(db, "user"),
      where("engagement.lastActiveDay", ">=", start),
      where("engagement.lastActiveDay", "<=", today),
    ),
  );
  return active.data().count;
}
