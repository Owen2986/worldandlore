import { iconeSvg, typesUnivers } from '../../modele/types.js';
import { fichesUnivers } from '../../modele/fiches.js';
import { chercher, trouver, chercherManuscrit } from '../../modele/recherche.js';
import { tomesUnivers } from '../../modele/tomes.js';
import { noeudsTome, lignesPlan, titreNoeud, chemin } from '../../modele/plan.js';
import { ouvrirUnivers } from './commun.js';
import { lienFiche } from './fiches.js';

// Texte avec chaque `q` entouré d'un <mark>.
export function surligne(texte, q) {
  const morceaux = document.createDocumentFragment();
  let i = 0;
  for (const [debut, fin] of trouver(texte, q)) {
    const mark = document.createElement('mark');
    mark.textContent = texte.slice(debut, fin);
    morceaux.append(texte.slice(i, debut), mark);
    i = fin;
  }
  morceaux.append(texte.slice(i));
  return morceaux;
}

// Résultats de la recherche ; ils se mettent à jour à chaque lettre tapée dans la case.
export async function vueRecherche(page, { id, q = '' }, { stockage }) {
  const u = await ouvrirUnivers(page, id, stockage, '/recherche');
  if (!u) return;
  const [types, fiches, tomes] = await Promise.all([typesUnivers(stockage, u.id), fichesUnivers(stockage, u.id), tomesUnivers(stockage, u.id)]);
  // Chapitres et scènes de tous les tomes, lus une fois à l'ouverture de la page.
  const entrees = [];
  for (const tome of tomes) {
    const lignes = lignesPlan(await noeudsTome(stockage, tome.id));
    const textes = await Promise.all(lignes.map(l => stockage.get('textes', l.noeud.id)));
    lignes.forEach((l, i) => { if (l.noeud.sorte !== 'partie') entrees.push({ tome, ligne: l, chemin: chemin(l, lignes), noeud: l.noeud, texte: textes[i] ?? {} }); });
  }
  page.insertAdjacentHTML('beforeend', `<div class="titre-page"><h1>Recherche</h1></div>
    <p class="vide" role="status"></p><ul class="resultats"></ul>
    <h2 class="titre-manuscrit" hidden>Dans le manuscrit</h2><ul class="resultats scenes"></ul>`);
  const champ = page.querySelector('.recherche input');
  const compte = page.querySelector('[role="status"]');
  const liste = page.querySelector('.resultats');

  const afficher = () => {
    const mot = champ.value.trim();
    const resultats = chercher(fiches, types, mot);
    const scenes = chercherManuscrit(entrees, mot);
    const nb = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
    compte.textContent = !mot ? 'Tapez un mot pour chercher dans les fiches et le manuscrit de cet univers'
      : !resultats.length && !scenes.length ? `Rien ne contient « ${mot} »`
      : `${[resultats.length && nb(resultats.length, 'fiche', 'fiches'), scenes.length && nb(scenes.length, 'chapitre ou scène', 'chapitres ou scènes')]
        .filter(Boolean).join(' et ')} contien${resultats.length + scenes.length > 1 ? 'nent' : 't'} « ${mot} »`;
    page.querySelector('.titre-manuscrit').hidden = !scenes.length;
    page.querySelector('.scenes').replaceChildren(...scenes.map(r => {
      const li = document.createElement('li');
      li.className = 'resultat';
      li.style.setProperty('--couleur-type', 'var(--couleur-univers)');
      li.innerHTML = `<span class="vignette-fiche">${iconeSvg('book-cover')}</span><div><a></a> <small></small></div>`;
      const a = li.querySelector('a');
      a.href = `#/univers/${encodeURIComponent(u.id)}/manuscrit/${encodeURIComponent(r.entree.tome.id)}/${encodeURIComponent(r.entree.noeud.id)}`;
      a.append(surligne(titreNoeud(r.entree.ligne), r.titre ? mot : ''));
      li.querySelector('small').textContent = `· ${[r.entree.tome.titre || 'Sans titre', ...r.entree.chemin.slice(0, -1)].join(' › ')}`;
      const div = li.querySelector('div');
      const ligne = (classe, contenu) => {
        const p = document.createElement('p');
        p.className = classe;
        p.append(contenu);
        div.append(p);
      };
      if (r.zone === 'notes') ligne('ou', 'Dans les notes');
      if (r.extrait) ligne('extrait', surligne(r.extrait, mot));
      if (r.notes) ligne('ou', 'Aussi dans les notes');
      return li;
    }));
    liste.replaceChildren(...resultats.map(r => {
      const li = document.createElement('li');
      li.className = 'resultat';
      li.style.setProperty('--couleur-type', r.type?.couleur ?? 'var(--texte-doux)');
      li.innerHTML = `<span class="vignette-fiche">${iconeSvg(r.type?.icone ?? 'scroll-unfurled')}</span>
        <div><a></a> <small></small></div>`;
      const a = li.querySelector('a');
      a.href = lienFiche(u, r.fiche);
      a.append(surligne(r.fiche.nom || 'Sans nom', mot));
      li.querySelector('small').textContent = `· ${r.type?.nom || 'Sans type'}`;
      const div = li.querySelector('div');
      const ligne = (classe, contenu) => {
        const p = document.createElement('p');
        p.className = classe;
        p.append(contenu);
        div.append(p);
      };
      if (r.zone === 'secrets') ligne('ou', 'Dans les secrets');
      if (r.extrait) ligne('extrait', surligne(r.extrait, r.zone ? mot : ''));
      if (r.aussi.length) ligne('ou', `${r.zone || r.nom ? 'Aussi dans' : 'Dans'} ${r.aussi.join(', ')}`);
      return li;
    }));
  };
  // Arrivé ici en tapant : reprend tout ce qui a été tapé dans la case de la page précédente pendant le chargement.
  const ancien = document.activeElement?.closest?.('.recherche') && document.activeElement;
  champ.value = ancien ? ancien.value : q;
  champ.addEventListener('input', afficher);
  afficher();
  champ.autofocus = true; // le routeur y met la main, sans perdre de lettre
  champ.setSelectionRange(champ.value.length, champ.value.length);
  if (ancien) setTimeout(() => champ.dispatchEvent(new Event('input'))); // remet l'adresse à jour
}
