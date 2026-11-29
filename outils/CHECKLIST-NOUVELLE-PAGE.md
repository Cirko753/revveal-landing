# Check-list : créer ou refaire une page de revveal.net

Ce qui se mesure est vérifié **tout seul** avant chaque commit (partie 3) : le
commit est bloqué tant qu'il reste une erreur. Cette liste couvre le reste,
ce qu'un script ne peut pas juger.

Origine : les 17 astuces SEO du Dev Ultime (vidéo TikTok du 28/11/2026),
appliquées à notre site, plus nos propres règles. Le plan d'ensemble est dans
le dépôt de l'app : `.agents/seo/plan-seo.md`.

---

## 1. Avant d'écrire : le mot-clé

- [ ] **Une page = une recherche précise.** Écrire la phrase visée en commentaire
      en haut du fichier, avec son volume et sa source :
      `<!-- Mot-clé : « calcul taux d'engagement tiktok » (170/mois, Ubersuggest, 14/11/2026) -->`
- [ ] Le volume est mesuré (Ubersuggest ou Planificateur de mots clés Google) et
      noté dans `.agents/seo/ubersuggest-resultats.md` (dépôt de l'app). Sans
      volume connu, la page doit avoir une autre raison d'exister (preuve pour la
      prospection, par exemple) : l'écrire aussi.
- [ ] **Autocomplétion Google** : taper la phrase dans Google et noter ce qu'il
      propose, puis la même chose avec un **joker** `*` au milieu
      (`comment * un influenceur tiktok`, `taux d'engagement * tiktok`).
- [ ] **Les vraies questions** : réponses des prospects (email, LinkedIn),
      « Autres questions posées » de Google, commentaires LinkedIn. Elles sont
      rassemblées dans `.agents/seo/questions.md`. La page répond à 3 à 5 d'entre
      elles.
- [ ] Regarder les 3 premiers résultats Google sur la phrase : ce qu'ils disent,
      ce qui leur manque. Notre angle, c'est presque toujours **nos chiffres**.
- [ ] Une page qui vise une recherche d'achat (« trouver des influenceurs »…) est
      une **page de vente**, pas un cours qui fait la promotion des autres outils.

## 2. En écrivant

- [ ] **Titre** (`<title>`) : le mot-clé au début, 60 caractères au plus avant
      « — Revveal ». Ajouter si ça a du sens :
      - un **chiffre** (« Top 30 », « 3 tailles », « dès 49 € ») ;
      - une **date** si le contenu est daté (« 2026 », « édition de novembre ») ;
      - un **lieu** si les chiffres portent sur un pays (« France », « françaises »).
- [ ] **Description** : 120 à 155 caractères, avec le mot-clé et un chiffre, qui
      donne envie de cliquer.
- [ ] **Un seul H1**, qui reprend le mot-clé. Les **H2** reprennent les questions
      trouvées en 1, avec leurs mots.
- [ ] **Sommaire** en haut de tout guide de plus de ~1 200 mots :
      `<nav class="page-toc" aria-label="Sommaire">` (styles dans
      `insights.css`, modèle sur `fr/taux-engagement-tiktok-beaute.html`) avec
      des liens vers les `id` des sections ; `Contents` sur une page anglaise.
- [ ] **Images** : un `alt` qui décrit l'image avec le mot-clé, `width` et
      `height`, un nom de fichier parlant (`ecart-sponsorise-beaute.png`, pas
      `img1.png`).
- [ ] **Liens sortants** vers nos autres pages, posés sur un mot-clé
      (« calculer le taux d'engagement TikTok »), jamais sur « cliquez ici ».
- [ ] **Liens entrants** : 2 ou 3 pages existantes qui parlent du sujet reçoivent
      un lien vers la nouvelle page **dans leur texte** (le pied de page ne
      suffit pas).
- [ ] **Données structurées** : `Article` pour un guide, `WebApplication` pour un
      calculateur, `ItemList` pour une liste, `FAQPage` si la page a une FAQ,
      `Dataset` pour une page de chiffres (baromètre, repères), avec
      `datePublished` et `dateModified`. Auteur : `Revveal` (Organization),
      jamais un nom de personne (décision d'Arthur du 29/11/2026). Jamais de
      note ni d'avis inventés.
- [ ] **Fil d'Ariane** (`BreadcrumbList`, bloc à part dans le `<head>`) :
      Revveal → la page, ou Revveal → page parente → la page pour une archive.
      Copier le bloc d'une page voisine et changer le nom et l'adresse.
- [ ] **Comparatif** avec un concurrent : seulement des faits vérifiables, datés,
      avec leur source, rien de dénigrant (c'est puni par la loi).
- [ ] **Nos règles** :
      - aucun nombre de créateurs d'une niche, nulle part ;
      - jamais « 35 posts » dans le texte vendeur (seulement dans l'encadré méthode) ;
      - listes de créateurs : plus de 500 000 abonnés, infos publiques du profil,
        jamais nos analyses ;
      - tout chiffre passe le test « comment l'acheteur le lit ».
- [ ] **Version anglaise** ? Si oui, même groupe de langues dans les deux pages
      (`<link rel="alternate" hreflang>`) et dans le sitemap, `x-default` = anglais.

## 3. Avant de committer (automatique)

Le hook `.githooks/pre-commit` lance `node outils/seo-check.mjs --staged` sur les
pages du commit. Il vérifie : titre, description, H1, adresse canonique sans
`.html`, langue, balises de partage, `alt` des images, données structurées
lisibles, fil d'Ariane, liens cassés ou en `.html`, liens « cliquez ici », page
orpheline, liens dans le texte des autres pages (tout ce qui est dans `<main>`,
menus exclus), sommaire des longs guides, présence dans le sitemap, langues
réciproques, cohérence des dates.
**Une ERREUR bloque le commit** ; les avertissements s'affichent seulement.

À faire à la main, le script le rappelle s'il manque quelque chose :
- [ ] ajouter la page au `sitemap.xml` (`lastmod` = date du jour) et au pied de
      page de sa langue ;
- [ ] page modifiée : `lastmod` du sitemap et `dateModified` à la date du jour,
      seulement si le contenu a vraiment changé.

Tout vérifier d'un coup : `node outils/seo-check.mjs`.
Le hook est actif sur ce poste grâce à `git config core.hooksPath .githooks`
(à refaire une fois si le dépôt est cloné ailleurs).

## 4. Après la mise en ligne

- [ ] **Search Console → Inspection de l'URL → « Demander une indexation »**
      (Arthur). Bing est prévenu tout seul (Crawler Hints de Cloudflare).
- [ ] Noter la page, son mot-clé et la date dans le suivi SEO (mémoire
      `seo-suivi`). Relever sa position et ses affichages **4 semaines plus tard**.
- [ ] Un post LinkedIn avec le lien (Arthur), et le lien partout où il sert
      (fiches d'annuaires, réponses aux prospects).

## 5. Rappels datés

- **Janvier** : passer les titres datés à la nouvelle année (« 2026 » → « 2027 »)
  en mettant les chiffres à jour, ou retirer la date.
- **Nouvelle édition du baromètre** : l'ancienne devient une archive
  (`…-<mois>-<année>`), liée depuis la nouvelle.
