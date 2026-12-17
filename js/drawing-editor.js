/* Lightweight browser sketcher for flat sheet-metal parts; generated DXF is only a draft. */
(function () {
  const LABELS = {
    fr: { title: 'Dessiner une pièce 2D', subtitle: 'Créez un contour simple, placez les trous, puis joignez le DXF au devis.', rectangle: 'Plaque rectangulaire', outline: 'Contour libre', hole: 'Ajouter des trous', bend: 'Tracer un pli', bendAngle: 'Angle de pli (°)', folded: 'Aperçu plié indicatif', foldNotice: 'Schéma non contractuel : plis et déplié à valider par l’atelier.', undo: 'Annuler le dernier point / trou / pli', reset: 'Réinitialiser le contour', width: 'Largeur (mm)', height: 'Hauteur (mm)', holeSize: 'Diamètre des trous (mm)', reference: 'Plan image / PDF de référence', addReference: 'Importer une image ou un PDF', save: 'Générer et joindre le DXF', saveAgain: 'Mettre à jour le DXF joint', pick: 'Choisissez un mode puis cliquez ou tracez sur la zone.', source: 'Image de référence chargée; tracez le profil par-dessus.', saved: 'DXF joint au devis · ', status: '{width} × {height} mm · {holes} trou(s) · {bends} pli(s) · coupe estimée {perimeter} mm', invalid: 'Le contour doit contenir au moins trois points.', bendsWord: 'pli(s)', bendEnd: 'Cliquez le point d’arrivée du pli.', flat: 'Pièce plane (aucun pli)' },
    en: { title: 'Draw a 2D part', subtitle: 'Create an outline, place holes and bends, then attach the draft DXF.', rectangle: 'Rectangular plate', outline: 'Free outline', hole: 'Add holes', bend: 'Draw bend line', bendAngle: 'Bend angle (°)', folded: 'Illustrative folded preview', foldNotice: 'Diagram only: the workshop must validate bends and flat pattern.', undo: 'Undo last point / hole / bend', reset: 'Reset outline', width: 'Width (mm)', height: 'Height (mm)', holeSize: 'Hole diameter (mm)', reference: 'Reference image / PDF', addReference: 'Load image or PDF', save: 'Generate and attach DXF', saveAgain: 'Update attached DXF', pick: 'Choose a mode, then click or draw on the work area.', source: 'Reference loaded; trace the profile over it.', saved: 'DXF attached to quote · ', status: '{width} × {height} mm · {holes} hole(s) · {bends} bend(s) · estimated cut {perimeter} mm', invalid: 'The outline needs at least three points.', bendsWord: 'bend(s)', bendEnd: 'Click the end point of the bend line.', flat: 'Flat part (no bends)' },
    ar: { title: 'ارسم قطعة ثنائية الأبعاد', subtitle: 'أنشئ المحيط وضع الثقوب وخطوط الثني ثم أرفق ملف DXF مسودة.', rectangle: 'صفيحة مستطيلة', outline: 'محيط حر', hole: 'إضافة ثقوب', bend: 'رسم خط ثني', bendAngle: 'زاوية الثني (°)', folded: 'معاينة تقريبية بعد الثني', foldNotice: 'رسم إرشادي فقط؛ يجب على الورشة اعتماد الثنيات والمسطح.', undo: 'تراجع عن آخر نقطة / ثقب / ثني', reset: 'إعادة ضبط المحيط', width: 'العرض (مم)', height: 'الارتفاع (مم)', holeSize: 'قطر الثقوب (مم)', reference: 'صورة / PDF مرجعي', addReference: 'تحميل صورة أو PDF', save: 'إنشاء وإرفاق DXF', saveAgain: 'تحديث ملف DXF المرفق', pick: 'اختر وضعاً ثم انقر أو ارسم في مساحة العمل.', source: 'تم تحميل المرجع؛ تتبع المحيط فوقه.', saved: 'تم إرفاق DXF بالطلب · ', status: '{width} × {height} مم · {holes} ثقب · {bends} ثنية · طول قطع تقديري {perimeter} مم', invalid: 'يجب أن يحتوي المحيط على ثلاث نقاط على الأقل.', bendsWord: 'ثنية', bendEnd: 'انقر على نقطة نهاية خط الثني.', flat: 'قطعة مسطحة (بدون ثني)' }
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function number(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
  function pathLength(points, width, height) {
    if (!points?.length) return 2 * (width + height);
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      total += Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
    }
    return total;
  }
  function metrics(state) {
    const width = number(state.width, 200), height = number(state.height, 150);
    const outer = state.outline?.length >= 3 ? pathLength(state.outline, width, height) : 2 * (width + height);
    const holes = state.holes || [];
    const perimeter = outer + holes.reduce((sum, hole) => sum + Math.PI * number(hole.diameter, state.holeDiameter || 12), 0);
    return { width, height, holes: holes.length, bends: (state.bendLines || []).length, perimeter: Number(perimeter.toFixed(1)) };
  }
  function pointFromEvent(svg, event, width, height) {
    const point = svg.createSVGPoint();
    point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform(svg.getScreenCTM().inverse());
    return { x: Math.max(0, Math.min(1, local.x / width)), y: Math.max(0, Math.min(1, local.y / height)) };
  }
  function makeDxf(state) {
    const { width, height } = metrics(state);
    const outline = state.outline?.length >= 3 ? state.outline : [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    const rows = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'OUTLINE', '90', String(outline.length), '70', '1'];
    outline.forEach(point => rows.push('10', String(Number((point.x * width).toFixed(3))), '20', String(Number((point.y * height).toFixed(3)))));
    (state.holes || []).forEach(hole => rows.push('0', 'CIRCLE', '8', 'HOLES', '10', String(Number((hole.x * width).toFixed(3))), '20', String(Number((hole.y * height).toFixed(3))), '40', String(Number((number(hole.diameter, state.holeDiameter || 12) / 2).toFixed(3)))));
    (state.bendLines || []).forEach(line => rows.push('0', 'LINE', '8', 'BEND', '10', String(Number((line.a.x * width).toFixed(3))), '20', String(Number((line.a.y * height).toFixed(3))), '11', String(Number((line.b.x * width).toFixed(3))), '21', String(Number((line.b.y * height).toFixed(3)))));
    rows.push('0', 'ENDSEC', '0', 'EOF', '');
    return rows.join('\n');
  }
  function mount(root, initialState, callbacks, language = 'fr') {
    const t = LABELS[language] || LABELS.fr;
    const state = initialState || {};
    state.width = number(state.width, 200);
    state.height = number(state.height, 150);
    state.holeDiameter = number(state.holeDiameter, 12);
    state.holes = Array.isArray(state.holes) ? state.holes : [];
    state.bendLines = Array.isArray(state.bendLines) ? state.bendLines : [];
    state.bendAngle = number(state.bendAngle, 90);
    state.tool = state.tool || 'hole';
    let drawing = false, draft = [], pendingBendStart = null;

    root.innerHTML = `
      <section class="sketch-builder" aria-label="2D part sketcher">
        <header class="sketch-head"><div><span class="cad-kicker">NO-CAD / BUILDER</span><h3>${t.title}</h3><p>${t.subtitle}</p></div><span class="sketch-status" id="sketchStatus"></span></header>
        <div class="sketch-controls">
          <label class="field"><span>${t.width}</span><input type="number" min="1" step="1" data-sketch-dim="width" value="${state.width}"></label>
          <label class="field"><span>${t.height}</span><input type="number" min="1" step="1" data-sketch-dim="height" value="${state.height}"></label>
          <label class="field"><span>${t.holeSize}</span><input type="number" min="1" step="0.5" data-sketch-dim="holeDiameter" value="${state.holeDiameter}"></label>
          <label class="field"><span>${t.bendAngle}</span><input type="number" min="1" max="179" step="1" data-sketch-dim="bendAngle" value="${state.bendAngle}"></label>
        </div>
        <div class="sketch-toolbar">
          <button type="button" class="sketch-tool ${state.tool === 'rectangle' ? 'active' : ''}" data-sketch-tool="rectangle">${t.rectangle}</button>
          <button type="button" class="sketch-tool ${state.tool === 'outline' ? 'active' : ''}" data-sketch-tool="outline">${t.outline}</button>
          <button type="button" class="sketch-tool ${state.tool === 'hole' ? 'active' : ''}" data-sketch-tool="hole">${t.hole}</button>
          <button type="button" class="sketch-tool ${state.tool === 'bend' ? 'active' : ''}" data-sketch-tool="bend">${t.bend}</button>
          <button type="button" class="sketch-tool" data-sketch-undo>${t.undo}</button>
          <button type="button" class="sketch-tool" data-sketch-reset>${t.reset}</button>
        </div>
        <div class="sketch-workspace">
          <svg class="sketch-svg" id="sketchSvg" role="img" aria-label="Editable part outline" viewBox="0 0 ${state.width} ${state.height}" preserveAspectRatio="xMidYMid meet"></svg>
          <div class="sketch-empty-hint" id="sketchHint">${state.referenceData ? t.source : t.pick}</div>
        </div>
        <div class="sketch-bottom"><label class="sketch-reference">${t.reference}<input type="file" id="sketchReferenceInput" accept="image/*,.pdf"></label><span class="sketch-reference-name">${state.referenceName ? escapeHtml(state.referenceName) : t.addReference}</span><button type="button" class="btn btn-primary btn-sm" id="saveSketch">${state.savedReference ? t.saveAgain : t.save}</button></div>
        <div class="fold-preview"><h4>${t.folded}</h4><svg id="foldPreviewSvg" viewBox="0 0 260 170" role="img" aria-label="Illustrative folded shape"></svg><small>${t.foldNotice}</small></div>
        <div class="sketch-feedback" id="sketchFeedback" role="status"></div>
      </section>`;

    const svg = root.querySelector('#sketchSvg');
    const feedback = root.querySelector('#sketchFeedback');
    const hint = root.querySelector('#sketchHint');
    let activeTool = state.tool;

    const emit = () => callbacks.onChange?.(state, metrics(state));
    const draw = () => {
      const w = number(state.width, 200), h = number(state.height, 150);
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const outline = state.outline?.length >= 3
        ? `M ${state.outline.map(p => `${p.x * w} ${p.y * h}`).join(' L ')} Z`
        : `M 0 0 H ${w} V ${h} H 0 Z`;
      svg.innerHTML = `<defs><pattern id="sketchGrid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M 10 0 L 0 0 0 10" fill="none" stroke="var(--border)" stroke-width=".3"/></pattern></defs>
        <rect x="0" y="0" width="${w}" height="${h}" fill="url(#sketchGrid)"/>
        ${state.referenceData ? `<image href="${state.referenceData}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" opacity=".28" pointer-events="none"/>` : ''}
        <path d="${outline}" fill="rgba(229,139,42,.12)" stroke="var(--accent)" stroke-width="1" vector-effect="non-scaling-stroke"/>
        ${(state.holes || []).map(hole => `<g><circle cx="${hole.x*w}" cy="${hole.y*h}" r="${number(hole.diameter,state.holeDiameter)/2}" fill="var(--surface)" stroke="var(--text2)" stroke-width="1" vector-effect="non-scaling-stroke"/><text x="${hole.x*w+number(hole.diameter,state.holeDiameter)/2+2}" y="${hole.y*h-2}" fill="var(--text2)" font-size="7" pointer-events="none">Ø${number(hole.diameter,state.holeDiameter)} mm</text></g>`).join('')}
        ${(state.bendLines || []).map(line => `<line x1="${line.a.x*w}" y1="${line.a.y*h}" x2="${line.b.x*w}" y2="${line.b.y*h}" stroke="#4b9b8a" stroke-width="2" stroke-dasharray="5 3" vector-effect="non-scaling-stroke"/>`).join('')}
        ${pendingBendStart ? `<circle cx="${pendingBendStart.x*w}" cy="${pendingBendStart.y*h}" r="${Math.max(w,h)*.012}" fill="#4b9b8a" pointer-events="none"/>` : ''}
        <path id="sketchDraft" d="" fill="none" stroke="var(--accent)" stroke-dasharray="5 4" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
      if (hint) hint.hidden = Boolean(state.outline?.length >= 3 || state.holes.length || state.bendLines.length);
      const m = metrics(state);
      const dimensionTop = `<line x1="8" y1="8" x2="${w-8}" y2="8" stroke="var(--text3)" stroke-width="1"/><text x="${w/2}" y="7" text-anchor="middle" fill="var(--text2)" font-size="8">${w} mm</text>`;
      const dimensionSide = `<line x1="${w-8}" y1="12" x2="${w-8}" y2="${h-8}" stroke="var(--text3)" stroke-width="1"/><text x="${w-5}" y="${h/2}" fill="var(--text2)" font-size="8" transform="rotate(90 ${w-5} ${h/2})">${h} mm</text>`;
      svg.insertAdjacentHTML('beforeend', `<g class="sketch-dimensions" pointer-events="none">${dimensionTop}${dimensionSide}</g>`);
      drawFoldedPreview(state, t);
      feedback.textContent = t.status.replace('{width}', m.width).replace('{height}', m.height).replace('{holes}', m.holes).replace('{bends}', m.bends).replace('{perimeter}', m.perimeter);
      if (state.savedReference) feedback.textContent += ` · ${t.saved}${state.savedReference}`;
      root.querySelector('#saveSketch').textContent = state.savedReference ? t.saveAgain : t.save;
    };
    const setTool = tool => {
      activeTool = tool; state.tool = tool;
      root.querySelectorAll('[data-sketch-tool]').forEach(button => button.classList.toggle('active', button.dataset.sketchTool === tool));
      svg.style.cursor = tool === 'hole' || tool === 'bend' ? 'crosshair' : 'cell';
    };

    root.querySelectorAll('[data-sketch-dim]').forEach(input => input.addEventListener('input', () => {
      state[input.dataset.sketchDim] = number(input.value, input.dataset.sketchDim === 'bendAngle' ? 90 : 1);
      if (input.dataset.sketchDim === 'bendAngle') {
        state.bendAngle = Math.max(1, Math.min(179, state.bendAngle));
        state.bendLines.forEach(line => { line.angle = state.bendAngle; });
      }
      state.savedReference = false;
      draw(); emit();
    }));
    root.querySelectorAll('[data-sketch-tool]').forEach(button => button.onclick = () => {
      setTool(button.dataset.sketchTool);
      if (activeTool === 'rectangle') { state.outline = null; state.savedReference = false; draw(); emit(); }
    });
    root.querySelector('[data-sketch-undo]').onclick = () => {
      if (pendingBendStart) { pendingBendStart = null; draw(); return; }
      else if (state.bendLines.length) state.bendLines.pop();
      else if (state.holes.length) state.holes.pop(); else state.outline = null;
      state.savedReference = false; draw(); emit();
    };
    root.querySelector('[data-sketch-reset]').onclick = () => {
      state.outline = null; state.holes = []; state.bendLines = []; pendingBendStart = null; state.savedReference = false; draw(); emit();
    };
    svg.addEventListener('pointerdown', event => {
      const p = pointFromEvent(svg, event, state.width, state.height);
      if (activeTool === 'hole') {
        state.holes.push({ x: p.x, y: p.y, diameter: state.holeDiameter });
        state.savedReference = false; draw(); emit();
      } else if (activeTool === 'bend') {
        if (!pendingBendStart) { pendingBendStart = p; draw(); feedback.textContent = t.bendEnd; }
        else { state.bendLines.push({ a: pendingBendStart, b: p, angle: state.bendAngle }); pendingBendStart = null; state.savedReference = false; draw(); emit(); }
      } else if (activeTool === 'outline') {
        drawing = true; draft = [p]; svg.setPointerCapture(event.pointerId);
      }
    });
    svg.addEventListener('pointermove', event => {
      if (!drawing) return;
      const p = pointFromEvent(svg, event, state.width, state.height);
      const last = draft[draft.length - 1];
      if (Math.hypot((p.x-last.x)*state.width, (p.y-last.y)*state.height) > Math.max(state.width,state.height)*.012) draft.push(p);
      const draftPath = svg.querySelector('#sketchDraft');
      if (draftPath) draftPath.setAttribute('d', `M ${draft.map(point => `${point.x*state.width} ${point.y*state.height}`).join(' L ')}`);
    });
    const stopDrawing = event => {
      if (!drawing) return;
      drawing = false;
      if (draft.length < 3) { feedback.textContent = t.invalid; return; }
      state.outline = draft; state.savedReference = false; draft = []; draw(); emit();
      if (event.pointerId != null && svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    };
    svg.addEventListener('pointerup', stopDrawing);
    svg.addEventListener('pointercancel', stopDrawing);

    root.querySelector('#sketchReferenceInput').onchange = async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const reference = await referenceImage(file);
        state.referenceFile = file;
        state.referenceName = file.name;
        state.referenceData = reference;
        state.savedReference = false;
        await callbacks.onReference?.(file);
        root.querySelector('.sketch-reference-name').textContent = file.name;
        hint.hidden = false; hint.textContent = t.source;
        draw(); emit();
      } catch (error) { feedback.textContent = error.message || t.invalid; }
    };
    root.querySelector('#saveSketch').onclick = async () => {
      if (state.outline && state.outline.length < 3) { feedback.textContent = t.invalid; return; }
      const text = makeDxf(state);
      try {
        const stored = await callbacks.onSave?.(new File([text], `laser-art-sketch-${Date.now()}.dxf`, { type: 'application/dxf' }));
        if (stored?.reference) {
          state.savedReference = stored.reference;
          feedback.textContent = `${t.saved}${stored.reference}`;
          draw();
          emit();
        }
      } catch (error) { feedback.textContent = error.message || t.invalid; }
    };
    setTool(activeTool);
    draw();
    return state;
  }

  function drawFoldedPreview(state, t) {
    const svg = document.getElementById('foldPreviewSvg');
    if (!svg) return;
    const bends = (state.bendLines || []).length;
    const angle = Math.max(1, Math.min(179, number(state.bendAngle, 90)));
    const rise = Math.max(3, Math.sin(angle * Math.PI / 180) * 46);
    const flange = (points, fill) => `<polygon points="${points}" fill="${fill}" stroke="#3d484b" stroke-width="1.5"/>`;
    const bendLine = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#4b9b8a" stroke-width="2" stroke-dasharray="5 3"/>`;
    const holes = state.holes.length ? ` · ${state.holes.length} × Ø${number(state.holeDiameter, 12)} mm` : '';
    const caption = bends ? `${angle}° · ${bends} ${t.bendsWord}${holes}` : `${t.flat}${holes}`;
    svg.innerHTML = `<defs><linearGradient id="foldSteel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b9c1c0"/><stop offset="1" stop-color="#697477"/></linearGradient></defs>
      ${flange('42,62 144,35 222,65 119,94', 'url(#foldSteel)')}
      ${bends >= 1 ? flange(`42,62 119,94 119,${94 + rise} 42,${62 + rise}`, '#7e898b') + bendLine(42, 62, 119, 94) : ''}
      ${bends >= 2 ? flange(`144,35 222,65 222,${65 + rise * .75} 144,${35 + rise * .75}`, '#a3acad') + bendLine(144, 35, 222, 65) : ''}
      <text x="12" y="153" fill="var(--text2)" font-size="10">${escapeHtml(caption)}</text>`;
  }

  async function referenceImage(file) {
    let canvas;
    if (/\.pdf$/i.test(file.name)) {
      const pdfjs = await import('https://esm.sh/pdfjs-dist@4.10.38/build/pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs';
      const pdfDocument = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const page = await pdfDocument.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(1.25, 1600 / base.width, 1200 / base.height) });
      canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    } else {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / bitmap.width, 1200 / bitmap.height);
      canvas = document.createElement('canvas');
      canvas.width = Math.ceil(bitmap.width * scale); canvas.height = Math.ceil(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
    }
    return canvas.toDataURL('image/png');
  }

  window.SketchBuilder = { mount };
})();
