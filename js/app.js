/* ============================================================
   Aloud — a text-to-speech reader built on the Web Speech API.
   No server, no accounts, no API keys. Documents live in
   localStorage; speech comes from the voices installed on
   your device.
   ============================================================ */

"use strict";

/* ---------------- storage ---------------- */

const STORE_KEY = "aloud.docs.v1";
const PREFS_KEY = "aloud.prefs.v1";

function loadDocs() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
  catch { return []; }
}

function saveDocs(docs) {
  localStorage.setItem(STORE_KEY, JSON.stringify(docs));
}

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; }
  catch { return {}; }
}

function savePrefs(prefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

const SAMPLE_DOC = {
  id: "sample",
  title: "Welcome to Aloud",
  text:
`Aloud turns anything you can read into something you can hear.

Press play and this paragraph will be read to you, word by word, with the current word lit up like the needle of a radio dial. Click any sentence to jump straight to it.

Use the speed slider to listen faster — most people are comfortable well above normal speaking pace after a few days of practice. Use the voice menu to pick any voice installed on your device.

To add your own material, go back to the library and paste text or upload a .txt, .md or .pdf file. Everything is stored locally in your browser. Happy listening.`,
  addedAt: Date.now(),
};

/* ---------------- text processing ---------------- */

/** Split text into sentences, each with its offset into the full text. */
function splitSentences(text) {
  const sentences = [];
  // Sentence = run of characters ending in ., !, ?, or a newline break.
  const re = /[^.!?\n]+[.!?]*[\s]*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0];
    if (raw.trim().length === 0) continue;
    sentences.push({ text: raw, offset: m.index });
  }
  return sentences;
}

/** Split a sentence into word tokens with offsets relative to the sentence. */
function splitWords(sentence) {
  const words = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    words.push({ text: m[0], offset: m.index });
  }
  return words;
}

function countWords(text) {
  return (text.match(/\S+/g) || []).length;
}

/* ---------------- DOM helpers ---------------- */

const $ = (sel) => document.querySelector(sel);

const libraryView = $("#library-view");
const readerView = $("#reader-view");

function show(view) {
  libraryView.classList.toggle("hidden", view !== "library");
  readerView.classList.toggle("hidden", view !== "reader");
}

/* ============================================================
   Library
   ============================================================ */

function renderLibrary() {
  const docs = loadDocs();
  const list = $("#doc-list");
  list.innerHTML = "";
  $("#empty-msg").classList.toggle("hidden", docs.length > 0);

  for (const doc of docs) {
    const li = document.createElement("li");
    li.className = "doc-item";

    const meta = document.createElement("div");
    meta.className = "doc-meta";

    const title = document.createElement("div");
    title.className = "doc-title";
    title.textContent = doc.title;

    const words = countWords(doc.text);
    const sub = document.createElement("div");
    sub.className = "doc-sub";
    sub.textContent = `${words.toLocaleString()} words · ~${estimateMinutes(words, 1)} min at 1×`;

    meta.append(title, sub);

    const del = document.createElement("button");
    del.className = "doc-delete";
    del.title = "Delete";
    del.setAttribute("aria-label", `Delete ${doc.title}`);
    del.textContent = "✕";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      saveDocs(loadDocs().filter((d) => d.id !== doc.id));
      renderLibrary();
    });

    li.append(meta, del);
    li.addEventListener("click", () => openReader(doc.id));
    list.appendChild(li);
  }
}

function estimateMinutes(words, rate) {
  const WPM = 170; // typical synthesized speech pace at 1x
  return Math.max(1, Math.round(words / (WPM * rate)));
}

function addDoc(title, text) {
  text = text.replace(/\r\n/g, "\n").trim();
  if (!text) return;
  const docs = loadDocs();
  docs.unshift({
    id: `doc-${Date.now()}-${docs.length}`,
    title: (title || "").trim() || text.slice(0, 48).replace(/\s+\S*$/, "") + "…",
    text,
    addedAt: Date.now(),
  });
  saveDocs(docs);
  renderLibrary();
}

/* ---- add panel: tabs ---- */

document.querySelectorAll(".add-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".add-tab").forEach((t) => {
      const active = t === tab;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
    $("#tab-paste").classList.toggle("hidden", tab.dataset.tab !== "paste");
    $("#tab-upload").classList.toggle("hidden", tab.dataset.tab !== "upload");
  });
});

/* ---- add panel: paste ---- */

$("#paste-add").addEventListener("click", () => {
  addDoc($("#paste-title").value, $("#paste-text").value);
  $("#paste-title").value = "";
  $("#paste-text").value = "";
});

/* ---- add panel: upload ---- */

const dropzone = $("#dropzone");
const fileInput = $("#file-input");

dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener("change", () => {
  if (fileInput.files.length) handleFile(fileInput.files[0]);
  fileInput.value = "";
});

