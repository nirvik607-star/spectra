import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import gsap from "gsap";
import { startSyntheticLoop, type SyntheticLoop } from "../syntheticAudio";

type Props = { accent?: string };
type SourceKind = "track" | "upload" | "computer";

type AudioState = {
  subBass: number;
  bass: number;
  mids: number;
  highs: number;
  beat: number;
  isBeat: boolean;
  momentum: number;
  u_dynamicEdge: number;
};

type SpringState = { position: number; springValue: number };
type Visualizer = {
  render: (
    gl: WebGL2RenderingContext,
    audio: AudioState,
    spring: SpringState,
    dt: number,
    time: number,
  ) => void;
  destroy?: () => void;
};

type VisualizerModule = {
  default: new (context: WebGL2RenderingContext) => Visualizer;
};

const VISUALIZER_MODULES = import.meta.glob<VisualizerModule>(
  "./spectra-modes/*.js",
);

type Mode = { id: string; name: string; note: string; path: string };

const MODES: Mode[] = [
  {
    id: "flow",
    name: "Harmonic Flow",
    note: "Overdrive original",
    path: "./spectra-modes/harmonic-flow.js",
  },
  {
    id: "orbits",
    name: "Stellar Orbits",
    note: "Solar system",
    path: "./spectra-modes/stellar-orbits.js",
  },
  {
    id: "gyro",
    name: "Gyro Nebula",
    note: "Gyroscopic rings",
    path: "./spectra-modes/gyro-nebula.js",
  },
];

function ModePreview({ id }: { id: string }) {
  if (id === "flow") {
    return (
      <svg className="spectra__mode-preview" viewBox="0 0 44 44" aria-hidden>
        <path d="M3 10 C11 3 18 17 27 9 S39 8 42 5" />
        <path d="M2 17 C9 10 17 24 25 16 S36 17 42 11" />
        <path d="M2 24 C10 17 18 31 27 23 S38 24 42 18" />
        <path d="M2 31 C11 24 19 38 28 30 S38 31 42 25" />
        <path d="M3 38 C12 31 20 43 30 37 S39 37 42 33" />
      </svg>
    );
  }

  if (id === "orbits") {
    return (
      <svg className="spectra__mode-preview" viewBox="0 0 44 44" aria-hidden>
        <circle className="preview-fill" cx="22" cy="22" r="4.6" />
        <ellipse cx="22" cy="22" rx="12" ry="7" transform="rotate(-22 22 22)" />
        <ellipse cx="22" cy="22" rx="18" ry="11" transform="rotate(28 22 22)" />
        <circle className="preview-fill" cx="31" cy="14" r="2" />
        <circle className="preview-fill" cx="8" cy="27" r="1.5" />
      </svg>
    );
  }

  return (
    <svg className="spectra__mode-preview" viewBox="0 0 44 44" aria-hidden>
      <ellipse cx="22" cy="22" rx="17" ry="7" transform="rotate(18 22 22)" />
      <ellipse cx="22" cy="22" rx="16" ry="6" transform="rotate(76 22 22)" />
      <ellipse cx="22" cy="22" rx="12" ry="5" transform="rotate(-42 22 22)" />
      <circle className="preview-fill" cx="22" cy="22" r="2.8" />
    </svg>
  );
}

/** One upload element for the whole app lifetime (Strict Mode safe). */
const sharedAudio =
  typeof Audio !== "undefined"
    ? Object.assign(new Audio(), { preload: "metadata" as const })
    : null;

/** Survives React Strict Mode remounts — MediaElementSource can only be created once. */
const audioGraph = {
  context: null as AudioContext | null,
  analyser: null as AnalyserNode | null,
  gain: null as GainNode | null,
  mediaSource: null as MediaElementAudioSourceNode | null,
  streamSource: null as MediaStreamAudioSourceNode | null,
  stream: null as MediaStream | null,
  synthetic: null as SyntheticLoop | null,
  bins: null as Uint8Array<ArrayBuffer> | null,
};

async function ensureAudioGraph() {
  if (!audioGraph.context) {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    const gain = context.createGain();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.72;
    gain.gain.value = 1;
    gain.connect(context.destination);
    audioGraph.context = context;
    audioGraph.analyser = analyser;
    audioGraph.gain = gain;
    audioGraph.bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }
  if (audioGraph.context.state === "suspended") {
    await audioGraph.context.resume();
  }
  return audioGraph;
}

