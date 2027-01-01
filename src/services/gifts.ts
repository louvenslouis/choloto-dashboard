import { doc, getDocFromServer, runTransaction } from "firebase/firestore";
import { db } from "./firebase";
import type { Method } from "./bot";
import defaults from "./gifts.json";

export type GiftCatalog = typeof defaults;
export const defaultGifts = defaults;
export const currencies = ["htg", "usd"] as const;
export type GiftCurrency = (typeof currencies)[number];
const reference = () => doc(db, "giftSettings", "config");
const paymentsRef = () => doc(db, "support_bot", "config");
type GiftPayment = Pick<
  Method,
  "id" | "name" | "currency" | "account" | "recipient"
>;
export type GiftSettingsData = { catalog: GiftCatalog; methods: GiftPayment[] };
const methodId = /^[a-zA-Z0-9_-]{1,80}$/;
const invalid = "Catalogue de cadeaux invalide.";

function checkAmount(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > 999999999)
    throw new Error("Vérifiez les montants et les minimums.");
  return value;
}

function label(value: string, max: number) {
  if (
    typeof value !== "string" ||
    value.trim().length > max ||
    !value.trim() ||
    /[\r\n]/.test(value)
  )
    throw new Error(invalid);
  return value.trim();
}

// Explicit projection keeps UI fields and unrelated data out of public config.
export function validateGifts(data: GiftCatalog): GiftCatalog {
  if (
    !Number.isSafeInteger(data?.revision) ||
    data.revision < 0 ||
    typeof data.customEnabled !== "boolean" ||
    !Array.isArray(data.gifts) ||
    data.gifts.length !== 6
  )
    throw new Error(invalid);
  function payment(code: GiftCurrency) {
    const item = data[code];
    if (typeof item?.enabled !== "boolean") throw new Error(invalid);
    const { paymentMethodId } = item;
    if (
      typeof paymentMethodId !== "string" ||
      (paymentMethodId !== "" && !methodId.test(paymentMethodId))
    )
      throw new Error(invalid);
    if (item.enabled && !paymentMethodId)
      throw new Error(
        "Choisissez un moyen de paiement en " + code.toUpperCase() + ".",
      );
    return {
      enabled: item.enabled,
      minimumMinor: checkAmount(item.minimumMinor),
      paymentMethodId,
    };
  }
  const htg = payment("htg"),
    usd = payment("usd");
  if (!htg.enabled && !usd.enabled)
    throw new Error("Activez au moins une devise.");
  const gifts = data.gifts.map((g, i) => {
    if (
      !Number.isInteger(g?.art) ||
      g.art < 0 ||
      g.art >= 6 ||
      typeof g.enabled !== "boolean"
    )
      throw new Error(invalid);
    if (
      ![g.fr, g.en, g.cr].every(
        (name) => typeof name === "string" && name.trim(),
      )
    )
      throw new Error("Complétez les trois noms du cadeau " + (i + 1) + ".");
    return {
      art: g.art,
      fr: label(g.fr, 40),
      en: label(g.en, 40),
      cr: label(g.cr, 40),
      htgMinor: checkAmount(g.htgMinor),
      usdMinor: checkAmount(g.usdMinor),
      enabled: g.enabled,
    };
  });
  if (!data.customEnabled && !gifts.some((g) => g.enabled))
    throw new Error("Activez au moins un cadeau ou le montant libre.");
  return {
    revision: data.revision,
    customEnabled: data.customEnabled,
    htg,
    usd,
    gifts,
  };
}

// The existing payment editor owns the accounts. Never include them or
// their subscription prices in the public gift document.
function availableMethods(methods: Method[] = []): GiftPayment[] {
  if (
    !Array.isArray(methods) ||
    methods.length > 20 ||
    new Set(methods.map((m) => m?.id)).size !== methods.length
  )
    throw new Error("Vérifiez les moyens de paiement publiés.");
  return methods
    .filter(
      (m) =>
        m?.enabled === true &&
        typeof m.id === "string" &&
        methodId.test(m.id) &&
        ["HTG", "USD"].includes(m.currency) &&
        [m.name, m.account, m.recipient].every(
          (value) => typeof value === "string" && value.trim(),
        ),
    )
    .map(({ id, name, currency, account, recipient }) => ({
      id,
      name: label(name, 60),
      currency,
      account: label(account, 180),
      recipient: label(recipient, 120),
    }));
}

export async function loadGifts(): Promise<GiftSettingsData> {
  const [snapshot, bot] = await Promise.all([
    getDocFromServer(reference()),
    getDocFromServer(paymentsRef()),
  ]).catch(() => {
    throw new Error("Impossible de charger les cadeaux. Réessayez.");
  });
  const payments = bot.data()?.paymentMethods;
  const methods = availableMethods(payments);
  const catalog = validateGifts(
    snapshot.exists() ? (snapshot.data() as GiftCatalog) : defaultGifts,
  );
  if (
    !snapshot.exists() &&
    !payments?.some((m: Method) => m?.id === "moncash")
  ) {
    // Historical MonCash entries can have generated IDs.
    const matches = methods.filter(
      (m) => m.currency === "HTG" && m.name.toLowerCase() === "moncash",
    );
    if (matches.length === 1) catalog.htg.paymentMethodId = matches[0].id;
  }
  return { catalog, methods };
}

function checkLinks(catalog: GiftCatalog, methods: GiftPayment[]) {
  return currencies
    .filter((c) => catalog[c].enabled)
    .map((c) => {
      const match = methods.find(
        (m) =>
          m.currency === c.toUpperCase() && m.id === catalog[c].paymentMethodId,
      );
      if (!match)
        throw new Error(
          "Choisissez un moyen de paiement actif en " + c.toUpperCase() + ".",
        );
      return match;
    });
}

export async function saveGifts(initial: GiftSettingsData, draft: GiftCatalog) {
  const next = validateGifts(draft);
  if (JSON.stringify(next) === JSON.stringify(initial.catalog)) return;
  const selected = checkLinks(next, initial.methods);
  const ref = reference();
  try {
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      const current = snapshot.exists() ? snapshot.data().revision : 0;
      if (current !== initial.catalog.revision)
        throw new Error(
          "Les cadeaux ont été modifiés ailleurs. Rouvrez le catalogue.",
        );
      const bot = await tx.get(paymentsRef());
      const active = availableMethods(bot.data()?.paymentMethods);
      if (
        selected.some(
          (link) =>
            !active.some(
              (m) =>
                m.id === link.id &&
                m.name === link.name &&
                m.currency === link.currency &&
                m.account === link.account &&
                m.recipient === link.recipient,
            ),
        )
      )
        throw new Error("Un moyen de paiement a changé. Rouvrez le catalogue.");
      tx.set(ref, { ...next, revision: current + 1 });
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) throw error;
    throw new Error("Impossible d’enregistrer les cadeaux. Réessayez.");
  }
}
