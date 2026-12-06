// Suivi des progrès, sur l'appareil uniquement.
// On distingue ce que l'enfant fait seul (« e ») de ce que l'adulte modélise (« a ») :
// un journal qui mélange les deux surestime l'autonomie.

const LOG_KEY = 'voixlibre.log';
const MAX_EVENTS = 20000;
const DAY = 86400000;

let log = (() => { try { return JSON.parse(localStorage.getItem(LOG_KEY)) ?? []; } catch { return []; } })();
let timer = 0;
function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (log.length > MAX_EVENTS) log = log.slice(-MAX_EVENTS);
    try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch { log = log.slice(-Math.floor(log.length / 2)); }
  }, 500);
}

/** Un mot choisi. src : 'e' (enfant) ou 'a' (adulte qui modélise). */
export function logWord(word, src, via) {
  log.push({ t: Date.now(), k: 'w', id: word.id, label: word.label, cls: word.cls, src, via });
  persist();
}
/** Un message prononcé. */
export function logMessage(words, src) {
  log.push({ t: Date.now(), k: 'm', n: words.length, src });
  persist();
}
export function clearLog() { log = []; localStorage.removeItem(LOG_KEY); }

const REQUEST = new Set(['vouloir', 'encore', 'donner', 'aider', 'prendre', 'stp', 'ph_encore_une_fois', 'u_aide', 'u_casque', 'u_calin', 'u_faim', 'u_soif', 'u_toilettes']);
const REFUSE = new Set(['non', 'pas', 'arrêter', 'fini', 'u_stop', 'u_pas_toucher', 'ph_arrete', 'ph_pas_accord', 'ph_laisse', 'ph_nul']);
const REGULATE = (id) => id.startsWith('u_');

/** Fonction de communication d'un mot (approximation à partir du vocabulaire). */
export function functionOf(e) {
  if (REGULATE(e.id) && !REQUEST.has(e.id) && !REFUSE.has(e.id)) return 'Besoin / émotion';
  if (REFUSE.has(e.id)) return 'Refuser / arrêter';
  if (REQUEST.has(e.id)) return 'Demander';
  if (e.cls === 'QUESTION') return 'Questionner';
  if (e.cls === 'SOCIAL') return 'Social';
  return 'Nommer / commenter';
}

const dayKey = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function stats(now = Date.now()) {
  const today = dayKey(now);
  const days = Array.from({ length: 14 }, (_, i) => today - (13 - i) * DAY);
  const words = log.filter((e) => e.k === 'w');
  const msgs = log.filter((e) => e.k === 'm');
  const inRange = (e, from, to) => e.t >= from && e.t < to;
  const week = (from) => {
    const to = from + 7 * DAY;
    const child = words.filter((e) => e.src === 'e' && inRange(e, from, to));
    const childMsgs = msgs.filter((m) => m.src === 'e' && inRange(m, from, to));
    return {
      words: child.length,
      distinct: new Set(child.map((e) => e.id)).size,
      messages: childMsgs.length,
      multi: childMsgs.filter((m) => m.n >= 2).length,
      modeled: words.filter((e) => e.src === 'a' && inRange(e, from, to)).length,
    };
  };
  const thisWeek = week(today - 6 * DAY);
  const lastWeek = week(today - 13 * DAY);

  const perDay = days.map((d) => ({
    day: d,
    child: words.filter((e) => e.src === 'e' && inRange(e, d, d + DAY)).length,
    modeled: words.filter((e) => e.src === 'a' && inRange(e, d, d + DAY)).length,
  }));

  const recentChild = words.filter((e) => e.src === 'e' && e.t >= today - 6 * DAY);
  const counts = new Map();
  for (const e of recentChild) counts.set(e.id, { label: e.label, n: (counts.get(e.id)?.n ?? 0) + 1 });
  const top = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 12);

  const functions = new Map();
  for (const e of recentChild) { const f = functionOf(e); functions.set(f, (functions.get(f) ?? 0) + 1); }

  const before = new Set(words.filter((e) => e.src === 'e' && e.t < today - 6 * DAY).map((e) => e.id));
  const newWords = [...new Map(recentChild.filter((e) => !before.has(e.id)).map((e) => [e.id, e.label])).values()];

  return { thisWeek, lastWeek, perDay, top, functions: [...functions.entries()].sort((a, b) => b[1] - a[1]), newWords, total: log.length };
}

/** Export pour l'orthophoniste (CSV ouvrable dans un tableur). */
export function exportCSV() {
  const rows = [['date', 'heure', 'type', 'source', 'mot', 'classe', 'fonction', 'acces', 'nb_mots_message']];
  for (const e of log) {
    const d = new Date(e.t);
    rows.push([
      d.toLocaleDateString('fr-FR'), d.toLocaleTimeString('fr-FR'), e.k === 'w' ? 'mot' : 'message',
      e.src === 'a' ? 'adulte (modèle)' : 'enfant', e.label ?? '', e.cls ?? '', e.k === 'w' ? functionOf(e) : '', e.via ?? '', e.n ?? '',
    ]);
  }
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
}
