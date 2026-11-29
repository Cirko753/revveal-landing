#!/usr/bin/env node
// Vérification SEO des pages de revveal.net (Node 20, sans dépendance).
//
// Pourquoi : chaque nouvelle page doit cocher les mêmes cases (titre,
// description, canonique, sitemap, liens internes, données structurées…).
// Une liste qu'on relit finit par être oubliée ; ce script, lui, est lancé
// tout seul avant chaque commit par .githooks/pre-commit et BLOQUE le commit
// s'il trouve une ERREUR dans une page modifiée.
//
//   node outils/seo-check.mjs              toutes les pages
//   node outils/seo-check.mjs --staged     les pages du commit en cours (le hook)
//   node outils/seo-check.mjs fr/x.html    ces pages-là
//
// ERREUR    = bloque le commit.
// ATTENTION = à regarder, ne bloque pas.
// Ce qu'un script ne peut pas juger (choix du mot-clé, texte, demande
// d'indexation…) est dans outils/CHECKLIST-NOUVELLE-PAGE.md.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://www.revveal.net";
const HOSTS = new Set(["www.revveal.net", "revveal.net"]);
// Dossiers jamais publiés (voir .assetsignore) : on n'y cherche pas de pages.
const IGNORED_DIRS = new Set([".git", ".githooks", ".wrangler", "node_modules", "outils"]);

const TITLE_MIN = 20;
const TITLE_MAX = 65; // Google coupe vers 600 px, soit environ 60 caractères
const DESC_MIN = 70;
const DESC_MAX = 160;
const TOC_MIN_WORDS = 1200; // au-delà, un guide a besoin d'un sommaire
const MIN_CONTEXT_LINKS = 2; // liens vers la page DANS le texte d'autres pages

// Pages dispensées de certains contrôles : l'accueil (on y arrive par le logo
// et le menu), les pages légales, et les éditions archivées d'une page datée
// (ex. barometre-…-octobre-2026), reliées depuis l'édition courante seulement.
const MONTHS = "janvier|fevrier|février|mars|avril|mai|juin|juillet|aout|août|septembre|octobre|novembre|decembre|décembre|january|february|march|april|may|june|july|august|september|october|november|december";
const isHome = (f) => f === "index.html" || /(^|\/)index\.html$/.test(f);
const isLegal = (f) => /(^|\/)(terms|privacy)\.html$/.test(f);
const isArchive = (f) => new RegExp(`-(${MONTHS})-\\d{4}\\.html$`).test(f);

// Textes de lien qui ne disent rien à Google : le lien doit porter le mot-clé.
const GENERIC_ANCHORS = new Set([
  "ici", "cliquez ici", "clique ici", "en savoir plus", "lire la suite",
  "voir plus", "plus", "lire", "voir", "suite", "ce lien", "lien",
  "here", "click here", "read more", "learn more", "more", "see more",
  "this link", "link",
]);

// ---------------------------------------------------------------- outils

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (IGNORED_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (name.endsWith(".html")) out.push(relative(ROOT, path).split("\\").join("/"));
  }
  return out.sort();
}

// Fichier -> adresse publique (Cloudflare sert les pages sans extension).
function urlOf(file) {
  if (file === "index.html") return `${SITE}/`;
  if (file.endsWith("/index.html")) return `${SITE}/${file.slice(0, -"index.html".length)}`;
  return `${SITE}/${file.slice(0, -".html".length)}`;
}

// Chemin d'adresse (/fr/methode) -> fichier (fr/methode.html), ou null.
function fileOfPath(pathname, files) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { p = pathname; }
  p = p.replace(/^\/+/, "");
  if (p === "") return files.has("index.html") ? "index.html" : null;
  if (p.endsWith("/")) return files.has(`${p}index.html`) ? `${p}index.html` : null;
  if (files.has(`${p}.html`)) return `${p}.html`;
  if (files.has(`${p}/index.html`)) return `${p}/index.html`;
  if (files.has(p)) return p;
  return null;
}

function attrs(tag) {
  const out = {};
  const body = tag.replace(/^<\s*[\w-]+/, "").replace(/\/?\s*>$/, "");
  const re = /([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(body))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return out;
}

const tagsOf = (html, name) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => attrs(m[0]));

function decode(s) {
  return s
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&laquo;/g, "«").replace(/&raquo;/g, "»").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

const plain = (html) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function typesIn(node, out = new Set()) {
  if (Array.isArray(node)) node.forEach((n) => typesIn(n, out));
  else if (node && typeof node === "object") {
    const t = node["@type"];
    if (typeof t === "string") out.add(t);
    else if (Array.isArray(t)) t.forEach((x) => out.add(x));
    Object.values(node).forEach((v) => typesIn(v, out));
  }
  return out;
}

