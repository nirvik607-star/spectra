export type SyntheticLoop = {
  stop: () => void;
};

export function startSyntheticLoop(
  context: AudioContext,
  output: AudioNode,
  analyser: AnalyserNode,
): SyntheticLoop {
  const master = context.createGain();
  master.gain.value = 0.24;
  master.connect(output);
  master.connect(analyser);

  const sources: AudioScheduledSourceNode[] = [];
  const nodes: AudioNode[] = [master];

  const voice = (
    frequency: number,
    type: OscillatorType,
    level: number,
    pulseRate: number,
    pulseDepth: number,
  ) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const lfo = context.createOscillator();
    const lfoDepth = context.createGain();

    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.value = level;
    lfo.type = "sine";
    lfo.frequency.value = pulseRate;
    lfoDepth.gain.value = level * pulseDepth;

    lfo.connect(lfoDepth);
    lfoDepth.connect(gain.gain);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start();
    lfo.start();

    sources.push(oscillator, lfo);
    nodes.push(gain, lfoDepth);
  };

  voice(55, "sine", 0.34, 2, 0.72);
  voice(110, "triangle", 0.13, 1, 0.46);
  voice(220, "sawtooth", 0.035, 0.5, 0.65);
  voice(329.63, "sine", 0.055, 0.25, 0.5);

  const noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let index = 0; index < noiseData.length; index += 1) {
    noiseData[index] = Math.random() * 2 - 1;
  }
  const noise = context.createBufferSource();
  const noiseFilter = context.createBiquadFilter();
  const noiseGain = context.createGain();
  const noiseLfo = context.createOscillator();
  const noiseDepth = context.createGain();
  noise.buffer = noiseBuffer;
  noise.loop = true;
  noiseFilter.type = "highpass";
  noiseFilter.frequency.value = 5200;
  noiseGain.gain.value = 0.018;
  noiseLfo.frequency.value = 4;
  noiseDepth.gain.value = 0.016;
  noise.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(master);
  noiseLfo.connect(noiseDepth);
  noiseDepth.connect(noiseGain.gain);
  noise.start();
  noiseLfo.start();
  sources.push(noise, noiseLfo);
  nodes.push(noiseFilter, noiseGain, noiseDepth);

  return {
    stop: () => {
      const now = context.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.04);
      window.setTimeout(() => {
        sources.forEach((source) => {
          try {
            source.stop();
          } catch {
            // The source may already have stopped.
          }
          source.disconnect();
        });
        nodes.forEach((node) => node.disconnect());
      }, 60);
    },
  };
}
