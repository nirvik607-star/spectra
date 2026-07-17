import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { Link } from "react-router-dom";
import { startSyntheticLoop, type SyntheticLoop } from "../syntheticAudio";

type LabSource = "track" | "upload" | "computer";

const PROMPT = `Create one self-contained WebGL2 music visualizer module for Spectra.

Return ONLY JavaScript source code. Do not use markdown fences, imports, packages,
network requests, DOM access, timers, localStorage, eval, or external assets.

The file must default-export one class with this exact interface:

export default class Visualizer {
  constructor(gl) {
    // Compile shaders and allocate buffers here.
  }

  render(gl, audioState, springState, dt, time) {
    // Draw one fullscreen frame.
  }

  destroy() {
    // Delete every WebGL resource created by this class.
  }
}

Inputs:
- gl: WebGL2RenderingContext
- audioState.subBass, bass, mids, highs: smoothed values from 0 to 1
- audioState.beat: decaying beat pulse from 0 to 1
- audioState.isBeat: true only on a newly detected beat
- audioState.momentum: cumulative music energy from 0 to 1
- audioState.u_dynamicEdge: normalized bass transient from 0 to 1
- springState.position and springState.springValue: damped beat spring
- dt: frame delta in seconds
- time: elapsed visualizer time in seconds

Technical requirements:
- WebGL2 / GLSL ES 3.00 only.
- Fullscreen triangle or two-triangle plane.
- Target 60 FPS at 1440p; no per-frame allocations in JavaScript.
- Keep all movement bounded inside the canvas.
- It must still look intentional with low idle values.
- Distinct frequency bands must control different visual properties.
- Beats should create one legible event, not a full-screen flash.
- Avoid excessive bloom, random static, tiny particles, and raw FFT jitter.
- Implement exact shader compile/link error handling.
- Include no UI. Spectra supplies the UI and audio pipeline.

Creative direction:
[DESCRIBE THE VISUALIZER YOU WANT HERE]

Return the complete module code only.`;

