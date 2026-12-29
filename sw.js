/* Edgeswipe on a host that only serves files. The product is one encrypted parcel. After a sign-in this worker opens it and answers every request from inside the browser. */
const BUILD = "1abb3cf33f", BASE = new URL(self.registration.scope).pathname.replace(/\/$/, ""), OPEN = /^\/($|index\.html$|login\.(js|css)$|sw\.js$|keys\.json$|data\/|open\/|404\.html$|robots\.txt$|favicon)/;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(Promise.all([self.clients.claim(), caches.keys().then((l) => Promise.all(l.filter((n) => /^edgeswipe-/.test(n) && n !== `edgeswipe-${BUILD}`).map((n) => caches.delete(n))))])));

/* ---------- what stays in this browser ---------- */
const store = (mode, fn) => new Promise((ok, no) => { const r = indexedDB.open("edgeswipe", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onerror = () => no(r.error);
  r.onsuccess = () => { const t = r.result.transaction("kv", mode), q = fn(t.objectStore("kv")); t.oncomplete = () => { r.result.close(); ok(q?.result); }; t.onerror = t.onabort = () => { r.result.close(); no(t.error); }; }; });
const get = (k) => store("readonly", (s) => s.get(k)), put = (k, v) => store("readwrite", (s) => s.put(v, k)), drop = (k) => store("readwrite", (s) => s.delete(k));

/* ---------- the parcel ---------- */
const parcels = {};
async function part(name, key, zipped = true) {
  const at = `${BASE}/data/${name}`, r = (await caches.match(at)) ?? (await fetch(at)); // the sign-in page has often loaded it already if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const b = await r.arrayBuffer(), plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12) }, key, b.slice(12));
  return new Uint8Array(zipped ? await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : plain);
}
function unpack(b) { const n = new DataView(b.buffer, b.byteOffset).getUint32(0), list = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), m = new Map(); let at = 4 + n; for (const [p, len] of list) { m.set(p, b.subarray(at, at + len)); at += len; } return m; }
let running = null, who = null; const trouble = []; self.__trouble = (e) => { trouble.push(String(e?.stack ?? e).slice(0, 1500)); trouble.splice(0, trouble.length - 10); };
async function start() {
  const me = await get("me"); if (!me) return null; who = me.name;
  const [app, one, two] = await Promise.all([part(`app-${BUILD}.bin`, me.key), part(`one-${BUILD}.bin`, me.key), part(`two-${BUILD}.bin`, me.key)]), files = unpack(app), text = (p) => new TextDecoder().decode(files.get(p));
  (0, eval)(text("/server.js")); const saved = await get(`state-${me.name}`).catch(() => null);
  const go = (s) => self.__edgeswipe.boot({ files, wasm: files.get("/sqlite3.wasm"), seeds: { one, "two-7d": two }, base: BASE, origin: location.origin, saved: s });
  let engine; try { engine = await go(saved?.build === BUILD ? saved.state : undefined); } catch (e) { if (!saved) throw e; console.warn("The saved state did not open, so the demo starts fresh.", e); await drop(`state-${me.name}`); engine = await go(); }
  return { engine, files, key: me.key, films: JSON.parse(text("/films.json")) };
}
const ready = () => (running ??= start().then((x) => { if (!x) running = null; return x; }, (e) => { running = null; throw e; }));
let saving = null;
const save = () => (saving ??= new Promise((r) => setTimeout(r, 400)).then(async () => { saving = null; const x = await running; if (!x || !who) return; const state = x.engine.save(); if (state) await put(`state-${who}`, { build: BUILD, state }); }).catch((e) => { saving = null; console.warn("Not saved", e); }));

self.addEventListener("message", (e) => { const reply = (m) => e.ports[0]?.postMessage(m), d = e.data ?? {};
  e.waitUntil((async () => { try {
    if (d.do === "in") { await put("me", { name: d.name, key: d.key }); running = null; await ready(); reply({ ok: true }); }
    else if (d.do === "out") { await saving; await drop("me"); running = null; who = null; reply({ ok: true }); }
    else if (d.do === "who") reply({ ok: true, name: (await get("me"))?.name ?? null });
  } catch (x) { reply({ ok: false, error: String(x?.message ?? x) }); } })()); });

/* ---------- requests ---------- */
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", svg: "image/svg+xml", webp: "image/webp", json: "application/json" };
async function film(x, name, r) {
  const f = x.films[name]; if (!f) return new Response("", { status: 404 }); const b = (parcels[name] ??= await part(f, x.key, false)), m = /^bytes=(\d*)-(\d*)$/.exec(r.headers.get("range") ?? ""), h = { "content-type": "video/mp4", "accept-ranges": "bytes" };
  if (!m || !(m[1] || m[2])) return new Response(b, { headers: { ...h, "content-length": String(b.length) } });
  const from = m[1] ? +m[1] : Math.max(0, b.length - m[2]), to = m[1] && m[2] ? Math.min(+m[2], b.length - 1) : b.length - 1;
  return new Response(b.subarray(from, to + 1), { status: 206, headers: { ...h, "content-range": `bytes ${from}-${to}/${b.length}`, "content-length": String(to - from + 1) } });
}
async function answer(e, url, path) {
  const r = e.request, page = r.mode === "navigate", x = await ready();
  if (!x) return page ? Response.redirect(`${location.origin}${BASE}/?next=${encodeURIComponent(path + url.search + url.hash)}`) : new Response(JSON.stringify({ error: { code: "sign_in", message: "Please sign in." } }), { status: 401, headers: { "content-type": TYPES.json } });
  let bank = 1; if (/^\/two(\/|$)/.test(path)) { bank = 2; path = path.slice(4) || "/"; } else if (!page) { const from = r.referrer || (e.clientId && (await self.clients.get(e.clientId))?.url) || ""; if (from.startsWith(`${location.origin}${BASE}/two/`)) bank = 2; }
  if (path === "/inside/who.json") return new Response(JSON.stringify({ name: who }), { headers: { "content-type": TYPES.json } });
  if (path === "/inside/films.json") return new Response(JSON.stringify(Object.keys(x.films)), { headers: { "content-type": TYPES.json } });
  if (path === "/inside/trouble.json") return new Response(JSON.stringify(trouble), { headers: { "content-type": TYPES.json } });
  const own = path === "/welcome" ? "/inside/welcome.html" : path, f = own.startsWith("/inside/") && x.files.get(own);
  let a; if (f) a = new Response(f, { headers: { "content-type": TYPES[own.split(".").at(-1)] ?? "application/octet-stream" } });
  else { const m = /^\/learn\/films\/([a-z-]+\.mp4)$/.exec(path); if (m) return film(x, m[1], r); a = await x.engine.ask(bank, r, path + url.search); e.waitUntil(save()); }
  if (!/text\/html/.test(a.headers.get("content-type") ?? "")) return a;
  const h = new Headers(a.headers); return new Response((await a.text()).replace("<head>", `<head><script src="/inside/paths.js" data-base="${BASE}"></script>`), { status: a.status, headers: h });
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url); if (url.origin !== location.origin) return;
  const inside = url.pathname === BASE || url.pathname.startsWith(`${BASE}/`), path = inside ? url.pathname.slice(BASE.length) || "/" : url.pathname;
  if (inside && OPEN.test(path)) return;
  e.respondWith(answer(e, url, path).catch((x) => { self.__trouble(new Error(`${path}: ${x?.stack ?? x}`)); return new Response(JSON.stringify({ error: { code: "internal", message: "Something went wrong. Please load the page again." } }), { status: 500, headers: { "content-type": TYPES.json } }); }));
});
