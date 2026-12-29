const $ = (s) => document.querySelector(s), form = $("form"), go = $(".go"), bad = $(".bad"), wait = $(".wait"), BASE = new URL(".", location.href).pathname, next = new URLSearchParams(location.search).get("next");
const say = (m) => { bad.textContent = m; bad.hidden = !m; }, busy = (m) => { go.disabled = !!m; wait.textContent = m; wait.hidden = !m; };
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), utf = (s) => new TextEncoder().encode(s), hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const inside = () => { const to = next && /^\/(?!\/)/.test(next) ? next : "/welcome"; location.replace(BASE.replace(/\/$/, "") + to); };
async function worker() {
  if (!("serviceWorker" in navigator) || !crypto.subtle || !window.DecompressionStream) throw new Error("This browser cannot run the demo. Please use an up-to-date Chrome, Edge, Safari or Firefox, and not a private window.");
  const r = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }); await r.update().catch(() => {});
  const w = r.installing ?? r.waiting; if (w && w.state !== "activated") await new Promise((ok) => { w.addEventListener("statechange", () => ["activated", "redundant"].includes(w.state) && ok()); if (w.state === "activated") ok(); });
  return (await navigator.serviceWorker.ready).active;
}
const ask = (w, m) => new Promise((ok, no) => { const c = new MessageChannel(); c.port1.onmessage = (e) => (e.data.ok ? ok(e.data) : no(new Error(e.data.error))); w.postMessage(m, [c.port2]); });
/* The parcel is encrypted, so it can already load while somebody types. */
const load = { got: 0, all: 0, done: null };
load.done = (async () => {
  const { build } = await (await fetch("keys.json", { cache: "no-store" })).json(), store = await caches.open(`edgeswipe-${build}`);
  await Promise.all(["app", "one", "two"].map(async (n) => {
    const at = `${BASE}data/${n}-${build}.bin`; if (await store.match(at)) return; const r = await fetch(at); if (!r.ok) throw new Error(n); load.all += Number(r.headers.get("content-length")) || 0;
    const parts = [], from = r.body.getReader(); for (let x; !(x = await from.read()).done; ) { parts.push(x.value); load.got += x.value.length; } await store.put(at, new Response(new Blob(parts)));
  }));
})().catch(() => {}); // the worker loads what is missing
/** The password opens the key, and the key opens the product. A wrong password opens nothing, there is no list to compare with. */
async function unlock(name, password) {
  const k = await (await fetch("keys.json", { cache: "no-store" })).json(), id = hex(await crypto.subtle.digest("SHA-256", utf(`edgeswipe:${name}`))).slice(0, 16), u = k.users[id] ?? Object.values(k.users)[0];
  const raw = await crypto.subtle.importKey("raw", utf(password), "PBKDF2", false, ["deriveKey"]), lock = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: bytes(u.salt), iterations: k.rounds }, raw, { name: "AES-GCM", length: 256 }, false, ["decrypt"]), box = bytes(u.box);
  try { if (!k.users[id]) throw 0; const key = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.slice(0, 12) }, lock, box.slice(12)); return await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]); } catch { return null; }
}
$("#show").onclick = (e) => { const p = $("#password"), on = p.type === "password"; p.type = on ? "text" : "password"; e.target.textContent = on ? "Hide" : "Show"; e.target.setAttribute("aria-pressed", String(on)); };
form.onsubmit = async (e) => {
  e.preventDefault(); say(""); busy("Checking your password");
  try {
    const name = $("#user").value.trim().toLowerCase(), key = await unlock(name, $("#password").value.trim()); if (!key) { busy(""); say("The username or the password is not right."); $("#password").select(); return; }
    const tell = () => busy(load.all && load.got < load.all ? `Loading your workspace, ${Math.floor((100 * load.got) / load.all)}%` : "Opening your workspace"), tick = setInterval(tell, 200); tell(); try { await load.done; } finally { clearInterval(tick); } busy("Opening your workspace"); const w = await worker(); await ask(w, { do: "in", name, key }); inside();
  } catch (x) { busy(""); say(x.message || "That did not work. Please load the page again."); }
};
(async () => { const r = await navigator.serviceWorker?.getRegistration().catch(() => null); if (!r?.active) return; const w = await worker(); if (new URLSearchParams(location.search).has("out")) { await ask(w, { do: "out" }); history.replaceState(null, "", BASE); return; } const me = await ask(w, { do: "who" }); if (me.name) inside(); })().catch(() => {});

/* the dots of the wordmark: a card payment sends one dot on its way */
const c = $("canvas"), x = c.getContext("2d"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let W, H, dots = []; const G = 34;
const size = () => { const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio); W = r.width; H = r.height; c.width = W * d; c.height = H * d; x.setTransform(d, 0, 0, d, 0, 0); dots = []; for (let i = 0; i * G < W + G; i++) for (let j = 0; j * G < H + G; j++) dots.push([i * G + G / 2, j * G + G / 2]); if (calm) draw(2600); };
function draw(t) { x.clearRect(0, 0, W, H); const at = ((t / 5200) % 1.5) * (W + H) - H * .2; for (const [a, b] of dots) { const d = Math.abs(a + b * .55 - at), k = Math.max(0, 1 - d / 190), fade = Math.min(1, Math.max(.0, (a / W) * 1.1 - .1)); x.beginPath(); x.arc(a, b, 2.2 + k * 5, 0, 7); x.fillStyle = k > .86 ? `rgba(245,132,35,${fade})` : `rgba(120,165,220,${(.16 + k * .5) * fade})`; x.fill(); } if (!calm) requestAnimationFrame(draw); }
new ResizeObserver(size).observe(c); if (!calm) requestAnimationFrame(draw);
