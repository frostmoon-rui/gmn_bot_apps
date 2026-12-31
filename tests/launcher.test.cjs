const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function launcher() {
  const html = fs.readFileSync(path.join(__dirname, "../web/index.html"), "utf8");
  const script = html.match(/<script>([^]*?)<\/script>/)[1];
  const elements = { remember: { checked: false } };
  const element = () => ({append() {}, setAttribute() {}});
  const document = {
    createElement: element,
    getElementById: id => (elements[id] ??= element()),
  };
  const memory = new Map();
  const opened = [];
  const context = {
    URL, document,
    location: {assign: url => opened.push(url)},
    localStorage: {getItem: k => memory.get(k), setItem: (k, v) => memory.set(k, v)},
  };
  vm.runInNewContext(script, context, {timeout: 1000});
  function enter(value) {
    elements.address.value = value;
    elements.address.oninput();
  }
  const connect = () => elements.connect.onsubmit({preventDefault() {}});
  return {enter, connect, elements, opened, memory};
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
  const wc = {on(event,cb){hooks[event]=cb;}, setWindowOpenHandler(){}, getURL(){return "file:///mock/index.html";}};
  const electron = {
    app:{whenReady:()=>({then:fn=>fn()}),on(){}},
    BrowserWindow:class {constructor(){this.webContents=wc;} loadURL(){return Promise.resolve();}},
    Menu:{setApplicationMenu(){},buildFromTemplate(){}},
    session:{defaultSession:{on(){},setPermissionCheckHandler(){},setPermissionRequestHandler(){}}}
  };
  const source = fs.readFileSync(path.join(__dirname,"../desktop/main.cjs"),"utf8");
  vm.runInNewContext(source, {
    __dirname: "/mock", URL, require(name) {
      if(name==="electron")return electron;
      if(name==="node:url")return {pathToFileURL:()=>({href:wc.getURL()})};
      if(name==="node:path")return path;
      throw new Error("Unexpected dependency");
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
