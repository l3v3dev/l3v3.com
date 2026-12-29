import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const outputRoot = path.resolve("docs/games");
const updateReferenceDate = new Date().toISOString().slice(0, 10);
const siteUrl = "https://www.l3v3.com";
const execFileAsync = promisify(execFile);
const versionTagCache = new Map();

async function getVersionTag(filePath) {
  const normalizedPath = path.normalize(filePath);
  if (versionTagCache.has(normalizedPath)) {
    return versionTagCache.get(normalizedPath);
  }

  const relativePath = path.relative(process.cwd(), normalizedPath).replace(/\\/g, "/");
  const { stdout } = await execFileAsync("git", [
    "log",
    "-1",
    "--format=%H",
    "--",
    relativePath
  ]);
  const versionTag = stdout.trim();
  versionTagCache.set(normalizedPath, versionTag);
  return versionTag;
}

const gameTitles = {
  "cricket-batting": "Cricket | Chase the score",
  "football-playcall": "Gridiron Playcall | Call the play",
  "football-soccer": "Football | Sevens soccer",
  "function-path": "Math Path | Algebra and function graph puzzle",
  "function-path-3d": "Math Path 3D | 3D math puzzle game",
  "function-runner": "Function Runner | Function graph math game",
  "lighthouse-keeper": "Lighthouse Keeper | Keep lights on",
  "llm-inference": "LLM Inference | Token prediction AI maze",
  "llm-inference-3d": "LLM Inference 3D | GPT model visualization",
  "llm-train": "LLM Trainer | Learn gradient descent and AI",
  "rush-hour": "Rush Hour | Traffic logic puzzle game",
  "stickfigure-duel": "Ink Duel | Stick Figure Battle",
  "wylwyl": "wylwyl | Why you learn what you learn",
};

const staticPageMeta = {
  "docs/index.html": {
    title: "l3v3.com | l1v3 l0v3 l3v3",
    description: "l3v3 | l1v3 l0v3 l3v3",
    url: `${siteUrl}/`
  },
  "docs/oauth/index.html": {
    title: "l3v3 | Apps",
    description: "Browse l3v3 prototype apps across educational, action, and sports categories.",
    url: `${siteUrl}/oauth/`
  },
  "docs/privacy/index.html": {
    title: "l3v3 | Privacy",
    description: "Review the l3v3 privacy notice, analytics disclosure, and data handling information.",
    url: `${siteUrl}/privacy/`
  },
  "docs/terms/index.html": {
    title: "l3v3 | Terms",
    description: "Read the l3v3 terms of use and site policies for browser games and educational content.",
    url: `${siteUrl}/terms/`
  }
};

async function discoverCatalogFromDirectory(outputRoot) {
  const entries = await readdir(outputRoot, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ id: entry.name }));
}

async function discoverHtmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const htmlFiles = [];

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      htmlFiles.push(...await discoverHtmlFiles(entryPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
      htmlFiles.push(entryPath);
    }
  }

  return htmlFiles;
}

