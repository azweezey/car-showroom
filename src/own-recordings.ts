// "Use my own recordings": Josh picks audio files from his device for the selected car's six clips.
// Files stay on this device only (IndexedDB in this browser). Nothing is uploaded.
import { CLIPS, type ClipName } from './cars';

export interface OwnClip { carId: string; clip: ClipName; name: string; data: ArrayBuffer; }

const DB = 'car-showroom-own-recordings';
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('clips', { keyPath: ['carId', 'clip'] });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function done<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export async function loadOwn(): Promise<OwnClip[]> {
  try {
    const db = await openDb();
    const all = await done(db.transaction('clips').objectStore('clips').getAll() as IDBRequest<OwnClip[]>);
    db.close();
    return all;
  } catch { return []; }
}
export async function saveOwn(c: OwnClip): Promise<boolean> {
  try {
    const db = await openDb();
    await done(db.transaction('clips', 'readwrite').objectStore('clips').put(c));
    db.close();
    return true;
  } catch { return false; }
}
export async function deleteOwn(carId: string, clips: ClipName[]): Promise<void> {
  try {
    const db = await openDb();
    const store = db.transaction('clips', 'readwrite').objectStore('clips');
    await Promise.all(clips.map((c) => done(store.delete([carId, c]))));
    db.close();
  } catch { /* nothing stored */ }
}

// Guess the clip from a file name, e.g. "bentley-idle.wav" -> idle, "car shut off.mp3" -> shutoff.
export function clipFromName(name: string): ClipName | null {
  const n = name.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  if (/shut[\s_-]*off|engine[\s_-]*off|stop/.test(n)) return 'shutoff';
  for (const c of CLIPS) if (c !== 'shutoff' && new RegExp('(^|[^a-z])' + c + '([^a-z]|$)').test(n)) return c;
  return null;
}
