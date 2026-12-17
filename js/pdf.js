/* =====================================================================
   QHSE_PDF — genereert een professioneel PDF-rapport met jsPDF.
   Vereist: jspdf + jspdf-autotable (via CDN, zie index.html) en
   js/logo.js (QHSE_LOGO / QHSE_LOGO_ASPECT).
   ===================================================================== */
const QHSE_PDF = (() => {

  const MARGIN = 40;
  const MM = 2.83465; // pt per mm
  const PHOTO_H = 60 * MM;     // vaste foto-hoogte: 60mm
  const PHOTO_GAP = 10;        // ruimte tussen foto's
  const PHOTOS_PER_ROW = 2;    // 2 foto's naast elkaar over de breedte (zelfde hoogteverhouding, dus breder)

  // Basislettertype: jsPDF heeft geen ingebouwde "Arial" — "helvetica" is
  // het dichtstbijzijnde ingebouwde alternatief (visueel nagenoeg identiek).
  const FONT = 'helvetica';
  const SIZE_BODY = 12;    // hoofdtekst (vragen, opmerkingen, gegevens) — leesbaar formaat zoals gevraagd
  const SIZE_LABEL = 12;   // labels/kaders
  const SIZE_HEADER = 13;  // sectiekoppen
  const SIZE_SMALL = 9.5;  // hints, kleine bijschriften, voetnoot
  const SIZE_TABLE = 10.5; // standaard tabelinhoud (autotable)
  const ORANGE = [214, 118, 34]; // titelbalk-accent voor de NOK-samenvatting

  /**
   * jsPDF's ingebouwde lettertypes (Helvetica/Arial-equivalent) ondersteunen
   * enkel WinAnsi-tekens — symbolen zoals ↔ ≥ ≤ worden anders verminkt
   * weergegeven in de PDF (al tonen ze wel correct op het scherm/in de app).
   * Deze functie vervangt de gekende probleemtekens door een leesbaar,
   * PDF-veilig alternatief, vlak vóór het tekenen.
   */
  function pdfSafe(str) {
    if (str === null || str === undefined) return str;
    return String(str)
      .replace(/↔/g, '<->')
      .replace(/→/g, '->')
      .replace(/←/g, '<-')
      .replace(/≥/g, '>=')
      .replace(/≤/g, '<=');
  }

  async function build(insp, cl) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const contentWidth = pageWidth - MARGIN * 2;

    let y = drawFirstPageHeader(doc, cl, pageWidth);

    // --- Gegevens (in een kader, grotere letters, ingevulde waarden in blauw) ---
    y = await drawMetaBox(doc, cl, insp, contentWidth, y);

    // --- Slangen (indien aanwezig) ---
    const hosesField = cl.meta.find(f => f.type === 'hoses');
    if (hosesField) {
      const hoses = insp.meta[hosesField.id] || [];
      if (hoses.length) {
        y += 4;
        y = ensureSpace(doc, y, 16, cl);
        doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_LABEL);
        doc.text('Gebruikte slangen', MARGIN, y); y += 15;
        doc.setFont(FONT, 'normal'); doc.setFontSize(SIZE_BODY);
        for (const h of hoses) {
          const status = h.keuring === 'ok' ? 'gekeurd OK' : h.keuring === 'nok' ? 'NIET CONFORM' : 'onbekend';
          y = ensureSpace(doc, y, 15, cl);
          if (h.keuring === 'nok') doc.setTextColor(198, 40, 40); else doc.setTextColor(0);
          doc.text(`• ${h.naam || 'slang'} — cert. ${h.cert || '-'} (${status})`, MARGIN + 6, y);
          doc.setTextColor(0);
          y += 14;
          if (h.keuring === 'nok' && h.note) {
            const nl = doc.splitTextToSize(pdfSafe(`Opmerking: ${h.note}`), contentWidth - 20);
            y = ensureSpace(doc, y, nl.length * 13, cl);
            doc.setFont(FONT, 'italic'); doc.setTextColor(90);
            doc.text(nl, MARGIN + 14, y);
            doc.setFont(FONT, 'normal'); doc.setTextColor(0);
            y += nl.length * 13 + 2;
          }
          if (h.keuring === 'nok' && h.photos && h.photos.length) {
            y = await drawPhotoGrid(doc, h.photos, contentWidth - 14, y, cl, MARGIN + 14);
            y += 8;
          }
        }
        y += 6;
      }
    }

    const drawSamples = async () => {
    if (cl.sample) {
      y = ensureSpace(doc, y, 40, cl);
      const headers = cl.sampleFields.map(f => f.label);
      const rows = (insp.samples || []).map(s => cl.sampleFields.map(f => pdfSafe(sampleFieldValue(f, s)) || '-'));
      y = autoTableSection(doc, cl.sampleTitle, headers, rows, y, cl, cl.sampleFields.length > 7 ? { fontSize: 6.5, cellPadding: 2.5 } : undefined);

      if (cl.samplePhotos) {
        const samplesWithPhotos = (insp.samples || []).filter(s => s.photos && s.photos.length);
        if (samplesWithPhotos.length) {
          y = ensureSpace(doc, y, 26, cl);
          y = sectionHeader(doc, "Foto's per product", contentWidth, y);
          for (const s of samplesWithPhotos) {
            y = ensureSpace(doc, y, 16, cl);
            doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_BODY); doc.setTextColor(0);
            doc.text(pdfSafe(s.naam || 'Product'), MARGIN, y);
            y += 13;
            y = await drawPhotoGrid(doc, s.photos, contentWidth, y, cl, MARGIN);
            y += 10;
          }
        }
      }
    }
    if (cl.sample2) {
      y = ensureSpace(doc, y, 40, cl);
      if (cl.sample2Type === 'hazardList') {
        y = drawHazardListTable(doc, cl, insp, contentWidth, y);
      } else {
        const headers = cl.sample2Fields.map(f => f.label);
        const rows = (insp.samples2 || []).map(s => cl.sample2Fields.map(f => pdfSafe(s[f.id]) || '-'));
        y = autoTableSection(doc, cl.sample2Title, headers, rows, y, cl);
      }
    }
    };

    // --- Vragen per sectie (blok-layout: vraag → status → opmerking → foto) ---
    let secIdx = 0;
    for (const sec of cl.sections) {
      y = ensureSpace(doc, y, 28, cl);
      doc.setFillColor(240, 241, 240);
      doc.rect(MARGIN, y - 12, contentWidth, 20, 'F');
      doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_HEADER); doc.setTextColor(30, 30, 30);
      doc.text(sec.name, MARGIN + 6, y + 2);
      doc.setTextColor(0);
      y += 24;

      for (const q of sec.questions) {
        const a = insp.answers[q.id] || {};
        y = await drawQuestionBlock(doc, q, a, contentWidth, y, cl);
      }
      if (secIdx === cl.sampleAfter) await drawSamples();
      secIdx++;
    }

    // --- Steekproeftabellen: onder sectie cl.sampleAfter (of onderaan) ---
    //  (zie drawSamples hieronder)
    if (!(typeof cl.sampleAfter === 'number' && cl.sampleAfter >= 0 && cl.sampleAfter < cl.sections.length)) await drawSamples();

    // --- Handtekening + algemene opmerking ---
    if (insp.signature || insp.algemeneOpmerking) {
      y = ensureSpace(doc, y, 110, cl);
      doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_LABEL); doc.setTextColor(0);
      doc.text('Handtekening inspecteur', MARGIN, y);
      y += 18;
      if (insp.signature) {
        try { doc.addImage(insp.signature, 'PNG', MARGIN, y, 180, 65); } catch (e) {}
        y += 75;
      }
      if (insp.algemeneOpmerking) {
        y = ensureSpace(doc, y, 16, cl);
        doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_BODY);
        doc.text('Opmerkingen:', MARGIN, y);
        y += 15;
        doc.setFont(FONT, 'normal');
        const ol = doc.splitTextToSize(pdfSafe(insp.algemeneOpmerking), contentWidth);
        y = ensureSpace(doc, y, ol.length * 13, cl);
        doc.text(ol, MARGIN, y);
        y += ol.length * 13 + 6;
      }
    }

    // --- Samenvatting van alle NOK-opmerkingen (nummer, opmerking, actie door, deadline) ---
    const nokRows = [];
    for (const sec of cl.sections) {
      for (const q of sec.questions) {
        const a = insp.answers[q.id] || {};
        if (a.status === 'NOK') {
          const actieDoorText = Array.isArray(a.actieDoor) ? a.actieDoor.join(', ') : (a.actieDoor || '-');
          nokRows.push([q.num || '-', a.note || '-', actieDoorText || '-', a.deadline || '-']);
        }
      }
    }
    if (nokRows.length) {
      y = ensureSpace(doc, y, 40, cl);
      y = autoTableSection(doc, 'Samenvatting opmerkingen NOK', ['Vraag', 'Opmerking', 'Actie door', 'Deadline'], nokRows, y, cl, {
        headFillColor: ORANGE,                  // oranje titelbalk i.p.v. het standaard grijs/zwart
        columnStyles: { 1: { fontSize: 14 } }   // Opmerking-kolom extra groot zodat ze opvalt
      });
    }

    // --- Footer / paginanummers op alle pagina's ---
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFont(FONT, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(
        `${cl.docControl.code} · gegenereerd op ${new Date().toLocaleString('nl-BE')} · pagina ${i}/${pageCount}`,
        MARGIN, doc.internal.pageSize.getHeight() - 20
      );
      doc.setTextColor(0);
    }

    return doc.output('blob');
  }

  /* -------------------------------------------------------------------
     "Gegevens"-kader: 2 kolommen (compacter), groter lettertype,
     ingevulde waarden in blauw — professionele, direct leesbare koptabel.
  ------------------------------------------------------------------- */
  async function drawMetaBox(doc, cl, insp, contentWidth, y) {
    const labelSize = SIZE_BODY, lineHeight = 18, padding = 13, gutter = 24;
    doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_HEADER); doc.setTextColor(0);
    y = ensureSpace(doc, y, 20, cl);
    doc.text('Gegevens', MARGIN, y);
    y += 10;

    const fields = cl.meta.filter(f => f.type !== 'hoses');
    const colWidth = (contentWidth - padding * 2 - gutter) / 2;
    doc.setFontSize(labelSize);

    const built = fields.map(f => {
      let val = insp.meta[f.id];
      if (Array.isArray(val)) val = val.join(', ');
      val = val || '-';
      const labelText = f.label + ':  ';
      doc.setFont(FONT, 'bold');
      const labelW = doc.getTextWidth(labelText);
      doc.setFont(FONT, 'normal');
      const valueLines = doc.splitTextToSize(pdfSafe(String(val)), colWidth - labelW);
      return { labelText, labelW, valueLines };
    });

    const half = Math.ceil(built.length / 2);
    const colA = built.slice(0, half);
    const colB = built.slice(half);
    const colAHeight = colA.reduce((sum, r) => sum + r.valueLines.length * lineHeight, 0);
    const colBHeight = colB.reduce((sum, r) => sum + r.valueLines.length * lineHeight, 0);
    const boxHeight = Math.max(colAHeight, colBHeight) + padding * 2;

    y = ensureSpace(doc, y, boxHeight + 10, cl);
    const boxTop = y;
    doc.setDrawColor(170); doc.setLineWidth(0.75);
    doc.rect(MARGIN, boxTop, contentWidth, boxHeight);
    if (colB.length) {
      const dividerX = MARGIN + padding + colWidth + gutter / 2;
      doc.line(dividerX, boxTop, dividerX, boxTop + boxHeight);
    }

    function drawCol(rows, xStart) {
      let ly = boxTop + padding + labelSize - 1;
      doc.setFontSize(labelSize);
      for (const r of rows) {
        doc.setFont(FONT, 'bold'); doc.setTextColor(0);
        doc.text(r.labelText, xStart, ly);
        doc.setFont(FONT, 'normal'); doc.setTextColor(30, 70, 200); // blauw voor ingevulde waarden
        doc.text(r.valueLines, xStart + r.labelW, ly);
        ly += r.valueLines.length * lineHeight;
      }
    }
    drawCol(colA, MARGIN + padding);
    drawCol(colB, MARGIN + padding + colWidth + gutter);

    doc.setTextColor(0); doc.setDrawColor(0);
    return boxTop + boxHeight + 22;
  }

  /* -------------------------------------------------------------------
     Blok voor één vraag: nummer+tekst, status, keuzevakjes, opmerking,
     actie door/deadline (bij NOK), en de foto('s) daaronder.
  ------------------------------------------------------------------- */
  async function drawQuestionBlock(doc, q, a, contentWidth, y, cl) {
    y = ensureSpace(doc, y, 44, cl);

    let x = MARGIN;
    doc.setFont(FONT, 'normal'); doc.setFontSize(SIZE_BODY);
    if (q.num) {
      doc.setFont(FONT, 'bold');
      const numTxt = q.num + '.';
      doc.text(numTxt, x, y);
      x += doc.getTextWidth(numTxt) + 6;
    }
    doc.setFont(FONT, 'normal');
    const lines = doc.splitTextToSize(pdfSafe(q.text), MARGIN + contentWidth - x);
    doc.text(lines, x, y);
    y += lines.length * 14;

    if (q.hint) {
      const hl = doc.splitTextToSize(pdfSafe(q.hint), contentWidth - 4);
      y = ensureSpace(doc, y, hl.length * 11, cl);
      doc.setFont(FONT, 'italic'); doc.setFontSize(SIZE_SMALL); doc.setTextColor(120);
      doc.text(hl, MARGIN, y);
      doc.setTextColor(0); doc.setFont(FONT, 'normal');
      y += hl.length * 11 + 2;
    }

    if (q.dateField && a.dateValue) {
      y = ensureSpace(doc, y, 14, cl);
      doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_BODY); doc.setTextColor(30, 70, 200);
      doc.text(`${q.dateField.label}: ${a.dateValue}`, MARGIN, y);
      doc.setTextColor(0); doc.setFont(FONT, 'normal');
      y += 15;
    }

    y = ensureSpace(doc, y, 16, cl);
    doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_BODY);
    const statusColor = a.status === 'NOK' ? [198, 40, 40] : a.status === 'OK' ? [46, 125, 70] : [130, 130, 130];
    doc.setTextColor(statusColor[0], statusColor[1], statusColor[2]);
    doc.text(`Status: ${a.status || '—'}`, MARGIN, y);
    doc.setTextColor(0);
    y += 15;

    if (a.checks && a.checks.length) {
      const cLines = doc.splitTextToSize(pdfSafe(`Aangeduid: ${a.checks.join(', ')}`), contentWidth);
      y = ensureSpace(doc, y, cLines.length * 13, cl);
      doc.setFont(FONT, 'normal'); doc.setFontSize(SIZE_BODY);
      doc.text(cLines, MARGIN, y);
      y += cLines.length * 13 + 3;
    }

    if (a.note) {
      const nLines = doc.splitTextToSize(pdfSafe(`Opmerking: ${a.note}`), contentWidth);
      y = ensureSpace(doc, y, nLines.length * 13, cl);
      doc.setFont(FONT, 'normal'); doc.setFontSize(SIZE_BODY); doc.setTextColor(70);
      doc.text(nLines, MARGIN, y);
      doc.setTextColor(0);
      y += nLines.length * 13 + 4;
    }

    if (a.status === 'NOK' && ((a.actieDoor && a.actieDoor.length) || a.deadline)) {
      const actieDoorText = Array.isArray(a.actieDoor) ? a.actieDoor.join(', ') : a.actieDoor;
      const al = doc.splitTextToSize(pdfSafe(`Actie door: ${actieDoorText || '-'}   ·   Deadline: ${a.deadline || '-'}`), contentWidth);
      y = ensureSpace(doc, y, al.length * 12, cl);
      doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_SMALL);
      doc.setTextColor(ORANGE[0], ORANGE[1], ORANGE[2]);
      doc.text(al, MARGIN, y);
      doc.setTextColor(0); doc.setFont(FONT, 'normal');
      y += al.length * 12 + 2;
    }

    if (a.photos && a.photos.length) {
      y = await drawPhotoGrid(doc, a.photos, contentWidth, y, cl, MARGIN);
      y += 8;
    }

    y = ensureSpace(doc, y, 10, cl);
    doc.setDrawColor(228); doc.line(MARGIN, y, MARGIN + contentWidth, y); doc.setDrawColor(0);
    y += 14;
    return y;
  }

  /* -------------------------------------------------------------------
     Foto-grid: 2 foto's per rij, vaste hoogte (60mm), evenredig breder
     dan bij 3 per rij. Herbruikt in vragen, slangen, en elders.
  ------------------------------------------------------------------- */
  function sectionHeader(doc, title, contentWidth, y) {
    doc.setFillColor(240, 241, 240);
    doc.rect(MARGIN, y - 10, contentWidth, 16, 'F');
    doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_BODY); doc.setTextColor(30, 30, 30);
    doc.text(title, MARGIN + 4, y + 2);
    doc.setTextColor(0);
    return y + 20;
  }

  async function drawPhotoGrid(doc, photoIds, availableWidth, y, cl, startX) {
    const photoW = (availableWidth - (PHOTOS_PER_ROW - 1) * PHOTO_GAP) / PHOTOS_PER_ROW;
    y = ensureSpace(doc, y, PHOTO_H + 10, cl);
    let x = startX;
    let count = 0;
    for (const pid of photoIds) {
      const dataUrl = await QHSE_DB.getPhoto(pid);
      if (dataUrl) {
        if (count > 0 && count % PHOTOS_PER_ROW === 0) { x = startX; y += PHOTO_H + PHOTO_GAP; y = ensureSpace(doc, y, PHOTO_H + 10, cl); }
        try { doc.addImage(dataUrl, 'JPEG', x, y, photoW, PHOTO_H); } catch (e) {}
        x += photoW + PHOTO_GAP;
        count++;
      }
    }
    return count > 0 ? y + PHOTO_H : y;
  }

  /* -------------------------------------------------------------------
     Steekproef onverenigbare producten (Warehouse): pure data-registratie
     — naam, UN-nr, gevarensymbolen (CLP) en opmerking. Geen automatische
     verenigbaarheidsberekening/advies meer; de beoordeling gebeurt
     handmatig achteraf (op kantoor).
  ------------------------------------------------------------------- */
  function drawHazardListTable(doc, cl, insp, contentWidth, y) {
    const items = (insp.samples2 || []).map(normalizeHazardItemPdf);
    const headers = ['Naam product', 'UN-nummer', 'Gevarensymbolen (CLP)', 'Opmerking'];
    const rows = items.map(s => [
      pdfSafe(s.naam) || '-',
      pdfSafe(s.un) || '-',
      pdfSafe(s.hazards.map(hazardLabelPdf).join(', ')) || '-',
      pdfSafe(s.opmerking) || '-'
    ]);
    return autoTableSection(doc, cl.sample2Title, headers, rows, y, cl);
  }

  // Beschermt de PDF-generatie tegen verouderde/onvolledige samples2-records
  // (o.a. het kortstondige paar-gebaseerde formaat met productA/productB).
  function normalizeHazardItemPdf(item) {
    item = item || {};
    if (item.productA) {
      return {
        naam: item.productA.naam || '', un: item.productA.un || '',
        hazards: Array.isArray(item.productA.hazards) ? item.productA.hazards : [],
        opmerking: item.opmerking || ''
      };
    }
    return {
      naam: item.naam || '', un: item.un || '',
      hazards: Array.isArray(item.hazards) ? item.hazards : [],
      opmerking: item.opmerking || ''
    };
  }

  function hazardLabelPdf(id) {
    if (typeof CLP_HAZARD_CLASSES === 'undefined') return id;
    const h = CLP_HAZARD_CLASSES.find(x => x.id === id);
    return h ? h.label : id;
  }

  /* -------------------------------------------------------------------
     Steekproeftabel (autotable) met titel erboven. opts: { headFillColor,
     columnStyles } — gebruikt voor de oranje NOK-samenvatting hieronder.
  ------------------------------------------------------------------- */
  function autoTableSection(doc, title, headers, rows, startY, cl, opts) {
    opts = opts || {};
    const startPageNum = doc.internal.getNumberOfPages();
    doc.setFont(FONT, 'bold'); doc.setFontSize(SIZE_LABEL); doc.setTextColor(0);
    doc.text(title, MARGIN, startY);
    doc.autoTable({
      head: [headers],
      body: rows.length ? rows : [headers.map(() => '-')],
      startY: startY + 10,
      margin: { left: MARGIN, right: MARGIN, top: 70 },
      styles: { font: FONT, fontSize: opts.fontSize || SIZE_TABLE, cellPadding: opts.cellPadding || 6, overflow: 'linebreak' },
      headStyles: { fillColor: opts.headFillColor || [50, 50, 50], fontSize: opts.fontSize || SIZE_TABLE, font: FONT },
      columnStyles: opts.columnStyles || {},
      didDrawPage: () => {
        if (doc.internal.getNumberOfPages() > startPageNum) drawRunningHeader(doc, cl);
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.cell.raw === 'NOK') {
          data.cell.styles.textColor = [180, 30, 30];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    });
    return doc.lastAutoTable.finalY + 20;
  }

  /* -------------------------------------------------------------------
     Paginabeheer: als de resterende ruimte niet volstaat, nieuwe pagina
     + doorlopende (kleine) koptekst tekenen, en de nieuwe y teruggeven.
  ------------------------------------------------------------------- */
  function ensureSpace(doc, y, needed, cl) {
    const pageHeight = doc.internal.pageSize.getHeight();
    if (y + needed > pageHeight - 40) {
      doc.addPage();
      return drawRunningHeader(doc, cl);
    }
    return y;
  }

  /* -------------------------------------------------------------------
     Volledige documentkop — enkel op pagina 1: logo, titel/documentcode
     en het documentbeheer-kadertje (naam, revisie, versie, beheerder).
  ------------------------------------------------------------------- */
  function drawFirstPageHeader(doc, cl, pageWidth) {
    const top = 30;
    const boxH = 82;
    const colAw = 160;
    const colCw = 130;
    const colBw = (pageWidth - MARGIN * 2) - colAw - colCw;
    const xA = MARGIN, xB = MARGIN + colAw, xC = MARGIN + colAw + colBw;
    const dc = cl.docControl || {};

    doc.setDrawColor(180); doc.setLineWidth(0.75);
    doc.rect(MARGIN, top, pageWidth - MARGIN * 2, boxH);
    doc.line(xB, top, xB, top + boxH);
    doc.line(xC, top, xC, top + boxH);
    doc.line(xA + 56, top, xA + 56, top + boxH);

    const rows = [['Naam', dc.naam], ['Rev.', dc.rev], ['Versie', dc.versie], ['Beheerder', dc.beheerder]];
    const rowH = boxH / rows.length;
    rows.forEach((r, i) => {
      const ry = top + i * rowH;
      if (i > 0) doc.line(xA, ry, xB, ry);
      doc.setFont(FONT, 'bold'); doc.setFontSize(8.5); doc.setTextColor(0);
      doc.text(String(r[0]), xA + 4, ry + rowH / 2 + 3);
      doc.setFont(FONT, 'normal');
      doc.text(String(r[1] || '-'), xA + 60, ry + rowH / 2 + 3);
    });

    doc.setFont(FONT, 'bold'); doc.setFontSize(16);
    doc.text(String(dc.code || ''), xB + colBw / 2, top + 32, { align: 'center' });
    doc.setFont(FONT, 'normal'); doc.setFontSize(10.5);
    const titleLines = doc.splitTextToSize(String(dc.docTitle || cl.title), colBw - 16);
    doc.text(titleLines, xB + colBw / 2, top + 50, { align: 'center' });

    const logoW = colCw - 16;
    const logoH = logoW / (typeof QHSE_LOGO_ASPECT !== 'undefined' ? QHSE_LOGO_ASPECT : 2.5);
    const logoY = top + (boxH - logoH) / 2;
    if (typeof QHSE_LOGO !== 'undefined') {
      try { doc.addImage(QHSE_LOGO, 'PNG', xC + 8, logoY, logoW, logoH); } catch (e) {}
    }

    doc.setDrawColor(0); doc.setTextColor(0);
    return top + boxH + 24;
  }

  /* -------------------------------------------------------------------
     Slanke doorlopende koptekst — op alle volgende pagina's.
  ------------------------------------------------------------------- */
  function drawRunningHeader(doc, cl) {
    const pageWidth = doc.internal.pageSize.getWidth();
    const dc = cl.docControl || {};
    const logoW = 62;
    const logoH = logoW / (typeof QHSE_LOGO_ASPECT !== 'undefined' ? QHSE_LOGO_ASPECT : 2.5);
    if (typeof QHSE_LOGO !== 'undefined') {
      try { doc.addImage(QHSE_LOGO, 'PNG', MARGIN, 18, logoW, logoH); } catch (e) {}
    }
    doc.setFont(FONT, 'bold'); doc.setFontSize(10); doc.setTextColor(0);
    doc.text(`${dc.code || ''} — ${dc.docTitle || cl.title}`, pageWidth - MARGIN, 18 + logoH / 2 + 3, { align: 'right' });
    doc.setDrawColor(210);
    doc.line(MARGIN, 18 + logoH + 8, pageWidth - MARGIN, 18 + logoH + 8);
    doc.setDrawColor(0);
    return 18 + logoH + 26;
  }

  return { build };
})();
