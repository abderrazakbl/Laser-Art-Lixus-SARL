/* ==========================================================
  Laser ART Lixus — shared runtime
   - loads data/site.json + data/products.json
   - language (fr / en / ar + RTL)
   - header / footer / floating WhatsApp button
   - pricing engine, WhatsApp message helper, product SVGs
   ========================================================== */
(function () {
  const LANGS = ['fr', 'en', 'ar'];
  const PAGES = [
    { id: 'home', href: 'index.html', key: 'nav.home' },
    { id: 'catalogue', href: 'catalogue.html', key: 'nav.catalogue' },
    { id: 'devis', href: 'devis.html', key: 'nav.devis' },
    { id: 'tracking', href: 'suivi.html', key: 'nav.tracking' },
    { id: 'contact', href: 'contact.html', key: 'nav.contact' }
  ];

  const App = {
    // Static hosting (GitHub Pages): no Python server, so no uploads, quote tracking or admin.
    staticHost: /\.github\.io$/i.test(location.hostname) || new URLSearchParams(location.search).has('static'),
    lang: 'fr',
    theme: 'dark',
    site: null,
    catalog: null,
    page: null,
    _render: null
  };

  App.setTheme = function (theme) {
    App.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = App.theme;
    window.CadPreview?.setTheme();
    localStorage.setItem('theme', App.theme);
    const button = document.getElementById('themeToggle');
    if (button) {
      button.innerHTML = App.theme === 'dark' ? '<span aria-hidden="true">☼</span>' : '<span aria-hidden="true">◐</span>';
      button.setAttribute('aria-label', App.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      button.title = button.getAttribute('aria-label');
    }
  };

  /* ---------- language ---------- */
  function detectLang() {
    const url = new URLSearchParams(location.search).get('lang');
    if (LANGS.includes(url)) return url;
    const saved = localStorage.getItem('lang');
    if (LANGS.includes(saved)) return saved;
    const nav = (navigator.language || 'fr').slice(0, 2);
    return LANGS.includes(nav) ? nav : 'fr';
  }

  App.t = function (key, vars) {
    let s = (I18N[App.lang] && I18N[App.lang][key]) ?? I18N.fr[key] ?? key;
    if (vars) for (const k in vars) s = s.replace('{' + k + '}', vars[k]);
    return s;
  };

  /* pick the current language from a {fr,en,ar} object (or return a string as-is) */
  App.L = function (obj) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    return obj[App.lang] ?? obj.fr ?? Object.values(obj)[0] ?? '';
  };

  App.setLang = function (lang) {
    if (!LANGS.includes(lang)) return;
    App.lang = lang;
    localStorage.setItem('lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    applyStatic();
    renderChrome();
    if (App._render) App._render();
  };

  function applyStatic() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = App.t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = App.t(el.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = App.t(el.dataset.i18nPh); });
    const titleKey = document.body.dataset.titleKey;
    if (App.site) document.title = (titleKey ? App.t(titleKey) + ' — ' : '') + App.site.name;
  }

  /* ---------- formatting ---------- */
  App.money = function (n) {
    const loc = App.lang === 'ar' ? 'ar-MA' : App.lang === 'en' ? 'en-GB' : 'fr-FR';
    const num = new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2, numberingSystem: 'latn' }).format(n);
    return num + ' ' + App.L(App.site.currency);
  };
  App.num = function (n, d = 1) {
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: d, numberingSystem: 'latn' }).format(n);
  };
  App.esc = function (s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };
  App.orderRef = function (prefix) {
    const d = new Date();
    const ymd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    const bytes = new Uint8Array(5);
    crypto.getRandomValues(bytes);
    const suffix = Array.from(bytes, value => value.toString(36).padStart(2, '0')).join('').slice(0, 9).toUpperCase();
    return prefix + '-' + ymd + '-' + suffix;
  };

  /* ---------- WhatsApp ---------- */
  App.waLink = function (text) {
    const num = String(App.site.whatsapp).replace(/\D/g, '');
    return 'https://wa.me/' + num + (text ? '?text=' + encodeURIComponent(text) : '');
  };
  App.openWhatsApp = function (text) {
    window.open(App.waLink(text), '_blank', 'noopener');
  };

  /* ---------- pricing engine ---------- */
  App.material = id => App.catalog.materials.find(m => m.id === id);
  App.finish = id => App.catalog.finishes.find(f => f.id === id);
  App.color = id => App.catalog.colors.find(c => c.id === id);

  function cutRate(t) {
    const rates = App.catalog.pricing.cutRates;
    if (rates[String(t)] != null) return rates[String(t)];
    // nearest thickness above
    const keys = Object.keys(rates).map(Number).sort((a, b) => a - b);
    const k = keys.find(x => x >= t) ?? keys[keys.length - 1];
    return rates[String(k)];
  }

  /* Degressive discount: the admin tiers are points of a curve starting at (1 piece, 0 %).
     Between two points the rate grows smoothly (log scale), so every extra piece lowers
     the unit price a little instead of jumping only at the thresholds. */
  App.discountRate = function (qty) {
    const pts = [{ min: 1, rate: 0 }].concat((App.catalog.pricing.discounts || [])
      .filter(d => d.min > 1).slice().sort((a, b) => a.min - b.min));
    const q = Math.max(1, Number(qty) || 1);
    for (let i = pts.length - 1; i >= 0; i--) {
      if (q < pts[i].min) continue;
      const a = pts[i], b = pts[i + 1];
      if (!b) return a.rate;
      const f = Math.log(q / a.min) / Math.log(b.min / a.min);
      return a.rate + (b.rate - a.rate) * f;
    }
    return 0;
  };

  /* Minimum metal the workshop has to buy for one order: the heavier of `minPurchaseKg` and one
     minimum sheet (`minSheet` w × h mm) at the material's price/kg, and never less than the fixed
     amount set for that thickness (`minMaterialByThickness`, e.g. 4 mm → 400). */
  App.materialMinimum = function (mat, thickness) {
    const P = App.catalog.pricing, t = Number(thickness);
    const sheet = P.minSheet || {};
    const sheetKg = ((Number(sheet.w) || 0) / 1000) * ((Number(sheet.h) || 0) / 1000) * t * mat.density;
    const byKg = Math.max(Number(P.minPurchaseKg) || 0, sheetKg) * mat.priceKg;
    const fixed = Number((P.minMaterialByThickness || {})[String(t)]) || 0;
    return Math.max(byKg, fixed);
  };

  /**
   * cfg: { material, thickness, w, h, qty, complexity, perimeter?, holes, bends, threads, finish, deburr }
   */
  App.computePrice = function (cfg) {
    const P = App.catalog.pricing;
    const mat = App.material(cfg.material);
    const t = Number(cfg.thickness);
    const w = Math.max(1, Number(cfg.w) || 1), h = Math.max(1, Number(cfg.h) || 1);
    const qty = Math.max(1, parseInt(cfg.qty) || 1);
    const priceFactor = Math.min(20, Math.max(0.01, Number(cfg.priceFactor) || 1));

    const areaM2 = (w / 1000) * (h / 1000);
    const weight = areaM2 * t * mat.density;                 // kg
    const rawMatCost = weight * mat.priceKg * priceFactor;
    // Minimum material purchase for the whole order line (not per piece): when the parts use less
    // metal than the workshop must buy, the minimum is charged and shared between the pieces.
    const minMat = App.materialMinimum(mat, t);
    const matCost = Math.max(rawMatCost * qty, minMat) / qty;
    const perimM = (cfg.perimeter != null ? Number(cfg.perimeter) : 2 * (w + h) * (cfg.complexity || 1)) / 1000;
    const rate = cutRate(t) * mat.cutFactor;
    const cutCost = perimM * rate * priceFactor;
    const holeCost = (cfg.holes || 0) * rate * P.holeFactor * priceFactor;
    const bendCost = (cfg.bends || 0) * P.bendPrice * priceFactor;
    const threadCost = (cfg.threads || 0) * P.threadPrice * priceFactor;
    const fin = App.finish(cfg.finish || 'none');
    const finishCost = fin ? fin.pricePerDm2 * areaM2 * 100 * 2 * priceFactor : 0;
    const deburrCost = cfg.deburr ? perimM * P.deburrPerMeter * priceFactor : 0;

    const work = cutCost + holeCost + bendCost + threadCost + finishCost + deburrCost;
    const piece = matCost + work;
    const subtotal = piece * qty;
    const dRate = App.discountRate(qty);
    const discount = work * qty * dRate;                    // the discount applies to work, never to the material
    const total = subtotal - discount + P.setupCost;

    const matLabel = App.t('p.material') + ' (' + App.L(mat.name) + ')' + (matCost > rawMatCost + 1e-9 ? ' · ' + App.t('p.minMaterial') : '');
    const lines = [
      [matLabel, matCost * qty],
      [App.t('p.cutting') + ' (' + App.num(perimM, 2) + ' m)', cutCost * qty]
    ];
    if (holeCost) lines.push([App.t('p.holes') + ' (' + cfg.holes + ')', holeCost * qty]);
    if (bendCost) lines.push([App.t('p.bend') + ' (' + cfg.bends + ')', bendCost * qty]);
    if (threadCost) lines.push([App.t('p.thread') + ' (' + cfg.threads + ')', threadCost * qty]);
    if (finishCost) lines.push([App.L(fin.name), finishCost * qty]);
    if (deburrCost) lines.push([App.t('p.deburr'), deburrCost * qty]);
    lines.push([App.t('p.setup'), P.setupCost]);
    if (discount) lines.push([App.t('p.discount') + ' (−' + App.num(dRate * 100, 1) + '%)', -discount]);

    return { piece, qty, subtotal, dRate, discount, setup: P.setupCost, total, unit: total / qty, weight, lines };
  };

  /* default config of a catalogue product (used for "from" prices) */
  App.productConfig = function (p, over = {}) {
    const d = p.defaults || {};
    return Object.assign({
      material: d.material || p.materials[0],
      thickness: d.thickness,
      w: d.w, h: d.h, qty: 1,
      complexity: p.complexity, holes: p.holes,
      bends: p.bends || 0, threads: p.threads || 0,
      priceFactor: p.priceFactor || 1,
      finish: d.finish || 'none', color: d.color || null, deburr: false, text: ''
    }, over);
  };
  App.fromPrice = function (p) {
    return App.computePrice(App.productConfig(p, { qty: 1 })).piece;
  };

  /* ---------- illustrations ---------- */
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) + amt, g = ((n >> 8) & 255) + amt, b = (n & 255) + amt;
    r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
    return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
  }

  App.productSVG = function (shape, color = '#9aa3ad', text = '') {
    const id = 'g' + Math.random().toString(36).slice(2, 7);
    const hole = 'var(--hole)';
    const light = shade(color, 40), dark = shade(color, -45);
    const defs = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>`;
    const F = `url(#${id})`;
    let body = '';
    switch (shape) {
      case 'plate':
        body = `<rect x="45" y="20" width="110" height="110" rx="6" fill="${F}" stroke="${dark}"/>
          ${[[62, 37], [138, 37], [62, 113], [138, 113]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${hole}"/>`).join('')}
          <rect x="85" y="60" width="30" height="30" rx="3" fill="none" stroke="${dark}" stroke-dasharray="3 3"/>`;
        break;
      case 'bracket':
        body = `<polygon points="40,105 100,75 170,105 110,135" fill="${F}" stroke="${dark}"/>
          <polygon points="40,105 100,75 100,15 40,45" fill="${dark}" stroke="${dark}"/>
          <polygon points="44,100 96,74 96,19 44,47" fill="${F}" opacity=".85"/>
          <ellipse cx="58" cy="65" rx="5" ry="7" fill="${hole}"/><ellipse cx="82" cy="53" rx="5" ry="7" fill="${hole}"/>
          <ellipse cx="102" cy="108" rx="9" ry="4.5" fill="${hole}"/><ellipse cx="130" cy="114" rx="9" ry="4.5" fill="${hole}"/>`;
        break;
      case 'flange':
        body = `<circle cx="100" cy="75" r="62" fill="${F}" stroke="${dark}"/>
          <circle cx="100" cy="75" r="24" fill="${hole}"/>
          ${Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; return `<circle cx="${100 + 43 * Math.cos(a)}" cy="${75 + 43 * Math.sin(a)}" r="6" fill="${hole}"/>`; }).join('')}`;
        break;
      case 'sign': {
        const s = App.esc((text || '24').slice(0, 14));
        const fs = Math.max(16, Math.min(56, 260 / Math.max(2, s.length)));
        body = `<rect x="15" y="30" width="170" height="90" rx="4" fill="${F}" stroke="${dark}"/>
          <rect x="23" y="38" width="154" height="74" rx="2" fill="none" stroke="${dark}" stroke-width="1.5"/>
          <text x="100" y="${78 + fs * 0.35}" text-anchor="middle" font-family="Inter,Cairo,sans-serif" font-weight="800" font-size="${fs}" fill="${hole}">${s}</text>
          ${[[22, 37], [178, 37], [22, 113], [178, 113]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5" fill="${hole}"/>`).join('')}`;
        break;
      }
      case 'panel': {
        let cells = '';
        for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) {
          const cx = 27 + c * 21, cy = 37 + r * 25;
          cells += `<path d="M${cx} ${cy - 9} L${cx + 9} ${cy} L${cx} ${cy + 9} L${cx - 9} ${cy} Z" fill="${hole}"/><circle cx="${cx + 10.5}" cy="${cy + 12.5}" r="2.4" fill="${hole}"/>`;
        }
        body = `<rect x="10" y="20" width="180" height="110" rx="3" fill="${F}" stroke="${dark}"/>${cells}`;
        break;
      }
      case 'shelf':
        body = `<rect x="35" y="25" width="14" height="105" rx="2" fill="${F}" stroke="${dark}"/>
          <rect x="35" y="116" width="130" height="14" rx="2" fill="${F}" stroke="${dark}"/>
          <path d="M49 116 L49 60 Q49 116 105 116 Z" fill="${dark}" opacity=".35"/>
          <circle cx="42" cy="45" r="3.5" fill="${hole}"/><circle cx="42" cy="85" r="3.5" fill="${hole}"/>
          <rect x="60" y="104" width="120" height="10" rx="1" fill="#8b5a2b" opacity=".75"/>`;
        break;
      case 'box':
        body = `<polygon points="30,55 100,25 170,55 100,85" fill="${light}" stroke="${dark}"/>
          <polygon points="30,55 100,85 100,135 30,105" fill="${F}" stroke="${dark}"/>
          <polygon points="100,85 170,55 170,105 100,135" fill="${dark}" stroke="${dark}"/>
          ${[0, 1, 2, 3, 4].map(i => `<line x1="${42 + i * 11}" y1="${75 + i * 5}" x2="${42 + i * 11}" y2="${95 + i * 5}" stroke="${hole}" stroke-width="4" stroke-linecap="round"/>`).join('')}
          <circle cx="120" cy="90" r="3" fill="${hole}"/><circle cx="155" cy="75" r="3" fill="${hole}"/>`;
        break;
      case 'letters': {
        const s = App.esc((text || 'ABC').slice(0, 10));
        const fs = Math.max(18, Math.min(70, 300 / Math.max(2, s.length)));
        body = `<rect x="8" y="22" width="184" height="106" rx="4" fill="var(--surface2)"/>
          <text x="104" y="${83 + fs * 0.35}" text-anchor="middle" font-family="Inter,Cairo,sans-serif" font-weight="900" font-size="${fs}" fill="${dark}">${s}</text>
          <text x="100" y="${79 + fs * 0.35}" text-anchor="middle" font-family="Inter,Cairo,sans-serif" font-weight="900" font-size="${fs}" fill="${F}" stroke="${dark}" stroke-width=".8">${s}</text>`;
        break;
      }
      case 'grate': {
        let slots = '';
        for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) {
          const x = 34 + c * 15 + (r % 2 ? 7 : 0), y = 38 + r * 17;
          if (x < 168) slots += `<rect x="${x}" y="${y}" width="9" height="9" rx="2" transform="rotate(45 ${x + 4.5} ${y + 4.5})" fill="${hole}"/>`;
        }
        body = `<polygon points="22,32 178,32 186,40 30,40" fill="${light}" stroke="${dark}"/>
          <rect x="22" y="32" width="156" height="98" rx="3" fill="${F}" stroke="${dark}"/>${slots}
          <polygon points="178,32 186,40 186,138 178,130" fill="${dark}"/>`;
        break;
      }
      case 'table':
        body = `<polygon points="25,62 100,40 175,62 100,84" fill="${light}" stroke="${dark}"/>
          <polygon points="25,62 100,84 100,92 25,70" fill="${F}" stroke="${dark}"/>
          <polygon points="100,84 175,62 175,70 100,92" fill="${dark}"/>
          <polygon points="32,70 42,73 42,130 32,127" fill="${F}" stroke="${dark}"/>
          <polygon points="158,73 168,70 168,127 158,130" fill="${dark}"/>
          <polygon points="94,90 106,90 106,138 94,138" fill="${F}" stroke="${dark}"/>
          <ellipse cx="100" cy="62" rx="22" ry="7" fill="${hole}" opacity=".55"/>`;
        break;
      case 'lamp': {
        let dots = '';
        for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) dots += `<circle cx="${70 + c * 15}" cy="${50 + r * 16}" r="${3 + (r + c) % 3}" fill="${hole}"/>`;
        body = `<line x1="100" y1="4" x2="100" y2="30" stroke="${dark}" stroke-width="2"/>
          <path d="M62 30 L138 30 L150 132 L50 132 Z" fill="${F}" stroke="${dark}"/>
          <ellipse cx="100" cy="30" rx="38" ry="6" fill="${light}" stroke="${dark}"/>${dots}
          <ellipse cx="100" cy="132" rx="50" ry="7" fill="${dark}"/>
          <ellipse cx="100" cy="146" rx="34" ry="3" fill="#ffcf7a" opacity=".45"/>`;
        break;
      }
      case 'rack':
        body = `<rect x="40" y="15" width="9" height="122" fill="${dark}"/><rect x="151" y="15" width="9" height="122" fill="${dark}"/>
          ${[30, 66, 102].map(y => `<polygon points="49,${y} 151,${y} 160,${y + 8} 40,${y + 8}" fill="${light}" stroke="${dark}"/>
          <rect x="40" y="${y + 8}" width="120" height="7" fill="${F}" stroke="${dark}"/>
          ${[0, 1, 2, 3, 4, 5].map(i => `<rect x="${58 + i * 16}" y="${y + 10}" width="8" height="3" rx="1.5" fill="${hole}"/>`).join('')}`).join('')}`;
        break;
      case 'tray':
        body = `<polygon points="20,80 100,50 180,80 100,110" fill="${F}" stroke="${dark}"/>
          <polygon points="20,80 100,110 100,124 20,94" fill="${dark}" opacity=".85"/>
          <polygon points="100,110 180,80 180,94 100,124" fill="${dark}"/>
          <polygon points="38,80 100,57 162,80 100,103" fill="${light}" opacity=".55"/>
          <rect x="34" y="83" width="16" height="5" rx="2.5" transform="rotate(20 42 85)" fill="${hole}"/>
          <rect x="150" y="83" width="16" height="5" rx="2.5" transform="rotate(-20 158 85)" fill="${hole}"/>`;
        break;
      case 'frame':
        body = `<rect x="48" y="12" width="104" height="128" rx="6" fill="${F}" stroke="${dark}"/>
          <ellipse cx="100" cy="76" rx="36" ry="46" fill="var(--surface2)" stroke="${dark}"/>
          <ellipse cx="92" cy="62" rx="10" ry="18" fill="#ffffff" opacity=".18"/>
          ${[[58, 22], [142, 22], [58, 130], [142, 130]].map(([x, y]) => `<path d="M${x} ${y - 5} L${x + 5} ${y} L${x} ${y + 5} L${x - 5} ${y} Z" fill="${hole}"/>`).join('')}`;
        break;
      case 'stand':
        body = `<polygon points="30,100 110,70 170,92 90,122" fill="${light}" stroke="${dark}"/>
          <polygon points="30,100 90,122 90,132 30,110" fill="${F}" stroke="${dark}"/>
          <polygon points="90,122 170,92 170,102 90,132" fill="${dark}"/>
          <polygon points="60,98 120,76 112,24 52,46" fill="${F}" stroke="${dark}"/>
          <polygon points="66,92 114,74 108,32 60,50" fill="${hole}" opacity=".5"/>`;
        break;
      default:
        body = `<rect x="30" y="30" width="140" height="90" rx="6" fill="${F}" stroke="${dark}"/>`;
    }
    return `<svg viewBox="0 0 200 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">${defs}${body}</svg>`;
  };

  App.productImage = function (p, cfg) {
    if (p.image) return `<img src="${App.esc(p.image)}" alt="${App.esc(App.L(p.name))}" loading="lazy">`;
    if (!cfg && p.photos?.length) return `<img src="${App.esc(p.photos[0].src)}" alt="${App.esc(App.L(p.name))}" loading="lazy">`;
    const mat = App.material((cfg && cfg.material) || (p.defaults && p.defaults.material) || p.materials[0]);
    let color = mat ? mat.color : '#9aa3ad';
    if (cfg && cfg.finish === 'powder' && cfg.color) color = (App.color(cfg.color) || {}).hex || color;
    else if (!cfg && p.defaults && p.defaults.finish === 'powder' && p.defaults.color) color = App.color(p.defaults.color).hex;
    return App.productSVG(p.shape, color, cfg ? cfg.text : '');
  };

  /* product card (home + catalogue) */
  App.productCard = function (p, cats) {
    return `<a href="product.html?id=${encodeURIComponent(p.id)}" class="card product-card reveal">
      <div class="thumb">${App.productImage(p)}</div>
      <div class="body">
        <span class="cat">${App.esc(App.L(cats[p.category]?.name))}</span>
        <h3>${App.esc(App.L(p.name))}</h3>
        <p>${App.esc(App.L(p.short))}</p>
        <div class="foot">
          <div class="price-from"><small>${App.t('c.from')}</small><b>${App.money(App.fromPrice(p))}</b></div>
          <span class="btn btn-ghost btn-sm">${App.t('c.seeProduct')}</span>
        </div>
      </div>
    </a>`;
  };

  /* ---------- icons ---------- */
  App.icon = function (name) {
    const P = {
      laser: '<path d="M12 2v6M12 22v-4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4"/><circle cx="12" cy="12" r="3"/>',
      plasma: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
      bend: '<path d="M4 20V10a6 6 0 0 1 6-6h10"/><path d="m16 1 4 3-4 3"/>',
      mill: '<path d="M12 2v4M9 6h6l-1 10h-4z"/><path d="M4 20h16M10 16v4M14 16v4"/>',
      weld: '<path d="m14 4 6 6-9 9H5v-6z"/><path d="M3 21l3-3"/>',
      engrave: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
      wa: '<path d="M20.5 3.5A11.8 11.8 0 0 0 1.9 17.7L.5 23.5l6-1.6A11.8 11.8 0 0 0 20.5 3.5ZM12 21.6c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.6.9 1-3.5-.2-.4A9.8 9.8 0 1 1 12 21.6Zm5.4-7.3c-.3-.1-1.8-.9-2-1s-.5-.1-.7.1-.8 1-.9 1.2-.3.2-.6.1a8 8 0 0 1-4-3.5c-.3-.5.3-.5.9-1.6.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6a1.1 1.1 0 0 0-.8.4 3.4 3.4 0 0 0-1 2.5 5.9 5.9 0 0 0 1.2 3.1 13.5 13.5 0 0 0 5.2 4.6c1.9.8 2.7.9 3.6.7a3.1 3.1 0 0 0 2-1.4 2.5 2.5 0 0 0 .2-1.4c-.1-.2-.3-.2-.6-.4Z" fill="currentColor" stroke="none"/>',
      phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/>',
      mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
      pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
      clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
      upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
      file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
      pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
      check: '<path d="M20 6 9 17l-5-5"/>',
      x: '<path d="M18 6 6 18M6 6l12 12"/>',
      arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
      star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" fill="currentColor" stroke="none"/>',
      menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
      globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
      truck: '<path d="M1 3h15v13H1zM16 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
      shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'
    };
    return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  };

  /* ---------- header / footer ---------- */
  const navPages = () => PAGES.filter(p => !(App.staticHost && p.id === 'tracking'));
  function renderChrome() {
    const site = App.site;
    const header = document.getElementById('site-header');
    if (header) {
      header.innerHTML = `
        <div class="nav-inner">
          <a class="logo" href="index.html"><span class="logo-mark">◆</span>${App.esc(site.name)}</a>
          <nav class="nav-links" id="navLinks">
            ${navPages().map(p => `<a href="${p.href}" class="${App.page === p.id || (App.page === 'product' && p.id === 'catalogue') ? 'active' : ''}">${App.t(p.key)}</a>`).join('')}
          </nav>
          <div class="nav-right">
            <button type="button" class="theme-toggle" id="themeToggle" aria-label="Switch to light theme" title="Switch theme">${App.theme === 'dark' ? '<span aria-hidden="true">☼</span>' : '<span aria-hidden="true">◐</span>'}</button>
            <div class="lang-switch" role="group" aria-label="Language">
              ${LANGS.map(l => `<button type="button" data-lang="${l}" class="${App.lang === l ? 'active' : ''}">${l === 'ar' ? 'ع' : l.toUpperCase()}</button>`).join('')}
            </div>
            <a class="btn btn-primary btn-sm nav-cta" href="devis.html">${App.t('nav.cta')}</a>
            <button class="burger" id="burger" aria-label="Menu">${App.icon('menu')}</button>
          </div>
        </div>`;
      header.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => App.setLang(b.dataset.lang));
      header.querySelector('#burger').onclick = () => header.classList.toggle('open');
      const themeButton = header.querySelector('#themeToggle');
      themeButton.setAttribute('aria-label', App.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      themeButton.title = themeButton.getAttribute('aria-label');
      themeButton.onclick = () => App.setTheme(App.theme === 'dark' ? 'light' : 'dark');
    }

    const footer = document.getElementById('site-footer');
    if (footer) {
      footer.innerHTML = `
        <div class="container footer-grid">
          <div>
            <a class="logo" href="index.html"><span class="logo-mark">◆</span>${App.esc(site.name)}</a>
            <p class="muted">${App.t('f.about')}</p>
          </div>
          <div>
            <h4>${App.t('f.links')}</h4>
            ${navPages().map(p => `<a href="${p.href}">${App.t(p.key)}</a>`).join('')}
          </div>
          <div>
            <h4>${App.t('f.contact')}</h4>
            <a href="${App.waLink()}" target="_blank" rel="noopener">${App.icon('wa')} ${App.esc(site.phone)}</a>
            <a href="mailto:${App.esc(site.email)}">${App.icon('mail')} ${App.esc(site.email)}</a>
            <span>${App.icon('pin')} ${App.esc(App.L(site.address))}</span>
            <span>${App.icon('clock')} ${App.esc(App.L(site.hours))}</span>
          </div>
        </div>
        <div class="container footer-bottom">© ${new Date().getFullYear()} ${App.esc(site.name)}. ${App.t('f.rights')}</div>`;
    }

    let fab = document.getElementById('wa-fab');
    if (!fab) {
      fab = document.createElement('a');
      fab.id = 'wa-fab';
      fab.className = 'wa-fab';
      fab.target = '_blank';
      fab.rel = 'noopener';
      document.body.appendChild(fab);
    }
    fab.href = App.waLink();
    fab.innerHTML = App.icon('wa');
    fab.setAttribute('aria-label', 'WhatsApp');
  }

  /* ---------- modal helper ---------- */
  App.modal = function (html, onMount) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(wrap);
    document.body.style.overflow = 'hidden';
    const close = () => { wrap.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    requestAnimationFrame(() => wrap.classList.add('show'));
    if (onMount) onMount(wrap, close);
    return close;
  };

  /* customer form (shared by product order & quote) */
  App.customerFields = function (saved = {}) {
    return `
      <div class="form-grid">
        <label class="field"><span>${App.t('o.name')} *</span><input name="name" required value="${App.esc(saved.name)}" autocomplete="name"></label>
        <label class="field"><span>${App.t('o.phone')} *</span><input name="phone" type="tel" required value="${App.esc(saved.phone)}" autocomplete="tel" dir="ltr"></label>
        <label class="field"><span>${App.t('o.city')} *</span><input name="city" required value="${App.esc(saved.city)}" autocomplete="address-level2"></label>
        <div class="field"><span>${App.t('o.delivery')}</span>
          <div class="seg">
            <label><input type="radio" name="delivery" value="pickup" ${saved.delivery !== 'ship' ? 'checked' : ''}><span>${App.t('o.pickup')}</span></label>
            <label><input type="radio" name="delivery" value="ship" ${saved.delivery === 'ship' ? 'checked' : ''}><span>${App.t('o.ship')}</span></label>
          </div>
        </div>
        <label class="field full ship-only" ${saved.delivery === 'ship' ? '' : 'hidden'}><span>${App.t('o.address')}</span><input name="address" value="${App.esc(saved.address)}" autocomplete="street-address"></label>
        <label class="field full"><span>${App.t('o.note')}</span><textarea name="note" rows="2">${App.esc(saved.note)}</textarea></label>
      </div>`;
  };
  App.bindCustomerFields = function (root) {
    const addr = root.querySelector('.ship-only');
    root.querySelectorAll('input[name=delivery]').forEach(r => r.onchange = () => { addr.hidden = root.querySelector('input[name=delivery]:checked').value !== 'ship'; });
  };
  App.readCustomer = function (form) {
    const fd = new FormData(form);
    const c = Object.fromEntries(fd.entries());
    localStorage.setItem('customer', JSON.stringify(c));
    return c;
  };
  App.savedCustomer = function () {
    try { return JSON.parse(localStorage.getItem('customer')) || {}; } catch { return {}; }
  };
  App.customerLines = function (c) {
    const L = [`*${App.t('wa.client')}*`, `👤 ${c.name}`, `📞 ${c.phone}`, `📍 ${c.city}`];
    L.push(`🚚 ${App.t('o.delivery')}: ${c.delivery === 'ship' ? App.t('o.ship') + (c.address ? ' — ' + c.address : '') : App.t('o.pickup')}`);
    if (c.company) L.push(`🏢 ${c.company}`);
    if (c.note) L.push(`📝 ${c.note}`);
    return L;
  };

  App.validate = function (form) {
    let ok = true;
    form.querySelectorAll('[required]').forEach(el => {
      const bad = !String(el.value).trim();
      el.closest('.field')?.classList.toggle('invalid', bad);
      if (bad && ok) { el.focus(); ok = false; }
    });
    return ok;
  };

  /* ---------- reveal on scroll ---------- */
  App.reveal = function () {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    document.querySelectorAll('.reveal:not(.in)').forEach(el => io.observe(el));
  };

  /* ---------- boot ---------- */
  App.init = async function (page, render) {
    App.page = page;
    App.lang = detectLang();
    App.setTheme(localStorage.getItem('theme') || 'dark');
    document.documentElement.lang = App.lang;
    document.documentElement.dir = App.lang === 'ar' ? 'rtl' : 'ltr';
    try {
      const [site, catalog] = await Promise.all([
        fetch('data/site.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        fetch('data/products.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      ]);
      App.site = site;
      App.catalog = catalog;
    } catch (err) {
      console.error(err);
      const main = document.querySelector('main');
      if (main) main.innerHTML = `<div class="container"><div class="alert">${App.t('c.loadError')}</div></div>`;
      return;
    }
    App._render = () => { render(); App.reveal(); };
    applyStatic();
    renderChrome();
    App._render();
    document.body.classList.add('ready');
  };

  window.App = App;
})();
