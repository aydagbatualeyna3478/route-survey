/* Route Survey field app (PWA). Vanilla JS, no dependencies; data lives in IndexedDB (db.js). */
(function () {
  'use strict';
  const $app = document.getElementById('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pn = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : null; };
  const fmt = (v, d) => v == null || v === '' ? '' : (d == null ? String(v) : Number(v).toFixed(d)).replace('.', ',');
  const R = window.SurveyRules;
  const longDate = d => `${d.getDate()} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()]} ${d.getFullYear()}`;
  /* Field = the tablet app (APK): survey only. Office = the same app on a computer: also the report and PDF.
     For testing in a browser: ?saha=1 switches to field, ?ofis=1 back to office (remembered). */
  const FIELD = (() => {
    try {
      if (/[?&]saha=1/.test(location.search)) localStorage.setItem('rs-mode', 'field');
      if (/[?&]ofis=1/.test(location.search)) localStorage.removeItem('rs-mode');
      return !!window.Capacitor || localStorage.getItem('rs-mode') === 'field';
    } catch (e) { return !!window.Capacitor; }
  })();
  document.documentElement.classList.toggle('field', FIELD);

  /* obstacle types, sub-types and standard remarks come from the survey layout (catalog.js, editable in Ayarlar) */
  const W_OK = Catalog.W_OK, W_NO = Catalog.W_NO, CURVES = Catalog.CURVES;
  let TYPES, QUICK, WIDTH_TYPES, SUB, PHRASES, LAY;
  const TD = k => Catalog.def(k) || {};
  function applyLayout() {
    LAY = Catalog.get(); const vis = LAY.types.filter(t => !t.hidden);
    TYPES = vis.map(t => t.key); QUICK = vis.filter(t => t.quick).map(t => t.key); WIDTH_TYPES = LAY.types.filter(t => t.widths).map(t => t.key);
    SUB = Object.fromEntries(LAY.types.filter(t => t.sub.length).map(t => [t.key, t.sub]));
    PHRASES = Object.fromEntries(LAY.types.filter(t => t.phrases.length).map(t => [t.key, t.phrases]));
  }
  applyLayout();
  /* remarks the user typed themselves on obstacles of the same type in this survey, offered as options for the rest of it
     (derived from the records, so an edited or deleted text simply drops out) */
  function ownPhrases(sv, type, key, skipId) {
    if (!type) return [];
    const std = new Set([...(PHRASES[type] || []), W_OK, W_NO].map(t => t.trim())), seen = new Set(), out = [];
    // a standard remark with its values filled in is still the standard one
    const tpl = (PHRASES[type] || []).filter(t => /\{[^}]*\}/.test(t)).map(t => new RegExp('^' + t.trim().split(/\{[^}]*\}/).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?') + '$'));
    for (const x of sv.records) {
      const t = (x[key] || '').trim();
      if (x.obstacle !== type || !t || std.has(t) || /about %\.$/.test(t) || seen.has(t) || tpl.some(re => re.test(t))) continue;
      seen.add(t); out.push(t);
    }
    return out.reverse();   // newest first
  }
  const phLabel = t => { const m = /about %(\d+)\.$/.exec(t); return m ? `%${m[1]}` : /about %\{[^}]*\}\.$/.test(t) ? 'Diğer %…' : phShow(t); };
  const phShow = t => String(t).replace(/\{\s*\}/g, '…').replace(/\{([^}]*)\}/g, '[$1]');   // a value to fill in shows as [6,0]
  const hasVars = t => /\{[^}]*\}/.test(t || '');
  /* a standard remark with values in {braces}: one box per value, filled with the usual one; OK puts the finished sentence in */
  function fillVars(t, done) {
    document.querySelectorAll('.sheet').forEach(x => x.remove());
    const parts = String(t).split(/(\{[^}]*\})/), vars = [];
    const html = parts.map(x => { const m = /^\{([^}]*)\}$/.exec(x); if (!m) return esc(x); vars.push(m[1].trim()); return `<input data-v="${vars.length - 1}" value="${esc(m[1].trim())}" inputmode="${/^[\d.,\s]*$/.test(m[1]) ? 'decimal' : 'text'}" style="display:inline-block;width:${Math.max(4, m[1].trim().length + 2)}ch;min-width:60px;padding:4px 8px;margin:2px 4px;font:inherit;font-weight:600;border:2px solid var(--pri,#1E3A5F);border-radius:8px">`; }).join('');
    const d = document.createElement('div'); d.className = 'sheet';
    d.innerHTML = `<div class="sheet-bg" data-x="1"></div><div class="sheet-box" role="dialog" aria-label="Değerleri girin" style="width:min(620px,calc(100vw - 32px))"><b>Değerleri girin</b>
      <span class="hint">Çerçeveli kutulardaki değerleri bu engele göre düzeltin.</span>
      <div style="font-size:16px;line-height:2.1">${html}</div>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" data-x="1">İptal</button><button class="btn pri" id="fvok">Uygula</button></div></div>`;
    document.body.appendChild(d);
    const ins = [...d.querySelectorAll('[data-v]')]; if (ins[0]) { ins[0].focus(); ins[0].select(); }
    const ok = () => { let k = 0; const out = parts.map(x => /^\{[^}]*\}$/.test(x) ? (ins[k++].value.trim()) : x).join('').replace(/\s+([.,])/g, '$1').replace(/\s{2,}/g, ' ').trim(); d.remove(); done(out); };
    d.querySelector('#fvok').onclick = ok;
    ins.forEach((el, i) => el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (ins[i + 1]) ins[i + 1].focus(); else ok(); } }));
    d.addEventListener('click', e => { if (e.target.dataset.x) d.remove(); });
  }   // slope buttons show only the percentage
  const COLORS = [['red', 'Kırmızı', '#FF0000'], ['yellow', 'Sarı', '#FFFF00'], ['magenta', 'Magenta', '#FF00FF'], ['purple', 'Mor', '#7030A0'], ['blue', 'Mavi', '#4F81BD'], ['green', 'Yeşil', '#92D050']];
  const COLNAME = Object.fromEntries(COLORS.map(c => [c[0], c[1].toLowerCase()]));

  // ---------- small helpers ----------
  let toastT = null;
  function toast(msg) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600);
  }
  const urls = new Map();
  async function blobUrl(id) { if (!id) return null; if (!urls.has(id)) urls.set(id, await DB.blobUrl(id)); return urls.get(id); }
  /* photos on screen use the working copy (≤1600 px); the full-quality photo opens with "Orijinal" (showOriginal) */
  async function viewUrl(id) { if (!id) return null; const k = 'md:' + id; if (!urls.has(k)) { const b = await DB.viewBlob(id); if (!b) return null; urls.set(k, URL.createObjectURL(b)); } return urls.get(k); }
  const forget = id => { for (const k of [id, 'md:' + id, 'th:' + id]) { const u = urls.get(k); if (u) URL.revokeObjectURL(u); urls.delete(k); } };
  /* stored photo: 2560×1920 JPEG (~1 MB) — sharp enough to inspect obstacles later, light enough for the MatePad 12 X;
     screens and the PDF use smaller copies */
  const PHOTO_W = 2560, PHOTO_Q = 0.86;
  async function showOriginal(id) {
    const b = await DB.getBlob(id); if (!b) return toast('Fotoğraf bulunamadı.');
    const u = URL.createObjectURL(b), d = document.createElement('div'); d.className = 'origv';
    let z = 1;
    d.innerHTML = `<div class="ov-sc"><img src="${u}" alt="Orijinal Fotoğraf"></div><div class="ov-bar"><span id="ovinfo">Orijinal fotoğraf</span><button class="btn sm" data-z="-">−</button><button class="btn sm" data-z="1">Sığdır</button><button class="btn sm" data-z="+">+</button><button class="btn sm" data-z="x">Kapat</button></div>`;
    document.body.appendChild(d);
    const sc = d.querySelector('.ov-sc'), im = d.querySelector('img');
    const base = () => { const r = sc.getBoundingClientRect(); return Math.min(r.width, r.height * (im.naturalWidth || 4) / (im.naturalHeight || 3)); };   // "Ekrana Sığdır": whole photo on screen
    im.onload = () => { im.style.width = base() + 'px'; d.querySelector('#ovinfo').textContent = `Orijinal · ${im.naturalWidth}×${im.naturalHeight} piksel · ${b.size >= 1048576 ? (b.size / 1048576).toFixed(1) + ' MB' : Math.round(b.size / 1024) + ' KB'}`; };
    const setZ = (nz, cx, cy) => {   // keep the point under the finger / centre in place
      const r = sc.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx; cy = cy == null ? r.height / 2 : cy;
      const fx = (sc.scrollLeft + cx) / (im.offsetWidth || 1), fy = (sc.scrollTop + cy) / (im.offsetHeight || 1);
      z = Math.max(1, Math.min(8, nz)); im.style.width = z * base() + 'px';
      sc.scrollLeft = fx * im.offsetWidth - cx; sc.scrollTop = fy * im.offsetHeight - cy;
    };
    d.querySelector('.ov-bar').onclick = e => { const k = (e.target.closest('[data-z]') || {}).dataset; if (!k) return; if (k.z === 'x') { d.remove(); URL.revokeObjectURL(u); } else setZ(k.z === '+' ? z * 1.6 : k.z === '-' ? z / 1.6 : 1); };
    sc.ondblclick = e => { const r = sc.getBoundingClientRect(); setZ(z > 1.5 ? 1 : 3, e.clientX - r.left, e.clientY - r.top); };
    const P = new Map(); let d0 = 0, z0 = 1;   // two-finger pinch
    sc.addEventListener('pointerdown', e => { P.set(e.pointerId, e); if (P.size === 2) { const [a, c] = [...P.values()]; d0 = Math.hypot(a.clientX - c.clientX, a.clientY - c.clientY); z0 = z; } });
    sc.addEventListener('pointermove', e => { if (!P.has(e.pointerId)) return; P.set(e.pointerId, e); if (P.size === 2 && d0) { const [a, c] = [...P.values()], r = sc.getBoundingClientRect(); setZ(z0 * Math.hypot(a.clientX - c.clientX, a.clientY - c.clientY) / d0, (a.clientX + c.clientX) / 2 - r.left, (a.clientY + c.clientY) / 2 - r.top); } });
    const up = e => { P.delete(e.pointerId); if (P.size < 2) d0 = 0; };
    sc.addEventListener('pointerup', up); sc.addEventListener('pointercancel', up);
    sc.addEventListener('wheel', e => { if (!e.ctrlKey && Math.abs(e.deltaY) < 1) return; e.preventDefault(); const r = sc.getBoundingClientRect(); setZ(z * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  }
  const go = h => { location.hash = h; };
  const settingsOf = sv => ({ general: !!sv.project.general, minHeight: pn((sv.project.cargo && sv.project.cargo.height) ?? sv.project.minHeight) ?? 0, refLV: pn(sv.project.refLV), refMV: pn(sv.project.refMV), refHV: pn(sv.project.refHV) });
  const pinSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
  const gearSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  const userSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
  const mapsUrl = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;
  const backSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
  const camSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
  const bar = (title, back, extra) => `<div class="bar">${back ? `<button class="back" data-go="${back}" aria-label="Geri">${backSvg}</button>` : ''}<h1>${esc(title)}</h1>${extra || ''}</div>`;

  /* small copy of a photo for the obstacle list (kept as blob 'th:<photo id>'), so a long list does not decode every full photo */
  const THQ = [];   // thumbnails still to make, one at a time in the background
  const thumbLater = id => { if (THQ.includes(id)) return; THQ.push(id); if (THQ.length === 1) (async () => { while (THQ.length) { await thumbUrl(THQ[0]); THQ.shift(); await new Promise(r => setTimeout(r, 30)); } })(); };
  async function thumbUrl(id, lazy) {
    if (!id) return null;
    const k = 'th:' + id; if (urls.has(k)) return urls.get(k);
    let b = await DB.getBlob(k);
    if (!b && lazy) { thumbLater(id); return blobUrl(id); }   // first time: the full photo now, the small copy next time
    if (!b) {
      const full = (await DB.getBlob('md:' + id)) || await DB.getBlob(id); if (!full) return null;
      try {
        const bmp = await createImageBitmap(full, { resizeWidth: 320, resizeQuality: 'medium' });
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); if (bmp.close) bmp.close();
        b = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72)); if (b) await DB.putBlobAt(k, b);
      } catch (e) { b = null; }
      if (!b) return blobUrl(id);
    }
    const u = URL.createObjectURL(b); urls.set(k, u); return u;
  }
  // image -> 4:3 JPEG (centre crop), size from the photo quality setting
  async function to43(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
    const sw = bmp.width, sh = bmp.height, ar = 4 / 3;
    let cw = sw, ch = sw / ar; if (ch > sh) { ch = sh; cw = sh * ar; }
    const W = Math.min(PHOTO_W, Math.round(cw)), H = Math.round(W / ar);   // stored in good quality; screens and the PDF use smaller copies
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d').drawImage(bmp, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, W, H);
    if (bmp.close) bmp.close();
    const out = await new Promise(res => c.toBlob(res, 'image/jpeg', PHOTO_Q));
    c.width = c.height = 0; return out;
  }
  async function shrink(file, max) { // logos / drawings: keep aspect, PNG keeps transparency
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const png = /png|svg|webp/.test(file.type);
    return new Promise(res => c.toBlob(res, png ? 'image/png' : 'image/jpeg', 0.88));
  }

  // ---------- GPS: only while the camera is open; KM from the photo positions ----------
  const GPS = {
    watch: null, last: null, err: null, cb: null,
    on(cb) {   // start watching (camera opened)
      this.cb = cb || null; this.err = null;
      if (!navigator.geolocation) { this.err = 'yok'; this.cb && this.cb(); return; }
      if (this.watch == null) this.watch = navigator.geolocation.watchPosition(p => this.got(p), e => { this.err = e.code === 1 ? 'izin' : 'sinyal'; this.cb && this.cb(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    },
    off() {   // camera closed; keeps watching only while a photo still waits for its position
      this.cb = null;
      if (LATE.job) return;
      if (this.watch != null) navigator.geolocation.clearWatch(this.watch); this.watch = null;
    },
    got(p) {
      this.err = null;
      const fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
      this.last = fix;   // always the newest fix: the vehicle may be moving
      this.cb && this.cb();
      lateTick();
    },
    fresh(maxAge) { return this.last && Date.now() - this.last.t < (maxAge || 30000) ? this.last : null; },
    current() {   // one-off position (photo-less record, "update position")
      return new Promise(res => {
        if (!navigator.geolocation) return res(null);
        navigator.geolocation.getCurrentPosition(p => { this.got(p); res(this.last); }, () => res(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
      });
    },
  };


  /* A photo taken before the GPS has a fix is saved at once (no waiting on the camera screen). The GPS keeps
     listening in the background; the first usable fix (≤30 m) is written to that obstacle with its KM. */
  let CUR = null;   // the survey object the open screen is editing, so a late fix lands in it and is not overwritten
  const LATE = { job: null, onfix: null };
  async function placeLate(f) {
    const j = LATE.job; if (!j) return; LATE.job = null; clearTimeout(j.timer);
    const sv = CUR && CUR.id === j.svId ? CUR : await DB.getSurvey(j.svId);
    const r = sv && sv.records.find(x => x.id === j.recId);
    if (r && r.latDec == null && f) {
      r.latDec = f.lat; r.lonDec = f.lon; r.acc = f.acc; r.lat = Geo.dms(f.lat, true); r.lon = Geo.dms(f.lon, false);
      await DB.putSurvey(sv);
      if (LATE.onfix) LATE.onfix(r); else toast(`${r.no || ''} konumu belirlendi (±${Math.round(f.acc)} m).`);
    }
    if (!GPS.cb) GPS.off();
  }
  function lateTick() {
    const f = GPS.last;
    if (LATE.job && f && f.acc <= 30 && f.t >= LATE.job.since) placeLate(f);
  }
  function waitLate(sv, rec) {
    if (GPS.watch == null) GPS.on(null);   // the camera already stopped it
    LATE.job = { svId: sv.id, recId: rec.id, since: Date.now() - 1000,
      timer: setTimeout(() => { if (LATE.job && LATE.job.recId === rec.id) { LATE.job = null; if (!GPS.cb) GPS.off(); toast('Konum belirlenemedi; engel ekranındaki "Konumu Yeniden Belirle" ile tekrar deneyebilirsiniz.'); if (LATE.onfix) LATE.onfix(null); } }, 120000) };
  }

  /* new record from a photo (or none). Camera photos take the current GPS position; INFO images take the parent's. */
  async function createRecord(sv, o) {
    toast('Kaydediliyor…');
    const parent = o.parent || null, name = o.name || '';
    const rec = { id: DB.uid(), parentId: parent ? parent.id : null, flag: o.flag || '', obstacle: name, pendingImage: o.pending || null, t: Date.now(), fields: {}, heights: [], remarks: '', actions: '', highlight: null, actionAuto: true, overlays: [], ann: [] };
    const own = name && !Catalog.def(name) && !['Satellite View', 'Drone View'].includes(name);   // "Özel Engel Tanımı": H and W
    if (TD(name).heights || own) rec.heights = [{ label: LAY.heightLabels[0] || 'H', value: null }];
    if (TD(name).widths || own) rec.widths = [{ label: LAY.widthLabels[0] || 'W', value: null }];
    if (WIDTH_TYPES.includes(name)) rec.widths = [{ label: 'W', value: null }];
    if (o.file) { rec.photoId = await DB.putBlob(o.ready ? o.file : await to43(o.file)); rec.aspect = 4 / 3; }   // the screen copy is made later, when first needed
    const pos = o.pos || (o.useGps ? await GPS.current() : null);
    if (pos) {
      rec.latDec = pos.lat; rec.lonDec = pos.lon; rec.acc = pos.acc;   // KM is worked out at report time (routeKm)
    } else if (parent) { rec.latDec = parent.latDec; rec.lonDec = parent.lonDec; }
    if (rec.latDec != null) { rec.lat = Geo.dms(rec.latDec, true); rec.lon = Geo.dms(rec.lonDec, false); }
    if (name && PHRASES[name] && PHRASES[name].length === 1 && !/[%{]/.test(PHRASES[name][0]) && !/Overhead|Bridge|Culvert/.test(name)) rec.remarks = PHRASES[name][0];
    if (o.t) rec.t = o.t; if (o.source) rec.source = o.source;
    if (parent) sv.records.push(rec);
    else { sv.records.splice(insertAt(sv), 0, rec); if (sv.insertAfter) sv.insertAfter = rec.id; }   // the next one follows this one
    sv.selected = rec.id; SCROLLTO = rec.id; await DB.putSurvey(sv);
    if (o.late && rec.latDec == null) waitLate(sv, rec);
    if (o.go !== false) go(`#/r/${sv.id}/${rec.id}`);
    return rec;
  }
  /* where a new obstacle goes: right after the obstacle chosen in the list (after its INFO/BYPASS too), else at the end */
  let SCROLLTO = null;   // the obstacle the list should show next time it opens (just added)
  /* put records (with their INFO/BYPASS) right after obstacle t and its sub-records; t null = at the start */
  function moveAfter(sv, moving, t) {
    const ids = new Set(moving.map(r => r.id)), all = sv.records.filter(r => ids.has(r.id) || (r.parentId && ids.has(r.parentId)));
    sv.records = sv.records.filter(r => !all.includes(r));
    let i = -1; if (t) { i = sv.records.indexOf(t); sv.records.forEach((r, j) => { if (r.parentId === t.id && j > i) i = j; }); }
    sv.records.splice(i + 1, 0, ...all);
  }
  function askPlace(sv, title, run) {
    const mains = orderedRecords(sv).filter(r => !r.parentId);
    sheet(title, [{ label: 'Listenin Başına', run: () => run(null) }, ...mains.map(t => ({ label: `${t.no} · ${OL(t.obstacle) || 'Tip seçilmedi'}${t.fields && t.fields.type ? ' · ' + t.fields.type : ''} sonrasına`, run: () => run(t) })),
      ...(mains.length ? [{ label: 'Listenin Sonuna', cls: 'pri', run: () => run(mains[mains.length - 1]) }] : [])]);
  }
  let KEEPVIS = null;    // an obstacle that must stay on screen after the list is drawn again (moved up/down)
  function insertAt(sv) {
    let s = sv.insertAfter && sv.records.find(r => r.id === sv.insertAfter);
    if (s && s.parentId) s = sv.records.find(r => r.id === s.parentId);
    if (!s || s.archived) { sv.insertAfter = null; return sv.records.length; }
    let i = sv.records.indexOf(s);
    sv.records.forEach((r, j) => { if (r.parentId === s.id && j > i) i = j; });
    return i + 1;
  }
  /* several photos at once (gallery / folder): each becomes an empty obstacle, in capture order, with the position
     read from the photo; details are filled in later with "Ayrıntıları Göster" */
  async function addPhotos(sv, files) {
    files = [...files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|heic)$/i.test(f.name));
    if (!files.length) return toast('Fotoğraf seçilmedi.');
    const items = [];
    for (const f of files) { const x = await exifOf(f); items.push({ f, x, t: x.t || f.lastModified || 0 }); }
    items.sort((a, b) => a.t - b.t || a.f.name.localeCompare(b.f.name, 'tr', { numeric: true }));
    const bp = sv.bypassParent && sv.records.find(r => r.id === sv.bypassParent && !r.archived);
    const tt = document.createElement('div'); tt.className = 'toast'; tt.style.bottom = '50%'; document.body.appendChild(tt);
    let rec = null, nopos = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; tt.textContent = `Fotoğraflar ekleniyor… ${i + 1} / ${items.length}`;
      if (it.x.lat == null) nopos += 1;
      rec = await createRecord(sv, { file: it.f, pos: it.x.lat != null ? { lat: it.x.lat, lon: it.x.lon } : null, parent: bp || null, flag: bp ? 'BYPASS' : '', go: false, t: it.x.t || null, source: it.f.name });
    }
    tt.remove(); document.querySelectorAll('.toast').forEach(t => t.remove());
    if (items.length === 1) return go(`#/r/${sv.id}/${rec.id}`);
    toast(`${items.length} engel kaydı oluşturuldu${nopos ? ` (${nopos} tanesinde konum yok)` : ''}. Düzenlemek için "Detay göster".`);
    if (location.hash.startsWith(`#/s/${sv.id}`)) V.survey(sv.id); else go(`#/s/${sv.id}`);
  }

  /* small bottom sheet with choices; gallery options are file inputs so the picker opens from the tap itself */
  function sheet(title, items) {
    document.querySelectorAll('.sheet').forEach(x => x.remove());
    const d = document.createElement('div'); d.className = 'sheet';
    d.innerHTML = `<div class="sheet-bg" data-x="1"></div><div class="sheet-box" role="dialog" aria-label="${esc(title)}"><b>${esc(title)}</b>
      ${items.map((it, i) => it.file ? `<label class="btn" style="cursor:pointer">${it.icon || ''}${esc(it.label)}<input class="hid" type="file" accept="${it.accept || 'image/*'}" data-i="${i}" ${it.multi ? 'multiple' : ''} ${it.dir ? 'webkitdirectory' : ''}></label>`
        : `<button class="btn ${it.cls || ''}" data-i="${i}">${it.icon || ''}${esc(it.label)}</button>`).join('')}
      <button class="btn dash" data-x="1">İptal</button></div>`;
    document.body.appendChild(d);
    const close = () => d.remove();
    d.addEventListener('click', e => { if (e.target.closest('[data-x]')) return close(); const b = e.target.closest('button[data-i]'); if (b) { close(); items[b.dataset.i].run(); } });
    d.querySelectorAll('input[data-i]').forEach(inp => inp.onchange = () => { const fs = [...inp.files], it = items[inp.dataset.i]; close(); if (fs.length) it.run(it.multi ? fs : fs[0]); });
  }

  // ---------- photos from a folder -> survey (EXIF time + GPS) ----------
  let IMPORT = null;   // photos chosen on the import screen, waiting for the survey form to be saved
  async function exifOf(file) {   // minimal JPEG EXIF reader: capture time and GPS position
    try {
      const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) !== 0xFFD8) return {};
      let o = 2;
      while (o + 10 < v.byteLength) {
        const m = v.getUint16(o), len = v.getUint16(o + 2);
        if ((m & 0xFF00) !== 0xFF00) break;
        if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiff(v, o + 10);
        o += 2 + len;
      }
    } catch (e) { /* not readable: treated as a photo without EXIF */ }
    return {};
  }
  function tiff(v, t) {
    const le = v.getUint16(t) === 0x4949, u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
    const ifd = p => { const n = u16(p), out = {}; for (let i = 0; i < n; i++) { const e = p + 2 + i * 12; out[u16(e)] = { count: u32(e + 4), at: e + 8 }; } return out; };
    const str = e => { const p = e.count > 4 ? t + u32(e.at) : e.at; let x = ''; for (let i = 0; i < e.count - 1; i++) x += String.fromCharCode(v.getUint8(p + i)); return x; };
    const rats = e => { const p = t + u32(e.at), a = []; for (let i = 0; i < e.count; i++) a.push(u32(p + i * 8) / u32(p + i * 8 + 4)); return a; };
    const res = {}, i0 = ifd(t + u32(t + 4));
    if (i0[0x8769]) { const ex = ifd(t + u32(i0[0x8769].at)), d = ex[0x9003] || ex[0x9004]; if (d) res.date = str(d); }
    if (!res.date && i0[0x0132]) res.date = str(i0[0x0132]);
    if (i0[0x8825]) {
      const g = ifd(t + u32(i0[0x8825].at));
      if (g[2] && g[4]) {
        const la = rats(g[2]), lo = rats(g[4]), dms = a => a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600;
        let lat = dms(la), lon = dms(lo);
        if (g[1] && v.getUint8(g[1].at) === 83) lat = -lat;   // 'S'
        if (g[3] && v.getUint8(g[3].at) === 87) lon = -lon;   // 'W'
        if (isFinite(lat) && isFinite(lon) && (lat || lon)) { res.lat = lat; res.lon = lon; }
      }
    }
    const m = res.date && res.date.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
    if (m) res.t = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    return res;
  }
  /* the chosen photos are made ready (4:3, 1400 px JPEG) in the background while the survey form is filled in;
     a bar at the bottom shows how far it got */
  function prepBar() {
    const P = IMPORT && IMPORT.prep; let el = document.getElementById('prepbar');
    if (!P) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'prepbar'; document.body.appendChild(el); }
    const done = P.done >= P.total;
    el.innerHTML = `<span>${done ? `${P.total} fotoğraf hazır` : `Fotoğraflar arka planda hazırlanıyor… ${P.done} / ${P.total}`}</span><i><b style="width:${P.total ? Math.round(P.done / P.total * 100) : 0}%"></b></i>`;
    if (done) setTimeout(() => { if (el.isConnected && IMPORT && IMPORT.prep === P) el.remove(); }, 2500);
  }
  function startPrep(items) {
    const old = IMPORT && IMPORT.prep; if (old) { old.stop = true; for (const it of old.items) if (it.blobId && !it.used) DB.delBlob(it.blobId); }
    const P = { items, done: 0, total: items.length, stop: false };
    P.promise = (async () => {
      for (const it of items) {
        if (P.stop) return;
        try { it.blobId = await DB.putBlob(await to43(it.file)); } catch (e) { it.blobId = null; it.bad = true; }
        P.done++; prepBar();
        await new Promise(r => setTimeout(r, 0));   // let the form stay responsive
      }
    })();
    return P;
  }
  function dropImport() {
    const P = IMPORT && IMPORT.prep; IMPORT = null;
    if (P) { P.stop = true; P.promise.then(() => { for (const it of P.items) if (it.blobId && !it.used) DB.delBlob(it.blobId); }); }
    const pb = document.getElementById('prepbar'); if (pb) pb.remove();
  }
  async function importInto(sv, items) {   // one main obstacle per photo, in capture order; KM like in the field
    const ov = document.createElement('div'); ov.className = 'toast'; ov.style.bottom = '50%'; document.body.appendChild(ov);
    const P = IMPORT && IMPORT.prep;
    if (P && P.done < P.total) {   // the rest of the photos first; the bar shows the count
      const iv = setInterval(() => { ov.textContent = `Fotoğraflar işleniyor… ${P.done} / ${P.total}`; }, 250);
      ov.textContent = `Fotoğraflar hazırlanıyor… ${P.done} / ${P.total}`; await P.promise; clearInterval(iv);
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i]; ov.textContent = `Fotoğraflar etüde aktarılıyor… ${i + 1} / ${items.length}`;
      const rec = { id: DB.uid(), parentId: null, flag: '', obstacle: '', t: it.t || Date.now(), fields: {}, heights: [], remarks: '', actions: '', highlight: null, actionAuto: true, overlays: [], ann: [], source: it.file.name };
      try { rec.photoId = it.blobId || (it.bad ? null : await DB.putBlob(await to43(it.file))); if (!rec.photoId) throw 0; it.used = true; rec.aspect = 4 / 3; } catch (e) { rec.pendingImage = 'sat'; }
      if (it.lat != null) {
        rec.latDec = it.lat; rec.lonDec = it.lon; rec.lat = Geo.dms(it.lat, true); rec.lon = Geo.dms(it.lon, false);
      }
      sv.records.push(rec);
      if (i % 10 === 9) await DB.putSurvey(sv);
    }
    sv.status = 'done'; sv.imported = { at: Date.now(), count: items.length };
    await DB.putSurvey(sv); ov.remove(); const pb = document.getElementById('prepbar'); if (pb) pb.remove();
    toast(`${items.length} fotoğraf aktarıldı. Engel tiplerini atayın; sıralamayı düzeltmek için kaydı basılı tutup sürükleyin.`);
  }
  const importerView = async () => {
    const android = /Android/i.test(navigator.userAgent);
    let items = IMPORT ? IMPORT.items : [];
    const draw = () => {
      const withPos = items.filter(x => x.lat != null).length, noT = items.filter(x => !x.exifT).length;
      const tf = t => new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      $app.innerHTML = `${bar('Fotoğraf Arşivinden Etüt Oluştur', '#/etutler')}
      <div class="split even">
        <div class="pane">
          <div class="card"><b>Etüt Fotoğrafları</b>
            <span class="hint">Etüde ait fotoğrafları seçin. Her fotoğraf bir engel kaydına dönüştürülür ve çekim zamanına göre numaralandırılır. Konum verisi içeren fotoğraflardan koordinat ve KM bilgisi, etüdde kayıt alınmış gibi hesaplanır.</span>
            <label class="btn red" style="min-height:80px;font-size:18px;cursor:pointer">${imgSvg} Fotoğrafları Seç<input class="hid" type="file" accept="image/jpeg,image/*" multiple id="ifiles"></label>
            ${android ? '<span class="hint">Galeride ilgili klasörü açıp "Tümünü seç" ile fotoğrafların tamamını seçebilirsiniz.</span>' : `<label class="btn" style="cursor:pointer">Klasör seç<input class="hid" type="file" webkitdirectory multiple id="idir"></label>`}</div>
          <div class="note w">Engel tipi, ölçüler, açıklamalar ve INFO/BYPASS ilişkileri fotoğraflardan alınamaz; bu bilgiler engel kayıt ekranında tamamlanır. WhatsApp üzerinden iletilen fotoğraflarda konum verisi silinir; orijinal dosyaları kullanın.</div>
        </div>
        <div class="pane">
          ${items.length ? `<div class="card"><b>${items.length} fotoğraf</b>
              <div class="stat4" style="color:var(--ink);grid-template-columns:1fr 1fr"><div><b>${withPos}</b><span style="color:var(--mut)">Konum bilgisi olan fotoğraf</span></div><div><b>${items.length}</b><span style="color:var(--mut)">Toplam fotoğraf</span></div></div>
              ${items[0].t ? `<span class="hint">${tf(items[0].t)} → ${tf(items[items.length - 1].t)}</span>` : ''}
              ${noT ? `<span class="note w">${noT} fotoğrafta çekim zamanı bulunmuyor; bu fotoğraflar dosya tarihine göre sıralandı.</span>` : ''}
              <div style="max-height:260px;overflow:auto;font-size:13px;border:1px solid var(--line);border-radius:10px">${items.map((x, i) => `<div class="row" style="padding:6px 10px;border-bottom:1px solid var(--line);gap:8px"><b style="width:34px">${i + 1}</b><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.file.name)}</span><span class="hint">${x.t ? tf(x.t) : ''}</span>${x.lat != null ? '<span class="tag ok">konum</span>' : '<span class="tag warn">Konum Yok</span>'}</div>`).join('')}</div>
            </div>
            <button class="btn pri" id="inext" style="min-height:64px;font-size:17px">Devam: etüt bilgilerini gir</button><span class="hint">Fotoğraflar sen etüt bilgilerini girerken arka planda hazırlanır; ilerleme en altta görünür.</span>`
          : '<div class="empty">Henüz fotoğraf seçilmedi.</div>'}
        </div>
      </div>`;
      const take = async fl => {
        const fs = [...fl].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|heic)$/i.test(f.name));
        if (!fs.length) return toast('Fotoğraf bulunamadı.');
        document.querySelectorAll('.toast').forEach(t => t.remove());
        const ov = document.createElement('div'); ov.className = 'toast'; ov.style.bottom = '50%'; document.body.appendChild(ov);
        const out = [];
        for (let i = 0; i < fs.length; i++) {
          const f = fs[i]; if (i % 5 === 0 || i === fs.length - 1) { ov.textContent = `Fotoğraf verileri okunuyor… ${i + 1} / ${fs.length}`; await new Promise(r => setTimeout(r, 0)); }
          const x = await exifOf(f); out.push({ file: f, lat: x.lat, lon: x.lon, exifT: x.t || null, t: x.t || f.lastModified || null });
        }
        ov.remove();
        out.sort((a, b) => (a.t || 0) - (b.t || 0) || a.file.name.localeCompare(b.file.name, 'tr', { numeric: true }));
        const prep = startPrep(out);   // start making them ready now; the form can be filled meanwhile
        items = out; IMPORT = { items, prep }; draw(); prepBar();
      };
      document.getElementById('ifiles').onchange = e => take(e.target.files);
      const d = document.getElementById('idir'); if (d) d.onchange = e => take(e.target.files);
      const n = document.getElementById('inext'); if (n) n.onclick = () => { IMPORT.next = true; go('#/new'); };
    };
    draw();
  };

  /* ---------- backup dialog: pick the surveys and the place, then write them (backup.js) ---------- */
  const bkWhere = st => st.kind === 'saf' ? st.label.replace('Klasör · ', '') : st.kind === 'android' ? 'Belgeler/Etütler (tablet)' : st.label.replace('Klasör · ', '');
  async function backupDialog(pre) {
    document.querySelectorAll('.sheet').forEach(x => x.remove());
    if (!Backup.supported()) return toast('Bu tarayıcı klasör tabanlı yedeklemeyi desteklemiyor (Microsoft Edge veya Google Chrome kullanın).');
    const all = (await DB.listSurveys()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const info = {};
    for (const sv of all) { const { recs, at } = await Backup.recordStatus(sv), v = Object.values(recs); info[sv.id] = { k: v.length && v.every(x => x === 'ok') ? 'ok' : 'pending', at }; }
    const chosen = new Set(pre || all.filter(sv => info[sv.id].k !== 'ok').map(sv => sv.id));
    const d = document.createElement('div'); d.className = 'sheet';
    const tf = t => new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const draw = () => {
      const st = Backup.status();
      d.innerHTML = `<div class="sheet-bg" data-x="1"></div><div class="sheet-box" style="width:min(560px,calc(100vw - 32px));max-height:calc(100vh - 40px)">
        <b>Veri Yedekleme</b>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><span class="hint" style="flex:1;min-width:0">Yedekleme Konumu: <b style="font-size:14px">${esc(st.has ? bkWhere(st) : 'tanımlanmadı')}</b></span>
          ${st.canPick ? `<button class="btn sm" data-b="pick" style="min-height:40px;font-size:14px">${st.has && st.kind !== 'android' ? 'Konumu Değiştir' : 'Konum Seç'}</button>` : ''}${st.kind === 'saf' ? '<button class="btn sm" data-b="def" style="min-height:40px;font-size:14px">Belgeler/Etütler</button>' : ''}</div>
        <div class="row" style="justify-content:space-between"><span class="hint">${chosen.size} etüt seçildi</span><button class="btn sm" data-b="all" style="min-height:36px;font-size:14px">${chosen.size === all.length ? 'Seçimi Temizle' : 'Tümünü Seç'}</button></div>
        <div style="overflow:auto;border:1px solid var(--line);border-radius:10px;max-height:46vh">${all.map(sv => `<label class="row" style="padding:10px 12px;border-bottom:1px solid var(--line);gap:10px;cursor:pointer"><input type="checkbox" data-sv="${sv.id}" ${chosen.has(sv.id) ? 'checked' : ''} style="width:22px;height:22px">
          <span style="flex:1;min-width:0"><b style="font-size:15px;margin:0">${esc(sv.project.start.name)} – ${esc(sv.project.end.name)}</b><br><span class="hint">${sv.records.length} kayıt${info[sv.id].at ? ' · son yedekleme ' + tf(info[sv.id].at) : ' · hiç yedeklenmedi'}</span></span>
          <span class="bkic" title="${info[sv.id].k === 'ok' ? 'Yedeklendi' : 'Yedeklenmemiş değişiklik var'}">${BKICON[info[sv.id].k]}</span></label>`).join('') || '<div class="empty">Kayıtlı etüt bulunmuyor.</div>'}</div>
        ${err ? `<div class="note w" style="color:var(--badtx);background:var(--badbg);border-color:var(--badtx)"><b style="font-size:14px">Yedekleme tamamlanamadı</b><br>${esc(err)}</div>` : ''}
        <div class="hint" id="bkprog" style="min-height:18px"></div>
        <button class="btn pri" data-b="go" ${chosen.size && st.has ? '' : 'disabled'}>Yedekle</button>
        <button class="btn dash" data-x="1">Kapat</button></div>`;
    };
    let err = '';
    draw(); document.body.appendChild(d);
    let busy = false;
    d.addEventListener('change', e => { const c = e.target.closest('[data-sv]'); if (!c) return; c.checked ? chosen.add(c.dataset.sv) : chosen.delete(c.dataset.sv); draw(); });
    d.addEventListener('click', async e => {
      if (busy) return;
      if (e.target.closest('[data-x]')) return d.remove();
      const b = e.target.closest('[data-b]'); if (!b) return;
      const k = b.dataset.b;
      try {
        if (k === 'all') { if (chosen.size === all.length) chosen.clear(); else all.forEach(x => chosen.add(x.id)); return draw(); }
        if (k === 'pick') { err = ''; await Backup.chooseFolder(); return draw(); }
        if (k === 'def') { await Backup.useDefault(); return draw(); }
        if (k === 'go') {
          err = ''; busy = true; b.disabled = true; b.textContent = 'Yedekleniyor…';
          const pr = d.querySelector('#bkprog');
          const n = await Backup.backupSurveys([...chosen], txt => { pr.textContent = txt; });
          busy = false; d.remove(); toast(`${n} etüt yedeklendi → ${bkWhere(Backup.status())}`);
          if (location.hash.startsWith('#/s/')) V.survey(location.hash.split('/')[2].split('?')[0]); else if (location.hash === '#/etutler') V.home(); else if (!location.hash || location.hash === '#/') V.start();
        }
      } catch (er) {
        busy = false;
        if (er && er.name === 'AbortError') return draw();   // folder dialog closed
        console.error('backup', er);
        const m = (er && (er.message || er.name)) || 'Bilinmeyen hata';
        err = /izin|permission|NotAllowed|denied/i.test(m + (er && er.name))
          ? `${m} — Klasör erişim izni yenilenmelidir: "Konumu Değiştir" ile yedekleme klasörünü yeniden seçip tekrar deneyin.`
          : m;
        draw();
      }
    });
  }

  // ---------- views ----------
  const V = {};
  const imgSvg = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/></svg>';
  const cargoOf = p => p.cargo || { height: p.minHeight };
  /* lowest clear height and width met so far on the route the load takes (bypassed obstacles left out, their bypass
     counted); each line opens its obstacle */
  const minHBox = sv => {
    const cg = sv.project.general ? {} : cargoOf(sv.project);
    const line = (key, t, limit, word) => {
      const c = criticalDim(sv, key);
      if (!c || c.value == null) return `<div class="mrow"><b>${t}</b><span class="hint">${c && c.skipped ? 'yalnızca bypass edilen engellerde' : 'henüz girilmedi'}</span></div>`;
      const r = c.rec, low = limit && c.value < limit;
      return `<button class="mrow ${low ? 'low' : ''}" data-go="#/r/${sv.id}/${r.id}" title="Engeli aç"><b>${t}</b><span class="v">${fmt(c.value)} m</span>${low ? `<span class="tag bad">${word}</span>` : ''}
        <span class="hint">Engel ${esc(r.no)}${r.flag === 'BYPASS' ? ' (bypass)' : r.flag === 'INFO' ? ' (info)' : ''} · ${esc(c.label)} · ${esc(OL(r.obstacle) || 'Tip seçilmedi')}${c.skipped ? ` · ${c.skipped} bypass edilen hariç` : ''}</span></button>`;
    };
    return `<div class="cargo minh">${line('heights', 'Kritik Min. Yükseklik', Number(cg.height) || null, 'Taşıma yüksekliğinin altında')}${line('widths', 'Kritik Min. Genişlik', Number(cg.width) || null, 'Taşıma genişliğinin altında')}</div>`;
  };
  const cargoBox = p => {
    if (p.general) return `<div class="cargo"><b>Yük ve Taşıma Bilgileri</b><span style="font-size:15px;font-weight:700;color:var(--navy)">Genel Güzergah Etüdü</span><span class="hint">Belirli bir taşıma konfigürasyonuna bağlı değil</span></div>`;
    const c = cargoOf(p), m = v => v == null || v === '' ? '–' : fmt(v) + ' m';
    return `<div class="cargo"><b>Taşıma Bilgileri</b><div class="cg"><span>Uzunluk: <b>${m(c.length)}</b></span><span>Genişlik: <b>${m(c.width)}</b></span>
      <span>Yükseklik: <b>${m(c.height)}</b></span><span>Ağırlık: <b>${c.weight == null || c.weight === '' ? '–' : fmt(c.weight) + ' t'}</b></span></div></div>`;
  };

  /* survey identity: region, project code/name, surveyors, company — filled in the form, used by the home filters */
  const REGIONS = ['Afrika', 'Orta Asya', 'Orta Doğu', 'Avrupa'];
  const pkey = p => [p.projectCode, p.projectName].filter(Boolean).join(' – ');
  const surveyorsOf = p => (p.surveyors && p.surveyors.length ? p.surveyors : p.preparedBy || []).filter(Boolean);
  async function dataLists() {
    const all = await DB.listSurveys(), known = (await DB.getSetting('projects')) || [];   // projects: [{code, name}] (list from the team, later)
    const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, 'tr'));
    const codes = uniq(known.map(x => x.code).concat(all.map(s => s.project.projectCode))), names = uniq(known.map(x => x.name).concat(all.map(s => s.project.projectName)));
    const o = a => a.map(v => `<option value="${esc(v)}">`).join('');
    return `<datalist id="dlPcode">${o(codes)}</datalist><datalist id="dlPname">${o(names)}</datalist><datalist id="dlClient">${o(uniq(all.map(s => s.project.client)))}</datalist>`;
  }
  let SHOWF = false;   // filters on the home screen: shown only when asked for
  let FILT = (() => { try { return JSON.parse(localStorage.getItem('rs-filter')) || {}; } catch (e) { return {}; } })();
  const saveFilt = () => { try { localStorage.setItem('rs-filter', JSON.stringify(FILT)); } catch (e) {} };

  const pdfBadge = (b, name) => `<span style="display:flex;flex-direction:column;align-items:center;gap:2px;font-size:12px;color:var(--ink)"><svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true"><path d="M3 1h14l6 6v22H3z" fill="#fff" stroke="#B4232A" stroke-width="2"/><text x="13" y="22" text-anchor="middle" font-size="7" font-weight="700" fill="#B4232A" font-family="Arial">PDF</text></svg>${esc(name || 'Taşıma Çizimi (PDF)')} · ${Math.max(1, Math.round((b.size || 0) / 1024))} KB</span>`;
  // standard conclusion texts (same as report.js), used to start a custom text
  const CONCL = {
    bridge: {
      done_ok: 'Static analysis of all the bridges on the transportation route has been performed and based on results of static analysis, all the bridges are having suitable bearing capacity for current axle loads and there is no need for any additional action regarding the bridges.',
      required: 'Static analysis of the bridges on the transportation route must be performed before the transportation and the results must be submitted to the related authorities for the road permit.',
    },
    road: { paved_ok: 'The road condition on this route is suitable for current transportation. The whole road is paved with asphalt and there is no critical narrow point.' },
  };
  /* ---------- start screen (after sign-in), profile, preferences ---------- */
  const APP_VER = '2.0 (w71)';
  const ico = (d, sz = 22, sw = 2) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8M8 16h5"/>',
    plus: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 12v6M9 15h6"/>',
    open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 7v10a2 2 0 0 0 2 2h12.5a2 2 0 0 0 1.9-1.4L22 11H7.5a2 2 0 0 0-1.9 1.4L3 19"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    route: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H16a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h7.5"/>',
    play: '<path d="M8 5l11 7-11 7z"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L20 3M16 7l3 3M14 9l2 2"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    device: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M11 18h2"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l5-5-5-5M15 12H3"/>',
    admin: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z"/><path d="M12 12v5M9.5 14.5L12 12l2.5 2.5"/>',
  };
  const PREF = (() => { try { return Object.assign({ orient: 'ask', zoom: 1 }, JSON.parse(localStorage.getItem('rs-prefs') || '{}')); } catch (e) { return { orient: 'ask', zoom: 1 }; } })();
  const savePref = () => { try { localStorage.setItem('rs-prefs', JSON.stringify(PREF)); } catch (e) {} };
  const applyZoom = () => { document.documentElement.style.zoom = PREF.zoom && PREF.zoom !== 1 ? PREF.zoom : ''; };
  applyZoom();
  const initials = n => (String(n || '').trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(x => x[0].toLocaleUpperCase('tr')).join('') || '?');
  const newSurveySheet = () => sheet('Etüt Oluştur', [
    { label: 'Etüdü Başlat', cls: 'pri', run: () => go('#/new') },
    { label: 'Mevcut Fotoğraf Arşivinden Etüt Oluştur', icon: imgSvg, run: () => go('#/import') },
  ]);
  const openEtutSheet = () => sheet('Etüt Dosyası Aç', [
    { label: 'Etüt Paketini İçe Aktar (.zip)', file: true, accept: FIELD ? '.zip,application/zip,application/x-zip-compressed,application/octet-stream' : '.zip,application/zip', run: f => openEtut(() => Transfer.readZip(f)) },
    ...(FIELD ? [] : [{ label: 'Etüt Klasörünü İçe Aktar', file: true, dir: true, multi: true, accept: '*/*', run: fs => openEtut(async () => Transfer.folderSource(fs)) }]),
    ...(Backup.supported() ? [{ label: 'Etüt Dosyasını Yedekten Geri Yükle', run: async () => { try { const L = await Backup.restoreList(); if (!L.length) return toast('Yedekleme konumunda kayıtlı etüt bulunamadı.'); sheet('Yedekten geri yükle', L.map(x => ({ label: x.name, run: () => openEtut(x.source) }))); } catch (e) { toast(e.message || 'Yedekleme verisi okunamadı.'); } } }] : []),
  ]);

  /* start screen: profile top-left, settings top-right, logo + GOSURVEY in the middle, three big actions */
  V.start = async () => {
    const u = Auth.user() || {}, all = (await DB.listSurveys()).sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    const act = all.filter(x => x.status === 'active'), last = act[0] || all[0];
    const tile = (id, icon, t, sub) => `<button class="ltile" id="${id}"><span class="lic">${ico(IC[icon], 44, 1.7)}</span><b>${t}</b>${sub ? `<span>${sub}</span>` : ''}</button>`;
    $app.innerHTML = `<div class="launch">
      <div class="ltop"><button class="lchip" data-go="#/profile" aria-label="Profil"><span class="lav">${esc(initials(u.name || u.email))}</span><span class="lname"><b>Profil</b><small>${esc(u.name || u.email || '')}</small></span></button>
        <button class="lchip" data-go="#/settings" aria-label="Ayarlar">${ico(IC.gear, 24)}<span class="lname"><b>Ayarlar</b></span></button></div>
      <div class="lmid"><div class="brand"><img class="bmark" src="assets/gosurvey-mark.svg" alt=""><div class="btext"><h1 class="bword"><span>Go</span>Survey</h1><p class="btag"><i></i>Güzergah Etüdü · Route Survey</p></div></div></div>
      <div class="ltiles">${tile('lmine', 'folder', 'Etütlerim')}${tile('lnew', 'plus', 'Etüt Oluştur')}${tile('lopen', 'open', 'Dosya Aç')}</div>
      <div class="lfoot"><span id="lbk"></span><span>GoSurvey ${APP_VER}${Auth.isAdmin() ? ' · Yönetici' : ''}</span></div></div>`;
    document.getElementById('lmine').onclick = () => go('#/etutler');
    document.getElementById('lnew').onclick = newSurveySheet;
    document.getElementById('lopen').onclick = openEtutSheet;
    const st = Backup.status(), lb = document.getElementById('lbk');
    if (st.supported) { lb.innerHTML = `<button class="lbkb">${ico(IC.cloud, 16)} Veri Yedekleme${st.last ? ' · Son Yedekleme Tarihi ' + new Date(st.last).toLocaleDateString('tr-TR') : ''}</button>`; lb.firstChild.onclick = () => backupDialog(); }
  };

  /* profile: name, password, authenticator, this device and my devices, admin, sign out */
  V.profile = async () => {
    const u = Auth.user() || {}, dev = Auth.thisDevice();
    const row = (icon, t, sub, btn) => `<div class="prow"><span class="pic">${ico(IC[icon], 22)}</span><span class="ptx"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span>${btn || ''}</div>`;
    $app.innerHTML = `${bar('Kullanıcı Profili', '#/')}
      <div class="full" style="max-width:820px;margin:0 auto;width:100%;gap:14px">
        <div class="card phead"><span class="lav big">${esc(initials(u.name || u.email))}</span><span style="flex:1;min-width:0"><b style="font-size:20px">${esc(u.name || 'İsim Girilmedi')}</b><br><span class="hint">${esc(u.email || '')}</span></span><span class="tag ${u.role === 'admin' ? 'ok' : ''}">${u.role === 'admin' ? 'Yönetici' : 'Kullanıcı'}</span></div>
        <div class="card" style="gap:12px"><div class="sec" style="margin:0">Hesap Bilgileri</div>
          <label class="f">İsim Soyisim<div class="row" style="gap:8px"><input id="pname" value="${esc(u.name || '')}" placeholder="Ad Soyad" style="flex:1"><button class="btn pri sm" id="pnsave">Kaydet</button></div></label>
          ${row('key', 'Şifre', 'Hesabının şifresini değiştir', '<button class="btn sm" id="ppw">Şifreyi Güncelle</button>')}
        </div>
        <div class="card" style="gap:12px"><div class="sec" style="margin:0">Bu Cihaz</div>
          <label class="f">Cihaz İsmi<div class="row" style="gap:8px"><input id="pdev" value="${esc(dev.label || '')}" placeholder="${esc(dev.platform)}" style="flex:1"><button class="btn sm" id="pdsave">Kaydet</button></div></label>
          <span class="hint">${esc(dev.platform)} · Onaylı${u.okAt ? ' · Son Doğrulama ' + new Date(u.okAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</span>
          <div class="sec" style="margin:6px 0 0">Yetkili Cihazlarım</div><div id="pdevs" class="hint">Yükleniyor…</div></div>
        ${u.role === 'admin' ? `<div class="card">${row('admin', 'Sistem Yönetimi', 'Kullanıcı hesapları, Cihaz Yetkilendirmeleri ve Erişim Kayıtları', '<button class="btn pri sm" data-go="#/admin">Yönetim Paneli</button>')}</div>` : ''}
        <div class="card">${row('logout', 'Oturumu Kapat', 'Bu cihazdaki oturumunuz sonlandırılır; etüt verileriniz cihazda korunur.', '<button class="btn sm" id="pout" style="color:var(--badtx)">Çıkış yap</button>')}</div>
        <div class="hint" style="text-align:center">GoSurvey ${APP_VER}</div></div>`;
    document.getElementById('ppw').onclick = () => Auth.changePassword();
    document.getElementById('pout').onclick = e => { const b = e.target; if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Emin misin?'; return; } Auth.signOut(); };
    document.getElementById('pnsave').onclick = async e => { const b = e.target; b.disabled = true; try { await Auth.setName(document.getElementById('pname').value); toast('İsim Soyisim güncellendi.'); V.profile(); } catch (er) { b.disabled = false; toast(er.message || 'Kaydedilemedi (sunucu bağlantısı gerekli).'); } };
    document.getElementById('pdsave').onclick = () => { Auth.setDeviceLabel(document.getElementById('pdev').value); toast('Cihaz tanımı güncellendi; bir sonraki doğrulamada yönetim paneline iletilecek.'); };
    try { const m = await Auth.me(); if (m.display && m.display !== u.name) { document.getElementById('pname').value = m.display; } } catch (e) { /* offline */ }
    try {
      const L = await Auth.myDevices(), el = document.getElementById('pdevs'); if (!el) return;
      const tf = t => t ? new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
      el.innerHTML = L.length ? L.map(d => `<div class="prow" style="padding:8px 0"><span class="pic">${ico(IC.device, 20)}</span><span class="ptx"><b>${esc(d.label || d.platform || 'Cihaz')}${d.id === dev.id ? ' · bu cihaz' : ''}</b><small>${esc(d.platform || '')} · Son Görülme ${tf(d.last_seen)}</small></span><span class="tag ${d.approved ? 'ok' : 'warn'}">${d.approved ? 'Onaylanmış' : 'Onay bekliyor'}</span></div>`).join('') : 'Kayıtlı cihaz bulunmuyor.';
    } catch (e) { const el = document.getElementById('pdevs'); if (el) el.textContent = 'Cihaz listesini görüntülemek için sunucu bağlantısı gereklidir.'; }
  };

  V.home = async () => {
    const every = (await DB.listSurveys()).sort((a, b) => b.createdAt - a.createdAt);
    const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, 'tr'));
    const opts = { proj: uniq(every.map(s => pkey(s.project))), who: uniq(every.flatMap(s => surveyorsOf(s.project))), firm: uniq(every.map(s => s.project.client)) };
    for (const k of ['proj', 'who', 'firm']) if (FILT[k] && !opts[k].includes(FILT[k])) delete FILT[k];
    const list = every.filter(s => (!FILT.region || s.project.region === FILT.region) && (!FILT.proj || pkey(s.project) === FILT.proj)
      && (!FILT.who || surveyorsOf(s.project).includes(FILT.who)) && (!FILT.firm || s.project.client === FILT.firm));
    const sel = (k, label) => `<label class="f" style="min-width:180px;flex:1"><span>${label}</span><select data-filt="${k}"><option value="">Tümü</option>${opts[k].map(v => `<option ${FILT[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
    const nf = ['region', 'proj', 'who', 'firm'].filter(k => FILT[k]).length;
    const fOpen = SHOWF || nf > 0;
    const filters = every.length && fOpen ? `<div class="card filt" style="gap:10px"><div class="row" style="flex-wrap:wrap;gap:8px;align-items:center"><b style="font-size:14px;color:var(--navy);margin-right:4px">Bölge</b>
        <button class="chip ${!FILT.region ? 'on' : ''}" data-freg="">Tümü</button>${REGIONS.map(g => `<button class="chip ${FILT.region === g ? 'on' : ''}" data-freg="${g}">${g}</button>`).join('')}
        <span class="hint" style="margin-left:auto">${list.length} / ${every.length} Etüt${nf ? ' · <button class="btn sm" data-fclear="1" style="min-height:30px">Filtreleri Sıfırla</button>' : ''}</span></div>
      <div class="row" style="flex-wrap:wrap;gap:10px">${sel('proj', 'Proje Kodu / Adı')}${sel('who', 'Etüt Sorumlusu')}${sel('firm', 'Firma')}</div></div>` : '';
    const card = sv => {
      const n = sv.records.length, act = sv.status === 'active', c = cargoOf(sv.project);
      return `<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start"><b style="font-size:17px">${esc(sv.project.start.name)} → ${esc(sv.project.end.name)}</b>
        <span class="tag ${act ? 'warn' : 'ok'}">${act ? 'Devam Ediyor' : 'Tamamlandı'}</span>${'<span class="bkic" data-bksv="' + sv.id + '" aria-hidden="true" style="margin-left:6px"></span>'}</div>
        <div class="hint">${esc(sv.project.date || '')} · ${n} Engel  · ${sv.project.general ? 'Genel Güzergah Etüdü' : c.height ? 'Yük Yüksekliği ' + fmt(c.height) + ' m' : 'Yük Ölçüleri Tanımlanmadı'}</div>
        ${sv.project.region || pkey(sv.project) || sv.project.client || surveyorsOf(sv.project).length ? `<div class="hint" style="color:var(--ink)">${[sv.project.region, pkey(sv.project), sv.project.client, surveyorsOf(sv.project).join(', ')].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
        ${critSummary(sv)}
        <div class="row"><button class="btn grow sm" data-go="#/s/${sv.id}">${act ? 'Etüde Devam Et' : 'Etüdü Görüntüle'}</button><button class="btn grow sm" data-go="#/rep/${sv.id}">Rapor Oluştur</button>
          <button class="btn sm" data-delsv="${sv.id}" style="color:var(--badtx);min-width:0">Sil</button></div></div>`;
    };
    $app.innerHTML = `${bar('Etütlerim', '#/', `<button class="btn" id="openEtut">Etüt dosyası aç</button>${every.length ? `<button class="btn ${fOpen ? 'pri' : ''}" id="ftog">Filtrele${nf ? ` (${nf})` : ''}</button>` : ''}<button class="btn pri" id="newsv" style="min-width:200px">+ Yeni etüt</button>`)}
      <div class="full">${filters}${list.length ? `<div class="tiles">${list.map(card).join('')}</div>` : every.length ? '<div class="empty">Seçilen kriterlere uygun etüt bulunamadı.</div>' : '<div class="empty">Henüz kayıtlı etüt bulunmuyor. Başlamak için "Yeni Etüt" seçeneğini kullanın.</div>'}
      <div class="card bk" id="bkline" style="margin-top:auto"></div>
      <div class="hint" style="text-align:center">Tüm veriler bu cihazda güvenli şekilde saklanır; uygulama çevrimdışı da çalışır.${FIELD ? '' : ' Saha tabletinden "Etüt Paketini Dışa Aktar" ile gönderilen etütler "Etüt Dosyası Aç" ile içe aktarılabilir.'}</div></div>`;
    document.getElementById('newsv').onclick = newSurveySheet;
    const ft = document.getElementById('ftog'); if (ft) ft.onclick = () => { if (SHOWF && nf) { FILT = {}; saveFilt(); } SHOWF = !SHOWF; V.home(); };
    /* backup mark on every survey card: green = every obstacle in the backup, orange = something waiting, grey = backup off */
    { const paintSv = async () => {
        const els = [...document.querySelectorAll('[data-bksv]')]; if (!els.length) return offSv();
        for (const el of els) {
          const sv2 = await DB.getSurvey(el.dataset.bksv); if (!sv2) continue;
          const { state, recs } = await Backup.recordStatus(sv2), v = Object.values(recs);
          const k = state === 'off' ? 'off' : v.every(x => x === 'ok') ? 'ok' : 'pending';
          if (el.dataset.k !== k) { el.dataset.k = k; el.innerHTML = BKICON[k]; el.title = k === 'ok' ? 'Etüt verileri yedeklendi (yedeklemek için dokunun)' : k === 'pending' ? 'Yedeklenmemiş değişiklikler mevcut (yedeklemek için dokunun)' : 'Bu tarayıcı klasöre yedeklemeyi desteklemiyor'; }
        }
      };
      const offSv = Backup.onChange(st => { if (!st.busy) paintSv(); }); paintSv(); }
    $app.querySelectorAll('[data-filt]').forEach(x => x.onchange = () => { if (x.value) FILT[x.dataset.filt] = x.value; else delete FILT[x.dataset.filt]; saveFilt(); V.home(); });
    $app.querySelectorAll('[data-freg]').forEach(x => x.onclick = () => { if (x.dataset.freg) FILT.region = x.dataset.freg; else delete FILT.region; saveFilt(); V.home(); });
    const fc = $app.querySelector('[data-fclear]'); if (fc) fc.onclick = () => { FILT = {}; saveFilt(); V.home(); };
    /* delete a survey: first tap asks, second tap deletes the survey with all its photos and logos */
    $app.onclick = async e => {
      const b = e.target.closest('[data-delsv]'); if (!b) return;
      if (b.dataset.sure !== '1') {
        b.dataset.sure = '1'; b.textContent = 'Kalıcı Olarak Sil'; b.style.background = 'var(--red)'; b.style.color = '#fff'; b.style.borderColor = 'var(--red)';
        const card = b.closest('.card'); if (card && !card.querySelector('.delnote')) card.insertAdjacentHTML('beforeend', '<span class="hint delnote" style="color:var(--badtx)">Etüt; tüm fotoğrafları, logoları ve engel kayıtlarıyla birlikte bu cihazdan kalıcı olarak silinecektir. Bu işlem geri alınamaz. Gerekli ise önce etüdü açarak "Etüt Paketini Dışa Aktar" ile yedek alın.</span>');
        return;
      }
      const sv = await DB.getSurvey(b.dataset.delsv); if (!sv) return V.home();
      for (const r of sv.records) for (const x of [r.photoId, ...(r.extras || [])]) await DB.delBlob(x);
      for (const x of Object.values(sv.logos || {})) await DB.delBlob(x);
      await DB.delSurvey(sv.id); delete SELST[sv.id]; if (CUR && CUR.id === sv.id) CUR = null;
      toast(`${sv.project.start.name} → ${sv.project.end.name} silindi.`); V.home();
    };
    // folder backup: on demand — "Yedekle" asks which surveys and where (backupDialog)
    const bkl = document.getElementById('bkline');
    const bkDraw = st => {
      if (!bkl.isConnected) return off();
      const t = st.last ? new Date(st.last).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      let txt, btns = '';
      if (!st.supported) txt = 'Bu tarayıcı klasör tabanlı yedeklemeyi desteklemiyor. Microsoft Edge veya Google Chrome kullanın ya da etüdü "Etüt Paketini Dışa Aktar" ile alın.';
      else {
        txt = `Yedekleme Dosya Konumu: <b>${esc(bkWhere(st))}</b>${t ? ' · Son Yedekleme: ' + t : ''}${st.busy ? ' · <span class="tag warn">Yedekleniyor…</span>' : ''}`;
        btns = `<button class="btn sm pri" data-bk="open">Yedekleme</button>${FIELD ? '<button class="btn sm" data-bk="restore">Yedek Dosyasını Geri Yükle</button>' : ''}`;
      }
      bkl.innerHTML = `<div class="row" style="justify-content:space-between;flex-wrap:wrap"><div class="row" style="gap:8px;min-width:0;flex:1"><span class="hint" style="font-size:13px">${txt}</span></div><div class="row" style="gap:8px">${btns}</div></div>`;
    };
    const off = Backup.onChange(bkDraw); bkDraw(Backup.status());
    bkl.onclick = async e => {
      const b = e.target.closest('[data-bk]'); if (!b) return; e.stopPropagation();
      try {
        if (b.dataset.bk === 'open') return backupDialog();
        if (b.dataset.bk === 'restore') {
          const L = await Backup.restoreList();
          if (!L.length) return toast('Yedekleme konumunda etüt bulunamadı.');
          sheet('Yedekten geri yükle', L.map(x => ({ label: x.name, run: () => openEtut(x.source) })));
        }
      } catch (er) { if (er && er.name !== 'AbortError') toast(er.message || 'Yedekleme işlemi tamamlanamadı.'); }
    };
    $app.addEventListener('click', e => { const ic = e.target.closest('[data-bksv]'); if (ic) { e.stopPropagation(); backupDialog([ic.dataset.bksv]); } }, true);
    const ob = document.getElementById('openEtut');
    if (ob) ob.onclick = openEtutSheet;
  };

  /* ----- moving a survey: tablet "Dışa Aktar" -> one ZIP -> computer "Etüt dosyası aç" ----- */
  async function exportNow(sv, btn) {
    let handle = null;   // computer (Edge/Chrome): ask where to save first, e.g. the OneDrive folder
    if (!window.Capacitor && window.showSaveFilePicker) {
      try { handle = await window.showSaveFilePicker({ suggestedName: Transfer.fileNameOf(sv), types: [{ description: 'Etüt Paketi', accept: { 'application/zip': ['.zip'] } }] }); }
      catch (e) { if (e && e.name === 'AbortError') return; handle = null; }
    }
    if (btn) btn.disabled = true;
    const tt = document.createElement('div'); tt.className = 'toast'; tt.style.bottom = '50%'; document.body.appendChild(tt);
    try {
      const r = await Transfer.exportSurvey(sv, (i, n) => { tt.textContent = `Etüt paketi hazırlanıyor… ${i} / ${n}`; });
      tt.remove();
      if (r.blob && handle) { const w = await handle.createWritable(); await w.write(r.blob); await w.close(); toast(`Kaydedildi: ${handle.name}`); }
      else if (r.blob) {   // browser without a save dialog: download
        const a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.fileName; document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        toast(`${r.fileName} indirildi.`);
      } else toast(r.where ? `Kaydedildi: ${r.where}` : 'Etüt paketi hazırlandı.');
    } catch (e) { tt.remove(); toast('Dışa aktarma tamamlanamadı: ' + (e && e.message || e)); }
    if (btn) btn.disabled = false;
  }
  async function openEtut(getSource) {
    const tt = document.createElement('div'); tt.className = 'toast'; tt.style.bottom = '50%'; tt.textContent = 'Etüt paketi okunuyor…'; document.body.appendChild(tt);
    try {
      const pkg = await Transfer.readSurvey(await getSource());
      tt.remove();
      const sv = pkg.doc.survey, old = await DB.getSurvey(sv.id), name = `${sv.project.start.name} → ${sv.project.end.name}`;
      const run = async mode => {
        const t2 = document.createElement('div'); t2.className = 'toast'; t2.style.bottom = '50%'; document.body.appendChild(t2);
        const s2 = await Transfer.saveImported(pkg, mode, (i, n) => { t2.textContent = `Etüt içe aktarılıyor… ${i} / ${n}`; });
        t2.remove(); toast(`${name}: ${s2.records.length} kayıt içe aktarıldı.`); go(`#/s/${s2.id}`);
      };
      if (!old) return run('replace');
      sheet(`${name} Bu Cihazda Zaten Kayıtlı`, [
        { label: 'Mevcut Kaydın Üzerine Yaz (paketteki sürüm geçerli olur)', cls: 'pri', run: () => run('replace') },
        { label: 'Ayrı Bir Kopya Olarak İçe Aktar', run: () => run('copy') },
      ]);
    } catch (e) { tt.remove(); toast(e && e.message || 'Etüt paketi açılamadı.'); }
  }

  // ----- project form (new / edit) -----
  V.form = async (id) => {
    const sv = id ? await DB.getSurvey(id) : null;
    const last = (await DB.getSetting('defaults')) || {};
    const p = sv ? sv.project : {
      start: { name: '' }, end: { name: '' }, company: last.company || 'CJ ICM / Çaba Misnak Project Logistics Heavy Lifting and Engineering Inc.', companyShort: last.companyShort || 'CABAMISNAK',
      preparedBy: last.preparedBy && last.preparedBy.length ? last.preparedBy : (Auth.user() && Auth.user().name ? [Auth.user().name] : []), rev: '00', reference: '', client: '', preparedFor: '', formCode: last.formCode || 'PL-WI-03/210114/070317/01',
      cargo: {}, refLV: '', refMV: '', refHV: '', conclusion: { bridge: 'required' },
    };
    const c = cargoOf(p);
    const logos = sv ? sv.logos : {};
    const compLogo = await blobUrl(await DB.getSetting('companyLogo'));
    const pv = async (bid, fallback) => {
      const b = bid && await DB.getBlob(bid);
      if (b && /pdf/.test(b.type)) return pdfBadge(b);
      const u = await blobUrl(bid); return u ? `<img src="${u}" alt="">` : (fallback || imgSvg + ' Yükle');
    };
    const slot = async (key, title, note, bid, fallback) => `<label class="logo"><b>${title}</b><span class="pv" id="pv-${key}">${await pv(bid, fallback)}</span><span>${note}</span><input class="hid" type="file" accept="${key === 'drawing' ? 'application/pdf,.pdf' : 'image/*'}" data-logo="${key}"></label>${key === 'drawing' && bid ? `<button type="button" class="btn sm" data-lrm="drawing" style="min-height:32px;font-size:12px;color:var(--badtx)">Çizimi kaldır</button>` : ''}`;
    const LG = sv ? logosOf(sv) : { ids: {}, pos: { company: 'tl', client1: 'tr', client2: 'br', owner: 'bl' }, cover: { tl: ['company'], tr: ['client1'], mid: ['company'], row: ['client1', 'client2'] } };
    const cover = JSON.parse(JSON.stringify(LG.cover));
    const LNAME = { company: 'Yüklenici', client1: 'Müşteri 1', client2: 'Müşteri 2', owner: 'İşveren' };
    const AREAS = [['tl', 'Sol üst kutu', 'alt alta'], ['tr', 'Sağ üst kutu', 'alt alta'], ['mid', 'Ortadaki büyük logo', 'alt alta'], ['row', 'Müşteri satırı', 'yan yana']];
    const coverRow = ([a, t, how]) => `<div class="row" style="flex-wrap:wrap;gap:6px"><span style="width:150px;font-size:13px;font-weight:600">${t} <span class="hint">(en çok 2, ${how})</span></span>
      ${Object.keys(LNAME).map(k => { const i = cover[a].indexOf(k); return `<button type="button" class="chip ${i >= 0 ? 'on' : ''}" data-ca="${a}" data-ck="${k}" style="min-height:36px;padding:5px 10px;font-size:13px;border-radius:8px">${i >= 0 && cover[a].length > 1 ? (i + 1) + '. ' : ''}${LNAME[k]}</button>`; }).join('')}</div>`;
    const logoPos = Object.assign({}, LG.pos), removed = {};
    const CORNERS = [['tl', 'Sol üst'], ['tr', 'Sağ üst'], ['bl', 'Sol alt'], ['br', 'Sağ alt']];
    const posPick = key => `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px">${CORNERS.map(([v, t]) => `<button type="button" class="chip ${logoPos[key] === v ? 'on' : ''}" data-lp="${key}" data-v="${v}" style="min-height:34px;padding:4px 6px;font-size:12px;border-radius:8px">${t}</button>`).join('')}</div>`;
    const lslot = async (key, title, bid, fallback, note) => `<div class="logo" style="cursor:default"><b>${title}</b>
        <label class="pv" id="pv-${key}" style="cursor:pointer">${await pv(bid, fallback)}<input class="hid" type="file" accept="image/*" data-logo="${key}"></label>
        <span>${note}</span>${posPick(key)}
        ${key !== 'company' && bid ? `<button type="button" class="btn sm" data-lrm="${key}" style="min-height:32px;font-size:12px;color:var(--badtx)">Kaldır</button>` : ''}</div>`;
    const refsOpen = p.refLV != null && p.refLV !== '' || p.refMV != null && p.refMV !== '' || p.refHV != null && p.refHV !== '';
    const imp = !sv && IMPORT ? IMPORT : null;
    $app.innerHTML = `${bar(sv ? 'Etüt Bilgileri' : imp ? 'Etüt Bilgileri' : 'Yeni Etüt', sv ? `#/s/${sv.id}` : imp ? '#/import' : '#/etutler')}
    <form class="split even" id="pf" autocomplete="off">
      <div class="pane">
        ${imp ? `<div class="note g">${imp.items.length} fotoğraf, çekim saatine göre sıralanıp engel olarak eklenecek${` (konum bilgisi olan: ${imp.items.filter(x => x.lat != null).length})`}. Etüt bilgilerini girip kaydet.</div>` : ''}
        <div class="sec">Güzergah Tanımı</div>
        <div class="g2"><label class="f">Başlangıç Noktası<input name="start" required value="${esc(p.start.name)}" placeholder=""></label>
          <label class="f">Varış Noktası<input name="end" required value="${esc(p.end.name)}" placeholder=""></label></div>
        <div class="sec">Etüt Bilgileri</div>
        <div class="row" role="radiogroup" aria-label="Bölge" style="flex-wrap:wrap;gap:8px">${REGIONS.map(g => `<button type="button" class="chip ${p.region === g ? 'on' : ''}" data-region="${g}" style="border-radius:12px">${g}</button>`).join('')}</div>
        <div class="g2"><label class="f">Proje Kodu<input name="projectCode" list="dlPcode" value="${esc(p.projectCode || '')}" placeholder="Örn. P-2026-014"></label>
          <label class="f">Proje Adı<input name="projectName" list="dlPname" value="${esc(p.projectName || '')}"></label></div>
        <div class="g2"><label class="f">Etüt Sorumlusu<input name="surveyors" value="${esc((p.surveyors || (sv ? [] : [(Auth.user() || {}).name].filter(Boolean))).join(', '))}" placeholder="İsim Soyisim (birden fazlaysa virgülle ayırın)"></label>
          <label class="f">Müşteri Firma<input name="client" list="dlClient" value="${esc(p.client)}" placeholder="Firma"></label></div>
        ${await dataLists()}
        <div class="sec">Yük ve Taşıma Bilgileri</div>
        <div class="g2" role="radiogroup" aria-label="Etüt Kapsamı">
          <button type="button" class="chip ${p.general ? '' : 'on'}" data-kind="cargo" style="border-radius:12px">Yüke Özel Etüt</button>
          <button type="button" class="chip ${p.general ? 'on' : ''}" data-kind="general" style="border-radius:12px">Genel Güzergah Etüdü</button></div>
        <span class="hint" id="kindHint">${p.general ? 'Yük boyutları tanımlanmaz. Engeller ölçülerek kayıt altına alınır; otomatik açıklık kontrolü ve renklendirme uygulanmaz, renkler etüdü yapan tarafından atanır.' : ''}</span>
        <div id="cargoBox" style="display:${p.general ? 'none' : 'flex'};flex-direction:column;gap:12px">
        <div class="g4"><label class="f">Uzunluk (m)<input name="length" inputmode="decimal" value="${esc(fmt(c.length))}"></label>
          <label class="f">Genişlik (m)<input name="width" inputmode="decimal" value="${esc(fmt(c.width))}"></label>
          <label class="f">Yükseklik (m)<input name="height" inputmode="decimal" ${p.general ? '' : 'required'} value="${esc(fmt(c.height))}" style="font-weight:600;border:2px solid var(--navy)"></label>
          <label class="f">Brüt Ağırlık (ton)<input name="weight" inputmode="decimal" value="${esc(fmt(c.weight))}"></label></div>
        <span class="hint">Taşıma yüksekliği; üst geçit yapıları ve enerji hatları için düşey açıklık kontrolünde referans değer olarak kullanılır.</span>
        <details ${refsOpen ? 'open' : ''} class="card" style="gap:8px"><summary style="font-size:14px;font-weight:600;color:var(--navy);cursor:pointer">Enerji Hattı Emniyet Mesafeleri (otomatik)</summary>
          <span class="hint">Boş bırakılırsa taşıma yüksekliğine sırasıyla 1 / 3 / 4 m emniyet payı eklenir. Hat bu değerin altındaysa kayıt risk seviyesine göre renklendirilir (AG sarı, OG magenta, YG mor) ve enerji kesintisi aksiyonu otomatik eklenir.</span>
          <div class="g3"><label class="f">AG (m)<input name="refLV" inputmode="decimal" value="${esc(fmt(p.refLV))}" id="rLV"></label>
            <label class="f">OG (m)<input name="refMV" inputmode="decimal" value="${esc(fmt(p.refMV))}" id="rMV"></label>
            <label class="f">YG (m)<input name="refHV" inputmode="decimal" value="${esc(fmt(p.refHV))}" id="rHV"></label></div></details>
        </div>
        <div class="office-only" style="display:flex;flex-direction:column;gap:14px">
        <div class="sec">Kapak Sayfası Bilgileri</div>
        <div class="g2"><label class="f">Müşteri<input name="preparedFor" value="${esc(p.preparedFor)}" placeholder="Boş bırakılırsa Müşteri adı yazılır"></label><span></span></div>
        <div class="g2"><label class="f">Proje Referansı<input name="reference" value="${esc(p.reference)}"></label><label class="f">Rev. No<input name="rev" value="${esc(p.rev)}"></label></div>
        </div>
      </div>
      <div class="pane office-only">
        <label class="f">Hazırlayanlar (her satıra bir isim)<textarea name="preparedBy" rows="3">${esc((p.preparedBy || []).join('\n'))}</textarea></label>
        <div class="sec">Logolar · Sayfa Konumu</div>
        <div class="g4">${await lslot('company', '1 · İşi yapan', null, compLogo ? `<img src="${compLogo}" alt="">` : '<img src="assets/logo_company.jpg" alt="">', 'Varsayılan')}
          ${await lslot('client1', '2 · Müşteri-1', LG.ids.client1, null, 'İsteğe bağlı')}${await lslot('client2', '3 · Müşteri-2', LG.ids.client2, null, 'İsteğe bağlı')}${await lslot('owner', '4 · İşin sahibi', LG.ids.owner, null, 'İsteğe bağlı')}</div>
        <span class="hint">Konum seçimi iç sayfalar için geçerlidir. Logolar oranı korunarak ölçeklenir ve sayfa kenar boşlukları içinde konumlandırılır.</span>
        <div class="sec">Kapak Sayfası Düzeni</div>
        <div class="card" id="coverPick" style="gap:8px">${AREAS.map(coverRow).join('')}</div>
        <div class="g2">${await slot('cover', 'Kapak Fotoğrafı', 'Boş bırakılırsa kurumsal standart Fotoğraf', logos.cover, '<img src="assets/cover_photo.jpg" alt="">')}${await slot('drawing', 'Taşıma Çizimi', 'PDF dosyası', logos.drawing)}</div>
      </div>
    </form>
    <div class="foot"><button class="btn pri" id="save">${sv ? 'Kaydet' : 'Etüdü Başlat'}</button></div>`;
    const f = document.getElementById('pf'), pending = {};
    const showRefs = () => { const h = pn(f.height.value); [['rLV', 1], ['rMV', 3], ['rHV', 4]].forEach(([k, d]) => { document.getElementById(k).placeholder = h == null ? '' : fmt(h + d, 2); }); };
    f.height.addEventListener('input', showRefs); showRefs();
    let general = !!p.general, region = p.region || '';
    f.querySelectorAll('[data-region]').forEach(b => b.onclick = () => { region = region === b.dataset.region ? '' : b.dataset.region; f.querySelectorAll('[data-region]').forEach(x => x.classList.toggle('on', x.dataset.region === region)); });
    f.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => {
      general = b.dataset.kind === 'general';
      f.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('on', x === b));
      document.getElementById('cargoBox').style.display = general ? 'none' : 'flex';
      f.height.required = !general;
      document.getElementById('kindHint').textContent = general ? 'Yük ölçüsü girilmez. Engeller ölçülüp kaydedilir; otomatik yükseklik kontrolü ve renklendirme yapılmaz, renkler elle seçilir.' : '';
    });
    f.addEventListener('click', e => {
      const b = e.target.closest('[data-lp]');
      if (b) { logoPos[b.dataset.lp] = b.dataset.v; f.querySelectorAll(`[data-lp="${b.dataset.lp}"]`).forEach(x => x.classList.toggle('on', x === b)); }
      const ca = e.target.closest('[data-ca]');
      if (ca) {
        const a = ca.dataset.ca, k = ca.dataset.ck, list = cover[a], i = list.indexOf(k);
        if (i >= 0) list.splice(i, 1); else { list.push(k); if (list.length > 2) list.shift(); }
        document.getElementById('coverPick').innerHTML = AREAS.map(coverRow).join('');
      }
      const rm = e.target.closest('[data-lrm]');
      if (rm) { removed[rm.dataset.lrm] = true; delete pending[rm.dataset.lrm]; document.getElementById('pv-' + rm.dataset.lrm).firstChild.replaceWith(document.createRange().createContextualFragment(imgSvg + ' Yükle')); rm.remove(); }
    });
    f.querySelectorAll('[data-logo]').forEach(inp => inp.addEventListener('change', async () => {
      if (!inp.files[0]) return;
      const key = inp.dataset.logo, file = inp.files[0];
      if (key === 'drawing' && !/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { inp.value = ''; return toast('Taşıma çizimi PDF formatında olmalıdır.'); }
      const blob = key === 'drawing' ? new Blob([file], { type: 'application/pdf' }) : await shrink(file, key === 'cover' ? 1800 : 1200);
      pending[key] = blob; delete removed[key];
      const pvEl = document.getElementById('pv-' + key); [...pvEl.childNodes].forEach(n => { if (n !== inp) n.remove(); }); pvEl.insertAdjacentHTML('afterbegin', key === 'drawing' ? pdfBadge(blob, file.name) : `<img src="${URL.createObjectURL(blob)}" alt="">`);
    }));
    document.getElementById('save').onclick = async () => {
      if (!f.reportValidity()) return;
      const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], full = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const now = new Date();
      const s = sv || { id: DB.uid(), createdAt: Date.now(), status: 'active', records: [], bypassParent: null, selected: null, logos: {}, project: p };
      const cargo = { length: pn(f.length.value), width: pn(f.width.value), height: pn(f.height.value), weight: pn(f.weight.value) };
      Object.assign(s.project, {
        start: { name: f.start.value.trim() }, end: { name: f.end.value.trim() },
        title: `ROUTE SURVEY REPORT FROM\n${f.start.value.trim().toUpperCase()} TO ${f.end.value.trim().toUpperCase()}`,
        client: f.client.value.trim(), preparedFor: f.preparedFor.value.trim() || f.client.value.trim(), reference: f.reference.value.trim(), rev: f.rev.value.trim(),
        preparedBy: f.preparedBy.value.split('\n').map(x => x.trim()).filter(Boolean), executedBy: s.project.companyShort,
        region, projectCode: f.projectCode.value.trim(), projectName: f.projectName.value.trim(),
        surveyors: f.surveyors.value.split(',').map(x => x.trim()).filter(Boolean),
        general, cargo, minHeight: general ? null : cargo.height, refLV: pn(f.refLV.value), refMV: pn(f.refMV.value), refHV: pn(f.refHV.value),
      });
      if (!sv) { s.project.date = `${months[now.getMonth()]} ${now.getFullYear()}`; s.project.surveyDate = `${full[now.getMonth()]}, ${now.getFullYear()}`; }
      // move older 'client' / 'partner' logos into the new slots
      if (s.logos.client && !s.logos.client1) s.logos.client1 = s.logos.client; if (s.logos.partner && !s.logos.client2) s.logos.client2 = s.logos.partner;
      delete s.logos.client; delete s.logos.partner;
      for (const k of ['client1', 'client2', 'owner', 'drawing']) if (removed[k]) { await DB.delBlob(s.logos[k]); delete s.logos[k]; }
      for (const k of ['client1', 'client2', 'owner', 'cover', 'drawing']) if (pending[k]) { await DB.delBlob(s.logos[k]); s.logos[k] = await DB.putBlob(pending[k]); }
      s.logoPos = logoPos; s.coverLogos = cover;
      if (pending.company) { await DB.delBlob(await DB.getSetting('companyLogo')); await DB.setSetting('companyLogo', await DB.putBlob(pending.company)); }
      await DB.setSetting('defaults', { company: s.project.company, companyShort: s.project.companyShort, preparedBy: s.project.preparedBy, formCode: s.project.formCode });
      await DB.putSurvey(s);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      if (imp) { await importInto(s, imp.items); IMPORT = null; }
      go(`#/s/${s.id}`);
    };
  };

  // ----- active survey: obstacle list on the left, actions on the right -----
  const BKICON = {
    ok: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#1F7A3A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.3 10.1 4 4 0 0 0 7 18z"/><path d="m9 13.2 2.1 2.1 4-4"/></svg>',
    pending: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#C26A00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.3 10.1 4 4 0 0 0 7 18z"/><path d="M12 16v-5m-2.3 2.2L12 11l2.3 2.2"/></svg>',
    off: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#8A93A0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.3 10.1 4 4 0 0 0 7 18z"/><path d="M4 4l16 16"/></svg>',
  };
  const BKTITLE = { ok: 'Yedeklendi', pending: 'Yedeklenmedi veya yedeklemeden sonra değiştirildi (yedeklemek için dokunun)', off: 'Bu tarayıcı klasöre yedeklemeyi desteklemiyor' };
  const SELST = {};
  const LSCROLL = {};   // list scroll position per survey and tab, kept while the app is open   // per survey: selection mode survives the redraw after a move
  V.survey = async (id) => {
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    const act = sv.status === 'active';
    const st = settingsOf(sv), recs = orderedRecords(sv);
    const pick = sv.insertAfter && sv.records.find(r => r.id === sv.insertAfter && !r.archived) ? sv.insertAfter : null;   // new obstacles go after this one
    const status = r => {
      const s = R.suggest(r, st), col = R.highlightOf(r, st);
      if (r.highlight === 'none') return '<span class="tag ok">Uygun</span>';   // white chosen by hand = suitable
      if (col) { const c = COLORS.find(x => x[0] === col); return `<span class="tag" style="background:${c ? c[2] : '#ddd'};color:${['red', 'purple', 'blue'].includes(col) ? '#fff' : '#111'}">${COLNAME[col] || col}</span>`; }
      if (/Overhead/.test(r.obstacle) && s.action) return '<span class="tag ok">Uygun</span>';
      return '';
    };
    const line = async (r, sub) => {
      const u = await thumbUrl(r.photoId, true), hs = (r.heights || []).filter(h => h.value != null).map(h => `${h.label} ${fmt(h.value)} m`).join(' · ');
      const txt = (r.actions || r.remarks || '').slice(0, 90);
      return `<div role="button" tabindex="0" class="rec ${sub ? 'sub' : ''} ${pick === r.id ? 'on' : ''}" data-rec="${r.id}">${u ? `<img src="${u}" alt="" decoding="async">` : `<span class="ph" style="display:flex;align-items:center;justify-content:center;color:#5B6B80;flex-direction:column;font-size:11px;gap:2px">${r.pendingImage ? imgSvg + 'Düzenlenebilir Engel' : ''}</span>`}
        <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px"><span class="t">${r.flag ? `<span class="tag sub">${r.no} ${r.flag}</span> ` : r.no + ' · '}${r.obstacle ? esc(OL(r.obstacle)) : '<span style="color:var(--badtx)">Tip seçilmedi</span>'}</span>
        <span class="s">${r.latDec == null ? '<b style="color:var(--warntx)">konum yok</b>' : r.kmManual != null ? 'KM ' + fmt(r.kmManual, 1) : ''}${r.fields && r.fields.type ? ' · ' + esc(r.fields.type) : ''}${hs ? ' · ' + hs : ''}${(r.extras || []).length ? ` · <b style="color:var(--navy)">+${r.extras.length} ek foto</b>` : ''}</span>
        ${txt ? `<span class="s" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(txt)}</span>` : ''}</span>${status(r)}<span class="bkic" data-bkr="${r.id}" aria-hidden="true"></span><button class="btn sm det" data-open="${r.id}">Ayrıntıları Göster</button></div>`;
    };
    const keep = SELST[id] || { on: false, ids: [], tab: 's' }, tab = keep.tab || 's';
    const arch = archivedRecords(sv);
    const group = async list => {
      let h = '';
      for (const m of list.filter(r => !r.parentId || r.solo)) {
        const subs = m.solo ? [] : list.filter(r => r.parentId === m.id);
        h += `<div class="grp">${await line(m)}${subs.length ? `<div class="subs">${(await Promise.all(subs.map(x => line(x, true)))).join('')}</div>` : ''}</div>`;
      }
      return h;
    };
    const html = `<div class="ltabs" role="tablist"><button role="tab" data-tab="s" class="${tab === 's' ? 'on' : ''}">Güzergah Etüdü · ${recs.filter(r => !r.parentId).length}</button>
        <button role="tab" data-tab="a" class="${tab === 'a' ? 'on' : ''}">${esc(sv.project.start.name)} - ${esc(sv.project.end.name)} Arşivi · ${arch.length}</button><button class="selgo" data-sel="start" title="Engel seçimi: taşıma, arşivleme, silme veya seçili engellerle raporlama">☑ Seç</button></div>`
      + (tab === 's' ? (await group(recs) || '<div class="empty">Henüz engel kaydı yok.<br>İlk engel kaydını oluşturmak için "Yeni Engel Ekle" seçeneğini kullanın.</div>')
        : (await group(arch) || '<div class="empty">Arşivde kayıt bulunmuyor.<br>Yalnızca arşiv amaçlı alınan kayıtları engel ekranındaki "Arşive Gönder" ile veya listede basılı tutarak seçip buraya taşıyabilirsiniz. Arşivdeki kayıtlar rapora dahil edilmez.</div>'));
    const bp = sv.bypassParent && recs.find(r => r.id === sv.bypassParent);
    // computer: "Yeni Engel Ekle" opens the file picker (several photos at once), the tablet opens the camera
    const addBtn = FIELD ? `<button class="rb red" data-go="#/cam/${sv.id}">${camSvg}<span>Yeni Engel Ekle</span></button>`
      : `<label class="rb red" style="cursor:pointer">${imgSvg}<span>Yeni Engel Ekle</span><input class="hid" type="file" accept="image/*" multiple id="addph"></label>`;
    const rb = (attrs, cls, icon, label, dis) => `<button class="rb ${cls}" ${attrs} ${dis ? 'disabled' : ''}>${icon || ''}<span>${label}</span></button>`;
    $app.innerHTML = `<div class="bar"><button class="back" data-go="#/etutler" aria-label="Geri">${backSvg}</button>
        <h1>${esc(sv.project.start.name)} &gt; ${esc(sv.project.end.name)}</h1>${minHBox(sv)}${cargoBox(sv.project)}</div>
      <div class="split">
        <div class="pane box" id="list">${html}</div>
        <div class="side">
          <div class="row" style="justify-content:space-between"><span class="count">Engel Sayısı: ${recs.length}</span>
            ${act ? '<span class="hint">Konum verisi fotoğraf çekimi sırasında alınır</span>' : '<span class="tag ok">Tamamlandı</span>'}</div>
          <div class="row" style="gap:18px;color:var(--mut);font-size:14px"><span>KM değerleri rapor oluşturulurken nihai sıralamaya göre hesaplanır</span>
            <span>${recs.filter(r => r.flag === 'BYPASS').length} bypass · ${recs.filter(r => r.flag === 'INFO').length} info</span></div>
          <div class="hint">Seçmek için engele dokunun: yeni kayıtlar seçili engelin ardına, "Uydu Görüntüsü Ekle" ise doğrudan seçili engelin altına INFO olarak eklenir. Düzenlemek ve Info / Bypass eklemek için <b>Detay göster</b>. Sırayı değiştirmek için <b>basılı tutup sürükleyin</b>; basılı tuttuğunuzda çoklu seçim etkinleşir.</div>
          ${pick ? (() => { const pr = recs.find(r => r.id === pick) || archivedRecords(sv).find(r => r.id === pick); return pr ? `<div class="note w row" style="justify-content:space-between;gap:10px"><span>Yeni engeller <b>${pr.no} · ${esc(OL(pr.obstacle) || 'Tip seçilmedi')}</b> engelinin arkasına eklenecek.</span><button class="btn sm" data-act="toend" style="min-width:0">Sona ekle</button></div>` : ''; })() : ''}
          ${bp ? `<div class="note g row" style="justify-content:space-between"><span>Bypass açık: <b>${bp.no} · ${esc(OL(bp.obstacle))}</b>. Yeni engeller ${bp.no}-… olarak eklenir.</span></div>` : ''}
          <div class="acts">
            ${act ? rb('data-act="nophoto"', '', '', 'Fotoğrafsız Engel Ekle')
              + rb('data-act="sat"', '', imgSvg, 'Uydu Fotoğrafı Ekle')
              + rb(`data-go="#/crit/${sv.id}"`, 'navy', '', 'Kritik Engel Analizi') + rb('data-act="export"', '', '', 'Dışarı Aktar') + rb(`data-go="#/rep/${sv.id}"`, '', '', 'Rapor Oluştur')
              + (bp ? rb('data-act="endbypass"', 'grn', '', "Bypass Güzergahını Tamamla") : rb('', 'ghost', '', ''))
              + rb('data-act="finish"', '', '', 'Etüdü Bitir') + rb(`data-go="#/edit/${sv.id}"`, '', '', 'Etüt Bilgileri') + addBtn
            : rb('data-act="resume"', '', '', 'Etüde Devam Et') + rb(`data-go="#/edit/${sv.id}"`, '', '', 'Etüt Bilgileri') + rb(`data-go="#/crit/${sv.id}"`, '', '', 'Kritik Engeller')
              + rb(`data-go="#/rep/${sv.id}"`, 'navy', '', 'Rapor') + rb('data-act="export"', '', '', 'Dışa Aktar') + rb('data-act="sat"', '', imgSvg, 'Uydu Fotoğrafı Ekle') + rb('', 'ghost', '', '') + rb('', 'ghost', '', '') + (FIELD ? rb('', 'ghost', '', '') : addBtn)}
          </div>
        </div>
      </div>`;
    /* list position: a just-added obstacle is brought into view; otherwise the list opens where it was left;
       the first time it opens at the bottom (the latest obstacles) */
    { const lst = document.getElementById('list'), key = id + ':' + tab;
      const tgt = SCROLLTO && lst.querySelector(`.rec[data-rec="${SCROLLTO}"]`); SCROLLTO = null;
      if (tgt) tgt.scrollIntoView({ block: 'center' }); else if (LSCROLL[key] != null) lst.scrollTop = LSCROLL[key]; else lst.scrollTop = lst.scrollHeight;
      const kv = KEEPVIS && lst.querySelector(`.rec[data-rec="${KEEPVIS}"]`); KEEPVIS = null;
      if (kv) requestAnimationFrame(() => { const a = kv.getBoundingClientRect(), b = lst.getBoundingClientRect(), sb = document.querySelector('.selbar'), top = Math.max(b.top, sb ? sb.getBoundingClientRect().bottom : 0) + 10; if (a.top < top) lst.scrollTop -= top - a.top; else if (a.bottom > b.bottom - 10) lst.scrollTop += a.bottom - b.bottom + 10; LSCROLL[key] = lst.scrollTop; });
      LSCROLL[key] = lst.scrollTop;
      lst.addEventListener('scroll', () => { LSCROLL[key] = lst.scrollTop; }, { passive: true }); }

    /* backup mark on every obstacle: green cloud = in the backup folder, orange = changed since / waiting, grey = backup off */
    { const lst = document.getElementById('list');
      const paintBk = async () => {
        if (!lst.isConnected) return offBk();
        const cur = await DB.getSurvey(id); if (!cur) return;
        const { state, recs } = await Backup.recordStatus(cur);
        lst.querySelectorAll('[data-bkr]').forEach(el => {
          const k = state === 'off' ? 'off' : recs[el.dataset.bkr] || 'pending';
          if (el.dataset.k === k) return; el.dataset.k = k;
          el.innerHTML = BKICON[k]; el.title = BKTITLE[k];
        });
      };
      const offBk = Backup.onChange(st => { if (!st.busy) paintBk(); }); paintBk(); }

    /* reorder: long press selects the obstacle and lets you drag it; while selecting, a tap adds/removes an
       obstacle. Numbers are not stored — they follow the list order, so a move renumbers everything. */
    const list = document.getElementById('list');
    let selMode = keep.on, lp = null, drag = null, suppressClick = false, delSure = false;
    let snap = keep.snap || null;   // order when selection started: "İptal" puts it back
    const sel = new Set(keep.ids.filter(x => sv.records.some(r => r.id === x)));
    const isUnit = (c, grp) => grp ? c.classList.contains('grp') : c.classList.contains('rec');
    const unitOf = rec => rec.classList.contains('sub') ? rec : rec.closest('.grp');
    const recOf = u => u.classList.contains('grp') ? u.querySelector(':scope > .rec') : u;
    const remember = () => { SELST[id] = { on: selMode, ids: [...sel], tab, snap: selMode ? snap : null }; };
    const paintSel = () => {
      list.classList.toggle('selmode', selMode);
      list.querySelectorAll('.rec').forEach(b => b.classList.toggle('chk', sel.has(b.dataset.rec)));
      let sb = list.querySelector('.selbar');
      if (!selMode) { if (sb) sb.remove(); remember(); return; }
      if (!sb) { sb = document.createElement('div'); sb.className = 'selbar'; list.appendChild(sb); }   // fixed over the top bar: the list does not shift
      const n = sel.size;
      const pool = list.querySelectorAll('.rec').length, all = n && n >= pool;
      sb.innerHTML = `<b>${n} engel seçildi</b><button class="btn" data-sel="all">${all ? 'Seçimi Temizle' : 'Tümünü Seç'}</button>${tab === 's' ? `<button class="btn" data-sel="exp" ${n ? '' : 'disabled'} title="Yalnızca seçili engellerle rapor oluştur">Seçilenleri dışa aktar</button><button class="btn" data-sel="bypass" ${n ? '' : 'disabled'} title="Seçili engelleri başka bir engelin bypass güzergahı olarak tanımla">Bypass olarak tanımla</button><button class="btn" data-sel="info" ${n ? '' : 'disabled'} title="Seçili engelleri başka bir engelin INFO kaydı olarak tanımla">Info olarak tanımla</button><button class="btn" data-sel="copy" ${n ? '' : 'disabled'} title="Seçili engeli hemen altına yeni engel olarak çoğalt">Kopyasını oluştur</button><button class="btn" data-sel="up" ${n ? '' : 'disabled'}>▲ Yukarı</button><button class="btn" data-sel="down" ${n ? '' : 'disabled'}>▼ Aşağı</button>
        <button class="btn" data-sel="arc" ${n ? '' : 'disabled'}>Arşive gönder</button>` : `<button class="btn" data-sel="unarc" ${n ? '' : 'disabled'}>Etüde geri al</button>`}
        <button class="btn del" data-sel="del" ${n ? '' : 'disabled'}>${delSure ? 'Kalıcı Olarak Sil' : 'Sil'}</button><button class="btn" data-sel="cancel" title="Seçimi iptal et ve sıralamayı geri al">İptal</button><button class="btn" data-sel="done">Tamamla</button>`;
      remember();
    };
    const applyDom = async () => {   // list order on screen -> sv.records (each main followed by its INFO/BYPASS)
      const byId = Object.fromEntries(sv.records.map(r => [r.id, r])), out = [];
      list.querySelectorAll(':scope > .grp').forEach(g => {
        out.push(byId[g.querySelector(':scope > .rec').dataset.rec]);
        g.querySelectorAll(':scope > .subs > .rec').forEach(c => out.push(byId[c.dataset.rec]));
      });
      for (const r of sv.records) if (!out.includes(r)) out.push(r);
      sv.records = out.filter(Boolean); await DB.putSurvey(sv); remember(); V.survey(id);
    };
    const step = async dir => {   // move every selected obstacle one place up/down among its neighbours
      const units = [...new Set([...sel].map(x => list.querySelector(`.rec[data-rec="${x}"]`)).filter(Boolean).map(unitOf))];
      const ordered = [...list.querySelectorAll('.grp, .subs > .rec')].filter(u => units.includes(u));
      if (dir > 0) ordered.reverse();
      let moved = false;
      for (const u of ordered) {
        const grp = u.classList.contains('grp');
        let nb = dir < 0 ? u.previousElementSibling : u.nextElementSibling;
        while (nb && !isUnit(nb, grp)) nb = dir < 0 ? nb.previousElementSibling : nb.nextElementSibling;
        if (!nb || units.includes(nb)) continue;
        if (dir < 0) u.parentElement.insertBefore(u, nb); else u.parentElement.insertBefore(nb, u);
        moved = true;
      }
      if (moved) { const lead = ordered[0] && (ordered[0].querySelector('.rec') || ordered[0]); KEEPVIS = lead && lead.dataset.rec; await applyDom(); } else toast(dir < 0 ? 'Zaten en üstte' : 'Zaten en altta');
    };
    const startDrag = (rec, pid) => {
      lp = null; suppressClick = true; if (navigator.vibrate) navigator.vibrate(25);
      if (!selMode) { sel.clear(); snap = sv.records.map(r => r.id); }
      selMode = true; sel.add(rec.dataset.rec); delSure = false; paintSel();
      if (tab === 'a') return;   // the archive is not ordered: long press only selects
      const u = unitOf(rec); u.classList.add('dragging');
      drag = { u, y: null, moved: false, iv: setInterval(() => { if (drag && drag.y != null) { const lr = list.getBoundingClientRect(); if (drag.y < lr.top + 60) list.scrollTop -= 12; else if (drag.y > lr.bottom - 60) list.scrollTop += 12; moveDrag(drag.y); } }, 30) };
      try { list.setPointerCapture(pid); } catch (e) {}
    };
    const moveDrag = y => {
      drag.y = y; const u = drag.u, box = u.parentElement, grp = u.classList.contains('grp');
      const nextU = () => { let n = u.nextElementSibling; while (n && !isUnit(n, grp)) n = n.nextElementSibling; return n; };
      const prevU = () => { let n = u.previousElementSibling; while (n && !isUnit(n, grp)) n = n.previousElementSibling; return n; };
      let n;
      while ((n = nextU()) && y > n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2) { box.insertBefore(n, u); drag.moved = true; }
      while ((n = prevU()) && y < n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2) { box.insertBefore(u, n); drag.moved = true; }
    };
    const endDrag = async () => {
      const { u, moved } = drag; clearInterval(drag.iv); drag = null; u.classList.remove('dragging');
      if (!moved) return;
      const grp = u.classList.contains('grp'), box = u.parentElement;   // other selected obstacles follow the dragged one
      const others = [...box.children].filter(c => c !== u && isUnit(c, grp) && sel.has(recOf(c).dataset.rec));
      let after = u; for (const o of others) { box.insertBefore(o, after.nextSibling); after = o; }
      await applyDom();
    };
    const ap = document.getElementById('addph'); if (ap) ap.onchange = () => addPhotos(sv, ap.files);
    list.addEventListener('pointerdown', e => {
      if (e.target.closest('[data-open]')) return;
      const rec = e.target.closest('.rec'); if (!rec || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const pid = e.pointerId; suppressClick = false;
      lp = { x0: e.clientX, y0: e.clientY, t: setTimeout(() => startDrag(rec, pid), 450) };
    });
    list.addEventListener('pointermove', e => {
      if (drag) return moveDrag(e.clientY);
      if (lp && Math.hypot(e.clientX - lp.x0, e.clientY - lp.y0) > 10) { clearTimeout(lp.t); lp = null; }
    });
    const pend = () => { if (lp) { clearTimeout(lp.t); lp = null; } if (drag) endDrag(); };
    list.addEventListener('pointerup', pend); list.addEventListener('pointercancel', pend);
    list.addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
    list.addEventListener('contextmenu', e => e.preventDefault());
    if (selMode) paintSel();

    $app.onclick = async e => {
      const sb = e.target.closest('[data-sel]');
      if (sb) {
        const k = sb.dataset.sel;
        if (k === 'start') { if (!selMode) { sel.clear(); snap = sv.records.map(r => r.id); } selMode = true; delSure = false; return paintSel(); }
        if (k === 'done') { selMode = false; sel.clear(); delSure = false; snap = null; return paintSel(); }
        if (k === 'cancel') {   // back to the order before this selection; nothing stays selected
          const was = snap || []; selMode = false; sel.clear(); delSure = false; snap = null;
          const pos = Object.fromEntries(was.map((x, i) => [x, i])), before = sv.records.map(r => r.id).join();
          sv.records = sv.records.map((r, i) => [r, pos[r.id] != null ? pos[r.id] : was.length + i]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
          SELST[id] = { on: false, ids: [], tab };
          if (sv.records.map(r => r.id).join() !== before) { await DB.putSurvey(sv); toast('Sıralama geri alındı.'); }
          return V.survey(id);
        }
        if (k === 'all') {   // every obstacle in this tab, or none when all are already selected
          const ids = [...list.querySelectorAll('.rec')].map(b => b.dataset.rec);
          if (sel.size >= ids.length) sel.clear(); else ids.forEach(x => sel.add(x));
          delSure = false; return paintSel();
        }
        if (k === 'exp') {   // report with only the selected obstacles (their INFO/BYPASS come along); numbers and KM stay as in the full route
          const ids = [...sel]; if (!ids.length) return;
          const open = o => { try { localStorage.setItem('rs-only', JSON.stringify({ id, ids, t: Date.now() })); } catch (e) {} remember(); location.href = `report2.html?o=${o}&sel=1#${id}`; };
          return sheet(`${ids.length} seçili engel raporlanacak`, [
            { label: 'Dikey Pafta (A4 Dikey)', cls: 'pri', run: () => open('p') },
            { label: 'Yatay Pafta (A4 Yatay)', cls: 'pri', run: () => open('l') },
          ]);
        }
        if (k === 'copy') {   // a new obstacle with the same data (photos copied too) right under each selected one
          const picked = sv.records.filter(r => sel.has(r.id));
          for (const r of picked) {
            const c = JSON.parse(JSON.stringify(r)); c.id = DB.uid(); c.t = Date.now(); delete c.archived;
            const dup = async b => b ? DB.putBlob(await DB.getBlob(b)) : b;
            c.photoId = await dup(r.photoId); c.extras = await Promise.all((r.extras || []).map(dup));
            if (r.insets) { c.insets = {}; for (const [k2, b] of Object.entries(r.insets)) c.insets[k2] = await dup(b); }
            let i = sv.records.indexOf(r); if (!r.parentId) sv.records.forEach((x, j) => { if (x.parentId === r.id && j > i) i = j; });   // after the obstacle and its INFO/BYPASS
            sv.records.splice(i + 1, 0, c);
          }
          SELST[id] = { on: false, ids: [], tab }; await DB.putSurvey(sv); toast(picked.length > 1 ? `${picked.length} engelin kopyası oluşturuldu` : 'Engel kaydı hemen altına çoğaltıldı.'); return V.survey(id);
        }
        if (k === 'bypass' || k === 'info') {   // the selected obstacles become BYPASS / INFO records of the obstacle chosen next
          const FL = k === 'info' ? 'INFO' : 'BYPASS', fl = k === 'info' ? "info'su" : "bypass'ı";
          const after = (t) => { let i = sv.records.indexOf(t); sv.records.forEach((r, j) => { if (r.parentId === t.id && j > i) i = j; }); return i + 1; };
          const done = async msg => { SELST[id] = { on: false, ids: [], tab }; await DB.putSurvey(sv); toast(msg); return V.survey(id); };
          const makeBypass = async t => {
            const moving = sv.records.filter(r => sel.has(r.id) || (r.parentId && sel.has(r.parentId)));
            for (const r of moving) { if (sel.has(r.id)) r.flag = FL; r.parentId = t.id; delete r.solo; }
            if (moving.some(r => r.id === sv.bypassParent)) sv.bypassParent = null;
            sv.records = sv.records.filter(r => !moving.includes(r)); sv.records.splice(after(t), 0, ...moving);
            return done(`${sel.size} engel, ${t.no} numaralı engelin ${fl} olarak tanımlandı.`);
          };
          const unBypass = async () => {
            const subs = sv.records.filter(r => sel.has(r.id) && r.parentId);
            for (const r of subs) {
              const par = sv.records.find(x => x.id === r.parentId); r.parentId = null; r.flag = ''; delete r.solo;
              sv.records = sv.records.filter(x => x !== r); sv.records.splice(par ? after(par) : sv.records.length, 0, r);
            }
            return done(`${subs.length} kayıt ana engel olarak tanımlandı.`);
          };
          const targets = recs.filter(r => !r.parentId && !sel.has(r.id));
          const items = targets.map(t => ({ label: `${t.no} · ${OL(t.obstacle) || 'Tip seçilmedi'}${t.fields && t.fields.type ? ' · ' + t.fields.type : ''}`, run: () => makeBypass(t) }));
          if (sv.records.some(r => sel.has(r.id) && r.parentId)) items.unshift({ label: 'Bypass / Info İlişkisini Kaldır (Ana Engel Olarak Tanımla)', run: unBypass });
          if (!items.length) return toast('İlişkilendirilebilecek başka engel kaydı bulunmuyor.');
          return sheet(`Seçilen ${sel.size} engel hangi engelin ${fl} olsun?`, items);
        }
        if (k === 'up' || k === 'down') return step(k === 'up' ? -1 : 1);
        if (k === 'unarc') {   // back from the archive: asks after which obstacle it goes
          const hit = sv.records.filter(x => sel.has(x.id));
          return askPlace(sv, `${hit.length} engel etüde geri alınacak: hangi engelden sonra?`, async t => {
            for (const x of hit) x.archived = false;
            moveAfter(sv, hit.filter(x => !x.parentId), t);   // a lone INFO/BYPASS goes back to its own obstacle
            SELST[id] = { on: false, ids: [], tab: 's' }; await DB.putSurvey(sv); toast(`${hit.length} engel etüde geri alındı.`); return V.survey(id);
          });
        }
        if (k === 'arc' || k === 'unarc') {   // archive: kept with the survey, left out of the report, numbering and KM
          const on = k === 'arc', hit = sv.records.filter(x => sel.has(x.id));
          for (const x of hit) x.archived = on;
          if (on && hit.some(x => x.id === sv.bypassParent)) sv.bypassParent = null;
          SELST[id] = { on: false, ids: [], tab }; await DB.putSurvey(sv);
          toast(on ? `${hit.length} engel arşive taşındı.` : `${hit.length} engel etüde geri alındı`); return V.survey(id);
        }
        if (k === 'del') {
          if (!delSure) { delSure = true; return paintSel(); }
          const gone = sv.records.filter(x => sel.has(x.id) || sel.has(x.parentId));
          for (const x of gone) for (const b of [x.photoId, ...(x.extras || []), ...Object.values(x.insets || {})]) await DB.delBlob(b);
          sv.records = sv.records.filter(x => !gone.includes(x));
          if (gone.some(x => x.id === sv.bypassParent)) sv.bypassParent = null;
          if (gone.some(x => x.id === sv.selected)) sv.selected = null;
          delete SELST[id]; await DB.putSurvey(sv); toast(`${gone.length} kayıt silindi.`); return V.survey(id);
        }
      }
      if (e.target.closest('[data-bkr]') && !selMode) return backupDialog([sv.id]);   // backup mark: back this survey up
      const tb = e.target.closest('[data-tab]');
      if (tb) { SELST[id] = { on: false, ids: [], tab: tb.dataset.tab }; return V.survey(id); }
      const op = e.target.closest('[data-open]');
      if (op) { if (suppressClick) { suppressClick = false; return; } delete SELST[id]; return go(`#/r/${sv.id}/${op.dataset.open}`); }
      const rc = e.target.closest('[data-rec]');
      if (rc) {
        if (suppressClick) { suppressClick = false; return; }
        if (selMode) { const k = rc.dataset.rec; sel.has(k) ? sel.delete(k) : sel.add(k); delSure = false; return paintSel(); }
        const k = rc.dataset.rec; sv.insertAfter = sv.insertAfter === k ? null : k;   // tap again to unselect
        await DB.putSurvey(sv); return V.survey(id);
      }
      const a = e.target.closest('[data-act]'); if (!a) return;
      if (a.dataset.act === 'export') return exportNow(sv, a);
      if (a.dataset.act === 'sat') {   // satellite view goes straight under the obstacle chosen in the list (as INFO)
        const pr = pick && sv.records.find(r => r.id === pick); let p = pr; if (p && p.parentId) p = sv.records.find(r => r.id === p.parentId);
        if (!p) return go(`#/add/${sv.id}?mode=sat`);
        await createRecord(sv, { parent: p, flag: 'INFO', name: 'Satellite View', pending: 'sat', go: false });
        if (pr !== p) { const nr0 = sv.records.find(r => r.id === sv.selected); sv.records = sv.records.filter(r => r !== nr0); sv.records.splice(sv.records.indexOf(pr) + 1, 0, nr0); sv.insertAfter = nr0.id; await DB.putSurvey(sv); }   // right after the chosen INFO/BYPASS
        orderedRecords(sv); const nr = sv.records.find(r => r.id === sv.selected);
        toast(`Uydu görüntüsü ${p.no} numaralı engelin altına ${nr && nr.no ? nr.no + ' ' : ''}INFO kaydı olarak eklendi.`); return V.survey(id);
      }
      if (a.dataset.act === 'toend') { sv.insertAfter = null; await DB.putSurvey(sv); return V.survey(id); }
      if (a.dataset.act === 'nophoto') return createRecord(sv, { useGps: true, parent: bp || null, flag: bp ? 'BYPASS' : '' });
      if (a.dataset.act === 'endbypass') sv.bypassParent = null;
      if (a.dataset.act === 'finish') { if (a.dataset.sure !== '1') { a.dataset.sure = '1'; a.querySelector('span').textContent = 'Onaylamak için tekrar dokunun'; a.style.borderColor = 'var(--red)'; return; } sv.status = 'done'; sv.bypassParent = null; }
      if (a.dataset.act === 'resume') sv.status = 'active';
      await DB.putSurvey(sv); V.survey(id);
    };
  };

  // ----- in-app camera: live view, satellite icon top right (green = precise position) -----
  const satSvg = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 7 9 3 5 7l4 4"/><path d="m17 11 4 4-4 4-4-4"/><path d="m8 12 4 4 6-6-4-4Z"/><path d="m16 8 3-3"/><path d="M9 21a6 6 0 0 0-6-6"/></svg>';
  const PRECISE = 10, OK = 30;   // metres: green / yellow
  /* corner photos: up to 4 extra photos laid over the corners of the obstacle photo (r.insets = { tl, tr, bl, br: blobId }) */
  const CORNERS = [['tl', 'Sol üst'], ['tr', 'Sağ üst'], ['bl', 'Sol alt'], ['br', 'Sağ alt']];
  async function insetHtml(r) {
    let h = '';
    for (const [k] of CORNERS) {
      const b = (r.insets || {})[k]; if (!b) continue;
      const x = await viewUrl(b); if (!x) continue;
      h += `<img src="${x}" alt="" style="position:absolute;inset:auto;${k[0] === 't' ? 'top' : 'bottom'}:3%;${k[1] === 'l' ? 'left' : 'right'}:3%;width:30%;height:auto;aspect-ratio:4/3;object-fit:cover;border:2px solid #fff;box-shadow:0 1px 4px #0006">`;
    }
    return h;
  }
  function insetSheet(sv, r, read) {
    const ins = r.insets || {};
    sheet(`${r.no} · Detay Fotoğrafları (en fazla 4, ana Fotoğrafın köşelerine yerleşir)`, CORNERS.map(([k, l]) => ({
      label: `${l}${ins[k] ? ' · tanımlı (değiştir / kaldır)' : ''}`, cls: ins[k] ? '' : 'pri',
      run: () => sheet(`${r.no} · ${l} Köşe Detay Fotoğrafı`, [
        { label: 'Fotoğraf Çek', icon: camSvg, cls: 'red', run: async () => { if (read) read(); await DB.putSurvey(sv); go(`#/cam/${sv.id}?inset=${r.id}:${k}`); } },
        { label: 'Galeriden Seç', icon: imgSvg, file: true, run: async f => { if (read) read(); r.insets = r.insets || {}; await DB.delBlob(r.insets[k]); r.insets[k] = await DB.putBlob(await to43(f)); await DB.putSurvey(sv); V.record(sv.id, r.id); } },
        ...(ins[k] ? [{ label: 'Kaldır', run: async () => { if (read) read(); await DB.delBlob(r.insets[k]); delete r.insets[k]; await DB.putSurvey(sv); V.record(sv.id, r.id); } }] : []),
      ]),
    })));
  }
  V.camera = async (id, q) => {
    q = q || {};
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    const recs = orderedRecords(sv), bp = sv.bypassParent && recs.find(r => r.id === sv.bypassParent);
    const infoParent = q.info ? recs.find(r => r.id === q.info) : null, target = q.replace ? sv.records.find(r => r.id === q.replace) : null;
    const extraFor = q.extra ? recs.find(r => r.id === q.extra) : null;   // extra photos: camera stays open, shot after shot
    const [insId, insPos] = (q.inset || '').split(':'), insetFor = insId ? sv.records.find(r => r.id === insId) : null;
    let shots = 0;
    const back = insetFor ? `#/r/${sv.id}/${insetFor.id}` : target ? `#/r/${sv.id}/${target.id}` : infoParent ? `#/r/${sv.id}/${infoParent.id}` : extraFor ? `#/r/${sv.id}/${extraFor.id}` : `#/s/${sv.id}`;
    document.body.style.background = '#000';
    $app.innerHTML = `<div style="flex:1;min-height:0;display:flex;background:#000;color:#fff;position:relative">
      <div style="flex:1;min-width:0;display:flex;align-items:center;justify-content:center;padding:12px">
        <div id="vf" style="position:relative;height:100%;aspect-ratio:4/3;max-width:100%;background:#111;overflow:hidden;border-radius:6px">
          <video id="vid" playsinline muted autoplay style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>
          <div style="position:absolute;inset:0;pointer-events:none;background:linear-gradient(#fff3,#fff3) 33.33% 0/1px 100% no-repeat,linear-gradient(#fff3,#fff3) 66.66% 0/1px 100% no-repeat,linear-gradient(#fff3,#fff3) 0 33.33%/100% 1px no-repeat,linear-gradient(#fff3,#fff3) 0 66.66%/100% 1px no-repeat"></div>
          <div id="cmsg" style="position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;padding:24px;font-size:15px;color:#E5E7EB"></div>
          ${extraFor ? `<span class="tag" style="position:absolute;left:12px;top:12px;font-size:13px;background:#fff;color:#111">${extraFor.no} · ek fotoğraf: <b id="xc">0</b></span>`
            : insetFor ? `<span class="tag" style="position:absolute;left:12px;top:12px;font-size:13px;background:#fff;color:#111">${insetFor.no} · köşe fotoğrafı (${(CORNERS.find(c => c[0] === insPos) || [, ''])[1]})</span>`
            : target ? `<span class="tag" style="position:absolute;left:12px;top:12px;font-size:13px;background:#fff;color:#111">${target.no} · fotoğrafı değiştir</span>`
            : infoParent ? `<span class="tag sub" style="position:absolute;left:12px;top:12px;font-size:13px">${infoParent.no} → INFO</span>`
            : bp ? `<span class="tag sub" style="position:absolute;left:12px;top:12px;font-size:13px">${bp.no} BYPASS</span>` : ''}
        </div>
      </div>
      <div style="width:180px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:16px 12px">
        <div id="sat" style="${extraFor ? 'visibility:hidden;' : ''}display:flex;flex-direction:column;align-items:center;gap:4px;color:#9CA3AF;font-size:12px;text-align:center;min-height:70px">${satSvg}<span id="sact">Konum aranıyor…</span></div>
        <button id="shut" aria-label="Fotoğraf Çek" style="width:96px;height:96px;border-radius:50%;border:5px solid #fff;background:transparent;padding:0;display:flex;align-items:center;justify-content:center"><span style="width:76px;height:76px;border-radius:50%;background:#fff;display:block"></span></button>
        <div style="display:flex;flex-direction:column;gap:10px;width:100%">
          <label class="btn sm" style="background:#1F2937;color:#fff;border-color:#374151;cursor:pointer">${imgSvg} Galeriden Seç<input class="hid" type="file" accept="image/*" id="cgal" multiple></label>
          <button class="btn sm" id="cclose" style="${extraFor ? 'background:#22C55E;border-color:#22C55E;color:#06260F' : 'background:#1F2937;color:#fff;border-color:#374151'}">${extraFor ? 'Tamamla · Seç' : 'Kapat'}</button>
        </div>
      </div></div>`;
    const vid = document.getElementById('vid'), msg = document.getElementById('cmsg'), sat = document.getElementById('sat'), sact = document.getElementById('sact');
    let stream = null, busy = false;
    const paint = () => {
      const f = GPS.fresh(8000);
      const col = GPS.err ? '#F87171' : !f ? '#9CA3AF' : f.acc <= PRECISE ? '#22C55E' : f.acc <= OK ? '#FACC15' : '#F97316';
      sat.style.color = col;
      sact.textContent = GPS.err === 'izin' ? 'Konum izni verilmedi' : GPS.err === 'yok' ? 'Konum belirlenemedi' : !f ? 'Konum belirleniyor…' : f.acc <= PRECISE ? `Konum hassasiyeti ±${Math.round(f.acc)} m` : `±${Math.round(f.acc)} m`;
    };
    if (!extraFor && !insetFor) { GPS.last = null; GPS.on(paint); paint(); }
    const tick = setInterval(paint, 2000);
    const stop = () => { clearInterval(tick); GPS.off(); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; document.body.style.background = ''; window.removeEventListener('hashchange', stop); };
    window.addEventListener('hashchange', stop);
    const fallback = text => { msg.style.display = 'flex'; msg.innerHTML = `<div style="display:flex;flex-direction:column;gap:14px;align-items:center"><span>${text}</span><label class="btn red" style="cursor:pointer">${camSvg} Cihazın Kamera Uygulamasıyla Çek<input class="hid" type="file" accept="image/*" capture="environment" id="cnat"></label></div>`;
      document.getElementById('cnat').onchange = e => e.target.files[0] && save(e.target.files[0]); };
    async function save(blob, fromGallery, fromCam) {
      if (extraFor) {   // keep shooting; each photo is kept as a candidate for this obstacle
        const rr = sv.records.find(x => x.id === extraFor.id);
        rr.extras = rr.extras || []; rr.extras.push(await DB.putBlob(await to43(blob)));
        await DB.putSurvey(sv); shots += 1; document.getElementById('xc').textContent = shots; return;
      }
      if (busy) return; busy = true;
      const ready = !fromGallery && fromCam;
      if (insetFor) {   // a corner photo: no position, back to the obstacle
        stop(); insetFor.insets = insetFor.insets || {}; await DB.delBlob(insetFor.insets[insPos]);
        insetFor.insets[insPos] = await DB.putBlob(ready ? blob : await to43(blob)); await DB.putSurvey(sv); return go(back);
      }   // camera shots are already cropped 4:3 at final size
      const pos = GPS.fresh(8000);            // no waiting: without a fresh fix the position follows in the background
      if (pos) await placeLate(pos);          // an earlier photo still waiting gets this fix first (keeps the KM order)
      stop();
      if (target) {   // replace the photo, keep the record's position (fill it in if it had none)
        await DB.delBlob(target.photoId); forget(target.photoId);
        target.photoId = await DB.putBlob(ready ? blob : await to43(blob)); target.pendingImage = null;
        if (target.latDec == null && pos) { target.latDec = pos.lat; target.lonDec = pos.lon; target.lat = Geo.dms(pos.lat, true); target.lon = Geo.dms(pos.lon, false); }
        await DB.putSurvey(sv); return go(back);
      }
      if (infoParent) return createRecord(sv, { file: blob, ready, parent: infoParent, flag: 'INFO', name: infoParent.obstacle === 'Satellite View' ? 'Satellite View' : '' });
      createRecord(sv, { file: blob, ready, pos: fromGallery ? null : pos, useGps: false, late: !fromGallery && !pos, parent: bp || null, flag: bp ? 'BYPASS' : '' });
    }
    document.getElementById('shut').onclick = async () => {
      if (!stream || !vid.videoWidth) return;
      /* the shot is the preview frame (1920×1440): instant, no waiting after the shutter. Full camera resolution
         (taking several seconds on the MatePad) is available with "Cihazın kamera uygulamasıyla çek". */
      const w = vid.videoWidth, h = vid.videoHeight; let cw = w, ch = w * 3 / 4; if (ch > h) { ch = h; cw = h * 4 / 3; }
      const c = document.createElement('canvas'); c.width = Math.min(PHOTO_W, Math.round(cw)); c.height = Math.round(c.width * 3 / 4);
      c.getContext('2d').drawImage(vid, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, c.width, c.height);
      document.getElementById('vf').style.outline = '4px solid #fff'; setTimeout(() => { const v = document.getElementById('vf'); if (v) v.style.outline = ''; }, 150);
      c.toBlob(b => save(b, false, true), 'image/jpeg', PHOTO_Q);
    };
    document.getElementById('cgal').onchange = async e => {
      const fs = [...e.target.files]; if (!fs.length) return;
      if (!extraFor && !target && !infoParent && !insetFor) { stop(); return addPhotos(sv, fs); }   // new obstacles: position from each photo
      if (extraFor) { for (const f of fs) await save(f, false); return; }
      save(fs[0], false);
    };
    document.getElementById('cclose').onclick = () => go(extraFor && shots ? back + '?pick=1' : back);
    // buttons are wired first, so the gallery works while the camera permission is still being asked
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      vid.srcObject = stream; await vid.play().catch(() => {});
    } catch (e) { fallback(e && e.name === 'NotAllowedError' ? 'Kamera erişim izni verilmedi.' : 'Kamera başlatılamadı.'); }
  };

  // ----- add record: pick type, take photo -----
  V.add = async (id, q) => {
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    const recs = orderedRecords(sv), mode = q.mode || 'photo';
    const mains = recs.filter(r => !r.parentId);
    let parent = q.parent ? recs.find(r => r.id === q.parent) : mode === 'sat' ? mains[mains.length - 1] : (sv.bypassParent ? recs.find(r => r.id === sv.bypassParent) : null);
    if (parent && parent.parentId) parent = recs.find(r => r.id === parent.parentId);
    const flag = q.parent || (mode === 'sat' && parent) ? (q.flag || 'INFO') : (parent ? 'BYPASS' : '');
    const custom = [...new Set(sv.records.map(r => r.obstacle).filter(t => !TYPES.includes(t)))];
    let type = mode === 'sat' ? 'Satellite View' : flag === 'INFO' ? 'Satellite View' : null, all = false, customName = '';
    const title = mode === 'sat' ? 'Uydu Görüntüsü Ekle' : mode === 'nophoto' ? 'Fotoğrafsız Engel Kaydı' : parent ? `Yeni Engel · ${parent.no}-… ${flag}` : 'Yeni Engel Ekle';
    const draw = () => {
      const list = all ? TYPES : QUICK.concat(['Satellite View', 'Drone View']);
      $app.innerHTML = `${bar(title, `#/s/${sv.id}`, parent && mode !== 'sat' ? `<span class="tag sub">${parent.no} · ${esc(OL(parent.obstacle))} → ${flag}</span>` : '')}
      <div class="split">
        <div class="pane">
          <div class="sec">Engel Tipi</div>
          <div class="chips">${[...new Set(list.concat(custom))].map(t => `<button class="chip ${t === type ? 'on' : ''}" data-type="${esc(t)}">${esc(OL(t))}</button>`).join('')}
            ${all ? '' : '<button class="chip" data-all="1">Tüm Tipler…</button>'}<button class="chip dash" data-custom="1">+ Özel Engel Tanımı</button></div>
          <label class="f" id="cw" style="${customName ? '' : 'display:none'}">Engel Tanımı (raporda OBSTACLE hücresinde yer alır)<input id="ct" value="${esc(customName)}" placeholder="Örn. Industrial Area Gate"></label>
          ${mode === 'photo' ? '<div class="hint">Engel tipi seçilmeden de kayıt alınabilir; tip, kayıt ekranında atanabilir.</div>' : ''}
        </div>
        <div class="pane">
          ${mode === 'nophoto' ? `<div class="sec">Fotoğrafsız kayıt</div><span class="hint">Konum ve KM şu anki GPS'ten alınır. Fotoğrafı sonradan da ekleyebilirsin.</span>
              <button class="btn red" id="nop" style="min-height:90px;font-size:18px">Kaydı oluştur</button>`
            : mode === 'sat' ? `<div class="sec">Uydu / drone görüntüsü</div>
              ${mains.length ? `<label class="f">Hangi engele ait?<select id="par">${mains.slice().reverse().map(m => `<option value="${m.id}" ${parent && parent.id === m.id ? 'selected' : ''}>${m.no} · ${esc(OL(m.obstacle))}</option>`).join('')}</select></label>
                <span class="hint">Seçili engelin altına INFO kaydı olarak eklenir; konum ve KM bilgisi ana engelden alınır.</span>` : '<span class="hint">Henüz engel yok; ilk kayıt olarak eklenecek.</span>'}
              <button class="btn red" id="satp" style="min-height:90px;font-size:18px">${imgSvg} Boş uydu kaydı oluştur</button>
              <span class="hint">Fotoğraf çekilmez. Kayıt boş bir görselle oluşur; simülasyon görüntüsünü ofiste engel ekranındaki "Fotoğraf Ekle" ile eklersiniz.</span>`
            : `<div class="sec">Fotoğraf</div>
              <label class="btn red" style="min-height:110px;font-size:20px">${camSvg} Fotoğraf çek<input class="hid" type="file" accept="image/*" capture="environment" id="cam"></label>
              <label class="btn" style="min-height:64px">${imgSvg} Galeriden seç<input class="hid" type="file" accept="image/*" id="gal"></label>`}
          <div class="hint" id="pos"></div>
        </div>
      </div>`;
      const ct = document.getElementById('ct'), par = document.getElementById('par');
      ct.oninput = () => { customName = ct.value; };
      if (par) par.onchange = () => { parent = recs.find(r => r.id === par.value); };
      $app.onclick = e => {
        const t = e.target.closest('[data-type]');
        if (t) { type = t.dataset.type; customName = ''; draw(); return; }
        if (e.target.closest('[data-all]')) { all = true; draw(); return; }
        if (e.target.closest('[data-custom]')) { document.getElementById('cw').style.display = ''; ct.focus(); type = null; $app.querySelectorAll('.chip.on').forEach(c => c.classList.remove('on')); }
      };
      const make = async (file, useGps) => {
        toast('Kaydediliyor…');
        const name = (ct.value || '').trim() || type || 'Road Condition';
        const rec = { id: DB.uid(), parentId: parent ? parent.id : null, flag, obstacle: name, t: Date.now(), fields: {}, heights: [], remarks: '', actions: '', highlight: null, actionAuto: true, overlays: [], ann: [] };
        const own = name && !Catalog.def(name) && !['Satellite View', 'Drone View'].includes(name);
        if (TD(name).heights || own) rec.heights = [{ label: LAY.heightLabels[0] || 'H', value: null }];
        if (TD(name).widths || own) rec.widths = [{ label: LAY.widthLabels[0] || 'W', value: null }];
        if (file) { rec.photoId = await DB.putBlob(await to43(file)); rec.aspect = 4 / 3; }
        const pos = useGps ? await GPS.current() : null;
        if (pos) {
          rec.latDec = pos.lat; rec.lonDec = pos.lon; rec.acc = pos.acc;
        } else if (parent) { rec.latDec = parent.latDec; rec.lonDec = parent.lonDec; }
        if (rec.latDec != null) { rec.lat = Geo.dms(rec.latDec, true); rec.lon = Geo.dms(rec.lonDec, false); }
        if (PHRASES[name] && PHRASES[name].length === 1 && !/[%{]/.test(PHRASES[name][0]) && !/Overhead|Bridge|Culvert/.test(name)) rec.remarks = PHRASES[name][0];
        sv.records.push(rec); sv.selected = rec.id; await DB.putSurvey(sv); 
        go(`#/r/${sv.id}/${rec.id}`);
      };
      const cam = document.getElementById('cam'), gal = document.getElementById('gal'), nop = document.getElementById('nop');
      if (cam) cam.onchange = e => e.target.files[0] && make(e.target.files[0], true);
      if (gal) gal.onchange = e => e.target.files[0] && make(e.target.files[0], mode !== 'sat' && !(flag === 'INFO'));
      if (nop) nop.onclick = () => make(null, true);
      const satp = document.getElementById('satp');
      if (satp) satp.onclick = () => createRecord(sv, { parent, flag: parent ? 'INFO' : '', name: 'Satellite View', pending: 'sat' });
      const f = GPS.fresh(), pe = document.getElementById('pos');
      if (mode !== 'sat') pe.textContent = f ? `Konum belirlendi: ${Geo.dms(f.lat, true)} · ${Geo.dms(f.lon, false)} (±${Math.round(f.acc)} m)` : 'Konum belirleniyor… Kayıt sırasında yeniden denenecek.';
    };
    draw();
  };

  // ----- record form: photo on the left, details on the right -----
  V.record = async (id, rid, q) => {
    q = q || {};
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    const recs = orderedRecords(sv); archivedRecords(sv);
    const r = sv.records.find(x => x.id === rid); if (!r) return go(`#/s/${id}`);
    const par = r.parentId && sv.records.find(x => x.id === r.parentId), inArc = !!(r.archived || (par && par.archived));
    if (sv.selected !== r.id) { sv.selected = r.id; }
    const st = settingsOf(sv), refs = R.refs(st);
    const u = await viewUrl(r.photoId), INS = await insetHtml(r);
    r.extras = r.extras || [];
    const thumbs = [];   // [blobId, url] — the photo used in the report first, then the extra shots
    for (const b of [r.photoId, ...r.extras].filter(Boolean)) thumbs.push([b, await thumbUrl(b)]);
    const isOH = /^Overhead/.test(r.obstacle), isBr = r.obstacle === 'Bridge', isCu = r.obstacle === 'Culvert';
    let OWN = [];
    const textKey = isOH ? 'actions' : 'remarks', isSlope = /^(In|De)clination$/.test(r.obstacle);
    const limit = () => { if (r.obstacle === 'Overhead Structure') return refs.min; const c = R.lineClass(r.fields.type); return c ? refs[c] : refs.LV; };
    const draw = () => {
      const sug = R.suggest(r, st), auto = sug.highlight, cur = r.highlight;
      const lim = limit();
      const hrow = (h, i) => {
        const v = pn(h.value), cls = st.general || v == null ? '' : v < lim ? 'bad' : 'ok';
        const opts = LAY.heightLabels;
        return `<div class="hrow ${cls}"><select class="lab" data-hl="${i}" aria-label="Yükseklik Etiketi" style="width:84px;padding:8px;border:1px solid ${h.label ? 'var(--line2)' : 'var(--red)'};border-radius:8px;font-size:16px;font-weight:600;background:var(--card2)">
            <option value="" ${h.label ? '' : 'selected'}>Seç</option>${opts.map(o => `<option ${o === h.label ? 'selected' : ''}>${o}</option>`).join('')}</select><input data-hv="${i}" inputmode="decimal" value="${esc(fmt(h.value))}" placeholder="m" aria-label="Yükseklik (m)">
          <span style="flex:1;font-size:13px;font-weight:600;color:${cls === 'bad' ? 'var(--badtx)' : 'var(--oktx)'}">${st.general || v == null ? '' : v < lim ? fmt(lim - v, 2) + ' m eksik' : 'Uygun'}</span>
          ${r.heights.length > 1 ? `<button class="btn sm" data-hdel="${i}" aria-label="Sil">×</button>` : ''}</div>
          ${r.heights.length > 1 ? `<div class="hrem"><input data-hr="${i}" value="${esc(h.remark || '')}" placeholder="${esc(h.label || 'H' + (i + 1))} remark: yaz ya da listeden seç" aria-label="${esc(h.label || 'H')} remark">
            <select data-hrs="${i}" aria-label="Hazır Remark"><option value="">Seç…</option>${(PHRASES[r.obstacle] || []).map((t, j) => `<option value="${j}">${esc(phShow(t).length > 70 ? phShow(t).slice(0, 68) + '…' : phShow(t))}</option>`).join('')}</select></div>` : ''}`;   // H1, H2…: each its own remark (report: one line each)
      };
      const sub = SUB[r.obstacle];
      const cw = st.general ? null : pn((sv.project.cargo || {}).width);
      const wrow = (w, i) => {
        const v = pn(w.value), cls = cw == null || v == null ? '' : v < cw ? 'bad' : 'ok';
        return `<div class="hrow ${cls}"><select class="lab" data-wl="${i}" aria-label="Genişlik Etiketi" style="width:84px;padding:8px;border:1px solid ${w.label ? 'var(--line2)' : 'var(--red)'};border-radius:8px;font-size:16px;font-weight:600;background:var(--card2)">
            <option value="" ${w.label ? '' : 'selected'}>Seç</option>${LAY.widthLabels.map(o => `<option ${o === w.label ? 'selected' : ''}>${o}</option>`).join('')}</select>
          <input data-wv="${i}" inputmode="decimal" value="${esc(fmt(w.value))}" placeholder="m" aria-label="Genişlik (m)">
          <span style="flex:1;font-size:13px;font-weight:600;color:${cls === 'bad' ? 'var(--badtx)' : 'var(--oktx)'}">${cls === 'bad' ? fmt(cw - v, 2) + ' m dar' : cls === 'ok' ? 'Uygun' : ''}</span>
          <button class="btn sm" data-wdel="${i}" aria-label="Sil">×</button></div>`;
      };
      const sw = (key, name, col, on) => `<button class="sw ${on ? 'on' : ''}" data-col="${key}"><i style="background:${col}"></i>${name}</button>`;
      $app.innerHTML = `${bar(OL(r.obstacle) || 'Yeni Engel', `#/s/${sv.id}`, `${inArc ? '<span class="tag warn" style="font-size:13px">Arşivde · rapora dahil edilmez</span>' : ''}<span class="tag ${r.flag ? 'sub' : ''}" style="font-size:13px;${r.flag ? '' : 'background:var(--sel);color:var(--navy)'}">${r.no}${r.flag ? ' ' + r.flag : ''}</span>`)}
      <div class="split rec3">
        <div class="pane">
          <div class="photo">${u ? `<img src="${u}" alt="">${INS}` : r.pendingImage ? `<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#fff;font-size:15px">${imgSvg}Uydu / simülasyon görüntüsü ofiste eklenecek</div>` : ''}${annHtml(r.ann || [], -1)}
            <button class="btn sm" data-go="#/a/${sv.id}/${r.id}" style="position:absolute;right:10px;bottom:10px">İşaretle</button>
            <button class="btn sm" id="rep" style="position:absolute;left:10px;bottom:10px">${u ? 'Değiştir' : 'Fotoğraf ekle'}</button>
            ${u ? `<button class="btn sm" id="orig" style="position:absolute;right:10px;top:10px" title="Fotoğrafı tam çözünürlükte inceleyin">🔍 Orijinal</button>` : ''}</div>
          ${u ? `<div class="thumbs" aria-label="Engele ait Fotoğraflar">${thumbs.map(([b, x]) => `<button class="th ${b === r.photoId ? 'on' : ''}" data-pick="${b}"><img src="${x}" alt="">${b === r.photoId ? '<span class="use">RAPORDA</span>' : ''}</button>`).join('')}
            <button class="th add" id="xadd">${camSvg}<span>Ek fotoğraf</span></button></div>` : ''}
          <div class="loc"><div class="g3">
            <label class="f">KM<input id="km" inputmode="decimal" value="${r.kmManual != null ? esc(fmt(r.kmManual, 3)) : ''}" placeholder="Otomatik"></label>
            <label class="f">Enlem<input id="la" inputmode="decimal" value="${r.latDec == null ? '' : r.latDec.toFixed(6)}"></label>
            <label class="f">Boylam<input id="lo" inputmode="decimal" value="${r.lonDec == null ? '' : r.lonDec.toFixed(6)}"></label></div>
            <div class="row" style="justify-content:space-between;gap:8px"><span class="hint" id="lochint">${LATE.job && LATE.job.recId === r.id ? '<b style="color:var(--warntx)">Konum belirleniyor… Belirlendiğinde otomatik olarak işlenecek</b>' : r.lat ? esc(r.lat) + ' · ' + esc(r.lon) : 'Konum belirlenemedi; manuel olarak girilebilir'}</span><a id="maplink" class="btn sm maplink" target="_blank" rel="noopener" href="${r.latDec != null ? mapsUrl(r.latDec, r.lonDec) : '#'}" style="${r.latDec != null ? '' : 'display:none'}" aria-label="Konumu Google Haritalar'da görüntüle" title="Google Haritalar'da görüntüle">${pinSvg}</a><button class="btn sm" id="here">Konumu Yeniden Belirle</button></div></div>
          <div class="g3"><button class="btn grn sm" id="infq">+ Info</button>
            <button class="btn grn sm" id="simq">+ Simülasyon</button>
            ${r.parentId ? '' : `<button class="btn grn sm" id="bypq">+ Bypass</button>`}</div>
          ${u ? `<button class="btn sm" id="insq">${imgSvg} Engel için ek fotoğraf (köşeye) · ${Object.values(r.insets || {}).filter(Boolean).length}/4</button>` : ''}
        </div>
        <div class="pane">
          <div class="sec" style="${r.obstacle ? '' : 'color:var(--badtx)'}">${r.obstacle ? 'Engel Tipi' : 'Engel tipini seçin'}</div>
          <div class="chips" id="tys">${[...new Set(TYPES.concat(sv.records.map(x => x.obstacle)).filter(Boolean))].map(t => `<button class="chip ${t === r.obstacle ? 'on' : ''}" data-type="${esc(t)}" style="min-height:40px;padding:8px 13px;font-size:14px">${esc(OL(t))}</button>`).join('')}
            <button class="chip dash" data-tcustom="1" style="min-height:40px;padding:8px 13px;font-size:14px">+ Özel Engel Tanımı</button></div>
          <label class="f" id="cnw" style="display:none">Engel Tanımı (raporda OBSTACLE hücresinde yer alır)<input id="cnv" placeholder="Örn. Industrial Area Gate"></label>
          ${sub ? `<div class="sec">${esc(TD(r.obstacle).subLabel || 'Type')}</div>
            <div class="chips">${sub.map(t => `<button class="chip ${r.fields.type === t ? 'on' : ''}" data-sub="${esc(t)}">${esc(t.replace(' Powerline', ''))}</button>`).join('')}</div>
            <label class="f">Tip metni (raporda yazılacak)<input id="tt" value="${esc(r.fields.type || '')}" placeholder="Örn. 2x Low Voltage Powerline"></label>` : ''}
          ${TD(r.obstacle).nameField || TD(r.obstacle).spansField ? `<div class="g2">${TD(r.obstacle).nameField ? `<label class="f">${esc(TD(r.obstacle).nameField)}<input id="bn" value="${esc(r.fields.name || '')}" placeholder="Unidentified"></label>` : ''}${TD(r.obstacle).spansField ? `<label class="f">${esc(TD(r.obstacle).spansField)}<input id="sp" value="${esc(r.fields.spans || '')}" placeholder="Örn. 7x16m"></label>` : ''}</div>` : ''}
        </div>
        <div class="pane">
          ${isOH && !st.general && !st.minHeight ? `<div class="note w">Taşıma yüksekliği girilmemiş; kontrol için "Etüt Bilgileri"nden yüksekliği gir.</div>` : ''}
          ${isOH || TD(r.obstacle).heights || (r.heights || []).length ? `<div class="sec">Yükseklikler${st.general ? '' : ' · Sınır Değer ' + fmt(lim, 2) + ' m'}</div>${(r.heights || []).map(hrow).join('')}<button class="btn dash sm" id="hadd">+ Yükseklik ekle</button>` : r.obstacle ? '<button class="btn dash sm" id="hadd">+ Yükseklik Ölçüsü (H) Ekle</button>' : ''}
          ${r.obstacle === 'Curve' ? `<div class="sec">Viraj yönü</div><div class="g2">${CURVES.map((c, i) => `<button class="chip ${r.remarks === c ? 'on' : ''}" data-curve="${i}" style="border-radius:12px">${i ? 'Left curve' : 'Right curve'}</button>`).join('')}</div>` : ''}
          ${r.obstacle ? `${(r.widths || []).length ? `<div class="sec">Genişlik Ölçüleri${cw ? ' · yük ' + fmt(cw, 2) + ' m' : ''}</div>${r.widths.map(wrow).join('')}` : ''}<button class="btn dash sm" id="wadd">+ Genişlik (W) ekle</button>` : ''}
          <label class="f">${isOH ? 'Actions' : 'Remarks'}${isOH && r.actionAuto && !st.general ? ' (otomatik önerildi, düzenlenebilir)' : ''}<textarea id="tx" rows="3">${esc(r[textKey] || '')}</textarea></label>
          ${(() => { const own = ownPhrases(sv, r.obstacle, textKey); OWN = own; return own.length ? `<div class="sec" style="margin-top:2px">Bu etütte yazdıkların</div><div class="chips">${own.slice(0, 3).map((t, i) => `<button class="chip own ${r[textKey] === t ? 'on' : ''}" style="font-size:13px;border-radius:10px;text-align:left;min-height:40px;padding:8px 12px" data-own="${i}">${esc(t)}</button>`).join('')}${own.length > 3 ? `<button class="chip dash" id="ownall" style="font-size:13px;border-radius:10px;min-height:40px">Tümü (${own.length})</button>` : ''}</div>` : ''; })()}
          ${(PHRASES[r.obstacle] || []).length ? `<div class="chips">${PHRASES[r.obstacle].slice(0, isSlope ? 99 : 4).map((p, i) => `<button class="chip ${isSlope && r[textKey] === p ? 'on' : ''}" style="font-size:13px;border-radius:10px;text-align:left;min-height:40px;padding:8px 12px${isSlope ? ';min-width:58px;justify-content:center;font-weight:600' : ''}" data-ph="${i}">${esc(isSlope ? phLabel(p) : phShow(p))}</button>`).join('')}${!isSlope && PHRASES[r.obstacle].length > 4 ? `<button class="chip dash" id="phall" style="font-size:13px;border-radius:10px;min-height:40px">Tüm Hazır Cümleler (${PHRASES[r.obstacle].length})</button>` : ''}</div>` : ''}
          <div class="row" style="justify-content:space-between"><span class="sec">REMARKS Risk Rengi</span>${auto ? `<span class="tag warn">Otomatik: ${COLNAME[auto]}</span>` : ''}</div>
          <div style="display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px">
            ${sw('auto', 'Otomatik', auto ? COLORS.find(c => c[0] === auto)[2] : '#fff', cur == null)}${sw('none', 'Yok', '#fff', cur === 'none')}
            ${COLORS.map(c => sw(c[0], c[1], `linear-gradient(180deg,#fff,${c[2]},#fff)`, cur === c[0])).join('')}</div>
        </div>
      </div>
      <div class="foot"><button class="btn dash" id="del" style="min-width:0;color:var(--badtx)">Kaydı Sil</button>
        ${par && par.archived ? '' : `<button class="btn" id="arc" style="min-width:0">${r.archived ? 'Etüde Geri Al' : `${esc(sv.project.start.name)} - ${esc(sv.project.end.name)} Arşivine Taşı`}</button>`}<span style="flex:1"></span><button class="btn" id="cancel">${r.obstacle ? 'İptal' : 'Kaydı İptal Et'}</button><button class="btn pri" id="ok">Kaydet</button></div>`;
      bind();
    };
    const read = () => {
      const g = i => document.getElementById(i);
      r.kmManual = pn(g('km').value);   // empty = worked out from the route when the report is made
      const la = pn(g('la').value), lo = pn(g('lo').value);
      if (la != null && lo != null) { r.latDec = la; r.lonDec = lo; r.lat = Geo.dms(la, true); r.lon = Geo.dms(lo, false); }
      if (g('tt')) r.fields.type = g('tt').value.trim();
      if (g('bn')) r.fields.name = g('bn').value.trim();
      if (g('sp')) r.fields.spans = g('sp').value.trim();
      document.querySelectorAll('[data-hv]').forEach(i => { r.heights[i.dataset.hv].value = pn(i.value); });
      document.querySelectorAll('[data-hl]').forEach(i => { r.heights[i.dataset.hl].label = i.value; });
      document.querySelectorAll('[data-hr]').forEach(i => { const h = r.heights[i.dataset.hr]; if (h) h.remark = i.value.trim(); });
      document.querySelectorAll('[data-wv]').forEach(i => { r.widths[i.dataset.wv].value = pn(i.value); });
      document.querySelectorAll('[data-wl]').forEach(i => { r.widths[i.dataset.wl].label = i.value; });
      const tx = g('tx').value;
      if (tx !== (r[textKey] || '')) { r[textKey] = tx; if (isOH) r.actionAuto = false; }
    };
    const autoAct = () => { if (isOH && r.actionAuto) { const s = R.suggest(r, st); if (s.action) r.actions = s.action; } };
    const bind = () => {
      const g = i => document.getElementById(i);
      document.querySelectorAll('[data-hv]').forEach(i => i.addEventListener('change', () => { read(); autoAct(); draw(); }));
      if (g('tt')) g('tt').addEventListener('change', () => { read(); autoAct(); draw(); });
      const setType = t => { read(); r.obstacle = t; r.fields = {}; r.actionAuto = true;
        const own = t && !Catalog.def(t) && !['Satellite View', 'Drone View'].includes(t);   // own type: H and W
        if ((TD(t).heights || own) && !(r.heights || []).length) r.heights = [{ label: LAY.heightLabels[0] || 'H', value: null }];
        if ((WIDTH_TYPES.includes(t) || own) && !(r.widths || []).length) r.widths = [{ label: 'W', value: null }];
        if (!r.remarks && PHRASES[t] && PHRASES[t].length === 1 && !/[%{]/.test(PHRASES[t][0]) && !/Overhead|Bridge|Culvert/.test(t)) r.remarks = PHRASES[t][0];
        /* INFO/BYPASS given the same type as its obstacle (e.g. a bridge's INFO set to Bridge): starts with that obstacle's details and remarks */
        const pa = r.parentId && sv.records.find(x => x.id === r.parentId);
        if (pa && pa.obstacle === t) {
          const cp = v => JSON.parse(JSON.stringify(v == null ? null : v));
          r.fields = cp(pa.fields) || {}; r.heights = cp(pa.heights) || []; r.widths = cp(pa.widths) || [];
          r.remarks = pa.remarks || ''; r.actions = pa.actions || ''; r.highlight = pa.highlight || null; r.actionAuto = pa.actionAuto !== false;
          toast(`${pa.no || 'Ana engel'} kaydının teknik bilgileri ve remark'ı aktarıldı; gerekirse düzenleyebilirsiniz.`);
        }
        DB.putSurvey(sv).then(() => V.record(id, rid)); };
      g('cnv').onchange = () => { if (g('cnv').value.trim()) setType(g('cnv').value.trim()); };
      const infq = g('infq'), bypq = g('bypq'), mainRec = r.parentId ? recs.find(x => x.id === r.parentId) : r;
      const keep = async () => { read(); autoAct(); await DB.putSurvey(sv); };
      infq.onclick = () => sheet(`${mainRec.no} · Info Kaydı Ekle`, [
        { label: 'Fotoğraf Çek', icon: camSvg, cls: 'red', run: async () => { await keep(); go(`#/cam/${sv.id}?info=${mainRec.id}`); } },
        { label: 'Galeriden Seç', icon: imgSvg, file: true, run: async f => { await keep(); createRecord(sv, { file: f, parent: mainRec, flag: 'INFO', name: '' }); } },
      ]);
      if (g('insq')) g('insq').onclick = () => insetSheet(sv, r, read);
      g('simq').onclick = async () => { await keep(); createRecord(sv, { parent: mainRec, flag: 'INFO', name: 'Satellite View', pending: 'sat' }); };
      if (bypq) bypq.onclick = async () => { read(); autoAct(); sv.bypassParent = r.id; await DB.putSurvey(sv); go(`#/cam/${sv.id}`); };
      if (g('hadd')) g('hadd').onclick = () => { read(); (r.heights = r.heights || []).push({ label: '', value: null }); draw(); };
      if (g('wadd')) g('wadd').onclick = () => { read(); r.widths = r.widths || []; r.widths.push({ label: r.widths.length ? '' : 'W', value: null }); draw(); };
      document.querySelectorAll('[data-wv],[data-wl]').forEach(i => i.addEventListener('change', () => { read(); autoW(); draw(); }));
      document.querySelectorAll('[data-hl]').forEach(i => i.addEventListener('change', () => { read(); draw(); }));
      document.querySelectorAll('[data-hrs]').forEach(sel => sel.addEventListener('change', () => { const t = (PHRASES[r.obstacle] || [])[sel.value]; if (t == null) return; const inp = document.querySelector(`[data-hr="${sel.dataset.hrs}"]`); sel.value = '';
        if (hasVars(t)) return fillVars(t, v => { inp.value = v; read(); draw(); });
        inp.value = t; read(); }));
      if (g('orig')) g('orig').onclick = () => showOriginal(r.photoId);
      g('rep').onclick = () => sheet(u ? 'Fotoğrafı Değiştir' : 'Fotoğraf ekle', [
        { label: 'Fotoğraf çek', icon: camSvg, cls: 'red', run: async () => { read(); await DB.putSurvey(sv); go(`#/cam/${sv.id}?replace=${r.id}`); } },
        { label: 'Galeriden seç', icon: imgSvg, file: true, run: async f => { read(); await DB.delBlob(r.photoId); forget(r.photoId); r.photoId = await DB.putBlob(await to43(f)); r.pendingImage = null; await DB.putSurvey(sv); V.record(id, rid); } },
      ]);
      if (g('xadd')) g('xadd').onclick = () => sheet(`${r.no} · Ek Fotoğraf`, [
        { label: 'Seri Çekim', icon: camSvg, cls: 'red', run: async () => { read(); await DB.putSurvey(sv); go(`#/cam/${sv.id}?extra=${r.id}`); } },
        { label: 'Galeriden Çoklu Seçim', icon: imgSvg, file: true, multi: true, run: async fs => { read(); toast('Ekleniyor…'); for (const f of fs) r.extras.push(await DB.putBlob(await to43(f))); await DB.putSurvey(sv); picker(); } },
      ]);
      if (g('arc')) g('arc').onclick = async () => {
        read();
        if (r.archived && !r.parentId) return askPlace(sv, 'Etüde geri alınacak: hangi engelden sonra?', async t => {
          r.archived = false; moveAfter(sv, [r], t); await DB.putSurvey(sv); SELST[sv.id] = { on: false, ids: [], tab: 's' }; toast('Kayıt etüde geri alındı.'); go(`#/s/${sv.id}`);
        });
        r.archived = !r.archived;
        if (r.archived && sv.bypassParent === r.id) sv.bypassParent = null;
        await DB.putSurvey(sv); SELST[sv.id] = { on: false, ids: [], tab: r.archived ? 'a' : 's' };
        toast(r.archived ? 'Kayıt arşive taşındı; rapora dahil edilmez.' : 'Etüde geri alındı'); go(`#/s/${sv.id}`);
      };
      g('here').onclick = async () => { read(); const p = await GPS.current(); if (!p) return toast('Konum belirlenemedi.'); r.latDec = p.lat; r.lonDec = p.lon; r.lat = Geo.dms(p.lat, true); r.lon = Geo.dms(p.lon, false); draw(); };
      g('del').onclick = async e => {
        const b = e.target.closest('button');
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Kaydı ve bağlı alt kayıtları kalıcı olarak silmeyi onaylayın'; return; }
        const gone = sv.records.filter(x => x.id === r.id || x.parentId === r.id);
        for (const x of gone) for (const b of [x.photoId, ...(x.extras || []), ...Object.values(x.insets || {})]) await DB.delBlob(b);
        sv.records = sv.records.filter(x => !gone.includes(x)); if (sv.bypassParent === r.id) sv.bypassParent = null; sv.selected = null;
        await DB.putSurvey(sv); go(`#/s/${sv.id}`);
      };
      g('cancel').onclick = async () => {   // a fresh photo without a type is thrown away; otherwise just leave without saving
        if (!r.obstacle) { for (const b of [r.photoId, ...(r.extras || [])]) await DB.delBlob(b); sv.records = sv.records.filter(x => x.id !== r.id); if (sv.bypassParent === r.id) sv.bypassParent = null; await DB.putSurvey(sv);  }
        go(`#/s/${sv.id}`);
      };
      g('ok').onclick = async () => { read(); if (!r.obstacle) { toast('Lütfen önce engel tipini seçin.'); return; }
        if (isOH && r.heights.some(h => !h.label && h.value != null)) { toast('Her yükseklik ölçüsü için bir etiket seçin (H, H1, H2, HL, HM, HR).'); return; }
        if (isOH) r.heights = r.heights.filter(h => h.label || h.value != null);
        if ((r.widths || []).some(w => !w.label && w.value != null)) { toast('Her genişlik ölçüsü için bir etiket seçin (W, W1, W2).'); return; }
        if (r.widths) r.widths = r.widths.filter(w => w.label || w.value != null); autoAct(); await DB.putSurvey(sv);  go(`#/s/${sv.id}`); };
      $app.onclick = async e => {
        const ty = e.target.closest('[data-type]'), tc = e.target.closest('[data-tcustom]');
        if (ty) return setType(ty.dataset.type);
        if (tc) { document.getElementById('cnw').style.display = ''; document.getElementById('cnv').focus(); return; }
        const pk = e.target.closest('[data-pick]'); if (pk) { read(); return picker(pk.dataset.pick); }
        const s = e.target.closest('[data-sub]'), p = e.target.closest('[data-ph]'), c = e.target.closest('[data-col]'), hd = e.target.closest('[data-hdel]'), nav = e.target.closest('[data-go]');
        if (nav) { read(); await DB.putSurvey(sv); return; }
        if (s) { read(); r.fields.type = s.dataset.sub; autoAct(); draw(); }
        if (p) applyPh(+p.dataset.ph);
        if (e.target.closest('#phall')) { read(); sheet(`${OL(r.obstacle)} · Hazır Cümleler`, PHRASES[r.obstacle].map((t, i) => ({ label: phShow(t), cls: 'phl', run: () => applyPh(i) })).concat(OWN.map(t => ({ label: t, cls: 'phl', run: () => applyOwn(t) })))); }
        const ow = e.target.closest('[data-own]'); if (ow) applyOwn(OWN[+ow.dataset.own]);
        if (e.target.closest('#ownall')) { read(); sheet(`${OL(r.obstacle)} · Bu Etütte Kullanılanlar`, OWN.map(t => ({ label: t, cls: 'phl', run: () => applyOwn(t) }))); }
        if (c) { read(); r.highlight = c.dataset.col === 'auto' ? null : c.dataset.col; draw(); }
        if (hd) { read(); r.heights.splice(hd.dataset.hdel, 1); autoAct(); draw(); }
        const wd = e.target.closest('[data-wdel]'); if (wd) { read(); r.widths.splice(wd.dataset.wdel, 1); draw(); }
        const cv = e.target.closest('[data-curve]'); if (cv) { read(); r.remarks = CURVES[cv.dataset.curve]; draw(); }
      };
    };
    /* full-screen picker: all photos of this obstacle side by side; the one tapped goes into the report */
    async function picker(focus) {
      const all = [r.photoId, ...r.extras].filter(Boolean);
      let chosen = focus && all.includes(focus) ? focus : r.photoId;
      document.querySelectorAll('.picker').forEach(x => x.remove());
      const d = document.createElement('div'); d.className = 'picker'; document.body.appendChild(d);
      const paint = async () => {
        const list = [r.photoId, ...r.extras].filter(Boolean); let h = '';
        for (let i = 0; i < list.length; i++) {
          const b = list[i], x = await viewUrl(b);
          h += `<button class="pc ${b === chosen ? 'on' : ''}" data-c="${b}"><img src="${x}" alt="Fotoğraf ${i + 1}"><span class="lb">${b === chosen ? 'Raporda kullanılacak' : i + 1}</span>${b !== r.photoId ? `<span class="dl" data-del="${b}" role="button" aria-label="Bu Fotoğrafı sil">×</span>` : ''}</button>`;
        }
        d.innerHTML = `<div class="ph-top"><b>${r.no} · ${esc(OL(r.obstacle) || 'Engel')} — Raporda Kullanılacak Fotoğrafı Seçin</b><span style="font-size:13px;color:#D1D5DB">${list.length} Fotoğraf</span></div>
          <div class="ph-grid">${h}</div>
          <div class="ph-foot"><button class="btn" data-x="1" style="background:#1F2937;color:#fff;border-color:#374151">Vazgeç</button>
            <button class="btn" id="pmore" style="background:#1F2937;color:#fff;border-color:#374151">${camSvg} Ek Görüntü Al</button><span style="flex:1"></span>
            <button class="btn pri" id="puse" style="min-width:220px;background:#22C55E;border-color:#22C55E;color:#06260F">Rapor Fotoğrafı Olarak Kullan</button></div>`;
      };
      await paint();
      d.onclick = async e => {
        if (e.target.closest('[data-x]')) return d.remove();
        const del = e.target.closest('[data-del]');
        if (del) {
          if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Sil?'; del.style.width = 'auto'; del.style.padding = '0 10px'; del.style.background = '#B4232A'; return; }
          const b = del.dataset.del; r.extras = r.extras.filter(x => x !== b); await DB.delBlob(b); forget(b);
          if (chosen === b) chosen = r.photoId; await DB.putSurvey(sv); return paint();
        }
        const c = e.target.closest('[data-c]'); if (c) { chosen = c.dataset.c; return paint(); }
        if (e.target.closest('#pmore')) { d.remove(); await DB.putSurvey(sv); return go(`#/cam/${sv.id}?extra=${r.id}`); }
        if (e.target.closest('#puse')) {
          if (chosen !== r.photoId) {   // swap: the old report photo stays as an extra
            r.extras = r.extras.filter(x => x !== chosen); r.extras.unshift(r.photoId); r.photoId = chosen;
            if ((r.ann || []).length) toast('Fotoğraf değiştirildi; işaretlemeleri kontrol edin.');
          }
          await DB.putSurvey(sv); d.remove(); V.record(id, rid);
        }
      };
      window.addEventListener('hashchange', () => d.remove(), { once: true });
    }
    function autoW() {   // width entered and the load width is known: "sufficient" / "not sufficient" — unless the text is the user's own
      const lw = settingsOf(sv).general ? null : pn((sv.project.cargo || {}).width), vals = (r.widths || []).map(w => Number(w.value)).filter(v => v > 0);
      if (!lw || !vals.length || isOH) return;
      const cur = (r.remarks || '').trim();
      if (cur && !['Clearance is sufficient for the planned transport configuration. No mitigation required.', 'Clearance is insufficient for the planned transport configuration. Mitigation measures are required prior to transport.', 'No mitigation required.', W_OK, W_NO, 'Clearance is sufficient for the passage of the convoy.', 'No mitigation required.', 'The clearance is sufficient for planned transportation operation. No action required.', 'The clearance is not sufficient for planned transportation operation.', 'The clearance is sufficient for transport.', 'No action required.'].includes(cur)) return;   // old wording too
      r.remarks = Math.min(...vals) >= lw ? W_OK : W_NO;
    }
    function applyOwn(t) { read(); r[textKey] = t; if (isOH) r.actionAuto = false; draw(); if (document.activeElement) document.activeElement.blur(); }
    function applyPh(i) {   // a standard phrase replaces the text; it never opens the keyboard, except to type the degree in "about %"
      read(); const t = PHRASES[r.obstacle][i];
      if (hasVars(t)) return fillVars(t, v => { r[textKey] = v; if (isOH) r.actionAuto = false; draw(); });
      r[textKey] = t; if (isOH) r.actionAuto = false; draw();
      if (document.activeElement) document.activeElement.blur();
    }
    autoAct(); draw();
    LATE.onfix = rr => {   // position arrived (or gave up) for a photo taken before the GPS had a fix
      const g = i => document.getElementById(i);
      if (!g('la') || !location.hash.includes(rid)) { LATE.onfix = null; if (rr) toast(`${rr.no || ''} konumu belirlendi.`); return; }
      if (!rr) { g('lochint').textContent = 'Konum belirlenemedi. "Konumu Yeniden Belirle" ile tekrar deneyin veya koordinatları manuel girin.'; return; }
      if (rr.id !== r.id) return toast(`${rr.no || ''} konumu alındı`);
      if (g('maplink')) { g('maplink').href = mapsUrl(r.latDec, r.lonDec); g('maplink').style.display = ''; }
      g('la').value = r.latDec.toFixed(6); g('lo').value = r.lonDec.toFixed(6);
      g('lochint').textContent = `${r.lat} · ${r.lon}`; toast(`Konum belirlendi (±${Math.round(r.acc)} m).`);
    };
    if (q.pick) { history.replaceState(null, '', `#/r/${id}/${rid}`); picker(); }
  };

  // ----- most critical obstacles: lowest heights (no cables), lowest widths, cables against their clearance -----
  let CRITF = 'all';
  const KN = { all: 'Tümü', AG: 'AG', OG: 'OG', YG: 'YG', TEL: 'Telefon Hattı', RAIL: 'Demiryolu Haberleşme Hattı', NA: 'Tip seçilmedi' };
  /* cables, most critical first: how much each clears its required jump height (AG/OG/YG reference; telephone and
     railroad communication cables use the AG one); general survey: plain height order */
  function cableRank(sv) {
    const gen = !!sv.project.general, ref = R.refs(settingsOf(sv)), CLS = { LV: 'AG', MV: 'OG', HV: 'YG' };
    const kind = r => { const t = (r.fields && r.fields.type) || ''; return /communication|railroad/i.test(t) ? 'RAIL' : /tele/i.test(t) ? 'TEL' : CLS[R.lineClass(t)] || 'NA'; };
    const cab = dimList(sv, 'heights', r => r.obstacle === 'Overhead Cable').map(x => {
      const k = kind(x.rec), need = gen ? null : ['AG', 'TEL', 'RAIL'].includes(k) ? ref.LV : k === 'OG' ? ref.MV : k === 'YG' ? ref.HV : null;
      return Object.assign(x, { k, need, margin: need != null ? x.value - need : null });
    });
    return gen ? cab : cab.sort((a, b) => (a.margin ?? 1e9) - (b.margin ?? 1e9) || a.value - b.value);
  }
  /* one line per section of the critical obstacles screen, for the survey cards */
  function critSummary(sv) {
    const P = sv.project, cg = P.general ? {} : cargoOf(P);
    const h = dimList(sv, 'heights', r => r.obstacle !== 'Overhead Cable').find(x => x.counted), w = dimList(sv, 'widths').find(x => x.counted), c = cableRank(sv).find(x => x.counted);
    const row = (t, x, low, extra) => `<button class="csum ${low ? 'low' : ''}" ${x ? `data-go="#/r/${sv.id}/${x.rec.id}"` : 'disabled'}><span>${t}</span>${x ? `<b>${fmt(x.value)} m</b><span class="hint">Engel ${esc(x.rec.no)}${x.status === 'bypass' ? ' (bypass)' : x.status === 'info' ? ' (info)' : ''}${extra || ''}</span>` : '<span class="hint">—</span>'}</button>`;
    return `<div class="csums">${row('Kritik Yükseklik', h, h && cg.height && h.value < Number(cg.height))}${row('Kritik Genişlik', w, w && cg.width && w.value < Number(cg.width))}${row('Kablo', c, c && c.margin != null && c.margin < 0, c ? ` · ${KN[c.k]}${c.margin != null ? ` · ${c.margin >= 0 ? '+' : ''}${fmt(Math.round(c.margin * 100) / 100)} m` : ''}` : '')}</div>`;
  }
  V.crit = async id => {
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    const P = sv.project, gen = !!P.general, cg = gen ? {} : cargoOf(P), st = settingsOf(sv), ref = R.refs(st);
    const ST = { route: '', bypass: '<span class="tag sub">BYPASS</span>', info: '<span class="tag ok">INFO</span>', bypassed: '<span class="tag warn">bypass edildi · değerlendirme dışı</span>' };
    const where = x => x.status === 'bypass' ? 'bypass güzergahında' : x.status === 'bypassed' ? 'yük, bu engelin bypass güzergahından geçer' : x.status === 'info' ? 'info kaydı' : 'ana güzergahta';
    const item = (x, top, extra, low) => `<button class="citem ${x.counted ? '' : 'off'} ${top ? 'top' : ''}" data-go="#/r/${sv.id}/${x.rec.id}">
        <span class="cv ${low ? 'low' : ''}">${fmt(x.value)} m</span>
        <span class="ct"><b>${esc(x.rec.no)} · ${esc(OL(x.rec.obstacle) || 'Tip Seçilmedi')}</b>
          <span class="hint">${esc(x.all.map(h => `${h.label || ''} ${fmt(Number(h.value))}`).join(' · '))}${x.rec.fields && x.rec.fields.type ? ' · ' + esc(x.rec.fields.type) : ''} · ${where(x)}</span>${extra || ''}</span>
        <span class="cb">${top ? '<span class="tag bad">KRİTİK</span>' : ''}${ST[x.status]}</span></button>`;
    const col = (list, limit) => { let first = true; return list.map(x => { const top = first && x.counted; if (top) first = false; return item(x, top, '', limit && x.counted && x.value < limit); }).join('') || '<div class="empty">Kayıt yok</div>'; };
    const hs = dimList(sv, 'heights', r => r.obstacle !== 'Overhead Cable'), ws = dimList(sv, 'widths');
    const order = cableRank(sv), cab = order;
    const kinds = ['all', ...['AG', 'OG', 'YG', 'TEL', 'RAIL', 'NA'].filter(k => cab.some(x => x.k === k))];
    if (!kinds.includes(CRITF)) CRITF = 'all';
    const shown = order.filter(x => CRITF === 'all' || x.k === CRITF);
    let firstC = true;
    const cabHtml = shown.map(x => {
      const top = firstC && x.counted; if (top) firstC = false;
      const extra = x.need != null ? `<span class="hint">${KN[x.k]} emniyet mesafesi ${fmt(x.need)} m · fark <b style="color:${x.margin < 0 ? 'var(--badtx)' : 'var(--oktx)'}">${x.margin >= 0 ? '+' : ''}${fmt(Math.round(x.margin * 100) / 100)} m</b></span>`
        : `<span class="hint">${x.k === 'NA' ? 'Hat tipi tanımlanmadı' : KN[x.k]}${gen ? ' · genel etüt: yalnızca yükseklik esas alınır' : ''}</span>`;
      return item(x, top, extra, x.margin != null && x.margin < 0 && x.counted);
    }).join('') || '<div class="empty">Yükseklik ölçüsü girilmiş enerji hattı bulunmuyor</div>';
    // counts: every list's records and how many of them are critical (do not clear the cargo / the safety distance)
    const LH = Number(cg.height) || null, LW = Number(cg.width) || null;
    const kH = LH ? hs.filter(x => x.counted && x.value < LH).length : null, kW = LW ? ws.filter(x => x.counted && x.value < LW).length : null;
    const kC = gen ? (LH ? cab.filter(x => x.counted && x.value < LH).length : null) : cab.filter(x => x.counted && x.margin != null && x.margin < 0).length;
    const nAll = orderedRecords(sv).length, kSum = [kH, kW, kC].filter(v => v != null).reduce((a, b) => a + b, 0);
    const kTxt = v => v == null ? '<span class="hint">yük ölçüsü girilmedi</span>' : `<b style="color:${v ? 'var(--badtx)' : 'var(--oktx)'}">${v}</b>`;
    const cnt = (n, k) => `<div class="ccnt"><span>Toplam <b>${n}</b></span><span>Kritik ${kTxt(k)}</span></div>`;
    $app.innerHTML = `${bar('Kritik Engel Analizi', `#/s/${sv.id}`, minHBox(sv) + cargoBox(P))}
      <div class="ccnt top"><span>Toplam engel <b>${nAll}</b></span><span>Toplam kritik engel <b style="color:${kSum ? 'var(--badtx)' : 'var(--oktx)'}">${kSum}</b></span>
        <span>Kritik H ${kTxt(kH)} / ${hs.length}</span><span>Kritik W ${kTxt(kW)} / ${ws.length}</span><span>Kablo ${kTxt(kC)} / ${cab.length}</span></div>
      <div class="crit3">
        <div class="pane box"><div class="ch"><b>1 · Kritik H</b>${cnt(hs.length, kH)}<span class="hint">Enerji hatları hariç · en düşük açıklıktan en yükseğe · bypass edilen engeller gri</span></div>${col(hs, Number(cg.height) || null)}</div>
        <div class="pane box"><div class="ch"><b>2 · Kritik W</b>${cnt(ws.length, kW)}<span class="hint">Tüm engeller · en dar geçişten en genişe</span></div>${col(ws, Number(cg.width) || null)}</div>
        <div class="pane box"><div class="ch"><b>3 · Kablolar</b>${cnt(cab.length, kC)}<span class="hint">${gen ? 'Genel etüt: en alçaktan en yükseğe' : `Atlama referansına göre en kritikten rahata (AG ${fmt(ref.LV)} · OG ${fmt(ref.MV)} · YG ${fmt(ref.HV)} m)`}</span>
          <div class="chips">${kinds.map(k => `<button class="chip ${CRITF === k ? 'on' : ''}" data-cf="${k}">${KN[k]} · ${k === 'all' ? cab.length : cab.filter(x => x.k === k).length}</button>`).join('')}</div></div>${cabHtml}</div>
      </div>`;
    $app.onclick = e => { const c = e.target.closest('[data-cf]'); if (c) { CRITF = c.dataset.cf; V.crit(id); } };
  };

  // ----- photo annotation -----
  // editor items: {k:'arrow',x,y,w,h,rot} · {k:'text',x,y,w,text} · {k:'line',x1,y1,x2,y2}   (all in 0..1 of the photo)
  function annToOverlays(items, stage) {
    return items.map((o, i) => {
      if (o.k === 'arrow') return { kind: 'sp', geom: 'upArrow', x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot || 0, fill: '#FFFF00' };
      if (o.k === 'text') {
        const el = stage && stage.querySelector(`.ov[data-i="${i}"]`); const hh = el ? el.getBoundingClientRect().height / stage.getBoundingClientRect().height : 0.12;
        return { kind: 'sp', geom: 'rect', x: o.x, y: o.y, w: o.w, h: hh, line: '#FF0000', lw: 1.5, fill: '#FFFFFF', text: [[{ t: o.text || '', b: true, sz: 11, color: '#FF0000' }]] };
      }
      if (o.k !== 'line') return null;   // road arrows and signs: the reports draw them from r.ann
      return { kind: 'cxnSp', x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1), flipH: o.x1 > o.x2, flipV: o.y1 > o.y2, line: '#FF0000', lw: 2.25, head: o.both ? 'triangle' : 'none', tail: 'triangle' };
    }).filter(Boolean);
  }
  V.annotate = async (id, rid) => {
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    const r = sv.records.find(x => x.id === rid); if (!r) return go(`#/s/${id}`);
    const u = await viewUrl(r.photoId), items = JSON.parse(JSON.stringify(r.ann || [])); let sel = -1;
    $app.innerHTML = `${bar('Fotoğraf İşaretleme', `#/r/${id}/${rid}`)}
      <div class="split wide">
        <div class="pane photo-stage" style="overflow:hidden"><div class="photo" id="stage">${u ? `<img src="${u}" alt="">` : ''}<div id="lay" style="position:absolute;inset:0"></div></div></div>
        <div class="pane">
          <div class="sec">Taşıma Yönü</div>
          <div class="tools"><button class="btn sm" data-add="yarrow"><svg viewBox="0 0 40 20" width="36" height="18"><polygon points="2,7 26,7 26,2 38,10 26,18 26,13 2,13" fill="#FFE500" stroke="#9A8600" stroke-width="1"/></svg> Taşıma yönü oku (zemin)</button></div>
          <div class="sec">Ölçü Çizgileri</div>
          <div class="tools"><button class="btn sm" data-add="h">↕ Yükseklik (H:)</button><button class="btn sm" data-add="w">↔ Genişlik (W:)</button></div>
          <div class="sec">Trafik İşaretleri</div>
          <div class="tools signs">${[['turnL', 'Sola dönüş'], ['turnR', 'Sağa dönüş'], ['uturn', 'U dönüşü'], ['up', 'Rampa eğimi %'], ['down', 'İniş eğimi %']].map(([t, l]) => `<button class="btn sm" data-add="s:${t}" title="${l}"><span style="width:26px;height:23px;display:inline-block">${annSign({ t, text: '' })}</span> ${l}</button>`).join('')}</div>
          <div class="sec">Diğer</div>
          <div class="tools"><button class="btn sm" data-add="text">+ Metin Kutusu</button><button class="btn sm" data-add="line">+ Kırmızı Ok</button><button class="btn sm" data-add="pline">+ Çizgi</button></div>
          <div class="hint">Öğeye dokunarak taşıyın. Okların her iki ucu ayrı ayrı konumlandırılabilir.</div>
          <div id="ctl"></div>
        </div>
      </div>
      <div class="foot"><button class="btn pri" id="ok">Tamamla</button></div>`;
    const stage = document.getElementById('stage'), lay = document.getElementById('lay'), ctl = document.getElementById('ctl');
    const paint = () => {
      lay.innerHTML = annHtml(items, sel);
      const o = items[sel];
      const slope = o && o.k === 'sign' && (o.t === 'up' || o.t === 'down');
      ctl.innerHTML = !o ? '' : `<div class="card"><div class="sec">Seçili Öğe</div>${o.k === 'text' ? `<label class="f">Not metni<textarea id="tv" rows="2">${esc(o.text)}</textarea></label>` : ''}
        ${slope ? `<label class="f">Tabeladaki eğim<input id="tv" value="${esc(o.text)}" placeholder="%8"></label>` : ''}
        <div class="tools">${['arrow', 'garrow', 'sign'].includes(o.k) ? '<button class="btn sm" data-c="rl">↺ Sola Döndür</button><button class="btn sm" data-c="rr">↻ Sağa Döndür</button>' : ''}
        ${o.k === 'garrow' ? '<button class="btn sm" data-c="flat">Zemine Yatır</button><button class="btn sm" data-c="tall">Dikleştir</button>' : ''}
        ${o.k === 'garrow' ? ['straight', 'left', 'right'].map(d => `<button class="btn sm ${o.dir === d ? 'pri' : ''}" data-c="dir:${d}">${annGArrow(d)}</button>`).join('') : ''}
        ${o.k === 'line' ? `<button class="btn sm ${o.plain ? 'pri' : ''}" data-c="plain">Düz çizgi</button><button class="btn sm ${!o.plain && !o.both ? 'pri' : ''}" data-c="one">Tek uçlu ok</button><button class="btn sm ${o.both && !o.plain ? 'pri' : ''}" data-c="both">Çift uçlu</button><button class="btn sm" data-c="lthick">Kalınlaştır</button><button class="btn sm" data-c="lthin">İncelt</button>` : ''}
        ${o.k === 'yarrow' ? '<button class="btn sm" data-c="thick">Kalınlaştır</button><button class="btn sm" data-c="thin">İncelt</button>' : ''}</div>
        ${o.k === 'text' || o.k === 'line' ? `<div class="sec">Renk</div><div class="tools">${Object.entries(ANNCOL).map(([k, [c, bg]]) => `<button class="btn sm" data-c="col:${k}" aria-label="${k}" title="${({ red: 'Kırmızı', black: 'Siyah', blue: 'Mavi', green: 'Yeşil', yellow: 'Sarı', white: 'Beyaz' })[k]}" style="min-width:44px;${(o.color || 'red') === k ? 'outline:3px solid var(--navy);outline-offset:2px;' : ''}background:${bg};"><span style="display:inline-block;width:20px;height:20px;border-radius:50%;background:${c};border:1px solid #0003"></span></button>`).join('')}</div>` : ''}
        <div class="tools">
        ${o.k !== 'line' && o.k !== 'yarrow' ? '<button class="btn sm" data-c="big">Büyüt</button><button class="btn sm" data-c="small">Küçült</button>' : ''}<button class="btn sm" data-c="del" style="color:var(--badtx)">Sil</button></div></div>`;
      const tv = document.getElementById('tv'); if (tv) tv.oninput = () => { o.text = tv.value; lay.innerHTML = annHtml(items, sel); };
    };
    let drag = null;
    stage.addEventListener('pointerdown', e => {
      const t = e.target.closest('[data-i]'); if (!t) { sel = -1; paint(); return; }
      sel = +t.dataset.i; const b = stage.getBoundingClientRect();
      drag = { h: t.dataset.h || null, sx: e.clientX, sy: e.clientY, o: JSON.parse(JSON.stringify(items[sel])), b };
      stage.setPointerCapture(e.pointerId); paint(); e.preventDefault();
    });
    stage.addEventListener('pointermove', e => {
      if (!drag) return; const dx = (e.clientX - drag.sx) / drag.b.width, dy = (e.clientY - drag.sy) / drag.b.height, o = items[sel], s = drag.o;
      if (o.k === 'line' || o.k === 'yarrow') { if (drag.h !== '2') { o.x1 = s.x1 + dx; o.y1 = s.y1 + dy; } if (drag.h !== '1') { o.x2 = s.x2 + dx; o.y2 = s.y2 + dy; } }
      else { o.x = s.x + dx; o.y = s.y + dy; }
      lay.innerHTML = annHtml(items, sel);
    });
    const end = () => { drag = null; };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    $app.onclick = e => {
      const a = e.target.closest('[data-add]'), c = e.target.closest('[data-c]');
      if (a) {
        const k = a.dataset.add;
        if (k === 'arrow') items.push({ k, x: 0.46, y: 0.62, w: 0.08, h: 0.17, rot: 0 });
        if (k === 'text') items.push({ k, x: 0.08, y: 0.08, w: 0.45, text: '' });
        if (k === 'line') items.push({ k, x1: 0.3, y1: 0.3, x2: 0.45, y2: 0.5 });
        if (k === 'pline') items.push({ k: 'line', plain: true, x1: 0.25, y1: 0.5, x2: 0.6, y2: 0.5 });   // plain line, no arrow heads
        if (k === 'yarrow') items.push({ k, x1: 0.3, y1: 0.84, x2: 0.52, y2: 0.72, w: 0.05 });
        const minOf = list => { const v = (list || []).map(h => pn(h.value)).filter(x => x != null); return v.length ? Math.min(...v) : null; };
        if (k === 'h') {
          const v = minOf(r.heights);
          items.push({ k: 'line', both: true, x1: 0.6, y1: 0.78, x2: 0.6, y2: 0.3 }); items.push({ k: 'text', x: 0.63, y: 0.48, w: 0.2, text: v == null ? 'H:  m' : `H: ${fmt(v, 2)} m` });
        }
        if (k === 'w') {
          const v = minOf(r.widths);
          items.push({ k: 'line', both: true, x1: 0.3, y1: 0.6, x2: 0.7, y2: 0.6 }); items.push({ k: 'text', x: 0.42, y: 0.63, w: 0.2, text: v == null ? 'W:  m' : `W: ${fmt(v, 2)} m` });
        }
        if (k.startsWith('g:')) items.push({ k: 'garrow', dir: k.slice(2), x: 0.14, y: 0.8, w: 0.26, h: 0.12, rot: 0 });
        if (k.startsWith('s:')) {
          const t = k.slice(2), m = /(\d+(?:[.,]\d+)?)\s*%|%\s*(\d+(?:[.,]\d+)?)/.exec(r.remarks || '');
          items.push({ k: 'sign', t, x: Math.max(0.02, 0.78 - 0.18 * items.filter(z => z.k === 'sign').length), y: 0.06, w: 0.16, rot: 0, text: (t === 'up' || t === 'down') ? (m ? '%' + (m[1] || m[2]) : '%') : '' });
        }
        sel = items.length - 1; paint();
      }
      if (c && items[sel]) {
        const o = items[sel], k = c.dataset.c;
        if (k === 'rl') o.rot = ((o.rot || 0) - 15) % 360; if (k === 'rr') o.rot = ((o.rot || 0) + 15) % 360;
        if (k === 'big' || k === 'small') { const f = k === 'big' ? 1.2 : 1 / 1.2; if (o.k === 'text') o.fs = (o.fs || 1) * f; else { o.w *= f; if (o.h) o.h *= f; } }
        if (k === 'flat') o.h *= 0.85; if (k === 'tall') o.h /= 0.85;
        if (k.startsWith('dir:')) o.dir = k.slice(4);
        if (k === 'both') { if (o.plain) { o.plain = false; o.both = true; } else o.both = !o.both; }
        if (k === 'plain') { o.plain = true; o.both = false; }
        if (k === 'one') { o.plain = false; o.both = false; }
        if (k === 'lthick') o.sw = Math.min(3, (o.sw || 0.8) * 1.4);
        if (k === 'lthin') o.sw = Math.max(0.3, (o.sw || 0.8) / 1.4);
        if (k === 'thick') o.w = Math.min(0.2, (o.w || 0.05) * 1.2); if (k === 'thin') o.w = Math.max(0.015, (o.w || 0.05) / 1.2);
        if (k.startsWith('col:')) o.color = k.slice(4);
        if (k === 'del') { items.splice(sel, 1); sel = -1; }
        paint();
      }
    };
    document.getElementById('ok').onclick = async () => { sel = -1; paint(); r.ann = items; r.overlays = annToOverlays(items, stage); await DB.putSurvey(sv); go(`#/r/${id}/${rid}`); };
    paint();
  };

  // ----- report setup -----
  V.report = async (id) => {
    const sv = await DB.getSurvey(id); if (!sv) return go('#/'); CUR = sv;
    routeKm(sv);   // KMs from the final order
    const recs = orderedRecords(sv), c = sv.project.conclusion || (sv.project.conclusion = {});
    const LK = lineKm(sv, recs); if (LK) applyRoadKm(recs, LK.cum);   // the team's route line (KMZ/KML/GPX) gives the KM
    const cnt = t => recs.filter(r => t.includes(r.obstacle)).length;
    const mp = Object.assign({ provider: 'esri', key: '' }, await DB.getSetting('maps'));
    const P = sv.project, last = (await DB.getSetting('headerDefaults')) || {};
    const H = P.header = Object.assign({ client: P.client || '', project: '', route: `${P.start.name} - ${P.end.name}`, country: '', date: longDate(new Date()), docNo: last.docNo || '', rev: P.rev || '00', revDate: last.revDate || '' }, P.header || {});
    if (H.route === `${P.start.name} - ${P.end.name} Güzergah Etüdü`) H.route = `${P.start.name} - ${P.end.name}`;   // older default
    const R2 = sv.r2 = Object.assign({ head: 'caba', foot: 1 }, sv.r2 || {});
    if (!R2.slots) R2.slots = { t1: R2.head === 'cj_caba' ? 'partner' : 'company', t2: R2.head === 'caba_cj' ? 'partner' : R2.head === 'cj_caba' ? 'company' : '', b1: R2.foot >= 1 ? 'client1' : '', b2: R2.foot >= 2 ? 'client2' : '' };
    const SLOPT = [['', 'Logo yok'], ['company', 'Çaba Misnak'], ['partner', 'CJ ICM'], ['client1', 'Müşteri 1'], ['client2', 'Müşteri 2']];
    const sslot = (k, t) => `<label class="f">${t}<select data-r2slot="${k}">${SLOPT.map(([v, n]) => `<option value="${v}" ${R2.slots[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
    const CONAME = { cj: 'CJ ICM', caba: 'Çaba Misnak Project Logistics Heavy Lifting and Engineering Inc.', both: 'CJ ICM / Çaba Misnak Project Logistics Heavy Lifting and Engineering Inc.' };
    const coKey = Object.keys(CONAME).find(k => CONAME[k] === String(P.company || '').trim()) || '';
    const NEED = ['client', 'project', 'country', 'date', 'docNo', 'rev', 'revDate'], missing = NEED.filter(k => !String(H[k] || '').trim());
    const lg = { company: await blobUrl(await DB.getSetting('companyLogo')) || 'assets/logo_company.jpg', partner: await blobUrl(await DB.getSetting('partnerLogo')) || 'assets/logo_cjicm.jpg', client1: await blobUrl(sv.logos.client1), client2: await blobUrl(sv.logos.client2) };
    const hf = (k, t, ph) => `<label class="f">${t}<input data-h="${k}" value="${esc(H[k] || '')}" ${ph ? `placeholder="${ph}"` : ''} style="${NEED.includes(k) && !String(H[k] || '').trim() ? 'border:2px solid var(--red)' : ''}"></label>`;
    const lslot = (k, t) => `<label class="logo" style="cursor:pointer"><b>${t}</b><span class="pv">${lg[k] ? `<img src="${lg[k]}" alt="">` : imgSvg + ' Yükle'}</span><span class="hint">Değiştirmek için dokunun</span><input class="hid" type="file" accept="image/*" data-r2logo="${k}"></label>`;
    const ropt = (name, v, t, cur) => `<label class="row" style="border:${cur === v ? '2px solid var(--navy)' : '1px solid var(--line2)'};border-radius:10px;padding:8px 10px;font-size:14px;background:var(--card2)"><input type="radio" name="${name}" value="${v}" ${cur === v ? 'checked' : ''} style="width:18px;height:18px">${t}</label>`;
    const nf = recs.filter(r => r.flag === 'BYPASS').length, ni = recs.filter(r => r.flag === 'INFO').length;
    const miss = recs.filter(r => !r.photoId).length, nopos = recs.filter(r => r.latDec == null).length;
    c.bridge = c.bridge || 'required'; c.road = c.road || 'paved_ok';
    const opt = (k, v, t) => `<label class="row" style="border:${c[k] === v ? '2px solid var(--navy)' : '1px solid var(--line2)'};border-radius:10px;padding:10px;font-size:14px;background:var(--card2)"><input type="radio" name="${k}" value="${v}" ${c[k] === v ? 'checked' : ''} style="width:18px;height:18px">${t}</label>`;
    $app.innerHTML = `${bar('Rapor Oluşturma', `#/s/${id}`, cargoBox(sv.project))}
    <div class="split even">
      <div class="pane">
        <div class="card"><b>Antet Bilgileri <span class="hint">(engel sayfalarının üst tablosu)</span></b>
          ${missing.length ? '<div class="note w">Raporu oluşturmadan önce kırmızı ile işaretlenen zorunlu alanları doldurun.</div>' : ''}
          <div class="g2">${hf('client', 'Müşteri / Client')}${hf('date', 'Tarih / Date')}</div>
          <div class="g2">${hf('project', 'Proje / Project', 'Örn. Mozambique Inhassoro Project')}${hf('docNo', 'Doküman No / Doc. No', 'Örn. RS-102026-MOZ-001-SB')}</div>
          <div class="g2">${hf('route', 'Güzergah / Route')}${hf('rev', 'Revizyon No / Rev. No')}</div>
          <div class="g2">${hf('country', 'Ülke / Country')}${hf('revDate', 'Revizyon Tarihi / Rev. Date', 'Örn. 13 November 2026')}</div></div>
        <div class="card"><b>KM Hesabı · Güzergah Çizgisi</b>
          <span class="hint">Engellerin KM değeri, başlangıçtan itibaren bu çizgi üzerindeki mesafedir. Google Earth'te başlangıçtan bitişe, tüm engellerden geçen bir yol (path) çizip KMZ / KML olarak kaydedin ve buraya yükleyin. Çizgi yüklenmezse KM yol ağı üzerinden otomatik hesaplanır.</span>
          ${LK ? `<div class="note g"><b>Yüklü: ${esc(sv.routeLine.name || 'güzergah')}</b><br>Toplam uzunluk ${fmt(LK.len / 1000, 1)} km · ${sv.routeLine.pts.length} nokta${LK.far.length ? `<br><b style="color:var(--badtx)">${LK.far.length} engel çizgiye 400 m'den uzak</b> (${LK.far.slice(0, 8).map(r => esc(r.no || '')).filter(Boolean).join(', ')}${LK.far.length > 8 ? '…' : ''}); bunlara bir önceki KM verildi.` : '<br>Tüm engeller çizgi üzerinde.'}</div>` : ''}
          <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn pri" id="rlLoad" style="min-width:0">${LK ? 'Çizgiyi Değiştir' : 'KMZ / KML / GPX Yükle'}</button>${LK ? '<button class="btn" id="rlDel" style="min-width:0">Çizgiyi Kaldır</button>' : ''}<button class="btn" id="rlKml" style="min-width:0">Engelleri KML Olarak Kaydet</button></div>
          <span class="hint">"Engelleri KML Olarak Kaydet": engellerin numaralı konumlarını Google Earth'te açıp çizgiyi kolayca çizmeniz için.</span>
          <input type="file" id="rlFile" accept=".kmz,.kml,.gpx,application/vnd.google-earth.kmz,application/vnd.google-earth.kml+xml" hidden></div>
        <div class="card"><b>Kapak Firma Unvanı</b><span class="hint">Rapor kapağında yer alacak firma unvanı</span>
          ${ropt('coname', 'cj', 'CJ ICM', coKey)}${ropt('coname', 'caba', 'Çaba Misnak Project Logistics Heavy Lifting and Engineering Inc.', coKey)}${ropt('coname', 'both', 'CJ ICM / Çaba Misnak Project Logistics Heavy Lifting and Engineering Inc.', coKey)}
          ${coKey ? '' : `<span class="hint">Mevcut unvan: ${esc(P.company || '—')}</span>`}</div>
        <div class="card"><b>Engel Paftası Logoları</b>
          <span class="hint">Her konum için kullanılacak logoyu seçin. Üst konumlar antet tablosunun solunda, alt konumlar sayfa altında yer alır.</span>
          <div class="g2">${sslot('t1', 'Üst-1')}${sslot('t2', 'Üst-2')}</div>
          <div class="g2">${sslot('b1', 'Alt-1')}${sslot('b2', 'Alt-2')}</div>
          <div class="g4">${lslot('company', 'Çaba Misnak')}${lslot('partner', 'CJ ICM')}${lslot('client1', 'Müşteri 1')}${lslot('client2', 'Müşteri 2')}</div>
          <span class="hint">Kapak ve dikey sayfa logoları, "Etüt Bilgileri" bölümündeki logo ve kapak düzeni ayarlarından alınır.</span></div>
        <div class="card"><b>1.5 Brief Information <span class="tag ok">Otomatik</span></b>
          <div class="stat4"><div><b>${Math.round(Math.max(0, ...recs.filter(r => !r.flag).map(r => r.km || 0)))}</b><span>km</span></div><div><b>${cnt(['Bridge'])}</b><span>köprü</span></div>
            <div><b>${cnt(['Left Turn', 'Right Turn', 'Curve', 'U Turn', 'Roundabout Turn'])}</b><span>dönüş/viraj</span></div><div><b>${cnt(['Overhead Structure'])}</b><span>üst geçit yapısı</span></div></div></div>
        <div class="card"><b>Engel Paftaları</b><span class="hint">${recs.length} kayıt · her kayıt (INFO/BYPASS dahil) ayrı paftada · ${recs.length - nf - ni} ana, ${nf} BYPASS, ${ni} INFO · arşivdekiler hariç</span>
          ${miss ? `<span class="note w">${miss} kayıtta fotoğraf yok.</span>` : ''}${nopos ? `<span class="note w">${nopos} kayıtta konum yok.</span>` : ''}</div>
        <div class="card"><b>2 Transportation Drawing</b><span class="hint">${sv.logos.drawing ? 'Taşıma çizimi (PDF) yüklendi; tüm sayfaları rapora eklenecek.' : 'Taşıma çizimi henüz yüklenmedi. Dilediğiniz aşamada PDF olarak ekleyebilirsiniz.'}</span>
          <div class="row" style="flex-wrap:wrap"><label class="btn sm" style="cursor:pointer">${sv.logos.drawing ? 'Taşıma Çizimini Güncelle (PDF)' : 'Taşıma Çizimi Ekle (PDF)'}<input class="hid" type="file" accept="application/pdf,.pdf" id="drw"></label>${sv.logos.drawing ? '<button class="btn sm" id="drwrm" style="color:var(--badtx)">Taşıma Çizimini Kaldır</button>' : ''}</div></div>
        <div class="hint">Giriş bölümü, kısaltmalar, 4.2–4.8 standart metinleri ve referans Fotoğraflar otomatik eklenir. İnternet bağlantısı mevcutsa güzergah haritası OpenStreetMap verisiyle oluşturulur.</div>
      </div>
      <div class="pane">
        <div class="card"><b>Harita Kaynakları</b>
          <span class="hint">Her engel paftasında güzergahın tamamı üzerinde engelin konumu ve engelin yakın uydu görüntüsü yer alır. Haritalar rapor oluşturulurken çevrimiçi kaynaklardan alınır.</span>
          ${['esri', 'google'].map(v => `<label class="row" style="border:${mp.provider === v ? '2px solid var(--navy)' : '1px solid var(--line2)'};border-radius:10px;padding:10px;font-size:14px;background:var(--card2)"><input type="radio" name="mapProvider" value="${v}" ${mp.provider === v ? 'checked' : ''} style="width:18px;height:18px">${v === 'esri' ? 'Esri uydu + OpenStreetMap (API anahtarı gerekmez)' : 'Google Haritalar (API anahtarı gerekir)'}</label>`).join('')}
          <label class="f" style="${mp.provider === 'google' ? '' : 'display:none'}">Google Maps API anahtarı<input id="gkey" value="${esc(mp.key || '')}" placeholder="AIza…" autocomplete="off"></label></div>
        <div class="card"><b>4.1 Bridge</b>${opt('bridge', 'done_ok', 'Statik analiz yapıldı, tüm köprüler uygun')}${opt('bridge', 'required', 'Statik analiz gerekli')}${opt('bridge', 'custom', 'Özel Sonuç Metni Yazılacak')}
          <label class="f" style="${c.bridge === 'custom' ? '' : 'display:none'}">Metin (İngilizce)<textarea id="bt" rows="5">${esc(c.bridgeText || '')}</textarea></label></div>
        <div class="card"><b>4.6 Road condition</b>${opt('road', 'paved_ok', 'Yol uygun, tamamı asfalt kaplama, kritik dar geçiş yok')}${opt('road', 'custom', 'Kendi metnimi yazacağım')}
          <label class="f" style="${c.road === 'custom' ? '' : 'display:none'}">Metin (İngilizce)<textarea id="rt" rows="4">${esc(c.roadText || '')}</textarea></label></div>
      </div>
    </div>
    <div class="foot"><button class="btn pri" id="mk">Raporu Oluştur ve PDF Olarak Al</button></div>`;
    const save = async () => {
      const b = document.getElementById('bt'), r2 = document.getElementById('rt'); c.bridgeText = b.value.trim(); c.roadText = r2.value.trim();
      mp.key = document.getElementById('gkey').value.trim(); await DB.setSetting('maps', mp);
      document.querySelectorAll('[data-h]').forEach(i => { H[i.dataset.h] = i.value.trim(); });
      if (H.client) P.client = H.client; if (H.rev) P.rev = H.rev;
      await DB.setSetting('headerDefaults', { docNo: H.docNo, revDate: H.revDate });
      await DB.putSurvey(sv);
    };
    const drw = document.getElementById('drw');
    if (drw) drw.onchange = async () => {
      const f = drw.files[0]; if (!f) return;
      if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return toast('Taşıma çizimi PDF formatında olmalıdır.');
      await save(); await DB.delBlob(sv.logos.drawing); sv.logos.drawing = await DB.putBlob(new Blob([f], { type: 'application/pdf' })); await DB.putSurvey(sv); toast('Taşıma çizimi eklendi.'); V.report(id);
    };
    const drwrm = document.getElementById('drwrm');
    if (drwrm) drwrm.onclick = async () => { if (drwrm.dataset.sure !== '1') { drwrm.dataset.sure = '1'; drwrm.textContent = 'Kaldırmayı Onayla'; return; } await save(); await DB.delBlob(sv.logos.drawing); delete sv.logos.drawing; await DB.putSurvey(sv); V.report(id); };
    document.querySelectorAll('[data-r2logo]').forEach(inp => inp.addEventListener('change', async () => {
      if (!inp.files[0]) return; await save();
      const k = inp.dataset.r2logo, blob = await shrink(inp.files[0], 1200);
      if (k === 'company' || k === 'partner') { const key = k === 'company' ? 'companyLogo' : 'partnerLogo'; await DB.delBlob(await DB.getSetting(key)); await DB.setSetting(key, await DB.putBlob(blob)); }
      else { await DB.delBlob(sv.logos[k]); sv.logos[k] = await DB.putBlob(blob); await DB.putSurvey(sv); }
      V.report(id);
    }));
    $app.onchange = async e => {
      if (e.target.dataset.r2slot) { await save(); R2.slots[e.target.dataset.r2slot] = e.target.value; await DB.putSurvey(sv); return V.report(id); }
      if (e.target.name === 'coname') { await save(); P.company = CONAME[e.target.value]; await DB.putSurvey(sv); return V.report(id); }
      if (e.target.name === 'mapProvider') { await save(); mp.provider = e.target.value; await DB.setSetting('maps', mp); return V.report(id); }
      if (e.target.type === 'radio') {
        await save(); const k = e.target.name, was = c[k]; c[k] = e.target.value;
        // "Kendi metnimi yazacağım": the box starts with the standard text, ready to be edited
        if (c[k] === 'custom' && (k === 'bridge' || k === 'road')) { const tk = k + 'Text'; if (!String(c[tk] || '').trim()) c[tk] = CONCL[k][was] || CONCL[k][k === 'bridge' ? 'done_ok' : 'paved_ok']; }
        await DB.putSurvey(sv); V.report(id);
      }
    };
    const rlf = document.getElementById('rlFile');
    document.getElementById('rlLoad').onclick = () => rlf.click();
    rlf.onchange = async () => {
      const f = rlf.files[0]; if (!f) return;
      try { await save(); const pts = await readRouteFile(f); sv.routeLine = { name: f.name, pts, at: Date.now() }; await DB.putSurvey(sv); toast(`Güzergah çizgisi yüklendi: ${pts.length} nokta`); }
      catch (er) { toast(er.message || 'Dosya okunamadı.'); }
      V.report(id);
    };
    const rld = document.getElementById('rlDel'); if (rld) rld.onclick = async () => { await save(); delete sv.routeLine; await DB.putSurvey(sv); toast('Güzergah çizgisi kaldırıldı; KM yol ağından hesaplanacak.'); V.report(id); };
    document.getElementById('rlKml').onclick = async () => {
      const x = s => String(s == null ? '' : s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
      const pts = recs.filter(r => r.latDec != null && r.flag !== 'INFO');
      if (!pts.length) return toast('Konumu olan engel yok.');
      const pm = pts.map(r => `<Placemark><name>${x(r.no || '')}</name><description>${x((window.OL ? OL(r.obstacle) : r.obstacle) + (r.flag ? ' · ' + r.flag : ''))}</description><Point><coordinates>${r.lonDec},${r.latDec},0</coordinates></Point></Placemark>`).join('\n');
      const ln = `<Placemark><name>Engel sırası (düz çizgi)</name><Style><LineStyle><color>ff0000ff</color><width>2</width></LineStyle></Style><LineString><tessellate>1</tessellate><coordinates>${pts.map(r => `${r.lonDec},${r.latDec},0`).join(' ')}</coordinates></LineString></Placemark>`;
      const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(P.start.name)} - ${x(P.end.name)} engeller</name>\n${pm}\n${ln}\n</Document></kml>`;
      await saveText(`${Transfer.safe(`${P.start.name}-${P.end.name} engeller`)}.kml`, kml, { kml: true });
    };
    document.getElementById('mk').onclick = async () => {
      await save();
      if (NEED.some(k => !String(H[k] || '').trim())) { toast('Lütfen önce antet bilgilerini tamamlayın.'); return V.report(id); }
      if (mp.provider === 'google' && !mp.key) return toast('Google için API anahtarını girin veya Esri\'yi seçin.');
      if (PREF.orient === 'p' || PREF.orient === 'l') { location.href = `report2.html?o=${PREF.orient}#${id}`; return; }   // Ayarlar → Genel: always this orientation
      sheet('Etüt raporu hangi paftayla çıksın?', [
        { label: 'Dikey Pafta (A4 dikey, her engel ayrı paftada)', cls: 'pri', run: () => { location.href = `report2.html?o=p#${id}`; } },
        { label: 'Yatay Pafta (A4 yatay, her engel ayrı paftada)', cls: 'pri', run: () => { location.href = `report2.html?o=l#${id}`; } },
      ]);
    };
  };


  // ----- settings (only from the home screen): theme, maps, survey layout -----
  async function saveText(name, text, o = {}) {   // a text file: tablet → Belgeler/Etütler + share sheet; computer → save dialog / download
    if (window.Capacitor && Capacitor.nativePromise) {
      try {
        await Capacitor.nativePromise('Filesystem', 'writeFile', { path: 'Etütler/' + name, directory: 'DOCUMENTS', data: text, encoding: 'utf8', recursive: true });
        const u = await Capacitor.nativePromise('Filesystem', 'getUri', { path: 'Etütler/' + name, directory: 'DOCUMENTS' });
        try { await Capacitor.nativePromise('Share', 'share', { title: name, files: [u.uri], dialogTitle: o.kml ? 'KML Dosyasını Paylaş' : 'Etüt Şablonunu Paylaş' }); } catch (e) {}
        return toast('Kaydedildi: Belgeler/Etütler/' + name);
      } catch (e) { /* fall through to download */ }
    }
    const blob = o.kml ? new Blob([text], { type: 'application/vnd.google-earth.kml+xml' }) : new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' });
    if (window.showSaveFilePicker) {
      try { const h = await window.showSaveFilePicker({ suggestedName: name, types: [o.kml ? { description: 'Google Earth KML', accept: { 'application/vnd.google-earth.kml+xml': ['.kml'] } } : { description: 'Etüt şablonu', accept: { 'text/plain': ['.txt'] } }] }); const w = await h.createWritable(); await w.write(blob); await w.close(); return toast('Kaydedildi: ' + h.name); }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  const theme = () => { try { return localStorage.getItem('rs-theme') || 'light'; } catch (e) { return 'light'; } };
  function setTheme(t) {
    try { localStorage.setItem('rs-theme', t); } catch (e) {}
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  }
  let SET = { tab: 'general', key: null, draft: null };
  V.settings = async () => {
    const mp = Object.assign({ provider: 'esri', key: '', routeType: 'roadmap', zoom: 18 }, await DB.getSetting('maps'));
    SET.draft = JSON.parse(JSON.stringify(Catalog.get()));
    const D = SET.draft;
    if (!SET.key || !D.types.some(t => t.key === SET.key)) SET.key = D.types[0].key;
    const T = D.types.find(t => t.key === SET.key), ti = D.types.indexOf(T);
    const tabs = [['general', 'Genel'], ['layout', 'Etüt Şablonu (Engel Tipleri)'], ['look', 'Görünüm'], ['maps', 'Harita Kaynakları']];
    const DEF = (await DB.getSetting('defaults')) || {};
    let gen = '';
    if (SET.tab === 'general') {
      let est = null; try { est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) {}
      const ci = await DB.cacheInfo().catch(() => ({ cache: 0 })), nsv = (await DB.listSurveys()).length, bst = Backup.status();
      const mb = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
      const pick = (k, cur, list) => `<div class="g3">${list.map(([v, l]) => `<button class="chip ${cur === v ? 'on' : ''}" data-pf="${k}" data-v="${v}" style="border-radius:12px;min-height:52px">${l}</button>`).join('')}</div>`;
      gen = `<div class="pane" style="max-width:820px;gap:14px">
        <div class="sec">Yeni Etütler İçin Varsayılan Bilgiler</div>
        <div class="g2"><label class="f">Hazırlayanlar (her satıra bir isim)<textarea id="dprep" rows="3">${esc((DEF.preparedBy || []).join('\n'))}</textarea></label>
          <span style="display:flex;flex-direction:column;gap:10px"><label class="f">Firma Unvanı<input id="dcomp" value="${esc(DEF.company || '')}"></label><label class="f">Firma Kısa Adı<input id="dcs" value="${esc(DEF.companyShort || '')}"></label></span></div>
        <div class="row"><button class="btn pri sm" id="dsave">Kaydet</button><span class="hint">Son kaydedilen etüt bilgileriyle otomatik olarak güncellenir.</span></div>
        <div class="sec">Varsayılan Rapor Paftası</div>${pick('orient', PREF.orient, [['ask', 'Her raporda sor'], ['p', 'Her zaman dikey (A4 dikey)'], ['l', 'Her zaman yatay (A4 yatay)']])}
        <div class="sec">Yazı ve Düğme Boyutu (bu cihaz)</div>${pick('zoom', String(PREF.zoom || 1), [['1', 'Normal'], ['1.12', 'Büyük'], ['1.25', 'Çok büyük']])}
        <div class="sec">Veri Yedekleme</div>
        <div class="row" style="flex-wrap:wrap;gap:10px"><span class="hint" style="flex:1;min-width:220px">${bst.supported ? `Konum: <b>${esc(bst.has ? bkWhere(bst) : 'seçilmedi')}</b>${bst.last ? ' · son yedekleme ' + new Date(bst.last).toLocaleString('tr-TR') : ' · henüz yedekleme yapılmadı'}` : 'Bu tarayıcı klasöre yedeklemeyi desteklemiyor; "Dışa Aktar" ile ZIP dosyası alabilirsiniz.'}</span>${bst.supported ? '<button class="btn sm" id="gbk">Yedekle / Konum Tanımla</button>' : ''}</div>
        <div class="sec">Depolama</div>
        <div class="row" style="flex-wrap:wrap;gap:10px"><span class="hint" style="flex:1;min-width:220px">Bu cihazda ${nsv} etüt kayıtlı${est && est.usage ? ` · kullanılan ${mb(est.usage)}${est.quota ? ' / ' + mb(est.quota) : ''}` : ''} · önizleme önbelleği ${ci.cache} dosya</span><button class="btn sm" id="gcc">Önizleme Önbelleğini Temizle</button></div>
        <span class="hint">Önbellek: liste küçük resimleri ve ekran kopyaları. Silinirse gerektiğinde yeniden oluşur; fotoğraflar ve etütler silinmez.</span>
        <div class="sec">Uygulama Hakkında</div>
        <div class="row" style="flex-wrap:wrap;gap:10px"><span class="hint" style="flex:1;min-width:220px">GoSurvey ${APP_VER} · ${esc(Auth.platform ? Auth.platform() : '')}${window.GoSurveyApp ? ' · Windows uygulaması' : ''}</span><button class="btn sm" id="gupd">Güncellemeleri Denetle</button></div>
      </div>`;
    }
    const chipT = (k, on, l) => `<button class="chip ${on ? 'on' : ''}" data-tg="${k}" style="border-radius:12px">${on ? '✓ ' : ''}${l}</button>`;
    const item = t => `<button class="citem ${t.key === SET.key ? 'on' : ''}" data-tk="${esc(t.key)}" style="${t.key === SET.key ? 'outline:3px solid var(--navy);' : ''}${t.hidden ? 'opacity:.55;' : ''}">
        <span style="flex:1;min-width:0;display:flex;flex-direction:column"><b style="font-size:15px">${esc(t.label)}</b>${t.label !== t.key ? `<span class="hint">standart: ${esc(t.key)}</span>` : ''}</span>
        <span class="row" style="gap:4px">${t.quick ? '<span class="tag ok">Hızlı</span>' : ''}${t.heights ? '<span class="tag">H</span>' : ''}${t.widths ? '<span class="tag">W</span>' : ''}${t.hidden ? '<span class="tag warn">Gizli</span>' : ''}${t.builtin ? '' : '<span class="tag sub">Yeni</span>'}</span></button>`;
    const layoutPane = `<div class="split even" style="flex:1;min-height:0">
        <div class="pane" style="gap:10px">
          <div class="g3"><label class="f">Şablon Adı<input id="lname" value="${esc(D.name)}"></label><label class="f">Yükseklik Etiketleri<input id="lhl" value="${esc(D.heightLabels.join(', '))}"></label><label class="f">Genişlik Etiketleri<input id="lwl" value="${esc(D.widthLabels.join(', '))}"></label></div>
          <div class="row" style="justify-content:space-between"><b style="color:var(--navy)">Engel Tipleri · ${D.types.length}</b><button class="btn sm" id="tnew">+ Yeni Engel Tipi</button></div>
          <div style="display:flex;flex-direction:column;gap:6px;overflow:auto;min-height:0;flex:1">${D.types.map(item).join('')}</div>
        </div>
        <div class="pane" style="gap:12px">
          <div class="row" style="justify-content:space-between"><b style="font-size:18px">${esc(T.label)}</b><span class="row" style="gap:6px"><button class="btn sm" data-mv="-1" ${ti ? '' : 'disabled'} aria-label="Yukarı taşı">▲</button><button class="btn sm" data-mv="1" ${ti < D.types.length - 1 ? '' : 'disabled'} aria-label="Aşağı taşı">▼</button>${T.builtin ? '' : '<button class="btn sm" id="tdel" style="color:var(--badtx)">Sil</button>'}</span></div>
          ${T.builtin ? `<span class="hint">Standart tip (<b>${esc(T.key)}</b>). Adını ve içeriğini değiştirebilirsin; uygulamanın kuralları (enerji hattı kontrolü, raporun sonuç bölümü) bu tipe bağlı kalır. Silmek yerine gizleyebilirsin.</span>` : '<span class="hint">Kullanıcı tanımlı tip.</span>'}
          <label class="f">Görünen Ad (uygulamada ve raporun OBSTACLE hücresinde)<input data-f="label" value="${esc(T.label)}"></label>
          <div class="row" style="flex-wrap:wrap;gap:8px">${chipT('quick', T.quick, 'Hızlı erişim listesinde göster')}${chipT('heights', T.heights, 'Yükseklik (H) ölçüsü')}${chipT('widths', T.widths, 'Genişlik (W) ölçüsü')}${chipT('hidden', T.hidden, 'Gizli')}</div>
          <div class="g2"><label class="f">Alt Tip Başlığı (raporda, örn. Line Type / Hat Tipi)<input data-f="subLabel" value="${esc(T.subLabel)}"></label><span></span></div>
          <label class="f">Alt Tip Seçenekleri (her satıra bir tane)<textarea data-f="sub" rows="4">${esc(T.sub.join('\n'))}</textarea></label>
          <div class="g2"><label class="f">Ad alanı (boş = yok, ör. Bridge Name)<input data-f="nameField" value="${esc(T.nameField)}"></label><label class="f">Açıklık alanı (boş = yok, ör. Spans)<input data-f="spansField" value="${esc(T.spansField)}"></label></div>
          <label class="f">Hazır Remark Cümleleri (her satıra bir cümle)<textarea data-f="phrases" rows="8">${esc(T.phrases.join('\n'))}</textarea></label><span class="hint">Değişen bir değeri süslü paranteze yazın, ör. "Road width is {6,0} m." Cümle seçilince bu değer için bir kutu açılır.</span>
        </div></div>`;
    const lookPane = `<div class="pane" style="max-width:720px;gap:14px"><div class="sec">Tema</div>
        <div class="g3">${[['light', 'Açık tema'], ['dark', 'Koyu tema'], ['auto', 'Sistem ayarına göre']].map(([k, l]) => `<button class="chip ${theme() === k ? 'on' : ''}" data-theme="${k}" style="border-radius:12px;min-height:64px">${l}</button>`).join('')}</div>
        <span class="hint">Seçim bu cihazda saklanır. Raporlar ve PDF her zaman beyaz zeminle oluşturulur.</span>
</div>`;
    const mapsPane = `<div class="pane" style="max-width:860px;gap:14px"><div class="sec">Rapordaki Uydu ve Güzergah Görüntüleri</div>
        ${[['google', 'Google Haritalar (API anahtarı gerekir)'], ['esri', 'Esri uydu (API anahtarı gerekmez)']].map(([v, l]) => `<label class="row" style="border:${mp.provider === v ? '2px solid var(--navy)' : '1px solid var(--line2)'};border-radius:10px;padding:12px;background:var(--card2)"><input type="radio" name="mprov" value="${v}" ${mp.provider === v ? 'checked' : ''} style="width:20px;height:20px">${l}</label>`).join('')}
        <label class="f">Google Maps API anahtarı (Maps Static API etkin olmalıdır)<input id="mkey" value="${esc(mp.key || '')}" placeholder="AIza…" autocomplete="off"></label>
        <div class="g2"><label class="f">Engel uydu görüntüsü yakınlaştırma düzeyi<select id="mzoom">${[16, 17, 18, 19, 20].map(z => `<option value="${z}" ${+mp.zoom === z ? 'selected' : ''}>${z}${z === 18 ? ' (önerilen)' : ''}</option>`).join('')}</select></label>
          <label class="f">Güzergah Haritası<select id="mrt"><option value="roadmap" ${mp.routeType !== 'satellite' ? 'selected' : ''}>Yol haritası</option><option value="satellite" ${mp.routeType === 'satellite' ? 'selected' : ''}>Uydu</option></select></label></div>
        <span class="hint">Güzergah haritasında ilk engelden son engele güzergah çizgisi, başlangıç (S) ve bitiş (E) noktaları gösterilir; diğer engeller küçük mavi, ilgili paftadaki engel kırmızı "O" işaretiyle belirtilir. Google seçiliyken API anahtarı tanımlanmazsa rapor oluşturulamaz.</span></div>`;
    $app.innerHTML = `${bar('Ayarlar', '#/')}
      <div class="full" style="gap:12px"><div class="row" style="flex-wrap:wrap">${tabs.map(([k, l]) => `<button class="btn ${SET.tab === k ? 'pri' : ''}" data-stab="${k}">${l}</button>`).join('')}</div>
      ${SET.tab === 'general' ? gen : SET.tab === 'layout' ? layoutPane : SET.tab === 'look' ? lookPane : mapsPane}</div>
      ${SET.tab === 'layout' ? `<div class="foot" style="justify-content:space-between"><span class="row" style="gap:10px"><button class="btn" id="lreset" style="min-width:0">Standarda dön</button><span class="hint" id="lsaved">Değişiklikler kendiliğinden kaydedilir.</span></span>
        <span class="row" style="gap:10px"><label class="btn" style="cursor:pointer">İçe aktar (.txt)<input class="hid" type="file" accept=".txt,.json,text/plain,application/json" id="limp"></label><button class="btn pri" id="lexp">Dışa aktar (.txt)</button></span></div>` : ''}`;
    let tmr = null;
    const persist = () => { Catalog.setNow(D); applyLayout(); clearTimeout(tmr); const el = document.getElementById('lsaved'); if (el) el.textContent = 'Kaydediliyor…'; tmr = setTimeout(async () => { await Catalog.save(D); applyLayout(); const e2 = document.getElementById('lsaved'); if (e2) e2.textContent = 'Kaydedildi.'; }, 500); };
    $app.onclick = async e => {
      const t = e.target;
      const st = t.closest('[data-stab]'); if (st) { SET.tab = st.dataset.stab; return V.settings(); }
      const pf = t.closest('[data-pf]'); if (pf) { PREF[pf.dataset.pf] = pf.dataset.pf === 'zoom' ? +pf.dataset.v : pf.dataset.v; savePref(); if (pf.dataset.pf === 'zoom') applyZoom(); return V.settings(); }
      if (t.closest('#dsave')) { await DB.setSetting('defaults', Object.assign({}, DEF, { preparedBy: document.getElementById('dprep').value.split('\n').map(x => x.trim()).filter(Boolean), company: document.getElementById('dcomp').value.trim(), companyShort: document.getElementById('dcs').value.trim() })); return toast('Kaydedildi'); }
      if (t.closest('#gbk')) return backupDialog();
      if (t.closest('#gcc')) { const n = await DB.clearCaches(); urls.forEach((u, k) => { if (/^(th|md):/.test(k)) { URL.revokeObjectURL(u); urls.delete(k); } }); toast(`${n} önbellek dosyası silindi.`); return V.settings(); }
      if (t.closest('#gupd')) { try { const r = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (r) await r.update(); } catch (er) {} toast('Denetleniyor…'); return setTimeout(() => location.reload(), 900); }
      const th = t.closest('[data-theme]'); if (th) { setTheme(th.dataset.theme); return V.settings(); }
      const tk = t.closest('[data-tk]'); if (tk) { SET.key = tk.dataset.tk; return V.settings(); }
      const tg = t.closest('[data-tg]'); if (tg) { T[tg.dataset.tg] = !T[tg.dataset.tg]; persist(); return V.settings(); }
      const mv = t.closest('[data-mv]'); if (mv) { const j = ti + +mv.dataset.mv; D.types.splice(ti, 1); D.types.splice(j, 0, T); persist(); return V.settings(); }
      if (t.closest('#tnew')) {
        let n = 1, key; do { key = `Yeni engel ${n++}`; } while (D.types.some(x => x.key === key));
        D.types.push({ key, label: key, builtin: false, hidden: false, quick: true, heights: false, widths: false, subLabel: 'Type', sub: [], nameField: '', spansField: '', phrases: ['No action required.'] });
        SET.key = key; persist(); return V.settings();
      }
      if (t.closest('#tdel')) { const b = t.closest('#tdel'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Silmeyi onayla'; return; } D.types.splice(ti, 1); SET.key = null; persist(); return V.settings(); }
      if (t.closest('#lreset')) { const b = t.closest('#lreset'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Onaylıyor musunuz? Tüm şablon değişiklikleri silinecek'; return; } SET.draft = Catalog.defaults(); SET.key = null; await Catalog.save(SET.draft); applyLayout(); toast('Standart şablona dönüldü.'); return V.settings(); }
      if (t.closest('#lexp')) { await Catalog.save(D); applyLayout(); return saveText(`Etüt düzeni - ${(D.name || 'düzen').replace(/[\\/:*?"<>|]+/g, '-')}.txt`, Catalog.toText(D)); }
    };
    $app.oninput = e => {
      const t = e.target;
      if (t.dataset.f) {
        const k = t.dataset.f;
        T[k] = k === 'sub' || k === 'phrases' ? t.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean) : t.value;
        if (k === 'label') { const it = document.querySelector(`[data-tk="${CSS.escape(T.key)}"] b`); if (it) it.textContent = t.value; }
        return persist();
      }
      if (t.id === 'lname') { D.name = t.value; return persist(); }
      if (t.id === 'lhl') { D.heightLabels = t.value.split(',').map(x => x.trim()).filter(Boolean); return persist(); }
      if (t.id === 'lwl') { D.widthLabels = t.value.split(',').map(x => x.trim()).filter(Boolean); return persist(); }
    };
    $app.onchange = async e => {
      const t = e.target;
      if (t.id === 'limp' && t.files[0]) {
        try { const L = Catalog.fromText(await t.files[0].text()); SET.draft = JSON.parse(JSON.stringify(L)); SET.key = null; await Catalog.save(L); applyLayout(); toast(`"${L.name}" şablonu yüklendi.`); }
        catch (er) { toast(er.message); }
        return V.settings();
      }
      if (t.name === 'mprov' || t.id === 'mzoom' || t.id === 'mrt') {
        if (t.name === 'mprov') mp.provider = t.value; if (t.id === 'mzoom') mp.zoom = +t.value; if (t.id === 'mrt') mp.routeType = t.value;
        await DB.setSetting('maps', mp); return V.settings();
      }
      if (t.id === 'mkey') { mp.key = t.value.trim(); if (mp.key && mp.provider !== 'google') mp.provider = 'google'; await DB.setSetting('maps', mp); toast('API anahtarı kaydedildi.'); return V.settings(); }
    };
  };

  // ---------- router ----------
  document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); });
  async function route() {
    LATE.onfix = null; $app.onclick = null; $app.onchange = null; window.scrollTo(0, 0); document.querySelectorAll('.toast').forEach(t => t.remove());
    const [path, qs] = (location.hash.slice(1) || '/').split('?'), p = path.split('/').filter(Boolean), q = Object.fromEntries(new URLSearchParams(qs || ''));
    // a photo import that was not continued ("Devam") is dropped: its photos never reach the next new survey
    if (IMPORT && !(p[0] === 'import' || (p[0] === 'new' && IMPORT.next))) dropImport();
    try {
      if (!p.length) await V.start();
      else if (p[0] === 'etutler') await V.home();
      else if (p[0] === 'profile') await V.profile();
      else if (p[0] === 'new') await V.form(null);
      else if (p[0] === 'import') await importerView();
      else if (p[0] === 'edit') await V.form(p[1]);
      else if (p[0] === 's') await V.survey(p[1]);
      else if (p[0] === 'add') await V.add(p[1], q);
      else if (p[0] === 'cam') await V.camera(p[1], q);
      else if (p[0] === 'r') await V.record(p[1], p[2], q);
      else if (p[0] === 'crit') await V.crit(p[1]);
      else if (p[0] === 'a') await V.annotate(p[1], p[2]);
      else if (p[0] === 'rep') await V.report(p[1]);
      else if (p[0] === 'admin') await Auth.adminView(bar);
      else if (p[0] === 'settings') await V.settings();
      else go('#/');
    } catch (err) { console.error(err); $app.innerHTML = `${bar('Hata', '#/')}<div class="full"><div class="note w">Beklenmeyen bir hata oluştu: ${esc(err.message)}</div></div>`; }
  }
  // sign-in, authenticator and device approval come first (auth.js); the app starts once this device is allowed
  Auth.start(async () => { try { await Catalog.load(); applyLayout(); } catch (e) { console.error(e); } try { if (!window.__bk) { window.__bk = 1; await Backup.init(); } } catch (e) { console.error(e); } window.removeEventListener('hashchange', route); window.addEventListener('hashchange', route); route(); });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.Capacitor) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
