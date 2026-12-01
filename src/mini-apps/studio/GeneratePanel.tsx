import { Sparkles } from "lucide-react";

interface GeneratePanelProps {
  prompt: string;
  vocals: boolean;
  lyrics: string;
  bpm: number;
  musicalKey: string | null;
  trackName: string | null;
  busy: boolean;
  status: string;
  error: string;
  onPrompt: (value: string) => void;
  onVocals: (value: boolean) => void;
  onLyrics: (value: string) => void;
  onSubmit: () => void;
}

export default function GeneratePanel({
  prompt,
  vocals,
  lyrics,
  bpm,
  musicalKey,
  trackName,
  busy,
  status,
  error,
  onPrompt,
  onVocals,
  onLyrics,
  onSubmit,
}: GeneratePanelProps) {
  const tempo = musicalKey ? `${bpm} BPM and ${musicalKey}` : `${bpm} BPM`;
  return (
    <form
      id="pulse-generate"
      className="pulse-generate"
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <label className="pulse-generate-prompt">
        Prompt
        <textarea
          value={prompt}
          maxLength={800}
          rows={2}
          placeholder="dusty boom-bap drums"
          disabled={busy}
          onChange={(event) => onPrompt(event.target.value)}
        />
      </label>
      <div className="pulse-generate-side">
        <div className="pulse-generate-choices" role="radiogroup" aria-label="Vocals">
          <label className={!vocals ? "on" : ""}>
            <input type="radio" name="lyria-vocals" checked={!vocals} disabled={busy} onChange={() => onVocals(false)} />
            Instrumental
          </label>
          <label className={vocals ? "on" : ""}>
            <input type="radio" name="lyria-vocals" checked={vocals} disabled={busy} onChange={() => onVocals(true)} />
            With vocals
          </label>
        </div>
        <button type="submit" className="pulse-generate-go" disabled={busy || prompt.trim().length < 3}>
          <Sparkles size={14} />
          {busy ? "Generating…" : "Generate clip"}
        </button>
      </div>
      {vocals && (
        <label className="pulse-generate-lyrics">
          Lyrics <span>optional</span>
          <textarea
            value={lyrics}
            maxLength={2000}
            rows={3}
            placeholder={"[Verse]\nWalking through the neon glow"}
            disabled={busy}
            onChange={(event) => onLyrics(event.target.value)}
          />
        </label>
      )}
      <div className="pulse-generate-foot">
        <p className="note">
          30-second clip. {tempo} {musicalKey ? "are" : "is"} added automatically.
          {trackName ? ` Places on ${trackName}.` : " Places on a new track named after the prompt."} Clips include
          Google&apos;s SynthID watermark.
        </p>
        {busy && (
          <div className="pulse-gen-progress" role="progressbar" aria-valuetext={status || "Generating a clip"}>
            <span />
          </div>
        )}
        {busy && status && <p className="status" role="status">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </form>
  );
}
