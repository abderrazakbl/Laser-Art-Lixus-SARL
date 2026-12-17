/* Home page */
App.init('home', function () {
  const { site, catalog } = App;
  const $ = id => document.getElementById(id);

  // stats
  $('stats').innerHTML = site.stats.map(s => `<div class="stat"><b>${App.esc(s.value)}</b><span>${App.esc(App.L(s.label))}</span></div>`).join('');

  // cheapest "from" price for hero card
  const minPrice = Math.min(...catalog.products.map(App.fromPrice));
  $('heroFrom').textContent = App.money(minPrice);

  // services
  $('services').innerHTML = catalog.services.map(s => `
    <a href="devis.html?service=${s.id}" class="card service-card reveal">
      <div class="svc-icon">${App.icon(s.icon)}</div>
      <h3>${App.esc(App.L(s.name))}</h3>
      <p>${App.esc(App.L(s.desc))}</p>
    </a>`).join('');

  // featured products
  const cats = Object.fromEntries(catalog.categories.map(c => [c.id, c]));
  const featured = catalog.products.filter(p => p.featured).slice(0, 4);
  $('featured').innerHTML = featured.map(p => App.productCard(p, cats)).join('');
  $('arrowIco').innerHTML = App.icon('arrow');

  // reviews: two rows scrolling in opposite directions; content duplicated for a seamless loop
  const reviews = site.reviews;
  const avg = reviews.reduce((a, r) => a + r.rating, 0) / reviews.length;
  $('ratingSummary').innerHTML = `<b>${avg.toFixed(1)}</b><div><div class="stars">${stars(Math.round(avg))}</div><small class="muted">${reviews.length} ${App.t('home.reviewsSub')}</small></div>`;
  const half = Math.ceil(reviews.length / 2);
  const rows = [reviews.slice(0, half), reviews.slice(half)].filter(r => r.length);
  $('reviews').innerHTML = rows.map((row, i) => {
    // repeat so one half of the track is always wider than the screen
    let items = row;
    while (items.length < 6) items = items.concat(row);
    const html = items.map(reviewCard).join('');
    return `<div class="marquee-row ${i % 2 ? 'reverse' : ''}" style="--dur:${items.length * 8}s">${html}${html}</div>`;
  }).join('');

  // materials
  $('materials').innerHTML = catalog.materials.map(m => `<span class="mat-pill"><i style="background:${m.color}"></i>${App.esc(App.L(m.name))}</span>`).join('');

  // CTA whatsapp
  const wa = $('ctaWa');
  wa.href = App.waLink();
  wa.target = '_blank';
  wa.rel = 'noopener';
  wa.innerHTML = `${App.icon('wa')} ${App.t('ct.chat')}`;

  function stars(n) {
    return Array.from({ length: 5 }, (_, i) => `<span class="${i < n ? '' : 'off'}">${App.icon('star')}</span>`).join('');
  }
  function reviewCard(r) {
    const initials = r.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
    return `<article class="review">
      <div class="stars">${stars(r.rating)}</div>
      <p dir="auto">“${App.esc(r.text)}”</p>
      <div class="who"><div class="avatar">${App.esc(initials)}</div><div><b>${App.esc(r.name)}</b><span>${App.esc(r.city)}</span></div></div>
    </article>`;
  }
});
