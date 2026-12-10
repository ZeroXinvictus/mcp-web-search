#!/usr/bin/env node

"use strict";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const GOOGLE_URL = "https://www.google.com/search";

class SearchError extends Error {
  constructor(message) {
    super(message);
    this.name = "SearchError";
  }
}

async function request(url, options) {
  const opts = options || {};
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, opts.timeout || 30000);
  try {
    const res = await fetch(url, { headers: opts.headers || {}, redirect: "follow", signal: controller.signal });
    const body = await res.text();
    return { status: res.status, ok: res.ok, url: res.url, body: body };
  } finally {
    clearTimeout(timer);
  }
}

function stripTags(html) {
  return String(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function googleBlocked(html) {
  const source = String(html).toLowerCase();
  return (
    source.indexOf("unusual traffic") !== -1 ||
    source.indexOf("before you continue") !== -1 ||
    source.indexOf("captcha") !== -1 ||
    source.indexOf("enablejs") !== -1 ||
    source.indexOf("consent.google.com") !== -1
  );
}

function parseGoogleResults(html) {
  const source = String(html);
  const results = [];
  const seen = new Set();
  const anchorRe = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let match;
  while ((match = anchorRe.exec(source)) && results.length < 30) {
    if (match[2].indexOf("<h3") === -1) continue;
    let target;
    try {
      target = new URL(match[1].replace(/&amp;/g, "&"), "https://www.google.com");
    } catch (err) {
      continue;
    }
    if (target.hostname.endsWith("google.com") && target.pathname === "/url") {
      const next = target.searchParams.get("q") || target.searchParams.get("url");
      if (!next) continue;
      try {
        target = new URL(next);
      } catch (err) {
        continue;
      }
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") continue;
    if (target.hostname.endsWith("google.com")) continue;
    const url = target.toString();
    if (seen.has(url)) continue;
    seen.add(url);
    const after = source.slice(anchorRe.lastIndex, anchorRe.lastIndex + 4000);
    const snippetMatch = after.match(/<div[^>]+class="[^"]*(?:VwiC3b|IsZvec|aCOpRe)[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    results.push({ title: stripTags(match[2]), url: url, snippet: snippetMatch ? stripTags(snippetMatch[1]) : "" });
  }
  return results;
}

function loadSolveku() {
  try {
    return require("solveku");
  } catch (err) {
    throw new SearchError("solveku not installed, run npm install solveku: " + (err && err.message ? err.message : "module not found"));
  }
}

function parseBrowserResults(entries) {
  const results = [];
  const seen = new Set();
  for (const entry of entries || []) {
    if (!entry || !entry.title) continue;
    let target;
    try {
      target = new URL(entry.url);
    } catch (err) {
      continue;
    }
    if (target.hostname.endsWith("google.com") && target.pathname === "/url") {
      const next = target.searchParams.get("q") || target.searchParams.get("url");
      if (!next) continue;
      try {
        target = new URL(next);
      } catch (err) {
        continue;
      }
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") continue;
    if (target.hostname.endsWith("google.com")) continue;
    const url = target.toString();
    if (seen.has(url)) continue;
    seen.add(url);
    const snippet = entry.snippet ? String(entry.snippet).trim() : entry.site ? String(entry.site).trim() : "";
    results.push({ title: String(entry.title).trim(), url: url, snippet: snippet });
  }
  return results.slice(0, 30);
}

async function resolveEntries(entries, options) {
  const opts = options || {};
  const out = [];
  const seen = new Set();
  for (const entry of entries || []) {
    if (!entry || !entry.title) continue;
    let url = String(entry.url || "");
    if (!url) continue;
    if (url.indexOf("/goto") !== -1) {
      try {
        if (typeof opts.resolver === "function") {
          url = await opts.resolver(url);
        } else {
          const res = await fetch(url, {
            headers: { "user-agent": opts.ua || UA, cookie: opts.cookie || "", accept: "text/html" },
            redirect: "follow",
            signal: AbortSignal.timeout(opts.timeout || 15000)
          });
          url = res.url;
        }
      } catch (err) {}
      if (url.indexOf("/goto") !== -1 && typeof opts.browserResolver === "function") {
        try {
          url = await opts.browserResolver(url);
        } catch (err) {}
      }
    }
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ title: entry.title, url: url, snippet: entry.snippet || "", site: entry.site || "" });
  }
  return out;
}

async function navigateToFinal(page, link, timeout) {
  const limit = timeout || 15000;
  await page.goto(link, { waitUntil: "domcontentloaded", timeout: limit });
  const deadline = Date.now() + Math.min(limit, 8000);
  while (Date.now() < deadline) {
    const current = String(await page.url);
    if (current.indexOf("/goto") === -1) return current;
    await page.waitForTimeout(250);
  }
  return String(await page.url);
}

async function createSolver(options) {
  const opts = options || {};
  const solveku = loadSolveku();
  const solver = new solveku.Ayosolve({ headless: true, humanize: true, geoip: true });
  await solver.engine.init();
  return solver;
}

async function runGoogleBrowser(solver, query, options) {
  const opts = options || {};
  const context = await solver.engine.newContext();
  try {
    const page = await context.newPage();
    const target = new URL(opts.googleUrl || GOOGLE_URL);
    target.searchParams.set("q", query);
    target.searchParams.set("hl", opts.hl || "en");
    target.searchParams.set("num", String(opts.num || 10));
    await page.goto(target.toString(), { waitUntil: "domcontentloaded", timeout: opts.timeout || 60000 });
    await page.waitForTimeout(opts.wait_ms || 5000);
    const raw = await page.evaluate(`JSON.stringify({
      ua: navigator.userAgent,
      entries: Array.from(document.querySelectorAll("a")).filter(function (a) { return a.querySelector("h3"); }).map(function (a) {
        var title = a.querySelector("h3").innerText;
        var container = a.closest("div.g") || a.closest("div[data-hveid]") || a.parentElement;
        var text = container ? container.innerText : "";
        var snippetEl = container ? container.querySelector(".VwiC3b, .IsZvec, .aCOpRe, [data-sncf]") : null;
        var snippet = snippetEl ? snippetEl.innerText : (text.indexOf(title) === 0 ? text.slice(title.length) : text.replace(title, ""));
        var cite = container ? container.querySelector("cite") : null;
        return {
          title: title,
          url: a.href,
          snippet: snippet.replace(/\\s+/g, " ").trim().slice(0, 400),
          site: cite ? cite.innerText : ""
        };
      })
    })`);
    const snapshot = JSON.parse(raw);
    const cookies = await context.cookies();
    const cookieHeader = cookies.map(function (c) { return c.name + "=" + c.value; }).join("; ");
    const resolved = await resolveEntries(snapshot.entries, {
      ua: snapshot.ua,
      cookie: cookieHeader,
      timeout: opts.timeout,
      browserResolver: async function (link) {
        return navigateToFinal(page, link, opts.timeout || 15000);
      }
    });
    const results = parseBrowserResults(resolved);
    return { engine: "google-browser", query: query, count: results.length, results: results };
  } finally {
    await solver.engine.closeContext(context);
  }
}

async function searchGoogleBrowser(query, options) {
  const opts = options || {};
  if (opts.solver) return runGoogleBrowser(opts.solver, query, opts);
  const solver = await createSolver(opts);
  try {
    return await runGoogleBrowser(solver, query, opts);
  } finally {
    await solver.close();
  }
}

async function search(query, options) {
  const opts = options || {};
  const q = String(query === undefined || query === null ? "" : query).trim();
  if (!q) throw new SearchError("query required");
  const headers = Object.assign({ "user-agent": UA, "accept-language": "en-US,en;q=0.9", accept: "text/html" }, opts.headers || {});
  const timeout = opts.timeout || 30000;
  const googleInfo = { engine: "google", status: null, blocked: false, results: [] };
  const googleTarget = new URL(opts.googleUrl || GOOGLE_URL);
  googleTarget.searchParams.set("q", q);
  googleTarget.searchParams.set("hl", opts.hl || "en");
  googleTarget.searchParams.set("num", String(opts.num || 10));
  googleTarget.searchParams.set("pws", "0");
  try {
    const res = await request(googleTarget.toString(), { headers: headers, timeout: timeout });
    googleInfo.status = res.status;
    googleInfo.final_url = res.url;
    googleInfo.blocked = googleBlocked(res.body) || res.url.indexOf("consent.") !== -1;
    googleInfo.results = parseGoogleResults(res.body);
    if (!googleInfo.blocked && googleInfo.results.length) {
      return { ok: true, engine: "google", query: q, count: googleInfo.results.length, results: googleInfo.results };
    }
  } catch (err) {
    googleInfo.error = err && err.message ? err.message : String(err);
  }
  if (opts.browser !== false) {
    try {
      const browserResult = await searchGoogleBrowser(q, opts);
      if (browserResult.results.length) {
        browserResult.ok = true;
        browserResult.google = googleInfo;
        return browserResult;
      }
      googleInfo.browser = { count: 0 };
    } catch (err) {
      googleInfo.browser_error = err && err.message ? err.message : String(err);
    }
  }
  return { ok: false, engine: "google", query: q, count: 0, results: [], google: googleInfo };
}

function errorJson(err) {
  return { ok: false, error: { name: err && err.name ? err.name : "Error", message: err && err.message ? err.message : String(err) } };
}

async function main(argv) {
  const query = (argv || process.argv.slice(2)).join(" ").trim();
  if (!query) {
    console.log(JSON.stringify({ ok: false, error: { name: "SearchError", message: "usage: node gsearch.js <query>" } }, null, 2));
    process.exitCode = 1;
    return;
  }
  try {
    const result = await search(query, {
      num: Number(process.env.GSEARCH_NUM || 10),
      hl: process.env.GSEARCH_HL || "en",
      browser: process.env.GSEARCH_NO_BROWSER !== "1"
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.log(JSON.stringify(errorJson(err), null, 2));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  SearchError,
  UA,
  GOOGLE_URL,
  request,
  stripTags,
  googleBlocked,
  parseGoogleResults,
  loadSolveku,
  navigateToFinal,
  createSolver,
  runGoogleBrowser,
  parseBrowserResults,
  resolveEntries,
  searchGoogleBrowser,
  search,
  errorJson,
  main
};