function wireMediaElement() {
  const audio = sharedAudio;
  const { context, gain, analyser } = audioGraph;
  if (!audio || !context || !gain || !analyser) return;
  if (!audioGraph.mediaSource) {
    audioGraph.mediaSource = context.createMediaElementSource(audio);
  }
  audioGraph.mediaSource.disconnect();
  audioGraph.mediaSource.connect(gain);
  audioGraph.mediaSource.connect(analyser);
}

function stopComputerCapture() {
  audioGraph.streamSource?.disconnect();
  audioGraph.streamSource = null;
  audioGraph.stream?.getTracks().forEach((track) => track.stop());
  audioGraph.stream = null;
}

function stopSynthetic() {
  audioGraph.synthetic?.stop();
  audioGraph.synthetic = null;
}

function setGain(value: number, seconds: number) {
  const { gain, context } = audioGraph;
  if (!gain || !context) return;
  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(value, now + Math.max(0.01, seconds));
}

export function SpectraDemo(_props: Props) {
  const shellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const eqBarsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const visualizerRef = useRef<Visualizer | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const visualTimeRef = useRef(0);
  const modeRef = useRef(MODES[0]!.id);
  const playingRef = useRef(false);
  const sourceRef = useRef<SourceKind>("track");
  const switchingRef = useRef(false);
  const zoomTweenRef = useRef<gsap.core.Tween | null>(null);

  const stateRef = useRef<AudioState>({
    subBass: 0.08,
    bass: 0.07,
    mids: 0.08,
    highs: 0.05,
    beat: 0,
    isBeat: false,
    momentum: 0,
    u_dynamicEdge: 0.1,
  });
  const springRef = useRef<SpringState>({ position: 0, springValue: 0 });
  const springVelocityRef = useRef(0);
  const historyRef = useRef<number[]>([]);
  const previousBassRef = useRef(0);
  const cooldownRef = useRef(0);
  const envelopesRef = useRef({
    sub: new Envelope(),
    bass: new Envelope(),
    mids: new Envelope(),
    highs: new Envelope(),
    edge: new Envelope(),
  });

  const [modeId, setModeId] = useState(MODES[0]!.id);
  const [playing, setPlaying] = useState(false);
  const [immersed, setImmersed] = useState(false);
  const [ready, setReady] = useState(false);
  const [source, setSource] = useState<SourceKind>("track");
  const [status, setStatus] = useState("Synthetic loop ready");
  const [time, setTime] = useState("0:00");
  const [duration, setDuration] = useState("Loop");
  const [progress, setProgress] = useState(0);

  const mode = MODES.find((item) => item.id === modeId) ?? MODES[0]!;

  const loadMode = useCallback(async (id: string) => {
    const gl = glRef.current;
    const next = MODES.find((item) => item.id === id);
    if (!gl || !next) return;
    const load = VISUALIZER_MODULES[next.path];
    if (!load) {
      setStatus(`Missing: ${next.name}`);
      return;
    }
    try {
      const module = await load();
      const previous = visualizerRef.current;
      visualizerRef.current = new module.default(gl);
      previous?.destroy?.();
      visualTimeRef.current = 0;
    } catch (error) {
      console.error(`Failed to load ${next.name}`, error);
      setStatus(`Could not load ${next.name}`);
    }
  }, []);

  const enterImmerse = useCallback(() => {
    const shell = shellRef.current;
    if (!shell || immersed) return;
    const from = shell.getBoundingClientRect();
    const rim = Math.max(14, Math.min(innerWidth, innerHeight) * 0.026);
    const availableWidth = innerWidth - rim * 2;
    const availableHeight = innerHeight - rim * 2;
    const scale = Math.min(
      availableWidth / from.width,
      availableHeight / from.height,
    );
    const width = from.width * scale;
    const height = from.height * scale;
    const target = {
      left: (innerWidth - width) / 2,
      top: (innerHeight - height) / 2,
      width,
      height,
    };

    setImmersed(true);
    document.body.classList.add("is-spectra-immersed");
    gsap.set(shell, {
      position: "fixed",
      ...target,
      zIndex: 55,
      transformOrigin: "0 0",
      x: from.left - target.left,
      y: from.top - target.top,
      scale: 1 / scale,
      willChange: "transform",
    });
    zoomTweenRef.current?.kill();
    zoomTweenRef.current = gsap.to(shell, {
      x: 0,
      y: 0,
      scale: 1,
      duration: 1.35,
      ease: "power3.inOut",
      onComplete: () => gsap.set(shell, { willChange: "auto" }),
    });
  }, [immersed]);

  const exitImmerse = useCallback(() => {
    const shell = shellRef.current;
    const slot = shell?.closest(".spectra-slot");
    const to = slot?.getBoundingClientRect();
    if (!shell || !to) return;
    const from = shell.getBoundingClientRect();
    zoomTweenRef.current?.kill();
    gsap.set(shell, { transformOrigin: "0 0", willChange: "transform" });
    zoomTweenRef.current = gsap.to(shell, {
      x: to.left - from.left,
      y: to.top - from.top,
      scale: to.width / from.width,
      duration: 0.8,
      ease: "power3.inOut",
      onComplete: () => {
        shell.style.cssText = "";
        setImmersed(false);
        document.body.classList.remove("is-spectra-immersed");
      },
    });
  }, []);

  const chooseMode = useCallback(async (nextId: string) => {
    if (nextId === modeRef.current || switchingRef.current) return;
    switchingRef.current = true;
    modeRef.current = nextId;
    setModeId(nextId);
    await loadMode(nextId);
    setStatus(
      playingRef.current
        ? sourceRef.current === "computer"
          ? "Computer audio"
          : "Playing"
        : "Ready",
    );
    switchingRef.current = false;
  }, [loadMode]);

  const togglePlay = useCallback(async () => {
    if (source === "computer") {
      if (playing) {
        playingRef.current = false;
        setPlaying(false);
        setStatus("Capture paused");
        return;
      }
      if (audioGraph.streamSource && audioGraph.stream?.active) {
        await ensureAudioGraph();
        playingRef.current = true;
        setPlaying(true);
        setStatus("Computer audio");
        if (!immersed) enterImmerse();
        return;
      }
      try {
        const graph = await ensureAudioGraph();
        const stream = await navigator.mediaDevices.getDisplayMedia({
          audio: true,
          video: true,
        });
        if (!stream.getAudioTracks().length) {
          stream.getTracks().forEach((track) => track.stop());
          setStatus("No audio shared");
          return;
        }
        stopComputerCapture();
        audioGraph.mediaSource?.disconnect();
        audioGraph.stream = stream;
        audioGraph.streamSource = graph.context!.createMediaStreamSource(stream);
        audioGraph.streamSource.connect(graph.analyser!);
        playingRef.current = true;
        setPlaying(true);
        setStatus("Computer audio");
        if (!immersed) enterImmerse();
      } catch {
        setStatus("Share cancelled");
      }
      return;
    }

    if (source === "track") {
      if (playing) {
        stopSynthetic();
        playingRef.current = false;
        setPlaying(false);
        setStatus("Paused");
        return;
      }
      try {
        const graph = await ensureAudioGraph();
        stopComputerCapture();
        audioGraph.mediaSource?.disconnect();
        stopSynthetic();
        audioGraph.synthetic = startSyntheticLoop(
          graph.context!,
          graph.gain!,
          graph.analyser!,
        );
        playingRef.current = true;
        setPlaying(true);
        setReady(true);
        setStatus("Synthetic loop");
        setDuration("Loop");
        if (!immersed) enterImmerse();
      } catch (error) {
        console.error(error);
        setStatus("Audio unavailable");
      }
      return;
    }

    const audio = sharedAudio;
    if (!audio) return;
    if (playing) {
      audio.pause();
      playingRef.current = false;
      setPlaying(false);
      setStatus("Paused");
      return;
    }

    try {
      await ensureAudioGraph();
      stopComputerCapture();
      wireMediaElement();
      setGain(1, 0.08);
      await audio.play();
      playingRef.current = true;
      setPlaying(true);
      setReady(true);
      setStatus("Playing");
      if (!immersed) enterImmerse();
    } catch (error) {
      console.error(error);
      setStatus("Playback blocked");
      playingRef.current = false;
      setPlaying(false);
    }
  }, [enterImmerse, immersed, playing, source]);

  const selectSource = useCallback(async (next: SourceKind) => {
    sharedAudio?.pause();
    stopSynthetic();
    playingRef.current = false;
    setPlaying(false);
    sourceRef.current = next;
    setSource(next);
    setProgress(0);
    setTime("0:00");

    if (next === "track") {
      stopComputerCapture();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      setReady(true);
      setDuration("Loop");
      setStatus("Synthetic loop ready");
    } else if (next === "upload") {
      stopComputerCapture();
      fileRef.current?.click();
    } else {
      stopComputerCapture();
      setStatus("Press play to share audio");
      setReady(true);
      setDuration("--:--");
    }
  }, []);

  const onUpload = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !sharedAudio) return;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = URL.createObjectURL(file);
    sharedAudio.src = objectUrlRef.current;
    sharedAudio.load();
    setReady(false);
    setStatus("Custom track ready");
    event.target.value = "";
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: "high-performance",
    });
    if (!gl) {
      setStatus("WebGL2 unavailable");
      return;
    }
    glRef.current = gl;
    void loadMode(modeRef.current);

    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const rawWidth = canvas.clientWidth * dpr;
      const rawHeight = canvas.clientHeight * dpr;
      const downscale = Math.min(1, 1920 / rawWidth, 1080 / rawHeight);
      const width = Math.floor(rawWidth * downscale);
      const height = Math.floor(rawHeight * downscale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const frame = (now: number) => {
      const dt = Math.min((now - lastFrameRef.current) / 1000 || 0, 0.05);
      lastFrameRef.current = now;
      updateAudio(dt, playingRef.current, {
        analyser: audioGraph.analyser,
        bins: audioGraph.bins,
        state: stateRef.current,
        envelopes: envelopesRef.current,
        history: historyRef.current,
        previousBass: previousBassRef,
        cooldown: cooldownRef,
        spring: springRef.current,
        springVelocity: springVelocityRef,
      });
      visualTimeRef.current = now * 0.001;

      [
        stateRef.current.subBass,
        stateRef.current.bass,
        stateRef.current.mids,
        stateRef.current.highs,
      ].forEach((level, index) => {
        eqBarsRef.current[index]?.style.setProperty(
          "--eq-level",
          String(Math.max(0.06, Math.min(level, 1))),
        );
      });
      visualizerRef.current?.render(
        gl,
        stateRef.current,
        springRef.current,
        dt,
        visualTimeRef.current,
      );
      rafRef.current = requestAnimationFrame(frame);
    };
    rafRef.current = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafRef.current);
      observer.disconnect();
      visualizerRef.current?.destroy?.();
      visualizerRef.current = null;
      glRef.current = null;
    };
  }, [loadMode]);

  useEffect(() => {
    const audio = sharedAudio;
    if (!audio) return;
    const sync = () => {
      setTime(formatTime(audio.currentTime));
      setProgress(
        sourceRef.current === "upload" && audio.duration
          ? audio.currentTime / audio.duration
          : 0,
      );
    };
    const loaded = () => {
      setReady(true);
      setDuration(formatTime(audio.duration));
    };
    const ended = () => {
      playingRef.current = false;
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
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && immersed) exitImmerse();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [exitImmerse, immersed]);

  useEffect(() => () => {
    zoomTweenRef.current?.kill();
    sharedAudio?.pause();
    stopSynthetic();
    playingRef.current = false;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    stopComputerCapture();
  }, []);

  return (
    <div className="spectra-slot">
      {immersed ? (
        <button className="spectra-rim" type="button" aria-label="Exit Spectra" onClick={exitImmerse} />
      ) : null}
      <div
        ref={shellRef}
        className={`demo-frame spectra ${immersed ? "spectra--immersed" : ""} ${playing ? "spectra--playing" : ""}`}
        onClick={(event) => {
          if (immersed) return;
          const target = event.target as HTMLElement;
          if (target.closest("button, input, a, label, nav")) return;
          enterImmerse();
        }}
      >
        <canvas ref={canvasRef} className="spectra__canvas" />
        <input
          ref={fileRef}
          className="spectra__file"
          type="file"
          accept="audio/*"
          onChange={onUpload}
        />

        <header className="spectra__header">
          <div className="spectra__identity">
            <span className="spectra__wordmark" aria-label="Spectra">
              <span className="spectra__wordmark-type" aria-hidden>
                Spec<span>t</span>ra
                <svg viewBox="0 0 112 12" preserveAspectRatio="none">
                  <path d="M1 7h18l4-3 5 6 6-9 6 8 5-5 5 3h14l4-3 4 6 5-8 5 7 4-4 5 2h15" />
                </svg>
              </span>
            </span>
            <small>{mode.name} · Demo</small>
          </div>
          <span className="spectra__signal">{status}</span>
        </header>

        <nav className="spectra__modes" aria-label="Visualizers">
          <span className="spectra__modes-label">Three worlds</span>
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={modeId === item.id ? "is-active" : ""}
              onClick={() => void chooseMode(item.id)}
            >
              <ModePreview id={item.id} />
              <strong>
                {item.name}
                <small>{item.note}</small>
              </strong>
            </button>
          ))}
        </nav>

        {source === "track" ? (
          <aside className="spectra__album">
            <div className="spectra__cover-wrap">
              <span className="spectra__record" aria-hidden />
              <span className="spectra__cover spectra__cover--synthetic" aria-hidden>
                <svg viewBox="0 0 100 100">
                  <path d="M8 52c10-28 18 28 28 0s18 28 28 0 18 28 28 0" />
                </svg>
              </span>
            </div>
            <div className="spectra__album-copy">
              <span>Demo track</span>
              <strong>Synthetic Pulse</strong>
              <small>Generated in your browser</small>
              <div className="spectra__levels" aria-hidden>
                <i /><i /><i /><i /><i /><i /><i />
              </div>
            </div>
          </aside>
        ) : null}

        <div
          className={`spectra__eq ${source !== "track" ? "spectra__eq--standalone" : ""}`}
          aria-label="Live frequency groups"
        >
          <span className="spectra__eq-title">Frequency input</span>
          <div className="spectra__eq-columns">
            {["Sub", "Bass", "Mids", "Highs"].map((label, index) => (
              <label key={label}>
                <span
                  ref={(node) => {
                    eqBarsRef.current[index] = node;
                  }}
                  className="spectra__eq-bar"
                />
                <small>{label}</small>
              </label>
            ))}
          </div>
        </div>

        <div className="spectra__dock">
          <div className="spectra__sources" role="group" aria-label="Audio source">
            <button
              className={source === "track" ? "is-active" : ""}
              type="button"
              onClick={() => void selectSource("track")}
            >
              Demo synth
            </button>
            <button
              className={source === "upload" ? "is-active" : ""}
              type="button"
              onClick={() => void selectSource("upload")}
            >
              Your audio
            </button>
            <button
              className={source === "computer" ? "is-active" : ""}
              type="button"
              onClick={() => void selectSource("computer")}
            >
              Computer
            </button>
          </div>

          <div className="spectra__transport">
            <button
              className="spectra__play"
              type="button"
              disabled={source === "upload" && !ready}
              onClick={() => void togglePlay()}
            >
              {playing ? "Ⅱ" : "▶"}
            </button>
            <button
              className="spectra__icon-button"
              type="button"
              disabled={source !== "upload"}
              onClick={() => {
                if (sharedAudio) {
                  sharedAudio.currentTime = Math.max(0, sharedAudio.currentTime - 10);
                }
              }}
            >
              −10s
            </button>
            <button
              className="spectra__icon-button"
              type="button"
              disabled={source !== "upload"}
              onClick={() => {
                if (sharedAudio) sharedAudio.currentTime = 0;
              }}
            >
              ⟲
            </button>
            <div className="spectra__track">
              <div className="spectra__track-copy">
                <span>{mode.name}</span>
                <small>
                  {source === "computer"
                    ? "Live capture"
                    : source === "track"
                      ? "Live loop"
                      : `${time} / ${duration}`}
                </small>
              </div>
              {source === "upload" ? (
                <div className="spectra__progress" aria-hidden>
                  <span style={{ transform: `scaleX(${progress})` }} />
                </div>
              ) : null}
            </div>
            {immersed ? (
              <button
                className="spectra__text-button"
                type="button"
                onClick={exitImmerse}
              >
                Exit
              </button>
            ) : (
              <button
                className="spectra__text-button"
                type="button"
                onClick={enterImmerse}
              >
                Immerse
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

class Envelope {
  private values: number[] = [];
  update(value: number) {
    this.values.push(value);
    if (this.values.length > 300) this.values.shift();
    let min = 1;
    let max = 0;
    for (const item of this.values) {
      min = Math.min(min, item);
      max = Math.max(max, item);
    }
    const range = max - min;
    return range < 0.05
      ? Math.max(0, value - min) / 0.05
      : Math.max(0, value - min) / range;
  }
}

function updateAudio(
  dt: number,
  active: boolean,
  refs: {
    analyser: AnalyserNode | null;
    bins: Uint8Array<ArrayBuffer> | null;
    state: AudioState;
    envelopes: Record<"sub" | "bass" | "mids" | "highs" | "edge", Envelope>;
    history: number[];
    previousBass: { current: number };
    cooldown: { current: number };
    spring: SpringState;
    springVelocity: { current: number };
  },
) {
  const idle = performance.now() * 0.001;
  let target = {
    subBass: 0.12 + Math.sin(idle * 0.45) * 0.04,
    bass: 0.1 + Math.sin(idle * 0.37) * 0.035,
    mids: 0.14 + Math.sin(idle * 0.29) * 0.04,
    highs: 0.08 + Math.sin(idle * 0.33) * 0.025,
    edge: 0.12,
  };
  if (active && refs.analyser && refs.bins) {
    refs.analyser.getByteFrequencyData(refs.bins);
    const hz = refs.analyser.context.sampleRate / refs.analyser.fftSize;
    const sub = average(refs.bins, hz, 22, 70);
    const bass = average(refs.bins, hz, 70, 250);
    target = {
      subBass: refs.envelopes.sub.update(sub),
      bass: refs.envelopes.bass.update(bass),
      mids: refs.envelopes.mids.update(average(refs.bins, hz, 250, 2000)),
      highs: refs.envelopes.highs.update(average(refs.bins, hz, 2000, 11000)),
      edge: refs.envelopes.edge.update((sub + bass) * 0.5),
    };
  }
  const state = refs.state;
  if (active) {
    // Match Spectra's AudioEngine exactly: normalized bands feed the shaders
    // directly, without an extra smoothing pass.
    state.subBass = target.subBass;
    state.bass = target.bass;
    state.mids = target.mids;
    state.highs = target.highs;
    state.u_dynamicEdge = target.edge;
  } else {
    const response = 0.05;
    state.subBass += (target.subBass - state.subBass) * response;
    state.bass += (target.bass - state.bass) * response;
    state.mids += (target.mids - state.mids) * response;
    state.highs += (target.highs - state.highs) * response;
    state.u_dynamicEdge += (target.edge - state.u_dynamicEdge) * response;
  }

  const energy = (state.subBass + state.bass) * 0.5;
  refs.history.push(energy);
  if (refs.history.length > 30) refs.history.shift();
  const mean = refs.history.reduce((sum, value) => sum + value, 0) / Math.max(1, refs.history.length);
  if (refs.cooldown.current > 0) refs.cooldown.current -= 1;
  state.isBeat =
    active &&
    refs.history.length === 30 &&
    energy > mean * 1.25 &&
    energy > refs.previousBass.current &&
    energy > 0.1 &&
    refs.cooldown.current === 0;
  if (state.isBeat) {
    state.beat = 1;
    refs.cooldown.current = 10;
  }
  state.beat *= Math.pow(0.82, dt * 60);
  refs.previousBass.current = energy;
  if (active) state.momentum += energy * 0.05;
  state.momentum *= Math.pow(0.98, dt * 60);

  if (active) {
    refs.springVelocity.current += state.subBass * 12 + (state.isBeat ? 25 : 0);
  }
  const acceleration = -45 * refs.spring.position - 8.5 * refs.springVelocity.current;
  refs.springVelocity.current += acceleration * dt;
  refs.spring.position += refs.springVelocity.current * dt;
  refs.spring.springValue = refs.spring.position;
}

function average(data: Uint8Array<ArrayBuffer>, hz: number, low: number, high: number) {
  const start = Math.max(1, Math.floor(low / hz));
  const end = Math.min(data.length - 1, Math.ceil(high / hz));
  let total = 0;
  for (let i = start; i <= end; i += 1) total += data[i] ?? 0;
  return total / Math.max(1, end - start + 1) / 255;
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "--:--";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
