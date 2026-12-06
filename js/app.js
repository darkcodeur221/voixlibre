// VoixLibre — version web installable (iPad, iPhone, ordinateur).
// Même vocabulaire, grammaire et prédiction que l'app Android.
import { DATA } from './data.js';
import { buildSentence } from './grammar.js';
import { NgramPredictor } from './predictor.js';
import { computeContext, PLACE_KINDS } from './context.js';
import { HeadTracker, HeadPointer } from './head.js';
import { logWord, logMessage, stats, exportCSV, clearLog } from './progress.js';

const HOME = 'accueil';
const COLS = 8;
const GRID_ROW = 10;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------- État persistant
const DEFAULTS = {
  speechRate: 1, pitch: 1, voiceURI: '', speakOnTap: true,
  grammarAssist: true, highlightPredictions: true, suggestionBar: true, autoReturnHome: true, arasaac: true,
  aiEnabled: false, aiModel: 'claude-opus-5-5', aiPredict: true,
  contextTime: true, contextLocation: false,
  accessMode: 'TOUCH', scanAuto: true, scanIntervalMs: 1500, holdMs: 0, debounceMs: 300,
  dwellMs: 1200, headGain: 1, headInvertX: false, blinkSelect: false, keepScreenOn: true,
};
const STORE = 'voixlibre.state';
const KEY_STORE = 'voixlibre.apiKey'; // la clé API reste sur l'appareil, hors de l'état
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } })();
const store = {
  settings: { ...DEFAULTS, ...saved.settings },
  hidden: new Set(saved.hidden ?? []),
  custom: saved.custom ?? {}, // « page:case » → mot
  places: saved.places ?? [],
  arasaacIds: saved.arasaacIds ?? {},
  activity: saved.activity ?? null, // page « juste à temps » préparée par l'IA
  childAge: saved.childAge ?? 11,
};
let apiKey = localStorage.getItem(KEY_STORE) ?? '';
const predictor = new NgramPredictor(DATA.corpus, saved.ngram);
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({
        settings: store.settings, hidden: [...store.hidden], custom: store.custom, places: store.places,
        arasaacIds: store.arasaacIds, ngram: predictor.export(), activity: store.activity, childAge: store.childAge,
      }));
    } catch { notice('Mémoire pleine : supprimez quelques photos de mots ajoutés.'); }
  }, 400);
}
const S = () => store.settings;

// ---------------------------------------------------------------- Vocabulaire
const BASE_WORDS = {};
const PAGE_OF = {};
const FOLDER_OF_PAGE = {};
for (const page of Object.values(DATA.pages)) {
  for (const w of page.slots) {
    if (!w) continue;
    BASE_WORDS[w.id] ??= w;
    PAGE_OF[w.id] ??= page.id;
    if (w.link) FOLDER_OF_PAGE[w.link] ??= w.id;
  }
}
const ACTIVITY = 'activite';
const activityWords = () => store.activity?.words ?? [];
const word = (id) => BASE_WORDS[id] ?? Object.values(store.custom).find((w) => w.id === id) ?? activityWords().find((w) => w.id === id);
const pageOf = (id) => PAGE_OF[id] ?? Object.entries(store.custom).find(([, w]) => w.id === id)?.[0].split(':')[0]
  ?? (activityWords().some((w) => w.id === id) ? ACTIVITY : undefined);
function pageSlots(id) {
  if (id === ACTIVITY) { const w = activityWords(); return Array.from({ length: 48 }, (_, i) => w[i] ?? null); }
  return (DATA.pages[id] ?? DATA.pages[HOME]).slots.map((w, i) => w ?? store.custom[`${id}:${i}`] ?? null);
}
const allWords = () => [...Object.values(BASE_WORDS), ...Object.values(store.custom), ...activityWords()];

function isVisible(id) {
  if (store.hidden.has(id)) return false;
  let page = pageOf(id);
  for (let guard = 0; page && page !== HOME && guard < 5; guard++) {
    const folder = FOLDER_OF_PAGE[page];
    if (!folder) return true;
    if (store.hidden.has(folder)) return false;
    page = pageOf(folder);
  }
  return true;
}
const isPredictable = (id) => { const w = word(id); return !!w && !w.link && isVisible(id); };

// ---------------------------------------------------------------- État de l'écran
const ui = {
  pageId: HOME, message: [], sentence: '', aiSentence: null, aiBusy: false,
  predictions: [], highlights: new Map(), context: computeContext({ now: new Date(), places: [], useTime: S().contextTime }),
  editMode: false, position: null, pendingPlace: null, lastSelect: 0,
  modelMode: false, modelTimer: 0,
};

// ---------------------------------------------------------------- Pictogrammes ARASAAC
const inFlight = new Set();
let lookups = 0;
const queue = [];
function pictoHTML(w) {
  if (w.photo) return `<span class="picto photo" data-picto="${esc(w.id)}"><img src="${w.photo}" alt=""></span>`;
  const id = store.arasaacIds[w.id];
  // L'emoji s'affiche pendant le chargement (et hors ligne) ; l'image le remplace une fois chargée.
  const img = S().arasaac && id > 0
    ? `<img src="https://static.arasaac.org/pictograms/${id}/${id}_300.png" alt="" onload="this.previousElementSibling?.remove()" onerror="this.remove()">` : '';
  return `<span class="picto" data-picto="${esc(w.id)}"><span class="emoji">${esc(w.emoji || '⭐')}</span>${img}</span>`;
}
function ensurePicto(w) {
  if (!S().arasaac || w.photo) return;
  const fixed = w.picto?.startsWith('#') ? Number(w.picto.slice(1)) : NaN;
  if (fixed > 0) { if (store.arasaacIds[w.id] !== fixed) { store.arasaacIds[w.id] = fixed; refreshPicto(w); } return; }
  if (w.id in store.arasaacIds || inFlight.has(w.id)) return;
  inFlight.add(w.id); queue.push(w); pump();
}
function pump() {
  while (lookups < 4 && queue.length) {
    const w = queue.shift(); lookups++;
    fetch(`https://api.arasaac.org/v1/pictograms/fr/bestsearch/${encodeURIComponent((w.picto ?? w.label).toLowerCase())}`)
      .then((r) => (r.ok ? r.json() : r.status === 404 ? [] : Promise.reject(r.status)))
      .then((list) => { store.arasaacIds[w.id] = list[0]?._id ?? -1; save(); refreshPicto(w); })
      .catch(() => {}) // hors ligne : on réessaiera plus tard
      .finally(() => { lookups--; inFlight.delete(w.id); pump(); });
  }
}
function refreshPicto(w) {
  document.querySelectorAll(`[data-picto="${CSS.escape(w.id)}"]`).forEach((el) => { el.outerHTML = pictoHTML(w); });
}

