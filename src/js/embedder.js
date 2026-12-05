/* БКМ · векторизатор: текст + теги -> многомерный вектор (TF-IDF по словам и символьным n-граммам
 * с тезаурусом понятий). Косинусная близость между векторами и есть «вероятностный градиент».
 * Интерфейс совместим с нейросетевым эмбеддером: fit()/transform()/cosine()/fingerprint(). */
(function (root) {
  'use strict';
  const BKM = (root.BKM = root.BKM || {});
  const U = BKM.U;

  const STOP = new Set(
    (
      'и в во на с со для от до из к по при об о у про над под через без что это как так но а не ни же ли бы ведь ' +
      'тогда чтобы чтоб или да нет он она оно они мы вы ты я меня мне тебя вам нам их его её ее его мой моя моё мой наш ваш ' +
      'этот эта эти тот та те здесь там уже ещё еще только очень также тоже поскольку потому однако между среди после ' +
      'перед около более менее самый самая которые которого которая которые которым которыми который которым которым ' +
      'им них ними ним ней него неё ним чем чего кому кем ком этим этими тем теми всякий каждый любой другой другие ' +
      'другим все весь вся всё всю любом таким такими таких такая такими может могут должен должна должны нужно нельзя ' +
      'можно было были будет будут есть год года году годы лет век века веке веков веках тысячелетие тысячелетия ' +
      'эпоха период время времена день дни месяц месяцы году нэ др гг г до н э часть ещё его которая который которые ' +
      'которого которым который время событие событию событиях события стали стала стал стали является является были ' +
      'будет время годы века этом эта этот этих этим ними него неё ней них наш ваш свои свой своя своё свои свой'
    ).split(/\s+/)
  );

  const W_WORD = 1.0;
  const W_TRI = 0.3;
  const W_QUAD = 0.45;
  const W_TAG = 2.2;
  const W_CONCEPT = 1.3;

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-яіїєґγδθλμπσφω]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(norm) {
    return norm.split(' ').filter((w) => w.length >= 2 && !STOP.has(w));
  }

  function wordFeatures(word, weight, add) {
    add('w:' + word, weight);
    const padded = '<' + word + '>';
    for (let n = 3; n <= 4; n++) {
      const w = n === 3 ? W_TRI : W_QUAD;
      if (padded.length < n) continue;
      for (let i = 0; i + n <= padded.length; i++) add(`${n}:${padded.slice(i, i + n)}`, weight * w);
    }
  }

  /** Собрать взвешенные признаки текста. tags — понятия-теги (усилены), thesaurus — группы синонимов. */
  function collect(text, tags, thesaurus) {
    const raw = new Map();
    const add = (key, w) => raw.set(key, (raw.get(key) || 0) + w);
    const norm = normalize(text);
    const words = tokenize(norm);
    for (const w of words) wordFeatures(w, W_WORD, add);
    for (const tag of tags || []) {
      const t = normalize(tag);
      if (!t) continue;
      for (const w of tokenize(t)) wordFeatures(w, W_TAG, add);
    }
    if (thesaurus && thesaurus.length) {
      const present = new Set(words);
      for (const group of thesaurus) {
        if (group.terms.some((term) => present.has(term))) add('c:' + group.name, W_CONCEPT);
      }
    }
    // Сублинейная частота: 1 + ln(count)
    const feats = new Map();
    for (const [key, count] of raw) feats.set(key, 1 + Math.log(count));
    return feats;
  }

  class TfIdfEmbedder {
    constructor(opts = {}) {
      this.thesaurus = opts.thesaurus || [];
      this.vocab = new Map();
      this.df = [];
      this.n = 0;
      this.dims = 0;
    }

    /** docs: [{text, tags}] — строит словарь и IDF, возвращает векторы (Map<index, weight>). */
    fit(docs) {
      this.vocab = new Map();
      this.df = [];
      const all = docs.map((d) => collect(d.text, d.tags, this.thesaurus));
      for (const feats of all) {
        for (const key of feats.keys()) {
          let idx = this.vocab.get(key);
          if (idx === undefined) {
            idx = this.df.length;
            this.vocab.set(key, idx);
            this.df.push(0);
          }
          this.df[idx] += 1;
        }
      }
      this.n = all.length;
      this.dims = this.vocab.size;
      return all.map((f) => this._vector(f));
    }

    transform(text, tags) {
      return this._vector(collect(text, tags, this.thesaurus));
    }

    _vector(feats) {
      const v = new Map();
      let norm = 0;
      for (const [key, tf] of feats) {
        const idx = this.vocab.get(key);
        if (idx === undefined) continue;
        const idf = Math.log((1 + this.n) / (1 + this.df[idx])) + 1;
        const x = tf * idf;
        v.set(idx, x);
        norm += x * x;
      }
      norm = Math.sqrt(norm) || 1;
      for (const [idx, x] of v) v.set(idx, x / norm);
      return v;
    }

    cosine(a, b) {
      if (a.size > b.size) return this.cosine(b, a);
      let s = 0;
      for (const [idx, x] of a) {
        const y = b.get(idx);
        if (y !== undefined) s += x * y;
      }
      return s;
    }

    /** Плотный низкоразмерный «отпечаток» для отображения (16 корзин, знаковое хэширование). */
    fingerprint(v, dims = 16) {
      const out = new Float32Array(dims);
      for (const [idx, x] of v) {
        const h = U.hash32('fp|' + idx);
        out[h % dims] += (h & 4 ? x : -x);
      }
      let mx = 1e-9;
      for (const x of out) mx = Math.max(mx, Math.abs(x));
      for (let i = 0; i < dims; i++) out[i] = out[i] / mx;
      return out;
    }

    /** Самые весомые признаки вектора (для объяснения). */
    topFeatures(v, k = 8) {
      const inv = new Map();
      for (const [key, idx] of this.vocab) inv.set(idx, key);
      return [...v.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, k)
        .map(([idx, w]) => {
          const key = inv.get(idx) || '';
          const val = key.replace(/^(w:|[34]:)/, '').replace(/[<>]/g, '');
          return { feature: val, weight: w };
        });
    }
  }

  BKM.Embedder = { TfIdfEmbedder, normalize, tokenize, STOP };
})(typeof window !== 'undefined' ? window : globalThis);
