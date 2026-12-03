// ----------------------------------------------------------------------------
// importSuggest.js — the likely match for a file value that matched nothing
// of yours ("Groceries" → your "Grocery", "Hdfc Savings 🏦" → "HDFC Bank",
// "Petrol" → "Fuel"), so the import can offer it for one-tap confirmation
// instead of making you search. Pure.
//
// The parser already matches equal names and names that share whole words,
// so a value reaching here shares no plain word with anything of yours. This
// looks further: word forms (plural / singular), common money synonyms, and
// spelling slips. It suggests only when one candidate clearly leads; a tie
// suggests nothing, so a guess never lands on the wrong thing silently.
// ----------------------------------------------------------------------------

// Words that say nothing about WHICH account or category it is.
const STOP = new Set([
  'a', 'an', 'the', 'and', 'of', 'for', 'to', 'my', 'in', 'on',
  'bank', 'account', 'acc', 'ac', 'card', 'a/c', 'others', 'other', 'misc', 'expenses', 'expense', 'payment', 'payments',
]);

// Groups of words people use for the same thing in money apps. Every word in
// a group maps to the group's first word.
const SYNONYMS = [
  ['grocery', 'groceries', 'vegetable', 'veggies', 'supermarket', 'kirana', 'provision'],
  ['fuel', 'petrol', 'diesel', 'gas', 'cng'],
  ['taxi', 'cab', 'uber', 'ola', 'rapido', 'auto', 'rickshaw'],
  ['transport', 'commute', 'travel', 'transit', 'bus', 'train', 'metro'],
  ['food', 'dining', 'restaurant', 'eating', 'meal', 'lunch', 'dinner', 'breakfast', 'swiggy', 'zomato'],
  ['rent', 'lease', 'house rent'],
  ['salary', 'payroll', 'pay', 'wage', 'wages', 'paycheck', 'stipend'],
  ['health', 'healthcare', 'medical', 'medicine', 'medication', 'pharmacy', 'doctor', 'hospital', 'clinic'],
  ['entertainment', 'movie', 'movies', 'cinema', 'ott', 'netflix', 'streaming'],
  ['internet', 'wifi', 'broadband', 'data', 'fiber', 'fibre'],
  ['mobile', 'phone', 'recharge', 'prepaid', 'postpaid'],
  ['electricity', 'power', 'eb', 'electric'],
  ['utility', 'utilities', 'bill', 'bills'],
  ['clothing', 'clothes', 'apparel', 'dress', 'fashion', 'garment'],
  ['vacation', 'trip', 'holiday', 'tour'],
  ['gift', 'gifts', 'present'],
  ['investment', 'invest', 'investing', 'sip', 'mf', 'mutual', 'etf', 'stock', 'stocks', 'equity', 'share', 'shares'],
  ['interest', 'fd interest', 'savings interest'],
  ['fee', 'fees', 'charge', 'charges'],
  ['tax', 'taxes', 'gst', 'tds'],
  ['insurance', 'premium', 'policy'],
  ['loan', 'emi', 'loans'],
  ['education', 'school', 'college', 'tuition', 'course'],
  ['household', 'home', 'house', 'housing'],
  ['cash', 'wallet', 'hand'],
  ['credit', 'cc'],
  ['saving', 'savings', 'sb'],
];
const CANON = new Map();
for (const group of SYNONYMS) for (const w of group) if (!w.includes(' ')) CANON.set(w, group[0]);

function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Words that carry meaning, lower-cased, stemmed and mapped to synonyms. */
export function conceptsOf(label) {
  const words = String(label ?? '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set();
  for (const w of words) {
    if (STOP.has(w)) continue;
    const c = CANON.get(w) ?? CANON.get(stem(w)) ?? stem(w);
    if (c.length >= 2) out.add(c);
  }
  return out;
}

function bigrams(s) {
  const t = ` ${s} `;
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

// Character-pair similarity of the meaningful words (0..1): catches typos.
// The words as written (minus the generic ones), for comparing spelling.
function plainWords(label) {
  return String(label ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).join(' ');
}

function spelling(a, b) {
  const x = plainWords(a);
  const y = plainWords(b);
  if (!x || !y) return 0;
  const A = bigrams(x);
  const B = bigrams(y);
  const pool = new Map();
  for (const g of B) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of A) {
    const n = pool.get(g) ?? 0;
    if (n > 0) { hit += 1; pool.set(g, n - 1); }
  }
  return (2 * hit) / (A.length + B.length);
}

/** How alike a file value and one of your labels are (0..1). */
export function similarity(value, label) {
  const a = conceptsOf(value);
  const b = conceptsOf(label);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const c of a) if (b.has(c)) shared += 1;
  // Every meaningful word of the shorter one appears in the longer one.
  const contained = shared > 0 && shared === Math.min(a.size, b.size) ? 0.9 : 0;
  const dice = (2 * shared) / (a.size + b.size);
  const typo = spelling(value, label);
  return Math.max(contained, dice, typo >= 0.8 ? typo : 0);
}

/**
 * The best candidate for `value`, or null. candidates: [{ id, label, also? }]
 * (`also`: extra labels that point at this candidate, e.g. a category's own
 * sub-category names). Suggests only at `min` or above and with a clear lead.
 */
export function suggestMatch(value, candidates, { min = 0.6, lead = 0.1 } = {}) {
  const scored = (candidates ?? [])
    .map((c) => ({
      id: c.id,
      label: c.label,
      score: Math.max(similarity(value, c.label), ...(c.also ?? []).map((l) => similarity(value, l) * 0.95)),
    }))
    .filter((c) => c.score >= min)
    .sort((x, y) => y.score - x.score);
  if (scored.length === 0) return null;
  if (scored.length > 1 && scored[0].score - scored[1].score < lead) return null;
  return scored[0];
}
