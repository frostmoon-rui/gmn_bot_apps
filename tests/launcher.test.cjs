const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function launcher(overrides = {}) {
  const html = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8");
  const script = html.match(/<script>([^]*?)<\/script>/)[1];
  const elements = { remember: { checked: false } };
  const element = () => ({append() {}, setAttribute() {}, hidden: false, disabled: false, className: "", textContent: ""});
  const document = {
    createElement: element,
    getElementById: id => (elements[id] ??= element()),
  };
  const memory = new Map();
  const opened = [];
  const winListeners = {};
  const context = {
    URL, document, AbortController, Date, setTimeout, clearTimeout,
    window: { addEventListener(name, fn) { (winListeners[name] ??= []).push(fn); } },
    navigator: { onLine: overrides.onLine ?? true },
    fetch: overrides.fetch,
    location: {assign: url => opened.push(url)},
    localStorage: {getItem: k => memory.get(k), setItem: (k, v) => memory.set(k, v)},
  };
  vm.runInNewContext(script, context, {timeout: 1000});
  function enter(value) {
    elements.address.value = value;
    elements.address.oninput();
  }
  const connect = () => elements.connect.onsubmit({preventDefault() {}});
  const probe = () => elements["probe-btn"].onclick();
  const retryProbe = () => elements["probe-retry"].onclick();
  const trigger = name => { for (const fn of winListeners[name] || []) fn(); };
  return {enter, connect, probe, retryProbe, trigger, elements, opened, memory};
}

test("credentials, paths, public HTTP, lookalike hosts and non-web URLs stay local", () => {
  const client = launcher();
  for (const url of ["https://user@example.org", "https://example.org/a", "https://example.org?x",
      "http://example.org", "http://10.1.1.1.example.org", "file:///a", "javascript:alert(1)"]) {
    client.enter(url);
    client.connect();
    client.connect();
    assert.ok(client.elements.message.textContent);
  }
  assert.deepEqual(client.opened, []);
  assert.equal(client.memory.size, 0);
});

test("HTTP needs fresh confirmation after an address change", () => {
  const client = launcher();
  client.enter("http://panel.local:8790");
  client.connect();
  client.enter("http://10.0.0.4:8790");
  client.connect();
  assert.deepEqual(client.opened, []);
  assert.equal(client.elements.warning.hidden, false);
  client.connect();
  assert.deepEqual(client.opened, ["http://10.0.0.4:8790/"]);
  assert.equal(client.memory.size, 0);
});

test("javascript, file, non-loopback HTTP, userinfo, query and path URLs are rejected", () => {
  const client = launcher();
  const rejected = [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "http://example.org",
    "https://panel.example.org@evil.test",
    "https://panel.example.org?x=1",
    "https://panel.example.org/admin",
  ];
  for (const url of rejected) {
    client.enter(url);
    client.connect();
    client.connect();
    assert.ok(client.elements.message.textContent, "expected an error message for " + url);
  }
  assert.deepEqual(client.opened, []);
  assert.equal(client.memory.size, 0);
});

test("desktop origin lock treats a fake-suffix lookalike as a different origin", () => {
  const source = fs.readFileSync(path.join(__dirname, "../desktop/main.cjs"), "utf8");
  // The desktop shell pins navigation to the first resolved origin and
  // compares every later navigation with an exact origin equality check.
  assert.ok(source.includes("u.origin===origin"), "desktop guard must pin by exact origin");
  assert.ok(source.includes("u.username"), "desktop guard must reject userinfo");
  assert.ok(source.includes('["https:","http:"]'), "desktop guard must allow only http(s)");
  const pinned = new URL("https://panel.example.org").origin;
  const lookalike = new URL("https://panel.example.org.evil.test").origin;
  const sameHostPath = new URL("https://panel.example.org/admin").origin;
  assert.notEqual(lookalike, pinned, "suffix lookalike must not share the pinned origin");
  assert.equal(sameHostPath, pinned, "paths on the pinned host keep the same origin");
});

test("HTTPS default and optional recent list keep four distinct origins", () => {
  const client = launcher();
  client.elements.remember.checked = true;
  for (const n of [1,2,3,4,5,3]) {
    client.enter("node" + n + ".example.org");
    client.connect();
  }
  assert.equal(client.opened[0], "https://node1.example.org/");
  assert.deepEqual(JSON.parse(client.memory.get("servers")),
    [3,5,4,2].map(n => "https://node" + n + ".example.org"));
});

