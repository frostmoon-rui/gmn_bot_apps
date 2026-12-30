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
