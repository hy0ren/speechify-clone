// Headless smoke test for Aloud: stub the DOM, load app.js, exercise logic.
const fs = require("fs");

function makeEl() {
  const el = {
    children: [], listeners: {}, style: {}, dataset: {}, attrs: {},
    className: "", textContent: "", innerHTML: "", value: "", title: "",
    classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { this.children.push(...cs); },
    matches() { return false; },
    getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, width: 100 }; },
    scrollIntoView() {},
  };
  return el;
}

const elements = {};
global.document = {
  querySelector(sel) { return (elements[sel] ||= makeEl()); },
  querySelectorAll() { return []; },
  createElement() { return makeEl(); },
  createTextNode(t) { return { text: t }; },
  head: makeEl(),
  addEventListener() {},
};
const store = {};
global.localStorage = {
  getItem: (k) => store[k] ?? null,
  setItem: (k, v) => { store[k] = v; },
};
global.window = {
  speechSynthesis: { getVoices: () => [], cancel(){}, speak(){}, addEventListener(){} },
  scrollTo() {}, innerHeight: 800,
};
global.speechSynthesis = window.speechSynthesis;
global.SpeechSynthesisUtterance = function (t) { this.text = t; };
global.alert = (m) => { throw new Error("alert: " + m); };
"speechSynthesis" in window; // mirror the app's check

let src = fs.readFileSync(require("path").join(__dirname, "..", "js", "app.js"), "utf8");
// Expose internals for testing.
src += `
;module.exports = { splitSentences, splitWords, countWords, loadDocs, addDoc, openReader, reader, estimateMinutes };
`;
const mod = { exports: {} };
new Function("module", "exports", "require", src)(mod, mod.exports, require);
const app = mod.exports;

const assert = require("assert");

// Sample doc was seeded on init
const docs = app.loadDocs();
assert.strictEqual(docs.length, 1, "sample doc seeded");
assert.strictEqual(docs[0].id, "sample");

// Sentence/word splitting with offsets
const sents = app.splitSentences("Hello world. This is a test!\nA new line here");
assert.strictEqual(sents.length, 3, `sentences: ${sents.length}`);
assert.strictEqual(sents[0].text.trim(), "Hello world.");
const words = app.splitWords("  foo bar");
assert.deepStrictEqual(words.map(w => w.text), ["foo", "bar"]);
assert.strictEqual(words[0].offset, 2);

// Word offsets map back into the sentence text exactly
for (const s of sents) {
  for (const w of app.splitWords(s.text)) {
    assert.strictEqual(s.text.slice(w.offset, w.offset + w.text.length), w.text);
  }
}

// addDoc + auto-title
app.addDoc("", "Some brand new document text for testing purposes only.");
const docs2 = app.loadDocs();
assert.strictEqual(docs2.length, 2);
assert.ok(docs2[0].title.length > 0, "auto title generated");

// openReader builds sentence/word structure
app.openReader(docs2[0].id);
assert.ok(app.reader.sentences.length >= 1, "reader sentences built");
assert.strictEqual(app.reader.totalWords, app.countWords(docs2[0].text), "word counts agree");
assert.ok(app.reader.sentences.every(s => s.el && s.words.every(w => w.el)), "all spans created");

// time estimate
assert.strictEqual(app.estimateMinutes(340, 2), 1);
assert.strictEqual(app.estimateMinutes(1700, 1), 10);

console.log("ALL SMOKE TESTS PASSED");