// ---------------------------------------------------------------- Voix
let voices = [];
function loadVoices() { voices = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('fr')); }
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function speak(text) {
  if (!text || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR'; u.rate = S().speechRate; u.pitch = S().pitch;
  const v = voices.find((x) => x.voiceURI === S().voiceURI) ?? voices.find((x) => x.lang === 'fr-FR' && x.localService) ?? voices[0];
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

// ---------------------------------------------------------------- Rendu
function render() {
  document.body.classList.toggle('edit', ui.editMode);
  renderGrid(); renderMessage(); renderSuggestions(); renderBar();
}

function renderGrid() {
  const slots = pageSlots(ui.pageId);
  $('#grid').innerHTML = slots.map((w, i) => {
    const r = Math.floor(i / COLS), c = i % COLS;
    const scan = `data-scan-row="${GRID_ROW + r}" data-scan-order="${c}"`;
    if (!w) return ui.editMode ? `<div class="cell empty" data-target data-action="cell:${i}" ${scan}></div>` : '<div class="cell empty"></div>';
    const hidden = !isVisible(w.id);
    if (hidden && !ui.editMode) return '<div class="cell empty"></div>';
    return `<div class="cell c-${w.cls}${w.link ? ' folder' : ''}${hidden ? ' hidden-word' : ''}" data-word="${esc(w.id)}"
      data-target data-action="cell:${i}" ${scan} role="button" aria-label="${esc(w.speak ?? w.label)}">
      ${pictoHTML(w)}<span class="label">${esc(w.label)}</span></div>`;
  }).join('');
  slots.forEach((w) => w && ensurePicto(w));
  applyHighlights();
  requestAnimationFrame(fitLabels);
}

/** Le mot rétrécit pour tenir dans sa case au lieu d'être coupé. */
function fitLabels() {
  document.querySelectorAll('#grid .label').forEach((el) => {
    let size = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    size = Math.min(18, Math.max(12, el.parentElement.clientHeight / 5));
    el.style.fontSize = size + 'px';
    while ((el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && size > 8) {
      size -= 0.5; el.style.fontSize = size + 'px';
    }
  });
}

function applyHighlights() {
  document.querySelectorAll('#grid .cell[data-word]').forEach((el) => {
    const rank = S().highlightPredictions ? ui.highlights.get(el.dataset.word) : undefined;
    el.classList.toggle('pred', rank !== undefined);
    el.classList.toggle('top', rank !== undefined && rank < 3);
  });
}

function renderMessage() {
  $('#chips').innerHTML = ui.message.map((w) => `<span class="chip c-${w.cls}">${pictoHTML(w)}${esc(w.label)}</span>`).join('');
  $('#chips').scrollLeft = 1e6;
  const el = $('#sentence');
  el.className = ui.aiSentence ? 'ai' : ui.message.length ? '' : 'placeholder';
  el.textContent = ui.aiSentence ? `✨ ${ui.aiSentence}` : ui.message.length ? ui.sentence : 'Touchez des mots pour construire votre message…';
}

function renderSuggestions() {
  const box = $('#suggest');
  box.hidden = !S().suggestionBar;
  const shown = ui.predictions.slice(0, 8).map(word).filter(Boolean);
  box.innerHTML = '<span class="bulb">💡</span>' + shown.map((w, i) =>
    `<div class="sug c-${w.cls}" data-target data-action="sug:${esc(w.id)}" data-scan-row="1" data-scan-order="${i}">${pictoHTML(w)}<span class="label">${esc(w.label)}</span></div>`,
  ).join('') + '<div class="sug empty"></div>'.repeat(Math.max(0, 8 - shown.length));
  shown.forEach(ensurePicto);
}

function renderBar() {
  $('#ctx').textContent = ui.context.emojis;
  $('#ctx').title = ui.context.label;
  $('#edit-done').hidden = !ui.editMode;
  $('#ai-btn').hidden = !S().aiEnabled;
  $('#ai-btn').lastChild.textContent = ui.aiBusy ? '…' : 'Reformuler';
  $('#head-status').hidden = S().accessMode !== 'HEAD';
  $('#scan-overlay').hidden = S().accessMode !== 'SCAN';
  const act = $('#activity-btn');
  act.hidden = !store.activity;
  if (store.activity) act.textContent = `⭐ ${store.activity.title}`;
  $('#model-btn').classList.toggle('on', ui.modelMode);
  $('#model-banner').hidden = !ui.modelMode;
  document.body.classList.toggle('model', ui.modelMode);
}

/** Mode modèle : l'adulte montre les mots en parlant (modelage). Se coupe seul après 2 min sans touche. */
function setModelMode(on) {
  ui.modelMode = on;
  clearTimeout(ui.modelTimer);
  if (on) ui.modelTimer = setTimeout(() => setModelMode(false), 120000);
  renderBar();
}

// ---------------------------------------------------------------- Actions
function notice(text) {
  if (!text) return;
  $('#notice-text').textContent = text; $('#notice').hidden = false;
  clearTimeout(notice.t); notice.t = setTimeout(() => { $('#notice').hidden = true; }, 5000);
}

function runAction(action) {
  if (!action) return;
  if (action.startsWith('cell:')) return onCell(Number(action.slice(5)));
  if (action.startsWith('sug:')) { const w = word(action.slice(4)); if (w && debounced()) select(w); return; }
  switch (action) {
    case 'home': ui.pageId = HOME; renderGrid(); break;
    case 'speak': speakMessage(); break;
    case 'back': ui.message.pop(); ui.aiSentence = null; onMessageChanged(); break;
    case 'clear': ui.message = []; ui.aiSentence = null; speechSynthesis?.cancel(); onMessageChanged(); break;
    case 'ai': reformulate(); break;
    case 'urgence': ui.pageId = 'urgence'; renderGrid(); break;
    case 'activity': if (store.activity) { ui.pageId = ACTIVITY; renderGrid(); } break;
  }
}

function debounced() {
  const now = performance.now();
  if (now - ui.lastSelect < S().debounceMs) return false;
  ui.lastSelect = now; return true;
}

function onCell(i) {
  if (!debounced()) return;
  const w = pageSlots(ui.pageId)[i];
  if (ui.editMode) {
    if (!w) return openAddWord(ui.pageId, i);
    store.hidden.has(w.id) ? store.hidden.delete(w.id) : store.hidden.add(w.id);
    save(); renderGrid(); refreshPredictions();
    return;
  }
  if (w && isVisible(w.id)) select(w);
}

function select(w) {
  if (w.link) { ui.pageId = w.link; renderGrid(); return; }
  ui.message.push(w);
  ui.aiSentence = null;
  logWord(w, ui.modelMode ? 'a' : 'e', S().accessMode.toLowerCase());
  if (ui.modelMode) setModelMode(true); // prolonge le mode modèle
  // Un message d'urgence est toujours dit immédiatement.
  if (S().speakOnTap || w.id.startsWith('u_')) speak(w.speak ?? w.label);
  if (S().autoReturnHome && ui.pageId !== HOME) { ui.pageId = HOME; renderGrid(); }
  onMessageChanged();
}

function speakMessage() {
  const text = ui.aiSentence ?? ui.sentence;
  if (!text) return;
  speak(text);
  logMessage(ui.message, ui.modelMode ? 'a' : 'e');
  // Apprentissage adaptatif : uniquement à partir des messages de l'enfant, pas des modèles de l'adulte.
  if (!ui.modelMode) predictor.learn(ui.message.filter((w) => !w.link).map((w) => w.id));
  save();
}

function onMessageChanged() {
  ui.sentence = S().grammarAssist ? buildSentence(ui.message) : ui.message.map((w) => w.speak ?? w.label).join(' ');
  renderMessage();
  refreshPredictions();
}

// ---------------------------------------------------------------- Prédiction
let predictTimer = 0;
function refreshPredictions() {
  const local = predictor.predict(ui.message.map((w) => w.id), ui.context.boosted, isPredictable, 8);
  setPredictions(local);
  clearTimeout(predictTimer);
  if (S().aiEnabled && S().aiPredict && apiKey) {
    const snapshot = [...ui.message];
    predictTimer = setTimeout(async () => {
      try {
        const { predictNext } = await import('./ai.js');
        const ids = await predictNext({
          apiKey, model: S().aiModel, message: snapshot, contextLabel: ui.context.label,
          candidates: allWords().filter((w) => isPredictable(w.id)),
        });
        if (ids.length && snapshot.length === ui.message.length) setPredictions([...new Set([...ids, ...local])].slice(0, 8));
      } catch (e) { notice(e.message); }
    }, 600);
  }
}

function setPredictions(ids) {
  ui.predictions = ids;
  const map = new Map();
  const mark = (id, rank) => { if (!map.has(id) || map.get(id) > rank) map.set(id, rank); };
  ids.forEach((id, rank) => {
    mark(id, rank);
    // On guide vers le mot en surlignant aussi le dossier qui y mène, sans rien déplacer.
    let page = pageOf(id);
    for (let guard = 0; page && page !== HOME && guard < 5; guard++) {
      const folder = FOLDER_OF_PAGE[page]; if (!folder) break;
      mark(folder, rank); page = pageOf(folder);
    }
  });
  ui.highlights = map;
  applyHighlights(); renderSuggestions();
}

async function reformulate() {
  if (!ui.message.length || ui.aiBusy) return;
  if (!S().aiEnabled || !apiKey) return notice("Activez l'IA et ajoutez une clé API dans les réglages.");
  ui.aiBusy = true; renderBar();
  const snapshot = [...ui.message];
  try {
    const { reformulate } = await import('./ai.js');
    const text = await reformulate({ apiKey, model: S().aiModel, message: snapshot, offline: ui.sentence, contextLabel: ui.context.label });
    if (snapshot.length === ui.message.length) { ui.aiSentence = text; renderMessage(); }
  } catch (e) { notice(e.message); }
  ui.aiBusy = false; renderBar();
}

// ---------------------------------------------------------------- Contexte (heure, lieu)
let watchId = null;
function refreshContext() {
  const before = ui.context.label;
  ui.context = computeContext({
    now: new Date(), position: S().contextLocation ? ui.position : null, places: store.places,
    useTime: S().contextTime, useLocation: S().contextLocation,
  });
  renderBar();
  if (before !== ui.context.label) refreshPredictions();
}
function startLocation() {
  if (watchId != null || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition((p) => {
    ui.position = { lat: p.coords.latitude, lon: p.coords.longitude };
    if (ui.pendingPlace) {
      const { name, kind } = ui.pendingPlace; ui.pendingPlace = null;
      savePlace(name, kind); notice(`Lieu « ${name || PLACE_KINDS[kind].label} » enregistré.`);
      if (!$('#settings').hidden) renderSettings();
    }
    refreshContext();
  }, (err) => {
    if (err.code === err.PERMISSION_DENIED) notice('Localisation refusée : seul le contexte horaire est utilisé.');
  }, { enableHighAccuracy: false, maximumAge: 60000, timeout: 60000 });
}
function stopLocation() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; }
function savePlace(name, kind) {
  store.places.push({ name: name || PLACE_KINDS[kind].label, kind, lat: ui.position.lat, lon: ui.position.lon, radiusM: 150 });
  save(); refreshContext();
}
setInterval(refreshContext, 5 * 60 * 1000);

// ---------------------------------------------------------------- Défilement (contacteurs)
const scan = { phase: 'ROWS', row: null, key: null, itemIndex: -1, loops: 0, timer: 0 };
function scanRows() {
  const els = [...document.querySelectorAll('#app [data-target][data-scan-row]')]
    .filter((el) => el.offsetParent !== null && !el.closest('[hidden]'));
  const rows = new Map();
  for (const el of els) {
    const r = Number(el.dataset.scanRow);
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push(el);
  }
  return [...rows.entries()].sort((a, b) => a[0] - b[0])
    .map(([r, list]) => ({ r, items: list.sort((a, b) => a.dataset.scanOrder - b.dataset.scanOrder) }));
}
function scanPaint() {
  document.querySelectorAll('.scan-on').forEach((el) => el.classList.remove('scan-on'));
  if (scan.phase === 'ROWS' && scan.row != null) {
    scanRows().find((x) => x.r === scan.row)?.items.forEach((el) => el.classList.add('scan-on'));
  } else if (scan.phase === 'ITEMS') {
    scanRows().find((x) => x.r === scan.row)?.items[scan.itemIndex]?.classList.add('scan-on');
  }
}
function scanReset() { Object.assign(scan, { phase: 'ROWS', row: null, itemIndex: -1, loops: 0 }); scanPaint(); }
function scanNext() {
  const rows = scanRows(); if (!rows.length) return;
  if (scan.phase === 'ROWS') {
    const i = rows.findIndex((x) => x.r === scan.row);
    scan.row = rows[(i + 1) % rows.length].r;
  } else {
    const items = rows.find((x) => x.r === scan.row)?.items;
    if (!items?.length) return scanReset();
    scan.itemIndex++;
    if (scan.itemIndex >= items.length) {
      scan.itemIndex = 0;
      if (++scan.loops >= 2) { const r = scan.row; scanReset(); scan.row = r; } // retour aux lignes après 2 tours
    }
  }
  scanPaint();
}
function scanSelect() {
  if (scan.phase === 'ROWS') {
    if (scan.row == null) { scanNext(); restartScanTimer(); return; }
    const items = scanRows().find((x) => x.r === scan.row)?.items ?? [];
    if (items.length === 1) { const el = items[0]; scanReset(); el.dispatchEvent(new CustomEvent('vl-select', { bubbles: true })); }
    else if (items.length) { Object.assign(scan, { phase: 'ITEMS', itemIndex: 0, loops: 0 }); scanPaint(); }
  } else {
    const el = scanRows().find((x) => x.r === scan.row)?.items[scan.itemIndex];
    scanReset();
    el?.dispatchEvent(new CustomEvent('vl-select', { bubbles: true }));
  }
  restartScanTimer();
}
function restartScanTimer() {
  clearInterval(scan.timer);
  if (S().accessMode === 'SCAN' && S().scanAuto) scan.timer = setInterval(scanNext, Math.max(400, S().scanIntervalMs));
}
const SELECT_KEYS = new Set(['Enter', 'NumpadEnter', 'F2']);
const NEXT_KEYS = new Set([' ', 'Spacebar', 'Tab', 'ArrowRight', 'ArrowDown', 'F1']);
document.addEventListener('keydown', (e) => {
  if (S().accessMode !== 'SCAN' || !$('#settings').hidden || $('#add-word').open) return;
  const isSel = SELECT_KEYS.has(e.key), isNext = NEXT_KEYS.has(e.key);
  if (!isSel && !isNext) return;
  e.preventDefault();
  if (e.repeat) return;
  if (S().scanAuto || isSel) scanSelect(); else { scanNext(); restartScanTimer(); }
});
$('#scan-overlay').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (S().scanAuto) return scanSelect();
  // Pas à pas à l'écran : toucher = suivant, double toucher = choisir.
  const now = performance.now();
  if (now - (scan.lastTap ?? 0) < 350) { scan.lastTap = 0; clearTimeout(scan.tapTimer); scanSelect(); }
  else { scan.lastTap = now; scan.tapTimer = setTimeout(() => { scanNext(); }, 360); }
});

// ---------------------------------------------------------------- Pointage par la tête
let tracker = null;
const pointerEl = $('#head-pointer');
const headPointer = new HeadPointer((p, progress) => {
  pointerEl.hidden = !p;
  if (p) { pointerEl.style.transform = `translate(${p.x}px, ${p.y}px)`; pointerEl.style.setProperty('--p', progress); }
  $('#head-dot').textContent = headPointer.faceVisible ? '🟢' : '🔴';
});
async function applyAccessMode() {
  scanReset(); restartScanTimer();
  if (S().accessMode === 'HEAD') {
    if (!tracker) {
      tracker = new HeadTracker((pose) => headPointer.update(pose, S()));
      try { await tracker.start(); } catch (e) {
        tracker = null; pointerEl.hidden = true;
        notice(e?.name === 'NotAllowedError' ? 'Caméra refusée : autorisez-la dans Réglages iPad > Safari > Appareil photo.' : 'Pointage tête indisponible sur cet appareil.');
      }
    }
  } else if (tracker) { tracker.stop(); tracker = null; pointerEl.hidden = true; }
  renderBar();
}
$('#recenter').addEventListener('click', () => headPointer.recalibrate());

// ---------------------------------------------------------------- Toucher
let press = null;
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('#app [data-action]');
  if (!el) return;
  press = { el, t: performance.now() };
});
document.addEventListener('pointerup', (e) => {
  if (!press) return;
  const el = e.target.closest('#app [data-action]');
  const p = press; press = null;
  if (el !== p.el) return;
  if (S().accessMode === 'TOUCH' && performance.now() - p.t < S().holdMs) return; // maintien requis
  runAction(el.dataset.action);
});
document.addEventListener('pointercancel', () => { press = null; });
document.addEventListener('vl-select', (e) => runAction(e.target.closest('[data-action]')?.dataset.action));
$('#notice-ok').addEventListener('click', () => { $('#notice').hidden = true; });
$('#edit-done').addEventListener('click', () => { ui.editMode = false; render(); });
$('#open-settings').addEventListener('click', openSettings);
$('#model-btn').addEventListener('click', () => setModelMode(!ui.modelMode));
$('#close-progress').addEventListener('click', () => { $('#progress').hidden = true; });
$('#close-settings').addEventListener('click', closeSettings);

