"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { voiceIntroChapters } from "@/lib/voiceIntro";

type PlaybackState = "idle" | "playing" | "paused" | "ended";

const SPEEDS = [1, 1.25, 1.5, 2] as const;
// Default to 1.5x on desktop so the intro plays as a ~60-second summary;
// on mobile it defaults to 1x for clearer listening (see mount effect below).
const DEFAULT_SPEED_INDEX = 2;
const MOBILE_DEFAULT_SPEED_INDEX = 0;

// Light & energetic delivery: a brighter pitch and a livelier pace give the
// male voice enthusiasm and warmth instead of a deep, rugged tone.
const VOICE_PITCH = 1.25;
const VOICE_RATE_FACTOR = 1.05;

// Calibrated to actual browser playback (~60s at 1.5x for the current script).
const BASE_WORDS_PER_SECOND = (81 / 60) * VOICE_RATE_FACTOR;

function estimateChapterSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const pauses = (text.match(/[.!?—]/g) ?? []).length * 0.25;
  return words / BASE_WORDS_PER_SECOND + pauses;
}

const CHAPTER_DURATIONS = voiceIntroChapters.map((c) => estimateChapterSeconds(c.text));
const CHAPTER_STARTS = CHAPTER_DURATIONS.reduce<number[]>((acc, _, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + CHAPTER_DURATIONS[i - 1]);
  return acc;
}, []);
const BASE_TOTAL_SECONDS = CHAPTER_DURATIONS.reduce((sum, d) => sum + d, 0);

// Mobile viewport (<640px, Tailwind `sm` breakpoint) via useSyncExternalStore:
// server snapshot is desktop (false), so hydration renders the desktop default
// first and then corrects to the mobile default on phones without mismatch.
const MOBILE_QUERY = "(max-width: 639px)";

function subscribeToMobileQuery(onStoreChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", onStoreChange);
  return () => query.removeEventListener("change", onStoreChange);
}

function getMobileSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches;
}

function getServerMobileSnapshot() {
  return false;
}

const TOTAL_BARS = 48;

// Allocate waveform bars proportionally to each chapter's actual duration.
const CHAPTER_BAR_COUNTS = (() => {
  const raw = CHAPTER_DURATIONS.map((d) => Math.max(4, Math.round((d / BASE_TOTAL_SECONDS) * TOTAL_BARS)));
  const diff = TOTAL_BARS - raw.reduce((sum, n) => sum + n, 0);
  raw[0] = Math.max(4, raw[0] + diff);
  return raw;
})();

const CHAPTER_BAR_STARTS = CHAPTER_BAR_COUNTS.reduce<number[]>((acc, _, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + CHAPTER_BAR_COUNTS[i - 1]);
  return acc;
}, []);

// Speech-like bar heights (percent): a slow swell with finer variation on top.
const WAVEFORM_BARS = Array.from({ length: TOTAL_BARS }, (_, i) => {
  const swell = Math.abs(Math.sin(i * 0.35 + 0.6));
  const detail = Math.abs(Math.sin(i * 1.9));
  return Math.round(24 + swell * 42 + detail * 34);
});

const MALE_NAME_RE =
  /\b(male|guy|christopher|andrew|brian|eric|ryan|prabhat|mark|roger|steffan|arthur|oliver|liam|william|matthew|joey|justin|stephen|thomas|james|richard|sean|daniel|alex|aaron|rishi|george|david|fred)\b/i;

const PREFERRED_MALE_ORDER = [
  "david",
  "guy",
  "christopher",
  "andrew",
  "brian",
  "google uk english male",
  "google us english male",
  "prabhat",
  "eric",
  "ryan",
  "mark",
  "roger",
  "steffan",
  "arthur",
  "oliver",
  "daniel",
  "rishi",
  "george",
];

function scoreMaleVoice(voice: SpeechSynthesisVoice): number {
  const lower = voice.name.toLowerCase();
  const isNatural = /natural|neural/i.test(voice.name);
  const orderIndex = PREFERRED_MALE_ORDER.findIndex((name) => lower.includes(name));
  const baseScore = orderIndex === -1 ? 50 : orderIndex;
  return baseScore * 10 - (isNatural ? 5 : 0);
}

function getMaleVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));
  const pool = english.length ? english : voices;
  const males = pool.filter((v) => MALE_NAME_RE.test(v.name));
  const list = males.length ? males : pool;
  return [...list].sort((a, b) => scoreMaleVoice(a) - scoreMaleVoice(b));
}

