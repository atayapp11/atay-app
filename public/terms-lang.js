// Terms page language switch (external file: the page runs under a strict CSP).
import { TERMS, CHROME, TERMS_VERSION } from '/lang/terms.js';
const CODES = ['tr', 'ar', 'en', 'de', 'ru'];
const q = new URLSearchParams(location.search).get('lang');
let saved = null;
try { saved = localStorage.getItem('atay_lang'); } catch {}
const guess = String(navigator.language || 'tr').slice(0, 2);
const L = CODES.includes(q) ? q : CODES.includes(saved) ? saved : CODES.includes(guess) ? guess : 'tr';
document.documentElement.lang = L;
document.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr';
const c = CHROME[L];
const h1 = document.querySelector('h1');
if (h1) h1.textContent = c.title;
const meta = document.querySelector('header .meta');
if (meta) meta.innerHTML = c.version + ' <span dir="ltr">' + TERMS_VERSION + '</span> · Atay';
if (L !== 'tr') {
  const t = TERMS[L] || {};
  document.querySelectorAll('[data-k]').forEach((el) => { const v = t[el.dataset.k]; if (v) el.innerHTML = v; });
}
const binding = document.getElementById('binding');
if (binding) binding.textContent = L === 'tr' ? '' : c.binding;
const langs = document.getElementById('langs');
if (langs) {
  langs.innerHTML = CODES.map((k) => `<a href="?lang=${k}" ${k === L ? 'aria-current="page"' : ''}>${CHROME[k].title}</a>`).join('');
}
