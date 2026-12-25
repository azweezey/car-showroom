// Session metrics for the dealer, kept in localStorage on this device only.
const KEY = 'showroom-metrics-v1';

export interface Metrics {
  sessions: number;
  vrSessions: number;
  step1: number;
  step2: number;
  step3: number;
  buildsSaved: number;
  leadsSubmitted: number;
  totalSessionMs: number;
  totalVrMs: number;
  carPicks: Record<string, number>;
  swatchPicks: Record<string, number>;
}

const empty = (): Metrics => ({
  sessions: 0, vrSessions: 0, step1: 0, step2: 0, step3: 0, buildsSaved: 0, leadsSubmitted: 0,
  totalSessionMs: 0, totalVrMs: 0, carPicks: {}, swatchPicks: {},
});

function load(): Metrics {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && typeof raw === 'object' ? { ...empty(), ...raw, carPicks: { ...raw.carPicks }, swatchPicks: { ...raw.swatchPicks } } : empty();
  } catch { return empty(); }
}

export class MetricsStore {
  data = load();
  private lastTick = performance.now();
  private pendingMs = 0;
  private pendingVrMs = 0;

  private save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage full or blocked: keep counting in memory */ }
  }

  bump(key: 'sessions' | 'vrSessions' | 'step1' | 'step2' | 'step3' | 'buildsSaved' | 'leadsSubmitted') {
    this.data[key]++;
    this.save();
  }

  carPick(id: string) { this.data.carPicks[id] = (this.data.carPicks[id] || 0) + 1; this.save(); }
  swatchPick(hex: string) { const h = hex.toLowerCase(); this.data.swatchPicks[h] = (this.data.swatchPicks[h] || 0) + 1; this.save(); }

  // called from the render loop; time only counts while the page is visible
  tick(xr: boolean) {
    const now = performance.now();
    const dt = Math.min(now - this.lastTick, 2000);
    this.lastTick = now;
    if (document.visibilityState === 'hidden') return;
    this.pendingMs += dt;
    if (xr) this.pendingVrMs += dt;
    if (this.pendingMs > 5000) this.flush();
  }

  flush() {
    if (this.pendingMs <= 0 && this.pendingVrMs <= 0) return;
    this.data.totalSessionMs += Math.round(this.pendingMs);
    this.data.totalVrMs += Math.round(this.pendingVrMs);
    this.pendingMs = 0;
    this.pendingVrMs = 0;
    this.save();
  }

  snapshot(): Metrics {
    return { ...this.data, totalSessionMs: this.data.totalSessionMs + Math.round(this.pendingMs), totalVrMs: this.data.totalVrMs + Math.round(this.pendingVrMs), carPicks: { ...this.data.carPicks }, swatchPicks: { ...this.data.swatchPicks } };
  }

  reset() { this.data = empty(); this.pendingMs = 0; this.pendingVrMs = 0; this.save(); }
}
