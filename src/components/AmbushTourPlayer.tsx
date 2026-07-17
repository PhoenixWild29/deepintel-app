"use client";

import { useEffect, useRef, useState } from "react";
import { TOUR_STEPS, type TourStep } from "@/lib/tour-script";

type PlaybackState = "stopped" | "playing" | "paused";

export function moveTourIndex(index: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return (index + delta + length) % length;
}

export async function selectTourPlayback(
  step: TourStep,
  head: typeof fetch = fetch
): Promise<"audio" | "speech"> {
  if (!step.audioSrc) return "speech";
  try {
    const response = await head(step.audioSrc, { method: "HEAD", cache: "no-store" });
    return response.ok ? "audio" : "speech";
  } catch {
    return "speech";
  }
}

interface AmbushTourPlayerProps {
  onClose: () => void;
  onStepStart?: (stepId: string) => void;
}

export function AmbushTourPlayer({ onClose, onStepStart }: AmbushTourPlayerProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [playback, setPlayback] = useState<PlaybackState>("stopped");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceUri, setVoiceUri] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const runRef = useRef(0);

  const cancelPlayback = () => {
    runRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    window.speechSynthesis?.cancel();
  };

  const finishStep = (index: number, run: number) => {
    if (run !== runRef.current) return;
    if (index === TOUR_STEPS.length - 1) {
      setPlayback("stopped");
      return;
    }
    const next = index + 1;
    setCurrentIndex(next);
    void playStep(next);
  };

  const speakStep = (step: TourStep, index: number, run: number) => {
    if (run !== runRef.current) return;
    const utterance = new SpeechSynthesisUtterance(step.narration);
    utterance.rate = 1.03;
    utterance.voice = voices.find((voice) => voice.voiceURI === voiceUri) ?? null;
    utterance.onend = () => finishStep(index, run);
    window.speechSynthesis.speak(utterance);
  };

  async function playStep(index: number) {
    cancelPlayback();
    const run = runRef.current;
    const step = TOUR_STEPS[index];
    setPlayback("playing");
    document.getElementById(step.targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    onStepStart?.(step.id);

    const mode = await selectTourPlayback(step);
    if (run !== runRef.current) return;
    if (mode === "speech") {
      speakStep(step, index, run);
      return;
    }

    const audio = new Audio(step.audioSrc);
    audioRef.current = audio;
    audio.onended = () => finishStep(index, run);
    let fellBack = false;
    const fallBackToSpeech = () => {
      if (fellBack || run !== runRef.current) return;
      fellBack = true;
      audioRef.current = null;
      speakStep(step, index, run);
    };
    audio.onerror = fallBackToSpeech;
    void audio.play().catch(fallBackToSpeech);
  }

  useEffect(() => {
    const loadVoices = () => {
      const englishVoices = Array.from(
        new Map(
          window.speechSynthesis
            .getVoices()
            .filter((voice) => voice.lang.toLowerCase().startsWith("en-"))
            .map((voice) => [voice.voiceURI, voice])
        ).values()
      );
      setVoices(englishVoices);
      setVoiceUri((current) => {
        if (englishVoices.some((voice) => voice.voiceURI === current)) return current;
        return englishVoices.find((voice) => voice.lang.toLowerCase() === "en-us")?.voiceURI
          ?? englishVoices[0]?.voiceURI
          ?? "";
      });
    };
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      cancelPlayback();
    };
  }, []);

  const togglePlayback = () => {
    if (playback === "playing") {
      audioRef.current?.pause();
      window.speechSynthesis.pause();
      setPlayback("paused");
    } else if (playback === "paused") {
      if (audioRef.current) void audioRef.current.play();
      else window.speechSynthesis.resume();
      setPlayback("playing");
    } else {
      void playStep(currentIndex);
    }
  };

  const changeStep = (delta: number) => {
    const next = moveTourIndex(currentIndex, delta, TOUR_STEPS.length);
    const shouldPlay = playback === "playing";
    cancelPlayback();
    setCurrentIndex(next);
    setPlayback("stopped");
    if (shouldPlay) void playStep(next);
  };

  const close = () => {
    cancelPlayback();
    onClose();
  };

  const step = TOUR_STEPS[currentIndex];

  return (
    <section
      role="region"
      aria-label="Guided tour player"
      className="fixed bottom-6 right-6 z-30 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-stadium-border bg-stadium-panel p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-display tracking-[0.22em] text-accent-gold">GUIDED TOUR</div>
          <div className="mt-1 font-display text-lg tracking-wide text-white">{step.title}</div>
          <div className="text-[11px] text-stadium-muted">{currentIndex + 1} / {TOUR_STEPS.length}</div>
        </div>
        <button type="button" aria-label="Close guided tour" onClick={close} className="rounded border border-stadium-border px-2 py-1 text-xs text-stadium-muted hover:text-white">
          Close
        </button>
      </div>

      <label htmlFor="ambush-tour-voice" className="mt-3 block text-[10px] font-display tracking-widest text-stadium-muted">Voice</label>
      <select
        id="ambush-tour-voice"
        value={voiceUri}
        onChange={(event) => setVoiceUri(event.target.value)}
        className="mt-1 w-full rounded border border-stadium-border bg-stadium-bg px-2 py-1.5 text-xs text-stadium-text"
      >
        {voices.length === 0 && <option value="">Browser default</option>}
        {voices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name}</option>)}
      </select>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Previous tour step" onClick={() => changeStep(-1)} className="rounded border border-stadium-border px-3 py-1.5 text-xs text-stadium-text hover:bg-stadium-bg">Previous</button>
        <button type="button" aria-label={playback === "playing" ? "Pause guided tour" : "Play guided tour"} onClick={togglePlayback} className="rounded border border-accent-blue/60 bg-accent-blue/10 px-4 py-1.5 text-xs font-semibold text-accent-blue hover:bg-accent-blue/20">
          {playback === "playing" ? "Pause" : "Play"}
        </button>
        <button type="button" aria-label="Next tour step" onClick={() => changeStep(1)} className="rounded border border-stadium-border px-3 py-1.5 text-xs text-stadium-text hover:bg-stadium-bg">Next</button>
        <button type="button" aria-label="Restart guided tour" onClick={() => { setCurrentIndex(0); void playStep(0); }} className="rounded border border-stadium-border px-3 py-1.5 text-xs text-stadium-muted hover:text-white">Restart</button>
      </div>
    </section>
  );
}
