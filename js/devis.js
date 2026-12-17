/* Quote wizard: service → drawing → configuration → contact → summary → WhatsApp */
(function () {
  const STEPS = ['d.s1', 'd.s2', 'd.s3', 'd.s4', 'd.s5'];
  let step = 0;
  let S = null; // wizard state
  let cadSelected = 0;

  App.init('devis', render);

  function initState() {
    const pre = new URLSearchParams(location.search).get('service');
    const svc = App.catalog.services.find(s => s.id === pre);
    S = {
      service: svc ? svc.id : null,
      plan: null,           // 'yes' | 'no'
      files: [],            // [{name,size}]
      cadFiles: [],         // browser-local CAD file handles for the 3D preview
      sketch: { width: 200, height: 150, holeDiameter: 12, outline: null, holes: [], bendLines: [], bendAngle: 90, tool: 'hole', savedReference: null, dirty: false },
      cart: [],
      currentPartAdded: false,
      partLabel: '',
      analysis: null,
      analysisConfirmed: false,
      estimateConfirmed: { w: false, h: false, holes: false, perimeter: false, bends: false, threads: true },
      estimateAuto: { w: false, h: false, holes: false, perimeter: false, bends: false, threads: false },
      description: '',
      material: 'acier', thickness: 3, w: 200, h: 150, qty: 1,
      holes: 0, perimeter: '', bends: 0, threads: 0,
      finish: 'none', color: null, deburr: false,
      deadline: '', company: '',
      customer: App.savedCustomer(),
      turnaround: 'standard'
    };
  }

  const service = () => App.catalog.services.find(s => s.id === S.service);
  const canEstimate = () => service() && service().estimate;
  const priceCfg = () => ({
    material: S.material, thickness: S.thickness, w: S.w, h: S.h, qty: S.qty,
    perimeter: S.perimeter !== '' && Number(S.perimeter) > 0 ? Number(S.perimeter) : null,
    complexity: 1, holes: S.holes, bends: S.bends, threads: S.threads, finish: S.finish, deburr: S.deburr
  });

  /* ---------------- render ---------------- */
  function render() {
    if (!S) initState();
    const t = App.t;
    const root = document.getElementById('wizard');
    root.innerHTML = `
      <div class="stepper">${STEPS.map((k, i) => `<div class="st ${i < step ? 'done' : ''} ${i === step ? 'active' : ''}"><span class="num">${i < step ? '✓' : i + 1}</span><span class="lbl">${t(k)}</span></div>`).join('')}</div>
      <div class="wizard-layout">
        <div>
          <div class="wz-page ${step === 0 ? 'active' : ''}">${pageService()}</div>
          <div class="wz-page ${step === 1 ? 'active' : ''}">${pagePlan()}</div>
          <div class="wz-page ${step === 2 ? 'active' : ''}">${pageConfig()}</div>
          <div class="wz-page ${step === 3 ? 'active' : ''}">${pageContact()}</div>
          <div class="wz-page ${step === 4 ? 'active' : ''}">${pageSummary()}</div>
          <div class="wz-nav">
            <button class="btn btn-ghost" id="prev" ${step === 0 ? 'style="visibility:hidden"' : ''}>${t('c.back')}</button>
            ${step < 4
              ? `<button class="btn btn-primary" id="next">${t('c.next')} <span class="ico-arrow" style="display:inline-flex">${App.icon('arrow')}</span></button>`
              : `<button class="btn btn-wa" id="send">${App.icon('wa')} ${t('d.send')}</button>`}
          </div>
        </div>
        <aside class="panel panel-sticky" id="side"></aside>
      </div>`;
    bind(root);
    renderCadPreview(root);
    renderSketchBuilder(root);
    renderCart(root);
    renderSide();
  }

  function pageService() {
    return `<h2>${App.t('d.s1t')}</h2><p class="muted"></p>
      <div class="choice-grid" id="svcGrid">
        ${App.catalog.services.map(s => `
          <button type="button" class="choice ${S.service === s.id ? 'selected' : ''}" data-svc="${s.id}">
            <span class="svc-icon">${App.icon(s.icon)}</span><b>${App.esc(App.L(s.name))}</b><small>${App.esc(App.L(s.desc))}</small>
          </button>`).join('')}
      </div>`;
  }

  function pagePlan() {
    const t = App.t;
    const cadUi = App.lang === 'en'
      ? { title: 'Manufacturing model', local: 'LOCAL', help: 'Drag to rotate · scroll to zoom' }
      : App.lang === 'ar'
        ? { title: 'نموذج التصنيع', local: 'محلي', help: 'اسحب للتدوير · مرر للتكبير' }
        : { title: 'Modèle de fabrication', local: 'LOCAL', help: 'Glisser pour tourner · molette pour zoomer' };
    return `<h2>${t('d.s2t')}</h2><p class="muted">${t('d.s2s')}</p>
      <div class="choice-grid choice-2">
        <button type="button" class="choice ${S.plan === 'yes' ? 'selected' : ''}" data-plan="yes"><span class="svc-icon">${App.icon('file')}</span><b>${t('d.withPlan')}</b><small>${t('d.withPlanSub')}</small></button>
        <button type="button" class="choice ${S.plan === 'no' ? 'selected' : ''}" data-plan="no"><span class="svc-icon">${App.icon('pencil')}</span><b>${t('d.noPlan')}</b><small>${t('d.noPlanSub')}</small></button>
      </div>
      <div ${S.plan === 'yes' ? '' : 'hidden'} style="margin-top:20px">
        <label class="drop-zone" id="drop">
          ${App.icon('upload')}<b>${t('d.drop')}</b><span class="muted">${t('d.dropOr')} <u>${t('d.browse')}</u></span>
          <input type="file" id="fileInput" multiple hidden accept=".dxf,.dwg,.step,.stp,.iges,.igs,.pdf,.svg,.ai,.eps,.png,.jpg,.jpeg">
        </label>
        <div class="file-list">${S.files.map((f, i) => `<div class="file-item">${App.icon('file')}<span class="name">${App.esc(f.name)}${f.reference ? `<small class="file-reference">${t('d.fileRef')} ${App.esc(f.reference)}</small>` : ''}</span><small>${formatFileSize(f.size)}</small><button type="button" data-rm="${i}" aria-label="remove">${App.icon('x')}</button></div>`).join('')}</div>
        <div class="note" style="margin-top:14px">${App.icon('wa')}<span>${t('d.filesNote')}</span></div>
        ${S.files.length && !cadFiles().length ? `<div class="note analysis-manual-note" style="margin-top:10px">${App.icon('pencil')}<span>${t('d.analysisManual')}</span></div>` : ''}
          ${S.plan === 'yes' && cadFiles().length ? `<section class="cad-card" aria-label="3D CAD preview">
            <div class="cad-head"><div><span class="cad-kicker">CAD / VIEWER</span><h3>${cadUi.title}</h3></div><span class="cad-live"><i></i> ${cadUi.local}</span></div>
            ${cadFiles().length > 1 ? `<div class="cad-tabs">${cadFiles().map((f, i) => `<button type="button" class="cad-tab ${i === cadSelected ? 'active' : ''}" data-cad-index="${i}">${App.esc(f.name)}</button>`).join('')}</div>` : ''}
            <div class="cad-viewport" id="cadViewport"></div>
            <div class="cad-foot"><span class="cad-status" id="cadStatus">—</span><span class="cad-help">${cadUi.help}</span></div>
            <div class="cad-auto-result" id="cadAutoSummary" role="status">${t('d.analysisWaiting')}</div>
          </section>` : ''}
      </div>
          ${S.plan === 'no' && S.files.length ? `<div class="file-list sketch-file-list">${S.files.map(file => `<div class="file-item">${App.icon('file')}<span class="name">${App.esc(file.name)}${file.reference ? `<small class="file-reference">${t('d.fileRef')} ${App.esc(file.reference)}</small>` : ''}</span><small>${formatFileSize(file.size)}</small></div>`).join('')}</div>` : ''}
      <label class="field" style="margin-top:20px" ${S.plan ? '' : 'hidden'}><span>${t('d.description')}${S.plan === 'no' && !S.sketch.savedReference ? ' *' : ''}</span>
          <textarea id="desc" rows="4" placeholder="${t('d.descriptionPh')}">${App.esc(S.description)}</textarea></label>
      ${S.plan === 'no' ? `<div id="sketchEditorMount" style="margin-top:18px"></div>
        ${S.sketch.savedReference ? `<section class="cad-card sketch-3d-card"><div class="cad-head"><div><span class="cad-kicker">CAD / VIEWER</span><h3>${cadUi.title}</h3></div><span class="cad-live"><i></i> LOCAL</span></div><div class="cad-viewport" id="cadViewport"></div><div class="cad-foot"><span class="cad-status" id="cadStatus">—</span><span class="cad-help">${cadUi.help}</span></div><div class="cad-auto-result" id="cadAutoSummary" role="status">${t('d.analysisWaiting')}</div></section>` : ''}` : ''}`;
  }

  function pageConfig() {
    const t = App.t;
    const mats = App.catalog.materials;
    const fin = App.finish(S.finish);
    const needsBends = S.service === 'pliage';
    const dfmWarnings = getDfmWarnings();
    return `<h2>${t('d.s3t')}</h2><p class="muted">${App.esc(App.L(service()?.name))}</p>
      ${canEstimate() ? '' : `<div class="note" style="margin-bottom:18px">${App.icon('clock')}<span>${t('d.noEstimate')}</span></div>`}
      <div class="note estimate-instructions" style="margin-bottom:18px">${App.icon('check')}<span>${t('d.analysisConfirm')}</span></div>
      ${S.analysis ? `<div class="note cad-analysis-note" style="margin-bottom:18px">${App.icon('file')}<span>${analysisSummaryText()}</span></div>` : ''}
      ${S.analysis && Object.values(S.estimateAuto).some(Boolean) ? `<label class="analysis-confirm"><input id="confirmAnalysis" type="checkbox" ${S.analysisConfirmed ? 'checked' : ''}><span>${t('d.analysisConfirmAuto')}</span></label>` : ''}
      ${S.analysis?.circleDiameters ? `<section class="dfm-panel ${dfmWarnings.length ? 'has-warnings' : 'clear'}"><div class="dfm-title">${App.icon(dfmWarnings.length ? 'clock' : 'check')}<b>${t('d.dfmTitle')}</b></div>${dfmWarnings.length ? `<ul>${dfmWarnings.map(warning => `<li>${App.esc(warning)}</li>`).join('')}</ul>` : `<p>${t('d.dfmClear')}</p>`}<small>${t('d.dfmDisclaimer')}</small></section>` : ''}
      <label class="field part-name-field"><span>${t('d.partLabel')}</span><input id="partLabel" value="${App.esc(S.partLabel)}" placeholder="${t('d.partLabelPh')}"></label>
      <div class="panel">
        <div class="panel-section"><div class="panel-title">${t('c.material')}</div>
          <div class="mat-grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">${mats.map(m => `<button type="button" class="mat-opt ${S.material === m.id ? 'selected' : ''}" data-mat="${m.id}"><i style="background:${m.color}"></i><span>${App.esc(App.L(m.name))}</span></button>`).join('')}</div></div>
        <div class="panel-section"><div class="panel-title">${t('c.thickness')}</div>
          <div class="thick-chips">${App.material(S.material).thicknesses.map(x => `<button type="button" class="thick-chip ${x === S.thickness ? 'selected' : ''}" data-t="${x}">${App.num(x)} mm</button>`).join('')}</div></div>
        <div class="panel-section"><div class="panel-title">${t('c.dims')}</div>
          <div class="form-grid">
            <label class="field estimate-field ${S.estimateConfirmed.w ? 'is-ready' : 'needs-input'}" data-est-field="w"><span>${t('c.width')} <small class="estimate-state">${t(S.estimateConfirmed.w ? (S.estimateAuto.w ? 'd.analysisAuto' : 'd.analysisManualValue') : 'd.analysisRequired')}</small></span><div class="input-unit"><input type="number" min="1" data-k="w" value="${S.w}"><em>mm</em></div></label>
            <label class="field estimate-field ${S.estimateConfirmed.h ? 'is-ready' : 'needs-input'}" data-est-field="h"><span>${t('c.height')} <small class="estimate-state">${t(S.estimateConfirmed.h ? (S.estimateAuto.h ? 'd.analysisAuto' : 'd.analysisManualValue') : 'd.analysisRequired')}</small></span><div class="input-unit"><input type="number" min="1" data-k="h" value="${S.h}"><em>mm</em></div></label>
            <label class="field"><span>${t('c.qty')}</span><div class="input-unit"><input type="number" min="1" data-k="qty" value="${S.qty}"><em>×</em></div></label>
            <label class="field estimate-field ${S.estimateConfirmed.holes ? 'is-ready' : 'needs-input'}" data-est-field="holes"><span>${t('d.holes')} <small class="estimate-state">${t(S.estimateConfirmed.holes ? (S.estimateAuto.holes ? 'd.analysisAuto' : 'd.analysisManualValue') : 'd.analysisRequired')}</small></span><div class="input-unit"><input type="number" min="0" step="1" data-k="holes" value="${S.holes}"><em>#</em></div></label>
            <label class="field full estimate-field ${S.estimateConfirmed.perimeter ? 'is-ready' : 'needs-input'}" data-est-field="perimeter"><span>${t('d.perimeter')} <small class="estimate-state">${t(S.estimateConfirmed.perimeter ? (S.estimateAuto.perimeter ? 'd.analysisAuto' : 'd.analysisManualValue') : 'd.analysisRequired')}</small></span><div class="input-unit"><input type="number" min="0" step="0.1" data-k="perimeter" value="${S.perimeter}" placeholder="${2 * (S.w + S.h)}"><em>mm</em></div></label>
          </div></div>
        <div class="panel-section"><div class="panel-title">${t('p.options')}</div>
          <div class="form-grid">
            ${estimateField('bends', t('p.bends'), `<input type="number" min="${needsBends ? 1 : 0}" step="1" data-k="bends" value="${S.bends}">`, needsBends)}
            ${estimateField('threads', t('p.threads'), `<input type="number" min="0" step="1" data-k="threads" value="${S.threads}">`, false)}
            <label class="field full"><span>${t('p.finish')}</span><select id="finish">${App.catalog.finishes.map(f => `<option value="${f.id}" ${S.finish === f.id ? 'selected' : ''}>${App.esc(App.L(f.name))}</option>`).join('')}</select></label>
          </div>
          ${fin.colors ? `<div class="swatches">${App.catalog.colors.map(c => `<button type="button" class="swatch ${c.id === S.color ? 'selected' : ''}" data-color="${c.id}" title="${App.esc(App.L(c.name))}" style="background:${c.hex}"></button>`).join('')}</div>
            <div class="swatch-name">${t('p.color')} : <b>${App.esc(App.L(App.color(S.color)?.name))}</b></div>` : ''}
          <div class="opt ${S.deburr ? 'on' : ''}" style="margin-top:14px"><label>${App.icon('check')} ${t('p.deburr')} <input type="checkbox" class="switch" id="deburr" ${S.deburr ? 'checked' : ''}></label></div>
        </div>
        <div class="panel-section"><div class="panel-title">${t('d.deliveryPreference')}</div>
          <label class="field"><select id="turnaround"><option value="standard" ${S.turnaround === 'standard' ? 'selected' : ''}>${t('d.deliveryStandard')}</option><option value="rush" ${S.turnaround === 'rush' ? 'selected' : ''}>${t('d.deliveryRush')}</option></select></label>
          <p class="fineprint">${t('d.deliveryCaveat')}</p>
        </div>
      </div>
      <div class="quote-tools">
        <button class="btn btn-primary" type="button" id="addCartItem">${t('d.cartAdd')}</button>
        <div id="quoteCart"></div>
        ${materialGuide(mats)}
        ${savedDesigns()}
      </div>`;
  }

  // Field whose value can come from the CAD analysis; optional fields only show a badge when auto-detected.
  function estimateState(key, required) {
    const confirmed = S.estimateConfirmed[key], auto = S.estimateAuto[key];
    return {
      cls: auto || (required && confirmed) ? 'is-ready' : required ? 'needs-input' : '',
      label: auto ? App.t('d.analysisAuto') : required ? App.t(confirmed ? 'd.analysisManualValue' : 'd.analysisRequired') : ''
    };
  }

  function estimateField(key, label, input, required) {
    const state = estimateState(key, required);
    return `<label class="field estimate-field ${state.cls}" data-est-field="${key}" data-required="${required}"><span>${label} <small class="estimate-state">${state.label}</small></span>${input}</label>`;
  }

  function materialGuide(materials) {
    const text = {
      acier: { fr: 'Économique et robuste pour pièces structurelles. Une protection peinture est conseillée en extérieur.', en: 'Cost-effective and strong for structural parts. Add a protective finish for outdoor use.', ar: 'اقتصادي وقوي للقطع الهيكلية. يوصى بطلاء واقٍ للاستعمال الخارجي.' },
      galva: { fr: 'Acier protégé contre la corrosion pour enveloppes, supports et usage extérieur courant.', en: 'Corrosion-protected steel for enclosures, brackets and general outdoor use.', ar: 'فولاذ محمي من التآكل للأغطية والدعامات والاستعمال الخارجي المعتاد.' },
      inox304: { fr: 'Bon choix pour humidité et applications alimentaires usuelles; la soudure ou les produits chlorés demandent vérification.', en: 'Good for moisture and common food-contact applications; check welding and chloride exposure.', ar: 'مناسب للرطوبة والتطبيقات الغذائية المعتادة؛ يجب التحقق من اللحام والتعرض للكلور.' },
      inox316: { fr: 'Résistance renforcée aux environnements salins et chlorés. Plus coûteux que l’inox 304.', en: 'Improved resistance in marine and chloride environments. Costs more than 304 stainless.', ar: 'مقاومة أفضل للبيئات البحرية والكلور. تكلفته أعلى من إينوكس 304.' },
      alu: { fr: 'Léger et résistant à la corrosion. Les plis et le choix d’alliage doivent être validés.', en: 'Lightweight and corrosion resistant. Validate alloy and bend requirements.', ar: 'خفيف ومقاوم للتآكل. يجب تأكيد السبيكة ومتطلبات الثني.' },
      corten: { fr: 'Acier patinable pour décoration extérieure; la patine et l’écoulement de rouille doivent être anticipés.', en: 'Weathering steel for outdoor décor; consider patina and rust runoff.', ar: 'فولاذ مقاوم للعوامل الجوية للديكور الخارجي؛ راعِ تكون الطبقة الصدئة.' },
      laiton: { fr: 'Aspect décoratif et bonne usinabilité, mais coût matière élevé.', en: 'Decorative appearance and good machinability, but higher material cost.', ar: 'مظهر زخرفي وقابلية تشغيل جيدة، لكن تكلفة المادة مرتفعة.' },
      cuivre: { fr: 'Conducteur et décoratif; matière coûteuse, à confirmer selon finition et usage.', en: 'Conductive and decorative; confirm cost, finish and application.', ar: 'موصل وزخرفي؛ تحقق من السعر والتشطيب والاستخدام.' }
    };
    return `<details class="material-guide"><summary>${App.icon('file')} ${App.t('d.materialGuide')}</summary><div class="material-guide-grid">${materials.map(item => `<article><i style="background:${item.color}"></i><b>${App.esc(App.L(item.name))}</b><p>${App.esc(text[item.id]?.[App.lang] || text.acier[App.lang])}</p></article>`).join('')}</div></details>`;
  }

  function savedDesigns() {
    let designs = [];
    try { designs = JSON.parse(localStorage.getItem('savedDesigns') || '[]'); } catch { designs = []; }
    return `<details class="saved-designs"><summary>${App.t('d.savedTitle')}</summary>
      <div class="saved-design-form"><label class="field"><span>${App.t('d.savedName')}</span><input id="savedDesignName" placeholder="${App.t('d.savedNamePh')}"></label><button class="btn btn-ghost btn-sm" type="button" id="saveDesign">${App.t('d.savedSave')}</button></div>
      ${designs.length ? `<div class="saved-design-list">${designs.map((design, index) => `<div><span>${App.esc(design.name)}</span><button type="button" class="btn btn-ghost btn-sm" data-load-design="${index}">${App.t('d.savedLoad')}</button></div>`).join('')}</div>` : `<p class="muted saved-empty">${App.t('d.savedNone')}</p>`}
    </details>`;
  }

  function currentPart() {
    return {
      name: S.partLabel.trim() || App.t('d.partLabel'),
      cfg: { material: S.material, thickness: S.thickness, w: S.w, h: S.h, qty: S.qty, perimeter: Number(S.perimeter), complexity: 1,
        holes: S.holes, bends: S.bends, threads: S.threads, finish: S.finish, color: S.color, deburr: S.deburr },
      sketch: JSON.parse(JSON.stringify(S.sketch))
    };
  }

  function renderCart(root = document.getElementById('wizard')) {
    if (!root) return;
    const box = root.querySelector('#quoteCart');
    if (!box) return;
    const t = App.t;
    const rows = S.cart.map((item, index) => {
      const price = canEstimate() ? App.money(App.computePrice(item.cfg).total) : App.t('d.noEstimate');
      return `<div class="quote-cart-row"><div><b>${App.esc(item.name)}</b><small>${App.esc(App.L(App.material(item.cfg.material).name))} · ${item.cfg.w} × ${item.cfg.h} mm · ${item.cfg.qty} ×</small></div><strong>${price}</strong><button class="btn btn-ghost btn-sm" data-remove-cart="${index}" type="button">${t('d.cartRemove')}</button></div>`;
    });
    const total = S.cart.reduce((sum, item) => sum + App.computePrice(item.cfg).total, 0);
    box.innerHTML = `<section class="quote-cart"><div class="quote-cart-head"><h3>${t('d.cartTitle')}</h3><span>${t('d.cartCount', { count: S.cart.length })}</span></div>${rows.length ? `${rows.join('')}${canEstimate() ? `<div class="quote-cart-total"><span>${App.t('p.total')}</span><b>${App.money(total)}</b></div>` : ''}` : `<p class="muted">${t('d.cartEmpty')}</p>`}</section>`;
    box.querySelectorAll('[data-remove-cart]').forEach(button => button.onclick = () => { S.cart.splice(Number(button.dataset.removeCart), 1); renderCart(root); renderSide(); });
  }

  function renderComparisons() {
    const t = App.t;
    const materialRows = App.catalog.materials.filter(material => material.thicknesses.includes(Number(S.thickness))).slice(0, 5).map(material => {
      const price = App.computePrice(Object.assign({}, priceCfg(), { material: material.id }));
      return `<tr><td>${App.esc(App.L(material.name))}</td><td>${App.money(price.total)}</td><td>${App.money(price.unit)}</td></tr>`;
    }).join('');
    const quantities = [...new Set([Number(S.qty) || 1, Math.max(10, Number(S.qty) || 1), Math.max(50, Number(S.qty) || 1)])];
    const quantityRows = quantities.map(qty => {
      const price = App.computePrice(Object.assign({}, priceCfg(), { qty }));
      return `<tr><td>${qty}</td><td>${App.money(price.total)}</td><td>${App.money(price.unit)}</td></tr>`;
    }).join('');
    return `<details class="quote-comparisons"><summary>${t('d.compareTitle')}</summary><div class="comparison-grid"><div><h4>${t('d.compareMaterials')}</h4><table><thead><tr><th>${t('c.material')}</th><th>${t('d.compareUnit')}</th><th>${t('d.comparePerPart')}</th></tr></thead><tbody>${materialRows}</tbody></table></div><div><h4>${t('d.compareQty')}</h4><table><thead><tr><th>${t('c.qty')}</th><th>${t('d.compareUnit')}</th><th>${t('d.comparePerPart')}</th></tr></thead><tbody>${quantityRows}</tbody></table></div></div></details>`;
  }

  function loadSavedDesign(index, root) {
    let designs = [];
    try { designs = JSON.parse(localStorage.getItem('savedDesigns') || '[]'); } catch { return; }
    const cfg = designs[index]?.cfg;
    if (!cfg) return;
    Object.assign(S, cfg);
    if (designs[index].sketch) S.sketch = designs[index].sketch;
    for (const key of ['w', 'h', 'holes', 'perimeter', 'bends']) { S.estimateConfirmed[key] = true; S.estimateAuto[key] = false; }
    render();
    document.getElementById('wizard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cadFiles() {
    return S.cadFiles.filter(file => /\.(dxf|step|stp)$/i.test(file.name));
  }

  function formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function renderCadPreview(root) {
    if (step !== 1) { window.CadPreview?.dispose(); return; }
    const files = cadFiles();
    if (!files.length || !window.CadPreview) return;
    cadSelected = Math.min(cadSelected, files.length - 1);
    root.querySelectorAll('[data-cad-index]').forEach(button => {
      button.onclick = () => { cadSelected = Number(button.dataset.cadIndex); render(); };
    });
    const viewport = root.querySelector('#cadViewport');
    const status = root.querySelector('#cadStatus');
    const file = files[cadSelected];
    if (viewport && status) window.CadPreview.render(file, viewport, status, App.lang, analysis => applyCadAnalysis(root, file, analysis));
  }

  function renderSketchBuilder(root) {
    if (step !== 1 || S.plan !== 'no' || !window.SketchBuilder) return;
    const mount = root.querySelector('#sketchEditorMount');
    if (!mount) return;
    S.sketch.width = S.w;
    S.sketch.height = S.h;
    window.SketchBuilder.mount(mount, S.sketch, {
      onChange: updateSketchMeasurements,
      onReference: uploadReferenceFile,
      onSave: saveSketchFile
    }, App.lang);
  }

  function updateSketchMeasurements(sketch, m) {
    S.sketch = sketch;
    S.sketch.complete = m.width > 0 && m.height > 0 && m.perimeter > 0;
    S.w = m.width; S.h = m.height; S.holes = m.holes; S.perimeter = m.perimeter; S.bends = m.bends;
    S.estimateConfirmed.w = S.estimateConfirmed.h = S.estimateConfirmed.holes = S.estimateConfirmed.perimeter = S.sketch.complete;
    S.estimateAuto.w = S.estimateAuto.h = S.estimateAuto.holes = S.estimateAuto.perimeter = false;
    S.estimateConfirmed.bends = S.service !== 'pliage' || m.bends > 0;
    S.estimateAuto.bends = false;
    const root = document.getElementById('wizard');
    for (const key of ['w', 'h', 'holes', 'perimeter', 'bends']) {
      const input = root.querySelector(`[data-k="${key}"]`);
      if (input) input.value = S[key];
      updateEstimateField(root, key);
    }
    if (S.sketch.savedReference) S.sketch.dirty = true;
  }

  function uploadReferenceFile(file) {
    if (addFiles([file]).length) render();
    return null;
  }

  async function saveSketchFile(file) {
    updateSketchMeasurements(S.sketch, {
      width: Number(S.sketch.width), height: Number(S.sketch.height), holes: S.sketch.holes.length,
      perimeter: sketchPerimeter(S.sketch), bends: (S.sketch.bendLines || []).length
    });
    S.files = S.files.filter(item => !item.generatedSketch);
    S.cadFiles = S.cadFiles.filter(item => !item.generatedSketch);
    if (!addFiles([file]).length) return null;
    const fileRecord = S.files.find(item => item.name === file.name);
    fileRecord.generatedSketch = true;
    file.generatedSketch = true;
    const result = { reference: file.name, name: file.name };
    // The DXF stays in the browser; it is uploaded with the other files when the quote is sent.
    S.sketch.savedReference = result.reference;
    S.sketch.savedName = result.name;
    S.sketch.dirty = false;
    S.sketch.savedMetrics = { w: S.w, h: S.h, holes: S.holes, perimeter: S.perimeter };
    if (!S.description.trim()) S.description = App.t('d.sketchDescription');
    render();
    return result;
  }

  // A sketch the client drew (or a previously attached DXF that was edited since) must be (re)attached before continuing.
  function sketchHasUnsavedChanges() {
    const sketch = S.sketch;
    if (sketch.savedReference) return false;
    const drawn = (sketch.outline?.length >= 3) || sketch.holes?.length || sketch.bendLines?.length;
    return Boolean(drawn || sketch.savedName);
  }

  function sketchPerimeter(sketch) {
    const w = Number(sketch.width) || 0, h = Number(sketch.height) || 0;
    const outer = sketch.outline?.length >= 3
      ? sketch.outline.reduce((sum, point, index, points) => {
        const next = points[(index + 1) % points.length];
        return sum + Math.hypot((next.x - point.x) * w, (next.y - point.y) * h);
      }, 0)
      : 2 * (w + h);
    return Number((outer + (sketch.holes || []).reduce((sum, hole) => sum + Math.PI * (Number(hole.diameter) || sketch.holeDiameter), 0)).toFixed(1));
  }

  const MAX_FILE_BYTES = 50 * 1024 * 1024, MAX_BATCH_BYTES = 100 * 1024 * 1024, MAX_FILES = 10;

  // Files stay in the browser while the client fills in the quote (the CAD preview is local);
  // they are uploaded to the workshop only when the quote is sent.
  function addFiles(list) {
    const fresh = Array.from(list).filter(file => !S.files.some(item => item.name === file.name));
    if (!fresh.length) return [];
    if (S.files.length + fresh.length > MAX_FILES) { toast(App.t('d.uploadTooMany', { count: MAX_FILES })); return []; }
    const tooBig = fresh.find(file => file.size > MAX_FILE_BYTES);
    if (tooBig) { toast(App.t('d.uploadTooBig', { name: tooBig.name })); return []; }
    const total = S.files.reduce((sum, item) => sum + item.size, 0) + fresh.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_BATCH_BYTES) { toast(App.t('d.uploadTooBig', { name: fresh[fresh.length - 1].name })); return []; }
    fresh.forEach(file => {
      S.files.push({ name: file.name, size: file.size, file, reference: null });
      S.cadFiles.push(file);
    });
    return fresh;
  }

  async function uploadPendingFiles() {
    const pending = S.files.filter(item => !item.reference && item.file);
    if (!pending.length) return true;
    const formData = new FormData();
    pending.forEach(item => formData.append('files', item.file, item.name));
    try {
      const response = await fetch('/api/uploads', { method: 'POST', body: formData });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(result.files)) throw new Error(typeof result.detail === 'string' ? result.detail : App.t('d.uploadError'));
      result.files.forEach((stored, index) => {
        const item = pending[index];
        if (!item) return;
        item.reference = stored.reference;
        item.expiresAt = stored.expiresAt;
      });
      return true;
    } catch (error) {
      console.warn('File upload failed', error);
      return false;
    }
  }

  function applyCadAnalysis(root, file, analysis) {
    if (step !== 1 || !root.isConnected || !S.cadFiles.some(item => item.name === file.name)) return;
    for (const key of Object.keys(S.estimateAuto)) {
      if (S.estimateAuto[key]) S.estimateConfirmed[key] = false;
      S.estimateAuto[key] = false;
    }
    S.analysis = analysis ? Object.assign({}, analysis, { fileName: file.name }) : null;
    S.analysisConfirmed = false;
    const values = analysis ? { w: analysis.width, h: analysis.height, holes: analysis.holes, perimeter: analysis.perimeter, bends: analysis.bends, threads: analysis.threads } : {};
    const counts = ['holes', 'bends', 'threads'];
    Object.entries(values).forEach(([key, value]) => {
      const valid = value != null && Number.isFinite(Number(value)) && (counts.includes(key) ? Number.isInteger(Number(value)) && Number(value) >= 0 : Number(value) > 0);
      if (!valid) return;
      S[key] = Number(value);
      S.estimateConfirmed[key] = true;
      S.estimateAuto[key] = true;
    });
    if (analysis?.thickness) selectDetectedThickness(analysis.thickness);
    ['w', 'h', 'holes', 'perimeter', 'bends', 'threads'].forEach(key => {
      const input = root.querySelector(`[data-k="${key}"]`);
      if (input) input.value = S[key];
      updateEstimateField(root, key);
    });
    const summary = root.querySelector('#cadAutoSummary');
    if (summary) summary.textContent = analysisSummaryText();
  }

  // Pick the detected sheet thickness when the selected material offers it (±0.25 mm).
  function selectDetectedThickness(thickness) {
    const available = App.material(S.material).thicknesses;
    const closest = available.reduce((best, x) => Math.abs(x - thickness) < Math.abs(best - thickness) ? x : best, available[0]);
    if (Math.abs(closest - thickness) <= 0.25) S.thickness = closest;
  }

  function analysisSummaryText() {
    if (!S.analysis) return App.t('d.analysisManual');
    const a = S.analysis;
    const show = (key, digits = 1) => S.estimateConfirmed[key] ? App.num(S[key], digits) : App.t('d.analysisRequired');
    const extra = [];
    if (a.foldedWidth && a.bends) extra.push(App.t('d.analysisFolded', { width: App.num(a.foldedWidth), height: App.num(a.foldedHeight) }));
    if (a.thickness) extra.push(App.t('d.analysisThickness', { thickness: App.num(a.thickness) }));
    if (a.bends != null) extra.push(App.t('d.analysisBends', { bends: a.bends }) + (a.bendAngles?.length ? ` (${a.bendAngles.map(angle => angle + '°').join(', ')})` : ''));
    if (a.threads != null) extra.push(App.t('d.analysisThreads', { threads: a.threads }) + (a.threadSizes?.length ? ` (${[...new Set(a.threadSizes)].join(', ')})` : ''));
    return App.t('d.analysisDetected', {
      source: App.esc(a.fileName), width: show('w'), height: show('h'),
      holes: show('holes', 0), perimeter: show('perimeter'), extra: extra.length ? ' · ' + extra.join(' · ') : ''
    }) + ' ' + App.t('d.analysisWarning');
  }

  function getDfmWarnings() {
    const analysis = S.analysis;
    if (!analysis || !analysis.circleDiameters) return [];
    const warnings = [];
    if (!analysis.unitsKnown) warnings.push(App.t('d.dfmUnitless'));
    if (analysis.openEnds) warnings.push(App.t('d.dfmOpen', { count: analysis.openEnds }));
    if (analysis.duplicateSegments) warnings.push(App.t('d.dfmDuplicate', { count: analysis.duplicateSegments }));
    if (analysis.thickness && Math.abs(analysis.thickness - Number(S.thickness)) > 0.25) warnings.push(App.t('d.dfmThickness', { detected: App.num(analysis.thickness), selected: App.num(S.thickness) }));
    const smallCircles = analysis.circleDiameters.filter(diameter => diameter < Number(S.thickness));
    if (smallCircles.length) warnings.push(App.t('d.dfmSmallCircle', { count: smallCircles.length, thickness: App.num(S.thickness) }));
    return warnings;
  }

  function updateEstimateField(root, key) {
    const field = root.querySelector(`[data-est-field="${key}"]`);
    if (!field) return;
    const state = estimateState(key, field.dataset.required !== 'false');
    field.classList.toggle('is-ready', state.cls === 'is-ready');
    field.classList.toggle('needs-input', state.cls === 'needs-input');
    const label = field.querySelector('.estimate-state');
    if (label) label.textContent = state.label;
  }

  function pageContact() {
    const t = App.t;
    return `<h2>${t('d.s4t')}</h2><p class="muted">${t('o.sub')}</p>
      <form id="custForm" novalidate>
        ${App.customerFields(S.customer)}
        <div class="form-grid" style="margin-top:14px">
          <label class="field"><span>${t('d.company')}</span><input name="company" value="${App.esc(S.company)}"></label>
          <label class="field"><span>${t('d.deadline')}</span><input name="deadline" type="date" value="${App.esc(S.deadline)}"></label>
        </div>
      </form>`;
  }

  function pageSummary() {
    if (step !== 4) return '';
    ref = ref || App.orderRef('DEV');
    const t = App.t;
    const rows = summaryRows();
    return `<h2>${t('d.s5t')}</h2><p class="muted">${t('c.noPayment')}</p>
      <div class="recap"><div class="recap-row"><span>${t('wa.ref')}</span><b>${App.esc(ref)}</b></div>${rows.map(([k, v]) => `<div class="recap-row"><span>${App.esc(k)}</span><b dir="auto">${App.esc(v)}</b></div>`).join('')}</div>
      ${S.files.length ? `<div class="note" style="margin-top:14px">${App.icon('file')}<span>${t('d.filesNote')}</span></div>` : ''}
      <div class="wa-preview"><div class="wa-bubble">${App.esc(buildMessage(true))}</div></div>`;
  }

  /* ---------------- sidebar ---------------- */
  function renderSide() {
    const t = App.t;
    const side = document.getElementById('side');
    const svc = service();
    let html = `<div class="panel-section"><div class="panel-title">${t('p.summary')}</div>
      <div class="bd-line"><span>${t('wa.service')}</span><span>${svc ? App.esc(App.L(svc.name)) : '—'}</span></div>`;
    if (step >= 2 || S.plan) {
      html += `<div class="bd-line"><span>${t('d.files')}</span><span>${S.files.length || (S.plan === 'no' ? t('d.none') : '—')}</span></div>`;
    }
    if (step >= 2) {
      html += `<div class="bd-line"><span>${t('c.material')}</span><span>${App.esc(App.L(App.material(S.material).name))}</span></div>
        <div class="bd-line"><span>${t('c.thickness')}</span><span>${App.num(S.thickness)} mm</span></div>
        <div class="bd-line"><span>${t('c.dims')}</span><span>${S.w} × ${S.h} mm</span></div>
        <div class="bd-line"><span>${t('c.qty')}</span><span>${S.qty}</span></div>`;
    }
    html += `</div>`;
    if (step >= 2 && canEstimate()) {
      const activePrice = App.computePrice(priceCfg());
      const r = S.cart.length
        ? { ...activePrice, total: S.cart.reduce((sum, item) => sum + App.computePrice(item.cfg).total, 0), unit: S.cart.reduce((sum, item) => sum + App.computePrice(item.cfg).total, 0) }
        : activePrice;
      html += `<div class="panel-section price-box">
        <div class="price-main"><div><small>${t('d.estimate')}</small><div class="total">${App.money(r.total)}</div></div>
        <div class="price-unit"><small>${t('p.unit')}</small><b>${App.money(r.unit)}</b></div></div>
        <details class="breakdown"><summary>${t('p.breakdown')}</summary>
          ${r.lines.map(([l, v]) => `<div class="bd-line ${v < 0 ? 'neg' : ''}"><span>${App.esc(l)}</span><span>${v < 0 ? '−' : ''}${App.money(Math.abs(v))}</span></div>`).join('')}</details>
        <p class="fineprint">${t('p.estimateNote')}</p></div>
        ${S.cart.length ? `<div class="panel-section"><div class="price-main"><b>${t('d.cartTitle')}</b><strong>${App.money(S.cart.reduce((sum, item) => sum + App.computePrice(item.cfg).total, 0))}</strong></div></div>` : ''}
        ${renderComparisons()}`;
    } else if (step >= 2) {
      html += `<div class="panel-section"><p class="fineprint" style="margin:0">${t('d.noEstimate')}</p></div>`;
    }
    html += `<div class="panel-section"><a class="btn btn-ghost btn-block btn-sm" href="${App.waLink()}" target="_blank" rel="noopener">${App.icon('wa')} ${t('ct.chat')}</a></div>`;
    side.innerHTML = html;
  }

  /* ---------------- events ---------------- */
  function bind(root) {
    const $ = s => root.querySelector(s);

    root.querySelectorAll('[data-svc]').forEach(b => b.onclick = () => { S.service = b.dataset.svc; if (S.service === 'pliage' && !S.bends) S.bends = 2; render(); });
    root.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => { S.plan = b.dataset.plan; render(); });

    const drop = $('#drop'), fi = $('#fileInput');
    if (drop) {
      const add = list => { if (addFiles(list).length) render(); };
      fi.onchange = () => add(fi.files);
      ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', e => add(e.dataTransfer.files));
    }
    root.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
      const [removed] = S.files.splice(+b.dataset.rm, 1);
      if (removed) S.cadFiles = S.cadFiles.filter(file => file.name !== removed.name);
      if (removed && S.analysis?.fileName === removed.name) {
        S.analysis = null;
        S.analysisConfirmed = false;
        Object.keys(S.estimateAuto).forEach(key => {
          if (S.estimateAuto[key]) S.estimateConfirmed[key] = false;
          S.estimateAuto[key] = false;
        });
      }
      cadSelected = 0;
      render();
    });
    const desc = $('#desc');
    if (desc) desc.oninput = () => { S.description = desc.value; };

    root.querySelectorAll('[data-mat]').forEach(b => b.onclick = () => {
      S.currentPartAdded = false;
      S.material = b.dataset.mat;
      const list = App.material(S.material).thicknesses;
      if (!list.includes(S.thickness)) S.thickness = list.reduce((a, x) => Math.abs(x - S.thickness) < Math.abs(a - S.thickness) ? x : a, list[0]);
      render();
    });
    root.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S.currentPartAdded = false; S.thickness = parseFloat(b.dataset.t); render(); });
    root.querySelectorAll('[data-k]').forEach(inp => inp.oninput = () => {
      const k = inp.dataset.k;
      S.currentPartAdded = false;
      if (k === 'perimeter') S.perimeter = inp.value === '' ? '' : Math.max(0, parseFloat(inp.value) || 0);
      else {
        const min = k === 'holes' || k === 'bends' || k === 'threads' ? 0 : 1;
        S[k] = Math.max(min, (k === 'holes' || k === 'bends' || k === 'threads' ? parseInt(inp.value, 10) : parseFloat(inp.value)) || min);
      }
      if (['w', 'h', 'holes', 'perimeter', 'bends', 'threads'].includes(k)) {
        if (S.sketch.savedReference && ['w', 'h', 'holes', 'perimeter'].includes(k)) S.sketch.dirty = true;
        const value = Number(inp.value);
        S.estimateConfirmed[k] = inp.value !== '' && Number.isFinite(value) && (k === 'holes' || k === 'threads' ? Number.isInteger(value) && value >= 0 : k === 'bends' ? Number.isInteger(value) && value >= (S.service === 'pliage' ? 1 : 0) : value > 0);
        S.estimateAuto[k] = false;
        updateEstimateField(root, k);
        if ((k === 'w' || k === 'h') && S.estimateAuto.perimeter) {
          S.estimateAuto.perimeter = false;
          S.estimateConfirmed.perimeter = false;
          updateEstimateField(root, 'perimeter');
        }
      }
      if (k === 'w' || k === 'h') { const per = root.querySelector('[data-k=perimeter]'); if (per) per.placeholder = 2 * (S.w + S.h); }
      const analysisSummary = root.querySelector('#cadAutoSummary');
      if (analysisSummary) analysisSummary.textContent = analysisSummaryText();
      renderSide();
    });
    const finish = $('#finish');
    if (finish) finish.onchange = () => { S.currentPartAdded = false; S.finish = finish.value; if (App.finish(S.finish).colors && !S.color) S.color = App.catalog.colors[0].id; render(); };
    root.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { S.currentPartAdded = false; S.color = b.dataset.color; render(); });
    const deb = $('#deburr');
    if (deb) deb.onchange = () => { S.currentPartAdded = false; S.deburr = deb.checked; render(); };
    const turnaround = $('#turnaround');
    if (turnaround) turnaround.onchange = () => { S.turnaround = turnaround.value; };
    const confirmAnalysis = $('#confirmAnalysis');
    if (confirmAnalysis) confirmAnalysis.onchange = () => { S.analysisConfirmed = confirmAnalysis.checked; };
    const partLabel = $('#partLabel');
    if (partLabel) partLabel.oninput = () => { S.partLabel = partLabel.value; };
    const addCartItem = $('#addCartItem');
    if (addCartItem) addCartItem.onclick = () => {
      const required = ['w', 'h', 'holes', 'perimeter'].filter(key => !S.estimateConfirmed[key]);
      if (S.service === 'pliage' && !S.estimateConfirmed.bends) required.push('bends');
      if (required.length) { toast(App.t('d.analysisMissing', { fields: required.map(key => ({ w: App.t('c.width'), h: App.t('c.height'), holes: App.t('d.holes'), perimeter: App.t('d.perimeter'), bends: App.t('p.bends') })[key]).join(', ') })); return; }
      S.cart.push(currentPart());
      S.currentPartAdded = true;
      S.partLabel = '';
      if (partLabel) partLabel.value = '';
      renderCart(root); renderSide();
    };
    const saveDesign = $('#saveDesign');
    if (saveDesign) saveDesign.onclick = () => {
      const name = ($('#savedDesignName')?.value || S.partLabel || '').trim();
      if (!name) { toast(App.t('d.savedName')); $('#savedDesignName')?.focus(); return; }
      let designs = [];
      try { designs = JSON.parse(localStorage.getItem('savedDesigns') || '[]'); } catch { designs = []; }
      const savedSketch = currentPart().sketch;
      savedSketch.referenceData = null;
      savedSketch.savedReference = null;
      savedSketch.savedName = null;
      savedSketch.dirty = false;
      designs = [{ name, cfg: currentPart().cfg, sketch: savedSketch, savedAt: new Date().toISOString() }, ...designs.filter(item => item.name !== name)].slice(0, 12);
      try { localStorage.setItem('savedDesigns', JSON.stringify(designs)); }
      catch { toast(App.t('d.savedQuota')); return; }
      toast(App.t('d.savedSuccess'));
      render();
    };
    root.querySelectorAll('[data-load-design]').forEach(button => button.onclick = () => loadSavedDesign(Number(button.dataset.loadDesign), root));

    const form = $('#custForm');
    if (form) {
      App.bindCustomerFields(form);
      form.addEventListener('input', () => readContact(form));
      form.addEventListener('change', () => readContact(form));
    }

    $('#prev').onclick = () => { step = Math.max(0, step - 1); render(); scrollTop(); };
    const next = $('#next');
    if (next) next.onclick = () => {
      if (!validateStep(root)) return;
      if (step === 2 && !S.currentPartAdded) { S.cart.push(currentPart()); S.currentPartAdded = true; }
      step++; render(); scrollTop();
    };
    const send = $('#send');
    if (send) send.onclick = async () => {
      if (send.disabled) return;
      // Open the tab inside the click so pop-up blockers allow it; point it at WhatsApp once files are uploaded.
      const waWindow = window.open('', '_blank');
      if (waWindow) { waWindow.opener = null; waWindow.document.title = 'WhatsApp'; waWindow.document.body.textContent = App.t('d.uploading'); }
      send.disabled = true;
      const label = send.innerHTML;
      send.textContent = App.t('d.uploading');
      // On static hosting there is no server: files go in the WhatsApp chat instead.
      const uploaded = App.staticHost ? !S.files.length : await uploadPendingFiles();
      filesUploadFailed = !uploaded;
      const message = buildMessage(false);
      if (waWindow) waWindow.location.href = App.waLink(message);
      else App.openWhatsApp(message);
      if (!App.staticHost) {
        rememberQuoteReference(ref);
        saveQuoteRequest().catch(error => console.warn(error));
      }
      send.disabled = false;
      send.innerHTML = label;
      if (!uploaded) toast(App.t(App.staticHost ? 'd.staticAttach' : 'd.uploadFailedSend'));
      render();
    };
  }

  function readContact(form) {
    const fd = Object.fromEntries(new FormData(form).entries());
    S.company = fd.company || '';
    S.deadline = fd.deadline || '';
    S.customer = { name: fd.name, phone: fd.phone, city: fd.city, delivery: fd.delivery, address: fd.address, note: fd.note };
  }

  function validateStep(root) {
    const fail = msg => { toast(msg); return false; };
    if (step === 0 && !S.service) return fail(App.t('d.pickService'));
    if (step === 1) {
      if (!S.plan) return fail(App.t('d.s2t'));
      if (S.plan === 'no' && sketchHasUnsavedChanges()) {
        root.querySelector('#saveSketch')?.focus();
        return fail(App.t('d.sketchNotSaved'));
      }
      if (S.plan === 'no' && !S.description.trim() && !S.sketch.savedReference) { root.querySelector('#desc')?.closest('.field').classList.add('invalid'); return fail(App.t('c.required')); }
      if (S.plan === 'yes' && !S.files.length && !S.description.trim()) return fail(App.t('d.drop'));
    }
    if (step === 2) {
      const required = [
        ['w', App.t('c.width'), Number(S.w) > 0],
        ['h', App.t('c.height'), Number(S.h) > 0],
        ['holes', App.t('d.holes'), Number.isInteger(Number(S.holes)) && Number(S.holes) >= 0],
        ['perimeter', App.t('d.perimeter'), Number(S.perimeter) > 0]
      ];
      if (S.service === 'pliage') required.push(['bends', App.t('p.bends'), Number.isInteger(Number(S.bends)) && Number(S.bends) > 0]);
      const missing = required.filter(([key, , valid]) => !S.estimateConfirmed[key] || !valid);
      if (missing.length) {
        const first = root.querySelector(`[data-k="${missing[0][0]}"]`);
        first?.closest('.estimate-field')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        first?.focus();
        return fail(App.t('d.analysisMissing', { fields: missing.map(([, label]) => label).join(', ') }));
      }
      if (S.sketch.savedReference && S.sketch.dirty) return fail(App.t('d.sketchMismatch'));
      if (Object.values(S.estimateAuto).some(Boolean) && !S.analysisConfirmed) {
        root.querySelector('#confirmAnalysis')?.focus();
        return fail(App.t('d.analysisConfirmAuto'));
      }
    }
    if (step === 3) {
      const form = root.querySelector('#custForm');
      if (!App.validate(form)) return fail(App.t('c.required'));
      readContact(form);
      localStorage.setItem('customer', JSON.stringify(S.customer));
    }
    return true;
  }

  function toast(msg) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#ef4444;color:#fff;padding:10px 18px;border-radius:10px;font-weight:600;font-size:.9rem;z-index:200;box-shadow:0 8px 24px rgba(0,0,0,.4);transition:opacity .3s';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 2600);
  }
  const scrollTop = () => document.getElementById('wizard').scrollIntoView({ behavior: 'smooth', block: 'start' });

  /* ---------------- summary / message ---------------- */
  function configText() {
    const t = App.t;
    const fin = App.finish(S.finish);
    let finTxt = App.L(fin.name);
    if (fin.colors && S.color) { const c = App.color(S.color); finTxt += ` — ${App.L(c.name)} (${c.id})`; }
    const parts = [
      [t('c.material'), App.L(App.material(S.material).name)],
      [t('c.thickness'), App.num(S.thickness) + ' mm'],
      [t('c.dims'), `${S.w} × ${S.h} mm`],
      [t('c.qty'), String(S.qty)]
    ];
    parts.push([t('d.holes'), String(S.holes)]);
    if (S.perimeter) parts.push([t('d.perimeter'), S.perimeter + ' mm']);
    if (S.bends) parts.push([t('p.bends'), String(S.bends)]);
    if (S.threads) parts.push([t('p.threads'), String(S.threads)]);
    parts.push([t('p.finish'), finTxt]);
    if (S.deburr) parts.push([t('p.deburr'), t('wa.yes')]);
    return parts;
  }

  function summaryRows() {
    const t = App.t, c = S.customer;
    const planFiles = S.files.map(f => `${f.name}${f.reference ? ` — ${t('d.fileRef')} ${f.reference}` : ''}`).join('\n');
    const rows = [
      [t('wa.service'), App.L(service().name)],
      [t('wa.plan'), planFiles || (S.plan === 'yes' ? t('wa.yes') : t('d.noPlan'))]
    ];
    if (S.description) rows.push([t('d.description'), S.description]);
    quoteParts().forEach((part, index) => {
      const price = App.computePrice(part.cfg);
      rows.push([`${t('d.partLabel')} ${index + 1}`, `${part.name} · ${App.L(App.material(part.cfg.material).name)} · ${part.cfg.thickness} mm · ${part.cfg.w} × ${part.cfg.h} mm · ×${part.cfg.qty}`]);
      rows.push([t('d.holes'), String(part.cfg.holes)], [t('d.perimeter'), `${part.cfg.perimeter} mm`]);
      if (part.cfg.bends) rows.push([t('p.bends'), String(part.cfg.bends)]);
      if (part.sketch?.bendLines?.length) rows.push([t('d.bendAngle'), `${part.sketch.bendAngle}°`]);
      if (canEstimate()) rows.push([`${t('d.estimate')} · ${part.name}`, App.money(price.total)]);
    });
    if (canEstimate()) rows.push([t('d.cartTitle'), App.money(quoteParts().reduce((sum, part) => sum + App.computePrice(part.cfg).total, 0))]);
    if (S.deadline) rows.push([t('d.deadline'), S.deadline]);
    rows.push([t('d.deliveryPreference'), t(S.turnaround === 'rush' ? 'd.deliveryRush' : 'd.deliveryStandard')]);
    rows.push([t('o.name'), c.name], [t('o.phone'), c.phone], [t('o.city'), c.city],
      [t('o.delivery'), c.delivery === 'ship' ? t('o.ship') + (c.address ? ' — ' + c.address : '') : t('o.pickup')]);
    if (S.company) rows.push([t('d.company'), S.company]);
    if (c.note) rows.push([t('o.note'), c.note]);
    return rows;
  }

  let ref = null;
  let filesUploadFailed = false;
  function quoteParts() { return S.cart.length ? S.cart : [currentPart()]; }

  function rememberQuoteReference(reference) {
    let references = [];
    try { references = JSON.parse(localStorage.getItem('quoteReferences') || '[]'); } catch { references = []; }
    references = [{ reference, createdAt: new Date().toISOString() }, ...references.filter(item => item.reference !== reference)].slice(0, 10);
    localStorage.setItem('quoteReferences', JSON.stringify(references));
  }

  async function saveQuoteRequest() {
    if (!S.customer?.name || !S.customer?.phone) return;
    const payload = {
      service: S.service, language: App.lang, plan: S.plan, description: S.description,
      files: S.files.map(file => ({ name: file.name, reference: file.reference })),
      parts: quoteParts().map(part => part),
      turnaround: S.turnaround,
      estimate: canEstimate() ? quoteParts().reduce((sum, part) => sum + App.computePrice(part.cfg).total, 0) : null,
      company: S.company, deadline: S.deadline, city: S.customer.city, delivery: S.customer.delivery
    };
    const response = await fetch('/api/quotes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference: ref, customer_name: S.customer.name, customer_phone: S.customer.phone, payload })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.detail || App.t('d.uploadError'));
    return result;
  }

  function buildMessage() {
    const t = App.t;
    ref = ref || App.orderRef('DEV');
    const L = [`📐 *${t('wa.quote')}*`, `${t('wa.ref')}: ${ref}`, '', `*${t('wa.service')}:* ${App.L(service().name)}`];
    if (S.plan === 'yes') {
      L.push(`📎 *${t('wa.plan')}:* ${S.files.length} ${t('wa.filesToSend')}`);
      S.files.forEach(f => L.push(`   - ${f.name}${f.reference ? ` — ${t('d.fileRef')} ${f.reference}` : ''}`));
      if (filesUploadFailed) L.push(`   ⚠️ ${t(App.staticHost ? 'd.staticAttachMsg' : 'd.uploadFailedMsg')}`);
    } else {
      L.push(`📎 *${t('wa.plan')}:* ${t('d.noPlan')}`);
      S.files.forEach(f => L.push(`   - ${f.name}${f.reference ? ` — ${t('d.fileRef')} ${f.reference}` : ''}`));
      if (filesUploadFailed && S.files.length) L.push(`   ⚠️ ${t(App.staticHost ? 'd.staticAttachMsg' : 'd.uploadFailedMsg')}`);
    }
    if (S.description) L.push('', `📝 ${S.description}`);
    quoteParts().forEach((part, index) => {
      const cfg = part.cfg, material = App.material(cfg.material), finish = App.finish(cfg.finish);
      let finishText = App.L(finish.name);
      if (finish.colors && cfg.color) { const color = App.color(cfg.color); if (color) finishText += ` — ${App.L(color.name)}`; }
      L.push('', `*${t('d.partLabel')} ${index + 1}: ${part.name}*`, `• ${t('c.material')}: ${App.L(material.name)}`,
        `• ${t('c.thickness')}: ${App.num(cfg.thickness)} mm`, `• ${t('c.dims')}: ${cfg.w} × ${cfg.h} mm`,
        `• ${t('d.holes')}: ${cfg.holes}`, `• ${t('d.perimeter')}: ${cfg.perimeter} mm`, `• ${t('c.qty')}: ${cfg.qty}`,
        `• ${t('p.finish')}: ${finishText}`);
      if (cfg.bends) L.push(`• ${t('p.bends')}: ${cfg.bends}`);
      if (part.sketch?.bendLines?.length) L.push(`• ${t('d.bendAngle')}: ${part.sketch.bendLines.map(line => `${line.angle || part.sketch.bendAngle}°`).join(', ')}`);
      if (cfg.threads) L.push(`• ${t('p.threads')}: ${cfg.threads}`);
    });
    if (canEstimate()) {
      const total = quoteParts().reduce((sum, part) => sum + App.computePrice(part.cfg).total, 0);
      L.push('', `💰 *${t('wa.priceHT')}: ${App.money(total)}*`);
    }
    if (S.deadline) L.push(`📅 ${t('d.deadline')}: ${S.deadline}`);
    L.push(`⏱️ ${t('d.deliveryPreference')}: ${t(S.turnaround === 'rush' ? 'd.deliveryRush' : 'd.deliveryStandard')}`);
    L.push('', ...App.customerLines(Object.assign({}, S.customer, { company: S.company })), '', t('wa.thanksQuote'));
    return L.join('\n');
  }
})();
