import { useState } from "react";
import { Gift, ChevronDown } from "lucide-react";
import { Field, Form, Modal, Panel, Submit, useAction } from "./ui";
import {
  defaultGifts,
  currencies,
  loadGifts,
  saveGifts,
  type GiftCatalog,
  type GiftSettingsData,
  type GiftCurrency,
} from "../services/gifts";
import "./giftSettings.css";

function Amount({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (minor: number) => void;
}) {
  const [text, setText] = useState(String(value / 100));
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      required
      maxLength={10}
      pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const [units, cents = ""] = raw.replace(",", ".").split(".");
        onChange(
          /^\d{1,7}([.,]\d{1,2})?$/.test(raw)
            ? Number(units) * 100 + Number(cents.padEnd(2, "0"))
            : NaN,
        );
      }}
    />
  );
}

function GiftImage({ art }: { art: number }) {
  return (
    <span
      className="gift-art"
      aria-hidden="true"
      style={{
        backgroundImage: "url(" + import.meta.env.BASE_URL + "gifts.png)",
        backgroundPosition: (art % 3) * 50 + "% " + (art < 3 ? 0 : 100) + "%",
      }}
    />
  );
}

function GiftEditor({
  initial,
  onClose,
}: {
  initial: GiftSettingsData;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial.catalog);
  const [language, setLanguage] = useState<"fr" | "en" | "cr">("fr");
  const action = useAction();
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial.catalog);
  const changeGift = (
    index: number,
    patch: Partial<GiftCatalog["gifts"][number]>,
  ) =>
    setDraft({
      ...draft,
      gifts: draft.gifts.map((g, i) => (i === index ? { ...g, ...patch } : g)),
    });
  const payment = (code: GiftCurrency, patch: Partial<GiftCatalog["htg"]>) =>
    setDraft({ ...draft, [code]: { ...draft[code], ...patch } });
  function dismiss() {
    if (!dirty || confirm("Abandonner les modifications des cadeaux ?"))
      onClose();
  }
  return (
    <Modal title="Cadeaux" onClose={dismiss} dismissible={!action.busy}>
      <Form
        onSubmit={() => {
          if (!dirty) return;
          void action.run(async () => {
            await saveGifts(initial, draft);
            onClose();
          }, "");
        }}
      >
        <fieldset className="gift-editor" disabled={action.busy}>
          <div className="gift-heading">
            <strong>Catalogue</strong>
            <div className="tabs" aria-label="Langue des noms">
              {(["fr", "en", "cr"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  aria-pressed={language === lang}
                  className={language === lang ? "active" : ""}
                  onClick={() => setLanguage(lang)}
                >
                  {{ fr: "Français", en: "English", cr: "Kreyòl" }[lang]}
                </button>
              ))}
            </div>
          </div>
          <div className="gift-row gift-columns" aria-hidden="true">
            <span />
            <span>Nom</span>
            <span>HTG</span>
            <span>USD</span>
            <span>Actif</span>
          </div>
          {draft.gifts.map((gift, i) => (
            <div className="gift-row" key={i}>
              <label className="gift-pick">
                <GiftImage art={gift.art} />
                <ChevronDown size={14} />
                <select
                  aria-label={"Illustration " + (i + 1)}
                  value={gift.art}
                  onChange={(e) =>
                    changeGift(i, { art: Number(e.target.value) })
                  }
                >
                  {defaultGifts.gifts.map((g) => (
                    <option key={g.art} value={g.art}>
                      {g.fr}
                    </option>
                  ))}
                </select>
              </label>
              <input
                aria-label={"Nom " + language + " du cadeau " + (i + 1)}
                required
                maxLength={40}
                value={gift[language]}
                onChange={(e) => changeGift(i, { [language]: e.target.value })}
              />
              {currencies.map((code) => (
                <label className="gift-price" key={code}>
                  <span>{code.toUpperCase()}</span>
                  <Amount
                    label={code.toUpperCase() + " du cadeau " + (i + 1)}
                    value={gift[(code + "Minor") as "htgMinor" | "usdMinor"]}
                    onChange={(value) =>
                      changeGift(i, { [code + "Minor"]: value })
                    }
                  />
                </label>
              ))}
              <input
                type="checkbox"
                aria-label={"Activer le cadeau " + (i + 1)}
                checked={gift.enabled}
                onChange={(e) => changeGift(i, { enabled: e.target.checked })}
              />
            </div>
          ))}
          <label className="gift-toggle">
            <input
              type="checkbox"
              checked={draft.customEnabled}
              onChange={(e) =>
                setDraft({ ...draft, customEnabled: e.target.checked })
              }
            />
            Montant libre
          </label>
          <div className="gift-methods">
            {currencies.map((code) => {
              const config = draft[code],
                name = code.toUpperCase(),
                choices = initial.methods.filter((m) => m.currency === name),
                selected = choices.find((m) => m.id === config.paymentMethodId);
              return (
                <section key={code}>
                  <label className="gift-toggle">
                    <input
                      type="checkbox"
                      aria-label={"Activer " + name}
                      checked={config.enabled}
                      onChange={(e) =>
                        payment(code, { enabled: e.target.checked })
                      }
                    />
                    {name}
                  </label>
                  <Field label={"Minimum libre en " + name}>
                    <Amount
                      label={"Minimum libre en " + name}
                      value={config.minimumMinor}
                      onChange={(value) =>
                        payment(code, { minimumMinor: value })
                      }
                    />
                  </Field>
                  <Field label={"Moyen de paiement " + name}>
                    <select
                      required={config.enabled}
                      value={selected?.id ?? ""}
                      onChange={(e) =>
                        payment(code, { paymentMethodId: e.target.value })
                      }
                    >
                      <option value="">
                        {choices.length ? "Choisir…" : "Aucun moyen actif"}
                      </option>
                      {choices.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.name} · {method.account}
                        </option>
                      ))}
                    </select>
                  </Field>
                </section>
              );
            })}
          </div>
        </fieldset>
        {action.feedback}
        <div className="form-actions">
          <button type="button" disabled={action.busy} onClick={dismiss}>
            Annuler
          </button>
          <Submit disabled={!dirty} busy={action.busy} />
        </div>
      </Form>
    </Modal>
  );
}

export default function GiftSettings() {
  const [initial, setInitial] = useState<GiftSettingsData | null>(null);
  const action = useAction();
  return (
    <Panel
      title="Cadeaux"
      action={
        <button
          type="button"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => setInitial(await loadGifts()), "")
          }
        >
          <Gift size={18} />
          {action.busy ? "Chargement…" : "Modifier les cadeaux"}
        </button>
      }
    >
      {action.feedback}
      <div className="gift-collection">
        {defaultGifts.gifts.map((gift) => (
          <GiftImage key={gift.art} art={gift.art} />
        ))}
      </div>
      {initial && (
        <GiftEditor initial={initial} onClose={() => setInitial(null)} />
      )}
    </Panel>
  );
}
