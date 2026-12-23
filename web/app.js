"use strict";
const $ = (id) => document.getElementById(id);
const TOKEN = location.hash.slice(1);

// Tout texte venu d'internet passe par textContent : jamais de HTML injecté.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) n[k] = v;
    else if (k === "class") n.className = v;
    else if (k in n && typeof v !== "string") n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return n;
}

async function api(route, body = {}) {
  let r;
  try {
    r = await fetch("/api/" + route, { method: "POST", headers: { "X-Token": TOKEN }, body: JSON.stringify(body) });
  } catch { throw new Error("L'application ne répond plus. Ferme-la et relance-la."); }
  const out = await r.json();
  if (!r.ok) throw new Error(out.error || "Accès refusé. Relance l'application.");
  return out;
}

let toastTimer;
function toast(text, err = false) {
  const t = $("toast");
  t.textContent = text; t.className = err ? "err" : ""; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, err ? 8000 : 4000);
}

// Désactive le bouton pendant l'action et affiche l'erreur éventuelle.
async function busy(btn, label, fn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  try { return await fn(); }
  catch (e) { toast(e.message, true); }
  finally { btn.disabled = false; btn.textContent = old; }
}

const KINDS = { skill: "Skill", plugin: "Plugin", mcp: "Serveur MCP", local: "IA locale", tool: "Outil" };
const TABS = [["all", "Tout"], ["skill", "Skills"], ["plugin", "Plugins"], ["mcp", "Serveurs MCP"], ["local", "Optis IA locale"], ["tool", "Outils"]];
const AXES = { fit: ["Adapté à ton PC et tes IA", 40], stars: ["Popularité", 20], ease: ["Facile à installer", 15], upkeep: ["Bien entretenu", 13], momentum: ["Progression", 12] };
const TARGET = { claude: "Claude", qwen: "Qwen" };

const st = { repos: [], web: null, updated: null, warning: null, tab: "all", aud: "all", sort: "score", sel: null, shown: 60, loading: false, gpuLoading: false };
const BRAND = { nvidia: "NVIDIA", amd: "AMD" };

const nf = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });
function ago(iso) {
  const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
  if (d < 1) return "aujourd'hui";
  if (d < 31) return `il y a ${d} j`;
  return d < 365 ? `il y a ${Math.floor(d / 30)} mois` : `il y a ${Math.floor(d / 365)} an${d >= 730 ? "s" : ""}`;
}
const level = (v) => (v <= 0.05 ? 0 : v < 0.4 ? 1 : v < 0.65 ? 2 : v < 0.9 ? 3 : 4);
const avatar = (r) => el("img", { class: "avatar", src: r.avatar + (r.avatar.includes("?") ? "&" : "?") + "s=96", alt: "", loading: "lazy" });
const openUrl = (url) => api("open", { url }).catch((e) => toast(e.message, true));

function pool() { return st.web ? st.web.repos : st.repos; }
// Dans les menus NVIDIA et AMD, la note et les raisons sont celles de la marque choisie.
function view(r) {
  const g = BRAND[st.aud] && r.gpu[st.aud];
  return g ? { ...r, ...g, brand: BRAND[st.aud] } : r;
}
function forAud(r) {
  if (BRAND[st.aud]) return Boolean(r.gpu[st.aud]);
  return !r.gpu_only && (st.aud === "all" || r[st.aud]);
}
const axisLabel = (k, r) => (k === "fit" && r.brand ? `Adapté aux cartes ${r.brand}` : AXES[k][0]);
function filtered(tab = st.tab) {
  const words = st.web ? [] : $("q").value.toLowerCase().split(/\s+/).filter(Boolean);
  return pool().filter((r) => (tab === "all" || r.kind === tab) && forAud(r)
    && words.every((w) => `${r.id} ${r.desc} ${r.topics.join(" ")}`.toLowerCase().includes(w))).map(view);
}
const SORT = {
  score: (a, b) => b.score - a.score || b.stars - a.stars,
  stars: (a, b) => b.stars - a.stars,
  momentum: (a, b) => b.axes.momentum - a.axes.momentum,
  pushed: (a, b) => b.pushed.localeCompare(a.pushed),
  created: (a, b) => b.created.localeCompare(a.created),
};

