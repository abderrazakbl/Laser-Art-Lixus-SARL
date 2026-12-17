/* Product page: live configurator + WhatsApp order */
(function () {
  const id = new URLSearchParams(location.search).get('id');
  let product = null;
  let cfg = null;
  let threadOn = false;

  App.init('product', render);

  function render() {
    const root = document.getElementById('product');
    product = App.catalog.products.find(p => p.id === id);
    if (!product) {
      root.innerHTML = `<div class="empty" style="margin-top:40px">${App.t('p.notFound')}<br><br><a class="btn btn-primary" href="catalogue.html">${App.t('nav.catalogue')}</a></div>`;
      return;
    }
    if (!cfg) {
      cfg = App.productConfig(product);
      threadOn = (product.threads || 0) > 0;
    }
    document.title = App.L(product.name) + ' — ' + App.site.name;
    const p = product;
    const cat = App.catalog.categories.find(c => c.id === p.category);

    root.innerHTML = `
      <nav class="breadcrumb"><a href="index.html">${App.t('nav.home')}</a><span>/</span><a href="catalogue.html">${App.t('nav.catalogue')}</a><span>/</span><a href="catalogue.html?cat=${p.category}">${App.esc(App.L(cat?.name))}</a></nav>
      <div class="config-layout">
        <div>
          <div class="preview-card">
            <div id="preview" style="width:100%;height:100%"></div>
            <span class="preview-tag" id="tagDims"></span>
            <span class="preview-tag r" id="tagMat"></span>
          </div>
          <div class="product-info" style="margin-top:28px">
            <span class="eyebrow">${App.esc(App.L(cat?.name))}</span>
            <h1>${App.esc(App.L(p.name))}</h1>
            <p class="desc">${App.esc(App.L(p.desc))}</p>
            <h3 style="margin-top:28px;font-size:1rem">${App.t('p.specs')}</h3>
            <div class="spec-list">
              <div class="spec"><small>${App.t('p.process')}</small><b>${App.t('p.processVal')}</b></div>
              <div class="spec"><small>${App.t('p.tolerance')}</small><b class="ltr">±0,1 mm</b></div>
              <div class="spec"><small>${App.t('c.leadTime')}</small><b>${App.esc(p.leadTime)} ${App.t('c.days')}</b></div>
              <div class="spec"><small>${App.t('c.material')}</small><b>${p.materials.map(m => App.L(App.material(m).name)).join(', ')}</b></div>
            </div>
            ${p.photos?.length ? `<section class="photo-gallery" aria-label="${App.t('p.photos')}">
              <h3>${App.t('p.photos')}</h3>
              <p class="muted photo-gallery-note">${App.t('p.photosNote')}</p>
              <div class="photo-grid">${p.photos.map((photo, i) => `<figure>
                <button type="button" class="photo-thumb" data-photo="${i}"><img src="${App.esc(photo.src)}" alt="${App.esc(photo.title || App.L(p.name))}" loading="lazy"></button>
                <figcaption>${photoCredit(photo)}</figcaption></figure>`).join('')}</div>
              <dialog class="photo-dialog" id="photoDialog"><form method="dialog"><button class="photo-close" aria-label="close">${App.icon('x')}</button></form><img id="photoDialogImg" alt=""><p id="photoDialogCredit"></p></dialog>
            </section>` : ''}
            ${p.inspiration?.length ? `<div class="inspiration-links">${p.inspiration.map((url, i) => `<a class="btn btn-ghost btn-sm" href="${App.esc(url)}" target="_blank" rel="noopener noreferrer">${App.icon('search')} ${App.t('p.examples')}${p.inspiration.length > 1 ? ` ${i + 1}` : ''} ↗</a>`).join('')}</div>` : ''}
            <div class="note" style="margin-top:20px">${App.icon('file')}<span>${App.t('p.sendPlan')} <a href="devis.html" style="color:var(--accent);font-weight:700">${App.t('nav.devis')} →</a></span></div>
          </div>
        </div>

        <aside class="panel panel-sticky" id="panel">
          <div class="panel-section">
            <div class="panel-title">${App.t('c.material')}</div>
            <div class="mat-grid" id="matGrid"></div>
          </div>
          <div class="panel-section">
            <div class="panel-title">${App.t('c.thickness')}</div>
            <div class="thick-chips" id="thickChips"></div>
          </div>
          <div class="panel-section">
            <div class="panel-title">${App.t('c.dims')}</div>
            ${p.dims.square
              ? `<label class="field"><span>${App.t('c.diameter')}</span><div class="input-unit"><input type="number" id="inW" min="${p.dims.min}" max="${p.dims.max}" value="${cfg.w}"><em>mm</em></div></label>`
              : `<div class="dims-row">
                  <label class="field"><span>${App.t('c.width')}</span><div class="input-unit"><input type="number" id="inW" min="${p.dims.min}" max="${p.dims.max}" value="${cfg.w}"><em>mm</em></div></label>
                  <label class="field"><span>${App.t('c.height')}</span><div class="input-unit"><input type="number" id="inH" min="${p.dims.min}" max="${p.dims.max}" value="${cfg.h}"><em>mm</em></div></label>
                </div>`}
            <small class="muted ltr" style="display:block;margin-top:6px;font-size:.74rem">${p.dims.min} – ${p.dims.max} mm</small>
            ${p.customText ? `<label class="field" style="margin-top:12px"><span>${App.t('p.customText')}</span><input id="inText" maxlength="40" value="${App.esc(cfg.text)}" placeholder="${App.t('p.customTextPh')}"></label>` : ''}
          </div>
          <div class="panel-section">
            <div class="panel-title">${App.t('p.options')}</div>
            ${p.bends > 0 ? `
              <div class="opt on"><label>${App.icon('bend')} ${App.t('p.bend')}</label>
                <div class="sub"><label class="field"><span>${App.t('p.bends')}</span><input type="number" id="inBends" min="0" max="20" value="${cfg.bends}"></label></div></div>` : ''}
            ${p.allowThread ? `
              <div class="opt ${threadOn ? 'on' : ''}" id="optThread"><label>${App.icon('mill')} ${App.t('p.thread')} <input type="checkbox" class="switch" id="swThread" ${threadOn ? 'checked' : ''}></label>
                <div class="sub"><label class="field"><span>${App.t('p.threads')}</span><input type="number" id="inThreads" min="1" max="100" value="${Math.max(1, cfg.threads || 2)}"></label></div></div>` : ''}
            <div class="opt on"><label>${App.icon('shield')} ${App.t('p.finish')}</label>
              <div class="sub">
                <label class="field"><select id="inFinish">${App.catalog.finishes.map(f => `<option value="${f.id}" ${cfg.finish === f.id ? 'selected' : ''}>${App.esc(App.L(f.name))}</option>`).join('')}</select></label>
                <div id="colorWrap"></div>
              </div></div>
            <div class="opt ${cfg.deburr ? 'on' : ''}" id="optDeburr"><label>${App.icon('check')} ${App.t('p.deburr')} <input type="checkbox" class="switch" id="swDeburr" ${cfg.deburr ? 'checked' : ''}></label></div>
          </div>
          <div class="panel-section">
            <div class="panel-title">${App.t('c.qty')}</div>
            <div class="qty"><button type="button" data-q="-1">−</button><input type="number" id="inQty" min="1" value="${cfg.qty}"><button type="button" data-q="1">+</button></div>
            <div class="tiers" id="tiers"></div>
          </div>
          <div class="panel-section price-box" id="priceBox"></div>
        </aside>
      </div>`;

    bind(root);
    renderMaterials();
    renderThickness();
    renderColors();
    update();
  }

  // Credit line required by the photo's licence: title/author, licence and a link to the source.
  function photoCredit(photo) {
    const by = photo.creator ? App.esc(photo.creator) : App.t('p.photoUnknown');
    const author = photo.creatorUrl ? `<a href="${App.esc(photo.creatorUrl)}" target="_blank" rel="noopener noreferrer">${by}</a>` : by;
    const license = photo.licenseUrl ? `<a href="${App.esc(photo.licenseUrl)}" target="_blank" rel="noopener noreferrer">${App.esc(photo.license)}</a>` : App.esc(photo.license);
    const source = photo.source ? ` · <a href="${App.esc(photo.source)}" target="_blank" rel="noopener noreferrer">${App.t('p.photoSource')}</a>` : '';
    return `${App.t('p.photoBy')} ${author} · ${license}${source}`;
  }

  function bind(root) {
    const $ = s => root.querySelector(s);
    const dialog = $('#photoDialog');
    root.querySelectorAll('[data-photo]').forEach(button => button.onclick = () => {
      const photo = product.photos[Number(button.dataset.photo)];
      $('#photoDialogImg').src = photo.src;
      $('#photoDialogImg').alt = photo.title || App.L(product.name);
      $('#photoDialogCredit').innerHTML = photoCredit(photo);
      dialog.showModal();
    });
    if (dialog) dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    const num = (el, def) => { const v = parseFloat(el.value); return isNaN(v) ? def : v; };

    $('#matGrid').addEventListener('click', e => {
      const b = e.target.closest('[data-mat]');
      if (!b) return;
      cfg.material = b.dataset.mat;
      const list = App.material(cfg.material).thicknesses;
      if (!list.includes(cfg.thickness)) cfg.thickness = list.reduce((a, t) => Math.abs(t - cfg.thickness) < Math.abs(a - cfg.thickness) ? t : a, list[0]);
      renderMaterials(); renderThickness(); update();
    });
    $('#thickChips').addEventListener('click', e => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      cfg.thickness = parseFloat(b.dataset.t);
      renderThickness(); update();
    });
    const clampDim = v => Math.min(product.dims.max, Math.max(product.dims.min, v));
    $('#inW').addEventListener('input', e => { cfg.w = clampDim(num(e.target, cfg.w)); if (product.dims.square) cfg.h = cfg.w; update(); });
    $('#inW').addEventListener('change', e => { e.target.value = cfg.w; });
    if ($('#inH')) {
      $('#inH').addEventListener('input', e => { cfg.h = clampDim(num(e.target, cfg.h)); update(); });
      $('#inH').addEventListener('change', e => { e.target.value = cfg.h; });
    }
    if ($('#inText')) $('#inText').addEventListener('input', e => { cfg.text = e.target.value; update(); });
    if ($('#inBends')) $('#inBends').addEventListener('input', e => { cfg.bends = Math.max(0, parseInt(e.target.value) || 0); update(); });
    if ($('#swThread')) {
      const syncThread = () => {
        threadOn = $('#swThread').checked;
        $('#optThread').classList.toggle('on', threadOn);
        cfg.threads = threadOn ? Math.max(1, parseInt($('#inThreads').value) || 1) : 0;
        update();
      };
      $('#swThread').addEventListener('change', syncThread);
      $('#inThreads').addEventListener('input', syncThread);
    }
    $('#inFinish').addEventListener('change', e => {
      cfg.finish = e.target.value;
      if (App.finish(cfg.finish).colors && !cfg.color) cfg.color = App.catalog.colors[0].id;
      renderColors(); update();
    });
    $('#colorWrap').addEventListener('click', e => {
      const b = e.target.closest('[data-color]');
      if (!b) return;
      cfg.color = b.dataset.color;
      renderColors(); update();
    });
    $('#swDeburr').addEventListener('change', e => { cfg.deburr = e.target.checked; $('#optDeburr').classList.toggle('on', cfg.deburr); update(); });
    root.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => {
      cfg.qty = Math.max(1, (parseInt(cfg.qty) || 1) + parseInt(b.dataset.q));
      $('#inQty').value = cfg.qty; update();
    }));
    $('#inQty').addEventListener('input', e => { cfg.qty = Math.max(1, parseInt(e.target.value) || 1); update(); });
    $('#inQty').addEventListener('change', e => { e.target.value = cfg.qty; });
  }

  function renderMaterials() {
    document.getElementById('matGrid').innerHTML = product.materials.map(id => {
      const m = App.material(id);
      return `<button type="button" class="mat-opt ${cfg.material === id ? 'selected' : ''}" data-mat="${id}"><i style="background:${m.color}"></i><span>${App.esc(App.L(m.name))}</span></button>`;
    }).join('');
  }
  function renderThickness() {
    document.getElementById('thickChips').innerHTML = App.material(cfg.material).thicknesses
      .map(t => `<button type="button" class="thick-chip ${t === cfg.thickness ? 'selected' : ''}" data-t="${t}">${App.num(t)} mm</button>`).join('');
  }
  function renderColors() {
    const wrap = document.getElementById('colorWrap');
    const fin = App.finish(cfg.finish);
    if (!fin || !fin.colors) { wrap.innerHTML = ''; return; }
    const sel = App.color(cfg.color) || App.catalog.colors[0];
    wrap.innerHTML = `<div class="swatches">${App.catalog.colors.map(c => `<button type="button" class="swatch ${c.id === sel.id ? 'selected' : ''}" data-color="${c.id}" title="${App.esc(App.L(c.name))}" style="background:${c.hex}"></button>`).join('')}</div>
      <div class="swatch-name">${App.t('p.color')} : <b>${App.esc(App.L(sel.name))}</b> <span class="ltr">(${sel.id})</span></div>`;
  }

  function update() {
    const r = App.computePrice(cfg);
    const mat = App.material(cfg.material);
    document.getElementById('preview').innerHTML = App.productImage(product, cfg);
    document.getElementById('tagDims').textContent = product.dims.square ? `Ø ${cfg.w} mm` : `${cfg.w} × ${cfg.h} mm`;
    document.getElementById('tagMat').textContent = `${App.L(mat.name)} · ${App.num(cfg.thickness)} mm`;

    // Price drop by quantity: unit price for a few typical quantities (current one highlighted).
    const qtys = [...new Set([1, 5, 10, 25, 50, 100, r.qty])].sort((a, b) => a - b);
    document.getElementById('tiers').innerHTML = `<table class="qty-table"><caption>${App.t('p.qtyTable')}</caption>
      <thead><tr><th>${App.t('c.qty')}</th><th>${App.t('p.unit')}</th><th>${App.t('p.qtySaving')}</th></tr></thead><tbody>${qtys.map(q => {
        const x = q === r.qty ? r : App.computePrice(Object.assign({}, cfg, { qty: q }));
        const first = App.computePrice(Object.assign({}, cfg, { qty: 1 })).unit;
        const saving = first > 0 ? Math.round((1 - x.unit / first) * 100) : 0;
        return `<tr class="${q === r.qty ? 'on' : ''}" data-set-qty="${q}"><td>${q}</td><td>${App.money(x.unit)}</td><td>${saving > 0 ? '−' + saving + ' %' : '—'}</td></tr>`;
      }).join('')}</tbody></table>`;
    document.querySelectorAll('[data-set-qty]').forEach(row => row.onclick = () => {
      cfg.qty = Number(row.dataset.setQty); document.getElementById('inQty').value = cfg.qty; update();
    });

    document.getElementById('priceBox').innerHTML = `
      <div class="price-main">
        <div><small>${App.t('p.total')}</small><div class="total">${App.money(r.total)}</div></div>
        <div class="price-unit"><small>${App.t('p.unit')}</small><b>${App.money(r.unit)}</b></div>
      </div>
      <details class="breakdown"><summary>${App.t('p.breakdown')}</summary>
        ${r.lines.map(([l, v]) => `<div class="bd-line ${v < 0 ? 'neg' : ''}"><span>${App.esc(l)}</span><span>${v < 0 ? '−' : ''}${App.money(Math.abs(v))}</span></div>`).join('')}
      </details>
      <div class="price-meta">
        <span>${App.icon('shield')} ${App.t('p.weight')}: <b class="ltr">${App.num(r.weight * r.qty, 2)} kg</b></span>
        <span>${App.icon('truck')} ${App.esc(product.leadTime)} ${App.t('c.days')}</span>
      </div>
      <button class="btn btn-wa btn-block" id="buyBtn" style="margin-top:16px">${App.icon('wa')} ${App.t('p.buy')}</button>
      <p class="fineprint">${App.t('p.estimateNote')} ${App.t('c.noPayment')}</p>`;
    document.getElementById('buyBtn').onclick = () => openOrder(r);
  }

  function openOrder(r) {
    const p = product;
    App.modal(`
      <form id="orderForm" novalidate>
        <div class="modal-head"><div><h3>${App.t('o.title')}</h3><p>${App.t('o.sub')}</p></div><button type="button" class="modal-close" data-close>${App.icon('x')}</button></div>
        <div class="modal-body">
          <div class="order-mini"><div class="thumb">${App.productImage(p, cfg)}</div>
            <div><b>${App.esc(App.L(p.name))}</b><small>${App.esc(App.L(App.material(cfg.material).name))} · ${App.num(cfg.thickness)} mm · ×${r.qty}</small></div>
            <div class="p">${App.money(r.total)}</div></div>
          ${App.customerFields(App.savedCustomer())}
        </div>
        <div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>${App.t('c.cancel')}</button><button type="submit" class="btn btn-wa">${App.icon('wa')} ${App.t('o.send')}</button></div>
      </form>`, (wrap, close) => {
      const form = wrap.querySelector('#orderForm');
      App.bindCustomerFields(form);
      form.addEventListener('submit', e => {
        e.preventDefault();
        if (!App.validate(form)) return;
        const c = App.readCustomer(form);
        App.openWhatsApp(buildMessage(r, c));
        close();
      });
    });
  }

  function buildMessage(r, c) {
    const p = product, t = App.t;
    const mat = App.material(cfg.material);
    const fin = App.finish(cfg.finish);
    const lines = [
      `🛒 *${t('wa.order')}*`,
      `${t('wa.ref')}: ${App.orderRef('CMD')}`,
      '',
      `*${t('wa.product')}:* ${App.L(p.name)}`,
      `🔗 ${location.origin}${location.pathname}?id=${p.id}`,
      `• ${t('c.material')}: ${App.L(mat.name)}`,
      `• ${t('c.thickness')}: ${App.num(cfg.thickness)} mm`,
      `• ${t('c.dims')}: ${p.dims.square ? 'Ø ' + cfg.w : cfg.w + ' × ' + cfg.h} mm`
    ];
    if (p.customText && cfg.text) lines.push(`• ${t('p.customText')}: "${cfg.text}"`);
    if (cfg.bends) lines.push(`• ${t('p.bend')}: ${cfg.bends}`);
    if (cfg.threads) lines.push(`• ${t('p.thread')}: ${cfg.threads}`);
    let finTxt = App.L(fin.name);
    if (fin.colors) { const col = App.color(cfg.color); if (col) finTxt += ` — ${App.L(col.name)} (${col.id})`; }
    lines.push(`• ${t('p.finish')}: ${finTxt}`);
    if (cfg.deburr) lines.push(`• ${t('p.deburr')}: ${t('wa.yes')}`);
    lines.push(`• ${t('c.qty')}: ${r.qty}`);
    lines.push('');
    lines.push(`💰 ${t('p.unit')}: ${App.money(r.unit)}`);
    if (r.discount) lines.push(`🏷️ ${t('p.discount')}: −${Math.round(r.dRate * 100)}%`);
    lines.push(`💰 *${t('p.total')}: ${App.money(r.total)}*`);
    lines.push(`⏱️ ${t('c.leadTime')}: ${p.leadTime} ${t('c.days')}`);
    lines.push('');
    lines.push(...App.customerLines(c));
    lines.push('');
    lines.push(t('wa.thanks'));
    return lines.join('\n');
  }
})();
