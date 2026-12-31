import { useEffect, useRef, useState, type RefObject } from "react";
import { AudioLines, Mic, Square, Upload, X, Timer, Play } from "lucide-react";
import {
  encodeVoice,
  loadVoice,
  maxSeconds,
  saveWithVoice,
  sections,
  type AudioInfo,
  type Section,
  type Voice,
} from "../services/predictionAudio";
import { Form, Modal, Status, Submit, useAction } from "../components/ui";
import "./predictionVoice.css";

type Props = {
  predictionId?: string;
  initial?: AudioInfo;
  value?: Voice | null;
  disabled: boolean;
  onChange: (value?: Voice | null) => void;
  onBusy: (busy: boolean) => void;
};

export function voiceTime(ms: number) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

export default function PredictionVoice({
  predictionId,
  initial,
  value,
  disabled,
  onChange,
  onBusy,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [saved, setSaved] = useState<Voice>();
  const voice = value === undefined ? saved : value;
  const info = value === undefined ? initial : value?.info;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const rec = recorder.current;
      if (rec && rec.state !== "inactive") rec.stop();
      rec?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function stop() {
    const rec = recorder.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }

  useEffect(() => {
    if (!started) return;
    const interval = setInterval(() => setElapsed(Date.now() - started), 250);
    // Leave room for the final MediaRecorder packet.
    const timer = setTimeout(stop, maxSeconds * 1000 - 500);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [started]);

  function working(flag: boolean) {
    setBusy(flag);
    onBusy(flag);
  }

  async function prepare(file?: Blob) {
    player.current?.pause();
    working(true);
    setError("");
    try {
      if (file) {
        const next = await encodeVoice(file);
        if (mounted.current) onChange(next);
      } else if (predictionId && initial) {
        const existing = await loadVoice(predictionId, initial);
        if (mounted.current) setSaved(existing);
      }
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof Error && e.name === "Error"
            ? e.message
            : "Audio indisponible. Réessayez.",
        );
    } finally {
      if (mounted.current) working(false);
    }
  }

  async function record() {
    working(true);
    player.current?.pause();
    setError("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      let failed = false;
      rec.onerror = () => {
        failed = true;
      };
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        if (!mounted.current) return;
        setStarted(0);
        if (failed) {
          working(false);
          setError("Enregistrement interrompu.");
          return;
        }
        void prepare(new Blob(chunks, { type: rec.mimeType }));
      };
      rec.start();
      setElapsed(0);
      setStarted(Date.now());
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (mounted.current) {
        working(false);
        setError("Microphone indisponible. Vérifiez son autorisation.");
      }
    }
  }

  const locked = disabled || busy;
  return (
    <fieldset className="prediction-voice">
      <legend>
        <AudioLines size={18} /> Audio VIP
      </legend>
      <div className="voice-actions">
        {started ? (
          <button type="button" onClick={stop}>
            <Square size={16} /> Arrêter · {voiceTime(elapsed)} / 3:00
          </button>
        ) : (
          <>
            <button type="button" disabled={locked} onClick={record}>
              <Mic size={17} /> Enregistrer un vocal
            </button>
            <input
              hidden
              type="file"
              ref={input}
              accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm"
              aria-label="Importer un audio"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file) void prepare(file);
              }}
            />
            <button
              type="button"
              disabled={locked}
              onClick={() => input.current?.click()}
            >
              <Upload size={17} /> Importer
            </button>
            {busy && <span role="status">Préparation…</span>}
            {!voice && info && (
              <button
                type="button"
                disabled={locked}
                onClick={() => void prepare()}
              >
                <Play size={16} /> Écouter · {voiceTime(info.duration_ms)}
              </button>
            )}
            {info && (
              <button
                type="button"
                aria-label="Retirer le vocal"
                title="Retirer le vocal"
                disabled={locked}
                onClick={() => {
                  onChange(initial ? null : undefined);
                  setError("");
                }}
              >
                <X size={16} />
              </button>
            )}
            {initial && value !== undefined && (
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  onChange(undefined);
                  setError("");
                }}
              >
                Rétablir
              </button>
            )}
          </>
        )}
      </div>
      {voice && !started && (
        <VoiceEditor
          key={voice.info.id}
          voice={voice}
          player={player}
          disabled={locked}
          onChange={(next) => {
            setError("");
            onChange(saved && unchanged(saved, next) ? undefined : next);
          }}
        />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

const sectionKeys = Object.keys(sections) as Section[];

function unchanged(original: Voice, next: Voice) {
  return (
    original.bytes === next.bytes &&
    sectionKeys.every((key) => original.cues[key] === next.cues[key])
  );
}

function VoiceEditor({
  voice,
  player,
  disabled,
  onChange,
}: {
  voice: Voice;
  player: RefObject<HTMLAudioElement | null>;
  disabled: boolean;
  onChange: (next: Voice) => void;
}) {
  const [error, setError] = useState("");
  const { bytes } = voice;
  useEffect(() => {
    const audio = player.current!;
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], { type: "audio/mpeg" }),
    );
    audio.src = url;
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [bytes, player]);

  function mark(key: Section, clear = false) {
    if (!player.current) return;
    const cues = { ...voice.cues };
    if (clear) delete cues[key];
    else {
      const at = Math.min(
        voice.info.duration_ms - 1,
        Math.round(player.current.currentTime * 1000),
      );
      if (
        Object.entries(cues).some(
          ([section, ms]) => section !== key && ms === at,
        )
      ) {
        setError("Un repère existe déjà à cet instant.");
        return;
      }
      cues[key] = at;
    }
    setError("");
    onChange({ ...voice, cues });
  }

  return (
    <>
      <audio ref={player} controls preload="metadata" aria-label="Audio VIP" />
      <div className="voice-markers">
        {sectionKeys.map((key) => {
          const at = voice.cues[key];
          const label = sections[key];
          return (
            <div key={key}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={at !== undefined}
                title={"Marquer le début de " + label}
                onClick={() => mark(key)}
              >
                <Timer size={16} />
                {label}
              </button>
              {at !== undefined && (
                <>
                  <button
                    type="button"
                    className="voice-marker-time"
                    disabled={disabled}
                    aria-label={`Aller au repère ${label} à ${voiceTime(at)}`}
                    title={"Aller au repère " + label}
                    onClick={() => {
                      if (player.current)
                        player.current.currentTime = at / 1000;
                    }}
                  >
                    {voiceTime(at)}
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => mark(key, true)}
                    aria-label={"Effacer le repère " + label}
                  >
                    <X size={16} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function HistoryVoiceDialog({
  predictionId,
  info,
  onClose,
}: {
  predictionId: string;
  info: AudioInfo;
  onClose: () => void;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [original, setOriginal] = useState<Voice>();
  const [draft, setDraft] = useState<Voice>();
  const action = useAction();
  const changed = original && draft && !unchanged(original, draft);

  function load() {
    void action.run(async () => {
      setOriginal(await loadVoice(predictionId, info));
    }, "");
  }

  useEffect(load, [predictionId, info]);

  function save() {
    if (!draft || !changed) return;
    player.current?.pause();
    void action.run(async () => {
      // The existing prediction may have changed while the recording was open.
      await saveWithVoice(predictionId, {}, draft, info.id);
      onClose();
    }, "");
  }

  return (
    <Modal
      title="Repères audio"
      onClose={onClose}
      dismissible={!original || !action.busy}
    >
      <div className="history-voice-editor">
        {original ? (
          <Form onSubmit={save}>
            <VoiceEditor
              voice={draft ?? original}
              player={player}
              disabled={action.busy}
              onChange={setDraft}
            />
            {action.feedback}
            <div className="form-actions">
              <button type="button" disabled={action.busy} onClick={onClose}>
                Annuler
              </button>
              <Submit busy={action.busy} disabled={!changed} />
            </div>
          </Form>
        ) : action.error ? (
          <>
            {action.feedback}
            <button type="button" onClick={load}>
              Réessayer
            </button>
          </>
        ) : (
          <Status loading />
        )}
      </div>
    </Modal>
  );
}
