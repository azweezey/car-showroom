// Car sounds. Placeholders are synthesized live with Web Audio (no audio files in the public build).
// Recordings can override any clip, in this order (later wins):
// 1. ?private=1 with files in private-audio/<carId>/<clip>.wav next to a locally served copy (never committed or deployed).
// 2. Files Josh picks with "use my own recordings" on the page. Those are kept only in this browser's IndexedDB.
import * as THREE from 'three';
import { CLIPS, type CarDef, type ClipName } from './cars';

type Profile = CarDef['sound'];

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseBuf = b;
  return b;
}

function shaper(ctx: BaseAudioContext, amount: number): WaveShaperNode {
  const ws = ctx.createWaveShaper();
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = Math.tanh(x * amount); }
  ws.curve = c;
  return ws;
}

// A running engine voice: firing pulses from stacked harmonics + exhaust noise, with a slow lope.
class EngineVoice {
  out: GainNode;
  private osc: OscillatorNode[] = [];
  private gains: GainNode[] = [];
  private lfo: OscillatorNode;
  private noiseSrc: AudioBufferSourceNode;
  constructor(private ctx: AudioContext, dest: AudioNode, private p: Profile) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900 * p.bright;
    lp.Q.value = 1.2;
    const ws = shaper(ctx, 2.2);
    ws.connect(lp).connect(this.out).connect(dest);
    // harmonics of the firing frequency (cylinders/2 per revolution for a 4-stroke)
    const levels = [1, 0.7, 0.45, 0.3, 0.18, 0.12];
    levels.forEach((lv, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'sawtooth' : 'square';
      const g = ctx.createGain();
      g.gain.value = lv * 0.25;
      o.connect(g).connect(ws);
      o.start();
      this.osc.push(o);
      this.gains.push(g);
    });
    this.noiseSrc = ctx.createBufferSource();
    this.noiseSrc.buffer = noise(ctx);
    this.noiseSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 160;
    bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0.35;
    this.noiseSrc.connect(bp).connect(ng).connect(ws);
    this.noiseSrc.start();
    // uneven idle lope
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 7.5;
    const lg = ctx.createGain();
    lg.gain.value = 0.12;
    this.lfo.connect(lg).connect(this.out.gain);
    this.lfo.start();
    this.setRpm(1);
  }
  setRpm(r: number, t = 0.05) {
    const f = this.p.baseHz * r;
    this.osc.forEach((o, i) => o.frequency.setTargetAtTime(f * (i + 1), this.ctx.currentTime, t));
  }
  fade(v: number, secs: number) {
    const now = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(v, now, secs / 3);
  }
  stop(after: number) {
    const t = this.ctx.currentTime + after;
    this.osc.forEach((o) => o.stop(t));
    this.noiseSrc.stop(t);
    this.lfo.stop(t);
  }
}

function burst(ctx: AudioContext, dest: AudioNode, t: number, dur: number, freq: number, gain: number, type: BiquadFilterType = 'bandpass') {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(dest);
  s.start(t);
  s.stop(t + dur + 0.05);
}

