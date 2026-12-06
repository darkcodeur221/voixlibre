// Assistance grammaticale hors ligne (portage fidèle de FrenchGrammar.kt) :
// « moi vouloir boire eau » → « Je veux boire de l'eau. »

const irregular = {
  'être': ['suis', 'es', 'est', 'sommes', 'êtes', 'sont'],
  'avoir': ['ai', 'as', 'a', 'avons', 'avez', 'ont'],
  'aller': ['vais', 'vas', 'va', 'allons', 'allez', 'vont'],
  'vouloir': ['veux', 'veux', 'veut', 'voulons', 'voulez', 'veulent'],
  'pouvoir': ['peux', 'peux', 'peut', 'pouvons', 'pouvez', 'peuvent'],
  'faire': ['fais', 'fais', 'fait', 'faisons', 'faites', 'font'],
  'prendre': ['prends', 'prends', 'prend', 'prenons', 'prenez', 'prennent'],
  'mettre': ['mets', 'mets', 'met', 'mettons', 'mettez', 'mettent'],
  'boire': ['bois', 'bois', 'boit', 'buvons', 'buvez', 'boivent'],
  'dormir': ['dors', 'dors', 'dort', 'dormons', 'dormez', 'dorment'],
  'venir': ['viens', 'viens', 'vient', 'venons', 'venez', 'viennent'],
  'voir': ['vois', 'vois', 'voit', 'voyons', 'voyez', 'voient'],
  'dire': ['dis', 'dis', 'dit', 'disons', 'dites', 'disent'],
  'sentir': ['sens', 'sens', 'sent', 'sentons', 'sentez', 'sentent'],
  'lire': ['lis', 'lis', 'lit', 'lisons', 'lisez', 'lisent'],
  'finir': ['finis', 'finis', 'finit', 'finissons', 'finissez', 'finissent'],
  'ouvrir': ['ouvre', 'ouvres', 'ouvre', 'ouvrons', 'ouvrez', 'ouvrent'],
  'attendre': ['attends', 'attends', 'attend', 'attendons', 'attendez', 'attendent'],
  'savoir': ['sais', 'sais', 'sait', 'savons', 'savez', 'savent'],
};

const imperative = {
  'aider': 'aide', 'arrêter': 'arrête', 'donner': 'donne', 'ouvrir': 'ouvre',
  'regarder': 'regarde', 'attendre': 'attends', 'venir': 'viens', 'écouter': 'écoute',
  'prendre': 'prends', 'mettre': 'mets', 'faire': 'fais',
};

const implicitFirstPerson = new Set(['vouloir', 'avoir', 'être', 'aller', 'aimer', 'pouvoir']);
const avoirWords = new Set(['faim', 'soif', 'peur', 'froid', 'chaud', 'mal', 'sommeil']);
const etreWords = new Set([
  'content', 'triste', 'en_colère', 'fatigué', 'malade', 'calme', 'surpris', 'fier',
  'timide', 'ennuyé', 'excité', 'grand', 'petit', 'beau', 'sale', 'propre', 'prêt',
]);

const bodyWithPreposition = {
  'tête': 'à la tête', 'ventre': 'au ventre', 'dents': 'aux dents', 'bras': 'au bras',
  'jambe': 'à la jambe', 'pied': 'au pied', 'main': 'à la main', 'dos': 'au dos',
  'oreille': "à l'oreille", 'œil': "à l'œil", 'nez': 'au nez', 'gorge': 'à la gorge',
};

const partitive = {
  'eau': "de l'eau", 'lait': 'du lait', 'jus': 'du jus', 'chocolat_chaud': 'un chocolat chaud',
  'thé': 'du thé', 'café': 'du café', 'soda': 'du soda', 'sirop': 'du sirop',
  'pain': 'du pain', 'fromage': 'du fromage', 'soupe': 'de la soupe', 'viande': 'de la viande',
  'riz': 'du riz', 'pâtes': 'des pâtes', 'frites': 'des frites', 'céréales': 'des céréales',
  'salade': 'de la salade', 'chocolat': 'du chocolat', 'compote': 'de la compote',
  'yaourt': 'un yaourt', 'gâteau': 'du gâteau', 'glace': 'une glace', 'pomme': 'une pomme',
  'banane': 'une banane', 'œuf': 'un œuf', 'poisson': 'du poisson', 'poulet': 'du poulet',
  'pizza': 'de la pizza', 'bonbon': 'un bonbon', 'biscuit': 'un biscuit', 'sandwich': 'un sandwich',
  'fraise': 'des fraises', 'orange': 'une orange', 'tomate': 'une tomate', 'carotte': 'une carotte',
};
const consumeVerbs = new Set(['vouloir', 'boire', 'manger', 'prendre', 'avoir', 'donner', 'pouvoir']);

const destination = {
  'maison': 'à la maison', 'école': "à l'école", 'parc': 'au parc', 'toilettes': 'aux toilettes',
  'chambre': 'dans la chambre', 'cuisine': 'à la cuisine', 'salle_de_bain': 'à la salle de bain',
  'magasin': 'au magasin', 'piscine': 'à la piscine', 'hôpital': "à l'hôpital", 'jardin': 'au jardin',
  'lit': 'au lit', 'voiture': 'dans la voiture', 'bus': 'dans le bus',
};
const moveVerbs = new Set(['aller', 'venir']);

