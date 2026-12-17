/* =====================================================================
   QHSE Inspectietool — app.js
   Vanilla JS, geen framework nodig. Werkt 100% offline (IndexedDB).
   ===================================================================== */

const state = {
  view: 'home',        // home | form | history | view | dashboard | seveso
  checklistId: null,
  draft: null,          // huidige inspectie in bewerking
  inspections: [],       // cache van alle opgeslagen inspecties (metadata only, geen foto's)
  viewingId: null
};

const $app = document.getElementById('app');

function uid(prefix) {
  return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function getChecklist(id) {
  return QHSE_CHECKLISTS.find(c => c.id === id);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysISO(isoDate, days) {
  const d = new Date(isoDate + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ---------------------------------------------------------------------
   Veilig laden van inspecties uit IndexedDB.
   Filtert records die niet bij een gekende checklist horen (bv. data van
   een andere app die toevallig dezelfde browser-oorsprong deelt, of een
   verouderd/gewijzigd formaat uit een vorige versie) — zo kan zulke data
   de rest van de app nooit meer doen crashen.
--------------------------------------------------------------------- */
async function loadInspections() {
  const all = await QHSE_DB.getAllInspections();
  return all.filter(insp => insp && typeof insp.checklistId === 'string' && !!getChecklist(insp.checklistId));
}

/* ---------------------------------------------------------------------
   Init
--------------------------------------------------------------------- */
async function init() {
  state.inspections = await loadInspections();
  render();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

/* ---------------------------------------------------------------------
   Nieuwe inspectie starten
--------------------------------------------------------------------- */
function newInspection(checklistId) {
  const checklist = getChecklist(checklistId);
  const metaValues = {};
  checklist.meta.forEach(f => {
    if (f.type === 'hoses') metaValues[f.id] = [];
    else if (f.type === 'multiselect') metaValues[f.id] = [];
    else if (f.type === 'date') metaValues[f.id] = todayISO();
    else metaValues[f.id] = '';
  });
  const answers = {};
  checklist.sections.forEach(sec => sec.questions.forEach(q => {
    answers[q.id] = { status: null, note: '', photos: [], checks: [], actieDoor: [], deadline: '', dateValue: '' };
  }));

  state.draft = {
    id: uid('insp'),
    checklistId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    meta: metaValues,
    answers,
    samples: checklist.sample ? [] : null,
    samples2: checklist.sample2 ? [] : null,
    signature: null,
    algemeneOpmerking: '',
    finished: false
  };
  state.view = 'form';
  render();
}

function openInspection(id) {
  const insp = state.inspections.find(i => i.id === id);
  if (!insp) return;
  state.draft = JSON.parse(JSON.stringify(insp));
  state.checklistId = insp.checklistId;
  const cl = getChecklist(insp.checklistId);
  if (cl && cl.sample2Type === 'hazardList' && Array.isArray(state.draft.samples2)) {
    state.draft.samples2 = state.draft.samples2.map(normalizeHazardItem);
  }
  if (state.draft.answers) {
    Object.values(state.draft.answers).forEach(a => {
      a.actieDoor = Array.isArray(a.actieDoor) ? a.actieDoor : (a.actieDoor ? [a.actieDoor] : []);
      if (typeof a.dateValue === 'undefined') a.dateValue = '';
    });
  }
  state.view = 'form';
  render();
}

function viewInspection(id) {
  state.viewingId = id;
  state.view = 'view';
  render();
}

async function saveDraft(silent) {
  captureSignature();
  state.draft.updatedAt = new Date().toISOString();
  await QHSE_DB.saveInspection(state.draft);
  state.inspections = await loadInspections();
  if (!silent) toast('Opgeslagen ✓');
}

async function deleteInspection(id) {
  if (!confirm('Deze inspectie definitief verwijderen?')) return;
  await QHSE_DB.deleteInspection(id);
  state.inspections = await loadInspections();
  render();
}

function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------------------------------------------------------------------
   RENDER: router
--------------------------------------------------------------------- */
function render() {
  $app.classList.toggle('wide', state.view === 'seveso');
  if (state.view === 'home') return renderHome();
  if (state.view === 'form') return renderForm();
  if (state.view === 'history') return renderHistory();
  if (state.view === 'dashboard') return renderDashboard();
  if (state.view === 'view') return renderViewInspection();
  if (state.view === 'seveso') return SEVESO.renderPage();
}

function logoImg(cls) {
  return `<img src="${QHSE_LOGO}" class="${cls || 'logo'}" alt="Scandinavian Oil Services">`;
}

/* ---------------------------------------------------------------------
   HOME
--------------------------------------------------------------------- */
function renderHome() {
  const openCount = state.inspections.filter(i => !i.finished).length;
  const nokCount = countAllNok(state.inspections);

  $app.innerHTML = `
    <header class="topbar">
      <button class="icon-btn ghost-btn" data-action="go-dashboard" title="Dashboard">📊</button>
      <div class="brand">
        ${logoImg('brand-logo')}
        <span class="brand-sub">Inspectietool</span>
      </div>
      <span class="icon-btn ghost-btn spacer"></span>
    </header>

    <div class="stat-row">
      <div class="stat-card">
        <div class="stat-value">${state.inspections.length}</div>
        <div class="stat-label">Inspecties totaal</div>
      </div>
      <div class="stat-card warn">
        <div class="stat-value">${nokCount}</div>
        <div class="stat-label">Openstaande NOK's</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${openCount}</div>
        <div class="stat-label">Niet afgewerkt</div>
      </div>
    </div>

    <h2 class="section-title">Kies een checklist</h2>
    <div class="checklist-grid">
      ${QHSE_CHECKLISTS.map(c => `
        <button class="checklist-card" style="--accent:${c.color}" data-action="new" data-id="${c.id}">
          <span class="cc-title">${c.title}</span>
          <span class="cc-sub">${c.subtitle}</span>
        </button>
      `).join('')}
    </div>

    <h2 class="section-title">Opslag &amp; Seveso</h2>
    <div class="checklist-grid">
      <button class="checklist-card" style="--accent:#8e2a2a" data-action="sv-open">
        <span class="cc-title">Opslag gevaargoed</span>
        <span class="cc-sub">Seveso-drempelwaarden &amp; inventaris stoffen</span>
      </button>
    </div>

    <button class="link-btn" data-action="go-history">📁 Bekijk alle inspecties (${state.inspections.length})</button>

    <footer class="footnote">Scandinavian Oil Services — Blending &amp; Logistics B.V. · werkt volledig offline</footer>
  `;
  bindGlobal();
}

function countAllNok(list) {
  let n = 0;
  list.forEach(insp => {
    Object.values(insp.answers || {}).forEach(a => { if (a.status === 'NOK') n++; });
  });
  return n;
}

/* ---------------------------------------------------------------------
   HISTORY
--------------------------------------------------------------------- */
function renderHistory() {
  const sorted = [...state.inspections].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  $app.innerHTML = `
    <header class="topbar">
      <button class="icon-btn" data-action="go-home">←</button>
      <div class="brand"><span class="brand-mark">Alle inspecties</span></div>
      <span></span>
    </header>
    <div class="list">
      ${sorted.length === 0 ? '<p class="empty">Nog geen inspecties opgeslagen.</p>' : sorted.map(insp => {
        const cl = getChecklist(insp.checklistId);
        const nok = Object.values(insp.answers || {}).filter(a => a.status === 'NOK').length;
        return `
        <div class="list-item" style="--accent:${cl.color}">
          <div class="li-main" data-action="open-view" data-id="${insp.id}">
            <div class="li-title">${cl.title}${insp.finished ? '' : ' <span class="badge draft">concept</span>'}</div>
            <div class="li-sub">${insp.meta.naam || ''} · ${insp.meta.datum || ''}</div>
          </div>
          <div class="li-side">
            ${nok > 0 ? `<span class="badge nok">${nok} NOK</span>` : '<span class="badge ok">OK</span>'}
            <button class="icon-btn small" data-action="open-edit" data-id="${insp.id}" title="Bewerken">✏️</button>
            <button class="icon-btn small" data-action="delete" data-id="${insp.id}" title="Verwijderen">🗑️</button>
          </div>
        </div>`;
      }).join('')}
    </div>
  `;
  bindGlobal();
}

/* ---------------------------------------------------------------------
   DASHBOARD — alle actiepunten (NOK's)
--------------------------------------------------------------------- */
function renderDashboard() {
  const rows = [];
  state.inspections.forEach(insp => {
    const cl = getChecklist(insp.checklistId);
    cl.sections.forEach(sec => sec.questions.forEach(q => {
      const a = insp.answers[q.id];
      if (a && a.status === 'NOK') {
        rows.push({ insp, cl, sec, q, a });
      }
    }));
    (insp.samples || []).forEach(s => {
      if (sampleRowHasNok(cl, s)) rows.push({ insp, cl, sample: s, sampleLabel: cl.sampleTitle });
    });
  });
  rows.sort((r1, r2) => (r2.insp.updatedAt || '').localeCompare(r1.insp.updatedAt || ''));

  $app.innerHTML = `
    <header class="topbar">
      <button class="icon-btn" data-action="go-home">←</button>
      <div class="brand"><span class="brand-mark">Actiepunten (NOK)</span></div>
      <span></span>
    </header>
    <div class="list">
      ${rows.length === 0 ? '<p class="empty">Geen openstaande NOK-punten 🎉</p>' : rows.map(r => `
        <div class="list-item" style="--accent:${r.cl.color}">
          <div class="li-main" data-action="open-view" data-id="${r.insp.id}">
            <div class="li-title">${r.cl.title} · ${r.insp.meta.naam || ''}</div>
            <div class="li-sub">${r.sample ? (r.sampleLabel + ': ' + (r.sample.naam || '-') + ' (UN ' + (r.sample.un || '-') + ')') : (r.q.num ? r.q.num + '. ' : '') + r.q.text}</div>
            <div class="li-date">${r.insp.meta.datum || ''}</div>
          </div>
          <span class="badge nok">NOK</span>
        </div>
      `).join('')}
    </div>
  `;
  bindGlobal();
}

/* ---------------------------------------------------------------------
   VIEW (read-only) van een opgeslagen inspectie + PDF/deel-knoppen
--------------------------------------------------------------------- */
function renderViewInspection() {
  const insp = state.inspections.find(i => i.id === state.viewingId);
  if (!insp) { state.view = 'history'; return render(); }
  const cl = getChecklist(insp.checklistId);

  $app.innerHTML = `
    <header class="topbar">
      <button class="icon-btn" data-action="go-history">←</button>
      <div class="brand"><span class="brand-mark">${cl.title}</span></div>
      <button class="icon-btn" data-action="open-edit" data-id="${insp.id}">✏️</button>
    </header>
    <div class="form-wrap" id="viewWrap"><p class="empty">Bezig met laden…</p></div>
    <div class="action-bar">
      <button class="btn secondary" data-action="export-pdf" data-id="${insp.id}">📄 PDF genereren</button>
      <button class="btn primary" data-action="share-pdf" data-id="${insp.id}">📤 Delen met team</button>
    </div>
  `;
  bindGlobal();
  renderSummaryHtml(insp, cl);
}

function renderSummaryHtml(insp, cl) {
  const metaHtml = cl.meta.map(f => {
    let val = insp.meta[f.id];
    if (f.type === 'hoses') {
      val = (val || []).map(h => `${h.naam || 'slang'} — cert. ${h.cert || '-'} (${h.keuring === 'ok' ? 'gekeurd OK' : h.keuring === 'nok' ? 'NIET conform' : 'onbekend'})${h.keuring === 'nok' && h.note ? ' — ' + h.note : ''}`).join('<br>');
    } else if (Array.isArray(val)) val = val.join(', ');
    return `<div class="meta-row"><span>${f.label}</span><strong>${val || '-'}</strong></div>`;
  }).join('');

  const sectionsHtml = cl.sections.map(sec => `
    <div class="view-section">
      <h3>${sec.name}</h3>
      ${sec.questions.map(q => {
        const a = insp.answers[q.id] || {};
        return `<div class="view-q ${a.status === 'NOK' ? 'is-nok' : ''}">
          <div class="vq-text">${q.num ? `<strong>${q.num}.</strong> ` : ''}${q.text}</div>
          ${q.hint ? `<div class="vq-hint">${q.hint}</div>` : ''}
          <div class="vq-status status-${(a.status || 'leeg').toLowerCase()}">${a.status || '—'}</div>
          ${(a.checks && a.checks.length) ? `<div class="vq-checks">${a.checks.join(' · ')}</div>` : ''}
          ${a.note ? `<div class="vq-note">${a.note}</div>` : ''}
          ${(a.status === 'NOK' && ((a.actieDoor && a.actieDoor.length) || a.deadline)) ? `<div class="vq-note"><strong>Actie door:</strong> ${(Array.isArray(a.actieDoor) ? a.actieDoor.join(', ') : a.actieDoor) || '-'} · <strong>Deadline:</strong> ${a.deadline || '-'}</div>` : ''}
          ${a.dateValue ? `<div class="vq-note"><strong>${q.dateField ? q.dateField.label : 'Datum'}:</strong> ${a.dateValue}</div>` : ''}
          ${(a.photos && a.photos.length) ? `<div class="vq-photos" data-photo-ids="${a.photos.join(',')}"></div>` : ''}
        </div>`;
      }).join('')}
    </div>
  `).join('');

  const sampleHtml = cl.sample ? `
    <div class="view-section">
      <h3>${cl.sampleTitle}</h3>
      ${(insp.samples || []).map(s => `
        <div class="view-q ${sampleRowHasNok(cl, s) ? 'is-nok' : ''}">
          <div class="vq-text"><strong>${s.naam || '-'}</strong> — UN ${s.un || '-'}</div>
          <div class="vq-note">${cl.sampleFields.filter(f => f.id !== 'naam' && f.id !== 'un' && f.id !== 'opmerking').map(f => `${f.label} ${sampleFieldValue(f, s) || '-'}`).join(' · ')}${s.opmerking ? ' · ' + s.opmerking : ''}</div>
          ${(s.photos && s.photos.length) ? `<div class="vq-photos" data-photo-ids="${s.photos.join(',')}"></div>` : ''}
        </div>
      `).join('') || '<p class="empty">Geen steekproef geregistreerd.</p>'}
    </div>
  ` : '';

  const sample2Html = cl.sample2 ? (cl.sample2Type === 'hazardList' ? `
    <div class="view-section">
      <h3>${cl.sample2Title}</h3>
      <p class="vq-hint">${cl.sample2Hint || ''}</p>
      ${(insp.samples2 || []).map(rawItem => {
        const s = normalizeHazardItem(rawItem);
        return `
        <div class="view-q">
          <div class="vq-text"><strong>${s.naam || '-'}</strong> — UN ${s.un || '-'}</div>
          <div class="vq-note">Gevarensymbolen: ${s.hazards.map(h => hazardLabel(h)).join(', ') || '-'}</div>
          ${s.opmerking ? `<div class="vq-note">Opmerking: ${s.opmerking}</div>` : ''}
        </div>`;
      }).join('') || '<p class="empty">Geen steekproef geregistreerd.</p>'}
    </div>
  ` : `
    <div class="view-section">
      <h3>${cl.sample2Title}</h3>
      ${(insp.samples2 || []).map(s => `
        <div class="view-q"><div class="vq-text">${(cl.sample2Fields || []).map(f => `${f.label}: ${s[f.id] || '-'}`).join(' · ')}</div></div>
      `).join('') || '<p class="empty">Geen steekproef geregistreerd.</p>'}
    </div>
  `) : '';

  const sigHtml = (insp.signature || insp.algemeneOpmerking) ? `<div class="view-section"><h3>Handtekening inspecteur</h3>${insp.signature ? `<img class="sig-img" src="${insp.signature}">` : ''}${insp.algemeneOpmerking ? `<div class="vq-note" style="margin-top:8px">${insp.algemeneOpmerking.replace(/\n/g, '<br>')}</div>` : ''}</div>` : '';

  document.getElementById('viewWrap').innerHTML = `
    <div class="meta-block">${metaHtml}</div>
    ${sectionsHtml}
    ${sampleHtml}
    ${sample2Html}
    ${sigHtml}
  `;

  // foto's asynchroon inladen vanuit IndexedDB
  document.querySelectorAll('.vq-photos').forEach(async el => {
    const ids = el.dataset.photoIds.split(',').filter(Boolean);
    for (const id of ids) {
      const url = await QHSE_DB.getPhoto(id);
      if (url) {
        const img = document.createElement('img');
        img.src = url;
        img.className = 'thumb';
        el.appendChild(img);
      }
    }
  });
}

/* ---------------------------------------------------------------------
   FORM — invullen van een checklist
--------------------------------------------------------------------- */
function renderForm() {
  const cl = getChecklist(state.draft.checklistId);
  const d = state.draft;

  $app.innerHTML = `
    <header class="topbar" style="--accent:${cl.color}">
      <button class="icon-btn" data-action="go-home-confirm">←</button>
      <div class="brand"><span class="brand-mark">${cl.title}</span></div>
      <button class="icon-btn" data-action="save-draft">💾</button>
    </header>
    <div class="form-wrap">

      <section class="card">
        <h3>Gegevens</h3>
        ${cl.meta.map(f => renderMetaField(f, d)).join('')}
      </section>

      ${cl.sections.map((sec, si) => `
        <section class="card">
          <h3>${sec.name}</h3>
          ${sec.questions.map(q => renderQuestion(q, d)).join('')}
        </section>
        ${si === sampleAfterIndex(cl) ? sampleBlocksHtml(cl, d) : ''}
      `).join('')}

      ${sampleAfterIndex(cl) < 0 ? sampleBlocksHtml(cl, d) : ''}

      <section class="card">
        <h3>Handtekening inspecteur</h3>
        <canvas id="sigPad" class="sig-pad" width="600" height="200"></canvas>
        <div class="sig-actions">
          <button class="btn secondary" data-action="clear-sig">Wissen</button>
        </div>
        <div class="field" style="margin-top:14px">
          <label>Opmerkingen (optioneel)</label>
          <textarea class="wide-textarea" placeholder="Extra opmerkingen bij deze inspectie…" data-action="algemene-opmerking">${d.algemeneOpmerking || ''}</textarea>
        </div>
      </section>

      <div class="action-bar column">
        <button class="btn primary large" data-action="finish">✅ Inspectie afronden &amp; opslaan</button>
        <button class="btn secondary" data-action="save-draft">Opslaan als concept</button>
      </div>
    </div>
  `;
  bindGlobal();
  initSignaturePad(d.signature);
}

function renderMetaField(f, d) {
  const val = d.meta[f.id];
  if (f.type === 'hoses') {
    const hoses = val || [];
    return `
      <div class="field">
        <label>${f.label}</label>
        <div class="hose-list" data-meta="${f.id}">
          ${hoses.map((h, i) => renderHoseRow(f.id, h, i)).join('')}
        </div>
        ${hoses.length < f.max ? `<button class="btn tiny" data-action="add-hose" data-meta="${f.id}">+ Slang toevoegen</button>` : ''}
      </div>`;
  }
  if (f.type === 'multiselect') {
    const selected = val || [];
    return `
      <div class="field">
        <label>${f.label}</label>
        <div class="chip-row" data-meta="${f.id}">
          ${f.options.map(opt => `<button class="chip ${selected.includes(opt) ? 'active' : ''}" data-action="toggle-multiselect" data-meta="${f.id}" data-opt="${opt}">${opt}</button>`).join('')}
        </div>
      </div>`;
  }
  if (f.type === 'date') {
    return `<div class="field"><label>${f.label}</label><input type="date" data-meta="${f.id}" value="${val || ''}"></div>`;
  }
  if (f.type === 'select') {
    return `<div class="field"><label>${f.label}</label><select data-meta="${f.id}">
      <option value="" ${!val ? 'selected' : ''}>Kies…</option>
      ${f.options.map(o => `<option value="${escapeAttr(o)}" ${val === o ? 'selected' : ''}>${o}</option>`).join('')}
    </select></div>`;
  }
  return `<div class="field"><label>${f.label}</label><input type="text" data-meta="${f.id}" value="${escapeAttr(val || '')}" placeholder="${f.label}"></div>`;
}

function renderHoseRow(metaId, h, i) {
  const isNok = h.keuring === 'nok';
  return `
    <div class="hose-row-wrap ${isNok ? 'is-nok' : ''}" data-hose-index="${i}">
      <div class="hose-row">
        <input type="text" placeholder="Omschrijving slang ${i + 1}" data-hose-field="naam" value="${escapeAttr(h.naam || '')}">
        <input type="text" placeholder="Cert. nr." data-hose-field="cert" value="${escapeAttr(h.cert || '')}">
        <button class="icon-btn small" data-action="remove-hose" data-meta="${metaId}" data-index="${i}">✕</button>
      </div>
      <div class="hose-keuring-row">
        <span class="hose-keuring-label">Keuring:</span>
        <button class="status-btn status-ok ${h.keuring === 'ok' ? 'active' : ''}" data-action="set-hose-keuring" data-meta="${metaId}" data-index="${i}" data-value="ok">Gekeurd OK</button>
        <button class="status-btn status-nok ${h.keuring === 'nok' ? 'active' : ''}" data-action="set-hose-keuring" data-meta="${metaId}" data-index="${i}" data-value="nok">Niet conform</button>
      </div>
      ${isNok ? `
        <div class="hose-extra">
          <textarea placeholder="Opmerking bij niet-conforme slang…" data-action="hose-note" data-meta="${metaId}" data-index="${i}">${h.note || ''}</textarea>
          <div class="photo-row">
            ${(h.photos || []).map(pid => `<span class="photo-chip"><img data-photo-thumb="${pid}" class="thumb"><button data-action="remove-hose-photo" data-meta="${metaId}" data-index="${i}" data-pid="${pid}">✕</button></span>`).join('')}
            <label class="btn tiny photo-add">📷 Foto toevoegen
              <input type="file" accept="image/*" multiple style="display:none" data-action="add-hose-photo" data-meta="${metaId}" data-index="${i}">
            </label>
          </div>
        </div>
      ` : ''}
    </div>`;
}

function renderQuestion(q, d) {
  const a = d.answers[q.id];
  const showPhotos = true; // foto's bij elk antwoord (OK, NOK, NVT of nog leeg)
  const actieDoorList = Array.isArray(a.actieDoor) ? a.actieDoor : (a.actieDoor ? [a.actieDoor] : []);
  return `
    <div class="question ${a.status === 'NOK' ? 'is-nok' : ''}" data-qid="${q.id}">
      <div class="q-text">${q.num ? `<span class="q-num">${q.num}.</span> ` : ''}${q.text}</div>
      ${q.hint ? `<div class="q-hint">${q.hint}</div>` : ''}
      ${q.checkboxOptions ? `
        <div class="check-row">
          ${q.checkboxOptions.map(opt => `<button class="chip ${a.checks && a.checks.includes(opt) ? 'active' : ''}" data-action="toggle-check" data-qid="${q.id}" data-opt="${escapeAttr(opt)}">${opt}</button>`).join('')}
        </div>
      ` : ''}
      ${q.dateField ? `
        <div class="field date-field-inline">
          <label>${q.dateField.label}</label>
          <input type="date" data-action="date-field" data-qid="${q.id}" value="${a.dateValue || ''}">
        </div>
      ` : ''}
      <div class="q-status-row">
        ${QHSE_STATUS.map(s => `
          <button class="status-btn status-${s.toLowerCase()} ${a.status === s ? 'active' : ''}" data-action="set-status" data-qid="${q.id}" data-status="${s}">${s}</button>
        `).join('')}
      </div>
      <div class="q-extra" style="${a.status === 'NOK' ? '' : 'display:none'}">
        <textarea placeholder="Opmerking / vaststelling…" data-action="note" data-qid="${q.id}">${a.note || ''}</textarea>
        <div class="field">
          <label>Actie door (meerdere mogelijk)</label>
          <div class="chip-row">
            ${ACTION_OWNERS.map(o => `<button class="chip ${actieDoorList.includes(o) ? 'active' : ''}" data-action="toggle-actie-door" data-qid="${q.id}" data-owner="${escapeAttr(o)}">${o}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label>Deadline</label>
          <input type="date" data-action="deadline" data-qid="${q.id}" value="${a.deadline || ''}">
        </div>
      </div>
      <div class="photo-row" data-qid="${q.id}" style="${showPhotos ? '' : 'display:none'}">
        ${(a.photos || []).map(pid => `<span class="photo-chip" data-photo-id="${pid}"><img data-photo-thumb="${pid}" class="thumb"><button data-action="remove-photo" data-qid="${q.id}" data-pid="${pid}">✕</button></span>`).join('')}
        <label class="btn tiny photo-add">📷 Foto toevoegen
          <input type="file" accept="image/*" multiple style="display:none" data-action="add-photo" data-qid="${q.id}">
        </label>
      </div>
    </div>`;
}


/* Positie van de steekproeftabellen: onder sectie `sampleAfter` (index), of onderaan (-1). */
function sampleAfterIndex(cl) {
  return (typeof cl.sampleAfter === 'number' && cl.sampleAfter >= 0 && cl.sampleAfter < cl.sections.length) ? cl.sampleAfter : -1;
}
function sampleBlocksHtml(cl, d) {
  return (cl.sample ? renderSampleSection(cl, d) : '') + (cl.sample2 ? renderSample2Section(cl, d) : '');
}

function renderSampleSection(cl, d) {
  const samples = d.samples || [];
  return `
    <section class="card">
      <h3>${cl.sampleTitle}</h3>
      <p class="hint">${cl.sampleHint || ''}</p>
      <p class="hint">${samples.length} / ${cl.sampleMin} geregistreerd</p>
      ${samples.map((s, i) => `
        <div class="sample-row-wrap" data-sample-group="samples" data-sample-index="${i}">
          <div class="sample-row-head">
            <span>Product ${i + 1}</span>
            <button class="icon-btn small" data-action="remove-sample" data-index="${i}">✕</button>
          </div>
          ${cl.sampleFields.map(f => `
            <div class="field">
              <label>${f.label}</label>
              ${f.type === 'select'
                ? `<select data-sample-field="${f.id}"><option value="" ${!s[f.id] ? 'selected' : ''}>Kies…</option>${f.options.map(o => `<option ${s[f.id] === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`
                : f.type === 'number'
                  ? `<input type="number" inputmode="decimal" step="any" min="0" placeholder="${f.label}" data-sample-field="${f.id}" value="${escapeAttr(s[f.id] || '')}">`
                  : f.type === 'computed'
                    ? `<div class="sample-computed" data-sample-computed="${f.id}">${sampleFieldValue(f, s) || '— (vul beide kg-velden in)'}</div>`
                    : `<input type="text" placeholder="${f.label}" data-sample-field="${f.id}" value="${escapeAttr(s[f.id] || '')}">`
              }
            </div>
          `).join('')}
          ${cl.samplePhotos ? `
            <div class="photo-row">
              ${(s.photos || []).map(pid => `<span class="photo-chip"><img data-photo-thumb="${pid}" class="thumb"><button data-action="remove-sample-photo" data-index="${i}" data-pid="${pid}">✕</button></span>`).join('')}
              <label class="btn tiny photo-add">📷 Foto toevoegen
                <input type="file" accept="image/*" multiple style="display:none" data-action="add-sample-photo" data-index="${i}">
              </label>
            </div>
          ` : ''}
        </div>
      `).join('')}
      <button class="btn tiny" data-action="add-sample">+ Product toevoegen</button>
    </section>`;
}

function hazardLabel(id) {
  const h = CLP_HAZARD_CLASSES.find(x => x.id === id);
  return h ? h.label : id;
}

/**
 * Controleert of een steekproefrij een NOK bevat, ongeacht welke select-
 * velden de checklist precies gebruikt (bv. het oude "conform"-veld of de
 * nieuwere label_sds/label_filemaker/label_opslaglijst-velden).
 */
function sampleRowHasNok(cl, s) {
  return cl.sampleFields.some(f => f.type === 'select' && s[f.id] === 'NOK');
}

/**
 * Zorgt dat een item in "steekproef onverenigbare producten" altijd de
 * verwachte vorm heeft, ongeacht wat er precies is opgeslagen (bv. een
 * item aangemaakt in een vorige versie van de app — inclusief het
 * kortstondige paar-gebaseerde formaat met productA/productB). Zonder dit
 * zou verouderde data de hele weergave kunnen laten crashen.
 */
function normalizeHazardItem(item) {
  item = item || {};
  // Vorige versie sloeg dit op als een vergelijking van 2 producten (productA/productB).
  // Neem in dat geval enkel product A over als beste benadering, zodat data niet verloren gaat.
  if (item.productA) {
    return {
      naam: item.productA.naam || '',
      un: item.productA.un || '',
      hazards: Array.isArray(item.productA.hazards) ? item.productA.hazards : [],
      opmerking: item.opmerking || ''
    };
  }
  return {
    naam: item.naam || '',
    un: item.un || '',
    hazards: Array.isArray(item.hazards) ? item.hazards : [],
    opmerking: item.opmerking || ''
  };
}

function renderSample2Section(cl, d) {
  const items = d.samples2 || [];
  if (cl.sample2Type === 'hazardList') {
    return `
      <section class="card">
        <h3>${cl.sample2Title}</h3>
        <p class="hint">${cl.sample2Hint || ''}</p>
        <p class="hint">${items.length} / ${cl.sample2Min} geregistreerd</p>
        ${items.map((s, i) => renderHazardListRow(cl, s, i)).join('')}
        <button class="btn tiny" data-action="add-sample2">+ Product toevoegen</button>
      </section>`;
  }
  // fallback: oude generieke veld-gebaseerde weergave (indien ooit elders hergebruikt)
  return `
    <section class="card">
      <h3>${cl.sample2Title}</h3>
      <p class="hint">${cl.sample2Hint || ''}</p>
      <p class="hint">${items.length} / ${cl.sample2Min} geregistreerd</p>
      ${items.map((s, i) => `
        <div class="sample-row sample-row-2" data-sample-group="samples2" data-sample-index="${i}">
          ${(cl.sample2Fields || []).map(f => `<input type="text" placeholder="${f.label}" data-sample-field="${f.id}" value="${escapeAttr(s[f.id] || '')}">`).join('')}
          <button class="icon-btn small" data-action="remove-sample2" data-index="${i}">✕</button>
        </div>
      `).join('')}
      <button class="btn tiny" data-action="add-sample2">+ Product toevoegen</button>
    </section>`;
}

function renderHazardListRow(cl, s, i) {
  return `
    <div class="sample-row-wrap" data-sample2-index="${i}">
      <div class="sample-row-head">
        <span>Product ${i + 1}</span>
        <button class="icon-btn small" data-action="remove-sample2" data-index="${i}">✕</button>
      </div>
      <div class="field">
        <label>Naam product</label>
        <input type="text" placeholder="Naam product" data-sample2-field="naam" data-index="${i}" value="${escapeAttr(s.naam || '')}">
      </div>
      <div class="field">
        <label>UN-nummer</label>
        <input type="text" placeholder="UN-nummer" data-sample2-field="un" data-index="${i}" value="${escapeAttr(s.un || '')}">
      </div>
      <div class="field">
        <label>Gevarensymbolen (CLP)</label>
        <div class="chip-row">
          ${CLP_HAZARD_CLASSES.map(h => `<button class="chip ${s.hazards && s.hazards.includes(h.id) ? 'active' : ''}" data-action="toggle-hazard2" data-index="${i}" data-hazard="${h.id}">${h.label}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>Opmerking</label>
        <textarea placeholder="Opmerking…" data-sample2-field="opmerking" data-index="${i}">${s.opmerking || ''}</textarea>
      </div>
    </div>`;
}

function escapeAttr(s) {
  return String(s).replace(/"/g, '&quot;');
}

/* ---------------------------------------------------------------------
   Signature pad (canvas)
--------------------------------------------------------------------- */
let sigCtx = null, sigDrawing = false, sigHasInk = false, sigCanvas = null, sigWindowEnd = null;

/* Handtekening van het ACTUELE canvas in de draft zetten (o.a. vlak voor
   opslaan/afronden), zodat ze nooit verloren gaat. */
function captureSignature() {
  const canvas = document.getElementById('sigPad');
  if (canvas && sigHasInk) state.draft.signature = canvas.toDataURL('image/png');
}

function initSignaturePad(existingDataUrl) {
  const canvas = document.getElementById('sigPad');
  if (!canvas) return;
  sigCanvas = canvas;
  sigDrawing = false;
  sigHasInk = false;
  sigCtx = canvas.getContext('2d');
  sigCtx.lineWidth = 2.5;
  sigCtx.lineCap = 'round';
  sigCtx.strokeStyle = '#1a1a1a';
  if (existingDataUrl) {
    const img = new Image();
    img.onload = () => {
      sigCtx.drawImage(img, 0, 0, canvas.width, canvas.height);
      // opnieuw getekende, bestaande handtekening behouden bij volgende captureSignature()
      sigCtx.lineWidth = 2.5; sigCtx.lineCap = 'round'; sigCtx.strokeStyle = '#1a1a1a';
    };
    img.src = existingDataUrl;
  }
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    return { x: (t.clientX - r.left) * (canvas.width / r.width), y: (t.clientY - r.top) * (canvas.height / r.height) };
  };
  const start = (e) => { sigDrawing = true; sigHasInk = true; const p = pos(e); sigCtx.beginPath(); sigCtx.moveTo(p.x, p.y); e.preventDefault(); };
  const move = (e) => { if (!sigDrawing) return; const p = pos(e); sigCtx.lineTo(p.x, p.y); sigCtx.stroke(); e.preventDefault(); };
  const end = () => { if (!sigDrawing) return; sigDrawing = false; state.draft.signature = canvas.toDataURL('image/png'); };

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', end);
  // BUGFIX: de mouseup-listener op window werd na élke render opnieuw gestapeld,
  // en de oudste (met een verouderd, leeg canvas) overschreef de handtekening.
  // Nu wordt de vorige listener altijd eerst verwijderd.
  if (sigWindowEnd) window.removeEventListener('mouseup', sigWindowEnd);
  sigWindowEnd = end;
  window.addEventListener('mouseup', sigWindowEnd);
}

/* ---------------------------------------------------------------------
   Photo helpers — resize/compress before opslag
--------------------------------------------------------------------- */
async function fileToCompressedDataUrl(file, maxDim) {
  // createImageBitmap + imageOrientation: juiste rotatie en betrouwbaar op pc
  let source, width, height, cleanup = () => {};
  if (window.createImageBitmap) {
    try {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
      width = source.width; height = source.height;
      cleanup = () => { try { source.close(); } catch (e) {} };
    } catch (e) { source = null; }
  }
  if (!source) {
    const url = URL.createObjectURL(file);
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Afbeelding kon niet geladen worden'));
      img.src = url;
    }).finally(() => URL.revokeObjectURL(url));
    width = source.naturalWidth || source.width; height = source.naturalHeight || source.height;
  }
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); // PNG met transparantie -> witte achtergrond
  ctx.drawImage(source, 0, 0, width, height);
  cleanup();
  return c.toDataURL('image/jpeg', 0.7);
}


/* Foto's uit een file-input verwerken (pc + mobiel). Robuust: fouten per foto
   worden gemeld i.p.v. stil genegeerd, en EXIF-rotatie wordt gerespecteerd. */
async function addPhotosFromInput(el, targetArray) {
  const files = Array.from(el.files || []);
  el.value = '';
  let failed = 0;
  for (const file of files) {
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 1000);
      const pid = uid('photo');
      await QHSE_DB.savePhoto(pid, dataUrl);
      targetArray.push(pid);
    } catch (err) {
      console.error('Foto verwerken mislukt', err);
      failed++;
    }
  }
  if (failed) toast(failed + ' foto(\'s) kon(den) niet verwerkt worden (formaat niet ondersteund?)');
}

async function loadThumb(imgEl, photoId) {
  const url = await QHSE_DB.getPhoto(photoId);
  if (url) imgEl.src = url;
}

/* ---------------------------------------------------------------------
   Event delegation
   LET OP: alle event-handlers worden hier als PROPERTY toegewezen
   ($app.onclick = ..., $app.onchange = ...) i.p.v. met addEventListener.
   Dit is bewust zo: bindGlobal() wordt na élke render() opnieuw
   aangeroepen, en addEventListener zou dan telkens een EXTRA listener
   stapelen bovenop de vorige (met als gevolg: foto's die meermaals
   verwerkt/opgeslagen worden). Door te werken met een property-
   toewijzing vervangt elke aanroep gewoon de vorige handler.
--------------------------------------------------------------------- */
function bindGlobal() {
  $app.querySelectorAll('[data-photo-thumb]').forEach(img => loadThumb(img, img.dataset.photoThumb));

  $app.onclick = async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action.startsWith('sv-')) { if (await SEVESO.onClick(btn, e)) return; }

    if (action === 'new') return newInspection(btn.dataset.id);
    if (action === 'go-home') { state.view = 'home'; return render(); }
    if (action === 'go-home-confirm') {
      await saveDraft(true);
      state.view = 'home'; return render();
    }
    if (action === 'go-history') { state.view = 'history'; return render(); }
    if (action === 'go-dashboard') { state.view = 'dashboard'; return render(); }
    if (action === 'open-view') return viewInspection(btn.dataset.id);
    if (action === 'open-edit') return openInspection(btn.dataset.id);
    if (action === 'delete') return deleteInspection(btn.dataset.id);
    if (action === 'save-draft') return saveDraft(false);

    if (action === 'finish') {
      const cl = getChecklist(state.draft.checklistId);
      const missing = Object.entries(state.draft.answers).filter(([, a]) => !a.status).length;
      if (missing > 0 && !confirm(`${missing} vraag/vragen nog niet beantwoord. Toch afronden?`)) return;
      if (cl.sample && (state.draft.samples || []).length < cl.sampleMin) {
        if (!confirm(`Minder dan ${cl.sampleMin} producten in de steekproef "${cl.sampleTitle}". Toch afronden?`)) return;
      }
      if (cl.sample2 && (state.draft.samples2 || []).length < cl.sample2Min) {
        if (!confirm(`Minder dan ${cl.sample2Min} producten in de steekproef "${cl.sample2Title}". Toch afronden?`)) return;
      }
      captureSignature();
      state.draft.finished = true;
      await saveDraft(true);
      state.viewingId = state.draft.id;
      state.view = 'view';
      toast('Inspectie afgerond ✓');
      return render();
    }

    if (action === 'set-status') {
      const qid = btn.dataset.qid;
      const a = state.draft.answers[qid];
      a.status = btn.dataset.status;
      if (a.status === 'NOK' && !a.deadline) {
        a.deadline = addDaysISO(todayISO(), NOK_DEADLINE_DAYS);
      }
      renderForm(); initSignaturePad(state.draft.signature); return;
    }

    if (action === 'toggle-check') {
      const qid = btn.dataset.qid, opt = btn.dataset.opt;
      const a = state.draft.answers[qid];
      a.checks = a.checks || [];
      const i = a.checks.indexOf(opt);
      if (i === -1) a.checks.push(opt); else a.checks.splice(i, 1);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }

    if (action === 'toggle-actie-door') {
      const qid = btn.dataset.qid, owner = btn.dataset.owner;
      const a = state.draft.answers[qid];
      a.actieDoor = Array.isArray(a.actieDoor) ? a.actieDoor : (a.actieDoor ? [a.actieDoor] : []);
      const i = a.actieDoor.indexOf(owner);
      if (i === -1) a.actieDoor.push(owner); else a.actieDoor.splice(i, 1);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }

    if (action === 'add-hose') return mutateMetaArray(btn.dataset.meta, arr => arr.push({ naam: '', cert: '', keuring: '', note: '', photos: [] }));
    if (action === 'remove-hose') return mutateMetaArray(btn.dataset.meta, arr => arr.splice(Number(btn.dataset.index), 1));
    if (action === 'toggle-multiselect') return mutateMetaArray(btn.dataset.meta, arr => {
      const opt = btn.dataset.opt;
      const i = arr.indexOf(opt);
      if (i === -1) arr.push(opt); else arr.splice(i, 1);
    });
    if (action === 'set-hose-keuring') {
      const metaId = btn.dataset.meta, idx = Number(btn.dataset.index), value = btn.dataset.value;
      const hose = state.draft.meta[metaId][idx];
      hose.keuring = hose.keuring === value ? '' : value;
      renderForm(); initSignaturePad(state.draft.signature); return;
    }
    if (action === 'remove-hose-photo') {
      const metaId = btn.dataset.meta, idx = Number(btn.dataset.index), pid = btn.dataset.pid;
      const hose = state.draft.meta[metaId][idx];
      hose.photos = (hose.photos || []).filter(p => p !== pid);
      await QHSE_DB.deletePhoto(pid);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }

    if (action === 'add-sample') {
      state.draft.samples = state.draft.samples || [];
      state.draft.samples.push({});
      renderForm(); initSignaturePad(state.draft.signature); return;
    }
    if (action === 'remove-sample') {
      state.draft.samples.splice(Number(btn.dataset.index), 1);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }
    if (action === 'remove-sample-photo') {
      const idx = Number(btn.dataset.index), pid = btn.dataset.pid;
      const s = state.draft.samples[idx];
      s.photos = (s.photos || []).filter(p => p !== pid);
      await QHSE_DB.deletePhoto(pid);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }
    if (action === 'add-sample2') {
      const cl = getChecklist(state.draft.checklistId);
      state.draft.samples2 = state.draft.samples2 || [];
      if (cl.sample2Type === 'hazardList') {
        state.draft.samples2.push({ naam: '', un: '', hazards: [], opmerking: '' });
      } else {
        state.draft.samples2.push({});
      }
      renderForm(); initSignaturePad(state.draft.signature); return;
    }
    if (action === 'remove-sample2') {
      state.draft.samples2.splice(Number(btn.dataset.index), 1);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }
    if (action === 'toggle-hazard2') {
      const idx = Number(btn.dataset.index), hazardId = btn.dataset.hazard;
      state.draft.samples2[idx] = normalizeHazardItem(state.draft.samples2[idx]);
      const item = state.draft.samples2[idx];
      const i = item.hazards.indexOf(hazardId);
      if (i === -1) item.hazards.push(hazardId); else item.hazards.splice(i, 1);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }

    if (action === 'remove-photo') {
      const qid = btn.dataset.qid, pid = btn.dataset.pid;
      state.draft.answers[qid].photos = state.draft.answers[qid].photos.filter(p => p !== pid);
      await QHSE_DB.deletePhoto(pid);
      renderForm(); initSignaturePad(state.draft.signature); return;
    }

    if (action === 'clear-sig') {
      const canvas = document.getElementById('sigPad');
      sigCtx.clearRect(0, 0, canvas.width, canvas.height);
      sigHasInk = false;
      state.draft.signature = null;
      return;
    }

    if (action === 'export-pdf') {
      const insp = state.inspections.find(i => i.id === btn.dataset.id);
      toast('PDF wordt gegenereerd…');
      const blob = await QHSE_PDF.build(insp, getChecklist(insp.checklistId));
      downloadBlob(blob, pdfFileName(insp));
      return;
    }
    if (action === 'share-pdf') {
      const insp = state.inspections.find(i => i.id === btn.dataset.id);
      toast('PDF wordt voorbereid…');
      const blob = await QHSE_PDF.build(insp, getChecklist(insp.checklistId));
      const file = new File([blob], pdfFileName(insp), { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'QHSE inspectierapport', text: pdfFileName(insp) }); return; }
        catch (err) { /* gebruiker annuleerde, val terug op download */ }
      }
      downloadBlob(blob, pdfFileName(insp));
      toast('Delen niet ondersteund op dit toestel — PDF gedownload');
      return;
    }
  };

  // Eén gecombineerde handler voor input+change events (tekstvelden, datums,
  // selects, notitievelden EN foto-inputs). Property-toewijzing i.p.v.
  // addEventListener — zie uitleg hierboven.
  const handleFieldChange = async (e) => {
    if (e.target && e.target.dataset && e.target.dataset.sv) return SEVESO.onField(e);
    const el = e.target;

    if (el.dataset.action === 'add-photo') {
      const qid = el.dataset.qid;
      if (e.type !== 'change') return; // pc stuurt 'input' én 'change': enkel 'change' verwerken
      const ans = state.draft.answers[qid];
      ans.photos = ans.photos || [];
      await addPhotosFromInput(el, ans.photos);
      renderForm(); initSignaturePad(state.draft.signature);
      return;
    }

    if (el.dataset.action === 'add-sample-photo') {
      const idx = Number(el.dataset.index);
      if (e.type !== 'change') return;
      const s = state.draft.samples[idx];
      s.photos = s.photos || [];
      await addPhotosFromInput(el, s.photos);
      renderForm(); initSignaturePad(state.draft.signature);
      return;
    }

    if (el.dataset.action === 'add-hose-photo') {
      const metaId = el.dataset.meta, idx = Number(el.dataset.index);
      if (e.type !== 'change') return;
      const hose = state.draft.meta[metaId][idx];
      hose.photos = hose.photos || [];
      await addPhotosFromInput(el, hose.photos);
      renderForm(); initSignaturePad(state.draft.signature);
      return;
    }

    if (el.dataset.action === 'hose-note') {
      const metaId = el.dataset.meta, idx = Number(el.dataset.index);
      state.draft.meta[metaId][idx].note = el.value;
      return;
    }

    if (el.dataset.meta && !el.closest('.hose-row-wrap')) {
      state.draft.meta[el.dataset.meta] = el.value;
      return;
    }
    if (el.dataset.action === 'note') {
      state.draft.answers[el.dataset.qid].note = el.value;
      return;
    }
    if (el.dataset.action === 'deadline') {
      state.draft.answers[el.dataset.qid].deadline = el.value;
      return;
    }
    if (el.dataset.action === 'date-field') {
      state.draft.answers[el.dataset.qid].dateValue = el.value;
      return;
    }
    if (el.dataset.action === 'algemene-opmerking') {
      state.draft.algemeneOpmerking = el.value;
      return;
    }
    if (el.closest('.hose-row-wrap') && el.dataset.hoseField) {
      const row = el.closest('.hose-row-wrap');
      const metaId = row.closest('[data-meta]').dataset.meta;
      const idx = Number(row.dataset.hoseIndex);
      state.draft.meta[metaId][idx][el.dataset.hoseField] = el.value;
      return;
    }
    if (el.dataset.sampleField) {
      const row = el.closest('[data-sample-group]');
      if (row) {
        const group = row.dataset.sampleGroup; // 'samples' of 'samples2'
        const idx = Number(row.dataset.sampleIndex);
        state.draft[group][idx][el.dataset.sampleField] = el.value;
        if (group === 'samples') {
          const cl = getChecklist(state.draft.checklistId);
          (cl.sampleFields || []).filter(f => f.type === 'computed').forEach(f => {
            const out = row.querySelector(`[data-sample-computed="${f.id}"]`);
            if (out) out.textContent = sampleFieldValue(f, state.draft.samples[idx]) || '— (vul beide kg-velden in)';
          });
        }
      }
      return;
    }
    if (el.dataset.sample2Field) {
      const idx = Number(el.dataset.index);
      state.draft.samples2[idx] = normalizeHazardItem(state.draft.samples2[idx]);
      state.draft.samples2[idx][el.dataset.sample2Field] = el.value;
      return;
    }
  };

  $app.oninput = handleFieldChange;
  $app.onchange = handleFieldChange;
}

function mutateMetaArray(metaId, fn) {
  const arr = state.draft.meta[metaId] || [];
  fn(arr);
  state.draft.meta[metaId] = arr;
  renderForm();
  initSignaturePad(state.draft.signature);
}

function pdfFileName(insp) {
  const cl = getChecklist(insp.checklistId);
  return `QHSE_${cl.title.replace(/\s+/g, '_')}_${(insp.meta.naam || 'inspectie').replace(/\s+/g, '_')}_${insp.meta.datum || ''}.pdf`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

init();
