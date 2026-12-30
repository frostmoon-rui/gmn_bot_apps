"""Generate both the portable HTML file and the installable static web launcher."""
import hashlib
import json
import shutil
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"
WORKER = """const cacheName = 'gmn-panel-' + self.registration.scope + '-VERSION';
const assets = ['index.html', 'panel.png', 'manifest.webmanifest', 'register.js'];
const resources = assets.map(name => new URL(name, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(resources)));
});
self.addEventListener('activate', event => {
  const prefix = 'gmn-panel-' + self.registration.scope + '-';
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(
    key => key.startsWith(prefix) && key !== cacheName
  ).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = request.url === self.registration.scope ? resources[0] : request.url;
  if (request.method !== 'GET' || !resources.includes(url)) return;
  event.respondWith(caches.open(cacheName).then(async cache =>
    (await cache.match(url)) || fetch(request)));
});
"""


def build():
    OUT.mkdir(exist_ok=True)
    source = ROOT / "web/index.html"
    shutil.copyfile(source, OUT / "GMN-Panel.html")
    page = source.read_text(encoding="utf8").replace(
        "img-src data:;", "img-src 'self' data:; manifest-src 'self'; worker-src 'self';"
    ).replace("script-src 'unsafe-inline'", "script-src 'self' 'unsafe-inline'").replace(
        "</head>", '<link rel="manifest" href="./manifest.webmanifest">'
        '<link rel="icon" href="./panel.png"><script defer src="./register.js"></script></head>')
    manifest = {
        "name": "GMN Panel", "short_name": "GMN Panel", "id": "./", "scope": "./",
        "start_url": "./index.html", "display": "standalone", "theme_color": "#111522",
        "background_color": "#0c101b",
        "icons": [{"src": "./panel.png", "sizes": "1024x1024", "type": "image/png"}],
    }
    files = {
        "index.html": page.encode(),
        "manifest.webmanifest": json.dumps(manifest, indent=2).encode(),
        "panel.png": (ROOT / "packaging/panel.png").read_bytes(),
        "register.js": b"if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');",
    }
    version = hashlib.sha256(b"".join(files.values()) + WORKER.encode()).hexdigest()[:16]
    files["sw.js"] = WORKER.replace("VERSION", version).encode()
    with ZipFile(OUT / "GMN-Panel-Web.zip", "w", ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)


if __name__ == "__main__":
    build()