const subjects = {
  'je': ['je', 0], 'moi': ['je', 0],
  'tu': ['tu', 1], 'toi': ['tu', 1],
  'il': ['il', 2], 'elle': ['elle', 2], 'on': ['on', 2], 'lui': ['il', 2],
  'nous': ['nous', 3], 'vous': ['vous', 4],
  'ils': ['ils', 5], 'elles': ['elles', 5],
};
const objectPronouns = new Set(['moi', 'toi', 'lui']);

export function conjugate(infinitive, person) {
  if (irregular[infinitive]) return irregular[infinitive][person];
  if (infinitive.endsWith('er')) {
    const stem = infinitive.slice(0, -2);
    const nousStem = stem.endsWith('g') ? stem + 'e' : stem.endsWith('c') ? stem.slice(0, -1) + 'ç' : stem;
    switch (person) {
      case 0: case 2: return stem + 'e';
      case 1: return stem + 'es';
      case 3: return nousStem + 'ons';
      case 4: return stem + 'ez';
      default: return stem + 'ent';
    }
  }
  return infinitive;
}

const spoken = (w) => w.speak ?? w.label;

export function buildSentence(words) {
  if (!words.length) return '';
  const out = [];
  let person = null;
  let conjugated = false;
  let i = 0;

  const first = words[0];
  if (first.cls === 'VERB' && imperative[first.id] && words[1]?.id !== 'je') {
    const imp = imperative[first.id];
    if (words[1]?.id === 'moi') { out.push(`${imp}-moi`); i = 2; } else { out.push(imp); i = 1; }
    conjugated = true;
  } else if (first.cls === 'VERB' && implicitFirstPerson.has(first.id)) {
    out.push('je'); person = 0;
  }

  while (i < words.length) {
    const w = words[i];
    const nw = words[i + 1];
    const prev = words[i - 1];
    if (w.cls === 'SOCIAL' && w.speak != null) {
      out.push(w.speak.replace(/[.!?]+$/, ''));
      person = null; conjugated = false;
    } else if (subjects[w.id] && (!conjugated || person == null) && !(objectPronouns.has(w.id) && conjugated)) {
      const [form, p] = subjects[w.id];
      out.push(form); person = p; conjugated = false;
    } else if (w.person && person == null && nw?.cls === 'VERB') {
      out.push(w.label); person = 2; conjugated = false;
    } else if (w.cls === 'NEGATION' && nw?.cls === 'VERB' && person != null && !conjugated) {
      out.push('ne', conjugate(nw.id, person), 'pas');
      conjugated = true; i++;
    } else if (w.cls === 'VERB' && person != null && !conjugated) {
      if (nw?.cls === 'NEGATION') { out.push('ne', conjugate(w.id, person), 'pas'); i++; } else out.push(conjugate(w.id, person));
      conjugated = true;
    } else if (w.cls === 'VERB' && conjugated && nw?.id === 'moi') {
      out.push('me', w.label); i++;
    } else if (avoirWords.has(w.id) && person != null && !conjugated) {
      out.push(conjugate('avoir', person), w.label); conjugated = true;
      if (w.id === 'mal' && nw && bodyWithPreposition[nw.id]) { out.push(bodyWithPreposition[nw.id]); i++; }
    } else if (etreWords.has(w.id) && person != null && !conjugated) {
      out.push(conjugate('être', person), w.label); conjugated = true;
    } else if (w.id === 'fini' && person != null && !conjugated) {
      out.push(conjugate('avoir', person), 'fini'); conjugated = true;
    } else if (w.id === 'mal' && nw && bodyWithPreposition[nw.id]) {
      out.push('mal', bodyWithPreposition[nw.id]); i++;
    } else if (partitive[w.id] && prev && (consumeVerbs.has(prev.id) || prev.id === 'encore')) {
      out.push(partitive[w.id]);
    } else if (destination[w.id] && prev && moveVerbs.has(prev.id)) {
      out.push(destination[w.id]);
    } else {
      out.push(spoken(w));
    }
    i++;
  }
  return finish(elide(out), words);
}

const elidable = new Set(['je', 'ne', 'le', 'la', 'de', 'que', 'me', 'te']);
const vowels = 'aàâäeéèêëiîïoôöuùûüyhœ';

function elide(tokens) {
  let s = '';
  tokens.forEach((t, idx) => {
    const next = tokens[idx + 1];
    const elides = elidable.has(t.toLowerCase()) && next != null && vowels.includes(next.charAt(0).toLowerCase());
    if (elides) s += t.slice(0, -1) + "'";
    else s += t + (next != null ? ' ' : '');
  });
  return s;
}

function finish(sentence, words) {
  const s = sentence.trim();
  if (!s) return s;
  const cap = s.charAt(0).toUpperCase() + s.slice(1);
  if ('.!?'.includes(cap.charAt(cap.length - 1))) return cap;
  return cap + (words.some((w) => w.cls === 'QUESTION') ? ' ?' : '.');
}
