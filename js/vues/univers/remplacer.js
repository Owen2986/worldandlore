// Panneau « Rechercher et remplacer » de l'écran d'écriture : tout le tome (titres, textes, notes d'auteur).
import { occurrences, entreesTome, remplacerZone, remplacerTout, places } from '../../modele/remplacer.js';
import { etatNoeud, garderVersionNoeud } from '../../modele/versions.js';
import { titreNoeud } from '../../modele/plan.js';
import { nettoyer } from '../../ui/texte-riche.js';
import { message } from '../../ui/message.js';

// Ce qu'on cherche reste en mémoire d'une scène à l'autre (le panneau se rouvre tel quel).
let etat = null;
const MAX = 100;

// `ici` : { noeud, texte, titre (champ), zones: { html, notes } (éléments .texte-riche), notes (details),
//           decorer, apresChangement(), garde() (l'état actuel ne doit plus donner de version), lien(noeud) }.
export async function panneauRecherche(page, { stockage, tome, lignes, ici, versionsMax }) {
  const textes = new Map((await Promise.all(lignes.map(l => stockage.get('textes', l.noeud.id)))).filter(Boolean).map(t => [t.noeudId, t]));
  textes.set(ici.noeud.id, ici.texte); // les mêmes objets que l'écran d'écriture : ce qu'on tape est vu tout de suite
  const entrees = entreesTome(lignes, textes);
  const panneau = document.createElement('section');
  panneau.className = 'panneau-recherche';
  panneau.hidden = true;
  panneau.setAttribute('aria-label', 'Rechercher et remplacer');
  panneau.innerHTML = `<div class="ligne-recherche">
      <input type="search" name="q" placeholder="Chercher dans le tome" aria-label="Chercher dans le tome" autocomplete="off">
      <span class="position" aria-live="polite"></span>
      <button type="button" data-r="precedent" aria-label="Précédent" title="Précédent">‹</button>
      <button type="button" data-r="suivant" aria-label="Suivant" title="Suivant">›</button>
      <button type="button" data-r="fermer" aria-label="Fermer" title="Fermer (Échap)">×</button>
    </div>
    <div class="ligne-recherche">
      <input name="par" placeholder="Remplacer par" aria-label="Remplacer par" autocomplete="off">
      <button type="button" data-r="un">Remplacer</button>
      <button type="button" data-r="passer">Passer</button>
      <button type="button" data-r="tout">Tout remplacer</button>
    </div>
    <div class="options-recherche">
      <label><input type="checkbox" name="mot"> Mot entier</label>
      <label><input type="checkbox" name="exact"> Respecter les majuscules</label>
    </div>
    <details class="trouves" open><summary></summary><ul class="resultats"></ul>
      <button type="button" data-r="plus" hidden></button></details>`;
  const $ = s => panneau.querySelector(s);
  const champs = { q: $('[name=q]'), par: $('[name=par]'), mot: $('[name=mot]'), exact: $('[name=exact]') };
  let liste = [], courant = -1, montres = MAX;
  const options = () => ({ mot: champs.mot.checked, exact: champs.exact.checked });
  const garder = () => { etat = { tomeId: tome.id, q: champs.q.value, par: champs.par.value, ...options(), cible: liste[courant] && cleDe(liste[courant]) }; };
  const cleDe = o => `${o.entree.noeud.id}|${o.zone}|${o.n}`;

  // Surlignage dans l'élément ouvert (sans toucher au texte) : toutes les places, et la place en cours plus marquée.
  const surligner = () => {
    if (!globalThis.CSS?.highlights) return;
    const toutes = [], enCours = [];
    for (const zone of ['html', 'notes']) {
      const racine = ici.zones[zone];
      const marcheur = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
      let n = 0;
      for (let t; (t = marcheur.nextNode());) {
        if (t.parentElement.closest('.crochet')) continue;
        for (const [d, f] of places(t.data, champs.q.value, options())) {
          const r = new Range();
          r.setStart(t, d);
          r.setEnd(t, f);
          toutes.push(r);
          const o = liste[courant];
          if (o && o.entree.noeud === ici.noeud && o.zone === zone && o.n === n) enCours.push(r);
          n++;
        }
      }
    }
    CSS.highlights.set('trouve', new Highlight(...toutes));
    CSS.highlights.set('trouve-courant', new Highlight(...enCours));
    ici.titre.classList.toggle('trouve', liste[courant]?.entree.noeud === ici.noeud && liste[courant]?.zone === 'titre');
    return enCours[0];
  };
  const effacerSurlignage = () => {
    CSS.highlights?.delete('trouve');
    CSS.highlights?.delete('trouve-courant');
    ici.titre.classList.remove('trouve');
  };

  const afficher = () => {
    const q = champs.q.value;
    liste = occurrences(entrees, q, options());
    if (courant >= liste.length) courant = liste.length - 1;
    const scenes = new Set(liste.map(o => o.entree.noeud.id)).size;
    $('.position').textContent = !q.trim() ? '' : liste.length ? `${courant + 1 || '–'} sur ${liste.length}` : 'Aucun';
    $('summary').textContent = !q.trim() ? 'Tapez un mot pour chercher dans tout le tome'
      : !liste.length ? `« ${q} » n’apparaît nulle part dans ce tome`
      : `${liste.length} résultat${liste.length > 1 ? 's' : ''} dans ${scenes} ${scenes > 1 ? 'éléments' : 'élément'}`;
    $('.resultats').replaceChildren(...liste.slice(0, montres).map((o, i) => {
      const li = document.createElement('li');
      li.className = 'resultat';
      if (i === courant) li.setAttribute('aria-current', 'true');
      li.innerHTML = '<div><a href=""></a> <small></small></div>';
      const a = li.querySelector('a');
      a.dataset.i = i;
      a.textContent = titreNoeud(o.entree.ligne);
      li.querySelector('small').textContent = `· ${[tome.titre || 'Sans titre', ...o.entree.chemin.slice(0, -1)].join(' › ')}`;
      const p = document.createElement('p');
      p.className = 'extrait';
      const [avant, mot, apres] = o.extrait;
      p.append(o.zone === 'titre' ? 'Titre : ' : o.zone === 'notes' ? 'Notes : ' : '', avant, Object.assign(document.createElement('mark'), { textContent: mot }), apres);
      li.querySelector('div').append(p);
      return li;
    }));
    $('[data-r=plus]').hidden = liste.length <= montres;
    $('[data-r=plus]').textContent = `Voir les ${liste.length - montres} autres`;
    for (const b of panneau.querySelectorAll('[data-r=un], [data-r=passer], [data-r=tout], [data-r=precedent], [data-r=suivant]')) b.disabled = !liste.length;
    garder();
    return surligner();
  };

  // Aller à une place : dans l'élément ouvert on la montre, sinon on ouvre l'élément (le panneau suit).
  const aller = i => {
    if (!liste.length) return;
    courant = (i + liste.length) % liste.length;
    const o = liste[courant];
    garder();
    if (o.entree.noeud !== ici.noeud) { location.hash = ici.lien(o.entree.noeud); return; }
    if (o.zone === 'notes') ici.notes.open = true;
    const r = afficher();
    const cadre = (r ?? ici.titre).getBoundingClientRect();
    if (cadre.top < 120 || cadre.bottom > innerHeight - 40) scrollBy({ top: cadre.top - innerHeight / 3 });
    $('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  };

  // L'élément ouvert a changé par un remplacement : l'écran d'écriture se remet à jour.
  const rafraichirIci = () => {
    ici.titre.value = ici.noeud.titre;
    for (const zone of ['html', 'notes']) {
      ici.zones[zone].innerHTML = nettoyer(ici.texte[zone]);
      ici.decorer(ici.zones[zone]);
    }
    ici.apresChangement();
  };
  const enregistrer = e => stockage.lot([['put', 'noeudsManuscrit', e.noeud], ['put', 'textes', { ...e.texte, noeudId: e.noeud.id, modifieLe: Date.now() }]]);

  const remplacerUn = async () => {
    const o = liste[courant];
    if (!o) return aller(0);
    if (o.entree.noeud !== ici.noeud) return aller(courant); // d'abord la montrer
    const cible = o.zone === 'titre' ? ici.noeud : ici.texte, cle = o.zone === 'titre' ? 'titre' : o.zone;
    [cible[cle]] = remplacerZone(cible[cle], o.zone !== 'titre', champs.q.value, champs.par.value, options(), o.n);
    ici.texte.modifieLe = Date.now();
    await enregistrer(o.entree);
    rafraichirIci();
    afficher();
    aller(courant); // la place suivante a pris le même rang
  };

  const toutRemplacer = async () => {
    const [changes, total] = remplacerTout(entrees, champs.q.value, champs.par.value, options());
    if (!total) return;
    // Une version de chaque élément changé, puis tout est écrit d'un coup.
    for (const { entree, avant } of changes) await garderVersionNoeud(stockage, entree.noeud, avant, entree.texte.modifieLe ?? Date.now(), versionsMax);
    await stockage.lot(changes.flatMap(({ entree: e }) => [['put', 'noeudsManuscrit', e.noeud], ['put', 'textes', { ...e.texte, noeudId: e.noeud.id, modifieLe: Date.now() }]]));
    const ouvert = changes.some(c => c.entree.noeud === ici.noeud);
    if (ouvert) { rafraichirIci(); ici.garde(); }
    courant = -1;
    afficher();
    message(`${total} remplacement${total > 1 ? 's' : ''}`, async () => {
      for (const { entree: e, avant } of changes) {
        e.noeud.titre = avant.titre;
        Object.assign(e.texte, { html: avant.html, notes: avant.notes });
      }
      await stockage.lot(changes.flatMap(({ entree: e }) => [['put', 'noeudsManuscrit', e.noeud], ['put', 'textes', { ...e.texte, noeudId: e.noeud.id }]]));
      if (ouvert) { rafraichirIci(); ici.garde(); }
      afficher();
    });
  };

  const ouvrir = () => {
    panneau.hidden = false;
    champs.q.focus();
    champs.q.select();
    afficher();
  };
  const fermer = () => {
    panneau.hidden = true;
    etat = null;
    effacerSurlignage();
  };

  let attente;
  champs.q.addEventListener('input', () => { clearTimeout(attente); courant = -1; montres = MAX; attente = setTimeout(afficher, 150); });
  champs.par.addEventListener('input', garder);
  champs.mot.addEventListener('change', () => { courant = -1; afficher(); });
  champs.exact.addEventListener('change', () => { courant = -1; afficher(); });
  champs.q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); aller(e.shiftKey ? courant - 1 : courant + 1); } });
  champs.par.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); remplacerUn(); } });
  panneau.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); fermer(); } });
  panneau.addEventListener('click', e => {
    const lien = e.target.closest('a[data-i]');
    if (lien) { e.preventDefault(); aller(Number(lien.dataset.i)); return; }
    const r = e.target.closest('[data-r]')?.dataset.r;
    if (r === 'precedent') aller(courant - 1);
    if (r === 'suivant' || r === 'passer') aller(courant + 1);
    if (r === 'un') remplacerUn();
    if (r === 'tout') toutRemplacer();
    if (r === 'fermer') fermer();
    if (r === 'plus') { montres = Infinity; afficher(); }
  });
  // Ce qu'on tape dans l'élément ouvert est recherché à nouveau (sans bouger la place en cours).
  for (const zone of Object.values(ici.zones)) zone.addEventListener('input', () => {
    if (panneau.hidden) return;
    clearTimeout(attente);
    attente = setTimeout(afficher, 300);
  });
  ici.titre.addEventListener('input', () => { if (!panneau.hidden) afficher(); });
  addEventListener('hashchange', effacerSurlignage, { once: true });

  // Revenu d'une autre scène avec le panneau ouvert : on le rouvre tel quel, sur la même place.
  if (etat?.tomeId === tome.id) {
    champs.q.value = etat.q;
    champs.par.value = etat.par;
    champs.mot.checked = etat.mot;
    champs.exact.checked = etat.exact;
    const cible = etat.cible;
    panneau.hidden = false;
    afficher();
    courant = liste.findIndex(o => cleDe(o) === cible);
    if (courant >= 0) setTimeout(() => aller(courant));
    else afficher();
  } else etat = null;
  return { panneau, ouvrir, fermer };
}
