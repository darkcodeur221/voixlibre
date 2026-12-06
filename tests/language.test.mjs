// Mêmes cas que LanguageTest.kt (app Android). Lancer : node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA } from '../js/data.js';
import { buildSentence } from '../js/grammar.js';
import { NgramPredictor } from '../js/predictor.js';

const WORDS = {};
for (const p of Object.values(DATA.pages)) for (const w of p.slots) if (w && !WORDS[w.id]) WORDS[w.id] = w;
const say = (...ids) => buildSentence(ids.map((id) => { assert.ok(WORDS[id], id); return WORDS[id]; }));

test('conjugaison et élision', () => {
  assert.equal(say('je', 'aimer', 'jouer'), "J'aime jouer.");
  assert.equal(say('nous', 'manger'), 'Nous mangeons.');
  assert.equal(say('ils', 'aller', 'parc'), 'Ils vont au parc.');
});

test('articles et lieux', () => {
  assert.equal(say('je', 'vouloir', 'boire', 'eau'), "Je veux boire de l'eau.");
  assert.equal(say('je', 'vouloir', 'pomme'), 'Je veux une pomme.');
  assert.equal(say('je', 'aller', 'parc'), 'Je vais au parc.');
  assert.equal(say('nous', 'aller', 'école'), "Nous allons à l'école.");
  assert.equal(say('je', 'vouloir', 'aller', 'toilettes'), 'Je veux aller aux toilettes.');
});

test('sujet implicite et moi', () => {
  assert.equal(say('vouloir', 'manger'), 'Je veux manger.');
  assert.equal(say('moi', 'vouloir', 'dormir'), 'Je veux dormir.');
});

test('avoir et être automatiques', () => {
  assert.equal(say('je', 'faim'), "J'ai faim.");
  assert.equal(say('je', 'mal', 'tête'), "J'ai mal à la tête.");
  assert.equal(say('je', 'avoir', 'mal', 'ventre'), "J'ai mal au ventre.");
  assert.equal(say('elle', 'triste'), 'Elle est triste.');
  assert.equal(say('je', 'fini'), "J'ai fini.");
});

test('négation', () => {
  assert.equal(say('je', 'pas', 'vouloir'), 'Je ne veux pas.');
  assert.equal(say('je', 'aimer', 'pas', 'ça'), "Je n'aime pas ça.");
});

test('impératif et questions', () => {
  assert.equal(say('aider', 'moi', 'stp'), "Aide-moi s'il te plaît.");
  assert.equal(say('tu', 'pouvoir', 'aider', 'moi'), "Tu peux m'aider.");
  assert.equal(say('où', 'maman'), 'Où maman ?');
});

test('personne sujet', () => {
  assert.equal(say('maman', 'aider', 'moi'), 'Maman aide moi.');
});

test('prédiction après « je vouloir »', () => {
  const next = new NgramPredictor(DATA.corpus).predict(['je', 'vouloir']);
  assert.ok(next.slice(0, 5).some((w) => ['manger', 'boire', 'jouer', 'aller'].includes(w)), next.join(','));
});

test('la prédiction apprend et survit à la sauvegarde', () => {
  const p = new NgramPredictor(DATA.corpus);
  for (let i = 0; i < 5; i++) p.learn(['je', 'vouloir', 'piscine']);
  assert.equal(p.predict(['je', 'vouloir'])[0], 'piscine');
  const restored = new NgramPredictor(DATA.corpus, JSON.parse(JSON.stringify(p.export())));
  assert.equal(restored.predict(['je', 'vouloir'])[0], 'piscine');
});

test('le contexte renforce', () => {
  const p = new NgramPredictor(DATA.corpus);
  const plain = p.predict([], new Set(), () => true, 50);
  const boosted = p.predict([], new Set(['toboggan']), () => true, 50);
  assert.ok(boosted.includes('toboggan'));
  assert.ok(!plain.includes('toboggan') || boosted.indexOf('toboggan') < plain.indexOf('toboggan'));
});

test('vocabulaire cohérent', () => {
  for (const p of Object.values(DATA.pages)) assert.equal(p.slots.length, 48);
  for (const w of Object.values(WORDS)) if (w.link) assert.ok(DATA.pages[w.link], w.link);
  const unknown = DATA.corpus.flatMap((s) => s.split(' ')).filter((id) => !WORDS[id]);
  assert.deepEqual([...new Set(unknown)], []);
});
