/* Customer-facing reference lookup; detailed order/contact data stays private. */
(function () {
  const STATUS_KEYS = {
    received: 'd.trackReceived', reviewing: 'd.trackReviewing', quoted: 'd.trackQuoted', approved: 'd.trackApproved',
    in_production: 'd.trackProduction', quality_check: 'd.trackQuality', ready: 'd.trackReady',
    shipped: 'd.trackShipped', completed: 'd.trackCompleted', cancelled: 'd.trackCancelled'
  };
  let requestedReference = new URLSearchParams(location.search).get('ref') || '';

  App.init('tracking', render);

  function references() {
    try { return JSON.parse(localStorage.getItem('quoteReferences') || '[]'); } catch { return []; }
  }
  function render() {
    const root = document.getElementById('tracking');
    const items = references();
    root.innerHTML = `
      <div class="tracking-card">
        <form id="trackingForm" class="tracking-form">
          <label class="field"><span>${App.t('d.trackInput')}</span><input id="trackingRef" value="${App.esc(requestedReference)}" placeholder="DEV-YYMMDD-XXXXXXXXX" autocapitalize="characters" required></label>
          <button class="btn btn-primary" type="submit">${App.t('d.trackSearch')}</button>
        </form>
        <div class="tracking-result" id="trackingResult" aria-live="polite"></div>
      </div>
      ${items.length ? `<section class="recent-quotes"><h2>${App.t('d.trackSaved')}</h2><div>${items.map(item => `<button type="button" class="saved-quote-ref" data-track-ref="${App.esc(item.reference)}"><b>${App.esc(item.reference)}</b><small>${new Intl.DateTimeFormat(App.lang === 'ar' ? 'ar-MA' : App.lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'medium' }).format(new Date(item.createdAt))}</small></button>`).join('')}</div></section>` : ''}`;
    root.querySelector('#trackingForm').onsubmit = event => { event.preventDefault(); requestedReference = root.querySelector('#trackingRef').value.trim().toUpperCase(); lookup(root, requestedReference); };
    root.querySelectorAll('[data-track-ref]').forEach(button => button.onclick = () => { requestedReference = button.dataset.trackRef; root.querySelector('#trackingRef').value = requestedReference; lookup(root, requestedReference); });
    if (requestedReference) lookup(root, requestedReference);
  }

  async function lookup(root, reference) {
    const result = root.querySelector('#trackingResult');
    if (App.staticHost) { result.innerHTML = `<p class="tracking-error">${App.esc(App.t('d.trackStatic'))}</p>`; return; }
    result.innerHTML = `<p class="muted">${App.t('c.loading')}</p>`;
    try {
      const response = await fetch(`/api/quotes/${encodeURIComponent(reference)}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(App.t('d.trackNotFound'));
      const key = STATUS_KEYS[data.status] || 'd.trackReceived';
      const date = new Intl.DateTimeFormat(App.lang === 'ar' ? 'ar-MA' : App.lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.updated_at));
      result.innerHTML = `<div class="tracking-status"><span class="tracking-state-dot ${App.esc(data.status)}"></span><div><small>${App.t('d.trackStatus')}</small><h2>${App.t(key)}</h2></div></div><div class="tracking-meta"><span>${App.t('wa.ref')}</span><b>${App.esc(data.reference)}</b></div><div class="tracking-meta"><span>${App.t('d.trackUpdated')}</span><b>${App.esc(date)}</b></div>`;
    } catch (error) {
      result.innerHTML = `<p class="tracking-error">${App.esc(error.message || App.t('d.trackNotFound'))}</p>`;
    }
  }
})();