async function handleFile(file) {
  const name = file.name.replace(/\.[^.]+$/, "");
  try {
    if (/\.pdf$/i.test(file.name)) {
      addDoc(name, await extractPdfText(file));
    } else {
      addDoc(name, await file.text());
    }
  } catch (err) {
    alert(`Could not read "${file.name}": ${err.message}`);
  }
}

/** Lazily load pdf.js from CDN and extract text from a PDF file. */
async function extractPdfText(file) {
  if (!window.pdfjsLib) {
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("could not load PDF reader (are you offline?)"));
      document.head.appendChild(s);
    });
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }
  const data = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => it.str).join(" "));
  }
  return pages.join("\n\n");
}

/* ============================================================
   Reader + speech engine
   ============================================================ */

const synth = window.speechSynthesis;

const reader = {
  doc: null,
  sentences: [],      // [{ text, offset, el, words: [{text, offset, el}] }]
  current: 0,         // index of current sentence
  playing: false,
  rate: 1,
  voice: null,
  totalWords: 0,
  wordsBefore: [],    // cumulative word count before each sentence
};

function openReader(docId) {
  const doc = loadDocs().find((d) => d.id === docId);
  if (!doc) return;

  stopSpeech();
  reader.doc = doc;
  reader.current = 0;
  $("#reader-title").textContent = doc.title;

  // Build sentence/word spans
  const container = $("#reader-text");
  container.innerHTML = "";
  reader.sentences = splitSentences(doc.text);
  reader.wordsBefore = [];
  reader.totalWords = 0;

  reader.sentences.forEach((sent, si) => {
    reader.wordsBefore.push(reader.totalWords);
    const sentEl = document.createElement("span");
    sentEl.className = "sent";
    sentEl.title = "Click to read from here";

    sent.words = splitWords(sent.text);
    reader.totalWords += sent.words.length;

    let cursor = 0;
    for (const word of sent.words) {
      if (word.offset > cursor) {
        sentEl.appendChild(document.createTextNode(sent.text.slice(cursor, word.offset)));
      }
      const w = document.createElement("span");
      w.className = "w";
      w.textContent = word.text;
      word.el = w;
      sentEl.appendChild(w);
      cursor = word.offset + word.text.length;
    }
    if (cursor < sent.text.length) {
      sentEl.appendChild(document.createTextNode(sent.text.slice(cursor)));
    }

    sentEl.addEventListener("click", () => {
      jumpTo(si);
    });
    sent.el = sentEl;
    container.appendChild(sentEl);
  });

  updateProgressUI();
  show("reader");
  window.scrollTo(0, 0);
}

/* ---- speech ---- */

function speakFrom(index) {
  stopSpeech();
  if (index >= reader.sentences.length) {
    reader.playing = false;
    reader.current = 0;
    updatePlayButton();
    updateProgressUI();
    return;
  }

  reader.current = index;
  reader.playing = true;
  updatePlayButton();
  highlightSentence(index);
  updateProgressUI();

  const sent = reader.sentences[index];
  const utt = new SpeechSynthesisUtterance(sent.text);
  utt.rate = reader.rate;
  if (reader.voice) utt.voice = reader.voice;

  utt.onboundary = (e) => {
    if (e.name && e.name !== "word") return;
    highlightWord(sent, e.charIndex);
  };

  utt.onend = () => {
    if (!reader.playing) return;
    speakFrom(index + 1);
  };

  utt.onerror = (e) => {
    // "interrupted"/"canceled" fire on normal cancel(); ignore them.
    if (e.error === "interrupted" || e.error === "canceled") return;
    reader.playing = false;
    updatePlayButton();
  };

  // Keep a reference so it isn't garbage-collected mid-speech (Chrome bug).
  reader.utterance = utt;
  synth.speak(utt);
}

function stopSpeech() {
  reader.playing = false;
  synth.cancel();
  clearWordHighlight();
}

function jumpTo(index) {
  const wasPlaying = reader.playing;
  stopSpeech();
  reader.current = Math.max(0, Math.min(index, reader.sentences.length - 1));
  highlightSentence(reader.current);
  updateProgressUI();
  if (wasPlaying) speakFrom(reader.current);
}

/* ---- highlighting ---- */

let speakingWordEl = null;