function formatTime(seconds: number, maxSeconds: number): string {
  const clamped = Math.max(0, Math.min(maxSeconds, Math.round(seconds)));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function PlayOutlineIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5 translate-x-[1px] fill-none stroke-current stroke-[2] [stroke-linecap:round] [stroke-linejoin:round]"
      aria-hidden="true"
    >
      <polygon points="7 4 19 12 7 20 7 4" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

export function VoiceIntroCard() {
  const [state, setState] = useState<PlaybackState>("idle");
  const [chapterIndex, setChapterIndex] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const isMobile = useSyncExternalStore(subscribeToMobileQuery, getMobileSnapshot, getServerMobileSnapshot);
  const [selectedSpeedIndex, setSelectedSpeedIndex] = useState<number | null>(null);
  // Until the visitor picks a speed: 1x on mobile, 1.5x on desktop.
  const speedIndex = selectedSpeedIndex ?? (isMobile ? MOBILE_DEFAULT_SPEED_INDEX : DEFAULT_SPEED_INDEX);
  const [supported, setSupported] = useState(true);

  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const runIdRef = useRef(0);
  const speedRef = useRef<number>(SPEEDS[DEFAULT_SPEED_INDEX]);

  useEffect(() => {
    speedRef.current = SPEEDS[speedIndex];
  }, [speedIndex]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }

    const synth = window.speechSynthesis;
    const loadVoices = () => {
      voiceRef.current = getMaleVoices(synth.getVoices())[0] ?? null;
    };
    loadVoices();
    synth.addEventListener("voiceschanged", loadVoices);

    return () => {
      synth.removeEventListener("voiceschanged", loadVoices);
      runIdRef.current += 1;
      synth.cancel();
    };
  }, []);

  const currentSpeed = SPEEDS[speedIndex];
  const totalSeconds = Math.round(BASE_TOTAL_SECONDS / currentSpeed);

  const chapterIndexRef = useRef(0);

  useEffect(() => {
    chapterIndexRef.current = chapterIndex;
  }, [chapterIndex]);

  useEffect(() => {
    if (state !== "playing") return;
    const id = setInterval(() => {
      const cap = BASE_TOTAL_SECONDS / speedRef.current;
      setElapsed((prev) => Math.min(cap, prev + 0.25));
    }, 250);
    return () => clearInterval(id);
  }, [state]);

  const speakFrom = useCallback((index: number, rate?: number) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setSupported(false);
      return;
    }

    const synth = window.speechSynthesis;

    const playChapter = (chapterIdx: number, chapterRate?: number, isSeek = false) => {
      const runId = ++runIdRef.current;
      synth.cancel();

      const activeSpeed = chapterRate ?? speedRef.current;
      const activeTotal = BASE_TOTAL_SECONDS / activeSpeed;
      const chapter = voiceIntroChapters[chapterIdx];
      if (!chapter) {
        setState("ended");
        setElapsed(activeTotal);
        return;
      }

      const chapterStart = CHAPTER_STARTS[chapterIdx] / activeSpeed;

      chapterIndexRef.current = chapterIdx;
      setChapterIndex(chapterIdx);
      setElapsed((prev) => (isSeek ? chapterStart : Math.max(prev, chapterStart)));
      setState("playing");

      const utterance = new SpeechSynthesisUtterance(chapter.text);
      const voice = voiceRef.current ?? getMaleVoices(synth.getVoices())[0] ?? null;
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-US";
      utterance.rate = activeSpeed * VOICE_RATE_FACTOR;
      utterance.pitch = VOICE_PITCH;
      utterance.volume = 1;

      utterance.onend = () => {
        if (runIdRef.current !== runId) return;
        if (chapterIdx + 1 < voiceIntroChapters.length) {
          playChapter(chapterIdx + 1, chapterRate, false);
        } else {
          setState("ended");
          setElapsed(activeTotal);
        }
      };

      utterance.onerror = (event) => {
        if (runIdRef.current !== runId) return;
        if (event.error === "canceled" || event.error === "interrupted") return;
        setState("paused");
      };

      synth.speak(utterance);
    };

    playChapter(index, rate, true);
  }, []);

  const togglePlay = useCallback(() => {
    if (!supported) {
      return;
    }

    const synth = window.speechSynthesis;
    if (state === "playing") {
      synth.pause();
      setState("paused");
    } else if (state === "paused" && synth.paused) {
      synth.resume();
      setState("playing");
    } else if (state === "paused") {
      speakFrom(chapterIndex);
    } else {
      speakFrom(state === "ended" ? 0 : chapterIndex);
    }
  }, [chapterIndex, speakFrom, state, supported]);

  const cycleSpeed = useCallback(() => {
    const nextIndex = (speedIndex + 1) % SPEEDS.length;
    const nextRate = SPEEDS[nextIndex];
    setSelectedSpeedIndex(nextIndex);
    speedRef.current = nextRate;
    if (state === "playing") {
      speakFrom(chapterIndex, nextRate);
    }
  }, [chapterIndex, speakFrom, speedIndex, state]);

  const isPlaying = state === "playing";
  const currentChapter = voiceIntroChapters[chapterIndex] ?? voiceIntroChapters[0];
  const progressRatio =
    state === "idle" ? 0 : Math.min(1, elapsed / (BASE_TOTAL_SECONDS / currentSpeed));
  const playedBars = progressRatio * WAVEFORM_BARS.length;

  const statusText = !supported
    ? "Unavailable"
    : state === "playing"
      ? currentChapter.label
      : state === "paused"
        ? `Paused · ${currentChapter.label}`
        : state === "ended"
          ? "Finished"
          : "Ready";

  return (
    <section
      aria-label={`${totalSeconds}-second voice intro`}
      className="panel pointer-events-auto mx-auto mt-6 w-full max-w-xl rounded-2xl px-3.5 py-2.5 text-left backdrop-blur-md sm:px-4 sm:py-3"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "Pause voice intro" : `Play ${totalSeconds}-second voice intro`}
          className={`btn-primary grid size-9 shrink-0 cursor-pointer place-items-center rounded-full shadow-sm transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:size-10 ${
            isPlaying ? "ring-4 ring-[color-mix(in_srgb,var(--accent)_22%,transparent)]" : ""
          }`}
        >
          {isPlaying ? <PauseIcon /> : <PlayOutlineIcon />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="rounded-full bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-2 py-0.5 font-mono text-[9px] font-semibold tracking-[0.1em] text-accent uppercase">
              {totalSeconds}s Voice Intro
            </span>
            <span className="font-mono text-[10px] text-muted">
              {statusText} · {formatTime(elapsed, totalSeconds)} / {formatTime(totalSeconds, totalSeconds)}
            </span>
          </div>
          <p className="mt-1 truncate text-xs text-fg/85 sm:text-[13px]">
            Bored of reading? Hear a {totalSeconds}s summary of my profile.
          </p>
        </div>

        {supported && (
          <button
            type="button"
            onClick={cycleSpeed}
            aria-label={`Playback speed ${SPEEDS[speedIndex]}x`}
            title="Change playback speed"
            className="shrink-0 cursor-pointer rounded-md border border-line px-2 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-accent hover:text-accent"
          >
            {SPEEDS[speedIndex]}x
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label="Voice intro chapters"
        className={`voice-soundbar relative mt-2.5 hidden h-7 items-center gap-[3px] overflow-hidden rounded-xl border border-line/70 bg-bg/55 px-2.5 py-1 sm:flex ${
          isPlaying ? "voice-soundbar-live border-accent/40" : ""
        }`}
      >
        {voiceIntroChapters.map((chapter, chapterIdx) => {
          const firstBar = CHAPTER_BAR_STARTS[chapterIdx];
          const barCount = CHAPTER_BAR_COUNTS[chapterIdx];
          return (
            <button
              key={chapter.id}
              type="button"
              onClick={() => speakFrom(chapterIdx)}
              aria-label={`Play ${chapter.label}`}
              aria-current={state !== "idle" && chapterIdx === chapterIndex ? "true" : undefined}
              title={chapter.label}
              style={{ flexGrow: barCount }}
              className="voice-segment relative z-[1] flex h-full min-w-0 basis-0 cursor-pointer items-center gap-[2px] rounded-sm p-0 sm:gap-[3px]"
            >
              {WAVEFORM_BARS.slice(firstBar, firstBar + barCount).map((height, offset) => {
                const index = firstBar + offset;
                const fill = Math.max(0, Math.min(1, playedBars - index));
                const isLead = isPlaying && index === Math.min(WAVEFORM_BARS.length - 1, Math.floor(playedBars));
                const hue = Math.round(50 - (index / WAVEFORM_BARS.length) * 22);
                const hueTop = hue + 10;
                const duration = 0.65 + (index % 4) * 0.18;
                return (
                  <span
                    key={index}
                    className={`voice-wave-bar ${isPlaying ? "voice-wave-bar-live" : ""} ${
                      isLead ? "voice-wave-bar-lead" : ""
                    }`}
                    style={{
                      height: `${height}%`,
                      animationDuration: `${duration}s`,
                      animationDelay: `${-(index % 9) * 0.13}s`,
                      backgroundColor: `hsl(${hue} 78% 58% / 0.22)`,
                      boxShadow:
                        fill > 0.25 && isPlaying
                          ? `0 0 ${isLead ? 10 : 6}px hsl(${hueTop} 95% 62% / ${isLead ? 0.75 : 0.45})`
                          : undefined,
                    }}
                  >
                    <span
                      className="voice-wave-fill"
                      style={{
                        opacity: isLead ? 1 : fill,
                        background: `linear-gradient(to top, hsl(${hue} 90% 54%), hsl(${hueTop} 98% 68%))`,
                      }}
                    />
                  </span>
                );
              })}
            </button>
          );
        })}
      </div>
    </section>
  );
}
