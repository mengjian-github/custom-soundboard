"use client";

import { useEffect, useRef, useState } from "react";

function pcm(name: string, rate: number, channels: Float32Array[]): File {
  const count = channels[0].length;
  const stride = channels.length * 2;
  const data = new DataView(new ArrayBuffer(44 + count * stride));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) data.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  data.setUint32(4, data.byteLength - 8, true);
  text(8, "WAVEfmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, channels.length, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * stride, true);
  data.setUint16(32, stride, true);
  data.setUint16(34, 16, true);
  text(36, "data");
  data.setUint32(40, count * stride, true);
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < count; i++) {
      data.setInt16(44 + i * stride + 2 * c, Math.round(32767 * Math.min(1, Math.max(-1, ch[i]))), true);
    }
  }
  return new File([data.buffer], name + ".wav", {type: "audio/wav"});
}

// Four non-musical effects, made locally. A backup contains the actual PCM samples.
export function makeEffect(index: number, name: string, seconds: number): File {
  const rate = 22050;
  const channel = new Float32Array(Math.round(seconds * rate));
  const tau = Math.PI * 2;
  let seed = (index + 5) * 7723;
  let low = 0, smoother = 0;
  for (let i = 0; i < channel.length; i++) {
    const t = i / rate, u = t / seconds;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    const fade = Math.max(0, Math.min(1, t * 85, (seconds - t) * 30));
    const sweep = Math.sin(u * Math.PI);
    low += (0.06 + sweep * 0.5) * (noise - low);
    smoother += 0.09 * (low - smoother);
    let value: number;
    if (index === 0) {
      const step = t * 358 + Math.sin(t * 4) * 0.86;
      value = 0.32 * Math.tanh(1.4 * Math.sin(tau * step) + Math.sin(tau * step * 1.263));
    } else if (index === 1) {
      const p = (t * (6 + 3 * u)) % 1;
      value = Math.exp(-3.5 * p) * (0.4 * noise + 0.14 * Math.sin(tau * 156 * t));
    } else if (index === 2) {
      const shout = Math.sin(tau * (640 * t + 15 * Math.sin(t * 4.1)));
      value = sweep * (0.36 * smoother + 0.17 * low + 0.012 * shout);
    } else {
      value = (low - smoother) * 0.52 * sweep * sweep;
    }
    channel[i] = fade * value;
  }
  return pcm(name, rate, [channel]);
}