// ---------------------------------------------------------------- Ajout de mot (mode édition)
const CLASSES = { NOUN: 'Nom', VERB: 'Verbe', DESCRIPTOR: 'Descripteur', PRONOUN: 'Pronom', SOCIAL: 'Social', MISC: 'Petit mot' };
let addTarget = null;
let addClass = 'NOUN';
function openAddWord(page, slot) {
  addTarget = `${page}:${slot}`; addClass = 'NOUN';
  const form = $('#add-word form'); form.reset();
  paintClasses();
  $('#add-word').showModal();
}
function paintClasses() {
  $('#add-word-classes').innerHTML = Object.entries(CLASSES)
    .map(([k, v]) => `<button type="button" data-cls="${k}" class="${k === addClass ? 'on' : ''}">${v}</button>`).join('');
}
$('#add-word-classes').addEventListener('click', (e) => { const b = e.target.closest('[data-cls]'); if (b) { addClass = b.dataset.cls; paintClasses(); } });
$('#add-word').addEventListener('close', async () => {
  if ($('#add-word').returnValue !== 'ok' || !addTarget) return;
  const f = $('#add-word form');
  const label = f.label.value.trim();
  if (!label) return;
  const target = addTarget; addTarget = null;
  const w = { id: `perso_${Date.now()}`, label, cls: addClass, emoji: f.emoji.value.trim() || '⭐',
    person: addClass === 'NOUN' && label[0] === label[0].toUpperCase() && label[0] !== label[0].toLowerCase() };
  if (f.speak.value.trim()) w.speak = f.speak.value.trim();
  const file = f.photo.files?.[0];
  if (file) { try { w.photo = await shrinkPhoto(file); } catch { notice('Photo illisible : le mot est ajouté sans photo.'); } }
  store.custom[target] = w;
  save(); renderGrid();
});