function findTyped(node, test, out = []) {
  if (Array.isArray(node)) node.forEach((n) => findTyped(n, test, out));
  else if (node && typeof node === "object") {
    const t = [].concat(node["@type"] ?? []);
    if (t.some(test)) out.push(node);
    Object.values(node).forEach((v) => findTyped(v, test, out));
  }
  return out;
}
const findArticles = (node) => findTyped(node, (x) => /Article$/.test(x));
const findCrumbs = (node) => findTyped(node, (x) => x === "BreadcrumbList");

// --------------------------------------------------------------- sitemap

function readSitemap() {
  const path = join(ROOT, "sitemap.xml");
  if (!existsSync(path)) return null;
  const xml = readFileSync(path, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const entries = new Map();
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = m[1];
    const loc = block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/)?.[1];
    if (!loc) continue;
    const lastmod = block.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/)?.[1] ?? null;
    const alternates = [...block.matchAll(/<xhtml:link\b[^>]*>/g)]
      .map((t) => attrs(t[0]))
      .filter((a) => a.hreflang && a.href)
      .map((a) => ({ lang: a.hreflang, href: a.href }));
    entries.set(loc, { loc, lastmod, alternates });
  }
  return entries;
}

// ------------------------------------------------------------- une page

function analyse(file) {
  const raw = readFileSync(join(ROOT, file), "utf8");
  const html = raw.replace(/<!--[\s\S]*?-->/g, "");
  const jsonLd = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => m[1]);
  const visible = html.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  const head = visible.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? "";
  const body = visible.match(/<body\b[\s\S]*<\/body>/i)?.[0] ?? visible;
  // Le texte de la page : ce qui est dans <main>, sans les menus (<nav>, le
  // sommaire compris). Les <header> d'une section, dans <main>, sont du texte
  // de page : un lien posé dans une introduction compte. Sans <main>, le corps
  // sans l'en-tête ni le pied de page du site.
  const main = body.match(/<main\b[\s\S]*?<\/main>/i)?.[0];
  const content = (main ?? body
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, " ")
    .replace(/<header\b[\s\S]*?<\/header>/gi, " "))
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, " ");

  const metas = tagsOf(head, "meta");
  const metaBy = (key, value) => metas.find((a) => (a[key] ?? "").toLowerCase() === value)?.content;
  const links = tagsOf(head, "link");

  const anchors = (part) =>
    [...part.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({
      attrs: attrs(`<a ${m[1]}>`),
      text: plain(m[2]),
    }));

  return {
    file,
    url: urlOf(file),
    lang: html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1] ?? null,
    title: decode(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim(),
    description: decode(metaBy("name", "description") ?? "").trim(),
    robots: (metaBy("name", "robots") ?? "").toLowerCase(),
    canonical: links.find((l) => (l.rel ?? "").toLowerCase() === "canonical")?.href ?? null,
    hreflangs: links
      .filter((l) => (l.rel ?? "").toLowerCase() === "alternate" && l.hreflang)
      .map((l) => ({ lang: l.hreflang, href: l.href })),
    og: Object.fromEntries(
      ["og:title", "og:description", "og:url", "og:image"].map((k) => [k, metaBy("property", k)]),
    ),
    h1: (body.match(/<h1\b/gi) ?? []).length,
    h2: (body.match(/<h2\b/gi) ?? []).length,
    words: plain(content).split(" ").filter(Boolean).length,
    hasToc:
      /\bid=["']sommaire["']|class=["'][^"']*\b(sommaire|toc)\b/i.test(body) ||
      /<nav\b[^>]*aria-label=["'](sommaire|sur cette page|contents|table of contents|on this page)["']/i.test(body),
    images: tagsOf(body, "img"),
    jsonLd,
    allLinks: anchors(body),
    contextLinks: anchors(content),
  };
}

// --------------------------------------------------------------- contrôle

function internalTarget(href, page, files) {
  if (!href || href.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(href)) return null;
  let url;
  try { url = new URL(href, page.url); } catch { return { broken: true, href }; }
  if (!/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname)) return null;
  const file = fileOfPath(url.pathname, files);
  const asset = !file && existsSync(join(ROOT, decodeURIComponent(url.pathname).replace(/^\/+/, "")));
  return { href, pathname: url.pathname, file, asset };
}

