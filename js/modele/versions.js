// Historique d'une fiche, d'un chapitre ou d'une scène : un état gardé quand on quitte la page après l'avoir modifiée.
// Les images d'une fiche ne sont pas suivies (revenir à une version garde les images actuelles).
import { nouvelId } from './univers.js';

const CHAMPS = { nom: 'nom', autresNoms: 'autres noms', texte: 'texte', secrets: 'secrets', valeurs: 'cases',
  etiquettes: 'étiquettes', parentId: 'fiche parente' };

export const etatFiche = f => structuredClone(Object.fromEntries(Object.keys(CHAMPS).map(k => [k, f[k] ?? null])));

export const memeEtat = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Ce qui diffère entre deux états, en mots : « texte, cases ».
export const differences = (a, b) => Object.entries(CHAMPS).filter(([k]) => !memeEtat(a[k], b[k])).map(([, mot]) => mot).join(', ');

// État d'un chapitre ou d'une scène : son titre, son texte et ses notes d'auteur.
export const etatNoeud = (noeud, texte) => ({ titre: noeud.titre ?? '', html: texte.html ?? '', notes: texte.notes ?? '' });

// Versions (champ = 'ficheId' ou 'noeudId'), la plus récente d'abord.
const versionsDe = async (stockage, champ, id) => (await stockage.query('versions', champ, id)).sort((a, b) => b.date - a.date);
export const versionsFiche = (stockage, id) => versionsDe(stockage, 'ficheId', id);
export const versionsNoeud = (stockage, id) => versionsDe(stockage, 'noeudId', id);

// Garde `etat` (daté de `date`) et efface les plus anciennes au-delà de `max`.
async function garder(stockage, champ, objet, etat, date, max) {
  const anciennes = (await versionsDe(stockage, champ, objet.id)).slice(Math.max(0, max - 1));
  await stockage.lot([
    ['put', 'versions', { id: nouvelId(), [champ]: objet.id, universId: objet.universId, date, etat }],
    ...anciennes.map(v => ['delete', 'versions', v.id]),
  ]);
}
export const garderVersion = (stockage, fiche, etat, date, max) => garder(stockage, 'ficheId', fiche, etat, date, max);
export const garderVersionNoeud = (stockage, noeud, etat, date, max) => garder(stockage, 'noeudId', noeud, etat, date, max);