test("normalized paths, port zero and reserved launcher host never connect", () => {
  const client = launcher();
  for(const value of ["http://panel.local/a/..","https://panel.example.org:0/",
      "https://launcher.invalid/","https://panel.example.org/%2E","https://panel.example.org:"]){
    client.enter(value);
    client.connect();
    client.connect();
  }
  assert.deepEqual(client.opened,[]);
});

test("the actual Electron handlers refuse public HTTP, cross-origin redirects and webviews", () => {
  const hooks = {};
  const loadedUrls = [];
  const openedExternal = [];
  let winOpenHandler = null;
  let webRequestHandler = null;
  let reloadCount = 0;
  let zoomLevel = 0;
  const wc = {
    on(event,cb){hooks[event]=cb;},
    setWindowOpenHandler(cb){winOpenHandler=cb;},
    getURL(){return "file:///mock/index.html";},
    stop(){},
    reload(){reloadCount++;},
    getZoomLevel(){return zoomLevel;},
    setZoomLevel(v){zoomLevel=v;},
  };
  const electron = {
    app:{whenReady:()=>({then:fn=>fn()}),on(){},getPath(){return "/mock/userdata";}},
    BrowserWindow:class {constructor(){this.webContents=wc;} on(){} loadURL(u){loadedUrls.push(u);return Promise.resolve();}},
    Menu:{setApplicationMenu(){},buildFromTemplate(){}},
    dialog:{showMessageBox(){}},
    screen:{getAllDisplays(){return [{workArea:{x:0,y:0,width:1920,height:1080}}];}},
    shell:{openExternal(u){openedExternal.push(u);}},
    session:{defaultSession:{on(){},setPermissionCheckHandler(){},setPermissionRequestHandler(){},webRequest:{onCompleted(_,cb){webRequestHandler=cb;}}}}
  };
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname,"../desktop/main.cjs"),"utf8");
  vm.runInNewContext(source, {
    __dirname: "/mock", URL, module: mod, exports: mod.exports, setTimeout, clearTimeout,
    require(name) {
      if(name==="electron")return electron;
      if(name==="node:url")return {pathToFileURL:()=>({href:wc.getURL()})};
      if(name==="node:path")return path;
      if(name==="node:fs")return {existsSync:()=>false,readFileSync:()=>"{}",mkdirSync(){},writeFileSync(){}};
      throw new Error("Unexpected dependency: " + name);
    }
  }, {timeout:1000});
  function allows(type,url){
    let ok=true;
    hooks[type]({type,preventDefault(){ok=false;}},url);
    return ok;
  }
  assert.equal(allows("will-attach-webview"),false);
  assert.equal(allows("will-redirect","https://panel.example.org/"),false);
  for(const value of ["http://example.org/","https://panel.example.org/path","http://127.example.org/",
      "http://localhost:0/","https://launcher.invalid/","file:///tmp/"])
    assert.equal(allows("will-navigate",value),false,value);
  assert.equal(allows("will-navigate","https://panel.example.org/"),true);
  assert.equal(allows("will-redirect","https://panel.example.org:443/login"),true);
  for(const value of ["https://panel.example.org.bad.example/","https://panel.example.org:9443/",
      "https://user@panel.example.org/","http://panel.example.org/"])
    assert.equal(allows("will-redirect",value),false,value);
  assert.equal(allows("will-frame-navigate","https://panel.example.org/embed"),true);
  assert.equal(allows("will-frame-navigate","https://attacker.example/embed"),false);

  // External popups stay denied in-app and only hand validated external HTTPS links to OS browser
  assert.equal(winOpenHandler({url:"https://ssh.example.org/terminal"}).action, "deny");
  assert.equal(winOpenHandler({url:"http://evil.example/plain"}).action, "deny");
  assert.equal(winOpenHandler({url:"javascript:alert(1)"}).action, "deny");
  assert.equal(winOpenHandler({url:"https://user:pass@ssh.example.org/"}).action, "deny");
  assert.deepEqual(openedExternal, ["https://ssh.example.org/terminal"]);

  // Main-frame load failure and HTTP 502/503 render embedded local error page with retry link
  const beforeFail = loadedUrls.length;
  hooks["did-fail-load"]({}, -105, "ERR_NAME_NOT_RESOLVED", "https://panel.example.org/", true);
  assert.equal(loadedUrls.length, beforeFail + 1);
  assert.ok(loadedUrls.at(-1).startsWith("data:text/html;charset=utf-8,"));
  const decodedFail = decodeURIComponent(loadedUrls.at(-1).slice("data:text/html;charset=utf-8,".length));
  assert.ok(decodedFail.includes("ERR_NAME_NOT_RESOLVED"));
  assert.ok(decodedFail.includes('href="https://panel.example.org/"'));

  // Pressing F5 on the error screen retries origin + "/" instead of reloading the data: error page
  const reloadsBeforeF5 = reloadCount;
  let f5Prevented = false;
  hooks["before-input-event"]({preventDefault(){f5Prevented=true;}}, {type:"keyDown",key:"F5"});
  assert.equal(f5Prevented, true);
  assert.equal(reloadCount, reloadsBeforeF5, "F5 on error screen must not reload data: URL");
  assert.equal(loadedUrls.at(-1), "https://panel.example.org/");

  // Pressing F5 on a live page reloads normally; Ctrl/Cmd +=, -, 0 adjust and reset zoom
  hooks["before-input-event"]({preventDefault(){}}, {type:"keyDown",key:"F5"});
  assert.equal(reloadCount, reloadsBeforeF5 + 1);
  hooks["before-input-event"]({preventDefault(){}}, {type:"keyDown",key:"=",control:true});
  assert.equal(zoomLevel, 0.5);
  hooks["before-input-event"]({preventDefault(){}}, {type:"keyDown",key:"-",control:true});
  assert.equal(zoomLevel, 0);
  hooks["before-input-event"]({preventDefault(){}}, {type:"keyDown",key:"=",meta:true});
  assert.equal(zoomLevel, 0.5);
  hooks["before-input-event"]({preventDefault(){}}, {type:"keyDown",key:"0",control:true});
  assert.equal(zoomLevel, 0);

  // Verify HTTP 502 interception after retry restored showingError=false
  webRequestHandler({resourceType:"mainFrame",statusCode:502,url:"https://panel.example.org/"});
  const decoded502 = decodeURIComponent(loadedUrls.at(-1).slice("data:text/html;charset=utf-8,".length));
  assert.ok(decoded502.includes("HTTP 502"));
});

