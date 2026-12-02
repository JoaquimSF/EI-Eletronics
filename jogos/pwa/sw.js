/* Noite de Jogos: guarda o app no celular para abrir rápido.
   A página principal busca sempre a versão mais nova primeiro (para as atualizações chegarem)
   e só usa a cópia guardada quando não há internet. */
const VERSAO = "ndj-v1";
const BASE = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
const SEM_REDE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Noite de Jogos</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#ffd23f;font-family:system-ui,sans-serif;color:#141414;text-align:center;padding:24px"><div><h1 style="margin:0 0 8px">Sem conexão</h1><p>O Noite de Jogos precisa de internet para juntar a galera na sala. Confira o Wi-Fi ou os dados móveis e tente de novo.</p></div></body>';

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(VERSAO).then(x => x.put("index.html", c)); return r; })
      .catch(() => caches.match("index.html").then(r => r || new Response(SEM_REDE, { headers: { "Content-Type": "text/html; charset=utf-8" } }))));
    return;
  }
  e.respondWith(caches.match(req).then(r => r || fetch(req)));
});
