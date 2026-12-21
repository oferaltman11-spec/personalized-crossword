/* Crossword Gifts — shared puzzle engine (layout generator, numbering, rendering, themes).
   Used by index.html (creator) and view/index.html (recipient). No dependencies. */
(function (global) {
  'use strict';
  const CW = {};

  /* ---------- text helpers ---------- */
  CW.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const strip = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'SS').toUpperCase();
  CW.norm = (s) => strip(s).replace(/[^A-Z]/g, '');
  CW.enumeration = (s) => {
    const parts = strip(s).split(/[^A-Z]+/).filter(Boolean);
    return parts.length > 1 ? '(' + parts.map((p) => p.length).join(',') + ')' : '';
  };

  /* ---------- seeded RNG ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- layout generator ----------
     entries: [{n: 'NORMALIZED'}...]. Returns {place:[{i,x,y,d}], unplaced:[i], W, H, crossings}.
     d: 0 = across, 1 = down. Tries many seeded random attempts within a time budget and keeps
     the layout that places the most words, with the most crossings, in the most compact,
     squarest box. Every placed word crosses at least one other, so the grid is always connected. */
  function attempt(entries, rand) {
    const cells = new Map();
    const K = (x, y) => x * 4096 + y; // x,y kept within +-2000
    const get = (x, y) => cells.get(K(x, y));
    const placed = [];
    let minX = 0, minY = 0, maxX = -1, maxY = -1, crossings = 0;

    function canPlace(w, x, y, d) {
      const dx = d ? 0 : 1, dy = d ? 1 : 0;
      if (get(x - dx, y - dy) || get(x + dx * w.length, y + dy * w.length)) return -1;
      let cross = 0;
      for (let k = 0; k < w.length; k++) {
        const cx = x + dx * k, cy = y + dy * k, c = get(cx, cy);
        if (c) {
          if (c.ch !== w[k] || (d ? c.v : c.h)) return -1;
          cross++;
        } else if (get(cx + dy, cy + dx) || get(cx - dy, cy - dx)) return -1;
      }
      return cross;
    }
    function put(e, x, y, d, cross) {
      const w = e.n, dx = d ? 0 : 1, dy = d ? 1 : 0;
      for (let k = 0; k < w.length; k++) {
        const cx = x + dx * k, cy = y + dy * k;
        let c = get(cx, cy);
        if (!c) { c = { x: cx, y: cy, ch: w[k], h: false, v: false }; cells.set(K(cx, cy), c); }
        if (d) c.v = true; else c.h = true;
      }
      if (maxX < minX) { minX = x; minY = y; maxX = x; maxY = y; }
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + dx * (w.length - 1)); maxY = Math.max(maxY, y + dy * (w.length - 1));
      crossings += cross;
      placed.push({ i: e.i, x, y, d });
    }
    function bestSpot(e) {
      const w = e.n;
      let best = null, bestScore = -Infinity;
      for (const c of cells.values()) {
        for (let k = 0; k < w.length; k++) {
          if (w[k] !== c.ch) continue;
          for (const d of [0, 1]) {
            if (d ? c.v : c.h) continue;
            const x = c.x - (d ? 0 : k), y = c.y - (d ? k : 0);
            const cross = canPlace(w, x, y, d);
            if (cross <= 0) continue;
            const nx0 = Math.min(minX, x), ny0 = Math.min(minY, y);
            const nx1 = Math.max(maxX, x + (d ? 0 : w.length - 1)), ny1 = Math.max(maxY, y + (d ? w.length - 1 : 0));
            const W = nx1 - nx0 + 1, H = ny1 - ny0 + 1;
            const big = Math.max(W, H);
            const score = cross * 14 - W * H * 0.35 - Math.abs(W - H) * 1.2 - Math.max(0, big - 17) * 12 + rand() * 6;
            if (score > bestScore) { bestScore = score; best = { x, y, d, cross }; }
          }
        }
      }
      return best;
    }

    const order = entries.map((e) => ({ e, r: e.n.length + rand() * 4 })).sort((a, b) => b.r - a.r).map((o) => o.e);
    if (!order.length) return { place: [], unplaced: [], W: 0, H: 0, crossings: 0 };
    put(order[0], 0, 0, rand() < 0.5 ? 0 : 1, 0);
    let pending = order.slice(1);
    for (let pass = 0; pass < 4 && pending.length; pass++) {
      const next = [];
      for (const e of pending) {
        const s = bestSpot(e);
        if (s) put(e, s.x, s.y, s.d, s.cross); else next.push(e);
      }
      if (next.length === pending.length) { pending = next; break; }
      pending = next;
    }
    for (const p of placed) { p.x -= minX; p.y -= minY; }
    return { place: placed, unplaced: pending.map((e) => e.i), W: maxX - minX + 1, H: maxY - minY + 1, crossings };
  }

  function scoreLayout(L) {
    const big = Math.max(L.W, L.H);
    return L.place.length * 1000 + L.crossings * 9 - L.W * L.H * 0.9 - Math.abs(L.W - L.H) * 4 - Math.max(0, big - 17) * 25;
  }

  CW.generate = function (entries, opts) {
    opts = opts || {};
    const seed = (opts.seed >>> 0) || 1;
    const budget = opts.timeMs || 280, maxAttempts = opts.attempts || 3000;
    const list = entries.map((e, i) => ({ n: e.n, i })).filter((e) => e.n.length >= 2);
    const t0 = (global.performance || Date).now();
    let best = null, bestScore = -Infinity, tries = 0;
    while (tries < maxAttempts) {
      const L = attempt(list, mulberry32(seed * 7919 + tries * 104729));
      const s = scoreLayout(L);
      if (s > bestScore) { bestScore = s; best = L; }
      tries++;
      if (tries >= 25 && ((global.performance || Date).now() - t0) > budget) break;
    }
    best.tries = tries; best.seed = seed;
    const skipped = entries.map((e, i) => i).filter((i) => entries[i].n.length < 2);
    best.unplaced = best.unplaced.concat(skipped);
    return best;
  };

  /* ---------- puzzle model from payload ----------
     payload: {v:1, t:title, m:message/dedication, f:from, th:theme, w:[[answer, clue, x, y, d], ...]} */
  CW.build = function (data) {
    const words = [];
    (Array.isArray(data.w) ? data.w : []).slice(0, 40).forEach((r) => {
      if (!Array.isArray(r)) return;
      const n = CW.norm(r[0]);
      if (n.length < 2 || n.length > 24) return;
      const x = Math.max(0, Math.min(60, r[2] | 0)), y = Math.max(0, Math.min(60, r[3] | 0));
      words.push({ a: String(r[0]).slice(0, 40), c: String(r[1] || '').slice(0, 160), n, x, y, d: r[4] ? 1 : 0 });
    });
    let W = 0, H = 0;
    const grid = {};
    const key = (x, y) => x + ',' + y;
    words.forEach((w, wi) => {
      w.cells = [];
      for (let k = 0; k < w.n.length; k++) {
        const x = w.x + (w.d ? 0 : k), y = w.y + (w.d ? k : 0);
        const kk = key(x, y);
        if (!grid[kk]) grid[kk] = { x, y, ch: w.n[k], words: [-1, -1] };
        grid[kk].words[w.d] = wi;
        w.cells.push(kk);
        W = Math.max(W, x + 1); H = Math.max(H, y + 1);
      }
    });
    // numbering: reading order of word starts
    const starts = [...new Set(words.map((w) => key(w.x, w.y)))].map((k) => grid[k]).sort((a, b) => a.y - b.y || a.x - b.x);
    starts.forEach((c, i) => { c.num = i + 1; });
    words.forEach((w) => { w.num = grid[key(w.x, w.y)].num; });
    const across = words.filter((w) => !w.d).sort((a, b) => a.num - b.num);
    const down = words.filter((w) => w.d).sort((a, b) => a.num - b.num);
    const ordered = across.concat(down);
    return {
      title: String(data.t || '').slice(0, 80), ded: String(data.m || '').slice(0, 400), from: String(data.f || '').slice(0, 60),
      theme: CW.THEMES[data.th] ? data.th : 'anniversary', words, ordered, across, down, grid, W, H, key,
    };
  };

  /* ---------- SVG grid ---------- */
  CW.svg = function (P, o) {
    o = o || {};
    const cs = 32, pad = 2;
    const w = P.W * cs + pad * 2, h = P.H * cs + pad * 2;
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" class="cw-svg"' + (o.label ? ' role="img" aria-label="' + CW.esc(o.label) + '"' : ' aria-hidden="true"') + '>';
    const cells = Object.values(P.grid);
    s += '<g fill="#fff" stroke="currentColor" stroke-width="1.4">';
    cells.forEach((c) => { s += '<rect x="' + (pad + c.x * cs) + '" y="' + (pad + c.y * cs) + '" width="' + cs + '" height="' + cs + '"/>'; });
    s += '</g><g font-family="Jost, Helvetica, Arial, sans-serif" fill="currentColor">';
    cells.forEach((c) => {
      if (c.num) s += '<text x="' + (pad + c.x * cs + 2.6) + '" y="' + (pad + c.y * cs + 9.6) + '" font-size="8.6" font-weight="500">' + c.num + '</text>';
      if (o.fill) s += '<text x="' + (pad + c.x * cs + cs / 2) + '" y="' + (pad + c.y * cs + cs * 0.74) + '" font-size="18" font-weight="500" text-anchor="middle"' + (o.fillColor ? ' fill="' + o.fillColor + '"' : '') + '>' + c.ch + '</text>';
    });
    s += '</g></svg>';
    return s;
  };

  CW.clueHTML = function (list) {
    return list.map((w) => '<li><b>' + w.num + '</b> ' + CW.esc(w.c || '—') + (CW.enumeration(w.a) ? ' <span class="enum">' + CW.enumeration(w.a) + '</span>' : '') + '</li>').join('');
  };

  /* ---------- print sheet (blank puzzle + optional answer key) ---------- */
  CW.printHTML = function (P, o) {
    o = o || {};
    const T = CW.THEMES[P.theme];
    const maxW = o.paper === 'letter' ? 186 : 178; // mm usable width
    const cell = Math.min(10, maxW / P.W, 140 / P.H);
    const gw = (cell * P.W).toFixed(1), gh = (cell * P.H).toFixed(1);
    const head = '<header class="pr-head"><div class="pr-orn" style="color:' + T.accent + '">' + T.icon + '</div>' +
      '<h1 style="color:' + T.accent + '">' + CW.esc(P.title || 'A crossword for you') + '</h1>' +
      (P.ded ? '<p class="pr-ded">' + CW.esc(P.ded) + '</p>' : '') +
      (P.from ? '<p class="pr-from">— ' + CW.esc(P.from) + '</p>' : '') + '</header>';
    let h = '<section class="pr-page">' + head +
      '<div class="pr-grid" style="width:' + gw + 'mm;height:' + gh + 'mm">' + CW.svg(P, {}) + '</div>' +
      '<div class="pr-clues"><div><h2>Across</h2><ol>' + CW.clueHTML(P.across) + '</ol></div><div><h2>Down</h2><ol>' + CW.clueHTML(P.down) + '</ol></div></div>' +
      '<footer class="pr-foot">' + CW.esc(o.footer || '') + '</footer></section>';
    if (o.key) {
      const kc = Math.min(8, maxW / P.W, 190 / P.H);
      h += '<section class="pr-page pr-key"><header class="pr-head"><div class="pr-orn" style="color:' + T.accent + '">' + T.icon + '</div><h1 style="color:' + T.accent + '">Answer key</h1><p class="pr-ded">' + CW.esc(P.title) + '</p></header>' +
        '<div class="pr-grid" style="width:' + (kc * P.W).toFixed(1) + 'mm;height:' + (kc * P.H).toFixed(1) + 'mm">' + CW.svg(P, { fill: true, fillColor: T.accent }) + '</div>' +
        '<div class="pr-clues pr-ans"><div><h2>Across</h2><ol>' + P.across.map((w) => '<li><b>' + w.num + '</b> ' + CW.esc(w.a.toUpperCase()) + '</li>').join('') + '</ol></div><div><h2>Down</h2><ol>' +
        P.down.map((w) => '<li><b>' + w.num + '</b> ' + CW.esc(w.a.toUpperCase()) + '</li>').join('') + '</ol></div></div></section>';
    }
    if (o.watermark) h += '<div class="pr-wm" aria-hidden="true"><span>PREVIEW · PREVIEW</span><span>PREVIEW · PREVIEW</span><span>PREVIEW · PREVIEW</span></div>';
    return h;
  };

  /* ---------- themes ---------- */
  const ICON = {
    heart: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12 21.4 10.6 20.1C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.6L12 21.4z"/></svg>',
    rings: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="14" r="6"/><circle cx="15" cy="14" r="6"/><path d="M10 4.5 12 2l2 2.5"/></svg>',
    star: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>',
    moon: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><path d="M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8"/></svg>',
    bloom: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12 2c1.7 2 1.7 4.3 0 6.3-1.7-2-1.7-4.3 0-6.3zm0 13.7c1.7 2 1.7 4.3 0 6.3-1.7-2-1.7-4.3 0-6.3zM2 12c2-1.7 4.3-1.7 6.3 0-2 1.7-4.3 1.7-6.3 0zm13.7 0c2-1.7 4.3-1.7 6.3 0-2 1.7-4.3 1.7-6.3 0z"/><circle cx="12" cy="12" r="2.4"/></svg>',
  };
  CW.ICON = ICON;
  const ex = (s) => s.trim().split('\n').map((l) => { const [a, c] = l.split(' | '); return { a: a.trim(), c: c.trim() }; });
  CW.THEMES = {
    anniversary: {
      name: 'Anniversary', accent: '#8a2f3c', soft: '#f3e3e1', icon: ICON.bloom,
      title: 'Our First Year', ded: 'Happy anniversary, my love. Every answer in here is a memory I would choose again.', from: 'Alex',
      words: ex(`
LISBON | City where we first said "I love you"
PANCAKES | Our lazy Sunday tradition
MANGO | Name of the cat we almost adopted
TUESDAY | Day of the week we met
POLAROID | Camera you gave me on our first trip
DANCING | What we did in the kitchen at 2 a.m.
RAMEN | Our first-date dinner
SUNFLOWERS | What you brought on date number three
THE NOTEBOOK | Movie you pretend you don't cry at
FOREVER | How long I'm keeping you`),
    },
    wedding: {
      name: 'Wedding', accent: '#4e6b57', soft: '#e4ebe3', icon: ICON.rings,
      title: 'Maya & Leo Tie the Knot', ded: 'Thank you for celebrating with us! Solve it at your table — the first table to finish wins a bottle of bubbly.', from: 'Maya & Leo',
      words: ex(`
PARIS | Where Leo proposed
BOOKSHOP | Where the couple first met
WAFFLES | Maya's go-to breakfast
HIKING | Their favourite weekend plan
BISCUIT | Name of their golden retriever
OCTOBER | Month of their first date
LASAGNA | Dish Leo cooked to impress Maya
PORTUGAL | Honeymoon destination
SALSA | Dance class they took (and quit)
KAYAK | Their first big purchase together`),
    },
    birthday: {
      name: 'Birthday', accent: '#b4532a', soft: '#f6e4d6', icon: ICON.star,
      title: 'Sam Turns Forty', ded: 'Four decades of brilliance, bad puns and great taste in snacks. Happy birthday — we love you!', from: 'The whole gang',
      words: ex(`
GUITAR | Instrument Sam swore to master by 30
CHICAGO | Sam's hometown
TACOS | Birthday dinner, every single year
MARATHON | Race Sam finished in 2019
PEANUT | Sam's childhood nickname
SCRABBLE | Game nobody will play with Sam anymore
COFFEE | Sam's love language
ROAD TRIP | The best way to spend a summer, says Sam
FORTY | Today's magic number`),
    },
    baby: {
      name: 'Baby shower', accent: '#4f6d8a', soft: '#e2e9f0', icon: ICON.moon,
      title: 'Baby Rivera Is On the Way', ded: 'We cannot wait to meet you, little one. Thanks for celebrating with us!', from: 'Jess & Marco',
      words: ex(`
STROLLER | Wheels for the newest Rivera
DIAPERS | Changed about ten times a day
LULLABY | Song to drift off to
RATTLE | Shake, shake, shake
BOTTLE | Midnight snack holder
ONESIE | One-piece baby outfit
PACIFIER | A.k.a. the binky
CRIB | Where baby will (hopefully) sleep
NAPTIME | Everyone's favourite part of the day
MARCH | Baby's due month`),
    },
    retirement: {
      name: 'Retirement', accent: '#26446b', soft: '#e1e6ee', icon: ICON.sun,
      title: 'Happy Retirement, Linda', ded: 'Thirty-two years, countless coffees, one legendary colleague. Enjoy every single day!', from: 'Everyone in Finance',
      words: ex(`
GARDENING | Linda's new full-time job
CRUISE | First big trip on the list
SPREADSHEET | Her most beloved office tool
GOLF | Tuesday plans from now on
GRANDKIDS | Who'll get most of her time
NAPS | No longer limited to weekends
ACCOUNTING | Department she ran for 18 years
SUDOKU | Her lunch-break puzzle of choice
FREEDOM | What retirement tastes like
MONDAY | The day she'll never dread again`),
    },
    valentine: {
      name: "Valentine's", accent: '#b02a45', soft: '#f7e1e5', icon: ICON.heart,
      title: 'Be My Valentine', ded: "Roses are red, this grid's just for you. Solve every clue — and know I love you too.", from: 'Your favourite person',
      words: ex(`
ROSES | A dozen, red, delivered to work
CUDDLE | Best activity on a rainy day
PIZZA | Our Friday-night order
STARGAZING | What we did on the roof that summer
PICNIC | First date: a blanket and a basket
DIMPLES | Your smile's best feature
KARAOKE | Where you sang Celine off-key
CUPID | Arrow-slinging matchmaker
JUNE | Month we met
XOXO | Hugs and kisses, in writing`),
    },
  };

  global.CW = CW;
})(window);