function highlightSentence(index) {
  reader.sentences.forEach((s, i) => s.el.classList.toggle("active", i === index));
  const el = reader.sentences[index]?.el;
  if (el) {
    const rect = el.getBoundingClientRect();
    if (rect.top < 80 || rect.bottom > window.innerHeight - 160) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
}

function highlightWord(sent, charIndex) {
  // charIndex is relative to the utterance text = sentence text
  let word = null;
  for (const w of sent.words) {
    if (w.offset <= charIndex) word = w;
    else break;
  }
  clearWordHighlight();
  if (word?.el) {
    word.el.classList.add("speaking");
    speakingWordEl = word.el;
  }
}

function clearWordHighlight() {
  if (speakingWordEl) {
    speakingWordEl.classList.remove("speaking");
    speakingWordEl = null;
  }
}

/* ---- progress + time ---- */

function updateProgressUI() {
  const done = reader.wordsBefore[reader.current] || 0;
  const frac = reader.totalWords ? done / reader.totalWords : 0;
  $("#dial-needle").style.left = `${(frac * 100).toFixed(2)}%`;

  const remaining = reader.totalWords - done;
  const mins = estimateMinutes(remaining, reader.rate);
  $("#time-left").textContent = remaining > 0 ? `~${mins} min left` : "done";
}

$("#dial-strip").addEventListener("click", (e) => {
  const rect = e.currentTarget.getBoundingClientRect();
  const frac = (e.clientX - rect.left) / rect.width;
  const targetWord = frac * reader.totalWords;
  let index = 0;
  for (let i = 0; i < reader.wordsBefore.length; i++) {
    if (reader.wordsBefore[i] <= targetWord) index = i;
    else break;
  }
  jumpTo(index);
});

/* ---- transport controls ---- */

function updatePlayButton() {
  $("#icon-play").classList.toggle("hidden", reader.playing);
  $("#icon-pause").classList.toggle("hidden", !reader.playing);
  $("#play-btn").setAttribute("aria-label", reader.playing ? "Pause" : "Play");
}

$("#play-btn").addEventListener("click", () => {
  if (reader.playing) {
    stopSpeech();
    updatePlayButton();
  } else {
    speakFrom(reader.current);
  }
});

$("#prev-btn").addEventListener("click", () => jumpTo(reader.current - 1));
$("#next-btn").addEventListener("click", () => jumpTo(reader.current + 1));

document.addEventListener("keydown", (e) => {
  if (readerView.classList.contains("hidden")) return;
  if (e.target.matches("input, textarea, select")) return;
  if (e.code === "Space") {
    e.preventDefault();
    $("#play-btn").click();
  } else if (e.code === "ArrowLeft") {
    jumpTo(reader.current - 1);
  } else if (e.code === "ArrowRight") {
    jumpTo(reader.current + 1);
  }
});

$("#back-btn").addEventListener("click", () => {
  stopSpeech();
  updatePlayButton();
  show("library");
  renderLibrary();
});

/* ---- rate ---- */

const rateSlider = $("#rate-slider");
rateSlider.addEventListener("input", () => {
  reader.rate = parseFloat(rateSlider.value);
  $("#rate-value").textContent = `${reader.rate.toFixed(1)}×`;
  savePrefs({ ...loadPrefs(), rate: reader.rate });
  updateProgressUI();
  if (reader.playing) speakFrom(reader.current); // restart sentence at new rate
});

/* ---- voices ---- */

function populateVoices() {
  const select = $("#voice-select");
  const voices = synth.getVoices();
  if (!voices.length) return;

  const prefs = loadPrefs();
  select.innerHTML = "";

  // English voices first, then everything else
  const sorted = [...voices].sort((a, b) => {
    const aEn = a.lang.startsWith("en") ? 0 : 1;
    const bEn = b.lang.startsWith("en") ? 0 : 1;
    return aEn - bEn || a.name.localeCompare(b.name);
  });

  for (const v of sorted) {
    const opt = document.createElement("option");
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    select.appendChild(opt);
  }

  const saved = sorted.find((v) => v.voiceURI === prefs.voiceURI);
  reader.voice = saved || sorted[0];
  select.value = reader.voice.voiceURI;
}

$("#voice-select").addEventListener("change", (e) => {
  const v = synth.getVoices().find((v) => v.voiceURI === e.target.value);
  if (v) {
    reader.voice = v;
    savePrefs({ ...loadPrefs(), voiceURI: v.voiceURI });
    if (reader.playing) speakFrom(reader.current);
  }
});

synth.addEventListener?.("voiceschanged", populateVoices);
populateVoices();

/* ============================================================
   Boot
   ============================================================ */

(function init() {
  if (!("speechSynthesis" in window)) {
    alert("Your browser does not support the Web Speech API. Try Chrome, Edge or Safari.");
  }

  const prefs = loadPrefs();
  if (prefs.rate) {
    reader.rate = prefs.rate;
    rateSlider.value = prefs.rate;
    $("#rate-value").textContent = `${prefs.rate.toFixed(1)}×`;
  }

  const docs = loadDocs();
  if (docs.length === 0 && !prefs.sampleSeeded) {
    saveDocs([SAMPLE_DOC]);
    savePrefs({ ...prefs, sampleSeeded: true });
  }

  renderLibrary();
  show("library");
})();