test("desktop window bounds clamp safely when secondary displays disconnect and reject corrupt state", () => {
  const mod = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname,"../desktop/main.cjs"),"utf8");
  vm.runInNewContext(source, {
    __dirname: "/mock", URL, module: mod, exports: mod.exports, setTimeout, clearTimeout,
    require(name) {
      if(name==="electron")return {app:{whenReady:()=>({then(){}}),on(){}},BrowserWindow:class{},Menu:{},dialog:{},screen:{},shell:{},session:{}};
      if(name==="node:url")return {pathToFileURL:()=>({href:"file:///mock/index.html"})};
      if(name==="node:path")return path;
      if(name==="node:fs")return {existsSync:()=>false,readFileSync:()=>"{}",mkdirSync(){},writeFileSync(){}};
      throw new Error("Unexpected dependency: " + name);
    }
  }, {timeout:1000});
  const { clampWindowBounds, buildErrorPage, resolveShortcutAction } = mod.exports;
  assert.equal(resolveShortcutAction({ type: "keyDown", key: "F5" }, { origin: "https://panel.example.org", showingError: true }), "retry");
  assert.equal(resolveShortcutAction({ type: "keyDown", key: "F5" }, { origin: "https://panel.example.org", showingError: false }), "reload");
  assert.equal(resolveShortcutAction({ type: "keyDown", key: "F5" }, { origin: null, showingError: true }), null);
  assert.equal(resolveShortcutAction({ type: "keyDown", key: "=", control: true }, {}), "zoomIn");
  assert.equal(resolveShortcutAction({ type: "keyDown", key: "-", meta: true }, {}), "zoomOut");
  assert.equal(resolveShortcutAction({ type: "keyDown", key: "0", control: true }, {}), "resetZoom");
  assert.equal(resolveShortcutAction({ type: "keyUp", key: "F5" }, { origin: "https://panel.example.org", showingError: true }), null);
  const primaryOnly = [{ workArea: { x: 0, y: 0, width: 1440, height: 900 } }];

  // Disconnected secondary display at x=2800 gets clamped completely inside primary workArea
  const clamped = clampWindowBounds({ x: 2800, y: -400, width: 2000, height: 1200, isMaximized: false }, primaryOnly);
  assert.equal(clamped.width, 1440);
  assert.equal(clamped.height, 900);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 0);

  // Tiny or corrupt saved bounds clamp safely to minWidth/minHeight and defaults
  const tiny = clampWindowBounds({ x: 100, y: 100, width: 50, height: 60 }, primaryOnly);
  assert.equal(tiny.width, 380);
  assert.equal(tiny.height, 520);
  const corrupt = clampWindowBounds({ x: NaN, y: Infinity, width: "bad", height: null }, primaryOnly);
  assert.equal(corrupt.width, 1190);
  assert.equal(corrupt.height, 820);
  assert.equal("x" in corrupt, false);

  // Diagnostic error page strictly escapes HTML/XSS payloads and blocks javascript: retry URLs
  const evilDataUrl = buildErrorPage({
    panelOrigin: "https://panel.example.org",
    retryUrl: 'javascript:alert(1)" onclick="alert(2)',
    reason: '<script>alert("xss")</script>',
    code: -7,
    startUrl: "file:///mock/index.html",
  });
  const decoded = decodeURIComponent(evilDataUrl.slice("data:text/html;charset=utf-8,".length));
  assert.ok(!decoded.includes("<script>alert"));
  assert.ok(!decoded.includes("javascript:alert"));
  assert.ok(decoded.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
  assert.ok(decoded.includes('href="https://panel.example.org/"'));
  assert.ok(decoded.includes("default-src 'none'"));
});

