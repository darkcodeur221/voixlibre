// Prédiction du mot suivant, 100 % hors ligne (portage de NgramPredictor.kt).
// Trigrammes avec repli, amorcés par un corpus télégraphique puis adaptés à l'usage réel.
// Les prédictions surlignent des cases : elles ne réordonnent jamais la grille.

const START = '<s>';
const SEP = '|';
const SEED_WEIGHT = 1;
const USER_WEIGHT = 3;
const BACKOFF_BI = 0.4;
const BACKOFF_UNI = 0.05;
const CONTEXT_FACTOR = 1.8;
const CONTEXT_BONUS = 0.02;

const bump = (map, key, w) => map.set(key, (map.get(key) ?? 0) + w);
const nested = (map, key) => { let m = map.get(key); if (!m) { m = new Map(); map.set(key, m); } return m; };

export class NgramPredictor {
  constructor(seedSentences, user = { uni: {}, bi: {}, tri: {} }) {
    this.uni = new Map();
    this.bi = new Map();
    this.tri = new Map();
    this.user = { uni: { ...user.uni }, bi: { ...user.bi }, tri: { ...user.tri } };
    for (const s of seedSentences) this.#add(s.trim().split(/\s+/), SEED_WEIGHT, false);
    for (const [w, c] of Object.entries(this.user.uni)) bump(this.uni, w, c);
    for (const [k, c] of Object.entries(this.user.bi)) {
      const p = k.split(SEP); if (p.length === 2) bump(nested(this.bi, p[0]), p[1], c);
    }
    for (const [k, c] of Object.entries(this.user.tri)) {
      const p = k.split(SEP); if (p.length === 3) bump(nested(this.tri, p[0] + SEP + p[1]), p[2], c);
    }
  }

  #add(ids, weight, record) {
    const seq = [START, START, ...ids.filter((x) => x && x.trim())];
    for (let i = 2; i < seq.length; i++) {
      const w = seq[i], h1 = seq[i - 1], h2 = seq[i - 2];
      bump(this.uni, w, weight);
      bump(nested(this.bi, h1), w, weight);
      bump(nested(this.tri, h2 + SEP + h1), w, weight);
      if (record) {
        this.user.uni[w] = (this.user.uni[w] ?? 0) + weight;
        const kb = h1 + SEP + w; this.user.bi[kb] = (this.user.bi[kb] ?? 0) + weight;
        const kt = h2 + SEP + h1 + SEP + w; this.user.tri[kt] = (this.user.tri[kt] ?? 0) + weight;
      }
    }
  }

  /** Apprend une phrase effectivement prononcée. */
  learn(ids) { if (ids.length) this.#add(ids, USER_WEIGHT, true); }

  export() { return JSON.parse(JSON.stringify(this.user)); }

  predict(history, boost = new Set(), allowed = () => true, n = 8) {
    const h1 = history.at(-1) ?? START;
    const h2 = history.length >= 2 ? history.at(-2) : START;
    const scores = new Map();
    const addDist = (m, factor) => {
      if (!m) return;
      let total = 0; for (const c of m.values()) total += c;
      for (const [w, c] of m) bump(scores, w, factor * c / total);
    };
    addDist(this.tri.get(h2 + SEP + h1), 1);
    addDist(this.bi.get(h1), BACKOFF_BI);
    let uniTotal = 0; for (const c of this.uni.values()) uniTotal += c;
    uniTotal = Math.max(uniTotal, 1);
    for (const [w, c] of this.uni) bump(scores, w, BACKOFF_UNI * c / uniTotal);
    for (const w of boost) scores.set(w, (scores.get(w) ?? 0) * CONTEXT_FACTOR + CONTEXT_BONUS);
    return [...scores.entries()]
      .filter(([w]) => w !== START && w !== h1 && allowed(w))
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([w]) => w);
  }
}
