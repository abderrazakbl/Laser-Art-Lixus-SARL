/* Catalogue page: search, category filter, sort — all from data/products.json */
(function () {
  const params = new URLSearchParams(location.search);
  const state = { cat: params.get('cat') || 'all', q: '', sort: 'default' };
  let bound = false;

  App.init('catalogue', function () {
    const { catalog } = App;
    const $ = id => document.getElementById(id);
    const cats = Object.fromEntries(catalog.categories.map(c => [c.id, c]));

    $('searchIco').innerHTML = App.icon('search');
    $('sort').value = state.sort;

    if (!bound) {
      bound = true;
      $('q').addEventListener('input', e => { state.q = e.target.value; draw(); });
      $('sort').addEventListener('change', e => { state.sort = e.target.value; draw(); });
      $('cats').addEventListener('click', e => {
        const b = e.target.closest('[data-cat]');
        if (!b) return;
        state.cat = b.dataset.cat;
        const u = new URL(location.href);
        state.cat === 'all' ? u.searchParams.delete('cat') : u.searchParams.set('cat', state.cat);
        history.replaceState(null, '', u);
        draw();
      });
    }

    draw();

    function draw() {
      $('cats').innerHTML = [{ id: 'all', name: App.t('cat.all') }, ...catalog.categories]
        .map(c => `<button class="chip ${state.cat === c.id ? 'active' : ''}" data-cat="${c.id}">${App.esc(App.L(c.name))}</button>`).join('');

      const q = state.q.trim().toLowerCase();
      let list = catalog.products.filter(p =>
        (state.cat === 'all' || p.category === state.cat) &&
        (!q || [p.name, p.short, p.desc].some(o => Object.values(o || {}).some(v => String(v).toLowerCase().includes(q))))
      );
      if (state.sort === 'asc') list.sort((a, b) => App.fromPrice(a) - App.fromPrice(b));
      if (state.sort === 'desc') list.sort((a, b) => App.fromPrice(b) - App.fromPrice(a));
      if (state.sort === 'name') list.sort((a, b) => App.L(a.name).localeCompare(App.L(b.name), App.lang));

      $('count').textContent = App.t('cat.count', { n: list.length });
      $('grid').innerHTML = list.length
        ? list.map(p => App.productCard(p, cats)).join('')
        : `<div class="empty" style="grid-column:1/-1">${App.t('cat.empty')}</div>`;
      App.reveal();
    }
  });
})();