test("web launcher connectivity probe handles offline, reachable, timeout, and invalid origins", async () => {
  // Offline state avoids fetch and shows retry button
  let fetchCalls = 0;
  const offlineClient = launcher({ onLine: false, fetch: async () => { fetchCalls++; return {}; } });
  offlineClient.enter("https://panel.example.org");
  assert.equal(await offlineClient.probe(), false);
  assert.equal(fetchCalls, 0);
  assert.equal(offlineClient.elements["probe-box"].className, "err");
  assert.equal(offlineClient.elements["probe-retry"].hidden, false);

  // Reachable origin succeeds with ok state
  const okClient = launcher({ onLine: true, fetch: async (u) => { fetchCalls++; assert.equal(u, "https://panel.example.org/"); return {}; } });
  okClient.enter("https://panel.example.org");
  assert.equal(await okClient.probe(), true);
  assert.equal(fetchCalls, 1);
  assert.equal(okClient.elements["probe-box"].className, "ok");
  assert.equal(okClient.elements["probe-retry"].hidden, true);

  // Timeout/network failure displays troubleshooting guidance and retry action
  const errClient = launcher({
    onLine: true,
    fetch: async () => {
      const e = new Error("aborted");
      e.name = "AbortError";
      throw e;
    },
  });
  errClient.enter("https://panel.example.org");
  assert.equal(await errClient.probe(), false);
  assert.equal(errClient.elements["probe-box"].className, "err");
  assert.ok(errClient.elements["probe-status"].textContent.includes("Cloudflare Tunnel"));
  assert.equal(errClient.elements["probe-retry"].hidden, false);

  // pagehide aborts an in-flight connectivity probe cleanly without leaking an error state
  let capturedSignal = null;
  const pagehideClient = launcher({
    onLine: true,
    fetch: (_u, opts) => new Promise((_resolve, reject) => {
      capturedSignal = opts.signal;
      opts.signal.addEventListener("abort", () => {
        const e = new Error("aborted");
        e.name = "AbortError";
        reject(e);
      });
    }),
  });
  pagehideClient.enter("https://panel.example.org");
  const pending = pagehideClient.probe();
  assert.ok(capturedSignal && !capturedSignal.aborted);
  pagehideClient.trigger("pagehide");
  assert.equal(capturedSignal.aborted, true);
  assert.equal(await pending, false);
  assert.equal(pagehideClient.elements["probe-box"].className, "");
});

test("RFC 6761 *.localhost is permitted over HTTP while invalid IPv4 octets and bare .local are rejected", () => {
  const client = launcher();
  for (const bad of ["http://10.999.0.1:8790", "http://10.01.0.1:8790", "http://192.168.1.256",
      "http://.local:8790", "http://.localhost:8790", "http://local:8790"]) {
    client.enter(bad);
    client.connect();
    client.connect();
    assert.ok(client.elements.message.textContent, "expected rejection for " + bad);
  }
  assert.deepEqual(client.opened, []);

  client.enter("http://panel.localhost:8790");
  client.connect();
  assert.equal(client.elements.warning.hidden, false);
  client.connect();
  assert.deepEqual(client.opened, ["http://panel.localhost:8790/"]);
});