/** Réduit une photo à 256 px pour tenir dans la mémoire de l'appareil. */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = 256 / Math.max(img.width, img.height, 1);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * Math.min(1, k)); c.height = Math.round(img.height * Math.min(1, k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------------------------------------------------------------- Réglages
function openSettings() { scanReset(); clearInterval(scan.timer); renderSettings(); $('#settings').hidden = false; }
function closeSettings() { $('#settings').hidden = true; restartScanTimer(); render(); }

function setSetting(key, value) {
  const before = { ...S() };
  store.settings[key] = value; save();
  if (key === 'contextLocation') value ? startLocation() : stopLocation();
  if (key === 'accessMode' || key === 'scanAuto' || key === 'scanIntervalMs') applyAccessMode();
  if (key === 'keepScreenOn') keepAwake();
  if (key === 'arasaac' || key === 'grammarAssist' || key === 'suggestionBar' || key === 'highlightPredictions') onMessageChanged();
  if (key === 'contextTime' || key === 'contextLocation') refreshContext();
  if (['accessMode', 'contextLocation', 'aiEnabled'].includes(key) && before[key] !== value) renderSettings();
}

function renderSettings() {
  const s = S();
  const sw = (key, label) => `<label class="row"><span class="grow">${label}</span><span class="switch"><input type="checkbox" data-key="${key}" ${s[key] ? 'checked' : ''}><span></span></span></label>`;
  const range = (key, label, min, max, step, fmt) => `<div class="row" style="flex-direction:column;align-items:stretch;gap:2px">
      <span>${label} : <b data-out="${key}">${fmt(s[key])}</b></span>
      <input type="range" data-key="${key}" data-fmt="${fmt === sec ? 'sec' : 'num'}" min="${min}" max="${max}" step="${step}" value="${s[key]}"></div>`;
  const chips = (key, options) => `<div class="chips">${options.map(([v, l]) =>
    `<button type="button" data-chip="${key}" data-value="${v}" class="${s[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const customs = Object.entries(store.custom).map(([k, w]) =>
    `<div class="list-item"><span>${esc(w.emoji)} ${esc(w.label)} (${CLASSES[w.cls] ?? w.cls})</span><button class="btn outline" data-del-word="${esc(k)}">Supprimer</button></div>`).join('');
  const places = store.places.map((p, i) =>
    `<div class="list-item"><span>${PLACE_KINDS[p.kind].emoji} ${esc(p.name)} (rayon ${p.radiusM} m)</span><button class="btn outline" data-del-place="${i}">Supprimer</button></div>`).join('');

  $('#settings-body').innerHTML = `
    <h2>Guide de l'aidant</h2>
    <p class="defi">🎯 <b>Défi du jour :</b> ${esc(dailyChallenge())}</p>
    <details><summary>Les 7 gestes qui font progresser (issus de la recherche)</summary>${GUIDE_HTML}</details>
    <div class="row"><button class="btn" id="open-progress">📈 Voir les progrès</button>
      <label class="row" style="gap:6px">Âge de l'enfant <input id="child-age" type="number" min="3" max="25" value="${store.childAge}" style="width:80px"></label></div>

    <h2>Voix</h2>
    ${range('speechRate', 'Vitesse de la voix', 0.5, 2, 0.05, num)}
    ${range('pitch', 'Hauteur de la voix', 0.5, 2, 0.05, num)}
    <div class="row"><select data-key="voiceURI"><option value="">Voix française par défaut</option>${voices.map((v) =>
      `<option value="${esc(v.voiceURI)}" ${v.voiceURI === s.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select>
      <button class="btn outline" id="test-voice">Tester</button></div>
    <p class="hint">Plus de voix françaises (dont les voix « améliorées ») : Réglages iPad > Accessibilité > Contenu énoncé > Voix > Français.</p>
    ${sw('speakOnTap', 'Prononcer chaque mot touché')}

    <h2>Langage</h2>
    ${sw('grammarAssist', 'Assistance grammaticale (« je vouloir eau » → « Je veux de l\'eau »)')}
    ${sw('highlightPredictions', 'Surligner les mots prédits à leur place (la grille ne bouge jamais)')}
    ${sw('suggestionBar', 'Barre de suggestions')}
    ${sw('autoReturnHome', 'Retour automatique à l\'accueil après un mot')}
    ${sw('arasaac', 'Pictogrammes ARASAAC (Internet, mis en cache)')}

    <h2>Vocabulaire</h2>
    <p class="hint">Vocabulaire progressif : masquez les mots pas encore travaillés. Leur case reste vide et aucun autre mot ne se déplace.
      En mode édition, touchez un mot pour le masquer ou l'afficher, et une case vide pour y ajouter un mot.</p>
    <div class="row"><button class="btn" id="edit-mode">Passer en mode édition</button></div>
    ${customs}

    <h2>Intelligence artificielle (Claude) — optionnelle</h2>
    <p class="hint">Activée, elle envoie les mots du message en cours et le contexte (moment, lieu) à l'API d'Anthropic,
      pour prédire les mots suivants et reformuler le message. Sans IA, tout fonctionne hors ligne.</p>
    ${sw('aiEnabled', 'Activer l\'IA')}
    ${s.aiEnabled ? `
      <div class="row"><input type="password" id="api-key" placeholder="Clé API Anthropic" value="${esc(apiKey)}" autocomplete="off">
        <button class="btn" id="save-key">Enregistrer</button></div>
      ${chips('aiModel', [['claude-opus-5-5', 'Opus 5.5 (par défaut)'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-haiku-5-5', 'Haiku 5.5 (le plus rapide)']])}
      ${sw('aiPredict', 'Prédiction des mots par l\'IA')}
      <h3>Préparer une activité (vocabulaire « juste à temps »)</h3>
      <p class="hint">Décrivez une activité à venir : l'IA prépare une page de mots utiles, accessible par le bouton ⭐ en haut de l'écran.</p>
      <div class="row"><input id="activity-text" placeholder="ex. anniversaire chez mamie, piscine, faire un gâteau" autocomplete="off">
        <button class="btn" id="make-activity">Préparer</button></div>
      ${store.activity ? `<div class="list-item"><span>⭐ Page actuelle : ${esc(store.activity.title)} (${store.activity.words.length} mots)</span><button class="btn outline" id="del-activity">Supprimer</button></div>` : ''}` : ''}

    <h2>Contexte</h2>
    ${sw('contextTime', 'Vocabulaire selon le moment de la journée')}
    ${sw('contextLocation', 'Vocabulaire selon le lieu (la position reste sur l\'appareil)')}
    ${s.contextLocation ? `
      <p class="hint">Contexte actuel : ${esc(ui.context.label || 'aucun')}</p>
      ${places}
      ${chips('placeKind', Object.entries(PLACE_KINDS).map(([k, v]) => [k, `${v.emoji} ${v.label}`]))}
      <div class="row"><input id="place-name" placeholder="Nom du lieu (facultatif)">
        <button class="btn" id="save-place" ${ui.pendingPlace ? 'disabled' : ''}>${ui.pendingPlace ? 'Recherche de la position…' : 'Enregistrer ma position actuelle'}</button></div>` : ''}

    <h2>Accès</h2>
    ${chips('accessMode', [['TOUCH', 'Toucher'], ['SCAN', 'Défilement (contacteur)'], ['HEAD', 'Pointage tête (caméra)']])}
    ${s.accessMode === 'TOUCH' ? range('holdMs', 'Maintien requis pour valider (évite les appuis involontaires)', 0, 1500, 50, sec) : ''}
    ${s.accessMode === 'SCAN' ? `
      ${sw('scanAuto', 'Défilement automatique (1 contacteur). Désactivé : pas à pas (Espace = suivant, Entrée = choisir ; à l\'écran : toucher = suivant, double toucher = choisir)')}
      ${range('scanIntervalMs', 'Vitesse du défilement', 500, 5000, 50, sec)}
      <p class="hint">Les contacteurs Bluetooth en mode clavier envoient Espace, Entrée, F1/F2… Vous pouvez aussi toucher n'importe où sur l'écran.
        (Le « Contrôle de sélection » d'iPadOS reste utilisable en parallèle.)</p>` : ''}
    ${s.accessMode === 'HEAD' ? `
      ${range('dwellMs', 'Temps de fixation pour sélectionner', 500, 3000, 50, sec)}
      ${range('headGain', 'Sensibilité du pointeur', 0.5, 2.5, 0.05, num)}
      ${sw('headInvertX', 'Inverser gauche / droite')}
      ${sw('blinkSelect', 'Sélection par clignement long (deux yeux, ½ s)')}
      <p class="hint">La caméra frontale suit la tête dans le navigateur ; aucune image n'est enregistrée ni envoyée.
        Le modèle de suivi (~4 Mo) est téléchargé à la première utilisation puis gardé hors ligne.</p>` : ''}
    ${sw('keepScreenOn', 'Garder l\'écran allumé pendant l\'utilisation')}
    ${range('debounceMs', 'Délai anti-répétition entre deux sélections', 0, 1500, 50, sec)}

    <h2>Installer sur l'iPad</h2>
    <p class="hint">Dans Safari : bouton Partager → « Sur l'écran d'accueil ». L'app s'ouvre alors en plein écran et fonctionne hors ligne.</p>

    <h2>Crédits</h2>
    <p class="hint">Pictogrammes : ARASAAC (https://arasaac.org), auteur Sergio Palao, propriété du Gouvernement d'Aragon (Espagne),
      licence CC BY-NC-SA 4.0. Usage non commercial uniquement.</p>`;
}
function num(v) { return Number(v).toFixed(2).replace('.', ','); }
function sec(v) { return (Number(v) / 1000).toFixed(1).replace('.', ',') + ' s'; }

let placeKind = 'MAISON';
$('#settings-body').addEventListener('input', (e) => {
  if (e.target.id === 'child-age') { store.childAge = Math.min(25, Math.max(3, Number(e.target.value) || 11)); save(); return; }
  const key = e.target.dataset.key; if (!key) return;
  if (e.target.type === 'range') {
    const v = Number(e.target.value);
    $(`[data-out="${key}"]`).textContent = e.target.dataset.fmt === 'sec' ? sec(v) : num(v);
    setSetting(key, v);
  }
});
$('#settings-body').addEventListener('change', (e) => {
  const key = e.target.dataset.key; if (!key) return;
  if (e.target.type === 'checkbox') {
    if (key === 'contextLocation' && e.target.checked) startLocation();
    setSetting(key, e.target.checked);
  } else if (e.target.tagName === 'SELECT') setSetting(key, e.target.value);
});
$('#settings-body').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-chip]');
  if (chip) {
    if (chip.dataset.chip === 'placeKind') {
      placeKind = chip.dataset.value;
      chip.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === chip));
    } else setSetting(chip.dataset.chip, chip.dataset.value);
    if (chip.dataset.chip !== 'accessMode' && chip.dataset.chip !== 'placeKind') renderSettings();
    return;
  }
  const id = e.target.id;
  if (id === 'test-voice') speak("Bonjour, je m'appelle VoixLibre.");
  if (id === 'open-progress') { renderProgress(); $('#progress').hidden = false; }
  if (id === 'del-activity') { store.activity = null; if (ui.pageId === ACTIVITY) ui.pageId = HOME; save(); renderSettings(); }
  if (id === 'make-activity') makeActivity();
  if (id === 'edit-mode') { ui.editMode = true; closeSettings(); }
  if (id === 'save-key') { apiKey = $('#api-key').value.trim(); localStorage.setItem(KEY_STORE, apiKey); notice('Clé enregistrée sur cet appareil.'); refreshPredictions(); }
  if (id === 'save-place') {
    const name = $('#place-name').value.trim();
    if (ui.position) { savePlace(name, placeKind); notice(`Lieu « ${name || PLACE_KINDS[placeKind].label} » enregistré.`); }
    else { ui.pendingPlace = { name, kind: placeKind }; startLocation(); notice('Recherche de la position… le lieu sera enregistré dès qu\'elle est trouvée.'); }
    renderSettings();
  }
  if (e.target.dataset.delWord) { delete store.custom[e.target.dataset.delWord]; save(); renderSettings(); }
  if (e.target.dataset.delPlace) { store.places.splice(Number(e.target.dataset.delPlace), 1); save(); refreshContext(); renderSettings(); }
});
document.querySelector('#settings-body').addEventListener('change', (e) => { if (e.target.dataset.key === 'voiceURI') speak('Bonjour'); });

// ---------------------------------------------------------------- Écran allumé, hors ligne
let wakeLock = null;
async function keepAwake() {
  try {
    if (S().keepScreenOn && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock ??= await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!S().keepScreenOn && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* refusé (batterie faible, etc.) */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); refreshContext(); } });
document.addEventListener('pointerdown', keepAwake, { once: true });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.addEventListener('resize', () => requestAnimationFrame(fitLabels));

// ---------------------------------------------------------------- Démarrage
if (S().contextLocation) startLocation();
refreshContext();
render();
onMessageChanged();
applyAccessMode();
keepAwake();

// ---------------------------------------------------------------- Activité préparée par l'IA
async function makeActivity() {
  const activity = $('#activity-text')?.value.trim();
  if (!activity) return notice("Décrivez d'abord l'activité.");
  if (!apiKey) return notice('Ajoutez votre clé API Anthropic (champ ci-dessus).');
  const btn = $('#make-activity'); btn.disabled = true; btn.textContent = 'Préparation…';
  try {
    const { prepareActivity } = await import('./ai.js');
    const words = await prepareActivity({ apiKey, model: S().aiModel, activity, age: store.childAge });
    store.activity = { title: activity.length > 24 ? activity.slice(0, 23) + '…' : activity, words };
    save(); renderBar();
    notice(`Page « ${store.activity.title} » prête : touchez ⭐ en haut de l'écran.`);
  } catch (e) { notice(e.message); }
  renderSettings();
}

// ---------------------------------------------------------------- Guide de l'aidant (formation des partenaires)
const GUIDE = [
  ['Montrer sans exiger (modelage)', "Touchez les mots en parlant à l'enfant, avec le bouton « 👤 Modèle ». C'est la pratique la mieux démontrée : on lui montre comment l'app sert, sans lui demander de répéter."],
  ['Attendre', "Après une question ou une pause, comptez lentement jusqu'à 10 avant d'aider. Beaucoup d'enfants ont besoin de ce temps pour répondre."],
  ['Répondre à chaque message', 'Même un mot qui semble « au hasard » : réagissez comme s\'il était voulu. C\'est en voyant l\'effet de ses messages qu\'il comprend leur pouvoir.'],
  ['Partir de ses passions', 'Ajoutez ses intérêts (jeux, vidéos, personnages, aliments) dans les cases vides, avec une photo si possible.'],
  ['Toujours disponible', "L'iPad l'accompagne partout : repas, voiture, école, jeux. Pas seulement pendant des séances."],
  ['Toutes les fonctions', 'Pas seulement demander : refuser (« non », « stop »), commenter (« trop bien »), questionner, parler de ses émotions.'],
  ['Plutôt que la crise, la parole', 'Montrez souvent le bouton 🆘 Urgence (pause, aide, trop de bruit), surtout dans les moments calmes, pour qu\'il puisse l\'utiliser avant une crise.'],
];
const GUIDE_HTML = '<ol class="guide">' + GUIDE.map(([t, d]) => `<li><b>${t}.</b> ${d}</li>`).join('') + '</ol>';
const CHALLENGES = [
  'Au goûter, modélisez « encore » et « fini » au moins 5 fois chacun.',
  "Pendant un jeu qu'il aime, modélisez « encore », « à moi de jouer » et « stop ».",
  'Commentez 3 fois une activité avec « trop bien » ou « c\'est drôle », sans rien lui demander.',
  'Montrez le bouton 🆘 Urgence et modélisez « pause » à un moment calme.',
  "Posez une question, puis attendez 10 secondes en silence avant d'aider.",
  'Ajoutez une photo de son jeu ou de sa vidéo préférée dans une case vide.',
  'Modélisez une phrase de 2 mots : « je veux » + ce qu\'il désire.',
  'Laissez-le refuser : modélisez « non » et respectez sa réponse.',
  "Au moment de sortir, modélisez « aller » + le lieu (« aller parc »).",
  'Modélisez une émotion que vous voyez chez lui : « tu es content », « tu es fatigué ».',
];
function dailyChallenge() {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  return CHALLENGES[Math.floor(d.getTime() / 86400000) % CHALLENGES.length];
}

// ---------------------------------------------------------------- Page « Progrès »
function renderProgress() {
  const st = stats();
  const trend = (a, b) => (b === 0 ? (a > 0 ? '<span class="up">nouveau</span>' : '') : a > b ? `<span class="up">▲ ${a - b}</span>` : a < b ? `<span class="down">▼ ${b - a}</span>` : '<span>=</span>');
  const tile = (label, a, b, hint) => `<div class="tile"><div class="tile-label">${label}</div><div class="tile-value">${a}</div><div class="tile-trend">${trend(a, b)} <span class="muted">vs 7 j précédents</span></div>${hint ? `<div class="muted">${hint}</div>` : ''}</div>`;
  const w = st.thisWeek, l = st.lastWeek;
  const max = Math.max(1, ...st.perDay.map((d) => d.child + d.modeled));
  const fmtDay = (t) => new Date(t).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
  const bars = st.perDay.map((d) => `<div class="bar-col" title="${fmtDay(d.day)} : ${d.child} mot(s) choisis seul, ${d.modeled} modélisé(s)">
      <div class="bar-stack"><div class="bar model" style="height:${(d.modeled / max) * 100}%"></div><div class="bar child" style="height:${(d.child / max) * 100}%"></div></div>
      <div class="bar-label">${new Date(d.day).getDate()}</div></div>`).join('');
  const fnMax = Math.max(1, ...st.functions.map(([, n]) => n));
  $('#progress-body').innerHTML = `
    <p class="defi">🎯 <b>Défi du jour :</b> ${esc(dailyChallenge())}</p>
    <h2>Les 7 derniers jours</h2>
    <div class="tiles">
      ${tile('Mots choisis seul', w.words, l.words)}
      ${tile('Mots différents', w.distinct, l.distinct, 'La variété compte plus que la quantité.')}
      ${tile('Messages prononcés', w.messages, l.messages)}
      ${tile('Messages de 2 mots ou plus', w.multi, l.multi)}
      ${tile('Modèles de l\'adulte', w.modeled, l.modeled, 'Plus on modélise, plus l\'enfant progresse.')}
    </div>
    <h2>Par jour (14 jours)</h2>
    <div class="legend"><span class="sw child"></span> choisis seul <span class="sw model"></span> modélisés par l'adulte</div>
    <div class="bars" role="img" aria-label="Mots par jour sur 14 jours">${bars}</div>
    <h2>Fonctions de communication (7 jours)</h2>
    ${st.functions.length ? st.functions.map(([f, n]) => `<div class="fn"><span class="fn-label">${f}</span><span class="fn-bar"><span style="width:${(n / fnMax) * 100}%"></span></span><span class="fn-n">${n}</span></div>`).join('') : '<p class="muted">Pas encore de données.</p>'}
    <p class="hint">Viser l'équilibre : demander, mais aussi refuser, commenter, questionner et exprimer ses besoins.</p>
    <h2>Mots les plus utilisés seul (7 jours)</h2>
    <p>${st.top.length ? st.top.map((t) => `<span class="pill">${esc(t.label)} <b>${t.n}</b></span>`).join(' ') : '<span class="muted">Pas encore de données.</span>'}</p>
    <h2>Nouveaux mots cette semaine</h2>
    <p>${st.newWords.length ? st.newWords.map((t) => `<span class="pill new">${esc(t)}</span>`).join(' ') : '<span class="muted">Aucun pour l\'instant.</span>'}</p>
    <h2>Partager avec l'orthophoniste</h2>
    <p class="hint">Les données restent sur cet iPad. L'export produit un fichier tableur (CSV) que vous pouvez envoyer.
      Les chiffres sont indicatifs : ils complètent l'observation, ils ne la remplacent pas.</p>
    <div class="row"><button class="btn" id="export-csv">⬇️ Exporter (CSV)</button><button class="btn outline" id="clear-log">Effacer l'historique</button></div>`;
}
$('#progress-body').addEventListener('click', async (e) => {
  if (e.target.id === 'export-csv') {
    const blob = new Blob(['\ufeff' + exportCSV()], { type: 'text/csv;charset=utf-8' });
    const name = `voixlibre-${new Date().toISOString().slice(0, 10)}.csv`;
    const file = new File([blob], name, { type: 'text/csv' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'VoixLibre — suivi' }); return; } catch { /* annulé */ } }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
  }
  if (e.target.id === 'clear-log' && confirm("Effacer tout l'historique de suivi ? Cette action est définitive.")) { clearLog(); renderProgress(); }
});