const catalog = await discoverCatalogFromDirectory(outputRoot);

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSitemap(catalog) {
  const urls = [
    `${siteUrl}/`,
    `${siteUrl}/privacy/`,
    `${siteUrl}/terms/`,
    ...catalog.map((game) => `${siteUrl}/games/${game.id}/`)
  ];
  const entries = urls
    .map((url) => `  <url>\n    <loc>${escapeXml(url)}</loc>\n  </url>`)
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

function shouldSkipHtmlResource(resource) {
  return !resource ||
    resource.startsWith("data:") ||
    resource.startsWith("#") ||
    resource.startsWith("mailto:") ||
    resource.startsWith("tel:") ||
    resource.startsWith("//") ||
    /^[a-z]+:\/\//i.test(resource);
}

function addVersionToResource(resource, versionTag) {
  if (/(^|[?&])v=/.test(resource)) {
    return resource.replace(/([?&])v=[^&]*/i, `$1v=${versionTag}`);
  }

  const separator = resource.includes("?") ? "&" : "?";
  return `${resource}${separator}v=${versionTag}`;
}

function replaceVersionTagConstant(html, versionTag) {
  return html.replace(/const\s+VERSION_TAG\s*=\s*["'][^"']*["'];?/i, `const VERSION_TAG = "${versionTag}";`);
}

function replaceUpdateReferenceDate(html, referenceDate) {
  const referenceDatePattern = /const\s+UPDATE_REFERENCE_DATE\s*=\s*["'][^"']*["'];?/i;
  if (!referenceDatePattern.test(html)) {
    throw new Error("Missing UPDATE_REFERENCE_DATE constant in homepage.");
  }
  return html.replace(referenceDatePattern, `const UPDATE_REFERENCE_DATE = "${referenceDate}";`);
}

function addVersionToHtmlReferences(html, versionTag) {
  const assetAttributePattern = /(src|href|poster|xlink:href)\s*=\s*(["'])([^"']+)(["'])/gi;
  const srcsetPattern = /srcset\s*=\s*(["'])([^"']+)(["'])/gi;

  const versionedHtml = html.replace(assetAttributePattern, (match, attribute, quote, resource) => {
    if (shouldSkipHtmlResource(resource)) {
      return match;
    }

    return `${attribute}=${quote}${addVersionToResource(resource, versionTag)}${quote}`;
  });

  return versionedHtml.replace(srcsetPattern, (match, quote, srcsetValue) => {
    const entries = srcsetValue.split(/\s*,\s*/).map((entry) => entry.trim()).filter(Boolean);
    const versionedEntries = entries.map((entry) => {
      const parts = entry.split(/\s+/);
      const resource = parts[0];
      const descriptor = parts.slice(1).join(" ");

      if (shouldSkipHtmlResource(resource)) {
        return entry;
      }

      return `${addVersionToResource(resource, versionTag)}${descriptor ? ` ${descriptor}` : ""}`;
    });

    return `srcset=${quote}${versionedEntries.join(", ")}${quote}`;
  });
}

function addVersionToGameLinks(game, versionTag) {
  return `${game.id}/index.html?v=${versionTag}`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function addSeoMetadata(html, { title, description, keywords, url, image = `${siteUrl}/favicon.png`, ogType = "website" } = {}) {
  const finalTitle = title || "l3v3";
  const finalDescription = description || "Play browser games and educational experiments from l3v3.";
  const finalUrl = url || siteUrl;

  const titleTag = `<title>${escapeHtml(finalTitle)}</title>`;
  const tags = [
    `<meta name="description" content="${escapeHtml(finalDescription)}">`,
    keywords ? `<meta name="keywords" content="${escapeHtml(keywords)}">` : null,
    `<meta name="robots" content="index,follow">`,
    `<link rel="canonical" href="${escapeHtml(finalUrl)}">`,
    `<meta property="og:type" content="${escapeHtml(ogType)}">`,
    `<meta property="og:site_name" content="l3v3">`,
    `<meta property="og:title" content="${escapeHtml(finalTitle)}">`,
    `<meta property="og:description" content="${escapeHtml(finalDescription)}">`,
    `<meta property="og:url" content="${escapeHtml(finalUrl)}">`,
    `<meta property="og:image" content="${escapeHtml(image)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeHtml(finalTitle)}">`,
    `<meta name="twitter:description" content="${escapeHtml(finalDescription)}">`,
    `<meta name="twitter:image" content="${escapeHtml(image)}">`
  ].filter(Boolean).join("\n  ");

  const managedMetadataPattern = /(?:\s*<meta\s+(?:(?:name|property)="(?:description|keywords|robots|og:type|og:site_name|og:title|og:description|og:url|og:image|twitter:card|twitter:title|twitter:description|twitter:image)"[^>]*>)|\s*<link\s+rel="canonical"[^>]*>|\s*<script\s+type="application\/ld\+json"\s+data-l3v3-seo>[\s\S]*?<\/script>)\s*/gi;
  let updated = html.replace(managedMetadataPattern, "");
  const hasTitle = /<title\s*>.*?<\/title>/i.test(updated);
  if (/<title\s*>.*?<\/title>/i.test(updated)) {
    updated = updated.replace(/<title\s*>.*?<\/title>/i, titleTag);
  } else if (/<\/head>/i.test(updated)) {
    updated = updated.replace(/<\/head>/i, `${titleTag}\n</head>`);
  }

  if (/<\/head>/i.test(updated)) {
    return updated.replace(/<\/head>/i, `  ${tags}\n</head>`);
  }

  return `${updated}${hasTitle ? "" : `\n${titleTag}`}\n${tags}`;
}

function addGoogleAnalyticsLoader(html, analyticsSource = "../analytics.js") {
  if (/googletagmanager\.com|data-l3v3-gtag|gtag\(|G-FW4YV3KZ23|analytics\.js/.test(html)) {
    return html;
  }

  const analyticsScript = `<script src="${analyticsSource}"></script>`;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${analyticsScript}\n</head>`);
  }

  return `${html}\n${analyticsScript}`;
}

function addConsentControlledGameLoader(html) {
  return html.replace(/<script\s+defer\s+src=(['"])([^'"]*game\.min\.js[^'"]*)\1\s*><\/script>/gi, (match, quote, resource) => {
    return `<script data-l3v3-game-src=${quote}${resource}${quote}></script>`;
  });
}

function addBackToHomeIcon(html) {
  const managedBackToHomeStylePattern = /<style>\s*#back-to-home\{[^<]*\}<\/style>\s*/gi;
  const managedBackToHomeAnchorPattern = /<a\s+id="back-to-home"\s+[^>]*>[\s\S]*?<\/a>\s*/gi;
  const cleanHtml = html
    .replace(managedBackToHomeStylePattern, "")
    .replace(managedBackToHomeAnchorPattern, "");
  const backToHomeButton = `<style>#back-to-home{transition:background-color .18s ease,border-color .18s ease,box-shadow .18s ease}#back-to-home:hover{background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.5);box-shadow:0 3px 10px rgba(0,0,0,.35)}#back-to-home svg{width:18px;height:18px;display:block}</style><a id="back-to-home" href="../../index.html" title="Back to Home" aria-label="Back to Home" style="position: fixed; top: 8px; left: 8px; z-index: 2147483647; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 50%; color: #aab4ad; background: transparent; border: 0; text-decoration: none; box-shadow: none; pointer-events: auto; touch-action: manipulation; isolation: isolate;"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 10.8 12 3l9 7.8M5.5 9.5V21h13V9.5M9.5 21v-6h5v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></a>`;

  if (/<\/body>/i.test(cleanHtml)) {
    return cleanHtml.replace(/<\/body>/i, `${backToHomeButton}\n</body>`);
  }

  return `${cleanHtml}\n${backToHomeButton}`;
}

await mkdir(outputRoot, { recursive: true });
await writeFile(path.resolve("docs/sitemap.xml"), buildSitemap(catalog));
await writeFile(path.resolve("docs/robots.txt"), "User-agent: *\nAllow: /\n\nSitemap: https://www.l3v3.com/sitemap.xml\n");

for (const htmlPath of [
  path.resolve("docs/index.html"),
  path.resolve("docs/oauth/index.html"),
  path.resolve("docs/privacy/index.html"),
  path.resolve("docs/terms/index.html")
]) {
  try {
    const html = await readFile(htmlPath, "utf8");
    const relativePath = path.relative(process.cwd(), htmlPath).replace(/\\/g, "/");
    const versionTag = await getVersionTag(htmlPath);
    const htmlWithUpdateReferenceDate = relativePath === "docs/index.html"
      ? replaceUpdateReferenceDate(html, updateReferenceDate)
      : html;
    const htmlWithVersionTagConstant = replaceVersionTagConstant(htmlWithUpdateReferenceDate, versionTag);
    const htmlWithVersionedReferences = addVersionToHtmlReferences(htmlWithVersionTagConstant, versionTag);
    const meta = staticPageMeta[relativePath] || staticPageMeta["docs/index.html"];
    const htmlWithSeo = addSeoMetadata(htmlWithVersionedReferences, {
      title: meta.title,
      description: meta.description,
      keywords: meta.keywords,
      url: meta.url,
      image: `${siteUrl}/favicon.png`
    });
    await writeFile(htmlPath, htmlWithSeo);
  } catch (error) {
    if (error && error.code === "ENOENT") {
      console.log(`Skipping missing static docs page: ${htmlPath}`);
      continue;
    }
    throw error;
  }
}

const appRoot = path.resolve("docs/apps");
const appHtmlFiles = await discoverHtmlFiles(appRoot);
const analyticsExcludedApps = new Set(["chores"]);
const appHtmlFilesToUpdate = appHtmlFiles.filter((htmlPath) => {
  const relativePath = path.relative(appRoot, htmlPath).replace(/\\/g, "/");
  return ![...analyticsExcludedApps].some((appPath) =>
    relativePath === `${appPath}/index.html` ||
    relativePath.startsWith(`${appPath}/`)
  );
});
const appAnalyticsSource = path.resolve("docs/games/analytics.js");

for (const htmlPath of appHtmlFilesToUpdate) {
  const html = await readFile(htmlPath, "utf8");
  const versionTag = await getVersionTag(htmlPath);
  const analyticsSource = path.relative(path.dirname(htmlPath), appAnalyticsSource).replace(/\\/g, "/");
  const htmlWithAnalytics = addGoogleAnalyticsLoader(html, analyticsSource);
  await writeFile(htmlPath, addVersionToHtmlReferences(htmlWithAnalytics, versionTag));
}

console.log(`Updated ${appHtmlFilesToUpdate.length} app HTML page${appHtmlFilesToUpdate.length === 1 ? "" : "s"} with Google Analytics.`);

for (const game of catalog) {
  if (!/^[a-z0-9-]+$/.test(game.id)) throw new Error(`Invalid game id: ${game.id}`);

  const outputDir = path.join(outputRoot, game.id);
  const htmlPath = path.join(outputDir, "index.html");

  try {
    await readFile(htmlPath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      console.log(`Skipping missing docs game page: ${game.id}`);
      continue;
    }
    throw error;
  }

  const html = await readFile(htmlPath, "utf8");
  const versionTag = await getVersionTag(htmlPath);
  const htmlWithAnalytics = addGoogleAnalyticsLoader(html);
  const htmlWithConsentGate = addConsentControlledGameLoader(htmlWithAnalytics);
  const htmlWithHomeIcon = addBackToHomeIcon(htmlWithConsentGate);
  const htmlWithVersionedReferences = addVersionToHtmlReferences(htmlWithHomeIcon, versionTag);
  const gameTitle = gameTitles[game.id] || game.id.replace(/-/g, " ");
  const gameDescriptions = {
    "cricket-batting": "Play Cricket, a fast browser batting game on l3v3 with arcade timing, simple controls, and quick replayability.",
    "football-playcall": "Play Gridiron Playcall, a football strategy game on l3v3 with tactical decisions, play calling, and replayable matchups.",
    "football-soccer": "Play Football / Soccer, a quick browser match game on l3v3 built for instant arcade action and simple controls.",
    "function-path": "Practice algebra, function graphs, slopes, parabolas, trigonometry, projectile motion, probability and expected value in Math Path, an interactive browser math game.",
    "function-path-3d": "Explore 3D math challenges and spatial reasoning in Math Path 3D, an interactive browser puzzle built around navigating a three-dimensional path.",
    "function-runner": "Explore function graphs through trigonometric, polynomial and exponential curves, Fourier series, signal processing and physics in Function Runner, a browser math game.",
    "lighthouse-keeper": "Play Lighthouse Keeper, a survival browser game on l3v3 where you manage light, safety, and endurance through shifting conditions.",
    "llm-inference": "Explore tokenization, next-token prediction and language-model concepts in The GPT Language Model Maze, an interactive browser AI game.",
    "llm-inference-3d": "Explore tokens, transformer layers and language-model inference in an interactive 3D AI visualization built for browser play.",
    "llm-train": "Learn machine-learning concepts through play, including gradient descent, loss curves, learning rates, local minima, cross-entropy, masked-token prediction and backpropagation.",
    "rush-hour": "Solve a timed traffic puzzle by planning routes around moving vehicles and obstacles in Rush Hour, a browser game that builds logic and spatial reasoning.",
    "stickfigure-duel": "Play Ink Duel, a minimalist stick figure battle game on l3v3 with fast duels and satisfying timing-based combat.",
    "wylwyl": "Explore why you learn what you learn in Wylwyl, an educational browser game about learning and knowledge."
  };
  const gameKeywords = {
    "cricket-batting": "cricket game, cricket batting game, browser cricket game, arcade batting game",
    "football-playcall": "football strategy game, football play calling game, American football tactics, browser football game",
    "football-soccer": "soccer game, football game, browser soccer game, arcade soccer match",
    "function-path": "algebra game, function graph game, graphing functions, linear equations, quadratic functions, trigonometry, projectile motion, probability, expected value, interactive math game",
    "function-path-3d": "3D math game, 3D math puzzle, spatial reasoning game, function puzzle game, interactive math game, browser puzzle game",
    "function-runner": "function graph game, trigonometry, polynomial functions, exponential functions, Fourier series, signal processing, physics game, interactive math game",
    "lighthouse-keeper": "lighthouse survival game, browser survival game, arcade action game",
    "llm-inference": "AI game, language model game, tokenization, next-token prediction, artificial intelligence education, browser AI puzzle",
    "llm-inference-3d": "3D AI visualization, transformer model, language model inference, token embeddings, neural network visualization, AI education game",
    "llm-train": "machine learning game, gradient descent, loss function, learning rate, local minima, cross-entropy, masked language model, backpropagation, neural network education",
    "rush-hour": "traffic puzzle game, logic puzzle, spatial reasoning game, route planning puzzle, browser puzzle game",
    "stickfigure-duel": "stick figure fighting game, browser fighting game, arcade duel game",
    "wylwyl": "educational browser game, learning game, learning and knowledge, interactive education"
  };
  const htmlWithSeo = addSeoMetadata(htmlWithVersionedReferences, {
    title: `l3v3 | ${gameTitle}`,
    description: gameDescriptions[game.id] || `Play ${gameTitle} on l3v3, a quick browser game and creative challenge built for local play.`,
    keywords: gameKeywords[game.id],
    url: `${siteUrl}/games/${game.id}/`,
    image: `${siteUrl}/favicon.png`
  });
  await writeFile(htmlPath, htmlWithSeo);
}

console.log(`Updated ${catalog.length} game${catalog.length === 1 ? "" : "s"} using docs HTML in place with Git-derived version tags.`);

/*
<style>#back-to-home{transition:background-color .18s ease,border-color .18s ease,box-shadow .18s ease}#back-to-home:hover{background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.5);box-shadow:0 3px 10px rgba(0,0,0,.35)}#back-to-home svg{width:18px;height:18px;display:block}</style>
<a id="back-to-home" href="../../index.html?v=6800c7c6-d648-4dd7-85ee-2fb9c4db4fc3" title="Back to Home" aria-label="Back to Home" style="position: fixed; top: 8px; left: 8px; z-index: 2147483647; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 50%; color: #aab4ad; background: transparent; border: 0; text-decoration: none; box-shadow: none; pointer-events: auto; touch-action: manipulation; isolation: isolate;"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 10.8 12 3l9 7.8M5.5 9.5V21h13V9.5M9.5 21v-6h5v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg></a>
*/