function drawTabs() {
  const tab = (id, label, n, cls) => el("button", { class: cls, "aria-current": st.tab === id ? "page" : null, onclick: () => go(id) },
    label, n === null ? null : el("span", { class: "n" }, String(n)));
  $("tabs").replaceChildren(...TABS.map(([id, l]) => tab(id, l, filtered(id).length)),
    tab("installed", "Installés", null, "push"), tab("settings", "Réglages", null));
}

function row(r, i) {
  const cells = el("span", { class: "cells", role: "img", "aria-label": Object.keys(AXES).map((k) => `${axisLabel(k, r)} ${Math.round(r.axes[k] * 100)} %`).join(", ") },
    Object.keys(AXES).map((k) => el("span", { class: `cell l${level(r.axes[k])}`, title: `${axisLabel(k, r)} : ${Math.round(r.axes[k] * 100)} %` })));
  return el("li", {}, el("button", { class: "row" + (i < 3 ? " top" : ""), "data-id": r.id, "aria-current": st.sel === r.id ? "true" : null, onclick: () => select(r) },
    el("span", { class: "rank" }, String(i + 1)), avatar(r),
    el("span", {}, el("span", { class: "name" }, el("i", {}, r.owner + " / "), el("b", {}, r.name)),
      el("span", { class: "desc" }, r.desc || "Pas de description."),
      el("span", { class: "meta" }, el("span", {}, KINDS[r.kind]), el("span", {}, `★ ${nf.format(r.stars)}`),
        el("span", {}, `Mis à jour ${ago(r.pushed)}`),
        !r.brand && r.bad.some((b) => b.startsWith("Semble")) ? el("span", { class: "warn" }, "Compatibilité douteuse") : null)),
    el("span", { class: "side" }, el("span", { class: "score", title: "Note d'utilité sur 100" }, String(r.score)), el("br"), cells)));
}

function draw() {
  drawTabs();
  const page = st.tab === "installed" || st.tab === "settings";
  document.querySelector("main").classList.toggle("solo", page);
  if (page) return;
  $("aud").replaceChildren(...[["all", "Toutes les IA"], ["claude", "Claude"], ["qwen", "Qwen"], ["nvidia", "NVIDIA"], ["amd", "AMD"]].map(([id, l]) =>
    el("button", { type: "button", "aria-pressed": String(st.aud === id), onclick: () => { st.aud = id; st.shown = 60; draw(); } }, l)));
  const items = filtered().sort(SORT[st.sort]);
  $("list").className = "";
  $("list").replaceChildren(...items.slice(0, st.shown).map(row));
  if (items.length > st.shown) $("list").append(el("li", { class: "acts" }, el("button", { class: "btn", onclick: () => { st.shown += 60; draw(); } }, `Afficher la suite (${items.length - st.shown})`)));
  const s = $("status");
  const brand = BRAND[st.aud];
  if (brand && st.gpuLoading && !st.web) s.textContent = `Recherche des projets pour cartes graphiques… ${items.length} pour ${brand} jusqu'ici.`;
  else if (st.loading) s.textContent = "Recherche sur GitHub en cours… GitHub peut faire patienter une minute.";
  else if (st.web) s.replaceChildren(`${items.length} résultat${items.length > 1 ? "s" : ""} GitHub pour « ${st.web.text} ». `, el("button", { class: "linkb", onclick: clearWeb }, "Revenir au classement"));
  else if (!st.repos.length) s.textContent = "Le classement est vide. Clique sur Actualiser pour interroger GitHub.";
  else if (!items.length) s.textContent = "Rien dans la liste avec ces filtres. Appuie sur Entrée pour chercher sur tout GitHub.";
  else s.textContent = `${items.length} projet${items.length > 1 ? "s" : ""}, actualisé ${new Date((brand ? st.gpuUpdated : st.updated) * 1000).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}.` + (brand ? ` Notés pour une carte ${brand}${st.myGpu === st.aud ? ", comme la tienne" : ""}.` : "")
    + ((brand ? st.gpuWarning : st.warning) ? ` ${brand ? st.gpuWarning : st.warning}` : "");
}

