import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { auth } from "../services/firebase";
import { Form, Modal, Panel, Status, Submit, useAction } from "./ui";

const endpoint = "https://ladministrateur.choloto.com/api/vip-popup";

async function prepareImage(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("Choisissez une image JPEG, PNG ou WebP.");
  if (file.size > 20_000_000) throw new Error("Image limitée à 20 Mo.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Image illisible.");
  });
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Conversion impossible.");
    ctx.fillStyle = "#0a111f";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  for (const quality of [0.92, 0.8, 0.65]) {
    const image = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (image && image.size <= 2_000_000) return image;
  }
  throw new Error("Image trop volumineuse.");
}

async function publish(image: Blob) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("Reconnectez-vous.");
  const response = await fetch(endpoint, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: image,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  if (response?.status === 401 || response?.status === 403)
    throw new Error("Accès administrateur requis. Reconnectez-vous.");
  if (response?.status !== 204)
    throw new Error("Publication impossible. Réessayez.");
}

function Preview({ image }: { image?: Blob }) {
  const [url, setUrl] = useState(endpoint);
  useEffect(() => {
    if (!image) {
      setUrl(endpoint);
      return;
    }
    const local = URL.createObjectURL(image);
    setUrl(local);
    return () => URL.revokeObjectURL(local);
  }, [image]);
  return <img className="landing-flyer" src={url} alt="Visuel du pop-up VIP" />;
}

export default function LandingPopupSettings() {
  const input = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState<Blob>();
  const [draft, setDraft] = useState<Blob>();
  const [open, setOpen] = useState(false);
  const action = useAction();
  function close() {
    setDraft(undefined);
    setOpen(false);
  }
  return (
    <Panel
      title="Pop-up de choloto.com"
      action={
        <button type="button" onClick={() => setOpen(true)}>
          <ImagePlus size={18} /> Modifier le visuel
        </button>
      }
    >
      <Preview image={current} />
      {!open && action.success && (
        <p className="success" role="status">
          {action.success}
        </p>
      )}
      {open && (
        <Modal
          title="Visuel du pop-up"
          dismissible={!action.busy}
          onClose={close}
        >
          <Form
            onSubmit={() => {
              if (!draft) return;
              void action.run(async () => {
                await publish(draft);
                setCurrent(draft);
                close();
              }, "Visuel publié");
            }}
          >
            <Preview image={draft ?? current} />
            <Status error={action.error} />
            <div className="form-actions">
              <input
                ref={input}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  setDraft(undefined);
                  void action.run(
                    async () => setDraft(await prepareImage(file)),
                    "",
                  );
                }}
              />
              <button
                type="button"
                disabled={action.busy}
                onClick={() => input.current?.click()}
              >
                <ImagePlus size={18} /> Choisir une image
              </button>
              <Submit busy={action.busy} disabled={!draft}>
                Publier
              </Submit>
            </div>
          </Form>
        </Modal>
      )}
    </Panel>
  );
}
