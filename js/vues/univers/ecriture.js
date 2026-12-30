import { ETATS, nouveauNoeud, noeudsTome, lignesPlan, titreNoeud, ecrivables, aOuvrir, motsPlan } from '../../modele/plan.js';
import { compterMots } from '../../modele/statistiques.js';
import { typesUnivers } from '../../modele/types.js';
import { fichesUnivers } from '../../modele/fiches.js';
import { cle, indexNoms } from '../../modele/liens.js';
import { editeur } from '../../ui/texte-riche.js';
import { decorerLiens } from '../../ui/liens.js';
import { dessin } from '../../ui/icones.js';
import { message } from '../../ui/message.js';
import { ouvrirUnivers } from './commun.js';
import { brancherLiens, ouvrirVersions, dateVersion } from './fiches.js';
import { mettreALaCorbeille } from '../../modele/corbeille.js';
import { lireReglages } from '../../modele/reglages.js';
import { etatNoeud, memeEtat, versionsNoeud, garderVersionNoeud } from '../../modele/versions.js';
import { htmlMenu, brancherMenu } from '../../ui/menu.js';
import { lienLecture } from './lecture.js';
import { panneauRecherche } from './remplacer.js';

export const lienEcriture = (u, tome, n) =>
  `#/univers/${encodeURIComponent(u.id)}/manuscrit/${encodeURIComponent(tome.id)}/${encodeURIComponent(n.id)}`;

// « Écrire » : ouvre le premier chapitre ou la première scène du tome ; un plan vide reçoit un premier chapitre.
export async function ecrire(stockage, u, tome) {
  const noeuds = await noeudsTome(stockage, tome.id);
  let n = ecrivables(lignesPlan(noeuds))[0]?.noeud;
  if (!n) {
    n = nouveauNoeud(tome, 'chapitre');
    await stockage.put('noeudsManuscrit', n);
  }
  location.hash = lienEcriture(u, tome, n);
}

