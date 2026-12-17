/* =====================================================================
   SEVESO — categorie "Opslag gevaargoed"  (v2.1)
   - GEEN productgegevens in de app: de inventaris komt uit een PDF die je
     zelf importeert (of manueel invoert) en met "Opslaan" offline bewaard
     wordt (IndexedDB, sleutel 'seveso2').
   - Rondgang: per stof aanvinken "aangetroffen" + aantal kg corrigeren.
   - Seveso-berekening: sommatieregel per rubriek H, P, E, getoond als
     waarden (niet %) met de volledig uitgeschreven formule. Waarde < 1 =
     onder de drempel, >= 1 = drempel bereikt.
   - Totaal per VLAREM-rubriek (17.x).
   - Export naar PDF (A4 liggend) en Excel (met formules).
   Bron sommatieregel: FOD WASO, "Werkwijze voor het bepalen van de
   Sevesostatus van een onderneming".
   ===================================================================== */
const SEVESO = (() => {

  const STORE_KEY = 'seveso2';

  /* ---------------- Categorieën + drempels (ton) — Seveso III, bijlage 1 deel 1 ---------------- */
  const CATS = [
    { code: 'H1', r: 'H', ql: 5, qh: 20, label: 'Acute toxiciteit cat. 1 (alle blootstellingswegen)' },
    { code: 'H2', r: 'H', ql: 50, qh: 200, label: 'Acute toxiciteit cat. 2 (alle wegen) en cat. 3 (inhalatie)' },
    { code: 'H3', r: 'H', ql: 50, qh: 200, label: 'STOT SE cat. 1 (specifieke doelorgaantoxiciteit, eenmalig)' },
    { code: 'P1a', r: 'P', ql: 10, qh: 50, label: 'Ontplofbare stoffen: instabiel of afd. 1.1, 1.2, 1.3, 1.5, 1.6' },
    { code: 'P1b', r: 'P', ql: 50, qh: 200, label: 'Ontplofbare stoffen: afdeling 1.4' },
    { code: 'P2', r: 'P', ql: 10, qh: 50, label: 'Ontvlambare gassen cat. 1 of 2' },
    { code: 'P3a', r: 'P', ql: 150, qh: 500, label: 'Ontvlambare aerosolen (met ontvlambare gassen/vloeistoffen cat. 1)' },
    { code: 'P3b', r: 'P', ql: 5000, qh: 50000, label: 'Ontvlambare aerosolen (zonder die gassen/vloeistoffen)' },
    { code: 'P4', r: 'P', ql: 50, qh: 200, label: 'Oxiderende gassen cat. 1' },
    { code: 'P5a', r: 'P', ql: 10, qh: 50, label: 'Ontvlambare vloeistoffen cat. 1, of cat. 2/3 boven kookpunt bewaard' },
    { code: 'P5b', r: 'P', ql: 50, qh: 200, label: 'Ontvlambare vloeistoffen cat. 2/3 met bijzondere procesomstandigheden' },
    { code: 'P5c', r: 'P', ql: 5000, qh: 50000, label: 'Ontvlambare vloeistoffen cat. 2/3 (overige)' },
    { code: 'P6a', r: 'P', ql: 10, qh: 50, label: 'Zelfontledende stoffen / organische peroxiden type A of B' },
    { code: 'P6b', r: 'P', ql: 50, qh: 200, label: 'Zelfontledende stoffen / organische peroxiden type C t/m F' },
    { code: 'P7', r: 'P', ql: 50, qh: 200, label: 'Pyrofore vloeistoffen en vaste stoffen cat. 1' },
    { code: 'P8', r: 'P', ql: 50, qh: 200, label: 'Oxiderende vloeistoffen en vaste stoffen cat. 1, 2, 3' },
    { code: 'E1', r: 'E', ql: 100, qh: 200, label: 'Aquatisch milieu: acuut cat. 1 of chronisch cat. 1 (H400/H410)' },
    { code: 'E2', r: 'E', ql: 200, qh: 500, label: 'Aquatisch milieu: chronisch cat. 2 (H411)' },
    { code: 'O1', r: 'O', ql: 100, qh: 500, label: 'Stoffen met EUH014 (reageert heftig met water)' },
    { code: 'O2', r: 'O', ql: 100, qh: 500, label: 'Stoffen die met water ontvlambaar gas vormen, cat. 1 (H260)' },
    { code: 'O3', r: 'O', ql: 50, qh: 200, label: 'Stoffen met EUH029 (vormt giftig gas met water)' }
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c.code, c]));
  const RUBRICS = [
    { r: 'H', title: 'H — Gezondheidsgevaren' },
    { r: 'P', title: 'P — Fysische gevaren' },
    { r: 'E', title: 'E — Milieugevaren' },
    { r: 'O', title: 'O — Overige (enkel individueel getoetst)' }
  ];
  const RUB_NAME = { H: 'Gezondheidsgevaren', P: 'Fysische gevaren', E: 'Milieugevaren', O: 'Overige' };
  const GHS = [
    ['GHS01', 'Explosief'], ['GHS02', 'Ontvlambaar'], ['GHS03', 'Oxiderend'],
    ['GHS04', 'Gas onder druk'], ['GHS05', 'Bijtend'], ['GHS06', 'Giftig'],
    ['GHS07', 'Schadelijk/irriterend'], ['GHS08', 'Gezondheidsgevaar'], ['GHS09', 'Milieugevaarlijk']
  ];
  const MODES = { alle: 'Volledige inventaris', gevonden: 'Enkel aangetroffen' };

  /* ---------------- toestand ---------------- */
  let data = null;      // { items:[...], meta:{...} }
  let ui = { open: null, filter: '', show: 'alle', preview: null };
  let saveTimer = null;

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
  const nf = (v, d = 0) => (Number(v) || 0).toLocaleString('nl-BE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const nid = () => 'sv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const cmp = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'nl', { sensitivity: 'base', numeric: true });
  const today = () => new Date().toISOString().slice(0, 10);

  function emptyItem() {
    return { id: nid(), name: '', kg: 0, found: false, kgFound: null, vlarem: '', allH: '', ghs: [],
      cat: { H: [], P: [], E: [], O: [] }, sds: '', un: '', adr: '', vg: '', liters: null, opm: '',
      customRubric: '', customQL: null, customQH: null };
  }
  function normalize(it) {
    const o = Object.assign(emptyItem(), it);
    o.id = it.id || nid();
    o.cat = Object.assign({ H: [], P: [], E: [], O: [] }, it.cat || {});
    o.ghs = Array.isArray(it.ghs) ? it.ghs : [];
    o.kgFound = (it.kgFound === '' || it.kgFound === undefined) ? null : it.kgFound;
    return o;
  }
  function emptyData() { return { items: [], meta: { source: '', importedAt: '', mode: 'alle', datum: today(), door: '', opm: '', permit: {} } }; }

  async function load() {
    if (data) return data;
    const saved = await QHSE_DB.getSetting(STORE_KEY, null);
    if (saved && Array.isArray(saved.items)) {
      data = { items: saved.items.map(normalize), meta: Object.assign(emptyData().meta, saved.meta || {}) };
      if (!data.meta.permit || typeof data.meta.permit !== 'object') data.meta.permit = {};
    } else {
      data = emptyData();
    }
    // Opruimen: de eerste testversie (2.0) bewaarde de productlijst onder 'seveso' — die hoort niet meer in de app.
    try { const legacy = await QHSE_DB.getSetting('seveso', null); if (legacy) await QHSE_DB.setSetting('seveso', null); } catch (e) {}
    return data;
  }
  async function persist() { clearTimeout(saveTimer); await QHSE_DB.setSetting(STORE_KEY, data); }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { QHSE_DB.setSetting(STORE_KEY, data).catch(() => {}); }, 350); }
  const sorted = () => data.items.slice().sort(cmp);
  const byId = (id) => data.items.find(i => i.id === id);

  /* ---------------- hoeveelheden ---------------- */
  const effKg = (it) => (it.kgFound !== null && it.kgFound !== undefined && it.kgFound !== '') ? num(it.kgFound) : num(it.kg);
  const counted = (it, mode) => mode === 'gevonden' ? !!it.found : true;
  const usedKg = (it, mode) => counted(it, mode) ? effKg(it) : 0;

  /* ---------------- H-zinnen -> categorieën / GHS ---------------- */
  function hCodes(text) {
    return (String(text || '').toUpperCase().match(/EUH\s?\d{3}|H[\s,.]?\d{3}[A-Z]{0,2}/g) || []).map(x => x.replace(/[\s,.]/g, ''));
  }
  const hBase = (c) => c.startsWith('EUH') ? c : c.replace(/[A-Z]+$/, '');
  function suggest(text) {
    const codes = hCodes(text).map(hBase);
    const has = (...c) => c.some(x => codes.includes(x));
    const out = { H: [], P: [], E: [], O: [], notes: [] };
    if (has('H400', 'H410')) out.E.push('E1'); else if (has('H411')) out.E.push('E2');
    if (has('H370')) out.H.push('H3');
    if (has('H331')) out.H.push('H2');
    if (has('H300', 'H310', 'H330')) out.notes.push('H300/H310/H330: kies H1 (cat. 1) of H2 (cat. 2) volgens het SDS');
    if (has('H200', 'H201', 'H202', 'H203', 'H205')) out.P.push('P1a');
    if (has('H204')) out.P.push('P1b');
    if (has('H220', 'H221')) out.P.push('P2');
    if (has('H222', 'H223')) out.notes.push('H222/H223 (aerosol): kies P3a of P3b');
    if (has('H270')) out.P.push('P4');
    if (has('H224')) out.P.push('P5a');
    else if (has('H225', 'H226')) { out.P.push('P5c'); out.notes.push('H225/H226: standaard P5c; P5a/P5b indien boven kookpunt of onder bijzondere procesomstandigheden (hoge druk/temperatuur)'); }
    if (has('H240', 'H241')) out.P.push('P6a');
    if (has('H242')) out.P.push('P6b');
    if (has('H250')) out.P.push('P7');
    if (has('H271', 'H272')) out.P.push('P8');
    if (has('EUH014')) out.O.push('O1');
    if (has('H260')) out.O.push('O2');
    if (has('EUH029')) out.O.push('O3');
    return out;
  }
  const H2GHS = { H200: 1, H201: 1, H202: 1, H203: 1, H204: 1, H205: 1, H240: 1, H241: 1, H242: 1,
    H220: 2, H221: 2, H222: 2, H223: 2, H224: 2, H225: 2, H226: 2, H228: 2, H250: 2, H251: 2, H252: 2, H260: 2, H261: 2,
    H270: 3, H271: 3, H272: 3, H280: 4, H281: 4, H290: 5, H314: 5, H318: 5,
    H300: 6, H301: 6, H310: 6, H311: 6, H330: 6, H331: 6,
    H302: 7, H312: 7, H332: 7, H315: 7, H317: 7, H319: 7, H335: 7, H336: 7,
    H304: 8, H334: 8, H340: 8, H341: 8, H350: 8, H351: 8, H360: 8, H361: 8, H370: 8, H371: 8, H372: 8, H373: 8,
    H400: 9, H410: 9, H411: 9 };
  function ghsFromH(text) {
    const s = new Set();
    hCodes(text).map(hBase).forEach(c => { if (H2GHS[c]) s.add('GHS0' + H2GHS[c]); });
    return [...s].sort();
  }
  function applySuggest(it) {
    const sg = suggest(it.allH);
    ['H', 'P', 'E', 'O'].forEach(r => sg[r].forEach(c => { if (!it.cat[r].includes(c)) it.cat[r].push(c); }));
    ghsFromH(it.allH).forEach(g => { if (!it.ghs.includes(g)) it.ghs.push(g); });
    it.ghs.sort();
  }

  function warnings(it) {
    const w = [];
    const hasE = it.cat.E.length > 0;
    const g09 = it.ghs.includes('GHS09');
    if (hasE && !g09) w.push('Controleer SDS: E-categorie gekozen, maar GHS09 niet aangeduid.');
    if (g09 && !hasE && (it.name || it.kg)) w.push('Controleer SDS: GHS09 aangeduid, maar geen E1/E2 gekozen (H412 telt niet mee).');
    const sg = suggest(it.allH);
    ['H', 'P', 'E', 'O'].forEach(r => sg[r].forEach(c => { if (!it.cat[r].includes(c)) w.push('H-zinnen wijzen op ' + c + ' — niet aangevinkt.'); }));
    sg.notes.forEach(n => w.push(n));
    const anyCat = ['H', 'P', 'E', 'O'].some(r => it.cat[r].length);
    if (effKg(it) > 0 && !anyCat && !it.customRubric) w.push('Geen Seveso-categorie gekozen: deze stof telt niet mee in de berekening.');
    return w;
  }

  /* ---------------- berekening ---------------- */
  function lowest(codes) {
    let best = null;
    codes.forEach(c => { const k = CAT[c]; if (k && (!best || k.ql < best.ql || (k.ql === best.ql && k.qh < best.qh))) best = k; });
    return best;
  }
  const vlaremTokens = (s) => [...new Set(String(s || '').match(/\d{1,2}(?:\.\d+)+/g) || [])];

  function calc(items, mode) {
    const catTon = {}; CATS.forEach(c => catTon[c.code] = 0);
    const groups = { H: new Map(), P: new Map(), E: new Map() };
    const rows = new Map();
    const vl = new Map();
    let totalKg = 0, invKg = 0, foundCount = 0;
    items.forEach(it => {
      invKg += num(it.kg); if (it.found) foundCount++;
      const kg = usedKg(it, mode); totalKg += kg;
      const ton = kg / 1000;
      const rr = { kg, ton, H: null, P: null, E: null };
      ['H', 'P', 'E', 'O'].forEach(r => it.cat[r].forEach(c => { if (CAT[c]) catTon[c] += ton; }));
      ['H', 'P', 'E'].forEach(r => {
        let key = null, label = '', ql = 0, qh = 0, code = null;
        if (it.customRubric === r && num(it.customQL) > 0 && num(it.customQH) > 0) {
          key = 'eigen:' + (it.name || it.id); label = (it.name || 'benoemde stof') + ' (eigen drempel)'; ql = num(it.customQL); qh = num(it.customQH); code = 'eigen';
        } else {
          const k = lowest(it.cat[r]); if (k) { key = k.code; label = k.code; ql = k.ql; qh = k.qh; code = k.code; }
        }
        if (key) {
          const g = groups[r].get(key) || { key, code, label, ql, qh, ton: 0, n: 0 };
          g.ton += ton; g.n++; groups[r].set(key, g);
          rr[r] = { code, ql, qh, l: ton / ql, h: ton / qh };
        }
      });
      rows.set(it.id, rr);
      vlaremTokens(it.vlarem).forEach(t => { const v = vl.get(t) || { kg: 0, n: 0 }; v.kg += kg; if (kg > 0) v.n++; vl.set(t, v); });
    });
    const sum = { H: { l: 0, h: 0 }, P: { l: 0, h: 0 }, E: { l: 0, h: 0 } };
    ['H', 'P', 'E'].forEach(r => groups[r].forEach(g => { sum[r].l += g.ton / g.ql; sum[r].h += g.ton / g.qh; }));
    const cats = CATS.map(c => ({ code: c.code, r: c.r, label: c.label, ql: c.ql, qh: c.qh, ton: catTon[c.code], vl: catTon[c.code] / c.ql, vh: catTon[c.code] / c.qh }));
    let overall = 'niet';
    if (cats.some(c => c.vh >= 1) || ['H', 'P', 'E'].some(r => sum[r].h >= 1)) overall = 'hoog';
    else if (cats.some(c => c.vl >= 1) || ['H', 'P', 'E'].some(r => sum[r].l >= 1)) overall = 'laag';
    else if (cats.some(c => c.vl >= 0.9) || ['H', 'P', 'E'].some(r => sum[r].l >= 0.9)) overall = 'opgelet';
    const vlarem = [...vl.entries()].map(([code, v]) => ({ code, kg: v.kg, n: v.n }))
      .sort((a, b) => a.code.localeCompare(b.code, 'nl', { numeric: true }));
    return { cats, groups, sum, rows, totalKg, invKg, foundCount, overall, vlarem };
  }
  const OVERALL_TXT = {
    hoog: 'HOGEDREMPELINRICHTING — een hoge drempel is bereikt of overschreden (waarde ≥ 1)',
    laag: 'LAGEDREMPELINRICHTING — een lage drempel is bereikt of overschreden (waarde ≥ 1)',
    opgelet: 'OPGELET — waarde ≥ 0,9: de lage drempel wordt benaderd',
    niet: 'Niet onderworpen — alle waarden < 1'
  };
  const OVERALL_CLS = { hoog: 'sv-red', laag: 'sv-amber', opgelet: 'sv-yellow', niet: 'sv-green' };
  const vcls = (v) => v >= 1 ? 'sv-p-hoog' : (v >= 0.9 ? 'sv-p-opgelet' : 'sv-p-ok');
  const f3 = (v) => nf(v, 3);
  const cmpTxt = (v) => v >= 1 ? '≥ 1' : '< 1';

  /* Uitgeschreven formule voor één rubriek en drempeltype */
  function formulaParts(res, r, kind) {
    const Q = kind === 'l' ? 'ql' : 'qh';
    const gs = [...res.groups[r].values()].filter(g => g.ton > 0).sort((a, b) => a[Q] - b[Q] || String(a.label).localeCompare(String(b.label)));
    const total = res.sum[r][kind];
    return {
      name: 'Som q/' + (kind === 'l' ? 'QL' : 'QH'),
      empty: !gs.length,
      terms: gs.map(g => nf(g.ton, 3) + ' t / ' + nf(g[Q]) + ' (' + g.label + ')').join(' + '),
      values: gs.map(g => f3(g.ton / g[Q])).join(' + '),
      total
    };
  }

  /* ---------------- UI: dashboard (ton t.o.v. drempels en vergunning) ---------------- */
  const CAT_SHORT = { H1: 'Acuut giftig cat. 1', H2: 'Acuut giftig cat. 2/3', H3: 'STOT SE 1 · H370', P1a: 'Ontplofbaar', P1b: 'Ontplofbaar 1.4', P2: 'Ontvlambare gassen',
    P3a: 'Aerosolen (a)', P3b: 'Aerosolen (b)', P4: 'Oxiderende gassen', P5a: 'Ontvl. vloeistof (a)', P5b: 'Ontvl. vloeistof (b)', P5c: 'Ontvl. vloeistof · H225/H226',
    P6a: 'Zelfontledend A/B', P6b: 'Zelfontledend C-F', P7: 'Pyrofoor', P8: 'Oxiderend', E1: 'H400 / H410', E2: 'H411', O1: 'EUH014', O2: 'H260', O3: 'EUH029' };
  const permitOf = (key) => { const v = data.meta.permit && data.meta.permit[key]; return v > 0 ? Number(v) : 0; };
  const tonTxt = (t) => nf(t, t >= 100 ? 1 : (t >= 1 ? 2 : 3)) + ' ton';

  /* tegels: Seveso-categorieën + VLAREM-rubrieken met hoeveelheid (of ingestelde vergunning) */
  function dashTiles(res) {
    const tiles = [];
    res.cats.filter(c => c.ton > 0 || permitOf(c.code) > 0).forEach(c => {
      tiles.push({ key: c.code, kind: 'cat', title: c.code + ' · ' + (CAT_SHORT[c.code] || ''), ton: c.ton, kg: c.ton * 1000, ql: c.ql, qh: c.qh, permit: permitOf(c.code) });
    });
    res.vlarem.filter(v => v.kg > 0 || permitOf(v.code) > 0).forEach(v => {
      tiles.push({ key: v.code, kind: 'vl', title: v.code + ' · VLAREM-rubriek', ton: v.kg / 1000, kg: v.kg, ql: 0, qh: 0, permit: permitOf(v.code) });
    });
    return tiles;
  }
  function tileState(t) {
    if (t.permit > 0 && t.ton > t.permit) return 'red';
    if (t.kind === 'cat') { if (t.ton >= t.qh) return 'red'; if (t.ton >= t.ql) return 'amber'; if (t.ton >= 0.9 * t.ql) return 'yellow'; }
    return 'green';
  }
  function barHtml(t) {
    if (t.kind === 'vl' && !(t.permit > 0)) return '';   // zonder vergunning is er niets om mee te vergelijken
    const scale = Math.max(t.ton, t.qh || 0, t.permit || 0) * 1.06;
    if (!scale) return '';
    const pos = (v) => Math.min(100, (v / scale) * 100);
    const marks = [];
    if (t.kind === 'cat') { marks.push(['ql', 'Lage drempel', t.ql]); marks.push(['qh', 'Hoge drempel', t.qh]); }
    if (t.permit > 0) marks.push(['pm', 'Vergund', t.permit]);
    const fillPct = t.ton > 0 ? Math.max(1.2, pos(t.ton)) : 0;
    return `<div class="svd-bar"><div class="svd-fill svd-${tileState(t)}" style="width:${fillPct}%"></div>
      ${marks.map(m => `<i class="svd-mk svd-mk-${m[0]}" style="left:${pos(m[2])}%"></i>`).join('')}</div>
      <div class="svd-legend">${marks.map(m => `<span><i class="svd-dot svd-mk-${m[0]}"></i>${m[1]} ${nf(m[2], m[2] >= 100 ? 0 : 1)} t</span>`).join('')}</div>`;
  }
  function tileHtml(t) {
    const st = tileState(t);
    const margin = t.permit > 0 ? t.permit - t.ton : null;
    return `<div class="svd-tile svd-t-${st}">
      <div class="svd-tl">${esc(t.title)}</div>
      <div class="svd-kg">${nf(t.kg)} kg</div>
      <div class="svd-ton">${tonTxt(t.ton)}</div>
      ${barHtml(t)}
      <div class="svd-permit">
        <label>Vergund (ton)<input type="number" inputmode="decimal" step="any" min="0" data-sv="permit" data-key="${esc(t.key)}" value="${t.permit > 0 ? esc(t.permit) : ''}" placeholder="vul in"></label>
        ${margin == null ? '<span class="svd-soft">vergunde opslag invullen om te vergelijken</span>'
          : (margin >= 0 ? `<span class="svd-ok">marge ${nf(margin, 1)} ton onder de vergunning</span>` : `<span class="svd-bad">⚠ ${nf(-margin, 1)} ton BOVEN de vergunning</span>`)}
      </div>
    </div>`;
  }
  function overallTitle(res) {
    return { hoog: 'Seveso-status: boven de hoge drempel', laag: 'Seveso-status: boven de lage drempel', opgelet: 'Seveso-status: nadert de lage drempel', niet: 'Seveso-status: onder de lage drempel' }[res.overall];
  }
  function overallSub(res) {
    const key = res.overall === 'hoog' ? 'h' : 'l';
    const parts = [];
    ['H', 'P', 'E'].forEach(r => {
      if (res.sum[r][key] >= (res.overall === 'opgelet' ? 0.9 : 1)) {
        const codes = [...res.groups[r].values()].filter(g => g.ton > 0).map(g => g.label);
        parts.push(RUB_NAME[r].toLowerCase() + ' (' + codes.join(' en ') + ')');
      }
    });
    const catOver = res.cats.filter(c => (key === 'h' ? c.vh : c.vl) >= 1).map(c => c.code);
    if (!parts.length && catOver.length) parts.push('categorie ' + catOver.join(', '));
    return parts.length ? 'Bepaald door: ' + parts.join('; ') + '.' : 'Alle sommen (q/Q) blijven onder 1.';
  }
  function statusHtml(res) {
    const meta = data.meta;
    const tiles = dashTiles(res);
    const sumTxt = ['H', 'P', 'E'].map(r => `<span class="svd-pill svd-p-${res.sum[r].h >= 1 ? 'red' : (res.sum[r].l >= 1 ? 'amber' : 'green')}">${r}: ${f3(res.sum[r].l)} / ${f3(res.sum[r].h)}</span>`).join(' ');
    const src = meta.source ? `de voorraad uit de PDF <b>‘${esc(meta.source)}’</b>${meta.importedAt ? ' (geïmporteerd ' + esc(meta.importedAt.slice(0, 10)) + ')' : ''}` : 'de ingevoerde inventaris';
    return `
      <div class="svd-card svd-${res.overall}">
        <div class="svd-head">
          <div class="svd-ico">${res.overall === 'niet' ? '✓' : '⚠'}</div>
          <div><div class="svd-title">${overallTitle(res)}</div><div class="svd-sub">${esc(overallSub(res))}</div></div>
        </div>
        <div class="svd-sums"><span>Som q/QL / q/QH (moet &lt; 1):</span> ${sumTxt}</div>
        ${tiles.length ? `<div class="svd-grid">${tiles.map(tileHtml).join('')}</div>` : '<div class="svd-soft" style="padding:12px 0">Nog geen hoeveelheden met een categorie of VLAREM-rubriek.</div>'}
        <div class="svd-note">ⓘ Op basis van ${src}, ${res.foundCount} van ${data.items.length} stoffen aangetroffen — basis: <b>${MODES[meta.mode]}</b>, ${nf(res.totalKg)} kg in berekening. Dit is niet noodzakelijk het vergunde maximum — voor de Seveso-bepaling telt dat maximum.</div>
        <a href="#svCalc" class="svd-jump" data-action="sv-jump">↓ Naar de berekening met formules</a>
      </div>`;
  }

  function calcHtml(res) {
    const blocks = ['H', 'P', 'E'].map(r => {
      const parts = ['l', 'h'].map(k => {
        const p = formulaParts(res, r, k);
        const v = p.total;
        return `<div class="sv-fline">
          <div class="sv-fname">${k === 'l' ? 'Lage drempel' : 'Hoge drempel'} — ${p.name}</div>
          ${p.empty ? '<code>geen stoffen in deze rubriek</code>' : `<code>${esc(p.terms)}</code><code>= ${esc(p.values)}</code>`}
          <div class="sv-fres">= <b class="${vcls(v)}">${f3(v)}</b> <span class="${vcls(v)}">${cmpTxt(v)} → ${v >= 1 ? 'drempel BEREIKT' : 'onder de drempel'}</span></div>
        </div>`;
      }).join('');
      return `<div class="sv-fblock"><div class="sv-ftitle">Rubriek ${r} — ${RUB_NAME[r]}</div>${parts}</div>`;
    }).join('');

    const used = res.cats.filter(c => c.ton > 0);
    const catRows = used.map(c => `<tr><td><b>${c.code}</b></td><td class="sv-l">${esc(c.label)}</td>
      <td>${nf(c.ton, 3)}</td><td>${nf(c.ql)}</td><td class="${vcls(c.vl)}">${f3(c.vl)}</td><td>${nf(c.qh)}</td><td class="${vcls(c.vh)}">${f3(c.vh)}</td></tr>`).join('');
    const vlRows = res.vlarem.filter(v => v.kg > 0).map(v => `<tr><td><b>${esc(v.code)}</b></td><td>${nf(v.kg)}</td><td>${nf(v.kg / 1000, 3)}</td><td>${v.n}</td></tr>`).join('');

    return `
      <h2 class="section-title" id="svCalc" style="padding-left:0">Berekening (waarde moet &lt; 1 blijven)</h2>
      <div class="card"><h3>Sommatieregel per rubriek</h3>
        <p class="sv-hint" style="margin-top:0">Σ q/Q = (ton stof 1 / drempel) + (ton stof 2 / drempel) + … per rubriek. Per stof geldt binnen een rubriek de laagste drempel van de gekozen categorieën. Waarde ≥ 1 = drempel bereikt.</p>
        <div class="sv-scroll">${blocks}</div>
      </div>
      <div class="card"><h3>Elke categorie apart getoetst (ton / drempel)</h3>
        ${used.length ? `<div class="sv-scroll"><table class="sv-table"><thead><tr><th>Cat.</th><th>Omschrijving</th><th>Ton</th><th>QL</th><th>Ton / QL</th><th>QH</th><th>Ton / QH</th></tr></thead><tbody>${catRows}</tbody></table></div>`
          : '<div class="empty">Nog geen stoffen met een categorie.</div>'}
        <p class="sv-hint">Is Ton / QL ≥ 1 of Ton / QH ≥ 1 voor één categorie, dan is die drempel op zichzelf al bereikt. Kleur: groen &lt; 0,9 · oranje 0,9 tot &lt; 1 · rood ≥ 1.</p>
      </div>
      <div class="card"><h3>Totaal per VLAREM-rubriek (17.x)</h3>
        ${vlRows ? `<div class="sv-scroll"><table class="sv-table"><thead><tr><th>Rubriek</th><th>kg</th><th>ton</th><th># stoffen</th></tr></thead><tbody>${vlRows}</tbody></table></div>`
          : '<div class="empty">Geen VLAREM-rubrieken ingevuld.</div>'}
        <p class="sv-hint">Een stof met meerdere rubrieken telt in elke rubriek mee (totalen mogen dus niet worden opgeteld).</p>
      </div>`;
  }

  function refreshDash() {
    const res = calc(data.items, data.meta.mode);
    const s = document.getElementById('svStatus'); if (s) s.innerHTML = statusHtml(res);
    const c = document.getElementById('svCalcWrap'); if (c) c.innerHTML = calcHtml(res);
  }

  /* ---------------- UI: lijst ---------------- */
  function chips(it, r) {
    return CATS.filter(c => c.r === r).map(c =>
      `<button type="button" class="chip ${it.cat[r].includes(c.code) ? 'active' : ''}" data-action="sv-cat" data-id="${it.id}" data-code="${c.code}" title="${esc(c.label)} (QL ${nf(c.ql)} / QH ${nf(c.qh)} ton)">${c.code}</button>`).join('');
  }
  function subText(it) {
    const inv = num(it.kg);
    let t = 'Inventaris: ' + nf(inv) + ' kg';
    if (it.kgFound !== null && it.kgFound !== '' && num(it.kgFound) !== inv) { const d = num(it.kgFound) - inv; t += ' · Δ ' + (d > 0 ? '+' : '') + nf(d) + ' kg'; }
    return t;
  }

  function itemHtml(it) {
    const open = ui.open === it.id;
    const badges = ['H', 'P', 'E', 'O'].flatMap(r => it.cat[r]).map(c => `<span class="sv-badge sv-b-${CAT[c].r}">${c}</span>`).join('');
    let body = '';
    if (open) {
      const ws = warnings(it);
      body = `
      <div class="sv-body">
        <div class="field"><label>Productnaam</label><input type="text" data-sv="1" data-f="name" value="${esc(it.name)}" placeholder="bv. Hydradd AO10"></div>
        <div class="sv-grid2">
          <div class="field"><label>Inventaris — hoeveelheid (kg)</label><input type="number" inputmode="decimal" step="any" min="0" data-sv="1" data-f="kg" value="${num(it.kg) ? esc(it.kg) : ''}"></div>
          <div class="field"><label>Liters (optioneel)</label><input type="number" inputmode="decimal" step="any" min="0" data-sv="1" data-f="liters" value="${it.liters == null ? '' : esc(it.liters)}"></div>
        </div>
        <div class="field"><label>VLAREM-rubrieken</label><input type="text" data-sv="1" data-f="vlarem" value="${esc(it.vlarem)}" placeholder="bv. 17.3.6, 17.3.7, 17.3.8"></div>
        <div class="field"><label>Alle H-zinnen (en EUH)</label><input type="text" data-sv="1" data-f="allH" value="${esc(it.allH)}" placeholder="bv. H226, H304, H410"></div>
        <div class="field"><label>GHS-pictogrammen (SDS rubriek 2)</label>
          <div class="chip-row">${GHS.map(g => `<button type="button" class="chip ${it.ghs.includes(g[0]) ? 'active' : ''}" data-action="sv-ghs" data-id="${it.id}" data-code="${g[0]}">${g[0]} ${g[1]}</button>`).join('')}</div></div>
        ${RUBRICS.map(R => `<div class="field"><label>${R.title}</label><div class="chip-row">${chips(it, R.r)}</div></div>`).join('')}
        <div class="sv-grid3">
          <div class="field"><label>UN-nummer</label><input type="text" data-sv="1" data-f="un" value="${esc(it.un)}"></div>
          <div class="field"><label>ADR-klasse</label><input type="text" data-sv="1" data-f="adr" value="${esc(it.adr)}"></div>
          <div class="field"><label>Verpakkingsgroep</label><input type="text" data-sv="1" data-f="vg" value="${esc(it.vg)}"></div>
        </div>
        <div class="field"><label>SDS-referentie (naam / versie / datum)</label><input type="text" data-sv="1" data-f="sds" value="${esc(it.sds)}"></div>
        <div class="field"><label>Opmerking</label><textarea rows="2" data-sv="1" data-f="opm">${esc(it.opm)}</textarea></div>
        <details class="sv-details"><summary>Benoemde stof met eigen drempelwaarden (optioneel)</summary>
          <div class="sv-grid3">
            <div class="field"><label>Rubriek</label><select data-sv="1" data-f="customRubric"><option value="">—</option>${['H', 'P', 'E'].map(r => `<option value="${r}" ${it.customRubric === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
            <div class="field"><label>Lage drempel (ton)</label><input type="number" inputmode="decimal" step="any" data-sv="1" data-f="customQL" value="${it.customQL == null ? '' : esc(it.customQL)}"></div>
            <div class="field"><label>Hoge drempel (ton)</label><input type="number" inputmode="decimal" step="any" data-sv="1" data-f="customQH" value="${it.customQH == null ? '' : esc(it.customQH)}"></div>
          </div>
          <p class="sv-hint">Benoemde stoffen (deel 2 van bijlage 1) behouden hun eigen drempels in de som van de gekozen rubriek.</p>
        </details>
        ${ws.length ? `<div class="sv-warn">${ws.map(x => '⚠️ ' + esc(x)).join('<br>')}</div>` : ''}
        <div class="sv-actions">
          <button type="button" class="btn tiny" data-action="sv-suggest-one" data-id="${it.id}">↻ Categorieën &amp; GHS uit H-zinnen</button>
          <button type="button" class="btn tiny" style="color:#c62828" data-action="sv-delete" data-id="${it.id}">🗑 Verwijderen</button>
        </div>
      </div>`;
    }
    return `
    <div class="sv-item ${open ? 'open' : ''} ${it.found ? 'found' : ''}" data-sv-id="${it.id}">
      <div class="sv-head" data-action="sv-toggle" data-id="${it.id}">
        <label class="sv-check" title="Aangetroffen tijdens rondgang"><input type="checkbox" data-sv="1" data-f="found" ${it.found ? 'checked' : ''}></label>
        <div class="sv-name">${esc(it.name) || '<i>(nieuwe stof)</i>'}
          <div class="sv-sub">${esc(subText(it))}</div>
          <div class="sv-badges">${badges}</div></div>
        <div class="sv-kgbox"><input type="number" inputmode="decimal" step="any" min="0" data-sv="1" data-f="kgFound" value="${it.kgFound === null || it.kgFound === '' ? '' : esc(it.kgFound)}" placeholder="${esc(num(it.kg) || 'kg')}" title="Aangetroffen / gecorrigeerde hoeveelheid"><span>kg</span></div>
      </div>${body}
    </div>`;
  }

  function listHtml() {
    if (!data.items.length) {
      return `<div class="card empty">Nog geen stoffen in de app. Importeer je productlijst (PDF) hierboven, of voeg stoffen manueel toe met “＋ Stof toevoegen”.</div>`;
    }
    const q = ui.filter.trim().toLowerCase();
    const list = sorted().filter(it => {
      if (ui.show === 'gevonden' && !it.found) return false;
      if (ui.show === 'niet' && it.found) return false;
      return !q || String(it.name).toLowerCase().includes(q) || it.allH.toLowerCase().includes(q) || ['H', 'P', 'E', 'O'].some(r => it.cat[r].join(' ').toLowerCase().includes(q));
    });
    return list.length ? list.map(itemHtml).join('') : '<div class="empty">Geen stoffen gevonden.</div>';
  }

  function importHtml() {
    const p = ui.preview;
    let prev = '';
    if (p) {
      const rows = p.items.slice(0, 80).map(i => `<tr><td class="sv-l">${esc(i.name)}</td><td>${nf(i.kg)}</td><td class="sv-l">${esc(i.vlarem)}</td><td class="sv-l">${esc(i.allH)}</td></tr>`).join('');
      prev = `<div class="sv-preview">
        <b>${p.items.length} stoffen gevonden</b> in “${esc(p.fileName)}” <span class="sv-soft">(${p.mode === 'kolommen' ? 'kolommen herkend' : 'enkel naam + eerste getal'})</span>
        ${p.notes.length ? `<div class="sv-warn">${p.notes.map(n => '⚠️ ' + esc(n)).join('<br>')}</div>` : ''}
        <div class="sv-scroll" style="max-height:260px;overflow:auto"><table class="sv-table"><thead><tr><th>Product</th><th>kg</th><th>VLAREM</th><th>H-zinnen</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${p.items.length > 80 ? `<p class="sv-hint">… en nog ${p.items.length - 80} stoffen.</p>` : ''}
        <div class="sv-toolbtns" style="margin-top:8px">
          <button class="btn primary" data-action="sv-import-replace">💾 Opslaan (offline) — vervang inventaris</button>
          ${data.items.length ? '<button class="btn secondary" data-action="sv-import-merge">➕ Opslaan en samenvoegen met huidige inventaris</button>' : ''}
          <button class="btn secondary" data-action="sv-import-cancel">Annuleren</button>
        </div>
        <p class="sv-hint">Controleer de lijst. Na “Opslaan” blijft de inventaris offline in de app bewaard; GHS-pictogrammen (afbeeldingen in de PDF) en categorieën vul je zelf aan of via “↻ aanvullen uit H-zinnen”.</p>
      </div>`;
    }
    const src = data.meta.source ? `<p class="sv-hint">Huidige inventaris: ${esc(data.meta.source)}${data.meta.importedAt ? ' · geïmporteerd ' + esc(data.meta.importedAt.slice(0, 10)) : ''}</p>` : '';
    return `<details class="card sv-legend" ${(!data.items.length || p) ? 'open' : ''}><summary><b>📥 Productlijst importeren (PDF)</b></summary>
      <p class="sv-hint">Kies je PDF met de opgeslagen producten. De app leest naam, hoeveelheid (kg), VLAREM-rubrieken, H-zinnen, UN/ADR/verpakkingsgroep en liters uit. Eenmalig internet nodig om de PDF-lezer te laden.</p>
      <label class="btn secondary" style="display:inline-block">📄 PDF kiezen<input type="file" accept="application/pdf,.pdf" hidden data-sv="import"></label>
      <span id="svImportBusy" class="sv-soft"></span>
      ${src}${prev}
    </details>`;
  }
  function refreshImport() { const e = document.getElementById('svImportWrap'); if (e) e.innerHTML = importHtml(); }

  function toolsHtml() {
    const m = data.meta;
    const n = data.items.length, f = data.items.filter(i => i.found).length;
    return `
      <div class="card">
        <h3>Rondgang</h3>
        <div class="sv-grid3">
          <div class="field"><label>Datum</label><input type="date" data-sv="meta" data-m="datum" value="${esc(m.datum)}"></div>
          <div class="field"><label>Uitgevoerd door</label><input type="text" data-sv="meta" data-m="door" value="${esc(m.door)}"></div>
          <div class="field"><label>Berekenen met</label>
            <select data-sv="meta" data-m="mode">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${m.mode === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label>Opmerking rondgang</label><textarea rows="2" data-sv="meta" data-m="opm">${esc(m.opm)}</textarea></div>
        <p class="sv-hint" style="margin:0 0 8px">Vink een stof aan als je ze aantreft en pas rechts de kg aan indien nodig (leeg = inventaris-hoeveelheid). <b>Volledige inventaris</b> = alle stoffen, met jouw correcties; <b>Enkel aangetroffen</b> = alleen aangevinkte stoffen.</p>
        <div class="sv-toolbtns">
          <button class="btn primary" data-action="sv-save">💾 Opslaan</button>
          <button class="btn secondary" data-action="sv-pdf">📄 PDF (A4 liggend)</button>
          <button class="btn secondary" data-action="sv-xlsx">📊 Excel-export</button>
          <button class="btn secondary" data-action="sv-reset-rondgang">↺ Rondgang wissen</button>
        </div>
      </div>
      <div class="card sv-tools">
        <input type="search" id="svSearch" data-sv="search" placeholder="Zoek stof, H-zin of categorie…" value="${esc(ui.filter)}">
        <div class="chip-row" style="margin-bottom:8px">
          ${[['alle', 'Alle (' + n + ')'], ['gevonden', 'Aangetroffen (' + f + ')'], ['niet', 'Niet aangetroffen (' + (n - f) + ')']].map(x => `<button type="button" class="chip ${ui.show === x[0] ? 'active' : ''}" data-action="sv-show" data-show="${x[0]}">${x[1]}</button>`).join('')}
        </div>
        <div class="sv-toolbtns">
          <button class="btn secondary" data-action="sv-add">＋ Stof toevoegen</button>
          <button class="btn secondary" data-action="sv-suggest-all">↻ Categorieën &amp; GHS aanvullen uit H-zinnen</button>
        </div>
      </div>`;
  }

  function legendHtml() {
    return `<details class="card sv-legend"><summary><b>Legenda categorieën en drempelwaarden (ton)</b></summary>
      <div class="sv-scroll"><table class="sv-table"><thead><tr><th>Cat.</th><th>Omschrijving</th><th>QL</th><th>QH</th></tr></thead><tbody>
      ${CATS.map(c => `<tr><td><b>${c.code}</b></td><td class="sv-l">${esc(c.label)}</td><td>${nf(c.ql)}</td><td>${nf(c.qh)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="sv-hint">Drempelwaarden volgens bijlage 1 deel 1 van het Samenwerkingsakkoord (Seveso III). Controleer bij twijfel de officiële tekst. Hulpmiddel, geen juridische Seveso-bepaling: laat de indeling bevestigen door je milieucoördinator/bevoegde overheid. Reken met de maximaal vergunde hoeveelheden.</p>
    </details>`;
  }

  async function open() { await load(); state.view = 'seveso'; render(); }

  function renderPage() {
    const res = calc(data.items, data.meta.mode);
    $app.innerHTML = `
      <header class="topbar">
        <button class="icon-btn ghost-btn" data-action="go-home" title="Terug">⬅</button>
        <div class="brand">${logoImg('brand-logo')}<span class="brand-sub">Opslag gevaargoed · Seveso</span></div>
        <span class="icon-btn ghost-btn spacer"></span>
      </header>
      <div class="sv-wrap">
        <div id="svStatus">${statusHtml(res)}</div>
        <div id="svImportWrap">${importHtml()}</div>
        ${toolsHtml()}
        <h2 class="section-title" style="padding-left:0" id="svCount">Inventaris (${data.items.length} stoffen, alfabetisch)</h2>
        <div id="svList">${listHtml()}</div>
        <div id="svCalcWrap">${calcHtml(res)}</div>
        ${legendHtml()}
        <button class="link-btn" style="width:100%;margin-left:0" data-action="sv-wipe">🗑 Hele inventaris wissen</button>
      </div>`;
    bindGlobal();
  }
  function refreshList() {
    const l = document.getElementById('svList'); if (l) l.innerHTML = listHtml();
    const c = document.getElementById('svCount'); if (c) c.textContent = 'Inventaris (' + data.items.length + ' stoffen, alfabetisch)';
  }

  /* ---------------- events (aangeroepen vanuit app.js) ---------------- */
  async function onClick(btn, e) {
    const action = btn.dataset.action;
    if (e.target.closest('input, select, textarea, label')) return true;
    const it = btn.dataset.id ? byId(btn.dataset.id) : null;

    if (action === 'sv-open') { await open(); return true; }
    if (action === 'sv-jump') { e.preventDefault(); const t = document.getElementById('svCalc'); if (t) t.scrollIntoView({ behavior: 'smooth' }); return true; }
    if (action === 'sv-toggle') { ui.open = ui.open === it.id ? null : it.id; refreshList(); return true; }
    if (action === 'sv-show') { ui.show = btn.dataset.show; renderPage(); return true; }
    if (action === 'sv-add') {
      const n = emptyItem(); data.items.push(n); ui.open = n.id; ui.filter = ''; ui.show = 'alle';
      saveSoon(); renderPage();
      const el = document.querySelector(`[data-sv-id="${n.id}"] [data-f="name"]`); if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); }
      return true;
    }
    if (action === 'sv-delete') {
      if (!confirm('Deze stof verwijderen uit de inventaris?')) return true;
      data.items = data.items.filter(i => i.id !== it.id); ui.open = null; saveSoon(); refreshList(); refreshDash(); return true;
    }
    if (action === 'sv-cat') {
      const c = CAT[btn.dataset.code]; const arr = it.cat[c.r];
      const i = arr.indexOf(c.code); if (i >= 0) arr.splice(i, 1); else arr.push(c.code);
      saveSoon(); refreshList(); refreshDash(); return true;
    }
    if (action === 'sv-ghs') {
      const i = it.ghs.indexOf(btn.dataset.code); if (i >= 0) it.ghs.splice(i, 1); else it.ghs.push(btn.dataset.code);
      it.ghs.sort(); saveSoon(); refreshList(); return true;
    }
    if (action === 'sv-suggest-one') { applySuggest(it); saveSoon(); refreshList(); refreshDash(); toast('Aangevuld — controleer op het SDS'); return true; }
    if (action === 'sv-suggest-all') {
      if (!confirm('Voor alle stoffen de categorieën en GHS-pictogrammen aanvullen op basis van de H-zinnen? Bestaande keuzes blijven behouden; controleer het resultaat op het SDS.')) return true;
      data.items.forEach(applySuggest); saveSoon(); refreshList(); refreshDash(); toast('Aangevuld'); return true;
    }
    if (action === 'sv-save') { await persist(); toast('Opgeslagen (offline) ✓'); return true; }
    if (action === 'sv-reset-rondgang') {
      if (!confirm('Alle “aangetroffen”-vinkjes en gecorrigeerde hoeveelheden wissen? De inventaris zelf blijft staan.')) return true;
      data.items.forEach(i => { i.found = false; i.kgFound = null; }); await persist(); renderPage(); return true;
    }
    if (action === 'sv-wipe') {
      if (!confirm('De volledige inventaris uit de app wissen? Je kan nadien opnieuw een PDF importeren.')) return true;
      data = emptyData(); ui.open = null; ui.preview = null; await persist(); renderPage(); return true;
    }
    if (action === 'sv-import-cancel') { ui.preview = null; refreshImport(); return true; }
    if (action === 'sv-import-replace' || action === 'sv-import-merge') { await commitImport(action === 'sv-import-merge'); return true; }
    if (action === 'sv-pdf') { try { makePdf(); } catch (err) { console.error(err); toast('PDF maken mislukt'); } return true; }
    if (action === 'sv-xlsx') { await makeXlsx(); return true; }
    return false;
  }

  function syncRow(wrap, it) {
    wrap.classList.toggle('found', !!it.found);
    const cb = wrap.querySelector('[data-f="found"]'); if (cb) cb.checked = !!it.found;
    const sub = wrap.querySelector('.sv-sub'); if (sub) sub.textContent = subText(it);
    const ph = wrap.querySelector('.sv-head [data-f="kgFound"]'); if (ph) ph.placeholder = num(it.kg) || 'kg';
  }

  function onField(e) {
    const el = e.target;
    const t = el.dataset.sv;
    if (t === 'search') { ui.filter = el.value; if (e.type === 'input') refreshList(); return true; }
    if (t === 'import') { if (e.type === 'change') importFile(el); return true; }
    if (t === 'permit') {
      const k = el.dataset.key; const v = num(el.value);
      if (v > 0) data.meta.permit[k] = v; else delete data.meta.permit[k];
      saveSoon(); if (e.type === 'change') refreshDash(); return true;
    }
    if (t === 'meta') {
      const m = el.dataset.m; data.meta[m] = el.value; saveSoon();
      if (m === 'mode') refreshDash();
      return true;
    }
    const wrap = el.closest('[data-sv-id]'); if (!wrap) return true;
    const it = byId(wrap.dataset.svId); if (!it) return true;
    const f = el.dataset.f;
    if (f === 'found') { it.found = el.checked; syncRow(wrap, it); saveSoon(); refreshDash(); refreshCounts(); return true; }
    if (f === 'kgFound') {
      it.kgFound = el.value === '' ? null : num(el.value);
      if (it.kgFound !== null && !it.found) it.found = true;
      syncRow(wrap, it); saveSoon(); refreshDash(); refreshCounts(); return true;
    }
    if (f === 'kg') it.kg = num(el.value);
    else if (f === 'liters' || f === 'customQL' || f === 'customQH') it[f] = el.value === '' ? null : num(el.value);
    else it[f] = el.value;
    saveSoon();
    if (f === 'kg') { syncRow(wrap, it); refreshDash(); }
    if (['customRubric', 'customQL', 'customQH'].includes(f)) refreshDash();
    if ((f === 'name' || f === 'allH') && e.type === 'change') refreshList();
    return true;
  }
  function refreshCounts() {
    const n = data.items.length, f = data.items.filter(i => i.found).length;
    document.querySelectorAll('[data-action="sv-show"]').forEach(b => {
      const k = b.dataset.show; b.textContent = k === 'alle' ? `Alle (${n})` : (k === 'gevonden' ? `Aangetroffen (${f})` : `Niet aangetroffen (${n - f})`);
    });
  }

  /* =====================================================================
     PDF-IMPORT (pdf.js, lazy geladen)
     ===================================================================== */
  const PDFJS_VER = '3.11.174';
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Kon ' + src + ' niet laden')); document.head.appendChild(s); });
  }
  async function loadPdfJs() {
    if (window.pdfjsLib && window.pdfjsLib.getDocument) return;
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + PDFJS_VER + '/';
    await loadScript(base + 'pdf.min.js');
    // worker via fetch -> blob: zo wordt hij door de service worker gecachet en werkt import ook later offline
    const txt = await (await fetch(base + 'pdf.worker.min.js')).text();
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([txt], { type: 'text/javascript' }));
  }
  async function extractPdf(file) {
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
    const pages = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      pages.push(tc.items.filter(i => i.str && i.str.trim()).map(i => ({ str: i.str, x: i.transform[4], y: -i.transform[5], w: i.width || 0, h: i.height || Math.abs(i.transform[3]) || 8 })));
    }
    return pages;
  }

  const HDR = [
    ['name', /^(product(naam)?|naam|stof(fen)?|benaming|handelsnaam|artikel(en)?|omschrijving)\b/i],
    ['kg', /\b(kg|hoeveelheid|voorraad|aantal|gewicht|massa)\b/i],
    ['liters', /^(liters?|ltr|l)\b/i],
    ['vlarem', /vlarem|rubriek/i],
    ['un', /^un(\b|[-\s.]?(nr|nummer|no))/i],
    ['adr', /adr|klasse/i],
    ['vg', /verpak|^v\.?g\.?$|^pg$/i],
    ['hzin', /h[-\s]?zin|zinnen|h-?statement|gevaar(s)?aanduiding/i],
    ['e1', /^e\s?1$/i],
    ['e2', /^e\s?2$/i]
  ];
  const hdrKey = (txt) => { const t = String(txt).trim(); for (const [k, re] of HDR) if (re.test(t)) return k; return null; };

  function parseNL(s) {
    let t = String(s || '').replace(/kg|liters?|ltr|l\b/gi, '').replace(/\s/g, '');
    if (!/\d/.test(t)) return null;
    t = t.replace(/[^\d.,-]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = parseFloat(t); return isFinite(n) ? n : null;
  }

  /* items per pagina -> lijnen -> chunks (cellen) */
  function buildLines(items) {
    const sortedI = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    sortedI.forEach(it => {
      const tol = Math.max(2.2, (it.h || 8) * 0.35);
      let L = lines.find(l => Math.abs(l.y - it.y) <= tol);
      if (!L) { L = { y: it.y, items: [] }; lines.push(L); }
      L.items.push(it);
    });
    lines.sort((a, b) => a.y - b.y);
    lines.forEach(L => {
      L.items.sort((a, b) => a.x - b.x);
      const chunks = [];
      L.items.forEach(it => {
        const last = chunks[chunks.length - 1];
        const gap = last ? it.x - last.x2 : 0;
        const thr = Math.max(3.2, (it.h || 8) * 0.5);
        if (last && gap < thr) { last.str += (gap > 0.8 ? ' ' : '') + it.str.trim(); last.x2 = it.x + it.w; }
        else chunks.push({ str: it.str.trim(), x: it.x, x2: it.x + it.w });
      });
      L.chunks = chunks;
    });
    return lines;
  }

  function parsePdfPages(pages) {
    const notes = [];
    let cols = null;
    const rows = [];
    let headerFound = false;

    pages.forEach((items) => {
      const lines = buildLines(items);
      let h = -1;
      for (let i = 0; i < lines.length; i++) {
        const keys = new Set(lines[i].chunks.map(c => hdrKey(c.str)).filter(Boolean));
        if (keys.size >= 3) { h = i; break; }
      }
      let start = 0;
      if (h >= 0) {
        const hc = [];
        let last = h;
        for (let j = h; j < Math.min(lines.length, h + 3); j++) {
          if (j > h && (lines[j].y - lines[last].y > 16)) break;
          const ks = lines[j].chunks.map(c => ({ c, k: hdrKey(c.str) })).filter(x => x.k);
          if (j > h && !ks.length) break;
          ks.forEach(x => { if (!hc.find(y => y.key === x.k)) hc.push({ key: x.k, left: x.c.x, right: x.c.x2 }); });
          last = j;
        }
        hc.sort((a, b) => a.left - b.left);
        for (let i = 0; i < hc.length; i++) {
          const prev = hc[i - 1], next = hc[i + 1];
          hc[i].lo = prev ? (prev.right + hc[i].left) / 2 : -Infinity;
          hc[i].hi = next ? (hc[i].right + next.left) / 2 : Infinity;
        }
        cols = hc; headerFound = true; start = last + 1;
      }
      if (!cols) return;
      const colOf = (c) => cols.find(k => c.x >= k.lo && c.x < k.hi) || null;

      const body = lines.slice(start);
      const nameLines = body.filter(L => L.chunks.some(c => { const col = colOf(c); return col && col.key === 'name'; }));
      const gaps = []; for (let i = 1; i < nameLines.length; i++) gaps.push(nameLines[i].y - nameLines[i - 1].y);
      gaps.sort((a, b) => a - b);
      const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 12;

      let prevRow = null, prevY = null;
      body.forEach(L => {
        const cells = {};
        L.chunks.forEach(c => { const col = colOf(c); if (col) cells[col.key] = ((cells[col.key] || '') + ' ' + c.str).trim(); });
        if (!Object.keys(cells).length) return;
        const nm = cells.name || '';
        if (/^(totaal|total|subtotaal|pagina|page)\b/i.test(nm) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(nm)) { prevRow = null; return; }
        if (hdrKey(nm) === 'name' && Object.keys(cells).length >= 3) return;
        const others = Object.keys(cells).filter(k => k !== 'name');
        const closeToPrev = prevRow && prevY != null && (L.y - prevY) < pitch * 0.75;
        if (nm && (others.length || !closeToPrev)) {
          prevRow = { cells: Object.assign({}, cells), y: L.y }; rows.push(prevRow);
        } else if (prevRow && (closeToPrev || !nm)) {
          Object.keys(cells).forEach(k => { prevRow.cells[k] = ((prevRow.cells[k] || '') + ' ' + cells[k]).trim(); });
        }
        prevY = L.y;
      });
    });

    if (!headerFound) return null;
    const out = rows.map(r => {
      const c = r.cells;
      const allH = [...new Set(hCodes(c.hzin || ''))].join(', ');
      const kg = parseNL(c.kg);
      const vl = (String(c.vlarem || '').match(/\d{1,2}(?:\.\d+)+/g) || []);
      const item = emptyItem();
      item.name = (c.name || '').trim();
      item.kg = kg == null ? 0 : kg;
      item.vlarem = vl.length ? [...new Set(vl)].join(', ') : (/niet\s*gereglementeerd/i.test(c.vlarem || '') ? 'niet gereglementeerd' : String(c.vlarem || '').trim());
      item.allH = allH;
      item.un = (String(c.un || '').match(/\d{4}/) || [''])[0];
      item.adr = String(c.adr || '').trim();
      item.vg = String(c.vg || '').trim();
      const lit = parseNL(c.liters); item.liters = lit == null ? null : lit;
      // E-categorie: H-zin beslist; anders de X in de E1/E2-kolom
      const sg = suggest(allH);
      const xE = /x/i.test(c.e1 || '') ? 'E1' : (/x/i.test(c.e2 || '') ? 'E2' : '');
      if (sg.E.length) item.cat.E = sg.E.slice(); else if (xE) item.cat.E = [xE];
      if (!allH && xE) item.opm = 'Geen H-zinnen in PDF; E-categorie uit de X-kolom.';
      if (allH && xE && sg.E[0] !== xE) item.opm = 'Afwijking PDF: X in ' + xE + '-kolom, H-zinnen wijzen op ' + (sg.E[0] || 'geen E') + '. Controleer SDS.';
      return item;
    }).filter(i => i.name && /[A-Za-zÀ-ÿ]/.test(i.name));
    return { items: out, notes, mode: 'kolommen' };
  }

  /* noodoplossing wanneer er geen kolomkoppen herkend worden: naam + eerste getal */
  function parseSimple(pages) {
    const items = [];
    pages.forEach(p => buildLines(p).forEach(L => {
      const txt = L.chunks.map(c => c.str).join('  ');
      const m = txt.match(/^(.*?[A-Za-zÀ-ÿ][^\d]*?)\s{1,}(\d{1,3}(?:[.\s]\d{3})*(?:,\d+)?|\d+(?:,\d+)?)(?:\s|$)/);
      if (!m) return;
      const name = m[1].trim(); if (/^(totaal|total|pagina|datum)/i.test(name) || name.length < 2) return;
      const it = emptyItem(); it.name = name; it.kg = parseNL(m[2]) || 0;
      const rest = txt.slice(m[0].length);
      it.allH = [...new Set(hCodes(rest))].join(', ');
      const vl = rest.match(/\d{1,2}(?:\.\d+)+/g); if (vl) it.vlarem = [...new Set(vl)].join(', ');
      const sg = suggest(it.allH); if (sg.E.length) it.cat.E = sg.E.slice();
      items.push(it);
    }));
    return { items, notes: ['Kolomkoppen niet herkend: enkel productnaam en het eerste getal (kg) werden overgenomen. Controleer de lijst zorgvuldig.'], mode: 'eenvoudig' };
  }

  async function importFile(el) {
    const file = el.files && el.files[0]; el.value = '';
    if (!file) return;
    const busy = document.getElementById('svImportBusy'); if (busy) busy.textContent = ' PDF lezen…';
    try {
      await loadPdfJs();
      const pages = await extractPdf(file);
      let r = parsePdfPages(pages);
      if (!r || !r.items.length) r = parseSimple(pages);
      if (!r.items.length) { ui.preview = null; refreshImport(); toast('Geen stoffen gevonden in deze PDF'); return; }
      ui.preview = { fileName: file.name, items: r.items, notes: r.notes, mode: r.mode };
      refreshImport();
    } catch (err) {
      console.error(err);
      if (busy) busy.textContent = '';
      toast('PDF lezen mislukt — eenmalig internet nodig voor de PDF-lezer, of de PDF bevat geen tekst (scan)');
    }
  }

  async function commitImport(merge) {
    const p = ui.preview; if (!p) return;
    if (!merge && data.items.length && !confirm('De huidige inventaris (incl. rondgang-gegevens) wordt vervangen door de import. Doorgaan?')) return;
    if (merge) {
      const map = new Map(data.items.map(i => [String(i.name).trim().toLowerCase(), i]));
      p.items.forEach(n => {
        const ex = map.get(n.name.trim().toLowerCase());
        if (ex) { ex.kg = n.kg; ['vlarem', 'allH', 'un', 'adr', 'vg'].forEach(k => { if (n[k]) ex[k] = n[k]; }); if (n.liters != null) ex.liters = n.liters; }
        else data.items.push(n);
      });
    } else {
      data.items = p.items;
    }
    data.meta.source = p.fileName; data.meta.importedAt = new Date().toISOString();
    ui.preview = null; ui.open = null;
    await persist();
    renderPage();
    toast('Inventaris opgeslagen (offline) ✓');
  }

  /* =====================================================================
     EXPORT-MODEL
     ===================================================================== */
  function exportModel() {
    const items = sorted();
    const mode = data.meta.mode;
    const res = calc(data.items, mode);
    const rows = items.map((it, i) => {
      const rr = res.rows.get(it.id);
      const corr = (it.kgFound === null || it.kgFound === '' || it.kgFound === undefined) ? null : num(it.kgFound);
      return { nr: i + 1, it, rr, inv: num(it.kg), found: !!it.found, corr, used: rr.kg };
    });
    return { items, mode, res, rows };
  }
  const ps = (s) => String(s == null ? '' : s).replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/→/g, '->').replace(/Σ/g, 'Som').replace(/—/g, '-').replace(/·/g, '-').replace(/Δ/g, 'delta ');


  /* ---------------- PDF: dashboard-pagina (zelfde look als in de app) ---------------- */
  function drawDashboardPage(doc, res, W, H, M) {
    const meta = data.meta;
    const col = { red: [239, 142, 124], amber: [240, 170, 70], yellow: [214, 190, 80], green: [96, 190, 130] };
    const bg = { hoog: [49, 27, 26], laag: [52, 38, 22], opgelet: [48, 44, 22], niet: [22, 40, 32] }[res.overall];
    doc.setFillColor(17, 24, 32); doc.rect(0, 0, W, H, 'F');
    doc.setFillColor(...bg); doc.roundedRect(M, M, W - 2 * M, H - 2 * M - 10, 10, 10, 'F');
    let y = M + 24;
    doc.setFillColor(...col[{ hoog: 'red', laag: 'amber', opgelet: 'yellow', niet: 'green' }[res.overall]]);
    doc.circle(M + 28, y + 4, 14, 'F');
    doc.setTextColor(30); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(res.overall === 'niet' ? 'v' : '!', M + 28, y + 10, { align: 'center' });
    doc.setTextColor(255); doc.setFontSize(17);
    doc.text(ps(overallTitle(res)), M + 54, y + 2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(200, 205, 212);
    doc.text(doc.splitTextToSize(ps(overallSub(res)), W - 2 * M - 80), M + 54, y + 17);
    y += 40;
    doc.setFontSize(8.5); doc.setTextColor(170, 178, 188);
    doc.text(ps('Som q/QL / q/QH per rubriek (moet < 1):   ' + ['H', 'P', 'E'].map(r => r + ': ' + f3(res.sum[r].l) + ' / ' + f3(res.sum[r].h)).join('      ')), M + 16, y);
    y += 14;

    const tiles = dashTiles(res);
    const cols = 3, gap = 10, tw = (W - 2 * M - 32 - gap * (cols - 1)) / cols, th = 92;
    const perPage = cols * Math.max(1, Math.floor((H - y - M - 70) / (th + gap)));
    tiles.slice(0, perPage).forEach((t, i) => {
      const cx = M + 16 + (i % cols) * (tw + gap), cy = y + Math.floor(i / cols) * (th + gap);
      doc.setFillColor(27, 36, 46); doc.roundedRect(cx, cy, tw, th, 6, 6, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.8); doc.setTextColor(150, 160, 172);
      doc.text(ps(t.title), cx + 8, cy + 13, { maxWidth: tw - 16 });
      doc.setFontSize(13); doc.setTextColor(255); doc.text(nf(t.kg) + ' kg', cx + 8, cy + 30);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(190, 198, 208); doc.text(ps(tonTxt(t.ton)), cx + 8, cy + 41);
      // balk
      const bx = cx + 8, bw = tw - 16, by = cy + 49;
      const scale = Math.max(t.ton, t.qh || 0, t.permit || 0) * 1.06;
      doc.setFillColor(28, 40, 52); doc.roundedRect(bx, by, bw, 6, 3, 3, 'F');
      if (scale && t.ton > 0) { doc.setFillColor(...col[tileState(t)]); doc.roundedRect(bx, by, Math.max(2, bw * t.ton / scale), 6, 3, 3, 'F'); }
      const marks = [];
      if (t.kind === 'cat') { marks.push(['Lage drempel', t.ql, [255, 255, 255]]); marks.push(['Hoge drempel', t.qh, [255, 255, 255]]); }
      if (t.permit > 0) marks.push(['Vergund', t.permit, [120, 190, 255]]);
      marks.forEach(m => { const px = bx + Math.min(bw, bw * m[1] / scale); doc.setDrawColor(...m[2]); doc.setLineWidth(1); doc.line(px, by - 3, px, by + 9); });
      doc.setFontSize(6.6); doc.setTextColor(150, 160, 172);
      doc.text(ps(marks.map(m => m[0] + ' ' + nf(m[1], m[1] >= 100 ? 0 : 1) + ' t').join('  |  ')), bx, by + 19, { maxWidth: bw });
      if (t.permit > 0) {
        const mg = t.permit - t.ton;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(7.4);
        if (mg >= 0) { doc.setTextColor(120, 210, 150); doc.text(ps('marge ' + nf(mg, 1) + ' ton onder vergunning'), bx, by + 30); }
        else { doc.setTextColor(239, 142, 124); doc.text(ps('! ' + nf(-mg, 1) + ' ton BOVEN vergunning'), bx, by + 30); }
      } else { doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(120, 130, 142); doc.text('vergunde opslag niet ingevuld', bx, by + 30); }
    });
    if (tiles.length > perPage) { doc.setFontSize(7.5); doc.setTextColor(170, 178, 188); doc.text(ps('... en ' + (tiles.length - perPage) + ' tegels meer (zie berekening en Excel)'), M + 16, H - M - 40); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(170, 178, 188);
    const note = 'Op basis van ' + (meta.source ? 'de voorraad uit de PDF "' + meta.source + '"' : 'de ingevoerde inventaris') + ' - ' + res.foundCount + ' van ' + data.items.length + ' stoffen aangetroffen - basis: ' + MODES[meta.mode] + ' (' + nf(res.totalKg) + ' kg). Dit is niet noodzakelijk het vergunde maximum - voor de Seveso-bepaling telt dat maximum.';
    doc.text(doc.splitTextToSize(ps(note), W - 2 * M - 32), M + 16, H - M - 26);
    doc.setTextColor(0);
  }

  /* ---------------- PDF (A4 liggend) ---------------- */
  function makePdf() {
    if (!window.jspdf) { toast('PDF-bibliotheek niet geladen (eenmalig internet nodig)'); return; }
    if (!data.items.length) { toast('Geen stoffen om te exporteren'); return; }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const M = 22;
    const { rows, res, mode } = exportModel();
    const meta = data.meta;
    const ver = (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '');

    let y = M;
    if (typeof QHSE_LOGO !== 'undefined') {
      const lh = 26, lw = lh * (typeof QHSE_LOGO_ASPECT !== 'undefined' ? QHSE_LOGO_ASPECT : 2.5);
      try { doc.addImage(QHSE_LOGO, 'PNG', M, y - 4, lw, lh); } catch (e) {}
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(30);
    doc.text('Opslag gevaargoed - rondgang en Seveso-drempelberekening', W / 2, y + 10, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(90);
    doc.text(ps('Rondgang: ' + (meta.datum || today()) + (meta.door ? '  |  door: ' + meta.door : '') + '  |  basis: ' + MODES[mode] + '  |  ' + res.foundCount + ' van ' + rows.length + ' aangetroffen'), W - M, y + 6, { align: 'right' });
    doc.text(ps('App-versie ' + ver + '  |  ' + nf(res.totalKg) + ' kg in berekening' + (meta.source ? '  |  bron inventaris: ' + meta.source : '')), W - M, y + 16, { align: 'right' });
    y += 28;

    const colr = { hoog: [198, 40, 40], laag: [230, 120, 20], opgelet: [184, 150, 10], niet: [46, 125, 70] }[res.overall];
    doc.setFillColor(...colr); doc.rect(M, y, W - 2 * M, 14, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    doc.text(ps(OVERALL_TXT[res.overall]), M + 6, y + 10);
    y += 18;
    doc.setTextColor(30); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    const sl = ['H', 'P', 'E'].map(r => r + ':  Som q/QL = ' + f3(res.sum[r].l) + ' (' + cmpTxt(res.sum[r].l) + ')   Som q/QH = ' + f3(res.sum[r].h) + ' (' + cmpTxt(res.sum[r].h) + ')').join('        ');
    doc.text(ps(sl), M, y + 7);
    y += 13;
    if (meta.opm) { doc.setFontSize(6.8); doc.setTextColor(80); doc.text(ps('Opmerking: ' + meta.opm), M, y + 6, { maxWidth: W - 2 * M }); y += 10; }
    y += 4;

    const head = ['Nr', 'Productnaam', 'Inventaris\n(kg)', 'Aan-\ngetr.', 'Gecorr.\n(kg)', 'Gebruikt\n(kg)', 'VLAREM-rubrieken', 'H-zinnen', 'GHS', 'Cat.\nH', 'Cat.\nP', 'Cat.\nE/O', 'UN / ADR / VG',
      'q/QL\nH', 'q/QL\nP', 'q/QL\nE', 'q/QH\nH', 'q/QH\nP', 'q/QH\nE'];
    const v3 = (o, k) => (o ? f3(o[k]) : '');
    const body = rows.map(r => {
      const it = r.it, rr = r.rr;
      const eo = it.cat.E.concat(it.cat.O).join(', ');
      const unadr = [it.un, it.adr, it.vg].some(Boolean) ? [it.un || '-', it.adr || '-', it.vg || '-'].join(' / ') : '';
      return [String(r.nr), ps(it.name), nf(r.inv), r.found ? 'x' : '', r.corr == null ? '' : nf(r.corr), nf(r.used), ps(it.vlarem), ps(it.allH),
        it.ghs.map(g => g.replace('GHS', '')).join(','), it.cat.H.join(', '), it.cat.P.join(', '), eo, ps(unadr),
        v3(rr.H, 'l'), v3(rr.P, 'l'), v3(rr.E, 'l'), v3(rr.H, 'h'), v3(rr.P, 'h'), v3(rr.E, 'h')];
    });
    body.push(['', 'TOTAAL / SOM', nf(res.invKg), String(res.foundCount), '', nf(res.totalKg), '', '', '', '', '', '', '',
      f3(res.sum.H.l), f3(res.sum.P.l), f3(res.sum.E.l), f3(res.sum.H.h), f3(res.sum.P.h), f3(res.sum.E.h)]);

    const availW = W - 2 * M, availH = H - y - M - 12;
    const measure = (f, pad) => {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(f);
      const widths = head.map((h, ci) => {
        let w = 0; body.forEach(r => { w = Math.max(w, doc.getTextWidth(String(r[ci]))); });
        doc.setFont('helvetica', 'bold');
        const hw = Math.max(...h.split(/[\s\n]+/).map(x => doc.getTextWidth(x)));
        doc.setFont('helvetica', 'normal');
        return Math.max(w, hw) + 2 * pad + 1;
      });
      return { widths, total: widths.reduce((a, b) => a + b, 0) };
    };
    let single = null, multi = null;
    for (let f = 6.6; f >= 4.4; f -= 0.2) {
      const pad = 1.0; const m = measure(f, pad);
      if (m.total > availW) continue;
      if (!multi) multi = { f, pad, widths: m.widths, total: m.total };
      const rowH = f * 1.15 + 2 * pad, headH = 2 * f * 1.15 + 2 * pad;
      if (headH + rowH * body.length <= availH) { single = { f, pad, widths: m.widths, total: m.total }; break; }
    }
    const pick = (single && single.f >= 5.0) ? single : (multi || { f: 5, pad: 1, widths: null, total: 0 });
    const stretch = pick.widths ? Math.min(1.35, availW / pick.total) : 1;
    const colStyles = {};
    head.forEach((h, i) => { colStyles[i] = { halign: ([0, 2, 3, 4, 5].includes(i) || i >= 13) ? 'right' : 'left' }; if (pick.widths) colStyles[i].cellWidth = pick.widths[i] * stretch; });
    colStyles[0].halign = 'center'; colStyles[3].halign = 'center';
    doc.autoTable({
      head: [head], body, startY: y, margin: { left: M, right: M, bottom: M + 8 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: pick.f, cellPadding: pick.pad, lineColor: [200, 204, 206], lineWidth: 0.3, overflow: pick.widths ? 'visible' : 'linebreak', textColor: 30 },
      headStyles: { fillColor: [35, 40, 44], textColor: 255, fontSize: pick.f, fontStyle: 'bold', halign: 'center' },
      columnStyles: colStyles,
      didParseCell: (d) => {
        if (d.section !== 'body') return;
        const last = d.row.index === body.length - 1;
        if (last) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [225, 228, 230]; return; }
        const r = rows[d.row.index];
        if (r.found) d.cell.styles.fillColor = [255, 248, 214];
        if (d.column.index === 4 && r.corr != null && r.corr !== r.inv) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.textColor = [198, 40, 40]; }
        if (d.column.index >= 13 && d.cell.raw) {
          const v = parseFloat(String(d.cell.raw).replace(/\./g, '').replace(',', '.'));
          if (v >= 1) { d.cell.styles.textColor = [198, 40, 40]; d.cell.styles.fontStyle = 'bold'; }
          else if (v >= 0.9) { d.cell.styles.textColor = [200, 120, 0]; d.cell.styles.fontStyle = 'bold'; }
        }
      }
    });

    /* --- dashboard-pagina --- */
    doc.addPage();
    drawDashboardPage(doc, res, W, H, M);
    const dashPage = doc.getNumberOfPages();

    /* --- berekening met formules --- */
    doc.addPage();
    let y2 = M;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(30);
    doc.text('Berekening Seveso-drempelwaarden (waarde moet < 1 blijven)', M, y2 + 10); y2 += 22;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(60);
    const expl = 'Som q/Q = (ton stof 1 / drempel) + (ton stof 2 / drempel) + ... per rubriek H, P, E. Per stof geldt binnen een rubriek de laagste drempel van de gekozen categorieen. Waarde >= 1: drempel bereikt (QL = lage drempel, QH = hoge drempel). Bron: FOD WASO - Werkwijze voor het bepalen van de Sevesostatus. Hulpmiddel, geen juridische bepaling: laat de indeling bevestigen door de milieucoordinator/bevoegde overheid.';
    const el = doc.splitTextToSize(ps(expl), W - 2 * M); doc.text(el, M, y2 + 6); y2 += el.length * 9.5 + 8;
    ['H', 'P', 'E'].forEach(r => {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(30);
      doc.text('Rubriek ' + r + ' - ' + RUB_NAME[r], M, y2 + 8); y2 += 13;
      ['l', 'h'].forEach(k => {
        const p = formulaParts(res, r, k);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6); doc.setTextColor(50);
        const line = (k === 'l' ? 'Lage drempel ' : 'Hoge drempel ') + p.name + ' = ' + (p.empty ? 'geen stoffen' : p.terms + '  =  ' + p.values) + '  =  ' + f3(p.total) + '  (' + cmpTxt(p.total) + ')';
        const ls = doc.splitTextToSize(ps(line), W - 2 * M - 10);
        if (p.total >= 1) doc.setTextColor(198, 40, 40);
        doc.text(ls, M + 10, y2 + 6); y2 += ls.length * 9.2 + 2;
      });
      y2 += 4;
    });
    doc.autoTable({
      startY: y2 + 2, margin: { left: M, right: M },
      head: [['Cat.', 'Omschrijving', 'Ton', 'QL (ton)', 'Ton / QL', 'QH (ton)', 'Ton / QH']],
      body: res.cats.filter(c => c.ton > 0).map(c => [c.code, ps(c.label), nf(c.ton, 3), nf(c.ql), f3(c.vl), nf(c.qh), f3(c.vh)]),
      theme: 'grid', styles: { fontSize: 7.5, cellPadding: 2 }, headStyles: { fillColor: [35, 40, 44] },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
      didParseCell: (d) => {
        if (d.section !== 'body' || ![4, 6].includes(d.column.index)) return;
        const v = parseFloat(String(d.cell.raw).replace(/\./g, '').replace(',', '.'));
        if (v >= 1) { d.cell.styles.textColor = [198, 40, 40]; d.cell.styles.fontStyle = 'bold'; } else if (v >= 0.9) d.cell.styles.textColor = [200, 120, 0];
      }
    });
    const vlRows = res.vlarem.filter(v => v.kg > 0);
    if (vlRows.length) {
      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 14, margin: { left: M, right: M }, tableWidth: 300,
        head: [['VLAREM-rubriek', 'kg', 'ton', '# stoffen']],
        body: vlRows.map(v => [v.code, nf(v.kg), nf(v.kg / 1000, 3), String(v.n)]),
        theme: 'grid', styles: { fontSize: 7.5, cellPadding: 2 }, headStyles: { fillColor: [35, 40, 44] },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } }
      });
    }

    const n = doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      if (p === dashPage) continue;
      doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(120);
      doc.text(ps('Scandinavian Oil Services - Opslag gevaargoed - gegenereerd ' + today() + ' - versie ' + ver), M, H - 12);
      doc.text('Pagina ' + p + ' / ' + n, W - M, H - 12, { align: 'right' });
    }
    doc.save(today() + ' Seveso_Rondgang_Opslag_gevaargoed.pdf');
  }

  /* ---------------- Excel (ExcelJS, met formules) ---------------- */
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve();
    return loadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
  }
  const colL = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

  async function makeXlsx() {
    if (!data.items.length) { toast('Geen stoffen om te exporteren'); return; }
    try { toast('Excel maken…'); await loadExcelJS(); }
    catch (e) { toast('Excel-export vraagt eenmalig internet (ExcelJS kon niet geladen worden)'); return; }
    const wb = buildWorkbook(new ExcelJS.Workbook());
    const buf = await wb.xlsx.writeBuffer();
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), today() + ' Seveso_Rondgang_Opslag_gevaargoed.xlsx');
    toast('Excel gedownload ✓');
  }

  function buildWorkbook(wb) {
    const { rows, res, mode } = exportModel();
    const meta = data.meta;
    wb.creator = 'Scandinavian Oil Services'; wb.created = new Date();
    const ov = wb.addWorksheet('Overzicht');
    const iv = wb.addWorksheet('Inventaris', { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] });
    const ex = wb.addWorksheet('Uitleg');

    const DARK = 'FF23282C', YEL = 'FFFFF8D6', BLUE = 'FFE3EEF9', GREY = 'FFEEF0F0', WHITE = 'FFFFFFFF';
    const fill = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
    const bd = { top: { style: 'thin', color: { argb: 'FFC8CCCE' } }, bottom: { style: 'thin', color: { argb: 'FFC8CCCE' } }, left: { style: 'thin', color: { argb: 'FFC8CCCE' } }, right: { style: 'thin', color: { argb: 'FFC8CCCE' } } };
    const put = (ws, r, c, v, o = {}) => {
      const cell = ws.getCell(r, c); cell.value = v; cell.border = bd;
      if (o.fill) cell.fill = fill(o.fill); if (o.fmt) cell.numFmt = o.fmt; if (o.bold) cell.font = { bold: true };
      if (o.align) cell.alignment = o.align; return cell;
    };
    const head = (ws, r, c, v) => { const cell = ws.getCell(r, c); cell.value = v; cell.font = { bold: true, color: { argb: WHITE } }; cell.fill = fill(DARK); cell.border = bd; cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; };

    /* ===== Inventaris: kolommen ===== */
    const IC = {};
    const invCols = [
      ['name', 'Productnaam', 28], ['kg', 'Inventaris (kg)', 13], ['found', 'Aangetroffen (X)', 12], ['kgf', 'Aangetroffen /\ngecorrigeerd (kg)', 16], ['diff', 'Verschil (kg)', 11],
      ['used', 'Gebruikte kg\n(berekening)', 13], ['ton', 'Ton', 10], ['vl', 'VLAREM-rubrieken', 28], ['un', 'UN', 8], ['adr', 'ADR-klasse', 9], ['vg', 'Verpakkings-\ngroep', 11], ['lit', 'Liters', 9],
      ['allH', 'Alle H-zinnen', 34], ...GHS.map((g, i) => ['g' + (i + 1), g[0], 7]), ['ghsT', 'GHS-symbolen', 22],
      ['cH', 'Cat. H', 10], ['cP', 'Cat. P', 12], ['cE', 'Cat. E', 9], ['cO', 'Cat. O', 9],
      ['uH', 'Gebruikte\ncat. H', 11], ['uP', 'Gebruikte\ncat. P', 11], ['uE', 'Gebruikte\ncat. E', 11],
      ['qlH', 'q/QL\nrubriek H', 10], ['qlP', 'q/QL\nrubriek P', 10], ['qlE', 'q/QL\nrubriek E', 10],
      ['qhH', 'q/QH\nrubriek H', 10], ['qhP', 'q/QH\nrubriek P', 10], ['qhE', 'q/QH\nrubriek E', 10],
      ['sds', 'SDS-referentie', 28], ['opm', 'Opmerking / afwijking', 40]
    ];
    invCols.forEach((c, i) => { IC[c[0]] = i + 1; iv.getColumn(i + 1).width = c[2]; });
    const HR = 4, R1 = 5, R2 = HR + rows.length;
    const L = (k) => colL(IC[k]);
    const irng = (k) => `Inventaris!$${L(k)}$${R1}:$${L(k)}$${R2}`;

    /* ===== Overzicht ===== */
    [12, 12, 14, 16, 16, 12, 12, 14, 12, 12, 62].forEach((w, i) => ov.getColumn(i + 1).width = w);
    ov.getCell(1, 1).value = 'Opslag gevaargoed — rondgang en Seveso-drempelberekening'; ov.getCell(1, 1).font = { bold: true, size: 14 };
    ov.getCell(2, 1).value = `Rondgang ${meta.datum || ''}${meta.door ? ' · door ' + meta.door : ''} · gegenereerd ${today()} · app-versie ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : ''}${meta.source ? ' · bron inventaris: ' + meta.source : ''}`;
    ov.getCell(2, 1).font = { italic: true, size: 9 };
    put(ov, 3, 1, 'Berekenen met:', { bold: true });
    ov.mergeCells(3, 2, 3, 3);
    const basisCell = put(ov, 3, 2, MODES[mode], { fill: YEL, bold: true });
    basisCell.dataValidation = { type: 'list', allowBlank: false, formulae: ['"' + MODES.alle + ',' + MODES.gevonden + '"'] };
    ov.getCell(3, 4).value = '← kies hier de basis (Volledige inventaris / Enkel aangetroffen); alles herberekent automatisch.';
    ov.getCell(3, 4).font = { italic: true, size: 9 };
    const BASIS = 'Overzicht!$B$3';

    const SUMH = 6, CATH = 13;
    const cStart = CATH + 1;
    const customs = rows.filter(r => r.it.customRubric && num(r.it.customQL) > 0 && num(r.it.customQH) > 0);
    const cEnd = cStart + CATS.length - 1 + customs.length;
    const rubRange = `$B$${cStart}:$B$${cEnd}`;

    ov.getCell(SUMH - 1, 1).value = 'SOMMATIEREGEL PER RUBRIEK (waarde moet < 1 blijven)'; ov.getCell(SUMH - 1, 1).font = { bold: true };
    ['Rubriek', 'Som q/QL\n(lage drempel)', 'Som q/QH\n(hoge drempel)', 'Status lage drempel', 'Status hoge drempel'].forEach((h, i) => head(ov, SUMH, i + 1, h));
    ov.getRow(SUMH).height = 30;
    const sumRow = {};
    const stTxt = (v) => v >= 1 ? 'BEREIKT (>= 1)' : (v >= 0.9 ? 'OPGELET (>= 0,9)' : 'Onder (< 1)');
    ['H', 'P', 'E'].forEach((r, i) => {
      const row = SUMH + 1 + i; sumRow[r] = row;
      put(ov, row, 1, r, { bold: true, align: { horizontal: 'center' } });
      put(ov, row, 2, { formula: `SUMIF(${rubRange},"${r}",$I$${cStart}:$I$${cEnd})`, result: res.sum[r].l }, { fmt: '0.000' });
      put(ov, row, 3, { formula: `SUMIF(${rubRange},"${r}",$J$${cStart}:$J$${cEnd})`, result: res.sum[r].h }, { fmt: '0.000' });
      put(ov, row, 4, { formula: `IF(B${row}>=1,"BEREIKT (>= 1)",IF(B${row}>=0.9,"OPGELET (>= 0,9)","Onder (< 1)"))`, result: stTxt(res.sum[r].l) });
      put(ov, row, 5, { formula: `IF(C${row}>=1,"BEREIKT (>= 1)",IF(C${row}>=0.9,"OPGELET (>= 0,9)","Onder (< 1)"))`, result: stTxt(res.sum[r].h) });
    });
    put(ov, SUMH + 4, 1, 'Totaal kg', { bold: true });
    put(ov, SUMH + 4, 2, { formula: `SUM(${irng('used')})`, result: res.totalKg }, { fmt: '#,##0' });

    ov.mergeCells(SUMH, 7, SUMH + 1, 11);
    const oc = ov.getCell(SUMH, 7);
    oc.value = { formula: `IF(OR(MAX($G$${cStart}:$G$${cEnd})>=1,C${sumRow.H}>=1,C${sumRow.P}>=1,C${sumRow.E}>=1),"HOGEDREMPELINRICHTING",IF(OR(MAX($F$${cStart}:$F$${cEnd})>=1,B${sumRow.H}>=1,B${sumRow.P}>=1,B${sumRow.E}>=1),"LAGEDREMPELINRICHTING","Niet onderworpen (onder de lage drempel)"))`,
      result: res.overall === 'hoog' ? 'HOGEDREMPELINRICHTING' : (res.overall === 'laag' ? 'LAGEDREMPELINRICHTING' : 'Niet onderworpen (onder de lage drempel)') };
    oc.font = { bold: true, size: 13, color: { argb: WHITE } };
    oc.fill = fill({ hoog: 'FFC62828', laag: 'FFE67814', opgelet: 'FF2E7D46', niet: 'FF2E7D46' }[res.overall]);
    oc.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    ov.getCell(CATH - 1, 1).value = 'BEREKENING PER CATEGORIE'; ov.getCell(CATH - 1, 1).font = { bold: true };
    ['Cat.', 'Rubriek', 'Ton\n(alle stoffen in cat.)', 'QL (ton)', 'QH (ton)', 'Ton / QL\n(categorie apart)', 'Ton / QH\n(categorie apart)', 'Ton gebruikt\nin sommatie', 'Term lage\n(ton / QL)', 'Term hoge\n(ton / QH)', 'Omschrijving'].forEach((h, i) => head(ov, CATH, i + 1, h));
    ov.getRow(CATH).height = 42;
    const catCol = { H: 'cH', P: 'cP', E: 'cE', O: 'cO' };
    const usedCol = { H: 'uH', P: 'uP', E: 'uE' };
    const groupTon = (r, code) => { const g = res.groups[r] && res.groups[r].get(code); return g ? g.ton : 0; };
    CATS.forEach((c, i) => {
      const row = cStart + i; const rc = res.cats[i];
      put(ov, row, 1, c.code, { bold: true }); put(ov, row, 2, c.r, { align: { horizontal: 'center' } });
      put(ov, row, 3, { formula: `SUMPRODUCT(--ISNUMBER(SEARCH(A${row},${irng(catCol[c.r])})),${irng('ton')})`, result: rc.ton }, { fmt: '#,##0.000' });
      put(ov, row, 4, c.ql, { fmt: '#,##0' }); put(ov, row, 5, c.qh, { fmt: '#,##0' });
      put(ov, row, 6, { formula: `C${row}/D${row}`, result: rc.vl }, { fmt: '0.000' });
      put(ov, row, 7, { formula: `C${row}/E${row}`, result: rc.vh }, { fmt: '0.000' });
      if (c.r === 'O') { put(ov, row, 8, null); put(ov, row, 9, null); put(ov, row, 10, null); }
      else {
        const gt = groupTon(c.r, c.code);
        put(ov, row, 8, { formula: `SUMIF(${irng(usedCol[c.r])},A${row},${irng('ton')})`, result: gt }, { fmt: '#,##0.000' });
        put(ov, row, 9, { formula: `H${row}/D${row}`, result: gt / c.ql }, { fmt: '0.000' });
        put(ov, row, 10, { formula: `H${row}/E${row}`, result: gt / c.qh }, { fmt: '0.000' });
      }
      put(ov, row, 11, c.label);
    });
    customs.forEach((cr, i) => {
      const row = cStart + CATS.length + i; const it = cr.it;
      const iRow = R1 + rows.indexOf(cr);
      const ql = num(it.customQL), qh = num(it.customQH);
      put(ov, row, 1, 'eigen', { bold: true }); put(ov, row, 2, it.customRubric, { align: { horizontal: 'center' } });
      put(ov, row, 3, null); put(ov, row, 4, ql, { fmt: '#,##0.###' }); put(ov, row, 5, qh, { fmt: '#,##0.###' }); put(ov, row, 6, null); put(ov, row, 7, null);
      put(ov, row, 8, { formula: `Inventaris!$${L('ton')}$${iRow}`, result: cr.rr.ton }, { fmt: '#,##0.000' });
      put(ov, row, 9, { formula: `H${row}/D${row}`, result: cr.rr.ton / ql }, { fmt: '0.000' });
      put(ov, row, 10, { formula: `H${row}/E${row}`, result: cr.rr.ton / qh }, { fmt: '0.000' });
      put(ov, row, 11, (it.name || 'benoemde stof') + ' (eigen drempel)');
    });

    let fr = cEnd + 3;
    ov.getCell(fr - 1, 1).value = 'UITGESCHREVEN FORMULE (momentopname bij export; de cijfers hierboven rekenen live mee)'; ov.getCell(fr - 1, 1).font = { bold: true };
    ['H', 'P', 'E'].forEach(r => ['l', 'h'].forEach(k => {
      const p = formulaParts(res, r, k);
      ov.mergeCells(fr, 1, fr, 11);
      const cell = ov.getCell(fr, 1);
      cell.value = `Rubriek ${r} · ${k === 'l' ? 'lage' : 'hoge'} drempel · ${p.name} = ${p.empty ? 'geen stoffen' : p.terms + '  =  ' + p.values}  =  ${f3(p.total)}  (${cmpTxt(p.total)})`;
      cell.alignment = { wrapText: true, vertical: 'top' }; ov.getRow(fr).height = p.empty ? 16 : 30;
      if (p.total >= 1) cell.font = { color: { argb: 'FFC62828' }, bold: true };
      fr++;
    }));

    fr += 2;
    ov.getCell(fr - 1, 1).value = 'TOTAAL PER VLAREM-RUBRIEK (17.x) — een stof met meerdere rubrieken telt in elke rubriek mee'; ov.getCell(fr - 1, 1).font = { bold: true };
    ['VLAREM-rubriek', 'kg', 'ton', '# stoffen'].forEach((h, i) => head(ov, fr, i + 1, h));
    fr++;
    const vlRow = {};
    res.vlarem.forEach(v => {
      vlRow[v.code] = fr;
      put(ov, fr, 1, v.code, { bold: true });
      const m = `ISNUMBER(SEARCH(", "&A${fr}&",",", "&${irng('vl')}&","))`;
      put(ov, fr, 2, { formula: `SUMPRODUCT(--${m},${irng('used')})`, result: v.kg }, { fmt: '#,##0' });
      put(ov, fr, 3, { formula: `B${fr}/1000`, result: v.kg / 1000 }, { fmt: '#,##0.000' });
      put(ov, fr, 4, { formula: `SUMPRODUCT(--${m},--(${irng('used')}>0))`, result: v.n });
      fr++;
    });


    /* ----- opslag t.o.v. vergunning (ton) ----- */
    const permitKeys = Object.keys(data.meta.permit || {}).filter(k => permitOf(k) > 0);
    if (permitKeys.length) {
      fr += 2;
      ov.getCell(fr - 1, 1).value = 'OPSLAG T.O.V. VERGUNNING (ton) — vergund-kolom aanpasbaar'; ov.getCell(fr - 1, 1).font = { bold: true };
      ['Code', 'Huidig (ton)', 'Vergund (ton)', 'Marge (ton)', 'Status'].forEach((h, i) => head(ov, fr, i + 1, h));
      fr++;
      permitKeys.sort((a, b) => a.localeCompare(b, 'nl', { numeric: true })).forEach(k => {
        const ci = CATS.findIndex(c => c.code === k);
        let cur = 0, ref;
        if (ci >= 0) { cur = res.cats[ci].ton; ref = `C${cStart + ci}`; }
        else { const v = res.vlarem.find(x => x.code === k); cur = v ? v.kg / 1000 : 0; ref = v ? `C${vlRow[k]}` : '0'; }
        const pm = permitOf(k);
        put(ov, fr, 1, k, { bold: true });
        put(ov, fr, 2, { formula: ref, result: cur }, { fmt: '#,##0.000' });
        put(ov, fr, 3, pm, { fill: YEL, fmt: '#,##0.###' });
        put(ov, fr, 4, { formula: `C${fr}-B${fr}`, result: pm - cur }, { fmt: '#,##0.000' });
        put(ov, fr, 5, { formula: `IF(B${fr}>C${fr},"BOVEN vergunning","Binnen vergunning")`, result: cur > pm ? 'BOVEN vergunning' : 'Binnen vergunning' });
        fr++;
      });
    }

    /* ===== Inventaris: inhoud ===== */
    iv.getCell(1, 1).value = 'Inventaris en rondgang — gele cellen aanpasbaar (kg, X = aangetroffen, gecorrigeerde kg, categorieën als tekst bv. "P5c, H3", H-zinnen, GHS = X)';
    iv.getCell(1, 1).font = { bold: true };
    iv.getCell(2, 1).value = 'Gebruikte categorie = de categorie met de laagste drempel binnen de rubriek (formule). Verander je een categorie-tekst, dan herberekent alles automatisch.';
    iv.getCell(2, 1).font = { italic: true, size: 9 };
    invCols.forEach((c, i) => head(iv, HR, i + 1, c[1]));
    iv.getRow(HR).height = 42;

    const ordered = (r) => CATS.filter(c => c.r === r).sort((a, b) => a.ql - b.ql || a.qh - b.qh);
    const usedFormula = (r, rowN) => {
      const col = `$${L(catCol[r])}${rowN}`;
      let f = '""';
      ordered(r).reverse().forEach(c => { f = `IF(ISNUMBER(SEARCH("${c.code}",${col})),"${c.code}",${f})`; });
      return f;
    };
    const catRange = `Overzicht!$A$${cStart}:$A$${cStart + CATS.length - 1}`;
    const lookup = (colLetter, codeCell) => `INDEX(Overzicht!$${colLetter}$${cStart}:$${colLetter}$${cStart + CATS.length - 1},MATCH(${codeCell},${catRange},0))`;

    rows.forEach((rw, idx) => {
      const r = R1 + idx; const it = rw.it; const rr = rw.rr;
      const set = (k, v, o) => put(iv, r, IC[k], v, o);
      set('name', it.name, { fill: YEL });
      set('kg', rw.inv, { fill: YEL, fmt: '#,##0' });
      set('found', rw.found ? 'X' : null, { fill: YEL, align: { horizontal: 'center' } });
      set('kgf', rw.corr, { fill: YEL, fmt: '#,##0' });
      set('diff', { formula: `IF(AND(${L('found')}${r}="X",${L('kgf')}${r}<>""),${L('kgf')}${r}-${L('kg')}${r},"")`, result: (rw.found && rw.corr != null) ? rw.corr - rw.inv : '' }, { fmt: '#,##0' });
      set('used', { formula: `IF(${BASIS}="${MODES.gevonden}",IF(${L('found')}${r}="X",IF(${L('kgf')}${r}<>"",${L('kgf')}${r},${L('kg')}${r}),0),IF(${L('kgf')}${r}<>"",${L('kgf')}${r},${L('kg')}${r}))`, result: rw.used }, { fmt: '#,##0' });
      set('ton', { formula: `${L('used')}${r}/1000`, result: rr.ton }, { fmt: '#,##0.000' });
      set('vl', vlaremTokens(it.vlarem).length ? vlaremTokens(it.vlarem).join(', ') : it.vlarem, { fill: YEL });
      set('un', it.un, { fill: BLUE }); set('adr', it.adr, { fill: BLUE }); set('vg', it.vg, { fill: BLUE });
      set('lit', it.liters == null ? null : it.liters, { fill: BLUE, fmt: '#,##0' });
      set('allH', it.allH, { fill: BLUE });
      GHS.forEach((g, gi) => set('g' + (gi + 1), it.ghs.includes(g[0]) ? 'X' : null, { fill: YEL, align: { horizontal: 'center' } }));
      const parts = GHS.map((g, gi) => `IF(${L('g' + (gi + 1))}${r}="X","${g[0]}, ","")`).join('&');
      set('ghsT', { formula: `IF(LEN(${parts})=0,"",LEFT(${parts},LEN(${parts})-2))`, result: it.ghs.join(', ') });
      set('cH', it.cat.H.join(', '), { fill: YEL }); set('cP', it.cat.P.join(', '), { fill: YEL }); set('cE', it.cat.E.join(', '), { fill: YEL }); set('cO', it.cat.O.join(', '), { fill: YEL });
      ['H', 'P', 'E'].forEach(rub => {
        const c = rr[rub];
        const customHere = it.customRubric === rub && num(it.customQL) > 0 && num(it.customQH) > 0;
        const uCell = `${L(usedCol[rub])}${r}`;
        if (customHere) {
          set(usedCol[rub], 'eigen');
          set('ql' + rub, { formula: `${L('ton')}${r}/${num(it.customQL)}`, result: c.l }, { fmt: '0.000' });
          set('qh' + rub, { formula: `${L('ton')}${r}/${num(it.customQH)}`, result: c.h }, { fmt: '0.000' });
        } else {
          set(usedCol[rub], { formula: usedFormula(rub, r), result: c ? c.code : '' });
          set('ql' + rub, { formula: `IF(${uCell}="","",${L('ton')}${r}/${lookup('D', uCell)})`, result: c ? c.l : '' }, { fmt: '0.000' });
          set('qh' + rub, { formula: `IF(${uCell}="","",${L('ton')}${r}/${lookup('E', uCell)})`, result: c ? c.h : '' }, { fmt: '0.000' });
        }
      });
      set('sds', it.sds, { fill: YEL }); set('opm', it.opm, { fill: BLUE });
    });
    const TR = R2 + 1;
    put(iv, TR, 1, 'TOTAAL', { bold: true });
    put(iv, TR, IC.kg, { formula: `SUM(${L('kg')}${R1}:${L('kg')}${R2})`, result: res.invKg }, { fmt: '#,##0', bold: true });
    put(iv, TR, IC.found, { formula: `COUNTIF(${L('found')}${R1}:${L('found')}${R2},"X")`, result: res.foundCount }, { bold: true, align: { horizontal: 'center' } });
    put(iv, TR, IC.used, { formula: `SUM(${L('used')}${R1}:${L('used')}${R2})`, result: res.totalKg }, { fmt: '#,##0', bold: true });
    put(iv, TR, IC.ton, { formula: `SUM(${L('ton')}${R1}:${L('ton')}${R2})`, result: res.totalKg / 1000 }, { fmt: '#,##0.000', bold: true });
    ['H', 'P', 'E'].forEach(rub => ['ql', 'qh'].forEach(p => {
      const k = p + rub; const kind = p === 'ql' ? 'l' : 'h';
      put(iv, TR, IC[k], { formula: `SUM(${L(k)}${R1}:${L(k)}${R2})`, result: res.sum[rub][kind] }, { fmt: '0.000', bold: true });
    }));
    for (let k = 1; k <= invCols.length; k++) { const c = iv.getCell(TR, k); c.fill = fill(GREY); c.border = bd; }
    iv.autoFilter = { from: { row: HR, column: 1 }, to: { row: R2, column: invCols.length } };

    const addCF = (ws, ref) => ws.addConditionalFormatting({ ref, rules: [
      { type: 'cellIs', operator: 'greaterThanOrEqual', formulae: [1], style: { font: { color: { argb: 'FFC62828' }, bold: true } } },
      { type: 'cellIs', operator: 'between', formulae: [0.9, 0.99999], style: { font: { color: { argb: 'FFE67814' }, bold: true } } }] });
    addCF(ov, `B${SUMH + 1}:C${SUMH + 3}`); addCF(ov, `F${cStart}:J${cEnd}`);
    addCF(iv, `${L('qlH')}${R1}:${L('qhE')}${TR}`);

    /* ===== Uitleg ===== */
    ex.getColumn(1).width = 26; ex.getColumn(2).width = 110;
    const lines = [
      ['Sommatieregel', 'Per rubriek (H gezondheid, P fysisch, E milieu) apart: Som q/QL = q1/QL1 + q2/QL2 + …  en  Som q/QH = q1/QH1 + q2/QH2 + …  (q = hoeveelheid in ton, Q = drempel van de categorie). De uitkomst is een waarde: < 1 = onder de drempel, ≥ 1 = drempel bereikt.'],
      ['Meerdere categorieën', 'Behoort een stof binnen eenzelfde rubriek tot meerdere categorieën, dan geldt de laagste drempelwaarde van die rubriek (kolom "Gebruikte cat.").'],
      ['Uitkomst', 'Som q/QH ≥ 1 → hogedrempelinrichting · Som q/QL ≥ 1 → lagedrempelinrichting · anders niet onderworpen. Daarnaast wordt elke categorie ook apart getoetst (Ton / QL en Ton / QH).'],
      ['Rondgang', 'X in "Aangetroffen" = stof aangetroffen. "Aangetroffen / gecorrigeerd" = werkelijke kg (leeg = inventaris-hoeveelheid). Basis "Volledige inventaris" telt alle stoffen mee (met correcties); "Enkel aangetroffen" enkel de aangevinkte.'],
      ['Kleurcode', 'Zwart/groen < 0,9 · oranje 0,9 tot < 1 · rood ≥ 1.'],
      ['Bron', 'FOD WASO — Werkwijze voor het bepalen van de Sevesostatus van een onderneming (werk.belgie.be).'],
      ['Let op', 'Hulpmiddel, geen juridische Seveso-bepaling. Reken met de maximaal vergunde hoeveelheden. Laat de definitieve indeling bevestigen door de milieucoördinator / bevoegde overheid.'],
      ['', ''], ['Legenda categorieën', 'Code — omschrijving — QL / QH (ton)']
    ];
    lines.forEach((l, i) => { ex.getCell(i + 1, 1).value = l[0]; ex.getCell(i + 1, 1).font = { bold: true }; ex.getCell(i + 1, 2).value = l[1]; ex.getCell(i + 1, 2).alignment = { wrapText: true, vertical: 'top' }; });
    CATS.forEach((c, i) => { ex.getCell(lines.length + 1 + i, 1).value = c.code; ex.getCell(lines.length + 1 + i, 2).value = `${c.label} — ${nf(c.ql)} / ${nf(c.qh)} ton`; });
    return wb;
  }

  return { open, renderPage, onClick, onField, load, _parsePdfPages: parsePdfPages, _parseSimple: parseSimple, _buildWorkbook: buildWorkbook, _calc: calc, _setData: (d) => { data = d; }, _ui: ui };
})();