function thud(ctx: AudioContext, dest: AudioNode, t: number, f0: number, f1: number, dur: number, gain: number) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export class CarAudio {
  running = false;
  lastClip: ClipName | null = null;
  played: string[] = [];
  readonly exhaust: THREE.PositionalAudio;
  readonly body: THREE.PositionalAudio;
  private engine: EngineVoice | null = null;
  private idleFile: AudioBufferSourceNode | null = null;
  private files = new Map<ClipName, AudioBuffer>();
  private timers: number[] = [];

  constructor(listener: THREE.AudioListener, public def: CarDef, private ctx: AudioContext, private usePrivate: boolean) {
    this.exhaust = new THREE.PositionalAudio(listener);
    this.body = new THREE.PositionalAudio(listener);
    for (const a of [this.exhaust, this.body]) {
      a.setRefDistance(1.6);
      a.setRolloffFactor(1.4);
      a.setDistanceModel('inverse');
      a.panner.panningModel = 'HRTF';
    }
  }

  async loadPrivate() {
    if (!this.usePrivate) return;
    await Promise.all(CLIPS.map(async (c) => {
      for (const ext of ['wav', 'ogg', 'mp3', 'm4a']) {
        try {
          const r = await fetch(`${import.meta.env.BASE_URL}private-audio/${this.def.id}/${c}.${ext}`);
          if (!r.ok || !(r.headers.get('content-type') || '').match(/audio|octet/)) continue;
          const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
          this.files.set(c, buf);
          return;
        } catch { /* fall back to the synthesized placeholder */ }
      }
    }));
  }
  hasPrivate(c: ClipName) { return this.files.has(c); }

  // Use a recording picked on this device for one clip (replaces anything loaded before).
  setFile(c: ClipName, buf: AudioBuffer) {
    this.files.set(c, buf);
    if (c === 'idle' && this.running) { this.stopEngineLoop(0.05); this.startEngineLoop(); }
  }
  clearFile(c: ClipName) {
    this.files.delete(c);
    if (c === 'idle' && this.running) { this.stopEngineLoop(0.05); this.startEngineLoop(); }
  }

  private later(fn: () => void, ms: number) { this.timers.push(window.setTimeout(fn, ms)); }
  private clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

  private playFile(c: ClipName, target: THREE.PositionalAudio, loop = false): number {
    const buf = this.files.get(c)!;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    const g = target.getOutput();
    src.connect(g);
    src.start();
    if (loop) this.idleFile = src;
    return buf.duration;
  }

  private startEngineLoop() {
    if (this.files.has('idle')) {
      if (!this.idleFile) this.playFile('idle', this.exhaust, true);
    } else {
      if (!this.engine) this.engine = new EngineVoice(this.ctx, this.exhaust.getOutput(), this.def.sound);
      this.engine.setRpm(1);
      this.engine.fade(0.55, 0.3);
    }
  }
  private stopEngineLoop(fade = 0.25) {
    if (this.idleFile) { const s = this.idleFile; this.idleFile = null; try { s.stop(this.ctx.currentTime + fade); } catch { /* already stopped */ } }
    if (this.engine) { const e = this.engine; this.engine = null; e.fade(0, fade); e.stop(fade * 3 + 0.1); }
  }

  play(c: ClipName) {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.lastClip = c;
    this.played.push(c);
    const ctx = this.ctx, t = ctx.currentTime, p = this.def.sound;
    const ex = this.exhaust.getOutput(), bd = this.body.getOutput();
    const file = this.files.has(c);
    switch (c) {
      case 'start': {
        this.clearTimers();
        if (this.running) this.stopEngineLoop(0.1);
        this.running = true;
        if (file) {
          const d = this.playFile('start', this.exhaust);
          this.later(() => { if (this.running) this.startEngineLoop(); }, Math.max(0, (d - 0.15) * 1000));
          break;
        }
        // starter motor: fast clicking whirr, then catch, flare, settle to idle
        for (let i = 0; i < 9; i++) burst(ctx, ex, t + i * 0.09, 0.05, 1400, 0.25);
        thud(ctx, ex, t + 0.05, 90, 60, 0.8, 0.08);
        const crank = 0.85;
        const v = new EngineVoice(ctx, ex, p);
        this.engine = v;
        v.setRpm(0.55);
        v.out.gain.setTargetAtTime(0.35, t + crank, 0.05);
        v.setRpm(2.4, 0.15);
        this.later(() => v.setRpm(1, 0.35), (crank + 0.55) * 1000);
        this.later(() => v.fade(0.55, 0.3), (crank + 0.9) * 1000);
        if (this.files.has('idle')) this.later(() => { if (this.engine === v) { v.fade(0, 0.3); v.stop(1); this.engine = null; } if (this.running) this.startEngineLoop(); }, (crank + 1.4) * 1000);
        break;
      }
      case 'idle':
        this.running = true;
        this.startEngineLoop();
        break;
      case 'rev': {
        if (file) { this.playFile('rev', this.exhaust); break; }
        if (!this.running || !this.engine) {
          // rev a recording-based idle, or start the synth idle first
          if (this.running && this.idleFile) { this.playRevOverFile(); break; }
          this.running = true;
          this.startEngineLoop();
        }
        const v = this.engine;
        if (!v) { this.playRevOverFile(); break; }
        v.setRpm(3.2, 0.08);
        v.fade(0.85, 0.1);
        this.later(() => { v.setRpm(1, 0.25); v.fade(0.55, 0.3); }, 650);
        break;
      }
      case 'shutoff': {
        this.clearTimers();
        this.running = false;
        if (file) this.playFile('shutoff', this.exhaust);
        else {
          // sputter: a few uneven pulses dropping in pitch
          for (let i = 0; i < 4; i++) { burst(ctx, ex, t + 0.12 + i * 0.13, 0.08, 120 - i * 15, 0.35, 'lowpass'); thud(ctx, ex, t + 0.12 + i * 0.13, 70, 40, 0.1, 0.3); }
        }
        this.stopEngineLoop(file ? 0.05 : 0.12);
        break;
      }
      case 'door':
      case 'trunk': {
        if (file) { this.playFile(c, this.body); break; }
        const heavy = c === 'trunk' ? 0.8 : 1;
        burst(ctx, bd, t, 0.035, 2500, 0.5, 'highpass');        // latch click
        thud(ctx, bd, t + 0.01, 150 * heavy, 55 * heavy, 0.22, 0.9); // body thump
        burst(ctx, bd, t + 0.012, 0.16, 320 * heavy, 0.45, 'lowpass');
        burst(ctx, bd, t + 0.07, 0.03, 3200, 0.18, 'highpass');  // latch settle
        break;
      }
    }
  }

  private playRevOverFile() {
    const v = new EngineVoice(this.ctx, this.exhaust.getOutput(), this.def.sound);
    v.setRpm(1);
    v.fade(0.5, 0.05);
    v.setRpm(3.2, 0.08);
    this.later(() => { v.setRpm(1, 0.25); v.fade(0, 0.3); v.stop(1.2); }, 650);
  }
}

export function makeContext(): AudioContext {
  return THREE.AudioContext.getContext() as AudioContext;
}
