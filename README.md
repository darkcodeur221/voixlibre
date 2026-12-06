# VoixLibre — version web (iPad, iPhone, ordinateur)

Application de communication par pictogrammes et synthèse vocale, installable sur l'écran d'accueil
d'un iPad sans passer par l'App Store. Même vocabulaire, grammaire et prédiction que l'app Android.

## Installer sur l'iPad

1. Ouvrir l'adresse du site dans **Safari** (pas Chrome : seul Safari permet l'installation sur iPad).
2. Bouton **Partager** → **Sur l'écran d'accueil** → Ajouter.
3. Lancer VoixLibre depuis son icône : plein écran, fonctionne hors ligne après la première ouverture.

Conseils iPad :
- Voix plus naturelles : Réglages → Accessibilité → Contenu énoncé → Voix → Français → télécharger une voix « améliorée »,
  puis la choisir dans les réglages de VoixLibre.
- Pour verrouiller l'iPad sur l'app : Réglages → Accessibilité → **Accès guidé**.

## Fonctions

- Grille fixe de 48 cases (planification motrice), couleurs de Fitzgerald, pictogrammes ARASAAC (emoji hors ligne).
- Assistance grammaticale hors ligne : « je vouloir boire eau » → « Je veux boire de l'eau. ».
- Prédiction adaptative hors ligne, surlignage des mots prédits et du dossier qui y mène.
- Contexte : moment de la journée et lieux enregistrés.
- Accès : toucher (maintien, anti-répétition), défilement par contacteur (clavier Bluetooth), pointage par la tête
  (caméra frontale, MediaPipe, tout sur l'appareil).
- IA optionnelle (Claude) avec la clé API de l'aidant, stockée uniquement sur l'appareil.
- Mode édition : masquer des mots sans rien déplacer, ajouter ses mots dans les cases vides.

### Fonctions issues de la recherche (voir [REVUE.md](REVUE.md))

- **👤 Mode modèle** : l'adulte montre les mots en parlant (modelage) ; ses touches sont comptées à part.
- **🆘 Urgence** : pause, aide, stop, trop de bruit, coin calme… prononcés immédiatement.
- **Mes envies** : vocabulaire adapté à un préado (jeux vidéo, YouTube, « trop bien », « je veux être seul »…).
- **Photos** pour les mots ajoutés et **phrase prononcée** personnalisable.
- **⭐ Activité préparée par l'IA** : l'aidant décrit l'activité à venir, une page de mots utiles est créée.
- **Guide de l'aidant** et **défi du jour**.
- **Page Progrès** (sur l'appareil) : mots choisis seul, variété, phrases, fonctions de communication, export CSV.

## Développement

Aucune compilation : HTML, CSS et modules JavaScript.

- Aperçu local : `python -m http.server 8765` puis http://localhost:8765
- Tests (grammaire, prédiction, vocabulaire) : `node --test tests/language.test.mjs`
- `js/data.js` est généré depuis l'app Android (test `ExportForWeb`) pour garder le même vocabulaire.

## Licence des pictogrammes

ARASAAC (https://arasaac.org), auteur Sergio Palao, propriété du Gouvernement d'Aragon, licence CC BY-NC-SA 4.0 :
usage non commercial uniquement.