function clearWeb() { st.web = null; $("q").value = ""; draw(); }

function go(tab) {
  st.tab = tab; st.shown = 60;
  $("detail").classList.remove("open");
  draw();
  $("left").scrollTop = 0;
  if (tab === "installed") drawInstalled();
  if (tab === "settings") drawSettings();
}

/* ---------- fiche ---------- */
function command(code) {
  return el("div", { class: "cmd" }, el("pre", {}, code), el("button", { class: "btn small", onclick: async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(code); b.textContent = "Copié"; } catch { b.textContent = "Échec"; }
    setTimeout(() => { b.textContent = "Copier"; }, 1500);
  } }, "Copier"));
}

function emptyDetail() {
  $("detail").replaceChildren(el("h2", {}, "Choisis un projet"),
    el("p", { class: "muted" }, "Sa fiche explique sa note et comment l'installer."),
    el("h3", {}, "Lire les carrés"),
    el("p", { class: "muted" }, "Chaque projet a cinq carrés, dans cet ordre. Plus le vert est vif, meilleur est le critère."),
    el("div", { class: "axes" }, Object.values(AXES).map(([l, w], i) => [el("span", { class: "cells" }, Object.keys(AXES).map((_, j) => el("span", { class: "cell" + (i === j ? " l4" : "") }))), el("span", {}, l), el("span", { class: "pts" }, `${w} pts`)])));
}

