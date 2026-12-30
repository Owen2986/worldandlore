// Rechercher et remplacer dans un tome : titres, textes et notes d'auteur des chapitres et scènes.
import { plier } from './recherche.js';
import { chemin } from './plan.js';
import { etatNoeud } from './versions.js';

const LETTRE = /[\p{L}\p{N}]/u;
const vide = q => !q || !q.trim();

// Places [début, fin] de `q` dans `texte`. Options : `mot` (mot entier), `exact` (majuscules et accents respectés).
export function places(texte, q, { mot = false, exact = false } = {}) {
  if (vide(q)) return [];
  const t = exact ? texte : plier(texte), m = exact ? q : plier(q), r = [];
  for (let i = t.indexOf(m); i >= 0; i = t.indexOf(m, i + 1)) {
    if (mot && (LETTRE.test(texte[i - 1] ?? '') || LETTRE.test(texte[i + m.length] ?? ''))) continue;
    r.push([i, i + m.length]);
    i += m.length - 1;
  }
  return r;
}

// Bout de texte autour d'une place : [avant, trouvé, après], coupé entre deux mots, sans les crochets des liens.
function autour(texte, d, f) {
  const net = s => s.replace(/\[\[|\]\]/g, '').replace(/\s+/g, ' ');
  let a = Math.max(0, d - 40), b = Math.min(texte.length, f + 80);
  if (a > 0) a = Math.min(d, texte.indexOf(' ', a) + 1 || a);
  if (b < texte.length && texte.lastIndexOf(' ', b) > f) b = texte.lastIndexOf(' ', b);
  return [(a > 0 ? '… ' : '') + net(texte.slice(a, d)).trimStart(), texte.slice(d, f), net(texte.slice(f, b)).trimEnd() + (b < texte.length ? '…' : '')];
}

// Les morceaux de texte d'un HTML (dans l'ordre), dans un modèle qu'on peut relire après modification.
function morceaux(html) {
  const modele = document.createElement('template');
  modele.innerHTML = html ?? '';
  const marcheur = document.createTreeWalker(modele.content, NodeFilter.SHOW_TEXT);
  const noeuds = [];
  for (let n; (n = marcheur.nextNode());) noeuds.push(n);
  return [modele, noeuds];
}

// Occurrences d'une zone (titre en texte simple, ou HTML) : [extrait, …].
function dansZone(valeur, estHtml, q, options) {
  if (!estHtml) return places(valeur ?? '', q, options).map(([d, f]) => autour(valeur, d, f));
  // Tri rapide : rien à analyser si le mot n'est même pas dans le HTML brut (sauf caractères que le HTML écrit autrement).
  if (!/[&<>"\u00a0]/.test(q) && !(options.exact ? valeur ?? '' : plier(valeur ?? '')).includes(options.exact ? q : plier(q))) return [];
  const r = [];
  for (const n of morceaux(valeur)[1]) for (const [d, f] of places(n.data, q, options)) {
    const bloc = n.parentElement?.closest('p, h2, h3, blockquote');
    if (!bloc) { r.push(autour(n.data, d, f)); continue; }
    let decalage = 0;
    const marcheur = document.createTreeWalker(bloc, NodeFilter.SHOW_TEXT);
    for (let m; (m = marcheur.nextNode()) && m !== n;) decalage += m.data.length;
    r.push(autour(bloc.textContent, decalage + d, decalage + f));
  }
  return r;
}

export const ZONES = { titre: 'le titre', html: 'le texte', notes: 'les notes' };

// Entrées du tome à fouiller : [{ ligne, chemin, noeud, texte }] (chapitres et scènes, dans l'ordre de lecture).
export const entreesTome = (lignes, textes) => lignes.filter(l => l.noeud.sorte !== 'partie')
  .map(l => ({ ligne: l, chemin: chemin(l, lignes), noeud: l.noeud, texte: textes.get(l.noeud.id) ?? { noeudId: l.noeud.id, html: '', notes: '' } }));

// Toutes les occurrences : [{ entree, zone, n (rang dans la zone), extrait }], titre puis texte puis notes de chaque élément.
export function occurrences(entrees, q, options = {}) {
  if (vide(q)) return [];
  const r = [];
  for (const e of entrees) for (const zone of Object.keys(ZONES)) {
    const valeur = zone === 'titre' ? e.noeud.titre : e.texte[zone];
    dansZone(valeur, zone !== 'titre', q, options).forEach((extrait, n) => r.push({ entree: e, zone, n, extrait }));
  }
  return r;
}

// Remplace dans une zone la `n`-ième occurrence (ou toutes si `n` est nul). Renvoie [nouvelle valeur, nombre remplacé].
export function remplacerZone(valeur, estHtml, q, par, options = {}, n = null) {
  let k = 0, nombre = 0;
  const changer = s => {
    const ps = places(s, q, options).filter((_, i) => n === null || k + i === n);
    k += places(s, q, options).length;
    nombre += ps.length;
    return ps.reduceRight((t, [d, f]) => t.slice(0, d) + par + t.slice(f), s);
  };
  if (!estHtml) return [changer(valeur ?? ''), nombre];
  const [modele, noeuds] = morceaux(valeur);
  for (const t of noeuds) {
    const neuf = changer(t.data);
    if (neuf !== t.data) t.data = neuf;
  }
  return [nombre ? modele.innerHTML : valeur, nombre];
}

// Remplace partout. Modifie les nœuds et textes des entrées ; renvoie [{ entree, avant: état d'avant }] et le nombre.
export function remplacerTout(entrees, q, par, options = {}) {
  const changes = [];
  let total = 0;
  for (const e of entrees) {
    const avant = etatNoeud(e.noeud, e.texte);
    let ici = 0;
    for (const zone of Object.keys(ZONES)) {
      const cible = zone === 'titre' ? e.noeud : e.texte, cle = zone === 'titre' ? 'titre' : zone;
      const [valeur, nombre] = remplacerZone(cible[cle], zone !== 'titre', q, par, options);
      if (nombre) { cible[cle] = valeur; ici += nombre; }
    }
    if (ici) { changes.push({ entree: e, avant }); total += ici; }
  }
  return [changes, total];
}
