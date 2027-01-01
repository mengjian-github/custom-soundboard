"use client";

// Four sample pads for the custom soundboard guide. Every sound is synthesized
// locally in the browser (same generator the builder's sample uses), so the
// guide can hand the visitor pads to fire without any network or upload.
import { useEffect, useRef, useState } from "react";
import { makeEffect } from "./LocalAudio";

const PADS = [
  { label: "Air horn", hue: 18, duration: 1.4 },
  { label: "Drum fill", hue: 205, duration: 2.1 },
  { label: "Crowd cheer", hue: 148, duration: 4.8 },
  { label: "Whoosh", hue: 268, duration: 0.9 },
];

export default function SamplePads() {
  const urls = useRef<string[]>([]);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);

  useEffect(() => {
    const list = PADS.map((pad, index) =>
      URL.createObjectURL(makeEffect(index, pad.label, pad.duration)));
    urls.current = list;
    return () => {
      list.forEach((url) => URL.revokeObjectURL(url));
      if (audio.current) { audio.current.pause(); audio.current = null; }
    };
  }, []);

  function fire(index: number) {
    const url = urls.current[index];
    if (!url) return;
    if (audio.current) audio.current.pause();
    const element = new Audio(url);
    audio.current = element;
    setPlaying(index);
    element.onended = () => setPlaying((current) => (current === index ? null : current));
    void element.play().catch(() => setPlaying(null));
  }

  function stop() {
    if (audio.current) audio.current.pause();
    setPlaying(null);
  }

  return (
    <div className="sb-sample-pads" data-tool-output="sample-pads">
      <div className="sb-sample-pad-grid">
        {PADS.map((pad, index) => (
          <button
            key={pad.label}
            type="button"
            className="sb-sample-pad"
            aria-pressed={playing === index}
            style={{ ["--pad-hue" as string]: pad.hue }}
            onClick={() => fire(index)}
          >
            {pad.label}
          </button>
        ))}
      </div>
      <p className="sb-body">
        <button type="button" className="sb-btn sb-btn-ghost" onClick={stop}>Stop</button>
      </p>
    </div>
  );
}
