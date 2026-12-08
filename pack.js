/* BBFM onboarding pack builder — signed agreement + evidence, one PDF. Runs in the browser (window.PDFLib) and in node. */
var BBFMPack = (function () {
  var BLUE = [0.231, 0.353, 0.549], INK = [0.11, 0.13, 0.2], GREY = [0.42, 0.45, 0.52], RULE = [0.85, 0.87, 0.91];
  var NAVY = [0.035, 0.051, 0.157], PALE = [0.953, 0.961, 0.976], GOLD = [0.86, 0.72, 0.48], GOLDPALE = [0.985, 0.957, 0.902];

  var CLAUSES = [
    ['01', 'Subcontractor Engagement & Standards', 'The Subcontractor operates as an independent contractor and shall perform all allocated works with reasonable skill and care, strictly within agreed SLA timeframes (CAT 1/2/3), holding required trade qualifications and Enhanced DBS clearance where site access requires. No work may be further sub-subcontracted without BBFM’s prior written consent.'],
    ['02', 'Fit & Proper Person Test (Directors & PSCs)', 'The Subcontractor confirms that all Directors, Partners, Proprietors, and Persons with Significant Control (PSCs) satisfy the Fit & Proper Person standard: none have unspent convictions for fraud, dishonesty, bribery, or safeguarding offences, none are disqualified directors or undischarged bankrupts, and none are subject to UK/international sanctions.'],
    ['03', 'HMRC Tax, NIC & CIS Compliance', 'The Subcontractor warrants that it is properly registered with HM Revenue & Customs (HMRC) and fully compliant with all UK tax liabilities — including Corporation/Income Tax, National Insurance, VAT, and Construction Industry Scheme (CIS) obligations where applicable — with no unresolved tax defaults, and shall provide verification evidence on request.'],
    ['04', 'Right to Work (RTW) Compliance', 'The Subcontractor confirms that it and every operative deployed on BBFM works hold valid, verified UK Right to Work under the Immigration, Asylum and Nationality Act 2006 (including expanded UK subcontractor RTW requirements). Valid passport, biometric, or Home Office eVisa share-code checks must be supplied prior to first attendance.'],
    ['05', 'Valid Commercial Insurance', 'The Subcontractor shall maintain active, valid insurance cover throughout engagement: Public Liability Insurance (min. £5,000,000), Employers’ Liability Insurance (min. £10,000,000 where required by law), and relevant Professional Indemnity / trade cover. Current policy schedules must be uploaded prior to dispatch and updated upon renewal.'],
    ['06', 'Declaration of Conflict of Interest', 'The Subcontractor declares whether any Director, PSC, employee, or close family member has any personal, financial, or commercial interest or relationship with BBFM, Clearsprings Ready Homes Ltd, or any end-client staff that could create an actual or perceived conflict of interest, and undertakes to notify BBFM immediately should any conflict arise.'],
    ['07', 'Data Protection & UK GDPR', 'The Subcontractor confirms full compliance with the UK GDPR and Data Protection Act 2018, maintains an active Data Protection Policy, treats all property addresses, resident details, and job photos as strictly confidential, uses data solely to complete allocated works, retains no unauthorised copies, and reports any data incident to BBFM within 24 hours.'],
    ['08', 'Anti-Bribery, Anti-Corruption, Anti-Fraud & Anti-Tax Evasion', 'The Subcontractor confirms it maintains and enforces policies and reasonable procedures complying with the Bribery Act 2010, Fraud Act 2006, and Criminal Finances Act 2017 (prevention of facilitation of tax evasion). Zero tolerance applies to any bribe, kickback, inducement, falsified invoice, or facilitation payment.']
  ];
  var INTRO = [['This Agreement sets out the mandatory terms and ', 0], ['Tier 2/3 Partial Due Diligence', 1], [' undertakings required by ', 0], ['Blue Bridge Facility Management Ltd (“BBFM”)', 1], [' prior to onboarding or allocating any works, including works performed on behalf of government-contracted and institutional clients. By signing below (or confirming electronically via BBFM’s portal), the Subcontractor warrants and agrees as follows:', 0]];
  var DECL = [['Declaration & Ongoing Obligation: ', 1], ['I confirm that I am duly authorised to bind the Subcontractor, that all information and uploaded documents are accurate and current, and that the Subcontractor will notify BBFM within 5 working days of any material change (including insurance expiry, RTW/DBS status, HMRC default, or conflict of interest). Electronic acceptance via BBFM’s onboarding portal carries the same legal effect as a handwritten signature.', 0]];
  var PAY = [['Documents to follow: ', 1], ['the Subcontractor may supply any item marked “To follow” after signing. No payment will be released until every outstanding document has been received and verified by BBFM. Right to Work and insurance must be supplied before first attendance.', 0]];

  function c(a) { return { type: 'RGB', red: a[0], green: a[1], blue: a[2] }; }

  async function build(PDFLib, d, logoBytes) {
    var rgb = PDFLib.rgb, col = function (a) { return rgb(a[0], a[1], a[2]); };
    var doc = await PDFLib.PDFDocument.create();
    doc.setTitle('BBFM Subcontractor Onboarding — ' + d.company);
    doc.setAuthor('Blue Bridge Facility Management Ltd');
    doc.setSubject('Subcontractor Onboarding Agreement & Compliance Declaration — ' + d.ref);
    doc.setCreator('BBFM onboarding portal');
    doc.setProducer('BBFM onboarding portal');
    var R = await doc.embedFont(PDFLib.StandardFonts.Helvetica), B = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var logo = await doc.embedPng(logoBytes);
    var W = 595.28, H = 841.89, M = 40, CW = W - 2 * M;

    var okCache = {};
    function clean(s, f) {
      s = String(s == null ? '' : s).replace(/[\r\t]/g, ' ');
      var out = '', font = f || R;
      for (var ch of s) {
        if (ch === '\n') { out += '\n'; continue; }
        var k = ch;
        if (okCache[k] === undefined) {
          try { font.encodeText(ch); okCache[k] = ch; }
          catch (e) {
            var base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '');
            var map = { 'Ł': 'L', 'ł': 'l', 'Ø': 'O', 'ø': 'o', 'Đ': 'D', 'đ': 'd', 'ı': 'i', '−': '-', '‐': '-', '‑': '-' };
            base = map[ch] || base;
            try { font.encodeText(base); okCache[k] = base; } catch (e2) { okCache[k] = '?'; }
          }
        }
        out += okCache[k];
      }
      return out;
    }
    function tw(t, f, s) { return f.widthOfTextAtSize(t, s); }
    // rich wrap: runs = [[text, bold], ...] -> lines of [[text, font]]
    function wrapRuns(runs, size, maxW) {
      var words = [];
      runs.forEach(function (r) {
        var f = r[1] ? B : R, parts = clean(r[0], f).split(/(\s+)/);
        parts.forEach(function (p) { if (p) words.push([p, f]); });
      });
      var lines = [], cur = [], w = 0;
      words.forEach(function (wd) {
        var isSp = /^\s+$/.test(wd[0]); var ww = tw(isSp ? ' ' : wd[0], wd[1], size);
        if (wd[0].indexOf('\n') >= 0) { lines.push(cur); cur = []; w = 0; return; }
        if (isSp) { if (cur.length) { cur.push([' ', wd[1]]); w += ww; } return; }
        if (w + ww > maxW && cur.length) {
          while (cur.length && cur[cur.length - 1][0] === ' ') cur.pop();
          lines.push(cur); cur = []; w = 0;
        }
        // hard-break very long words
        while (ww > maxW) { var cut = wd[0].length - 1; while (cut > 1 && tw(wd[0].slice(0, cut), wd[1], size) > maxW) cut--; lines.push([[wd[0].slice(0, cut), wd[1]]]); wd = [wd[0].slice(cut), wd[1]]; ww = tw(wd[0], wd[1], size); }
        cur.push(wd); w += ww;
      });
      while (cur.length && cur[cur.length - 1][0] === ' ') cur.pop();
      if (cur.length) lines.push(cur);
      return lines;
    }
    function drawRuns(pg, lines, x, top, size, lh, color) {
      lines.forEach(function (ln, i) {
        var cx = x, merged = [];
        ln.forEach(function (seg) { var l = merged[merged.length - 1]; if (l && l[1] === seg[1]) l[0] += seg[0]; else merged.push([seg[0], seg[1]]); });
        merged.forEach(function (seg) { pg.drawText(seg[0], { x: cx, y: H - (top + i * lh), size: size, font: seg[1], color: col(color || INK) }); cx += tw(seg[0], seg[1], size); });
      });
      return lines.length * lh;
    }
    function text(pg, t, x, top, size, f, color, align) {
      t = clean(t, f); var w = tw(t, f, size);
      var xx = align === 'r' ? x - w : x;
      pg.drawText(t, { x: xx, y: H - top, size: size, font: f, color: col(color || INK) });
      return w;
    }
    function fit(t, f, size, maxW, min) { t = clean(t, f); while (size > (min || 5.5) && tw(t, f, size) > maxW) size -= 0.25; if (tw(t, f, size) > maxW) { while (t.length > 1 && tw(t + '…', f, size) > maxW) t = t.slice(0, -1); t += '…'; } return [t, size]; }
    function rrect(pg, x, top, w, h, r, o) {
      var p = 'M' + (x + r) + ',' + top + ' H' + (x + w - r) + ' Q' + (x + w) + ',' + top + ' ' + (x + w) + ',' + (top + r) + ' V' + (top + h - r) + ' Q' + (x + w) + ',' + (top + h) + ' ' + (x + w - r) + ',' + (top + h) + ' H' + (x + r) + ' Q' + x + ',' + (top + h) + ' ' + x + ',' + (top + h - r) + ' V' + (top + r) + ' Q' + x + ',' + top + ' ' + (x + r) + ',' + top + ' Z';
      var opt = { x: 0, y: H };
      if (o.fill) opt.color = col(o.fill);
      if (o.stroke) { opt.borderColor = col(o.stroke); opt.borderWidth = o.bw || 0.6; }
      pg.drawSvgPath(p, opt);
    }
    function rect(pg, x, top, w, h, fill) { pg.drawRectangle({ x: x, y: H - top - h, width: w, height: h, color: col(fill) }); }
    function hline(pg, x1, x2, top, color, th) { pg.drawLine({ start: { x: x1, y: H - top }, end: { x: x2, y: H - top }, thickness: th || 0.6, color: col(color || RULE) }); }
    function box(pg, x, top, s, checked, stroke, tick) {
      rrect(pg, x, top, s, s, 1.2, { stroke: stroke || GREY, bw: 0.7, fill: checked ? (stroke || INK) : null });
      if (checked) {
        pg.drawLine({ start: { x: x + s * 0.22, y: H - top - s * 0.52 }, end: { x: x + s * 0.42, y: H - top - s * 0.74 }, thickness: 1.1, color: col(tick || [1, 1, 1]) });
        pg.drawLine({ start: { x: x + s * 0.42, y: H - top - s * 0.74 }, end: { x: x + s * 0.8, y: H - top - s * 0.28 }, thickness: 1.1, color: col(tick || [1, 1, 1]) });
      }
    }
    function header(pg, small) {
      var ls = small ? 34 : 40;
      pg.drawImage(logo, { x: M, y: H - 34 - ls, width: ls, height: ls });
      var tx = M + ls + 10;
      text(pg, 'BLUE BRIDGE FACILITY MANAGEMENT LTD', tx, small ? 50 : 52, small ? 10.5 : 10.8, B, NAVY);
      text(pg, 'Co. No. 15333475 (England & Wales) · VAT No. 455941173', tx, small ? 62 : 64, 7, R, GREY);
      var rows = [['Trading Office: ', '18 Danescroft Avenue, London NW4 2NE'], ['Reg. Office: ', '2nd Fl, Parkgates, Bury New Rd, Manchester M25 0TL'], ['Tel: ', '020 8800 5111 · '], ];
      var rx = W - M, tp = small ? 48 : 46;
      [['Trading Office: ', '18 Danescroft Avenue, London NW4 2NE'], ['Reg. Office: ', '2nd Fl, Parkgates, Bury New Rd, Manchester M25 0TL']].forEach(function (r, i) {
        var w2 = tw(r[1], R, 6.9); text(pg, r[1], rx, tp + i * 10, 6.9, R, INK, 'r'); text(pg, r[0], rx - w2, tp + i * 10, 6.9, B, NAVY, 'r');
      });
      var a = 'www.bbfm.co.uk', w3 = tw(a, R, 6.9); text(pg, a, rx, tp + 20, 6.9, R, INK, 'r');
      var w4 = tw('Web: ', B, 6.9); text(pg, 'Web: ', rx - w3, tp + 20, 6.9, B, NAVY, 'r');
      var b = '020 8800 5111 ·  ', w5 = tw(b, R, 6.9); text(pg, b, rx - w3 - w4, tp + 20, 6.9, R, INK, 'r');
      text(pg, 'Tel: ', rx - w3 - w4 - w5, tp + 20, 6.9, B, NAVY, 'r');
      var bottom = small ? 76 : 82;
      hline(pg, M, W - M, bottom, NAVY, 1.1);
      return bottom;
    }

    /* ---------------- PAGE 1: the agreement ---------------- */
    var p1 = doc.addPage([W, H]);
    var y = header(p1) + 8;
    rect(p1, M, y, CW, 41, PALE); rect(p1, M, y, 2.6, 41, NAVY);
    text(p1, 'SUPPLY CHAIN GOVERNANCE · TIER 2/3 PARTIAL DUE DILIGENCE', M + 13, y + 13, 6.4, B, BLUE);
    text(p1, 'Subcontractor Onboarding Agreement & Compliance Declaration', M + 13, y + 30, 12.6, B, NAVY);
    var refT = 'REF: BBFM-SC-DD-2026', rw = tw(refT, B, 7.2) + 14;
    rrect(p1, W - M - 10 - rw, y + 12.5, rw, 16, 3, { fill: [1, 1, 1], stroke: RULE });
    text(p1, refT, W - M - 10 - rw + 7, y + 23.5, 7.2, B, NAVY);
    y += 48;
    var fields = [['SUBCONTRACTOR LEGAL / TRADING NAME', d.company, 150], [d.regLabel.toUpperCase(), d.reg, 112], ['PRIMARY TRADE & COVERAGE', d.trades + ' — ' + d.areas, 165], ['DATE', d.signDate, 76]];
    var fx = M;
    fields.forEach(function (f) {
      rrect(p1, fx, y, f[2], 34, 3, { stroke: RULE, fill: [1, 1, 1] });
      text(p1, f[0], fx + 7, y + 10, 5.6, B, GREY);
      var lines = wrapRuns([[f[1], 1]], 8, f[2] - 14);
      if (lines.length > 1) { var l2 = wrapRuns([[f[1], 1]], 6.6, f[2] - 14).slice(0, 2); drawRuns(p1, l2, fx + 7, y + 20.5, 6.6, 7.6, NAVY); }
      else drawRuns(p1, lines, fx + 7, y + 24, 8, 9, NAVY);
      fx += f[2] + 4;
    });
    y += 41;
    y += drawRuns(p1, wrapRuns(INTRO, 7.5, CW), M, y + 7, 7.5, 9.8, INK) + 4;
    var colW = (CW - 16) / 2;
    for (var i = 0; i < 8; i += 2) {
      var hts = [0, 1].map(function (k) {
        var cl = CLAUSES[i + k], bx = M + k * (colW + 16);
        hline(p1, bx, bx + colW, y, RULE, 0.6);
        var nw = text(p1, cl[0], bx, y + 11, 7.4, B, BLUE);
        var tl = wrapRuns([[cl[1], 1]], 8, colW - nw - 6);
        drawRuns(p1, tl, bx + nw + 5, y + 11, 8, 9.4, NAVY);
        var bt = y + 11 + tl.length * 9.4 + 1;
        return bt - y + drawRuns(p1, wrapRuns([[cl[2], 0]], 7.05, colW), bx, bt + 1, 7.05, 9.0, INK);
      });
      y += Math.max(hts[0], hts[1]) + 4;
    }
    // conflict
    var disc = d.conflict === 'disclose';
    var dl = disc ? wrapRuns([[d.conflictText || '', 0]], 7.2, CW - 24) : [];
    if (dl.length > 2) { dl = wrapRuns([[d.conflictText.slice(0, 400), 0]], 7.2, CW - 90).slice(0, 2); dl[1].push([' … (full text on page 2)', R]); }
    var ch = 21 + (disc ? dl.length * 9.2 + 2 : 0);
    rrect(p1, M, y, CW, ch, 3, { fill: PALE, stroke: RULE });
    var cx = M + 10 + text(p1, 'Conflict Declaration (Clause 06):', M + 10, y + 13.5, 7.5, B, NAVY) + 12;
    box(p1, cx, y + 6.5, 8.5, !disc, NAVY); cx += 13 + text(p1, 'None to declare', cx + 13, y + 13.5, 7.5, R, INK) + 14;
    box(p1, cx, y + 6.5, 8.5, disc, NAVY); text(p1, 'Conflict disclosed below:', cx + 13, y + 13.5, 7.5, R, INK);
    if (disc) drawRuns(p1, dl, M + 12, y + 25, 7.2, 9.2, INK);
    y += ch + 6;
    // evidence
    var docs = d.docs, ecols = docs.length > 6 ? 4 : 3, erow = ecols === 4 ? 34 : 27, eh = 18 + Math.ceil(docs.length / ecols) * erow + 3;
    rrect(p1, M, y, CW, eh, 4, { fill: NAVY });
    text(p1, 'MANDATORY SUPPORTING EVIDENCE — STATUS AT SIGNING', M + 11, y + 13, 6.8, B, GOLD);
    var ew = (CW - 22) / ecols;
    docs.forEach(function (dc, k) {
      var ex = M + 11 + (k % ecols) * ew, et = y + 20 + Math.floor(k / ecols) * erow;
      var got = dc.status === 'upload';
      box(p1, ex, et, 8, got, got ? GOLD : [0.62, 0.66, 0.78], NAVY);
      var tl = wrapRuns([[dc.pdfTitle || dc.title, 0]], 6.9, ew - 16).slice(0, ecols === 4 ? 3 : 2);
      drawRuns(p1, tl, ex + 12, et + 6.6, 6.9, 8, [0.93, 0.94, 0.97]);
      var st = got ? 'RECEIVED' : dc.status === 'na' ? 'NOT APPLICABLE' : 'TO FOLLOW';
      text(p1, st, ex + 12, et + 6.6 + tl.length * 8 + 0.6, 5.6, B, got ? GOLD : [0.62, 0.66, 0.78]);
    });
    y += eh + 6;
    var anyLater = docs.some(function (x) { return x.status === 'later'; });
    if (anyLater) {
      var pl = wrapRuns(PAY, 7.3, CW - 20);
      var ph = pl.length * 9.4 + 9;
      rrect(p1, M, y, CW, ph, 3, { fill: GOLDPALE, stroke: [0.88, 0.8, 0.62] });
      drawRuns(p1, pl, M + 10, y + 11, 7.3, 9.4, INK);
      y += ph + 6;
    }
    var dlines = wrapRuns(DECL, 7.3, CW - 20), dh = dlines.length * 9.4 + 9;
    rrect(p1, M, y, CW, dh, 3, { fill: PALE });
    drawRuns(p1, dlines, M + 10, y + 11, 7.3, 9.4, INK);
    y += dh + 7;
    // signature blocks
    var sw = (CW - 14) / 2, sh = 82;
    y = Math.max(y, H - 42 - sh);
    var sigTop = y;
    [0, 1].forEach(function (k) {
      var sx = M + k * (sw + 14);
      rrect(p1, sx, y, sw, sh, 4, { stroke: [0.78, 0.8, 0.86], fill: [1, 1, 1] });
      text(p1, k ? 'ACCEPTED FOR BLUE BRIDGE FACILITY MANAGEMENT LTD' : 'SIGNED FOR & ON BEHALF OF THE SUBCONTRACTOR', sx + 10, y + 13, 6.9, B, NAVY);
      hline(p1, sx + 8, sx + sw - 8, y + 19, RULE, 0.5);
      var labels = ['Signature:', 'Full Name:', 'Position / Title:', 'Date:'];
      labels.forEach(function (lb, j) {
        var ly = y + 35 + j * 14;
        text(p1, lb, sx + 10, ly, 7, B, INK);
        hline(p1, sx + 80, sx + sw - 10, ly + 2, [0.6, 0.64, 0.72], 0.5);
      });
      if (!k) {
        text(p1, d.signName, sx + 82, y + 48, 8, R, NAVY);
        text(p1, d.signPos, sx + 82, y + 62, 8, R, NAVY);
        text(p1, d.signDate, sx + 82, y + 76, 8, R, NAVY);
      }
    });
    if (d.signaturePng) {
      var sig = await doc.embedPng(d.signaturePng);
      var maxW = sw - 96, maxH = 22, sc = Math.min(maxW / sig.width, maxH / sig.height);
      p1.drawImage(sig, { x: M + 84, y: H - (y + 37) + 1, width: sig.width * sc, height: sig.height * sc });
    }
    y += sh;
    var p1Bottom = y;

    /* ---------------- PAGES 3+: evidence ---------------- */
    var extras = [], plan = {}, pn = 2; // page 2 is inserted after merging
    for (var di = 0; di < docs.length; di++) {
      var dc = docs[di]; if (dc.status !== 'upload') continue;
      var first = null, last = null;
      for (var fi = 0; fi < dc.files.length; fi++) {
        var f = dc.files[fi];
        try {
          if (f.kind === 'pdf') {
            var src = await PDFLib.PDFDocument.load(f.bytes, { ignoreEncryption: true });
            var pages = await doc.copyPages(src, src.getPageIndices());
            pages.forEach(function (pg) { doc.addPage(pg); });
            if (pages.length) { if (!first) first = pn + 1; pn += pages.length; last = pn; }
          } else {
            var img = f.mime === 'image/png' ? await doc.embedPng(f.bytes) : await doc.embedJpg(f.bytes);
            var pg = doc.addPage([W, H]); pn++; if (!first) first = pn; last = pn;
            text(pg, dc.title, M, 40, 10, B, NAVY);
            text(pg, f.name + ' · ' + d.company + ' · Ref ' + d.ref, M, 52, 7.4, R, GREY);
            hline(pg, M, W - M, 60, RULE, 0.6);
            var mw = CW, mh = H - 60 - 12 - 40, s = Math.min(mw / img.width, mh / img.height, 1.6);
            var iw = img.width * s, ih = img.height * s;
            pg.drawImage(img, { x: M + (mw - iw) / 2, y: H - 72 - ih, width: iw, height: ih });
          }
        } catch (e) { extras.push(f); }
      }
      if (first) plan[dc.key] = first === last ? String(first) : first + '–' + last;
      if (dc.files.some(function (f) { return extras.indexOf(f) >= 0; })) plan[dc.key] = (plan[dc.key] ? plan[dc.key] + ' + ' : '') + 'separate file';
    }
    /* ---------------- PAGE 2: evidence schedule & signing record ---------------- */
    var p2 = doc.insertPage(1, [W, H]);
    y = header(p2, true) + 26;
    text(p2, 'Evidence schedule & signing record', M, y, 16, B, NAVY);
    text(p2, 'Ref ' + d.ref + ' · ' + d.company, M, y + 14, 8, R, GREY);
    y += 32;
    var allIn = !anyLater;
    rrect(p2, M, y, CW, 26, 4, { fill: allIn ? [0.91, 0.96, 0.92] : GOLDPALE, stroke: allIn ? [0.7, 0.85, 0.74] : [0.88, 0.8, 0.62] });
    var later = docs.filter(function (x) { return x.status === 'later'; }).length;
    text(p2, allIn ? 'Payment status: clear — all required documents received at signing.' : 'Payment status: on hold — ' + later + (later === 1 ? ' document' : ' documents') + ' to follow. No payment until all are received and verified.', M + 10, y + 16.5, 8, B, allIn ? [0.12, 0.42, 0.22] : [0.45, 0.32, 0.08]);
    y += 38;
    // table
    var cols = [[M, 'DOCUMENT', 150], [M + 152, 'STATUS', 70], [M + 224, 'DETAIL', 236], [M + 462, 'PACK PAGE', 53]];
    cols.forEach(function (cl) { text(p2, cl[1], cl[0] + 4, y, 6.3, B, GREY); });
    y += 5; hline(p2, M, W - M, y, NAVY, 0.8); y += 4;
    var pagePlan = plan;
    docs.forEach(function (dc) {
      var st = dc.status === 'upload' ? 'Received' : dc.status === 'na' ? 'Not applicable' : 'To follow';
      var det = dc.status === 'upload' ? (dc.files.map(function (f) { return f.name; }).concat(dc.note ? ['Share code: ' + dc.note] : []).join(', ') || '—') : dc.status === 'na' ? 'Not required for this trade' : 'To be supplied before payment';
      var a = wrapRuns([[dc.title, 1]], 7.6, 144), b = wrapRuns([[det, 0]], 7.3, 230);
      var rh = Math.max(a.length * 9.6, b.length * 9.4) + 9;
      drawRuns(p2, a, cols[0][0] + 4, y + 10, 7.6, 9.6, NAVY);
      text(p2, st, cols[1][0] + 4, y + 10, 7.6, B, dc.status === 'upload' ? [0.12, 0.42, 0.22] : dc.status === 'na' ? GREY : [0.62, 0.42, 0.06]);
      drawRuns(p2, b, cols[2][0] + 4, y + 10, 7.3, 9.4, INK);
      if (pagePlan[dc.key]) text(p2, pagePlan[dc.key], cols[3][0] + 4, y + 10, 7.6, R, INK);
      y += rh; hline(p2, M, W - M, y, RULE, 0.5);
    });
    y += 22;
    function kv(title, rows) {
      text(p2, title, M, y, 10.5, B, NAVY); y += 6; hline(p2, M, W - M, y, NAVY, 0.8); y += 4;
      rows.forEach(function (r) {
        var vl = wrapRuns([[r[1] || '—', 0]], 7.8, CW - 150);
        text(p2, r[0], M + 4, y + 10, 7.6, B, GREY);
        drawRuns(p2, vl, M + 150, y + 10, 7.8, 9.8, INK);
        y += vl.length * 9.8 + 7; hline(p2, M, W - M, y, RULE, 0.5);
      });
      y += 20;
    }
    kv('Subcontractor', [['Legal / trading name', d.company], ['Business type', d.bizType], [d.regLabel, d.reg], ['VAT number', d.vat || 'Not VAT registered'], ['Business address', d.address], ['Trades', d.trades], ['Areas covered', d.areas], ['Mobile', d.mobile], ['Email', d.email]]);

    kv('Signing record', [['Signed by', d.signName + ', ' + d.signPos], ['On behalf of', d.company], ['Signed at', d.signedAtText], ['Method', 'Electronic signature (drawn) via BBFM onboarding portal; declaration and clauses 01–08 accepted'], ['Conflict of interest', disc ? 'Disclosed: ' + (d.conflictText || '') : 'None to declare'], ['Submission reference', d.ref], ['Device', d.device || '—']]);

    var p2End = y;
    var total = doc.getPageCount();
    [p1, p2].forEach(function (pg, k) {
      hline(pg, M, W - M, H - 30, RULE, 0.5);
      text(pg, 'Blue Bridge Facility Management Ltd · Co. No. 15333475 · England & Wales Law', M, H - 20, 6.6, R, GREY);
      text(pg, 'Confidential · Ref ' + d.ref + ' · Page ' + (k + 1) + ' of ' + total, W - M, H - 20, 6.6, R, GREY, 'r');
    });
    var meta = { v: 1, ref: d.ref, company: d.company, email: d.email, name: d.signName, sigTop: sigTop, sw: sw, p2End: p2End, later: docs.filter(function (x) { return x.status === 'later'; }).map(function (x) { return x.title; }), got: docs.filter(function (x) { return x.status === 'upload'; }).length, signedAt: d.signedAtText };
    doc.setKeywords(['bbfm:' + enc(JSON.stringify(meta))]);
    return { doc: doc, plan: plan, extras: extras, total: total, p1Bottom: p1Bottom, meta: meta };
  }
  function enc(t) { return typeof btoa !== 'undefined' ? btoa(unescape(encodeURIComponent(t))) : Buffer.from(t, 'utf8').toString('base64'); }
  function dec(t) { return typeof atob !== 'undefined' ? decodeURIComponent(escape(atob(t))) : Buffer.from(t, 'base64').toString('utf8'); }
  async function readMeta(PDFLib, bytes) {
    var doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    var k = doc.getKeywords() || '', m = k.match(/bbfm:([A-Za-z0-9+\/=]+)/);
    return { doc: doc, meta: m ? JSON.parse(dec(m[1])) : null };
  }
  // BBFM countersignature: stamps the "Accepted for BBFM" box on page 1 and a record line on page 2.
  async function countersign(PDFLib, bytes, s) {
    var r = await readMeta(PDFLib, bytes), doc = r.doc, meta = r.meta;
    if (!meta) throw new Error('This PDF was not produced by the BBFM onboarding form.');
    var rgb = PDFLib.rgb, R = await doc.embedFont(PDFLib.StandardFonts.Helvetica), B = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var W = 595.28, H = 841.89, M = 40, sx = M + meta.sw + 14, top = meta.sigTop, navy = rgb(0.035, 0.051, 0.157);
    var p1 = doc.getPage(0);
    if (s.sigPng) {
      var sig = await doc.embedPng(s.sigPng), sc = Math.min((meta.sw - 96) / sig.width, 22 / sig.height);
      p1.drawImage(sig, { x: sx + 84, y: H - (top + 37) + 1, width: sig.width * sc, height: sig.height * sc });
    }
    p1.drawText(s.name, { x: sx + 82, y: H - (top + 48), size: 8, font: R, color: navy });
    p1.drawText(s.position, { x: sx + 82, y: H - (top + 62), size: 8, font: R, color: navy });
    p1.drawText(s.date, { x: sx + 82, y: H - (top + 76), size: 8, font: R, color: navy });
    var p2 = doc.getPage(1), y = meta.p2End;
    p2.drawRectangle({ x: M, y: H - y - 30, width: W - 2 * M, height: 30, color: rgb(0.953, 0.961, 0.976), borderColor: rgb(0.85, 0.87, 0.91), borderWidth: 0.6 });
    p2.drawText('Countersigned for Blue Bridge Facility Management Ltd', { x: M + 10, y: H - y - 12.5, size: 8, font: B, color: navy });
    p2.drawText('by ' + s.name + ', ' + s.position + ', on ' + s.when + '.', { x: M + 10, y: H - y - 23.5, size: 7.8, font: R, color: rgb(0.11, 0.13, 0.2) });
    meta.countersigned = { name: s.name, position: s.position, when: s.when };
    doc.setKeywords(['bbfm:' + enc(JSON.stringify(meta))]);
    return { bytes: await doc.save({ useObjectStreams: true }), meta: meta };
  }

  async function make(PDFLib, d, logoBytes) {
    var r = await build(PDFLib, d, logoBytes);
    var bytes = await r.doc.save({ useObjectStreams: true });
    return { bytes: bytes, extras: r.extras, pages: r.total, p1Bottom: r.p1Bottom, meta: r.meta };
  }
  return { make: make, countersign: countersign, readMeta: readMeta, CLAUSES: CLAUSES, DECL: DECL };
})();
if (typeof module !== 'undefined') module.exports = BBFMPack;
