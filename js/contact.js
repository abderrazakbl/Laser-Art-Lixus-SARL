/* Contact page */
(function () {
  let bound = false;

  App.init('contact', function () {
    const { site } = App;
    const t = App.t;
    const $ = id => document.getElementById(id);

    const items = [
      ['wa', t('c.whatsapp'), `<a class="ltr" href="${App.waLink()}" target="_blank" rel="noopener">${App.esc(site.phone)}</a>`],
      ['phone', t('c.phone'), `<a class="ltr" href="tel:${site.phone.replace(/\s/g, '')}">${App.esc(site.phone)}</a>`],
      ['mail', t('c.email'), `<a href="mailto:${App.esc(site.email)}">${App.esc(site.email)}</a>`],
      ['pin', t('c.address'), App.esc(App.L(site.address))],
      ['clock', t('c.hours'), App.esc(App.L(site.hours))]
    ];
    $('info').innerHTML = items.map(([ico, label, val]) => `
      <div class="card info-card"><div class="svc-icon">${App.icon(ico)}</div><div><small>${label}</small><b>${val}</b></div></div>`).join('');

    $('chatBtn').href = App.waLink();
    $('chatBtn').innerHTML = `${App.icon('wa')} ${t('ct.chat')}`;
    $('callBtn').href = 'tel:' + site.phone.replace(/\s/g, '');
    $('callBtn').innerHTML = `${App.icon('phone')} ${t('ct.call')}`;
    $('sendBtn').innerHTML = `${App.icon('wa')} ${t('ct.send')}`;

    if (!$('map').firstChild && site.mapEmbed) {
      $('map').innerHTML = `<iframe src="${App.esc(site.mapEmbed)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Map"></iframe>`;
    }

    if (!bound) {
      bound = true;
      const form = $('contactForm');
      const saved = App.savedCustomer();
      ['name', 'phone', 'city'].forEach(k => { if (saved[k]) form.elements[k].value = saved[k]; });
      form.addEventListener('submit', e => {
        e.preventDefault();
        if (!App.validate(form)) return;
        const d = Object.fromEntries(new FormData(form).entries());
        localStorage.setItem('customer', JSON.stringify(Object.assign(App.savedCustomer(), { name: d.name, phone: d.phone, city: d.city })));
        const msg = [
          `✉️ *${App.t('wa.message')}*`,
          `*${App.t('ct.subject')}:* ${App.t(d.subject)}`,
          '',
          d.message,
          '',
          `👤 ${d.name}`,
          `📞 ${d.phone}`,
          d.city ? `📍 ${d.city}` : null
        ].filter(x => x !== null).join('\n');
        App.openWhatsApp(msg);
      });
    }
  });
})();