export function MicPad({seconds, onClip, full}: { seconds: number; onClip: (file: File) => void; full: boolean }) {
  const active = useRef<{stream?: MediaStream; recorder?: MediaRecorder; timer?: number; tick?: number} | null>(null);
  const [mode, setMode] = useState<"off" | "asking" | "live" | "closing">("off");
  const [remaining, setRemaining] = useState(seconds);
  const [problem, setProblem] = useState("");
  function release() {
    const take = active.current;
    active.current = null;
    if (!take) return;
    window.clearTimeout(take.timer);
    window.clearInterval(take.tick);
    if (take.recorder?.state === "recording") {
      try { take.recorder.stop(); } catch { /* track cleanup below */ }
    }
    take.stream?.getTracks().forEach(track => track.stop());
  }
  useEffect(() => {
    const close = () => { release(); setMode("off"); };
    const hidden = () => { if (document.hidden) close(); };
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", close);
      document.removeEventListener("visibilitychange", hidden);
      release();
    };
  }, []);
  function cancel() { release(); setMode("off"); }
  function finish() {
    const take = active.current;
    if (!take?.recorder || take.recorder.state !== "recording") return;
    setMode("closing");
    window.clearTimeout(take.timer);
    window.clearInterval(take.tick);
    try { take.recorder.stop(); }
    catch { cancel(); setProblem("Could not save this recording. Try again or upload a clip."); }
    finally { take.stream?.getTracks().forEach(track => track.stop()); }
  }
  async function record() {
    if (active.current || full) return;
    setProblem("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setProblem("Recording is unavailable here. You can still upload a clip.");
      return;
    }
    setMode("asking");
    const take: NonNullable<(typeof active)["current"]> = {};
    active.current = take;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
      if (take !== active.current) { stream.getTracks().forEach(track => track.stop()); return; }
      take.stream = stream;
      const mime = ["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, mime ? {mimeType:mime} : undefined);
      take.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => {
        if (take !== active.current) return;
        cancel();
        setProblem("Recording stopped unexpectedly. Try again or upload a clip.");
      };
      recorder.onstop = async () => {
        if (take !== active.current) return;
        const type = (recorder.mimeType || chunks[0]?.type || "").split(";")[0];
        take.stream?.getTracks().forEach(t => t.stop());
        window.clearInterval(take.tick);
        window.clearTimeout(take.timer);
        setMode("closing");
        let context: AudioContext | undefined;
        try {
          if (!chunks.length || !type.startsWith("audio/")) throw Error();
          const blob = new Blob(chunks, {type});
          context = new AudioContext({sampleRate:48000});
          const decoded = await context.decodeAudioData(await blob.arrayBuffer());
          if (take !== active.current) return;
          const length = Math.min(seconds * decoded.sampleRate, decoded.length);
          if (!length || !decoded.numberOfChannels) throw Error();
          const clip = pcm("Recording " + new Date().toLocaleTimeString("en-GB").replace(/:/g, "-"),
            decoded.sampleRate, Array.from({length: Math.min(2, decoded.numberOfChannels)},
              (_, i) => decoded.getChannelData(i).subarray(0, length)));
          onClip(clip);
        } catch {
          if (take === active.current) setProblem("No usable audio was recorded. Check your microphone and try again.");
        } finally {
          if (context) void context.close().catch(() => {});
          if (take === active.current) cancel();
        }
      };
      const started = performance.now();
      setRemaining(seconds);
      recorder.start(500);
      take.tick = window.setInterval(() => setRemaining(Math.max(0,seconds-Math.floor((performance.now()-started)/1000))),250);
      take.timer = window.setTimeout(finish,Math.max(100,seconds*1000-120));
      setMode("live");
    } catch {
      if (take !== active.current) return;
      cancel();
      setProblem("Microphone unavailable. Check the permission or choose a file instead.");
    }
  }
  return <div className="sb-mic">
    {mode === "off" ? <button type="button" disabled={full} className="sb-btn sb-btn-secondary" onClick={record}>Record a clip</button> : null}
    {mode === "live" ? <button type="button" className="sb-btn sb-btn-primary" onClick={finish}>Stop and add clip</button> : null}
    {mode === "asking" || mode === "live" ? <button type="button" onClick={cancel} className="sb-btn sb-btn-secondary">Cancel recording</button> : null}
    <span role="status" className="sb-mic-detail">{problem || (full && mode === "off" ? "Board full. Remove a pad to add a sound." : mode === "off" ? "Records on this device for up to " + seconds + " seconds." : mode === "asking" ? "Waiting for microphone permission" : mode === "closing" ? "Saving clip…" : "Recording · " + remaining + " s left")}</span>
  </div>;
}

export function TrimPad({file, duration, label, update}: {file:File; duration:number; label:string; update:(clip:File,length:number)=>void}) {
  const [from,setFrom]=useState("0");
  const [to,setTo]=useState(String(+duration.toFixed(3)));
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const current=useRef(true);
  useEffect(()=>{current.current=true;return ()=>{current.current=false}},[]);
  async function apply() {
    const start=Number(from), end=Number(to);
    if (!from.trim() || !to.trim() || !(start>=0 && end>start && end<=duration+0.001)) {
      setMessage("Enter a start and end within the clip, with the end after the start.");
      return;
    }
    setBusy(true);
    let ctx:AudioContext | undefined;
    try {
      ctx=new AudioContext();
      const decoded=await ctx.decodeAudioData(await file.arrayBuffer());
      const i=Math.floor(start*decoded.sampleRate), j=Math.min(decoded.length,Math.round(end*decoded.sampleRate));
      if(j<=i)throw Error();
      const channels=Array.from({length:Math.min(2,decoded.numberOfChannels)},(_,k)=>decoded.getChannelData(k).slice(i,j));
      const clip=pcm(label,decoded.sampleRate,channels);
      if (clip.size > 50 * 1024 * 1024) throw Error();
      if(current.current)update(clip,(j-i)/decoded.sampleRate);
    } catch { if(current.current)setMessage("Could not trim this clip. The original is unchanged."); }
    finally { if(ctx)void ctx.close().catch(()=>{}); if(current.current)setBusy(false); }
  }
  return <fieldset className="sb-trim"><legend>Trim clip</legend>
    <label>Start (s)<input className="sb-input" type="number" min="0" step="0.001" value={from} onChange={e=>setFrom(e.target.value)}/></label>
    <label>End (s)<input className="sb-input" type="number" min="0" step="0.001" value={to} onChange={e=>setTo(e.target.value)}/></label>
    <button type="button" className="sb-btn sb-btn-secondary" onClick={apply} disabled={busy}>Apply trim</button>
    <span role="status">{message}</span>
  </fieldset>;
}
