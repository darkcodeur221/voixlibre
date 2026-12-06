// Vocabulaire « juste à temps » selon le moment et le lieu (portage de ContextEngine.kt).

export const TIME_SLOTS = {
  MATIN: { label: 'Matin', emoji: '🌅' },
  MIDI: { label: 'Midi', emoji: '🍽️' },
  APRES_MIDI: { label: 'Après-midi', emoji: '☀️' },
  SOIR: { label: 'Soir', emoji: '🌆' },
  NUIT: { label: 'Nuit', emoji: '🌙' },
};

export const PLACE_KINDS = {
  MAISON: { label: 'Maison', emoji: '🏠' },
  ECOLE: { label: 'École', emoji: '🏫' },
  PARC: { label: 'Parc', emoji: '🌳' },
  MAGASIN: { label: 'Magasin', emoji: '🛒' },
  MEDECIN: { label: 'Médecin', emoji: '🩺' },
  AUTRE: { label: 'Autre', emoji: '📍' },
};

const timeWords = {
  MATIN: ['pain', 'céréales', 'lait', 'jus', 'chocolat_chaud', 'toilettes', 'mettre', 'pantalon', 'chaussures', 'école', 'dents', 'laver'],
  MIDI: ['manger', 'faim', 'pâtes', 'riz', 'viande', 'poisson', 'eau', 'cantine', 'fini', 'encore'],
  APRES_MIDI: ['jouer', 'parc', 'ballon', 'biscuit', 'gâteau', 'compote', 'dehors', 'vélo', 'tablette'],
  SOIR: ['manger', 'soupe', 'bain', 'pyjama', 'télé', 'histoire', 'fatigué'],
  NUIT: ['dormir', 'lit', 'fatigué', 'peur', 'eau', 'toilettes', 'maman', 'papa'],
};

const placeWords = {
  MAISON: ['chambre', 'cuisine', 'télé', 'tablette', 'maman', 'papa', 'jouer'],
  ECOLE: ['maîtresse', 'ami', 'amie', 'cahier', 'crayon', 'récréation', 'cantine', 'classe', 'toilettes', 'aider'],
  PARC: ['balançoire', 'toboggan', 'ballon', 'vélo', 'jouer', 'encore', 'dehors'],
  MAGASIN: ['vouloir', 'bonbon', 'biscuit', 'chocolat', 'ça', 'non'],
  MEDECIN: ['mal', 'ventre', 'tête', 'gorge', 'peur', 'docteur', 'malade'],
  AUTRE: [],
};

export function slotAt(date) {
  const h = date.getHours();
  if (h >= 6 && h <= 10) return 'MATIN';
  if (h >= 11 && h <= 13) return 'MIDI';
  if (h >= 14 && h <= 17) return 'APRES_MIDI';
  if (h >= 18 && h <= 21) return 'SOIR';
  return 'NUIT';
}

/** Distance en mètres (formule de haversine). */
export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function computeContext({ now, position, places, useTime, useLocation }) {
  const slot = useTime ? slotAt(now) : null;
  let place = null;
  if (useLocation && position) {
    let best = Infinity;
    for (const p of places) {
      const d = distanceM(position.lat, position.lon, p.lat, p.lon);
      if (d <= p.radiusM && d < best) { best = d; place = p; }
    }
  }
  const boosted = new Set([...(slot ? timeWords[slot] : []), ...(place ? placeWords[place.kind] : [])]);
  const label = [
    slot && `${TIME_SLOTS[slot].emoji} ${TIME_SLOTS[slot].label}`,
    place && `${PLACE_KINDS[place.kind].emoji} ${place.name}`,
  ].filter(Boolean).join(' · ');
  const emojis = [slot && TIME_SLOTS[slot].emoji, place && PLACE_KINDS[place.kind].emoji].filter(Boolean).join('');
  return { slot, place, boosted, label, emojis };
}