const SANDBOX = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'">
<style>
html,body,canvas{width:100%;height:100%;margin:0;background:#08090b;overflow:hidden}
#status{position:fixed;inset:auto 12px 12px;color:#d9d1c5;font:11px monospace}
</style>
<canvas id="canvas"></canvas><div id="status">Upload a module to test.</div>
<script>
const canvas=document.querySelector('canvas');
const status=document.querySelector('#status');
let active=null, raf=0, started=performance.now(), last=started;
let liveAudio=null, liveSpring=null;
function resize(){
  const dpr=Math.min(devicePixelRatio||1,1.5);
  const w=Math.floor(canvas.clientWidth*dpr), h=Math.floor(canvas.clientHeight*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
}
async function load(code){
  cancelAnimationFrame(raf);
  try{ active?.destroy?.() }catch{}
  const gl=canvas.getContext('webgl2',{antialias:true,depth:true});
  if(!gl) throw new Error('WebGL2 unavailable');
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  try{
    const mod=await import(url);
    active=new mod.default(gl);
  }finally{ URL.revokeObjectURL(url) }
  started=last=performance.now();
  status.textContent='Module ready · waiting for audio';
  function frame(now){
    resize(); gl.viewport(0,0,canvas.width,canvas.height);
    const t=(now-started)/1000, dt=Math.min((now-last)/1000,.05); last=now;
    const beat=Math.max(0,Math.sin(t*2.2))*Math.max(0,Math.sin(t*2.2));
    const idleAudio={
      subBass:.25+.2*Math.sin(t*.8),
      bass:.3+.25*Math.sin(t*1.1),
      mids:.25+.2*Math.sin(t*1.7+1),
      highs:.2+.18*Math.sin(t*2.6+2),
      beat,isBeat:beat>.92,momentum:.35,u_dynamicEdge:beat
    };
    const audio=liveAudio||idleAudio;
    const spring=liveSpring||{position:beat*.2,springValue:beat*.2};
    active.render(gl,audio,spring,dt,t);
    raf=requestAnimationFrame(frame);
  }
  raf=requestAnimationFrame(frame);
}
addEventListener('message',event=>{
  if(event.data?.type==='spectra-module') load(event.data.code).catch(error=>{
    status.textContent='Error: '+error.message;
  });
  if(event.data?.type==='spectra-audio'){
    liveAudio=event.data.audio;
    liveSpring=event.data.spring;
    status.textContent=event.data.playing?'Live Spectra audio':'Idle preview';
  }
});
</script>`;

const labAudio =
  typeof Audio !== "undefined"
    ? Object.assign(new Audio(), { preload: "metadata" as const })
    : null;

const labGraph = {
  context: null as AudioContext | null,
  analyser: null as AnalyserNode | null,
  gain: null as GainNode | null,
  source: null as MediaElementAudioSourceNode | null,
  streamSource: null as MediaStreamAudioSourceNode | null,
  stream: null as MediaStream | null,
  synthetic: null as SyntheticLoop | null,
  bins: null as Uint8Array<ArrayBuffer> | null,
};

async function ensureLabGraph() {
  if (!labGraph.context) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    const gain = context.createGain();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.72;
    gain.connect(context.destination);
    labGraph.context = context;
    labGraph.analyser = analyser;
    labGraph.gain = gain;
    labGraph.bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }
  if (labGraph.context.state === "suspended") {
    await labGraph.context.resume();
  }
  return labGraph;
}

function wireLabAudio() {
  if (!labAudio || !labGraph.context || !labGraph.gain || !labGraph.analyser) return;
  if (!labGraph.source) {
    labGraph.source = labGraph.context.createMediaElementSource(labAudio);
  }
  labGraph.source.disconnect();
  labGraph.source.connect(labGraph.gain);
  labGraph.source.connect(labGraph.analyser);
}

function stopLabCapture() {
  labGraph.streamSource?.disconnect();
  labGraph.streamSource = null;
  labGraph.stream?.getTracks().forEach((track) => track.stop());
  labGraph.stream = null;
}

function stopLabSynthetic() {
  labGraph.synthetic?.stop();
  labGraph.synthetic = null;
}

function labBand(
  bins: Uint8Array<ArrayBuffer>,
  hzPerBin: number,
  low: number,
  high: number,
) {
  const start = Math.max(1, Math.floor(low / hzPerBin));
  const end = Math.min(bins.length - 1, Math.ceil(high / hzPerBin));
  let sum = 0;
  for (let i = start; i <= end; i += 1) sum += bins[i] ?? 0;
  return Math.min(1, (sum / Math.max(1, end - start + 1) / 255) * 2.4);
}

function labTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "--:--";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function SpectraLab() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const testRef = useRef<HTMLDivElement>(null);
  const audioFileRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const eqRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const [copied, setCopied] = useState(false);
  const [fileName, setFileName] = useState("");
  const [source, setSource] = useState<LabSource>("track");
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(true);
  const [status, setStatus] = useState("Synthetic loop ready");
  const [time, setTime] = useState("0:00");
  const [duration, setDuration] = useState("Loop");
  const [progress, setProgress] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const srcDoc = useMemo(() => SANDBOX, []);

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(PROMPT);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const code = await file.text();
    setFileName(file.name);
    iframeRef.current?.contentWindow?.postMessage(
      { type: "spectra-module", code },
      "*",
    );
    event.target.value = "";
  };

  const selectSource = useCallback((next: LabSource) => {
    labAudio?.pause();
    stopLabSynthetic();
    setPlaying(false);
    setSource(next);
    setProgress(0);
    setTime("0:00");

    if (next === "track") {
      stopLabCapture();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      setReady(true);
      setDuration("Loop");
      setStatus("Synthetic loop ready");
      return;
    }

    if (next === "upload") {
      stopLabCapture();
      setReady(false);
      setStatus("Choose an audio file");
      audioFileRef.current?.click();
      return;
    }

    stopLabCapture();
    setReady(true);
    setDuration("--:--");
    setStatus("Press play to share computer audio");
  }, []);

  const uploadAudio = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !labAudio) return;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = URL.createObjectURL(file);
    labAudio.src = objectUrlRef.current;
    labAudio.load();
    setStatus("Your audio ready");
    event.target.value = "";
  }, []);

  const togglePlay = useCallback(async () => {
    if (source === "computer") {
      if (playing) {
        setPlaying(false);
        setStatus("Computer audio paused");
        return;
      }
      if (labGraph.streamSource && labGraph.stream?.active) {
        await ensureLabGraph();
        setPlaying(true);
        setStatus("Computer audio");
        return;
      }
      try {
        const graph = await ensureLabGraph();
        const stream = await navigator.mediaDevices.getDisplayMedia({
          audio: true,
          video: true,
        });
        if (!stream.getAudioTracks().length) {
          stream.getTracks().forEach((track) => track.stop());
          setStatus("No audio shared");
          return;
        }
        stopLabCapture();
        labGraph.source?.disconnect();
        labGraph.stream = stream;
        labGraph.streamSource = graph.context!.createMediaStreamSource(stream);
        labGraph.streamSource.connect(graph.analyser!);
        setPlaying(true);
        setStatus("Computer audio");
      } catch {
        setStatus("Share cancelled");
      }
      return;
    }

    if (source === "track") {
      if (playing) {
        stopLabSynthetic();
        setPlaying(false);
        setStatus("Paused");
        return;
      }
      try {
        const graph = await ensureLabGraph();
        stopLabCapture();
        labGraph.source?.disconnect();
        stopLabSynthetic();
        labGraph.synthetic = startSyntheticLoop(
          graph.context!,
          graph.gain!,
          graph.analyser!,
        );
        setPlaying(true);
        setStatus("Synthetic loop");
        setDuration("Loop");
      } catch {
        setPlaying(false);
        setStatus("Audio unavailable");
      }
      return;
    }

    if (!labAudio) return;
    if (playing) {
      labAudio.pause();
      setPlaying(false);
      setStatus("Paused");
      return;
    }
    if (source === "upload" && !ready) {
      audioFileRef.current?.click();
      return;
    }
    try {
      await ensureLabGraph();
      stopLabCapture();
      wireLabAudio();
      await labAudio.play();
      setPlaying(true);
      setStatus("Audio reactive");
    } catch {
      setPlaying(false);
      setStatus("Playback blocked");
    }
  }, [playing, ready, source]);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await testRef.current?.requestFullscreen();
    }
  }, []);

  useEffect(() => {
    const audio = labAudio;
    if (!audio) return;
    const sync = () => {
      setTime(labTime(audio.currentTime));
      setProgress(audio.duration ? audio.currentTime / audio.duration : 0);
    };
    const loaded = () => {
      setReady(true);
      setDuration(labTime(audio.duration));
    };
    const ended = () => {
      setPlaying(false);
      setStatus("Ended");
    };
    audio.addEventListener("timeupdate", sync);
    audio.addEventListener("loadedmetadata", loaded);
    audio.addEventListener("canplay", loaded);
    audio.addEventListener("ended", ended);
    if (audio.src && audio.readyState >= 1) loaded();
    return () => {
      audio.removeEventListener("timeupdate", sync);
      audio.removeEventListener("loadedmetadata", loaded);
      audio.removeEventListener("canplay", loaded);
      audio.removeEventListener("ended", ended);
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    let previousEnergy = 0;
    let momentum = 0;
    let spring = 0;
    let springVelocity = 0;
    const tick = (now: number) => {
      const t = now * 0.001;
      let levels = [
        0.1 + Math.sin(t * 0.7) * 0.025,
        0.09 + Math.sin(t * 0.9) * 0.025,
        0.12 + Math.sin(t * 1.1) * 0.025,
        0.07 + Math.sin(t * 1.4) * 0.02,
      ];
      if (playing && labGraph.analyser && labGraph.bins) {
        labGraph.analyser.getByteFrequencyData(labGraph.bins);
        const hz = labGraph.analyser.context.sampleRate / labGraph.analyser.fftSize;
        levels = [
          labBand(labGraph.bins, hz, 22, 70),
          labBand(labGraph.bins, hz, 70, 250),
          labBand(labGraph.bins, hz, 250, 2000),
          labBand(labGraph.bins, hz, 2000, 11000),
        ];
      }
      const energy = (levels[0]! + levels[1]!) * 0.5;
      const isBeat = playing && energy > 0.16 && energy > previousEnergy * 1.18;
      momentum = (momentum + (playing ? energy * 0.025 : 0)) * 0.98;
      if (isBeat) springVelocity += 0.32;
      springVelocity += (-38 * spring - 8 * springVelocity) / 60;
      spring += springVelocity / 60;
      previousEnergy = energy;

      levels.forEach((level, index) => {
        eqRefs.current[index]?.style.setProperty(
          "--eq-level",
          String(Math.max(0.06, Math.min(1, level))),
        );
      });
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: "spectra-audio",
          playing,
          audio: {
            subBass: levels[0],
            bass: levels[1],
            mids: levels[2],
            highs: levels[3],
            beat: isBeat ? 1 : 0,
            isBeat,
            momentum,
            u_dynamicEdge: energy,
          },
          spring: { position: spring, springValue: spring },
        },
        "*",
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  useEffect(() => () => {
    labAudio?.pause();
    stopLabSynthetic();
    stopLabCapture();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
  }, []);

  return (
    <main className="spectra-lab">
      <header className="spectra-lab__header">
        <Link to="/">← Back to Spectra</Link>
        <span>Spectra / Creator lab</span>
      </header>

      <section className="spectra-lab__intro">
        <div>
          <p>Make your own</p>
          <h1>Words become worlds.</h1>
        </div>
        <p>
          Copy the contract into any AI agent, describe what you see in your
          head, then upload and test its module against real music.
        </p>
      </section>

      <section className="spectra-lab__grid">
        <div className="spectra-lab__prompt">
          <div className="spectra-lab__bar">
            <span>AI build prompt</span>
            <button type="button" onClick={() => void copyPrompt()}>
              {copied ? "Copied" : "Copy prompt"}
            </button>
          </div>
          <pre>{PROMPT}</pre>
        </div>

        <div ref={testRef} className="spectra-lab__test">
          <div className="spectra-lab__bar">
            <span>{fileName || "Sandbox preview"} · {status}</span>
            <div className="spectra-lab__actions">
              <label>
                Upload .js
                <input
                  type="file"
                  accept=".js,text/javascript"
                  onChange={(event) => void upload(event)}
                />
              </label>
              <button type="button" onClick={() => void toggleFullscreen()}>
                {fullscreen ? "Exit fullscreen" : "Fullscreen"}
              </button>
            </div>
          </div>
          <div className="spectra-lab__preview">
            <iframe
              ref={iframeRef}
              title="Sandboxed Spectra visualizer test"
              sandbox="allow-scripts"
              srcDoc={srcDoc}
            />
          </div>

          <div className="spectra-lab__spectra-ui">
            <div className="spectra-lab__sources">
              <button
                className={source === "track" ? "is-active" : ""}
                type="button"
                onClick={() => selectSource("track")}
              >
                Demo synth
              </button>
              <button
                className={source === "upload" ? "is-active" : ""}
                type="button"
                onClick={() => selectSource("upload")}
              >
                Your audio
              </button>
              <button
                className={source === "computer" ? "is-active" : ""}
                type="button"
                onClick={() => selectSource("computer")}
              >
                Computer
              </button>
              <input
                ref={audioFileRef}
                type="file"
                accept="audio/*"
                onChange={uploadAudio}
              />
            </div>

            <div className="spectra-lab__transport">
              <span
                className={`spectra-lab__source-mark ${
                  source === "track" ? "spectra-lab__source-mark--synthetic" : ""
                }`}
                aria-hidden
              />
              <button
                className="spectra-lab__play"
                type="button"
                disabled={source === "upload" && !ready}
                onClick={() => void togglePlay()}
              >
                {playing ? "Ⅱ" : "▶"}
              </button>
              <button
                className="spectra-lab__rewind"
                type="button"
                disabled={source !== "upload"}
                onClick={() => {
                  if (labAudio) labAudio.currentTime = Math.max(0, labAudio.currentTime - 10);
                }}
              >
                −10s
              </button>
              <div className="spectra-lab__track">
                <span>
                  {source === "track"
                    ? "Synthetic Pulse"
                    : source === "upload"
                      ? "Your audio"
                      : "Computer audio"}
                </span>
                <small>
                  {source === "computer"
                    ? "Live capture"
                    : source === "track"
                      ? "Live loop"
                      : `${time} / ${duration}`}
                </small>
                {source === "upload" ? (
                  <i>
                    <b style={{ transform: `scaleX(${progress})` }} />
                  </i>
                ) : null}
              </div>
              <div className="spectra-lab__mini-eq" aria-label="Frequency groups">
                {["S", "B", "M", "H"].map((label, index) => (
                  <label key={label}>
                    <span
                      ref={(node) => {
                        eqRefs.current[index] = node;
                      }}
                    />
                    <small>{label}</small>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <p className="spectra-lab__safety">
            Sandboxed module · no network, storage, or portfolio access
          </p>
        </div>
      </section>
    </main>
  );
}