function main() {
  const args = process.argv.slice(2);
  const staged = args.includes("--staged");
  const all = walk(ROOT);
  const files = new Set(all);

  let targets;
  let added = [];
  let sitemapTouched = true;
  if (staged) {
    const list = (filter) =>
      execSync(`git diff --cached --name-only --diff-filter=${filter}`, { cwd: ROOT, encoding: "utf8" })
        .split("\n").map((s) => s.trim()).filter(Boolean);
    const changed = list("ACMR");
    targets = changed.filter((f) => f.endsWith(".html") && files.has(f));
    added = list("A").filter((f) => f.endsWith(".html") && files.has(f));
    sitemapTouched = changed.includes("sitemap.xml");
    if (!targets.length && !sitemapTouched) process.exit(0);
  } else {
    const asked = args.filter((a) => !a.startsWith("--")).map((a) => a.split("\\").join("/"));
    targets = asked.length ? asked.filter((f) => files.has(f)) : all;
    for (const f of asked) if (!files.has(f)) console.log(`(page introuvable, ignorée : ${f})`);
  }

  const pages = new Map(all.map((f) => [f, analyse(f)]));
  const sitemap = readSitemap();
  const problems = new Map(); // fichier -> [{level, msg}]
  const add = (file, level, msg) => {
    if (!problems.has(file)) problems.set(file, []);
    problems.get(file).push({ level, msg });
  };

  // Liens entrants : tous les liens, et ceux placés dans le texte.
  const incoming = new Map(all.map((f) => [f, { any: 0, context: 0 }]));
  for (const page of pages.values()) {
    const seen = new Set();
    for (const a of page.allLinks) {
      const t = internalTarget(a.attrs.href, page, files);
      if (t?.file && t.file !== page.file && !seen.has(t.file)) {
        seen.add(t.file);
        incoming.get(t.file).any++;
      }
    }
    const seenContext = new Set();
    for (const a of page.contextLinks) {
      const t = internalTarget(a.attrs.href, page, files);
      if (t?.file && t.file !== page.file && !seenContext.has(t.file)) {
        seenContext.add(t.file);
        incoming.get(t.file).context++;
      }
    }
  }

  const titles = new Map();
  const descriptions = new Map();
  for (const p of pages.values()) {
    if (p.title) titles.set(p.title, [...(titles.get(p.title) ?? []), p.file]);
    if (p.description) descriptions.set(p.description, [...(descriptions.get(p.description) ?? []), p.file]);
  }

  for (const file of targets) {
    const p = pages.get(file);
    const E = (m) => add(file, "ERREUR", m);
    const W = (m) => add(file, "ATTENTION", m);
    const noindex = p.robots.includes("noindex");
    const expectedLang = file.startsWith("fr/") ? "fr" : "en";

    // Langue
    if (!p.lang) E("pas d'attribut lang sur <html>");
    else if (!p.lang.toLowerCase().startsWith(expectedLang)) W(`lang="${p.lang}" alors que la page est dans ${expectedLang === "fr" ? "fr/" : "la racine (anglais)"}`);

    // Titre et description
    if (!p.title) E("pas de <title>");
    else {
      if (p.title.length > TITLE_MAX) W(`titre de ${p.title.length} caractères (Google coupe vers 60) : mettre le mot-clé au début`);
      if (p.title.length < TITLE_MIN) W(`titre très court (${p.title.length} caractères)`);
      const same = titles.get(p.title).filter((f) => f !== file);
      if (same.length) E(`même titre que ${same.join(", ")}`);
    }
    if (!p.description) E('pas de <meta name="description">');
    else {
      if (p.description.length > DESC_MAX) W(`description de ${p.description.length} caractères (au-delà de ~${DESC_MAX}, Google la coupe)`);
      if (p.description.length < DESC_MIN) W(`description courte (${p.description.length} caractères)`);
      const same = descriptions.get(p.description).filter((f) => f !== file);
      if (same.length) W(`même description que ${same.join(", ")}`);
    }

    // Titres de section
    if (p.h1 === 0) E("pas de <h1>");
    if (p.h1 > 1) W(`${p.h1} balises <h1> (une seule attendue)`);

    // Adresse canonique
    if (!noindex) {
      if (!p.canonical) E('pas de <link rel="canonical">');
      else if (p.canonical.endsWith(".html")) E(`canonique en .html : ${p.canonical}`);
      else if (p.canonical !== p.url) E(`canonique ${p.canonical} au lieu de ${p.url}`);
    }

    // Aperçu de partage (LinkedIn, etc.)
    const missingOg = Object.entries(p.og).filter(([, v]) => !v).map(([k]) => k);
    if (missingOg.length) W(`balises de partage absentes : ${missingOg.join(", ")}`);
    if (p.og["og:url"] && p.canonical && p.og["og:url"] !== p.canonical) W(`og:url (${p.og["og:url"]}) différent de la canonique`);

    // Images
    const noAlt = p.images.filter((i) => !("alt" in i));
    const emptyAlt = p.images.filter((i) => "alt" in i && !i.alt.trim());
    const noSize = p.images.filter((i) => !i.width || !i.height);
    if (noAlt.length) E(`${noAlt.length} image(s) sans attribut alt (ex. ${noAlt[0].src ?? "?"})`);
    if (emptyAlt.length) W(`${emptyAlt.length} image(s) avec un alt vide : le décrire avec les mots-clés, sauf image purement décorative`);
    if (noSize.length) W(`${noSize.length} image(s) sans width/height (la page saute au chargement)`);

    // Données structurées
    const types = new Set();
    const crumbs = [];
    for (const block of p.jsonLd) {
      let data;
      try { data = JSON.parse(block); } catch (e) { E(`données structurées illisibles (JSON invalide) : ${e.message}`); continue; }
      typesIn(data, types);
      crumbs.push(...findCrumbs(data));
      for (const art of findArticles(data)) {
        if (!art.datePublished || !art.dateModified) W(`${art["@type"]} sans datePublished ou dateModified`);
        if (art.headline && art.headline.length > 110) W(`headline de ${art.headline.length} caractères (110 max. pour Google)`);
        const entry = sitemap?.get(p.url);
        if (art.dateModified && entry?.lastmod && art.dateModified !== entry.lastmod)
          W(`dateModified (${art.dateModified}) ≠ lastmod du sitemap (${entry.lastmod}) : mettre les deux à la date du dernier vrai changement`);
      }
    }
    if (!noindex && !p.jsonLd.length && !isLegal(file)) W("aucune donnée structurée (Article, WebApplication, FAQPage…)");

    // Fil d'Ariane : chaque page sauf l'accueil, chaque étape mène à une page
    // du site, la dernière est la page elle-même.
    if (!noindex && !isHome(file) && !crumbs.length)
      W("pas de fil d'Ariane (BreadcrumbList) dans les données structurées");
    for (const crumb of crumbs) {
      const items = [].concat(crumb.itemListElement ?? []);
      items.forEach((it, i) => {
        const href = typeof it.item === "string" ? it.item : it.item?.["@id"];
        if (!it.name) E(`fil d'Ariane : l'étape ${i + 1} n'a pas de nom`);
        if (it.position !== i + 1) E(`fil d'Ariane : l'étape ${i + 1} porte la position ${it.position}`);
        if (!href) { if (i < items.length - 1) E(`fil d'Ariane : l'étape ${i + 1} n'a pas d'adresse`); return; }
        const t = internalTarget(href, p, files);
        if (!t || t.broken || !t.file) E(`fil d'Ariane : ${href} ne mène à aucune page du site`);
        else if (t.pathname.endsWith(".html")) E(`fil d'Ariane en .html : ${href}`);
        else if (i === items.length - 1 && href !== p.url) E(`fil d'Ariane : la dernière étape (${href}) n'est pas la page elle-même (${p.url})`);
      });
    }

    // Liens sortants
    for (const a of p.allLinks) {
      const t = internalTarget(a.attrs.href, p, files);
      if (!t) continue;
      if (t.broken) { E(`lien illisible : ${a.attrs.href}`); continue; }
      if (t.pathname.endsWith(".html")) E(`lien en .html (Cloudflare répond par une redirection) : ${a.attrs.href}`);
      else if (!t.file && !t.asset) E(`lien cassé : ${a.attrs.href} (aucune page à cette adresse)`);
      if ((a.attrs.rel ?? "").includes("nofollow")) W(`lien interne en nofollow : ${a.attrs.href}`);
    }
    for (const a of p.contextLinks) {
      const label = a.text.toLowerCase().replace(/[.…:!→›»\s]+$/u, "").trim();
      if (GENERIC_ANCHORS.has(label)) W(`lien « ${a.text} » vers ${a.attrs.href} : mettre le lien sur un vrai mot-clé`);
      else if (!a.text && !a.attrs["aria-label"] && !a.attrs.title) W(`lien sans texte vers ${a.attrs.href}`);
    }

    // Liens entrants
    if (!noindex && file !== "index.html") {
      const inc = incoming.get(file);
      if (inc.any === 0) E("page orpheline : aucune autre page n'y mène");
      else if (inc.context < MIN_CONTEXT_LINKS && !isHome(file) && !isLegal(file) && !isArchive(file))
        W(`${inc.context} lien(s) vers cette page dans le texte des autres pages (pied de page exclu) : en ajouter au moins ${MIN_CONTEXT_LINKS}, sur un mot-clé`);
    }

    // Sommaire des guides
    const isGuide = [...types].some((t) => /Article$/.test(t));
    if (isGuide && p.words > TOC_MIN_WORDS && !p.hasToc)
      W(`guide de ${p.words} mots sans sommaire (id="sommaire" ou <nav aria-label="Sommaire">)`);

    // Sitemap
    if (sitemap) {
      const entry = sitemap.get(p.url);
      if (noindex && entry) E("page en noindex présente dans le sitemap");
      if (!noindex && !entry) E(`absente du sitemap.xml (${p.url})`);
      if (entry) {
        if (!entry.lastmod) W("pas de <lastmod> dans le sitemap");
        if (entry.alternates.length && !entry.alternates.some((a) => a.lang === "x-default"))
          W("groupe de langues sans x-default dans le sitemap");
        for (const alt of entry.alternates) {
          if (alt.href === p.url) continue;
          const other = sitemap.get(alt.href);
          if (!other) E(`le sitemap annonce ${alt.href} (${alt.lang}) mais cette adresse n'a pas sa propre entrée`);
          else if (!other.alternates.some((a) => a.href === p.url))
            E(`hreflang non réciproque : ${alt.href} ne renvoie pas vers cette page dans le sitemap`);
        }
        const key = (list) => list.map((a) => `${a.lang} ${a.href}`).sort().join("|");
        if (p.hreflangs.length && key(p.hreflangs) !== key(entry.alternates))
          W("les liens hreflang de la page ne sont pas les mêmes que ceux du sitemap");
        if (!p.hreflangs.length && entry.alternates.length)
          W("le sitemap déclare des versions dans d'autres langues, la page non (<link rel=\"alternate\" hreflang>)");
      }
    } else E("sitemap.xml introuvable");
  }

  // Le sitemap lui-même : chaque adresse doit exister.
  if (sitemap && sitemapTouched) {
    for (const loc of sitemap.keys()) {
      let file = null;
      try {
        const u = new URL(loc);
        if (!HOSTS.has(u.hostname)) { add("sitemap.xml", "ERREUR", `adresse hors du site : ${loc}`); continue; }
        if (u.pathname.endsWith(".html")) add("sitemap.xml", "ERREUR", `adresse en .html : ${loc}`);
        file = fileOfPath(u.pathname, files);
      } catch {
        add("sitemap.xml", "ERREUR", `adresse illisible : ${loc}`);
        continue;
      }
      if (!file) add("sitemap.xml", "ERREUR", `${loc} : aucune page à cette adresse`);
    }
  }

  // ------------------------------------------------------------ affichage
  let errors = 0;
  let warnings = 0;
  const shown = staged ? [...new Set([...targets, "sitemap.xml"])] : [...targets, "sitemap.xml"];
  console.log(`\nVérification SEO — ${staged ? `${targets.length} page(s) du commit` : `${targets.length} page(s)`}\n`);
  for (const file of shown) {
    const list = problems.get(file);
    if (!list?.length) continue;
    console.log(file);
    const rank = (level) => (level === "ERREUR" ? 0 : 1);
    for (const { level, msg } of list.sort((a, b) => rank(a.level) - rank(b.level))) {
      console.log(`  ${level === "ERREUR" ? "ERREUR   " : "ATTENTION"}  ${msg}`);
      level === "ERREUR" ? errors++ : warnings++;
    }
    console.log("");
  }
  const clean = targets.filter((f) => !problems.get(f)?.length).length;
  console.log(`${clean} page(s) sans remarque. ${errors} erreur(s), ${warnings} avertissement(s).`);

  if (added.length) {
    console.log(`\nNouvelle(s) page(s) : ${added.join(", ")}`);
    console.log("Ce que le script ne vérifie pas (outils/CHECKLIST-NOUVELLE-PAGE.md, partie « Après la mise en ligne ») :");
    console.log("  - demander l'indexation dans Search Console (Inspection de l'URL) ;");
    console.log("  - noter la page et son mot-clé visé dans le suivi SEO, pour mesurer dans 4 semaines ;");
    console.log("  - en parler une fois sur LinkedIn avec le lien.");
  }
  if (errors) {
    console.log("\nCorriger les ERREURS avant de committer (détail : outils/CHECKLIST-NOUVELLE-PAGE.md).");
    process.exit(1);
  }
}

main();
