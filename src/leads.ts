// Build links and lead capture. Everything is static: leads always stay in localStorage on this
// device, and only leave it if the dealer link carries ?webhook= (HTTPS POST) or ?dealer_email=.
import QRCode from 'qrcode';

export interface Lead {
  name: string;
  contact: string;
  note: string;
  car: string;          // car id
  carLabel: string;
  colors: Record<string, string>;
  buildUrl: string;
  timestamp: string;
  delivery: string;
  metrics?: unknown;
}

const LEADS_KEY = 'showroom-leads';
const ASKS_KEY = 'showroom-asks';   // older "Ask about this car" questions, also kept on this device

// ---------- build link: ?car=<id>&p=part:hex,part:hex ----------
export function encodeColors(colors: Record<string, string>): string {
  return Object.entries(colors).map(([id, hex]) => `${id}:${hex.replace('#', '').toLowerCase()}`).join(',');
}

export function decodeColors(p: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!p) return out;
  for (const item of p.split(',')) {
    const [id, hex] = item.split(':');
    if (id && /^[a-z0-9_]+$/i.test(id) && hex && /^[0-9a-f]{6}$/i.test(hex)) out[id] = '#' + hex.toLowerCase();
  }
  return out;
}

// dealer settings from the page URL ride along, so a scanned build link can still send leads
const KEEP = ['webhook', 'dealer_email'];

export function makeBuildUrl(car: string, colors: Record<string, string>): string {
  const u = new URL(location.href);
  const old = new URLSearchParams(location.search);
  u.search = '';
  u.hash = '';
  u.searchParams.set('car', car);
  const p = encodeColors(colors);
  if (p) u.searchParams.set('p', p);
  for (const k of KEEP) { const v = old.get(k); if (v) u.searchParams.set(k, v); }
  return u.toString();
}

// ---------- QR (drawn locally, no network) ----------
export function drawQr(canvas: HTMLCanvasElement, text: string, px = 220): boolean {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size, quiet = 3;
    const scale = Math.max(2, Math.floor(px / (n + quiet * 2)));
    const size = scale * (n + quiet * 2);
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#0b0d12';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
    }
    canvas.dataset.text = text;
    return true;
  } catch { return false; }
}

// ---------- dealer settings ----------
export interface DealerConfig { webhook: string; dealerEmail: string; }

export function dealerConfig(search = location.search): DealerConfig {
  const q = new URLSearchParams(search);
  let webhook = (q.get('webhook') || '').trim();
  try { if (new URL(webhook).protocol !== 'https:') webhook = ''; } catch { webhook = ''; }
  let dealerEmail = (q.get('dealer_email') || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dealerEmail)) dealerEmail = '';
  return { webhook, dealerEmail };
}

export const STATUS = {
  sent: 'Sent to dealer',
  email: 'Ready to email dealer',
  local: 'Saved on this device (add ?webhook= or ?dealer_email= to send live)',
  failed: 'Saved on this device, but sending to the dealer failed',
};

export function mailtoHref(email: string, lead: Lead): string {
  const colors = Object.entries(lead.colors);
  const body = [
    `Name: ${lead.name || '-'}`,
    `Contact: ${lead.contact}`,
    `Note: ${lead.note || '-'}`,
    `Car: ${lead.carLabel}`,
    colors.length ? `Custom colours (${colors.length} parts): ${colors.slice(0, 40).map(([k, v]) => `${k} ${v}`).join(', ')}${colors.length > 40 ? ', …' : ''}` : 'Finish: stock',
    `Build link: ${lead.buildUrl}`,
  ].join('\n');
  return `mailto:${email}?subject=${encodeURIComponent('Build: ' + lead.carLabel)}&body=${encodeURIComponent(body)}`;
}

// ---------- storage ----------
function readList<T>(key: string): T[] {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function loadLeads(): Lead[] { return readList<Lead>(LEADS_KEY); }

export function saveLead(lead: Lead) {
  const list = loadLeads();
  list.push(lead);
  try { localStorage.setItem(LEADS_KEY, JSON.stringify(list)); } catch { /* keep going: the send attempt still happens */ }
}

function updateLead(lead: Lead) {
  const list = loadLeads();
  const i = list.findIndex((l) => l.timestamp === lead.timestamp && l.contact === lead.contact);
  if (i >= 0) list[i] = lead;
  try { localStorage.setItem(LEADS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

// saves locally first, then tries the webhook. "Sent to dealer" only after an HTTP 2xx.
export async function submitLead(lead: Lead, cfg: DealerConfig): Promise<{ status: string; kind: 'sent' | 'email' | 'local' | 'failed' }> {
  lead.delivery = 'saved on this device';
  saveLead(lead);
  if (cfg.webhook) {
    try {
      const res = await fetch(cfg.webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name: lead.name, contact: lead.contact, note: lead.note, car: lead.car, colors: lead.colors, buildUrl: lead.buildUrl, timestamp: lead.timestamp, metrics: lead.metrics }),
      });
      if (res.ok) { lead.delivery = 'sent to dealer'; updateLead(lead); return { status: STATUS.sent, kind: 'sent' }; }
      lead.delivery = 'send failed (HTTP ' + res.status + ')';
    } catch { lead.delivery = 'send failed (network)'; }
    updateLead(lead);
    if (cfg.dealerEmail) return { status: STATUS.failed + '. ' + STATUS.email, kind: 'email' };
    return { status: STATUS.failed, kind: 'failed' };
  }
  if (cfg.dealerEmail) { lead.delivery = 'ready to email dealer'; updateLead(lead); return { status: STATUS.email, kind: 'email' }; }
  return { status: STATUS.local, kind: 'local' };
}

// ---------- CSV export ----------
const cell = (v: unknown) => {
  const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function leadsCsv(): string {
  const rows: string[][] = [['timestamp', 'name', 'contact', 'note', 'car', 'colors', 'buildUrl', 'delivery']];
  for (const l of loadLeads()) rows.push([l.timestamp, l.name, l.contact, l.note, l.carLabel || l.car, encodeColors(l.colors || {}), l.buildUrl, l.delivery]);
  for (const a of readList<{ car: string; name: string; question: string; at: string }>(ASKS_KEY)) rows.push([a.at, a.name, '', a.question, a.car, '', '', 'saved on this device (ask form)']);
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