async function select(r) {
  st.sel = r.id;
  document.querySelectorAll(".row").forEach((b) => (b.dataset.id === r.id ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
  const explain = el("div", { class: "explain", hidden: true });
  const askBtn = el("button", { class: "btn", onclick: (e) => busy(e.currentTarget, "Qwen lit le projet…", async () => {
    explain.textContent = (await api("explain", { repo: r.id })).text; explain.hidden = false;
  }) }, "Expliquer avec Qwen");
  const box = el("div", {}, el("p", { class: "muted" }, "Analyse du dépôt…"));
  const d = $("detail");
  d.replaceChildren(
    el("button", { class: "btn close", onclick: closeDetail }, "Retour à la liste"),
    el("div", { class: "head" }, avatar(r), el("div", {}, el("h2", {}, r.name), el("span", { class: "muted" }, `${r.owner}, ${KINDS[r.kind].toLowerCase()}`))),
    el("p", {}, r.desc || "Pas de description."),
    el("div", { class: "meta" }, [`★ ${r.stars.toLocaleString("fr-FR")}`, r.lang, r.license && r.license !== "NOASSERTION" ? `Licence ${r.license}` : "", `Créé ${ago(r.created)}`].filter(Boolean).map((t) => el("span", {}, t))),
    el("div", { class: "acts" }, el("button", { class: "btn", onclick: () => openUrl("https://github.com/" + r.id) }, "Voir sur GitHub"), askBtn),
    explain, box,
    el("h3", {}, `Pourquoi ${r.score} sur 100`),
    el("div", { class: "axes" }, Object.entries(AXES).map(([k, [, w]]) => {
      const lv = level(r.axes[k]);
      return [el("span", { class: "cells" }, [1, 2, 3, 4].map((n) => el("span", { class: "cell" + (n <= lv ? ` l${n}` : "") }))), el("span", {}, axisLabel(k, r)), el("span", { class: "pts" }, `${Math.round(r.axes[k] * w)}/${w}`)];
    })),
    el("ul", { class: "why" }, r.good.map((t) => el("li", {}, t)), r.bad.map((t) => el("li", { class: "bad" }, t))));
  d.classList.add("open"); d.scrollTop = 0;
  if (matchMedia("(max-width: 960px)").matches) d.focus();
  try {
    const info = await api("details", { repo: r.id });
    if (st.sel !== r.id) return;
    if (info.explain) { explain.textContent = info.explain; explain.hidden = false; }
    box.replaceChildren(...installPart(r, info).filter(Boolean));
  } catch (e) {
    if (st.sel === r.id) box.replaceChildren(el("h3", {}, "Installer"), el("p", {}, e.message), el("div", { class: "acts" }, el("button", { class: "btn", onclick: () => select(r) }, "Réessayer")));
  }
}

function closeDetail() {
  $("detail").classList.remove("open");
  document.querySelector('.row[aria-current="true"]')?.focus();
}

function installPart(r, info) {
  const out = [];
  // Pour un moteur ou un outil, les skills du dépôt sont un bonus : ils n'installent pas le projet lui-même.
  const main = r.kind === "skill" || r.kind === "plugin";
  const skills = info.skills.length ? skillPicker(r, info.skills, main) : [];
  if (main) out.push(...skills);
  const steps = [];
  const step = (text, ...kids) => steps.push(el("li", {}, el("div", {}, text), kids));
  if (info.plugin) {
    step("Ouvre Claude Code et ajoute la source du plugin :", command(info.plugin.add));
    step(info.plugin.total > 1 ? `Installe ceux qui t'intéressent (${info.plugin.total} disponibles) :` : "Installe le plugin :", info.plugin.install.map(command));
    step("Redémarre Claude Code pour qu'il soit pris en compte.");
  }
  if (info.commands.length) {
    step(info.plugin ? "Ou suis la méthode de l'auteur. Choisis celle qui correspond à ton cas :" : "Ouvre PowerShell et choisis la méthode de l'auteur qui correspond à ton cas :",
      info.commands.map((c) => [el("p", { class: "muted" }, c.title + (c.unix ? " (Mac ou Linux)" : "")), command(c.code)]));
    step("Lis chaque commande avant de la lancer : elle vient du README du projet, je ne l'ai pas vérifiée.");
  } else if (!info.plugin && !(main && info.skills.length)) {
    step("Ce projet ne donne pas de commande claire. Commence par lire sa page :", el("div", { class: "acts" }, el("button", { class: "btn", onclick: () => openUrl("https://github.com/" + r.id + "#readme") }, "Lire le README")));
    step("Pour récupérer son code, lance dans PowerShell :", command(`git clone https://github.com/${r.id}.git`));
  }
  if (steps.length) out.push(el("h3", {}, main && info.skills.length ? "Autre méthode, à la main" : "Installer, pas à pas"), el("ol", { class: "steps" }, steps));
  if (!main) out.push(...skills);
  if (info.truncated) out.push(el("p", { class: "muted" }, "Dépôt très gros : certains skills peuvent manquer dans la liste."));
  return out;
}

function skillPicker(r, skills, main) {
  let target = st.aud === "qwen" ? "qwen" : "claude";
  const chosen = new Set(main && skills.length === 1 && skills[0].ok ? [skills[0].name] : []);
  const seg = el("div", { class: "seg", role: "group", "aria-label": "Installer pour" });
  const list = el("ul", { class: "skills" });
  const go = el("button", { class: "btn go" });
  const note = el("p", { class: "muted" });
  function paint() {
    seg.replaceChildren(...Object.entries(TARGET).map(([id, l]) => el("button", { "aria-pressed": String(target === id), onclick: () => { target = id; paint(); } }, "Pour " + l)));
    note.textContent = target === "claude" ? "Copié dans .claude\\skills. OpenCode lit aussi ce dossier, donc ton Qwen y aura accès." : "Copié dans .agents\\skills, lu par OpenCode. Claude Code ne le verra pas.";
    const top = list.scrollTop;
    list.replaceChildren(...skills.map((s) => {
      const taken = s.taken.includes(target), done = s.installed.includes(target);
      if (taken || !s.ok) chosen.delete(s.name);
      const state = !s.ok ? "Trop gros ou fichiers invalides, à installer à la main" : taken ? "Tu as déjà un skill de ce nom" : done ? "Installé, coche pour mettre à jour" : `${s.count} fichier${s.count > 1 ? "s" : ""}`;
      return el("li", {}, el("label", {}, el("input", { type: "checkbox", checked: chosen.has(s.name), disabled: taken || !s.ok, onchange: (e) => { e.target.checked ? chosen.add(s.name) : chosen.delete(s.name); label(); } }),
        el("span", { class: "t" }, s.name, el("small", {}, state), s.scripts ? el("small", { class: "warn" }, `Contient ${s.scripts} script${s.scripts > 1 ? "s" : ""}`) : null)),
        el("button", { class: "linkb", "aria-label": `Lire ${s.name} sur GitHub`, onclick: () => openUrl(s.url) }, "Lire"));
    }));
    list.scrollTop = top;
    label();
  }
  function label() {
    go.disabled = !chosen.size;
    go.textContent = chosen.size ? `Installer ${chosen.size} skill${chosen.size > 1 ? "s" : ""} pour ${TARGET[target]}` : "Coche un skill à installer";
  }
  go.onclick = async () => {
    const names = [...chosen], t = target;
    const res = await busy(go, "Installation…", () => api("install", { repo: r.id, names, target: t }));
    if (res) {
      for (const s of skills) if (res.done.includes(s.name) && !s.installed.includes(t)) s.installed.push(t);
      chosen.clear();
      toast(`${res.done.length} skill${res.done.length > 1 ? "s installés" : " installé"} pour ${TARGET[t]}. Ouvre une nouvelle conversation pour l'utiliser.`);
      paint();
    } else label();
  };
  paint();
  return [el("h3", {}, !main ? "En plus : skills fournis avec le projet" : skills.length > 1 ? `Installation auto : ${skills.length} skills` : "Installation auto"), main ? null : el("p", { class: "muted" }, `Ils aident ton IA à travailler avec ${r.name}. Ils n'installent pas ${r.name}.`), seg, note, list,
    el("p", { class: "muted" }, "Un skill donne des consignes à ton IA et peut lui faire lancer des scripts. Lis-le si tu ne connais pas l'auteur, et n'en prends que quelques-uns."), go];
}

/* ---------- pages ---------- */
function page(...kids) { $("list").className = "page"; $("list").replaceChildren(el("li", {}, kids)); }

async function drawInstalled() {
  page(el("p", { class: "muted" }, "Lecture de tes dossiers…"));
  let items;
  try { items = await api("installed"); } catch (e) { return page(el("p", {}, e.message)); }
  if (st.tab !== "installed") return;
  const group = (t) => {
    const mine = items.filter((i) => i.target === t);
    return [el("h3", {}, `Pour ${TARGET[t]}`), mine.length ? el("ul", { class: "skills" }, mine.map((i) => el("li", {},
      el("span", { class: "t", title: i.path }, i.name, el("small", {}, i.repo ? `Depuis ${i.repo}` : "Ajouté sans Trouvaille")),
      i.repo ? el("button", { class: "btn small push", onclick: (e) => busy(e.currentTarget, "Retrait…", async () => {
        await api("uninstall", { name: i.name, target: i.target });
        toast(`${i.name} retiré. Une copie reste dans .trouvaille\\corbeille.`); drawInstalled();
      }) }, "Retirer") : null))) : el("p", { class: "muted" }, "Aucun skill pour l'instant.")];
  };
  page(el("h2", {}, "Skills installés"), el("p", { class: "muted" }, "Tu peux retirer ici ceux que Trouvaille a installés. Les autres sont laissés tranquilles."), group("claude"), group("qwen"));
}

async function drawSettings() {
  page(el("p", { class: "muted" }, "Chargement…"));
  let s;
  try { s = await api("settings"); } catch (e) { return page(el("p", {}, e.message)); }
  if (st.tab !== "settings") return;
  const url = el("input", { type: "text", value: s.ai_url, spellcheck: "false" });
  const key = el("input", { type: "password", placeholder: s.has_key ? "Clé enregistrée, laisse vide pour la garder" : "Clé API de Strata", autocomplete: "off" });
  const gpu = el("select", {}, [["amd", "AMD"], ["nvidia", "NVIDIA"], ["other", "Autre ou aucune"]].map(([v, l]) => el("option", { value: v }, l)));
  gpu.value = s.gpu;
  const token = el("input", { type: "password", placeholder: s.has_token ? "Compte connecté" : "github_pat_…", autocomplete: "off", "aria-label": "Jeton GitHub" });
  const sendToken = (btn, value, msg) => busy(btn, "Vérification…", async () => { await api("set_token", { token: value }); toast(msg); drawSettings(); });
  page(el("h2", {}, "Réglages"),
    el("h3", {}, "Mises à jour"),
    el("label", { class: "check" }, el("input", { type: "checkbox", checked: s.auto_update, onchange: async (e) => {
      const box = e.target;
      try { await api("set_auto_update", { on: box.checked }); toast(box.checked ? "Mises à jour automatiques activées." : "Mises à jour automatiques désactivées."); if (box.checked) autoUpdate(); }
      catch (err) { box.checked = !box.checked; toast(err.message, true); }
    } }), "Installer les mises à jour automatiquement"),
    el("p", { class: "muted" }, `Version ${s.version}. L'app vérifie à chaque ouverture et s'installe quand tu la fermes.`),
    el("div", { class: "acts" }, el("button", { class: "btn", onclick: (e) => busy(e.currentTarget, "Vérification…", async () => {
      const u = await api("update", { download: true });
      if (!u.latest) toast("Tu as la dernière version."); else showUpdate(u);
    }) }, "Vérifier maintenant")),
    el("h3", {}, s.has_token ? "Compte GitHub : connecté" : "Compte GitHub"),
    el("p", { class: "muted" }, "Repousse la limite de 10 à 30 recherches par minute, et de 60 à 5 000 fiches par heure."),
    s.has_token ? null : el("ol", { class: "steps" },
      el("li", {}, "Crée un jeton sur GitHub : donne-lui un nom, ne coche aucune permission, puis valide.", el("div", { class: "acts" }, el("button", { class: "btn", onclick: () => openUrl("https://github.com/settings/personal-access-tokens/new") }, "Ouvrir la page GitHub"))),
      el("li", {}, "Copie le jeton et colle-le ici.")),
    el("div", { class: "field" }, token, el("p", { class: "muted" }, "Enregistré en clair sur ce PC, envoyé uniquement à GitHub.")),
    el("div", { class: "acts" },
      el("button", { class: "btn go", onclick: (e) => (token.value.trim() ? sendToken(e.currentTarget, token.value, "Compte GitHub connecté.") : token.focus()) }, s.has_token ? "Remplacer le jeton" : "Connecter"),
      s.has_token ? el("button", { class: "btn", onclick: (e) => sendToken(e.currentTarget, "", "Compte GitHub retiré.") }, "Déconnecter") : null),
    el("h3", {}, "Ton PC et ton IA locale"),
    el("label", { class: "field" }, el("span", {}, "Carte graphique"), gpu, el("p", { class: "muted" }, "Les projets incompatibles descendent dans le classement.")),
    el("label", { class: "field" }, el("span", {}, "Adresse de ton IA locale"), url, el("p", { class: "muted" }, "Sert au bouton « Expliquer avec Qwen ». Strata doit être lancé.")),
    el("label", { class: "field" }, el("span", {}, "Clé de ton IA locale"), key, el("p", { class: "muted" }, "Enregistrée en clair sur ce PC, envoyée uniquement à l'adresse ci-dessus.")),
    el("button", { class: "btn", onclick: (e) => busy(e.currentTarget, "Enregistrement…", async () => {
      await api("set_settings", { ai_url: url.value.trim(), ai_key: key.value.trim(), gpu: gpu.value });
      const c = await api("catalogue"); st.repos = c.repos;
      toast("Réglages enregistrés."); drawTabs(); drawSettings();
    }) }, "Enregistrer"));
}

/* ---------- mises à jour ---------- */
function showUpdate(u) {
  const bar = $("update");
  bar.hidden = false;
  if (u.ready) bar.replaceChildren(`Trouvaille ${u.latest} est prête. Elle s'installera quand tu fermeras l'app.`,
    el("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, "Redémarrage…", () => api("restart")) }, "Redémarrer maintenant"));
  else bar.replaceChildren(`Trouvaille ${u.latest} est disponible.`,
    el("button", { class: "btn small", onclick: () => openUrl("https://github.com/mathisadv-cpu/Trouvaille/releases/latest") }, "Voir sur GitHub"));
}

async function autoUpdate() {
  try {
    if (!(await api("settings")).auto_update) return;
    const u = await api("update", { download: true });
    if (u.latest) showUpdate(u);
  } catch { /* hors ligne : on réessaiera à la prochaine ouverture */ }
}

/* ---------- démarrage ---------- */
function setCatalogue(c) { st.repos = c.repos; st.updated = c.updated; st.warning = c.warning; st.myGpu = c.my_gpu; st.gpuUpdated = c.gpu_updated; st.gpuWarning = c.gpu_warning; }
const onPage = () => st.tab === "installed" || st.tab === "settings";
const stale = (t, warning) => !t || warning || Date.now() / 1000 - t > 86400;

async function refreshGpu() {
  if (st.gpuLoading) return;
  st.gpuLoading = true;
  if (!onPage()) draw();
  try { setCatalogue(await api("refresh", { part: "gpu" })); }
  catch (e) { st.gpuWarning = e.message; }
  st.gpuLoading = false;
  if (onPage()) drawTabs(); else draw();
}

async function refresh() {
  st.web = null; st.loading = true;
  if (st.tab === "installed" || st.tab === "settings") st.tab = "all";
  draw();
  await busy($("refresh"), "Recherche…", async () => setCatalogue(await api("refresh")));
  st.loading = false;
  if (onPage()) drawTabs(); else draw();
  refreshGpu();
}

$("refresh").onclick = refresh;
$("sort").onchange = (e) => { st.sort = e.target.value; draw(); };
$("q").oninput = () => { if (st.tab === "installed" || st.tab === "settings") st.tab = "all"; st.web = null; st.shown = 60; draw(); };
$("search").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("q").value.trim();
  if (!text) return;
  if (st.tab === "installed" || st.tab === "settings") st.tab = "all";
  st.loading = true; draw();
  try { const repos = await api("search", { text }); st.web = { text, repos }; st.tab = "all"; }
  catch (err) { toast(err.message, true); }
  st.loading = false; draw();
};
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $("q").focus(); }
  if (e.key === "Escape" && $("detail").classList.contains("open")) closeDetail();
});

(async () => {
  emptyDetail(); draw(); autoUpdate();
  try { setCatalogue(await api("catalogue")); } catch (e) { return toast(e.message, true); }
  draw();
  // Première ouverture, ou classement de plus de 24 h : on relance la recherche.
  if (stale(st.updated, st.warning)) refresh();
  else if (stale(st.gpuUpdated, st.gpuWarning)) refreshGpu();
})();