// Écran d'écriture d'un chapitre ou d'une scène : plan léger, titre, état, texte, notes d'auteur, précédent / suivant.
export async function vueEcriture(page, { id, tomeId, noeudId }, { stockage }) {
  const u = await ouvrirUnivers(page, id, stockage, '/manuscrit');
  if (!u) return;
  const tome = await stockage.get('tomes', tomeId);
  const noeuds = tome && !tome.corbeille && tome.universId === u.id ? await noeudsTome(stockage, tome.id) : [];
  const lignes = lignesPlan(noeuds);
  const ligne = lignes.find(l => l.noeud.id === noeudId);
  if (!ligne) {
    page.insertAdjacentHTML('beforeend', '<h1>Page introuvable</h1><p>Ce chapitre ou cette scène n’existe plus.</p>');
    return;
  }
  // Une partie ne porte pas de texte : on ouvre son premier chapitre (ou on revient au tome si elle est vide).
  const urlTome = `#/univers/${encodeURIComponent(u.id)}/manuscrit/${encodeURIComponent(tome.id)}`;
  if (ligne.noeud.sorte === 'partie') {
    const l = aOuvrir(noeudId, lignes);
    location.replace(l ? lienEcriture(u, tome, l.noeud) : urlTome);
    if (!l) message('Cette partie est vide');
    return;
  }
  const noeud = ligne.noeud;
  const texte = await stockage.get('textes', noeud.id) ?? { noeudId: noeud.id, html: '' };
  const [types, fiches, mots] = await Promise.all([typesUnivers(stockage, u.id), fichesUnivers(stockage, u.id), motsPlan(stockage, lignes)]);
  const index = indexNoms(fiches);
  const trouver = nom => index.get(cle(nom));
  const suite = ecrivables(lignes);
  const i = suite.indexOf(ligne);
  const [avant, apres] = [suite[i - 1], suite[i + 1]];
  const court = l => l.noeud.sorte === 'chapitre' ? `Chapitre ${l.numero}` : titreNoeud(l);

  // Fil d'Ariane : univers › tome › parties et chapitres au-dessus › élément ouvert.
  const parents = [];
  for (let p = noeuds.find(n => n.id === noeud.parentId); p; p = noeuds.find(n => n.id === p.parentId)) parents.unshift(p);
  const fil = page.querySelector('.fil');
  fil.innerHTML = '<a href="#/">Mes univers</a> › <a></a> › <a></a>';
  const [, lienU, lienT] = fil.querySelectorAll('a');
  lienU.href = `#/univers/${encodeURIComponent(u.id)}`;
  lienU.textContent = u.nom || 'Sans nom';
  lienT.href = urlTome;
  lienT.textContent = tome.titre || 'Sans titre';
  for (const l of [...parents.map(p => lignes.find(l => l.noeud === p)), ligne]) fil.append(' › ', court(l));

  page.insertAdjacentHTML('beforeend', `<div class="ecriture">
      <div class="voile" data-action="fermer"></div>
      <aside class="plan-leger" aria-label="Plan du tome">
        <div class="tete-plan"><h2>Plan</h2><button type="button" class="fermer-plan" data-action="fermer">Fermer</button></div>
        <ul></ul>
        <a class="organiser" href="${urlTome}">Organiser le plan</a>
        <a class="organiser lire-ici" href="${lienLecture(u, tome, noeud)}">Lire d’ici</a>
      </aside>
      <article>
        <button type="button" class="ouvrir-plan" data-action="ouvrir" aria-expanded="false">${dessin('vue-liste')}Plan</button>
        ${noeud.sorte === 'chapitre' ? `<small class="numero-chapitre">Chapitre ${ligne.numero}</small>` : ''}
        <div class="tete-ecriture">
          <input class="titre-ecriture" autocomplete="off" aria-label="Titre">
          <select class="etat ${noeud.etat}" aria-label="État">${Object.entries(ETATS).map(([k, libelle]) =>
            `<option value="${k}"${k === noeud.etat ? ' selected' : ''}>${libelle}</option>`).join('')}</select>
          <span class="etat-enregistrement" aria-live="polite"></span>
          ${htmlMenu([['rechercher', 'loupe', 'Rechercher et remplacer'], ['versions', 'horloge', 'Versions'], 'trait', ['corbeille', 'poubelle', 'Mettre à la corbeille', 'danger']])}
        </div>
        <div class="zone-texte"></div>
        <div class="compteur" aria-live="off"></div>
        <details class="carte secrets"${texte.notes ? ' open' : ''}>
          <summary><svg class="icone" aria-hidden="true"><use href="icones/types.svg#key"></use></svg> Notes d’auteur</summary>
          <div class="zone-secrets"></div>
        </details>
        <nav class="suivants" aria-label="Chapitres et scènes voisins"></nav>
      </article>
    </div>`);
  const $ = s => page.querySelector(s);

  // Plan léger : chapitres et scènes avec leur état ; une partie mène à son premier chapitre.
  $('.plan-leger ul').replaceChildren(...lignes.map(l => {
    const li = document.createElement('li');
    li.innerHTML = `<a class="${l.noeud.sorte}" style="--niveau:${l.niveau}">${l.noeud.sorte === 'partie' ? ''
      : `<span class="etat ${l.noeud.etat}" title="${ETATS[l.noeud.etat]}"></span>`}<span></span></a>`;
    const a = li.firstChild;
    a.href = lienEcriture(u, tome, l.noeud);
    a.lastChild.textContent = titreNoeud(l);
    if (l === ligne) a.setAttribute('aria-current', 'page');
    return li;
  }));
  const lienActuel = $('.plan-leger [aria-current]');

  $('.suivants').innerHTML = [[avant, '← Précédent', ''], [apres, 'Suivant →', 'apres']].map(([l, sens, cls]) =>
    l ? `<a class="${cls}" href="${lienEcriture(u, tome, l.noeud)}"><small>${sens}</small><span></span></a>` : '').join('');
  [avant, apres].filter(Boolean).forEach((l, k) => { $('.suivants').children[k].lastChild.textContent = titreNoeud(l); });

  // Tout s'enregistre à chaque modification.
  let minuterie;
  const signaler = async promesse => {
    clearTimeout(minuterie);
    await promesse;
    $('.etat-enregistrement').textContent = 'Enregistré';
    minuterie = setTimeout(() => { $('.etat-enregistrement').textContent = ''; }, 2000);
  };
  const enregistrerTexte = () => { texte.modifieLe = Date.now(); return signaler(stockage.put('textes', texte)); };
  const enregistrerNoeud = () => signaler(stockage.put('noeudsManuscrit', noeud));

  const titre = $('.titre-ecriture');
  titre.value = noeud.titre;
  titre.placeholder = noeud.sorte === 'chapitre' ? 'Titre (facultatif)' : 'Titre de la scène';
  titre.addEventListener('input', () => {
    noeud.titre = titre.value.trim();
    lienActuel.lastChild.textContent = titreNoeud(ligne);
    if (noeud.sorte === 'scene') fil.lastChild.textContent = titreNoeud(ligne);
    enregistrerNoeud();
  });
  $('.tete-ecriture select').addEventListener('change', e => {
    noeud.etat = e.target.value;
    e.target.className = `etat ${noeud.etat}`;
    Object.assign(lienActuel.querySelector('.etat'), { className: `etat ${noeud.etat}`, title: ETATS[noeud.etat] });
    enregistrerNoeud();
  });

  const decorer = racine => decorerLiens(racine, trouver);
  editeur($('.zone-texte'), texte.html, html => { texte.html = html; enregistrerTexte(); }, { nom: 'Texte', decorer });
  // « Commencez à écrire » tant que le texte est vide (un séparateur compte comme du contenu).
  const zone = $('.zone-texte .texte-riche');
  const vide = () => zone.classList.toggle('vide', !zone.textContent.trim() && !zone.querySelector('hr'));
  zone.addEventListener('input', vide);
  vide();
  editeur($('.zone-secrets'), texte.notes, html => { texte.notes = html; enregistrerTexte(); },
    { barre: false, nom: 'Notes d’auteur', decorer });
  brancherLiens(page, [$('.zone-texte'), $('.zone-secrets')], { stockage, u, types, liste: fiches, trouver });

  // Compteur : mots de l'élément ouvert, de son chapitre et du tome (les autres textes sont comptés une fois, à l'ouverture).
  const chapitre = noeud.sorte === 'chapitre'
    ? (lignes.some(l => l.noeud.parentId === noeud.id) ? ligne : null) // un chapitre sans scène : son total = ses mots
    : [...parents].reverse().map(p => lignes.find(l => l.noeud === p)).find(l => l?.noeud.sorte === 'chapitre');
  const propres = compterMots(texte.html);
  const totalTome = lignes.filter(l => l.niveau === 0).reduce((t, l) => t + mots.get(l.noeud.id), 0);
  const nombre = n => n.toLocaleString('fr');
  const compter = () => {
    const ecart = compterMots(texte.html) - propres;
    const tomeN = totalTome + ecart;
    $('.compteur').innerHTML = [`${nombre(propres + ecart)} mot${propres + ecart > 1 ? 's' : ''}`,
      chapitre && `Chapitre ${chapitre.numero} : ${nombre(mots.get(chapitre.noeud.id) + ecart)}`,
      `Tome : ${nombre(tomeN)}${tome.objectif ? ` sur ${nombre(tome.objectif)}` : ''}`].filter(Boolean).map(t => `<span>${t}</span>`).join('')
      + (tome.objectif ? `<div class="progression"><i style="width:${Math.min(100, tomeN / tome.objectif * 100)}%"></i></div>` : '');
  };
  compter();
  zone.addEventListener('input', compter);

  // Mode sans distraction : titre et texte seuls, vrai plein écran si le navigateur le permet (pas sur iPhone).
  const corps = document.body;
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'plein-ecran';
  bouton.textContent = 'Plein écran';
  $('.barre-texte').insertBefore(bouton, $('.annuler-retablir'));
  let minuterieBarre;
  const montrer = () => {
    corps.classList.add('montre');
    clearTimeout(minuterieBarre);
    minuterieBarre = setTimeout(() => corps.classList.remove('montre'), 2500);
  };
  const entrer = () => {
    corps.classList.add('sans-distraction');
    bouton.textContent = 'Quitter';
    document.documentElement.requestFullscreen?.().catch(() => {}); // refusé : l'appli se fait discrète quand même
    zone.focus();
  };
  const quitter = () => {
    if (!corps.classList.contains('sans-distraction')) return;
    corps.classList.remove('sans-distraction', 'montre');
    bouton.textContent = 'Plein écran';
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  bouton.addEventListener('click', () => corps.classList.contains('sans-distraction') ? quitter() : entrer());
  const echap = e => { if (e.key === 'Escape' && !e.defaultPrevented) quitter(); };
  const sortiePleinEcran = () => { if (!document.fullscreenElement) quitter(); };
  const bouge = () => { if (corps.classList.contains('sans-distraction')) montrer(); };
  const touche = e => { if (e.touches[0]?.clientY < 80) bouge(); };
  const tape = () => { clearTimeout(minuterieBarre); corps.classList.remove('montre'); };
  const ecouteurs = [['keydown', echap], ['fullscreenchange', sortiePleinEcran], ['mousemove', bouge], ['touchstart', touche]];
  ecouteurs.forEach(([type, f]) => document.addEventListener(type, f));
  zone.addEventListener('keydown', tape);
  // En quittant la page : on sort du mode et on retire les écouteurs posés sur tout le document.
  addEventListener('hashchange', () => {
    quitter();
    ecouteurs.forEach(([type, f]) => document.removeEventListener(type, f));
  }, { once: true });

  // Versions : en quittant la page (ou l'appli) et toutes les 10 minutes, l'état précédent est gardé s'il a changé.
  const { versionsMax } = await lireReglages(stockage);
  let depart = etatNoeud(noeud, texte);
  let dateDepart = texte.modifieLe ?? noeud.creeLe ?? Date.now();
  const garderSiChange = async () => {
    const maintenant = etatNoeud(noeud, texte);
    if (memeEtat(depart, maintenant)) return;
    const [etatGarde, dateGardee] = [depart, dateDepart];
    [depart, dateDepart] = [maintenant, Date.now()];
    await garderVersionNoeud(stockage, noeud, etatGarde, dateGardee, versionsMax);
  };
  const siCachee = () => { if (document.visibilityState === 'hidden') garderSiChange(); };
  const minuterieVersions = setInterval(garderSiChange, 10 * 60 * 1000);
  document.addEventListener('visibilitychange', siCachee);
  addEventListener('hashchange', () => {
    clearInterval(minuterieVersions);
    document.removeEventListener('visibilitychange', siCachee);
    garderSiChange();
  }, { once: true });
  const reafficher = () => dispatchEvent(new HashChangeEvent('hashchange'));
  const nomCourt = titreNoeud(ligne);

  // Menu « trois points » : versions, corbeille.
  // Rechercher et remplacer dans tout le tome (menu trois points, ou Ctrl+F).
  const recherche = await panneauRecherche(page, { stockage, tome, lignes, versionsMax, ici: {
    noeud, texte, titre, notes: $('.secrets'), decorer,
    zones: { html: zone, notes: $('.zone-secrets .texte-riche') },
    apresChangement: () => { lienActuel.lastChild.textContent = titreNoeud(ligne); vide(); compter(); },
    garde: () => { depart = etatNoeud(noeud, texte); },
    lien: n => lienEcriture(u, tome, n),
  } });
  $('.tete-ecriture').after(recherche.panneau);
  const ctrlF = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); recherche.ouvrir(); }
    else if (e.key === 'Escape' && !recherche.panneau.hidden && !e.defaultPrevented) { e.preventDefault(); recherche.fermer(); }
  };
  document.addEventListener('keydown', ctrlF);
  addEventListener('hashchange', () => document.removeEventListener('keydown', ctrlF), { once: true });

  brancherMenu($('.tete-ecriture .ancre-menu'), async action => {
    if (action === 'rechercher') recherche.ouvrir();
    if (action === 'versions') {
      const motsDe = e => compterMots(e.html);
      ouvrirVersions(page, {
        titre: nomCourt, actuel: etatNoeud(noeud, texte), versions: await versionsNoeud(stockage, noeud.id),
        info: (v, prec) => {
          const n = motsDe(v.etat);
          return `${v.date ? '' : 'en cours · '}${nombre(n)} mot${n > 1 ? 's' : ''}${v.date && !prec ? ' (première version)' : ''}`;
        },
        ecart: (v, prec) => prec ? motsDe(v.etat) - motsDe(prec.etat) : null,
        detail: e => `${nombre(motsDe(e))} mot${motsDe(e) > 1 ? 's' : ''}`,
        nom: e => e.titre || nomCourt, texte: e => e.html,
        vide: 'Aucune ancienne version pour l’instant : une version est gardée quand vous quittez la page après avoir écrit, et toutes les 10 minutes d’écriture.',
      }, async (etat, date) => {
        // Revenir à une version : l'état actuel est d'abord gardé, rien n'est perdu.
        const actuel = etatNoeud(noeud, texte);
        const appliquer = async e => {
          noeud.titre = e.titre;
          Object.assign(texte, { html: e.html, notes: e.notes, modifieLe: Date.now() });
          depart = etatNoeud(noeud, texte);
          await stockage.lot([['put', 'noeudsManuscrit', noeud], ['put', 'textes', texte]]);
          reafficher();
        };
        await garderVersionNoeud(stockage, noeud, actuel, texte.modifieLe ?? Date.now(), versionsMax);
        await appliquer(etat);
        message(`Version rétablie : ${dateVersion(date).toLowerCase()}`, () => appliquer(actuel));
      });
    }
    if (action === 'corbeille') {
      await mettreALaCorbeille(stockage, 'noeud', noeud);
      location.hash = urlTome;
      message(`« ${nomCourt} » mis${noeud.sorte === 'chapitre' ? '' : 'e'} à la corbeille`, async () => {
        await stockage.put('noeudsManuscrit', noeud);
        location.hash = lienEcriture(u, tome, noeud);
      });
    }
  });

  // Téléphone : le plan est un panneau qu'on ouvre et ferme.
  const ouvrir = $('.ouvrir-plan');
  page.addEventListener('click', e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action !== 'ouvrir' && action !== 'fermer') return;
    page.querySelector('.ecriture').classList.toggle('plan-ouvert', action === 'ouvrir');
    ouvrir.setAttribute('aria-expanded', action === 'ouvrir');
    (action === 'ouvrir' ? lienActuel : ouvrir).focus();
  });
  page.addEventListener('keydown', e => {
    if (e.key === 'Escape' && page.querySelector('.plan-ouvert')) $('.fermer-plan').click();
  });
}