test("QQ QR image polling and no-store API requests bypass error interception and SW cache", () => {
  // 1) Electron keeps the loaded panel intact when /api/qq/qr/image subresource returns 204/502/503 or fails
  const hooks = {};
  const loadedUrls = [];
  let webRequestHandler = null;
  const wc = {
    on(event, cb) { hooks[event] = cb; },
    setWindowOpenHandler() {},
    getURL() { return "file:///mock/index.html"; },
    stop() {},
    reload() {},
    setZoomLevel() {},
  };
  const electron = {
    app: { whenReady: () => ({ then: fn => fn() }), on() {}, getPath() { return "/mock/userdata"; } },
    BrowserWindow: class { constructor() { this.webContents = wc; } on() {} loadURL(u) { loadedUrls.push(u); return Promise.resolve(); } },
    Menu: { setApplicationMenu() {}, buildFromTemplate() {} },
    dialog: { showMessageBox() {} },
    screen: { getAllDisplays() { return [{ workArea: { x: 0, y: 0, width: 1280, height: 800 } }]; } },
    shell: { openExternal() {} },
    session: { defaultSession: { on() {}, setPermissionCheckHandler() {}, setPermissionRequestHandler() {}, webRequest: { onCompleted(_, cb) { webRequestHandler = cb; } } } },
  };
  const mod = { exports: {} };
  const mainSrc = fs.readFileSync(path.join(__dirname, "../desktop/main.cjs"), "utf8");
  vm.runInNewContext(mainSrc, {
    __dirname: "/mock", URL, module: mod, exports: mod.exports, setTimeout, clearTimeout,
    require(name) {
      if (name === "electron") return electron;
      if (name === "node:url") return { pathToFileURL: () => ({ href: wc.getURL() }) };
      if (name === "node:path") return path;
      if (name === "node:fs") return { existsSync: () => false, readFileSync: () => "{}", mkdirSync() {}, writeFileSync() {} };
      throw new Error("Unexpected dependency: " + name);
    },
  }, { timeout: 1000 });

  let navOk = true;
  hooks["will-navigate"]({ type: "will-navigate", preventDefault() { navOk = false; } }, "https://panel.example.org/");
  assert.equal(navOk, true);
  const countAfterLoad = loadedUrls.length;

  for (const statusCode of [200, 204, 502, 503, 504]) {
    webRequestHandler({
      resourceType: "image",
      statusCode,
      url: "https://panel.example.org/api/qq/qr/image?t=1798765432",
    });
    webRequestHandler({
      resourceType: "xhr",
      statusCode,
      url: "https://panel.example.org/api/qq/status",
    });
  }
  hooks["did-fail-load"]({}, -105, "ERR_ABORTED", "https://panel.example.org/api/qq/qr/image?t=1", false);
  assert.equal(loadedUrls.length, countAfterLoad, "subresource QR polling errors must not replace the panel");

  // 2) PWA service worker template in tools/web.py must never intercept /api/qq/qr/image or /api/qq/status
  const webPy = fs.readFileSync(path.join(__dirname, "../tools/web.py"), "utf8");
  const swMatch = webPy.match(/WORKER = """([\s\S]*?)"""/);
  assert.ok(swMatch, "expected WORKER template in tools/web.py");
  const listeners = {};
  const scope = "https://panel.example.org/";
  vm.runInNewContext(swMatch[1].replace("VERSION", "test123"), {
    URL,
    self: {
      registration: { scope },
      addEventListener(name, fn) { listeners[name] = fn; },
    },
    caches: { open: async () => ({ match: async () => null }) },
    fetch: async () => ({ ok: true }),
  }, { timeout: 1000 });

  for (const apiUrl of [
    "https://panel.example.org/api/qq/qr/image?t=1",
    "https://panel.example.org/api/qq/status",
    "https://panel.example.org/api/model-routes",
  ]) {
    let intercepted = false;
    listeners.fetch({
      request: { method: "GET", url: apiUrl },
      respondWith() { intercepted = true; },
    });
    assert.equal(intercepted, false, "service worker must bypass " + apiUrl);
  }
});
