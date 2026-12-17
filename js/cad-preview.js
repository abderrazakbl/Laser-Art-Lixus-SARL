/* Browser-only CAD preview. STEP tessellation is performed locally with Open CASCADE. */
(function () {
  const THREE_URL = 'https://esm.sh/three@0.165.0';
  const CONTROLS_URL = 'https://esm.sh/three@0.165.0/examples/jsm/controls/OrbitControls.js';
  const DXF_URL = 'https://esm.sh/dxf-parser@1.1.2?bundle';
  const OCCT_BASE = 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/';
  let current = null;
  let generation = 0;

  const messages = {
    fr: { loading: 'Analyse du fichier et préparation de la vue…', failed: 'Aperçu indisponible. Vérifiez le format du fichier ou votre connexion.', dxf: 'DXF · contours épaissis pour une lecture en 3D', step: 'STEP · géométrie 3D du fichier', help: 'Glisser pour tourner · molette pour zoomer', empty: 'Aucune géométrie exploitable dans ce fichier.' },
    en: { loading: 'Reading file and preparing the preview…', failed: 'Preview unavailable. Check the file format or your connection.', dxf: 'DXF · contours given depth for 3D viewing', step: 'STEP · 3D geometry from file', help: 'Drag to rotate · scroll to zoom', empty: 'No usable geometry found in this file.' },
    ar: { loading: 'جارٍ تحليل الملف وتجهيز العرض…', failed: 'تعذر عرض الملف. تحقق من الصيغة أو الاتصال.', dxf: 'DXF · إظهار سماكة افتراضية للمعاينة ثلاثية الأبعاد', step: 'STEP · هندسة ثلاثية الأبعاد من الملف', help: 'اسحب للتدوير · مرر للتكبير', empty: 'لم يتم العثور على هندسة قابلة للعرض.' }
  };

  function dispose() {
    if (!current) return;
    cancelAnimationFrame(current.frame);
    current.resize?.disconnect();
    current.controls?.dispose();
    current.renderer?.dispose();
    current.scene?.traverse(obj => {
      obj.geometry?.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
      else obj.material?.dispose();
    });
    current.renderer?.domElement.remove();
    current = null;
  }

  function loadOcct() {
    if (window.occtimportjs) return Promise.resolve(window.occtimportjs);
    if (window._occtImportPromise) return window._occtImportPromise;
    window._occtImportPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = OCCT_BASE + 'occt-import-js.js';
      script.onload = () => window.occtimportjs ? resolve(window.occtimportjs) : reject(new Error('Open CASCADE loader unavailable'));
      script.onerror = () => reject(new Error('Open CASCADE library could not be loaded'));
      document.head.appendChild(script);
    });
    return window._occtImportPromise;
  }

  async function loadModel(file, THREE) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'dxf') {
      const [{ default: DxfParser }] = await Promise.all([import(DXF_URL)]);
      const parsed = new DxfParser().parseSync(await file.text());
      const paths = dxfPaths(parsed);
      const unitCode = Number(parsed.header?.$INSUNITS);
      const unitsToMm = dxfUnitsToMm(unitCode);
      return { kind: 'dxf', paths, unitsToMm, analysis: analyzeDxf(paths, unitsToMm, unitCode > 0), label: 'DXF' };
    }
    if (ext === 'step' || ext === 'stp') {
      const factory = await loadOcct();
      const occt = await factory({ locateFile: path => OCCT_BASE + path });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = occt.ReadStepFile(bytes, { linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', linearDeflection: 0.1, angularDeflection: 0.5 });
      if (!result || result.success === false || !result.meshes?.length) throw new Error('Empty STEP model');
      const group = new THREE.Group();
      result.meshes.forEach(item => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(item.attributes.position.array, 3));
        if (item.attributes.normal?.array) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(item.attributes.normal.array, 3));
        if (item.index?.array) geometry.setIndex(item.index.array);
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
        const color = item.color ? new THREE.Color(item.color[0], item.color[1], item.color[2]) : new THREE.Color('#aeb6b8');
        const material = new THREE.MeshStandardMaterial({ color, metalness: 0.62, roughness: 0.34, side: THREE.DoubleSide });
        group.add(new THREE.Mesh(geometry, material));
      });
      const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3()).toArray().sort((a, b) => b - a);
      let features = null;
      try { features = analyzeStep(new TextDecoder().decode(bytes), size); } catch (error) { console.warn('STEP analysis:', error); }
      return {
        kind: 'step', object: group, label: 'STEP',
        analysis: Object.assign({ width: Number(size[0].toFixed(1)), height: Number(size[1].toFixed(1)), perimeter: null, holes: null, bends: null, threads: null, source: 'STEP', approximate: true, unitsKnown: true }, features || {})
      };
    }
    throw new Error('Unsupported preview format');
  }

  /* ---------- shared helpers ---------- */
  // Bend allowance K-factor (position of the neutral fibre in the thickness). 0.33 matches the
  // workshop's own flat patterns for steel; change it here if your press brake tooling differs.
  const K_FACTOR = 0.33;
  // Standard metric tap-drill diameters: a round hole of this size is probably meant to be tapped.
  const TAP_DRILLS = [['M2', 1.6], ['M2.5', 2.05], ['M3', 2.5], ['M4', 3.3], ['M5', 4.2], ['M6', 5], ['M8', 6.8], ['M10', 8.5], ['M12', 10.2]];
  const matchTapDrill = diameter => TAP_DRILLS.find(([, drill]) => Math.abs(diameter - drill) <= 0.06)?.[0] || null;
  const BEND_LAYER = /BEND|PLI|FOLD|BIEG|CREASE|KANT/i;
  // Annotation and marking layers are not cut through (dimensions, title block, engraving).
  const NOTE_LAYER = /DIM|COTE|COTA|TEXT|TITLE|ANNO|NOTE|CARTOUCHE|BORDER|FRAME|CADRE|HATCH|DEFPOINTS|ENGRAV|GRAV|ETCH|MARK|SCRIBE/i;
  const THREAD_LAYER = /TAP|THREAD|TARAUD|FILET|GEWINDE/i;

  function dxfPaths(data) {
    const paths = [];
    const push = (pts, closed, entityType, layer, extra = {}) => { if (pts.length > 1) paths.push(Object.assign({ pts, closed, entityType, layer: layer || '' }, extra)); };
    const arcPoints = (cx, cy, radius, start, sweep) => {
      const count = Math.max(12, Math.ceil(Math.abs(sweep) * 12));
      return Array.from({ length: count + 1 }, (_, i) => {
        const a = start + sweep * i / count;
        return { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
      });
    };
    // Polyline segment with a bulge (arc): returns the points from a (included) to b (excluded).
    const bulgeSegment = (a, b, bulge) => {
      const chord = Math.hypot(b.x - a.x, b.y - a.y);
      if (!bulge || !chord) return [a];
      const theta = 4 * Math.atan(bulge);
      const r = chord / (2 * Math.sin(theta / 2));
      const d = r * Math.cos(theta / 2);
      const ux = -(b.y - a.y) / chord, uy = (b.x - a.x) / chord;
      const cx = (a.x + b.x) / 2 + ux * d, cy = (a.y + b.y) / 2 + uy * d;
      return arcPoints(cx, cy, Math.abs(r), Math.atan2(a.y - cy, a.x - cx), theta).slice(0, -1);
    };
    (data.entities || []).forEach(entity => {
      const layer = entity.layer || '';
      if (entity.type === 'LINE') {
        const a = entity.vertices?.[0] || entity.start, b = entity.vertices?.[1] || entity.end;
        if (a && b) push([{ x: a.x, y: a.y }, { x: b.x, y: b.y }], false, 'LINE', layer);
      } else if (entity.type === 'CIRCLE' && entity.center) {
        push(arcPoints(entity.center.x, entity.center.y, entity.radius, 0, Math.PI * 2), true, 'CIRCLE', layer, { circle: { cx: entity.center.x, cy: entity.center.y, r: entity.radius } });
      } else if (entity.type === 'ARC' && entity.center) {
        let sweep = entity.endAngle - entity.startAngle;
        if (sweep <= 0) sweep += Math.PI * 2;
        push(arcPoints(entity.center.x, entity.center.y, entity.radius, entity.startAngle, sweep), false, 'ARC', layer, { arc: { cx: entity.center.x, cy: entity.center.y, r: entity.radius, sweep } });
      } else if ((entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') && entity.vertices?.length > 1) {
        const v = entity.vertices, closed = Boolean(entity.shape || entity.closed);
        const pts = [];
        for (let i = 0; i < v.length; i++) {
          const next = v[i + 1] || (closed ? v[0] : null);
          if (next) pts.push(...bulgeSegment(v[i], next, v[i].bulge));
          else pts.push({ x: v[i].x, y: v[i].y });
        }
        push(pts.map(p => ({ x: p.x, y: p.y })), closed, 'POLYLINE', layer);
      } else if (entity.type === 'SPLINE') {
        const pts = (entity.fitPoints?.length ? entity.fitPoints : entity.controlPoints) || [];
        push(pts.map(p => ({ x: p.x, y: p.y })), Boolean(entity.closed), 'SPLINE', layer);
      } else if (entity.type === 'ELLIPSE' && entity.center && entity.majorAxisEndPoint) {
        const major = entity.majorAxisEndPoint, ratio = entity.axisRatio || 1;
        const start = entity.startAngle || 0;
        let end = entity.endAngle ?? Math.PI * 2;
        if (end <= start) end += Math.PI * 2;
        const count = Math.max(24, Math.ceil((end - start) * 12));
        const pts = Array.from({ length: count + 1 }, (_, i) => {
          const t = start + (end - start) * i / count;
          return { x: entity.center.x + major.x * Math.cos(t) - major.y * ratio * Math.sin(t), y: entity.center.y + major.y * Math.cos(t) + major.x * ratio * Math.sin(t) };
        });
        push(pts, Math.abs(end - start - Math.PI * 2) < 1e-6, 'ELLIPSE', layer);
      }
    });
    return paths;
  }

  function pathLength(path) {
    let total = 0;
    const segments = path.closed ? path.pts.length : path.pts.length - 1;
    for (let i = 0; i < segments; i++) {
      const a = path.pts[i], b = path.pts[(i + 1) % path.pts.length];
      total += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return total;
  }

  function boundsOf(points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    points.forEach(p => { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; });
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }

  function analyzeDxf(paths, unitsToMm = 1, unitsKnown = false) {
    if (!paths.length) return null;
    const layerOf = path => String(path.layer || '');
    const bendPaths = paths.filter(path => BEND_LAYER.test(layerOf(path)));
    const geometric = paths.filter(path => !BEND_LAYER.test(layerOf(path)) && !NOTE_LAYER.test(layerOf(path)));

    // Tapped holes: cosmetic thread arcs (about 3/4 of a circle around a smaller drill circle),
    // circles on a thread layer, or round holes at a standard tap-drill diameter.
    const circles = geometric.filter(path => path.circle);
    const cosmetic = new Set();
    const threads = new Map();
    const addThread = (circle, size) => {
      const key = `${Math.round(circle.cx * unitsToMm * 10)}:${Math.round(circle.cy * unitsToMm * 10)}`;
      if (!threads.has(key)) threads.set(key, size || matchTapDrill(circle.r * 2 * unitsToMm) || '?');
    };
    geometric.filter(path => path.arc).forEach(path => {
      const { cx, cy, r, sweep } = path.arc;
      const degrees = sweep * 180 / Math.PI;
      if (degrees < 200 || degrees > 330) return;
      const drill = circles.find(c => Math.hypot(c.circle.cx - cx, c.circle.cy - cy) < r * 0.02 && c.circle.r < r && c.circle.r > r * 0.7);
      if (drill) { cosmetic.add(path); addThread(drill.circle, `M${Number((r * 2 * unitsToMm).toFixed(1))}`); }
    });
    geometric.forEach(path => {
      if (!THREAD_LAYER.test(layerOf(path))) return;
      if (path.circle) addThread(path.circle);
      else cosmetic.add(path);
    });
    const cutPaths = geometric.filter(path => !cosmetic.has(path));
    if (!cutPaths.length) return null;
    cutPaths.filter(path => path.circle).forEach(path => { const size = matchTapDrill(path.circle.r * 2 * unitsToMm); if (size) addThread(path.circle, size); });

    const box = boundsOf(cutPaths.flatMap(path => path.pts));
    const perimeter = cutPaths.reduce((total, path) => total + pathLength(path), 0);

    // Closed contours: closed entities plus chains of open lines/arcs that close on themselves.
    const tolerance = Math.max(box.width, box.height, 1) * 1e-4;
    const pointKey = point => `${Math.round(point.x / tolerance)}:${Math.round(point.y / tolerance)}`;
    const parent = new Map();
    const find = key => { while (parent.get(key) !== key) { parent.set(key, parent.get(parent.get(key))); key = parent.get(key); } return key; };
    const union = (a, b) => { if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b); parent.set(find(a), find(b)); };
    const degree = new Map();
    const openPaths = cutPaths.filter(path => !path.closed);
    openPaths.forEach(path => {
      const a = pointKey(path.pts[0]), b = pointKey(path.pts[path.pts.length - 1]);
      union(a, b);
      degree.set(a, (degree.get(a) || 0) + 1);
      degree.set(b, (degree.get(b) || 0) + 1);
    });
    const chains = new Map();
    openPaths.forEach(path => {
      const root = find(pointKey(path.pts[0]));
      if (!chains.has(root)) chains.set(root, []);
      chains.get(root).push(path);
    });
    const loops = cutPaths.filter(path => path.closed).map(path => boundsOf(path.pts));
    chains.forEach(chain => {
      const keys = chain.flatMap(path => [pointKey(path.pts[0]), pointKey(path.pts[path.pts.length - 1])]);
      if (keys.every(key => degree.get(key) === 2)) loops.push(boundsOf(chain.flatMap(path => path.pts)));
    });
    const near = (a, b) => Math.abs(a - b) <= Math.max(box.width, box.height) * 0.01;
    const hasOuter = loops.some(loop => near(loop.minX, box.minX) && near(loop.maxX, box.maxX) && near(loop.minY, box.minY) && near(loop.maxY, box.maxY));
    const holes = loops.length ? Math.max(0, loops.length - (hasOuter ? 1 : 0)) : null;

    // Bend lines: collinear segments on bend layers count as one bend.
    const bendLines = new Set();
    bendPaths.forEach(path => {
      const a = path.pts[0], b = path.pts[path.pts.length - 1];
      let angle = Math.atan2(b.y - a.y, b.x - a.x);
      if (angle < 0) angle += Math.PI;
      if (angle >= Math.PI - 1e-6) angle -= Math.PI;
      const offset = (a.x * -Math.sin(angle) + a.y * Math.cos(angle)) * unitsToMm;
      bendLines.add(`${Math.round(angle * 360 / Math.PI)}:${Math.round(offset * 2)}`);
    });

    const endpoints = new Map();
    const segmentKeys = new Set();
    let duplicateSegments = 0;
    const fineKey = point => `${Math.round(point.x / (tolerance / 100))}:${Math.round(point.y / (tolerance / 100))}`;
    cutPaths.forEach(path => {
      if (!path.closed) [path.pts[0], path.pts[path.pts.length - 1]].forEach(point => { const key = pointKey(point); endpoints.set(key, (endpoints.get(key) || 0) + 1); });
      if (path.entityType === 'LINE' || path.entityType === 'POLYLINE') {
        const segments = path.closed ? path.pts.length : path.pts.length - 1;
        for (let i = 0; i < segments; i++) {
          const a = fineKey(path.pts[i]), b = fineKey(path.pts[(i + 1) % path.pts.length]);
          const key = a < b ? `${a}|${b}` : `${b}|${a}`;
          if (segmentKeys.has(key)) duplicateSegments++;
          segmentKeys.add(key);
        }
      }
    });
    return {
      width: Number((box.width * unitsToMm).toFixed(1)), height: Number((box.height * unitsToMm).toFixed(1)),
      perimeter: Number((perimeter * unitsToMm).toFixed(1)), holes,
      bends: bendLines.size, threads: threads.size, threadSizes: [...threads.values()],
      source: 'DXF', approximate: true, entityCount: paths.length, unitsKnown,
      openEnds: [...endpoints.values()].filter(count => count === 1).length,
      duplicateSegments, circleDiameters: cutPaths.filter(path => path.circle).map(path => path.circle.r * 2 * unitsToMm)
    };
  }

  /* ---------- STEP B-rep analysis: reads the exact faces, edges and surfaces from the STEP text ---------- */
  function parseStepEntities(text) {
    const start = text.indexOf('DATA;');
    const end = text.lastIndexOf('ENDSEC;');
    const data = text.slice(start >= 0 ? start + 5 : 0, end > start ? end : text.length);
    const entities = new Map();
    let i = 0;
    while (i < data.length) {
      const hash = data.indexOf('#', i);
      if (hash < 0) break;
      let j = hash + 1;
      while (j < data.length && data.charCodeAt(j) >= 48 && data.charCodeAt(j) <= 57) j++;
      let k = j;
      while (k < data.length && data.charCodeAt(k) <= 32) k++;
      if (j === hash + 1 || data[k] !== '=') { i = j; continue; }
      let m = k + 1, quoted = false;
      for (; m < data.length; m++) {
        const c = data[m];
        if (c === "'") quoted = !quoted;
        else if (c === ';' && !quoted) break;
      }
      const body = data.slice(k + 1, m).trim();
      const paren = body.indexOf('(');
      if (paren > 0) entities.set(Number(data.slice(hash + 1, j)), { type: body.slice(0, paren).trim().toUpperCase(), raw: body.slice(paren) });
      else if (paren === 0) entities.set(Number(data.slice(hash + 1, j)), { type: 'COMPLEX', raw: body });
      i = m + 1;
    }
    return entities;
  }

  function parseStepArgs(raw) {
    let i = 0;
    const skip = () => { while (i < raw.length && raw.charCodeAt(i) <= 32) i++; };
    const value = () => {
      skip();
      const c = raw[i];
      if (c === '(') {
        i++;
        const list = [];
        skip();
        if (raw[i] === ')') { i++; return list; }
        while (i < raw.length) {
          list.push(value());
          skip();
          if (raw[i] === ',') { i++; continue; }
          if (raw[i] === ')') i++;
          break;
        }
        return list;
      }
      if (c === "'") {
        let text = '';
        i++;
        while (i < raw.length) {
          if (raw[i] === "'") { if (raw[i + 1] === "'") { text += "'"; i += 2; continue; } i++; break; }
          text += raw[i++];
        }
        return text;
      }
      if (c === '#') {
        let j = i + 1;
        while (j < raw.length && raw.charCodeAt(j) >= 48 && raw.charCodeAt(j) <= 57) j++;
        const ref = { ref: Number(raw.slice(i + 1, j)) };
        i = j;
        return ref;
      }
      if (c === '.') {
        const j = raw.indexOf('.', i + 1);
        const word = raw.slice(i + 1, j);
        i = j + 1;
        return word === 'T' ? true : word === 'F' ? false : word;
      }
      let j = i;
      while (j < raw.length && raw[j] !== ',' && raw[j] !== ')' && raw[j] !== '(') j++;
      const token = raw.slice(i, j).trim();
      i = j;
      if (raw[i] === '(') { const inner = value(); return { typed: token, value: inner.length === 1 ? inner[0] : inner }; }
      if (token === '$' || token === '*') return null;
      const number = Number(token);
      return token !== '' && Number.isFinite(number) ? number : token;
    };
    return value();
  }

  function stepLengthScale(entities) {
    for (const entity of entities.values()) {
      if (entity.type !== 'COMPLEX' || !entity.raw.includes('LENGTH_UNIT')) continue;
      if (/CONVERSION_BASED_UNIT\s*\(\s*'(INCH|INCHES|IN)'/i.test(entity.raw)) return 25.4;
      if (/CONVERSION_BASED_UNIT\s*\(\s*'(FOOT|FEET|FT)'/i.test(entity.raw)) return 304.8;
      const match = entity.raw.match(/SI_UNIT\s*\(\s*([^,]*?)\s*,\s*\.METRE\.\s*\)/);
      if (match) return ({ '.MILLI.': 1, '.CENTI.': 10, '.DECI.': 100, '$': 1000, '.MICRO.': 0.001, '.KILO.': 1e6 })[match[1]] ?? 1;
    }
    return 1;
  }

  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    unit: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  };

  /* Flat blank size of a STEP sheet-metal part: unfold every flange around its bend into the plane of
     the main face (bend length taken on the neutral fibre, see K_FACTOR), then fit the smallest enclosing rectangle. */
  function flatPatternSize({ faces, edgeFaces, edgeOf, bends, seed, thickness }) {
    const rotation = (axis, angle) => {
      const [x, y, z] = axis, c = Math.cos(angle), s = Math.sin(angle), C = 1 - c;
      return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
    };
    const apply = (M, p) => V.add([V.dot(M.R[0], p), V.dot(M.R[1], p), V.dot(M.R[2], p)], M.t);
    const compose = (A, B) => ({ R: A.R.map(row => [0, 1, 2].map(j => row[0] * B.R[0][j] + row[1] * B.R[1][j] + row[2] * B.R[2][j])), t: apply(A, B.t) });
    const identity = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };
    const bendOfFace = new Map();
    bends.forEach(bend => bend.faces.forEach(face => bendOfFace.set(face.index, bend)));
    const alongAxis = (edge, axis) => edge.curve.kind === 'line' && Math.abs(V.dot(V.unit(V.sub(edge.p2, edge.p1)), axis)) > 0.999;

    const transforms = new Map([[seed.index, identity]]);
    const queue = [seed.index];
    while (queue.length) {
      const planeIndex = queue.shift();
      const toFlat = transforms.get(planeIndex);
      faces[planeIndex].edges.forEach(edgeId => {
        const first = edgeOf(edgeId);
        (edgeFaces.get(edgeId) || []).forEach(cylIndex => {
          const bend = bendOfFace.get(cylIndex);
          if (!bend) return;
          const cylinder = faces[cylIndex];
          const axis = cylinder.cyl.axis, origin = cylinder.surface.o;
          if (!alongAxis(first, axis)) return;
          const radial = p => { const v = V.sub(p, origin); return V.sub(v, V.mul(axis, V.dot(v, axis))); };
          const w1 = radial(first.p1);
          // Leave the bend on the same side of the sheet (same radius), through its other tangent edge.
          bend.faces.filter(face => Math.abs(face.cyl.r - cylinder.cyl.r) < 0.005).forEach(face => face.edges.forEach(otherId => {
            const second = edgeOf(otherId);
            if (otherId === edgeId || !alongAxis(second, axis)) return;
            (edgeFaces.get(otherId) || []).forEach(nextIndex => {
              if (transforms.has(nextIndex) || faces[nextIndex].surface.kind !== 'plane') return;
              const w2 = radial(second.p1);
              const angle = Math.atan2(V.dot(axis, V.cross(w2, w1)), V.dot(w2, w1));
              if (Math.abs(angle) < 1e-3) return;
              let direction = V.unit(V.cross(axis, w1));
              if (V.dot(direction, V.sub(w2, w1)) < 0) direction = V.mul(direction, -1);
              const R = rotation(axis, angle);
              const flatLength = (bend.radius + K_FACTOR * thickness) * Math.abs(angle);
              const unfold = { R, t: V.add(V.sub(origin, apply({ R, t: [0, 0, 0] }, origin)), V.mul(direction, flatLength)) };
              transforms.set(nextIndex, compose(toFlat, unfold));
              queue.push(nextIndex);
            });
          }));
        });
      });
    }

    const normal = seed.surface.n;
    const helper = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const b1 = V.unit(V.cross(normal, helper)), b2 = V.cross(normal, b1);
    const points = [];
    transforms.forEach((toFlat, index) => faces[index].edges.forEach(edgeId => {
      const edge = edgeOf(edgeId);
      const samples = [edge.p1, edge.p2];
      if (edge.curve.kind === 'circle' && edge.sweep > 0) {
        const start = V.sub(edge.p1, edge.curve.o);
        const steps = Math.max(4, Math.ceil(edge.sweep / (Math.PI / 18)));
        for (let k = 1; k < steps; k++) {
          const R = rotation(edge.curve.axis, (edge.same ? 1 : -1) * edge.sweep * k / steps);
          samples.push(V.add(edge.curve.o, [V.dot(R[0], start), V.dot(R[1], start), V.dot(R[2], start)]));
        }
      }
      samples.forEach(p => { const q = apply(toFlat, p); points.push([V.dot(q, b1), V.dot(q, b2)]); });
    }));
    if (points.length < 3) return null;

    // Convex hull (monotone chain), then the minimum-area enclosing rectangle over hull edge directions.
    const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const out = []; list.forEach(p => { while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop(); out.push(p); }); out.pop(); return out; };
    const hull = half(sorted).concat(half(sorted.slice().reverse()));
    let best = null;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-9) continue;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      hull.forEach(p => { const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux; minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v); });
      const w = maxU - minU, h = maxV - minV;
      if (!best || w * h < best.w * best.h - 1e-6) best = { w, h };
    }
    if (!best) return null;
    return { width: Number(Math.max(best.w, best.h).toFixed(1)), height: Number(Math.min(best.w, best.h).toFixed(1)) };
  }

  function analyzeStep(text, meshSize = []) {
    const entities = parseStepEntities(text);
    const scale = stepLengthScale(entities);
    const cache = new Map();
    const args = id => {
      if (!cache.has(id)) {
        const entity = entities.get(id);
        let parsed = null;
        if (entity && entity.type !== 'COMPLEX') { try { parsed = parseStepArgs(entity.raw); } catch { parsed = null; } }
        cache.set(id, parsed);
      }
      return cache.get(id);
    };
    const typeOf = id => entities.get(id)?.type;
    const refOf = value => (value && typeof value === 'object' && 'ref' in value) ? value.ref : null;
    const coords = id => { const list = args(id)?.[1]; return Array.isArray(list) ? [Number(list[0]) || 0, Number(list[1]) || 0, Number(list[2]) || 0] : null; };
    const point = id => { const c = coords(id); return c ? V.mul(c, scale) : null; };
    const direction = id => { const c = coords(id); return c ? V.unit(c) : null; };
    const placement = id => {
      const a = args(id);
      if (!a) return null;
      return { o: point(refOf(a[1])) || [0, 0, 0], z: (a[2] && direction(refOf(a[2]))) || [0, 0, 1] };
    };
    const curveOf = id => {
      const type = typeOf(id), a = args(id);
      if (!a) return { kind: 'other' };
      if (type === 'SURFACE_CURVE' || type === 'SEAM_CURVE') return curveOf(refOf(a[1]));
      if (type === 'LINE') return { kind: 'line' };
      if (type === 'CIRCLE') { const p = placement(refOf(a[1])); return { kind: 'circle', o: p.o, axis: p.z, r: Number(a[2]) * scale }; }
      if (type === 'ELLIPSE') { const p = placement(refOf(a[1])); return { kind: 'circle', o: p.o, axis: p.z, r: (Number(a[2]) + Number(a[3])) / 2 * scale }; }
      if (type && type.startsWith('B_SPLINE_CURVE') && Array.isArray(a[2])) return { kind: 'spline', pts: a[2].map(item => point(refOf(item))).filter(Boolean) };
      return { kind: 'other' };
    };
    const edgeCache = new Map();
    const edgeOf = id => {
      if (edgeCache.has(id)) return edgeCache.get(id);
      const a = args(id);
      let edge = null;
      if (a && typeOf(id) === 'EDGE_CURVE') {
        const v1 = refOf(a[1]), v2 = refOf(a[2]);
        const p1 = point(refOf(args(v1)?.[1])), p2 = point(refOf(args(v2)?.[1]));
        const curve = curveOf(refOf(a[3]));
        const same = a[4] !== false;
        if (p1 && p2) {
          const chord = V.len(V.sub(p2, p1));
          const closed = v1 === v2 || chord < 1e-7;
          let length = chord, sweep = 0;
          if (curve.kind === 'circle') {
            if (closed) sweep = Math.PI * 2;
            else {
              const u1 = V.sub(p1, curve.o), u2 = V.sub(p2, curve.o);
              const w1 = V.sub(u1, V.mul(curve.axis, V.dot(u1, curve.axis))), w2 = V.sub(u2, V.mul(curve.axis, V.dot(u2, curve.axis)));
              let theta = Math.atan2(V.dot(V.cross(w1, w2), curve.axis), V.dot(w1, w2));
              if (theta <= 1e-9) theta += Math.PI * 2;
              sweep = same ? theta : Math.PI * 2 - theta;
            }
            length = curve.r * sweep;
          } else if (curve.kind === 'spline' && curve.pts.length > 1) {
            let polygon = 0;
            for (let i = 1; i < curve.pts.length; i++) polygon += V.len(V.sub(curve.pts[i], curve.pts[i - 1]));
            length = closed ? polygon : (polygon + chord) / 2;
          }
          edge = { p1, p2, length, sweep, curve, same };
        }
      }
      edgeCache.set(id, edge);
      return edge;
    };

    // Faces with their surface and edge loops.
    const faces = [];
    const edgeFaces = new Map();
    for (const [id, entity] of entities) {
      if (entity.type !== 'ADVANCED_FACE' && entity.type !== 'FACE_SURFACE') continue;
      const a = args(id);
      if (!a) continue;
      const surfaceId = refOf(a[2]);
      const surfaceArgs = args(surfaceId);
      const surfaceType = typeOf(surfaceId);
      let surface = { kind: 'other' };
      if (surfaceType === 'PLANE' && surfaceArgs) { const p = placement(refOf(surfaceArgs[1])); surface = { kind: 'plane', o: p.o, n: p.z }; }
      else if (surfaceType === 'CYLINDRICAL_SURFACE' && surfaceArgs) { const p = placement(refOf(surfaceArgs[1])); surface = { kind: 'cyl', o: p.o, axis: p.z, r: Number(surfaceArgs[2]) * scale }; }
      const face = { index: faces.length, surface, loops: [], edges: [] };
      (a[1] || []).forEach(boundRef => {
        const loopId = refOf(args(refOf(boundRef))?.[1]);
        if (typeOf(loopId) !== 'EDGE_LOOP') return;
        const loop = [];
        (args(loopId)?.[1] || []).forEach(orientedRef => {
          const edgeId = refOf(args(refOf(orientedRef))?.[3]);
          if (edgeId == null || !edgeOf(edgeId)) return;
          loop.push(edgeId);
          face.edges.push(edgeId);
          if (!edgeFaces.has(edgeId)) edgeFaces.set(edgeId, []);
          edgeFaces.get(edgeId).push(face.index);
        });
        if (loop.length) face.loops.push(loop);
      });
      faces.push(face);
    }
    if (!faces.length) return null;

    // Group cylinders that share an axis: bends (inner + outer radius), round holes, or fillets.
    const groups = [];
    faces.filter(face => face.surface.kind === 'cyl').forEach(face => {
      let axis = face.surface.axis;
      const sign = Math.abs(axis[0]) > 1e-6 ? Math.sign(axis[0]) : Math.abs(axis[1]) > 1e-6 ? Math.sign(axis[1]) : Math.sign(axis[2]) || 1;
      axis = V.mul(axis, sign);
      const foot = V.sub(face.surface.o, V.mul(axis, V.dot(face.surface.o, axis)));
      let sweep = 0, lo = Infinity, hi = -Infinity;
      face.edges.forEach(edgeId => {
        const edge = edgeOf(edgeId);
        [edge.p1, edge.p2].forEach(p => { const h = V.dot(p, axis); if (h < lo) lo = h; if (h > hi) hi = h; });
        if (edge.curve.kind === 'circle' && V.len(V.cross(edge.curve.axis, axis)) < 1e-3 && Math.abs(edge.curve.r - face.surface.r) < 0.01) sweep = Math.max(sweep, edge.sweep);
      });
      face.cyl = { axis, foot, r: face.surface.r, sweep, lo, hi };
      let group = groups.find(g => V.len(V.cross(g.axis, axis)) < 1e-3 && V.len(V.sub(g.foot, foot)) < 0.01);
      if (!group) { group = { axis, foot, faces: [] }; groups.push(group); }
      group.faces.push(face);
    });
    const bendCandidates = [], roundHoles = [];
    groups.forEach(group => {
      const radii = [];
      group.faces.forEach(face => { if (!radii.some(r => Math.abs(r - face.cyl.r) < 0.005)) radii.push(face.cyl.r); });
      radii.sort((a, b) => a - b);
      const sweepAt = r => Math.min(Math.PI * 2, group.faces.filter(face => Math.abs(face.cyl.r - r) < 0.005).reduce((sum, face) => sum + face.cyl.sweep, 0));
      const maxSweep = Math.max(...radii.map(sweepAt));
      if (radii.length >= 2 && maxSweep < Math.PI * 350 / 180) bendCandidates.push({ group, delta: radii[radii.length - 1] - radii[0], inner: radii[0] });
      else if (radii.every(r => sweepAt(r) >= Math.PI * 350 / 180)) roundHoles.push({ group, diameter: radii[0] * 2 });
    });

    // Sheet thickness: bend radius pairs give it exactly; otherwise the most common gap between parallel planes.
    const planes = faces.filter(face => face.surface.kind === 'plane');
    let thickness = null;
    if (bendCandidates.length) {
      const deltas = bendCandidates.map(c => c.delta).sort((a, b) => a - b);
      thickness = deltas[Math.floor(deltas.length / 2)];
    } else {
      const votes = new Map();
      for (let i = 0; i < planes.length; i++) {
        for (let j = i + 1; j < planes.length; j++) {
          const a = planes[i].surface, b = planes[j].surface;
          const parallel = V.dot(a.n, b.n);
          if (Math.abs(parallel) < 0.9995) continue;
          const gap = Math.abs(V.dot(V.sub(b.o, a.o), a.n));
          if (gap < 0.05) continue;
          const key = Math.round(gap * 100);
          votes.set(key, (votes.get(key) || 0) + Math.min(planes[i].edges.length, planes[j].edges.length));
        }
      }
      let best = 0;
      votes.forEach((weight, key) => { if (weight > best) { best = weight; thickness = key / 100; } });
      if (!thickness && meshSize.length === 3) thickness = meshSize[2];
    }
    if (!thickness) return null;
    const tolerance = Math.max(0.02, thickness * 0.03);

    // A bend is a coaxial pair of partial cylinders, about one thickness apart, running along the bend.
    const bends = [];
    bendCandidates.filter(c => Math.abs(c.delta - thickness) < Math.max(tolerance, thickness * 0.25)).forEach(candidate => {
      const sorted = candidate.group.faces.slice().sort((a, b) => a.cyl.lo - b.cyl.lo);
      let cluster = null;
      sorted.forEach(face => {
        if (face.cyl.hi - face.cyl.lo < thickness * 1.5) return;
        if (cluster && face.cyl.lo <= cluster.hi + thickness) { cluster.hi = Math.max(cluster.hi, face.cyl.hi); cluster.faces.push(face); cluster.sweep = Math.max(cluster.sweep, face.cyl.sweep); }
        else { cluster = { lo: face.cyl.lo, hi: face.cyl.hi, faces: [face], sweep: face.cyl.sweep, radius: candidate.inner }; bends.push(cluster); }
      });
    });

    // Skin faces = the two sides of the sheet; every other face is a cut edge (outline, holes, slots).
    // Start from the planar face with the most edges and its opposite face one thickness away,
    // then follow the sheet through the bends (tangent line edges running along each bend axis).
    const bendFaces = new Set();
    bends.forEach(bend => bend.faces.forEach(face => bendFaces.add(face.index)));
    const seed = planes.slice().sort((a, b) => b.edges.length - a.edges.length)[0];
    if (!seed) return { thickness: Number(thickness.toFixed(2)) };
    const partner = planes.filter(face => face !== seed && Math.abs(V.dot(face.surface.n, seed.surface.n)) > 0.9995
      && Math.abs(Math.abs(V.dot(V.sub(face.surface.o, seed.surface.o), seed.surface.n)) - thickness) <= tolerance)
      .sort((a, b) => b.edges.length - a.edges.length)[0];
    const skin = new Set();
    const queue = [seed, partner].filter(Boolean).map(face => face.index);
    queue.forEach(index => skin.add(index));
    while (queue.length) {
      const index = queue.shift();
      const face = faces[index];
      face.edges.forEach(edgeId => {
        const edge = edgeOf(edgeId);
        (edgeFaces.get(edgeId) || []).forEach(otherIndex => {
          if (skin.has(otherIndex)) return;
          const other = faces[otherIndex];
          const bendFace = bendFaces.has(index) ? face : bendFaces.has(otherIndex) ? other : null;
          if (!bendFace || edge.curve.kind !== 'line') return;
          // Tangent continuation: a straight edge parallel to the bend axis.
          const along = V.unit(V.sub(edge.p2, edge.p1));
          if (Math.abs(V.dot(along, bendFace.cyl.axis)) < 0.999) return;
          if (other.surface.kind !== 'plane' && !bendFaces.has(otherIndex)) return;
          skin.add(otherIndex);
          queue.push(otherIndex);
        });
      });
    }

    // Each cut edge appears twice (top and bottom of the sheet). Around a bend, both arcs are
    // replaced by the neutral-fibre length so the result matches the flat blank.
    const bendOf = new Map();
    bends.forEach(bend => bend.faces.forEach(face => bendOf.set(face.index, bend)));
    let cutLength = 0;
    edgeFaces.forEach((list, edgeId) => {
      if (list.length !== 2 || skin.has(list[0]) === skin.has(list[1])) return;
      const edge = edgeOf(edgeId);
      const bend = bendOf.get(skin.has(list[0]) ? list[0] : list[1]);
      cutLength += bend && edge.curve.kind === 'circle' ? (bend.radius + K_FACTOR * thickness) * edge.sweep : edge.length;
    });
    const innerLoops = [...skin].reduce((sum, index) => sum + Math.max(0, faces[index].loops.length - 1), 0);
    const flat = flatPatternSize({ faces, edgeFaces, edgeOf, bends, seed, thickness });
    const threadSizes = roundHoles.map(hole => matchTapDrill(hole.diameter)).filter(Boolean);
    return {
      ...(flat ? { width: flat.width, height: flat.height, foldedWidth: meshSize[0] ? Number(meshSize[0].toFixed(1)) : null, foldedHeight: meshSize[1] ? Number(meshSize[1].toFixed(1)) : null } : {}),
      thickness: Number(thickness.toFixed(2)),
      perimeter: Number((cutLength / 2).toFixed(1)),
      holes: Math.round(innerLoops / 2),
      bends: bends.length,
      bendAngles: bends.map(bend => Math.round(bend.sweep * 180 / Math.PI)),
      bendRadii: bends.map(bend => Number(bend.radius.toFixed(2))),
      threads: threadSizes.length, threadSizes,
      circleDiameters: roundHoles.map(hole => hole.diameter)
    };
  }

  function dxfUnitsToMm(code) {
    const units = { 1: 25.4, 2: 304.8, 3: 1609344, 4: 1, 5: 10, 6: 1000, 7: 1000000, 8: 0.0000254,
      9: 0.0254, 10: 914.4, 11: 1e-7, 12: 1e-6, 13: 0.001, 14: 100, 15: 10000, 16: 100000, 17: 1e9,
      18: 149597870700000, 19: 9.460730472e18, 20: 3.085677581e19, 21: 304.8006096, 22: 25.4000508,
      23: 914.4018288, 24: 1609347.218688 };
    return units[Number(code)] || 1;
  }

  function fitGroup(group, THREE) {
    const bounds = new THREE.Box3().setFromObject(group);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    if (![size.x, size.y, size.z].every(Number.isFinite)) return false;
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 6 / maxDim;
    group.position.copy(center).multiplyScalar(-scale);
    group.scale.setScalar(scale);
    return true;
  }

  function buildDxf(model, THREE) {
    const all = model.paths.flatMap(path => path.pts);
    if (!all.length) return null;
    const xs = all.map(p => p.x), ys = all.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const width = Math.max(maxX - minX, 0.001), height = Math.max(maxY - minY, 0.001), scale = 6 / Math.max(width, height);
    const group = new THREE.Group();
    const front = [], back = [], sides = [];
    const depth = Math.max(0.06, Math.min(0.22, 6 / Math.max(width, height) * 2.5));
    model.paths.forEach(({ pts, closed }) => {
      const normalized = pts.map(p => new THREE.Vector3((p.x - (minX + maxX) / 2) * scale, depth / 2, (p.y - (minY + maxY) / 2) * scale));
      const segments = closed ? normalized.length : normalized.length - 1;
      for (let i = 0; i < segments; i++) {
        const a = normalized[i], b = normalized[(i + 1) % normalized.length];
        front.push(a.x, a.y, a.z, b.x, b.y, b.z);
        back.push(a.x, -a.y, a.z, b.x, -b.y, b.z);
        sides.push(a.x, a.y, a.z, a.x, -a.y, a.z);
      }
    });
    const line = (arr, color, opacity = 1) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })));
    };
    line(front, '#f0a04b'); line(back, '#9ca7a9', 0.55); line(sides, '#d7dcda', 0.75);
    const unitsToMm = model.unitsToMm || 1;
    group.userData.bounds = { width: width * unitsToMm, height: height * unitsToMm };
    return group;
  }

  async function render(file, viewport, status, language = 'fr', onAnalysis = null) {
    const ticket = ++generation;
    dispose();
    const t = messages[language] || messages.fr;
    let model = null;
    status.textContent = t.loading;
    try {
      const THREE = await import(THREE_URL);
      const { OrbitControls } = await import(CONTROLS_URL);
      model = await loadModel(file, THREE);
      if (ticket !== generation || !viewport.isConnected) return;
      onAnalysis?.(model.analysis || null);
      let object = model.kind === 'dxf' ? buildDxf(model, THREE) : model.object;
      if (!object) throw new Error(t.empty);
      if (model.kind === 'step') fitGroup(object, THREE);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--surface2').trim() || '#222628');
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
      camera.position.set(8, 7, 9);
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.domElement.setAttribute('aria-label', `${model.label} 3D preview`);
      viewport.replaceChildren(renderer.domElement);
      if (model.analysis?.width > 0 && model.analysis?.height > 0) {
        const dimensionOverlay = document.createElement('div');
        dimensionOverlay.className = 'cad-dimension-overlay';
        const widthLabel = document.createElement('span');
        const heightLabel = document.createElement('span');
        widthLabel.textContent = `↔ ${model.analysis.width.toFixed(1)} mm`;
        heightLabel.textContent = `↕ ${model.analysis.height.toFixed(1)} mm`;
        dimensionOverlay.append(widthLabel, heightLabel);
        viewport.appendChild(dimensionOverlay);
      }
      scene.add(object);
      scene.add(new THREE.HemisphereLight(0xe4e9e9, 0x343b3e, 2.0));
      const key = new THREE.DirectionalLight(0xffe1bd, 3.2); key.position.set(4, 8, 5); scene.add(key);
      const rim = new THREE.DirectionalLight(0x9bb7c7, 1.6); rim.position.set(-5, 3, -4); scene.add(rim);
      const grid = new THREE.GridHelper(10, 20, 0x596164, 0x3e4547); grid.position.y = -0.5; scene.add(grid);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true; controls.dampingFactor = 0.075;
      controls.minDistance = 4; controls.maxDistance = 24;
      const resize = new ResizeObserver(() => {
        const width = viewport.clientWidth, height = viewport.clientHeight;
        if (!width || !height) return;
        renderer.setSize(width, height, false);
        camera.aspect = width / height; camera.updateProjectionMatrix();
      });
      resize.observe(viewport);
      const bounds = model.kind === 'dxf' ? object.userData.bounds : null;
      if (bounds) status.textContent = `${t.dxf} · ${bounds.width.toFixed(1)} × ${bounds.height.toFixed(1)} mm`;
      else status.textContent = t.step;
      let frame;
      const animate = () => { if (ticket !== generation) return; frame = requestAnimationFrame(animate); controls.update(); renderer.render(scene, camera); };
      animate();
      current = { scene, renderer, controls, resize, frame };
      viewport.parentElement.querySelector('.cad-help').textContent = t.help;
    } catch (error) {
      if (ticket !== generation || !viewport.isConnected) return;
      console.warn('CAD preview:', error);
      if (!model) onAnalysis?.(null);
      viewport.replaceChildren();
      status.textContent = error.message === t.empty ? t.empty : t.failed;
    }
  }

  window.CadPreview = {
    render,
    analyzeStep,
    dispose,
    setTheme() {
      if (current?.scene?.background) current.scene.background.set(getComputedStyle(document.documentElement).getPropertyValue('--surface2').trim());
    }
  };
})();
