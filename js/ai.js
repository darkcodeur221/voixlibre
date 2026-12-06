// Assistant IA (Claude) — optionnel, avec la clé API de l'aidant, stockée sur l'appareil.
// Deux usages contraints : prédire uniquement des mots de la grille, et reformuler sans ajouter de sens.
// Le SDK officiel est chargé à la demande, seulement si l'IA est activée.

let sdkPromise = null;
let client = null;
let clientKey = '';

async function getClient(apiKey) {
  sdkPromise ??= import('https://esm.sh/@anthropic-ai/sdk');
  const { default: Anthropic } = await sdkPromise;
  if (!client || clientKey !== apiKey) {
    // La clé appartient à l'utilisateur et reste sur son appareil : appel direct depuis le navigateur.
    client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    clientKey = apiKey;
  }
  return { client, Anthropic };
}

async function ask(apiKey, model, system, user) {
  const { client, Anthropic } = await getClient(apiKey);
  try {
    const response = await client.messages.create({
      model,
      max_tokens: 2000,
      output_config: { effort: 'low' }, // réponses courtes et rapides
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
    });
    if (response.stop_reason === 'refusal') throw new Error('Requête refusée par le modèle.');
    return response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new Error('Clé API refusée (401). Vérifiez-la dans les réglages.');
    if (error instanceof Anthropic.PermissionDeniedError) throw new Error('Accès refusé à ce modèle (403).');
    if (error instanceof Anthropic.RateLimitError) throw new Error('Trop de requêtes : réessayez dans un instant.');
    if (error instanceof Anthropic.APIConnectionError) throw new Error('Pas de connexion Internet : mode hors ligne.');
    if (error instanceof Anthropic.APIError) throw new Error(`Erreur du service IA (${error.status}).`);
    throw error;
  }
}

export async function reformulate({ apiKey, model, message, offline, contextLabel }) {
  const system = [
    "Tu aides une personne qui communique avec une application de CAA (communication alternative et améliorée) par pictogrammes, en français.",
    'Elle sélectionne des mots de base, souvent sans grammaire (« moi vouloir boire »).',
    'Transforme son message en UNE phrase française naturelle et courte, à la première personne si le sujet est implicite.',
    "Règles strictes : n'ajoute aucune information, aucune émotion ni politesse absente du message ; garde tous les mots de contenu ;",
    "si le message est ambigu, choisis l'interprétation la plus littérale. Réponds uniquement par la phrase, sans guillemets.",
  ].join('\n');
  let user = `Mots sélectionnés : ${message.map((w) => w.speak ?? w.label).join(' | ')}\nProposition hors ligne : ${offline}\n`;
  if (contextLabel) user += `Contexte : ${contextLabel}\n`;
  const text = (await ask(apiKey, model, system, user)).trim().replace(/^["«»\s]+|["«»\s]+$/g, '');
  return text || offline;
}

/**
 * Vocabulaire « juste à temps » : l'aidant décrit une activité à venir,
 * Claude propose les mots utiles pour y participer (demander, commenter, refuser).
 */
export async function prepareActivity({ apiKey, model, activity, age }) {
  const system = [
    "Tu prépares une page de vocabulaire pour une application de CAA par pictogrammes, en français.",
    `L'utilisateur est un enfant autiste d'environ ${age} ans, peu ou pas verbal.`,
    "À partir de l'activité décrite par l'aidant, propose 12 à 16 mots ou courtes expressions qui lui permettront d'y participer :",
    "objets et personnes de l'activité, actions, demander (encore, aide), refuser (stop, fini), commenter (j'aime, c'est drôle), émotions.",
    "Vocabulaire respectueux de son âge, jamais bébé. Mots simples et concrets, faciles à illustrer.",
    'Réponds uniquement par un tableau JSON, sans texte autour : [{"label":"...","emoji":"...","classe":"NOUN|VERB|DESCRIPTOR|SOCIAL|MISC","dire":"phrase complète facultative"}].',
    '« classe » : NOUN pour les noms, VERB pour les verbes à l\'infinitif, DESCRIPTOR pour les adjectifs, SOCIAL pour les expressions toutes faites (avec « dire »), MISC sinon.',
  ].join('\n');
  const text = await ask(apiKey, model, system, `Activité : ${activity}`);
  const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1);
  const allowed = new Set(['NOUN', 'VERB', 'DESCRIPTOR', 'SOCIAL', 'MISC']);
  const items = JSON.parse(json)
    .filter((x) => x && typeof x.label === 'string' && x.label.trim())
    .slice(0, 16)
    .map((x, i) => ({
      id: `act_${Date.now()}_${i}`,
      label: x.label.trim().slice(0, 40),
      emoji: typeof x.emoji === 'string' ? x.emoji.slice(0, 4) : '⭐',
      cls: allowed.has(x.classe) ? x.classe : 'MISC',
      ...(typeof x.dire === 'string' && x.dire.trim() && x.classe === 'SOCIAL' ? { speak: x.dire.trim() } : {}),
    }));
  if (!items.length) throw new Error("L'IA n'a pas proposé de mots exploitables. Réessayez avec une autre description.");
  return items;
}

export async function predictNext({ apiKey, model, message, contextLabel, candidates }) {
  const system = [
    "Tu es le moteur de prédiction d'une application de CAA par pictogrammes en français.",
    'À partir du message en cours, propose les mots que la personne a le plus de chances de choisir ensuite.',
    'Tu ne peux proposer QUE des identifiants de la liste ci-dessous (identifiant<TAB>libellé).',
    'Réponds uniquement par un tableau JSON de 6 identifiants au maximum, du plus probable au moins probable, par exemple ["boire","manger"].',
    '',
    'Vocabulaire :',
    ...candidates.map((w) => `${w.id}\t${w.label}`),
  ].join('\n');
  let user = `Message en cours : ${message.map((w) => w.label).join(' ') || '(vide : début de phrase)'}\n`;
  if (contextLabel) user += `Contexte : ${contextLabel}\n`;
  const text = await ask(apiKey, model, system, user);
  const allowed = new Set(candidates.map((w) => w.id));
  const inside = text.slice(text.indexOf('[') + 1, text.lastIndexOf(']'));
  const ids = [...inside.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((id) => allowed.has(id));
  return [...new Set(ids)].slice(0, 6);
}
