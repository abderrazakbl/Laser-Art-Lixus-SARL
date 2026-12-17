(function () {
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const moneyLabel = { fr: 'MAD', en: 'MAD', ar: 'MAD' };
  const loginPanel = $('#loginPanel');
  const dashboard = $('#dashboard');
  const toast = $('#adminToast');
  let catalogData = null;

  const theme = localStorage.getItem('theme') || 'dark';
  document.documentElement.dataset.theme = theme;
  $('#adminTheme').textContent = theme === 'dark' ? '☼' : '◐';
  $('#adminTheme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
    $('#adminTheme').textContent = next === 'dark' ? '☼' : '◐';
  };

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `Erreur serveur (${response.status})`);
    return data;
  }

  function notify(message, error = false) {
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.classList.add('show');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function showDashboard() {
    loginPanel.hidden = true;
    dashboard.hidden = false;
    $('#logout').hidden = false;
    loadPricing();
    loadUploads();
    loadQuotes();
  }

  function showLogin(message = '') {
    loginPanel.hidden = false;
    dashboard.hidden = true;
    $('#logout').hidden = true;
    $('#loginMessage').textContent = message;
  }

  $('#loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      await api('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#adminPassword').value }) });
      $('#adminPassword').value = '';
      showDashboard();
    } catch (error) {
      showLogin(error.message);
    } finally { button.disabled = false; }
  });

  $('#logout').onclick = async () => {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* expire local view even if the server is unreachable */ }
    showLogin('Session fermée.');
  };

  document.querySelectorAll('[data-tab]').forEach(button => button.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach(tab => tab.classList.toggle('active', tab === button));
    $('#pricingView').hidden = button.dataset.tab !== 'pricing';
    $('#uploadsView').hidden = button.dataset.tab !== 'uploads';
    $('#quotesView').hidden = button.dataset.tab !== 'quotes';
      if (button.dataset.tab === 'uploads') loadUploads();
      if (button.dataset.tab === 'quotes') loadQuotes();
  });
  $('#refreshUploads').onclick = loadUploads;
    $('#refreshQuotes').onclick = loadQuotes;

  function input(label, value, key, step = '0.01', min = '0') {
    return `<label class="field admin-field"><span>${escapeHtml(label)}</span><input type="number" min="${min}" step="${step}" data-global="${key}" value="${Number(value)}" required></label>`;
  }

  async function loadPricing() {
    try {
      catalogData = await api('/api/admin/pricing');
      const p = catalogData.pricing;
      $('#globalPricing').innerHTML = [
        input('Mise en route machine (une fois par commande)', p.setupCost, 'setupCost'),
        input('Facteur de perçage', p.holeFactor, 'holeFactor'),
        input('Prix par pli', p.bendPrice, 'bendPrice'),
        input('Prix par taraudage', p.threadPrice, 'threadPrice'),
        input('Ébavurage / mètre', p.deburrPerMeter, 'deburrPerMeter')
      ].join('');
      $('#cutRates').innerHTML = Object.entries(p.cutRates).sort((a, b) => Number(a[0]) - Number(b[0])).map(([thickness, rate]) =>
        `<label class="field admin-field"><span>${escapeHtml(thickness)} mm</span><input type="number" min="0" step="0.01" data-rate="${escapeHtml(thickness)}" value="${Number(rate)}" required></label>`).join('');
      const sheet = p.minSheet || {};
      $('#minPurchase').innerHTML = [
        input('Poids minimum acheté (kg)', p.minPurchaseKg || 0, 'minPurchaseKg', '0.1'),
        input('Tôle minimum : largeur (mm)', sheet.w || 0, 'minSheetW', '1'),
        input('Tôle minimum : longueur (mm)', sheet.h || 0, 'minSheetH', '1')
      ].join('');
      const fixedMin = p.minMaterialByThickness || {};
      $('#minByThickness').innerHTML = Object.keys(p.cutRates).sort((a, b) => Number(a) - Number(b)).map(thickness =>
        `<label class="field admin-field"><span>${escapeHtml(thickness)} mm</span><input type="number" min="0" step="1" data-min-thickness="${escapeHtml(thickness)}" value="${Number(fixedMin[thickness] || 0)}" required></label>`).join('');
      $('#materialsRows').innerHTML = catalogData.materials.map(item => {
        const name = item.name.fr || item.name.en || item.id;
        return `<tr><td>${escapeHtml(name)}</td><td><input type="number" min="0" step="0.01" data-material-price="${escapeHtml(item.id)}" value="${Number(item.priceKg)}" required></td><td><input type="number" min="0.01" step="0.01" data-material-cut="${escapeHtml(item.id)}" value="${Number(item.cutFactor)}" required></td></tr>`;
      }).join('');
      $('#finishesRows').innerHTML = catalogData.finishes.map(item => {
        const name = item.name.fr || item.name.en || item.id;
        return `<tr><td>${escapeHtml(name)}</td><td><input type="number" min="0" step="0.01" data-finish="${escapeHtml(item.id)}" value="${Number(item.pricePerDm2)}" required></td></tr>`;
      }).join('');
      renderDiscounts(p.discounts);
      $('#productsRows').innerHTML = catalogData.products.map(product => {
        const name = product.name.fr || product.name.en || product.id;
        return `<tr><td>${escapeHtml(name)}</td><td><div class="admin-percent"><input type="number" min="10" max="1000" step="1" data-product-factor="${escapeHtml(product.id)}" value="${Math.round(Number(product.priceFactor) * 100)}" required><span>%</span></div></td></tr>`;
      }).join('');
      $('#pricingMessage').textContent = '';
    } catch (error) {
      $('#pricingMessage').textContent = error.message;
      $('#pricingMessage').classList.add('error');
    }
  }

  function discountRow(discount = { min: '', rate: '' }) {
    const rate = discount.rate === '' ? '' : Math.round(Number(discount.rate) * 1000) / 10;
    return `<tr><td><input type="number" min="2" step="1" data-discount-min value="${discount.min === '' ? '' : Number(discount.min)}" required></td><td><input type="number" min="0" max="90" step="0.1" data-discount-rate value="${rate}" required></td><td><button type="button" class="btn btn-ghost btn-sm danger" data-discount-remove>Supprimer</button></td></tr>`;
  }
  function bindDiscountRows() {
    $('#discountRows').querySelectorAll('[data-discount-remove]').forEach(button => button.onclick = () => button.closest('tr').remove());
  }
  function renderDiscounts(list) {
    $('#discountRows').innerHTML = list.map(discountRow).join('');
    bindDiscountRows();
  }
  $('#addDiscount').addEventListener('click', () => {
    $('#discountRows').insertAdjacentHTML('beforeend', discountRow());
    bindDiscountRows();
    $('#discountRows tr:last-child input').focus();
  });

  $('#pricingForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!catalogData || !event.currentTarget.reportValidity()) return;
    const number = selector => Number($(selector).value);
    const body = {
      setupCost: number('[data-global="setupCost"]'),
      minPurchaseKg: number('[data-global="minPurchaseKg"]'),
      minSheet: { w: number('[data-global="minSheetW"]'), h: number('[data-global="minSheetH"]') },
      minMaterialByThickness: Object.fromEntries([...document.querySelectorAll('[data-min-thickness]')]
        .map(el => [el.dataset.minThickness, Number(el.value)]).filter(([, value]) => value > 0)),
      holeFactor: number('[data-global="holeFactor"]'),
      bendPrice: number('[data-global="bendPrice"]'),
      threadPrice: number('[data-global="threadPrice"]'),
      deburrPerMeter: number('[data-global="deburrPerMeter"]'),
      cutRates: Object.fromEntries([...document.querySelectorAll('[data-rate]')].map(el => [el.dataset.rate, Number(el.value)])),
      discounts: [...document.querySelectorAll('#discountRows tr')].map(row => ({
        min: Number(row.querySelector('[data-discount-min]').value), rate: Number(row.querySelector('[data-discount-rate]').value) / 100
      })),
      materials: Object.fromEntries(catalogData.materials.map(item => [item.id, {
        priceKg: number(`[data-material-price="${item.id}"]`), cutFactor: number(`[data-material-cut="${item.id}"]`)
      }])),
      finishes: Object.fromEntries(catalogData.finishes.map(item => [item.id, number(`[data-finish="${item.id}"]`)])),
      products: Object.fromEntries(catalogData.products.map(item => [item.id, number(`[data-product-factor="${item.id}"]`) / 100]))
    };
    const message = $('#pricingMessage');
    try {
      await api('/api/admin/pricing', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      message.textContent = 'Tarifs enregistrés. Le catalogue utilisera les nouvelles valeurs dès son prochain chargement.';
      message.classList.remove('error');
      notify('Modifications enregistrées.');
      await loadPricing();
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error');
    }
  });

  function formatDate(value) {
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  }

  async function loadUploads() {
    try {
      const files = await api('/api/admin/uploads');
      $('#uploadCount').textContent = String(files.length);
      $('#uploadsEmpty').hidden = files.length > 0;
      $('#uploadsRows').innerHTML = files.map(file => `<tr>
        <td><strong class="upload-ref">${escapeHtml(file.reference)}</strong></td>
        <td class="upload-name">${escapeHtml(file.original_name)}</td>
        <td>${(file.size_bytes / 1024 / 1024).toFixed(2)} MB</td>
        <td>${escapeHtml(formatDate(file.uploaded_at))}</td>
        <td>${escapeHtml(formatDate(file.expires_at))}</td>
        <td class="upload-actions"><a class="btn btn-ghost btn-sm" href="/api/admin/uploads/${encodeURIComponent(file.reference)}/download">Télécharger</a><button class="btn btn-ghost btn-sm danger" type="button" data-delete-upload="${escapeHtml(file.reference)}">Supprimer</button></td>
      </tr>`).join('');
      $('#uploadsRows').querySelectorAll('[data-delete-upload]').forEach(button => button.onclick = async () => {
        if (!confirm(`Supprimer définitivement le fichier ${button.dataset.deleteUpload} ?`)) return;
        try {
          await api(`/api/admin/uploads/${encodeURIComponent(button.dataset.deleteUpload)}`, { method: 'DELETE' });
          notify('Fichier supprimé.');
          loadUploads();
        } catch (error) { notify(error.message, true); }
      });
    } catch (error) { notify(error.message, true); }
  }

    const QUOTE_STATUSES = {
      received: 'Reçue', reviewing: 'Étude du plan', quoted: 'Devis envoyé', approved: 'Devis accepté',
      in_production: 'En fabrication', quality_check: 'Contrôle qualité', ready: 'Prête',
      shipped: 'Expédiée', completed: 'Terminée', cancelled: 'Annulée'
    };

    async function loadQuotes() {
      try {
        const quotes = await api('/api/admin/quotes');
        $('#quoteCount').textContent = String(quotes.length);
        $('#quotesEmpty').hidden = quotes.length > 0;
        $('#quotesRows').innerHTML = quotes.map(quote => {
          const parts = quote.payload.parts || [];
          const label = parts.map(part => escapeHtml(part.name)).join(', ');
          const files = (quote.payload.files || []).filter(file => file.reference).map(file => `<a class="admin-quote-file" href="/api/admin/uploads/${encodeURIComponent(file.reference)}/download" title="${escapeHtml(file.name)}">${escapeHtml(file.reference)}</a>`).join(' ');
          const options = Object.entries(QUOTE_STATUSES).map(([value, name]) => `<option value="${value}" ${quote.status === value ? 'selected' : ''}>${name}</option>`).join('');
          return `<tr>
            <td><strong class="upload-ref">${escapeHtml(quote.reference)}</strong></td>
            <td>${escapeHtml(quote.customer_name)}<small class="admin-subline">${escapeHtml(quote.customer_phone)}</small></td>
            <td class="upload-name">${label || '—'}</td>
            <td class="upload-name">${files || '—'}</td>
            <td>${quote.payload.estimate == null ? '—' : `${Number(quote.payload.estimate).toFixed(2)} MAD`}</td>
            <td>${escapeHtml(formatDate(quote.created_at))}</td>
            <td><select class="admin-status-select" data-quote-status="${escapeHtml(quote.reference)}">${options}</select></td>
            <td>${escapeHtml(formatDate(quote.updated_at))}</td>
          </tr>`;
        }).join('');
        $('#quotesRows').querySelectorAll('[data-quote-status]').forEach(select => select.onchange = async () => {
          select.disabled = true;
          try {
            await api(`/api/admin/quotes/${encodeURIComponent(select.dataset.quoteStatus)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: select.value }) });
            notify('Statut du devis mis à jour.');
            loadQuotes();
          } catch (error) { notify(error.message, true); select.disabled = false; }
        });
      } catch (error) { notify(error.message, true); }
    }

  if (/\.github\.io$/i.test(location.hostname) || new URLSearchParams(location.search).has('static')) {
    showLogin('Cette version du site est hébergée sur GitHub Pages (fichiers statiques) : l’administration, les fichiers clients et le suivi nécessitent le serveur Python (voir README → Render, ou start-server.bat en local).');
    $('#loginForm').querySelectorAll('input, button').forEach(element => element.disabled = true);
    return;
  }
  api('/api/admin/session').then(status => {
    if (status.authenticated) showDashboard();
    else showLogin(status.configured ? '' : 'Définissez ADMIN_PASSWORD et SESSION_SECRET dans l’environnement du serveur pour activer l’accès admin.');
  }).catch(error => showLogin(error.message));
})();
