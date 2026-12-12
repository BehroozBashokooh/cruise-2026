/* جزیره‌گرد · هفت‌خوانِ قناری — offline-first trip companion */
(function () {
'use strict';
const DAYS = window.DAYS, TIPS = window.TIPS, MAPS = window.MAPS;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const FA = '۰۱۲۳۴۵۶۷۸۹';
const fa = s => String(s).replace(/[0-9]/g, d => FA[d]);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(navigator.userAgent);
const APP_URL = location.origin + location.pathname.replace(/index\.html$/, '');

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('jg.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('jg.' + k, JSON.stringify(v)); } catch (e) {} },
};
let starred = new Set(store.get('starred', []));
let custom = store.get('custom', []);           // [{id,name,note,url,lat,lon,day,cat,from}]
let settings = Object.assign({ buffer: window.TRIP.defaultBufferMin, mode: 'auto', aa: {}, agent: {}, people: [], me: '' }, store.get('settings', {}));
const saveAll = () => { store.set('starred', [...starred]); store.set('custom', custom); store.set('settings', settings); };

/* ---------- time (all port times are WET = UTC+0 in December) ---------- */
function portTime(day, hhmm) {
  if (!hhmm) return null;
  const [y, m, d] = day.date.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, mi));
}
const hm = dt => fa(pad(dt.getUTCHours()) + ':' + pad(dt.getUTCMinutes()));
function dur(min) {
  min = Math.max(0, Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  return fa(h ? (h + ' ساعت' + (m ? ' و ' + m + ' دقیقه' : '')) : (m + ' دقیقه'));
}
const MONTH = 'دسامبر';
const dateFa = day => fa(+day.date.slice(8)) + ' ' + MONTH;
const todayISO = () => new Date().toISOString().slice(0, 10);
const allAboard = day => settings.aa[day.id] || day.allAboard;

/* ---------- geo ---------- */
function km(a, b) {
  const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const fmtKm = d => d < 1 ? fa(Math.round(d * 1000 / 50) * 50) + ' متر' : fa(d < 10 ? d.toFixed(1).replace('.', '٫') : Math.round(d)) + ' کیلومتر';
const MODES = {
  walk: { fa: 'پیاده', icon: '🚶', v: 4.2, f: 1.3, extra: 0 },
  taxi: { fa: 'تاکسی', icon: '🚕', v: 32, f: 1.35, extra: 10 },
  bus: { fa: 'اتوبوس', icon: '🚌', v: 22, f: 1.4, extra: 20 },
  car: { fa: 'ماشین اجاره‌ای', icon: '🚗', v: 38, f: 1.35, extra: 15 },
};
function travelMin(d, mode, day) {
  const M = MODES[mode];
  let f = M.f;
  if (mode === 'walk' && day.map === 'madeira') f = 1.55;   // Funchal hills
  return d * f / M.v * 60 + M.extra;
}
const autoMode = d => d < 2.0 ? 'walk' : 'taxi';
let me = null;   // {lat, lon, acc, t}
let watchId = null;
function locate(cb, quiet) {
  if (!navigator.geolocation) { if (!quiet) toast('این گوشی موقعیت‌یابی ندارد'); return; }
  navigator.geolocation.getCurrentPosition(p => {
    me = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
    cb && cb(me);
  }, e => { if (!quiet) toast(e.code === 1 ? 'اجازهٔ دسترسی به موقعیت داده نشد' : 'موقعیت پیدا نشد؛ دوباره امتحان کنید'); },
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}

/* ---------- map links ---------- */
function placeQuery(p, day) { return p.geo ? `${p.lat},${p.lon}` : `${p.name}, ${day ? day.town || day.island : ''}`; }
function gmapPlace(p, day) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(placeQuery(p, day)); }
function amapPlace(p, day) { return `https://maps.apple.com/?q=${encodeURIComponent(p.geo ? (p.name || 'مکان') : p.name)}&ll=${p.lat},${p.lon}`; }
function gmapDir(points, mode) {
  const ll = q => `${q.lat},${q.lon}`;
  const dest = points[points.length - 1], wps = points.slice(0, -1);
  let u = `https://www.google.com/maps/dir/?api=1&destination=${ll(dest)}&travelmode=${mode}`;
  if (wps.length) u += '&waypoints=' + encodeURIComponent(wps.map(ll).join('|'));
  return u;
}
function amapDir(p, mode) { return `https://maps.apple.com/?daddr=${p.lat},${p.lon}&dirflg=${mode === 'walking' ? 'w' : 'd'}`; }

/* ---------- helpers ---------- */
const nfa = n => Number(n).toLocaleString('fa-IR');
const taSearch = (p, d) => 'https://www.tripadvisor.com/Search?q=' + encodeURIComponent(p.name + ' ' + (d ? d.town || d.island : ''));
function ratingHtml(p) {
  if (!p.rating) return '';
  const parts = p.rating.map(([s, v, n]) => `<span class="rt">⭐ <bdi>${esc(s)}</bdi>: ${typeof v === 'number' ? `<b>${nfa(v)}</b> از ۵${n ? `، ${nfa(n)} نظر` : ''}` : `<bdi>${esc(v)}</bdi>`}</span>`);
  return `<div class="rating">${parts.join('')}<div class="small">${p.rsrc ? 'به نقل از ' + esc(p.rsrc) + '، ' : ''}دسامبر ۲۰۲۶</div></div>`;
}
const CAT = { see: { fa: 'دیدنی', c: 'var(--see)', i: '👁' }, eat: { fa: 'خوراک', c: 'var(--eat)', i: '🍽' }, vibe: { fa: 'حال‌وهوا', c: 'var(--vibe)', i: '✨' }, mine: { fa: 'ذخیرهٔ من', c: 'var(--mine)', i: '📌' } };
const CATHEX = { see: '#1b998b', eat: '#e8590c', vibe: '#7b4fd6', mine: '#c2185b' };
const TIER = { easy: { fa: 'قدم‌زدن آرام', c: 'var(--easy)', i: '🚶', hex: '#2a9d8f' }, half: { fa: 'نیم‌روز', c: 'var(--half)', i: '🌿', hex: '#e9a23b' }, far: { fa: 'ماجراجویی', c: 'var(--far)', i: '🧭', hex: '#e76f51' } };
const EFF = ['', '🟢 آسان', '🟡 متوسط', '🔴 سخت‌تر'];
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }
function placeById(id) { for (const d of DAYS) for (const p of d.places) if (p.id === id) return [p, d]; const c = custom.find(x => x.id === id); return c ? [c, DAYS.find(d => d.id === c.day)] : [null, null]; }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('کپی شد ✓'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('کپی شد ✓'); }
}
const tgShare = (url, text) => 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text);
const b64e = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));

/* ---------- day selection ---------- */
let cur = (() => {
  const t = todayISO(), i = DAYS.findIndex(d => d.date === t);
  if (i >= 0) return i;
  const s = store.get('day', 0); return Math.min(Math.max(0, s), DAYS.length - 1);
})();
let view = 'day';
function day() { return DAYS[cur]; }
function renderDays() {
  const t = todayISO();
  $('#days').innerHTML = DAYS.map((d, i) => `<button data-i="${i}" class="${i === cur ? 'on' : ''} ${d.date === t ? 'today' : ''}">${fa('روز ' + d.n)}<small>${esc(d.sea ? 'دریا' : d.embark ? 'سوار شدن' : d.last ? 'برگشت' : d.islandFa)}</small></button>`).join('');
  $$('#days button').forEach(b => b.onclick = () => { cur = +b.dataset.i; store.set('day', cur); planSel = 'all'; render(); });
  const on = $('#days button.on'); on && on.scrollIntoView({ inline: 'center', block: 'nearest' });
}

/* ---------- FOOTWEAR ---------- */
const SHOES = {
  sand: ['🩴', 'شن: صندل یا کفش سبک؛ کفش ورزشی پر از شن می‌شود'],
  grip: ['👟', 'کفش بسته با کف آج‌دار؛ پله، سنگ یا شیب لیز'],
  hike: ['🥾', 'کفش پیاده‌روی و لباس گرم؛ مسیر خاکی یا سنگی'],
};
const shoeLine = p => p.shoes && SHOES[p.shoes] ? `<div class="shoe">${SHOES[p.shoes][0]} ${SHOES[p.shoes][1]}</div>` : '';

/* ---------- ROUTES (OSRM on routing.openstreetmap.de, cached for offline) ---------- */
const MODE = { w: { fa: 'پیاده', i: '🚶' }, d: { fa: 'ماشین/تاکسی', i: '🚕' }, c: { fa: 'تله‌کابین', i: '🚡' }, t: { fa: 'شن یا مسیر خاکی', i: '🥾' } };
let RT = store.get('rt', {});
const rtKey = (m, a, b) => m + ':' + [a.lat, a.lon, b.lat, b.lon].map(x => (+x).toFixed(4)).join(',');
function parsePath(str, d) {
  const t = str.split(/\s+/), legs = [];
  const pt = id => id === 'port' ? d.port : placeById(id)[0];
  for (let i = 0; i + 2 < t.length; i += 2) { const a = pt(t[i]), b = pt(t[i + 2]); if (a && b && (a.lat !== b.lat || a.lon !== b.lon)) legs.push({ a, b, m: t[i + 1] }); }
  return legs;
}
const rtQueue = []; let rtRunning = false, rtCbs = [], rtPromise = null;
function needRoute(l) { return (l.m === 'w' || l.m === 'd') && !RT[rtKey(l.m, l.a, l.b)]; }
function queueRoutes(legs, onDone) {
  legs.filter(needRoute).forEach(l => { if (!rtQueue.some(q => rtKey(q.m, q.a, q.b) === rtKey(l.m, l.a, l.b))) rtQueue.push(l); });
  if (onDone) rtCbs.push(onDone);
  if (!rtRunning) rtPromise = runRoutes();
  return rtPromise || Promise.resolve();
}
async function runRoutes() {
  if (!navigator.onLine) { rtCbs = []; return; }
  rtRunning = true; let got = 0;
  while (rtQueue.length) {
    const l = rtQueue.shift();
    const prof = l.m === 'w' ? 'foot' : 'car';
    try {
      const r = await fetch(`https://routing.openstreetmap.de/routed-${prof}/route/v1/driving/${l.a.lon},${l.a.lat};${l.b.lon},${l.b.lat}?overview=full&geometries=geojson`);
      if (r.ok) {
        const j = await r.json(), R = j.routes && j.routes[0];
        if (R) {
          let c = R.geometry.coordinates; const step = Math.max(1, Math.ceil(c.length / 250));
          c = c.filter((_, i) => i % step === 0 || i === c.length - 1).map(([x, y]) => [+y.toFixed(5), +x.toFixed(5)]);
          RT[rtKey(l.m, l.a, l.b)] = { c, km: R.distance / 1000, min: R.duration / 60 }; got++;
          if (got % 4 === 0) store.set('rt', RT);
        }
      }
    } catch (e) { break; }
    await new Promise(r => setTimeout(r, 350));   // be gentle with the free service
  }
  store.set('rt', RT); rtRunning = false;
  const cbs = rtCbs; rtCbs = [];
  if (got) cbs.forEach(f => { try { f(); } catch (e) {} });
}
function legKm(l) { const r = RT[rtKey(l.m, l.a, l.b)]; return r ? r.km : km(l.a, l.b) * (l.m === 'd' ? 1.35 : l.m === 'w' ? 1.3 : 1); }
function planLegs(pl, d) { return (pl.paths || []).flatMap(p => parsePath(p, d)); }
function planTravel(pl, d) {
  if (!pl.paths) return '';
  const legs = parsePath(pl.paths[0], d), sum = { w: 0, d: 0, c: 0, t: 0 };
  legs.forEach(l => sum[l.m] += legKm(l));
  const fmt = v => fa(v < 10 ? v.toFixed(1).replace('.', '٫') : Math.round(v));
  const parts = [];
  if (sum.w + sum.t > 0.05) parts.push(`🚶 حدود ${fmt(sum.w + sum.t)} کیلومتر پیاده`);
  if (sum.d > 0.05) parts.push(`🚕 حدود ${fmt(sum.d)} کیلومتر با ماشین`);
  if (sum.c) parts.push('🚡 تله‌کابین');
  return parts.length ? `<div class="trans">🧭 ${parts.join(' · ')}${pl.paths.length > 1 ? ' (مسیر اول)' : ''}</div>` : '';
}
function planShoes(pl) {
  const ks = [...new Set(pl.places.map(id => (placeById(id)[0] || {}).shoes).filter(Boolean))];
  return ks.length ? `<div class="shoe">${ks.map(k => SHOES[k][0] + ' ' + SHOES[k][1]).join('<br>')}</div>` : '';
}

/* ---------- WEATHER (Open-Meteo, cached for offline) ---------- */
const WXKEY = 'wx3';
let wx = store.get(WXKEY, null);       // {t, pts:{key:{time:[],...}}}
let wxBusy = false;
function wxPoints() {
  const pts = [];
  for (const d of DAYS) {
    if (!d.port || d.embark || d.last || d.sea) continue;
    pts.push([d.id + 'p', d.port.lat, d.port.lon]);
    if (d.hp) pts.push([d.id + 'h', d.hp.lat, d.hp.lon]);
  }
  return pts;
}
async function fetchWx(force) {
  if (wxBusy || !navigator.onLine) return;
  if (!force && wx && Date.now() - wx.t < 2 * 3600e3) return;
  wxBusy = true;
  try {
    const P = wxPoints();
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + P.map(x => x[1]).join(',') + '&longitude=' + P.map(x => x[2]).join(',') +
      '&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,cloud_cover,weather_code&daily=uv_index_max&forecast_days=16&timezone=GMT';
    const r = await fetch(u); if (!r.ok) throw new Error(r.status);
    let j = await r.json(); if (!Array.isArray(j)) j = [j];
    const pts = {}, daily = {}; P.forEach((x, i) => { if (j[i] && j[i].hourly) pts[x[0]] = j[i].hourly; if (j[i] && j[i].daily) daily[x[0]] = j[i].daily; });
    wx = { t: Date.now(), pts, daily }; store.set(WXKEY, wx);
    if (view === 'day' || view === 'more') render();
  } catch (e) { /* stay with cache */ } finally { wxBusy = false; }
}
const WXI = c => c === 0 ? '☀️' : c <= 2 ? '🌤' : c === 3 ? '☁️' : c <= 48 ? '🌫' : c <= 57 ? '🌦' : c <= 67 ? '🌧' : c <= 77 ? '🌨' : c <= 82 ? '🌦' : '⛈';
function wxSummary(d) {
  if (!wx || !wx.pts || !wx.pts[d.id + 'p']) return null;
  const H = wx.pts[d.id + 'p'];
  const h0 = d.arr ? +d.arr.slice(0, 2) : 9, h1 = d.dep ? Math.min(+d.dep.slice(0, 2), 21) : 18;
  const idx = H.time.map((t, i) => [t, i]).filter(([t]) => t.startsWith(d.date) && +t.slice(11, 13) >= h0 && +t.slice(11, 13) <= h1).map(x => x[1]);
  if (!idx.length) return null;
  const g = k => idx.map(i => H[k][i]).filter(v => v != null);
  const max = a => a.length ? Math.max(...a) : 0, sum = a => a.reduce((x, y) => x + y, 0), avg = a => a.length ? sum(a) / a.length : 0;
  const codes = g('weather_code');
  const S = { tmax: max(g('temperature_2m')), tmin: Math.min(...g('temperature_2m')), pp: max(g('precipitation_probability')), rain: sum(g('precipitation')),
    gust: max(g('wind_gusts_10m')), wind: max(g('wind_speed_10m')), cloud: avg(g('cloud_cover')), code: max(codes),
    hours: idx.filter((_, k) => k % 2 === 0).map(i => ({ h: H.time[i].slice(11, 13), t: H.temperature_2m[i], p: H.precipitation_probability[i], c: H.weather_code[i] })) };
  if (d.hp && wx.pts[d.id + 'h']) {
    const Hh = wx.pts[d.id + 'h'];
    const ih = Hh.time.map((t, i) => [t, i]).filter(([t]) => t.startsWith(d.date) && +t.slice(11, 13) >= 8 && +t.slice(11, 13) <= 13).map(x => x[1]);
    S.hpCloud = avg(ih.map(i => Hh.cloud_cover[i]).filter(v => v != null)); S.hpT = Math.min(...ih.map(i => Hh.temperature_2m[i]));
  }
  S.cond = [];
  if (S.gust >= 50) S.cond.push('wind'); else if (S.gust >= 38) S.windy = true;
  if ((S.pp >= 60 && S.rain >= 1.5) || S.rain >= 4) S.cond.push('rain'); else if (S.pp >= 35) S.showers = true;
  if ((S.hpCloud != null && S.hpCloud >= 75) || S.cloud >= 90) S.cond.push('cloud');
  S.ahead = Math.round((portTime(d, '12:00') - Date.now()) / 864e5);
  return S;
}
function wxCard(d) {
  if (!d.port || d.embark || d.last || d.sea) return '';
  const S = wxSummary(d);
  if (!S) {
    const days = Math.round((portTime(d, '12:00') - Date.now()) / 864e5);
    if (days < -1) return '';
    return `<div class="wx"><b>🌦 پیش‌بینی هوا</b><p class="small" style="margin:4px 0 0">${days > 15 ? 'پیش‌بینی از ۱۶ روز قبل در دسترس است.' : navigator.onLine ? 'در حال دریافت پیش‌بینی…' : 'برای دیدن پیش‌بینی، یک بار با اینترنت اپ را باز کنید.'}</p></div>`;
  }
  const adv = [];
  if (S.cond.includes('wind')) adv.push(['💨', d.wx.wind]);
  if (S.cond.includes('rain')) adv.push(['☔', d.wx.rain]);
  if (S.cond.includes('cloud') && d.wx.cloud) adv.push(['☁️', d.wx.cloud]);
  if (!adv.length) adv.push(['👍', d.wx.good]);
  if (S.showers && !S.cond.includes('rain')) adv.push(['🌂', 'احتمال رگبار کوتاه هست؛ یک بارانی سبک یا چتر کوچک بردارید.']);
  if (S.windy && !S.cond.includes('wind')) adv.push(['🍃', 'باد نسبتاً تند است؛ یک لایهٔ بادگیر همراه داشته باشید.']);
  adv.push(...sunUvAdvice(d));
  if (S.tmax < 18 || (S.hpT != null && S.hpT < 12)) adv.push(['🧥', `هوا خنک است${S.hpT != null ? ` (در ${d.hp.name} حدود ${fa(Math.round(S.hpT))}°)` : ''}؛ لباس گرم بیاورید.`]);
  const age = Math.round((Date.now() - wx.t) / 60000);
  return `<div class="wx">
    <div class="wx-h"><span class="wx-i">${WXI(S.code)}</span><div><b>هوای ${esc(d.islandFa)} · ${esc(d.dow)}</b>
      <div class="wx-n">${fa(Math.round(S.tmax))}° <small>/ ${fa(Math.round(S.tmin))}°</small> · 💨 ${fa(Math.round(S.gust))} <small>کیلومتر بر ساعت</small> · ☔ ${fa(Math.round(S.pp))}٪</div></div></div>
    <div class="wx-hours">${S.hours.map(h => `<div>${fa(h.h)}<br>${WXI(h.c)}<br>${fa(Math.round(h.t))}°<br><span>${fa(h.p ?? 0)}٪</span></div>`).join('')}</div>
    <ul class="wx-a">${adv.map(([i, t]) => `<li>${i} ${esc(t)}</li>`).join('')}</ul>
    <div class="small">${S.ahead > 3 ? '⚠️ پیش‌بینی برای بیش از ۳ روز بعد دقیق نیست؛ شب قبل دوباره نگاه کنید. ' : ''}ساعت‌های بندر (${fa(d.arr || '')}–${fa(d.dep || '')}) · منبع: Open-Meteo · به‌روزشده ${age < 60 ? fa(age) + ' دقیقه' : fa(Math.round(age / 60)) + ' ساعت'} پیش</div>
  </div>`;
}
function wxBadge(pl, d) {
  const S = d.wx && wxSummary(d); if (!S || !S.cond.length) return '';
  const bad = (pl.wx || []).some(c => S.cond.includes(c));
  return bad ? '<span class="wxb bad">⚠️ با هوای پیش‌بینی‌شده توصیه نمی‌شود</span>' : '<span class="wxb ok">✓ با این هوا مناسب</span>';
}

/* ---------- DAY view ---------- */
let catFilter = 'all';
function statusLine(d) {
  if (d.sea || !d.dep) return '';
  const now = new Date(), aa = portTime(d, allAboard(d)), arr = portTime(d, d.arr);
  if (d.date !== todayISO()) return '';
  if (now > aa) return `<div class="status">زمان all aboard گذشته است!</div>`;
  if (arr && now < arr) return `<div class="status ok">کشتی ساعت ${hm(arr)} می‌رسد</div>`;
  return `<div class="status">⏳ ${dur((aa - now) / 60000)} تا all aboard (${hm(aa)})</div>`;
}
function placeCard(p, d, n) {
  const c = CAT[p.cat] || CAT.mine, isStar = starred.has(p.id);
  let dist = '';
  if (d.port && p.lat) {
    const ds = km(d.port, p);
    dist = `⛴ ${fmtKm(ds)} از کشتی`;
    if (me && km(me, d.port) < 80) { const k = km(me, p); dist += k < 0.03 ? ' · 📍 همین‌جا هستید' : ` · 📍 ${fmtKm(k)} از شما`; }
  }
  return `<div class="place" style="--c:${c.c}">
    <div class="dot">${n ? fa(n) : c.i}</div>
    <div><div class="nm">${esc(p.name)}</div>
      <div class="cat">${c.fa}${p.effort ? ' · ' + EFF[p.effort] : ''}</div>
      <p>${esc(p.desc || p.note || '')}</p>
      ${dist ? `<div class="dist">${dist}</div>` : ''}
      ${xmBadge(p)}${shoeLine(p)}
      ${ratingHtml(p)}
      ${p.src ? `<div class="srcs">📚 ${p.src.map(([t, u]) => /^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : '').join(' · ')}</div>` : ''}</div>
    <div class="btns">
      <button class="star" data-star="${esc(p.id)}" aria-label="ذخیره">${isStar ? '⭐' : '☆'}</button>
      ${p.lat ? `<button class="btn sm alt" data-onmap="${esc(p.id)}">🗺 روی نقشه</button>` : ''}
      ${p.lat || p.name ? `<a class="btn sm alt" href="${gmapPlace(p, d)}" target="_blank" rel="noopener">Google Maps</a>` : ''}
      ${p.lat ? `<a class="btn sm alt" href="${amapPlace(p, d)}" target="_blank" rel="noopener">Apple Maps</a>` : ''}
      ${!p.geo && !String(p.id).startsWith('c') ? `<a class="btn sm alt" href="${taSearch(p, d)}" target="_blank" rel="noopener">Tripadvisor</a>` : ''}
      ${p.link || p.url ? `<a class="btn sm alt" href="${esc(p.link || p.url)}" target="_blank" rel="noopener">🔗 سایت</a>` : ''}
      <button class="btn sm alt" data-share="${esc(p.id)}">↗ اشتراک</button>
    </div></div>`;
}
function planCard(pl, d, idx, openSet) {
  const T = TIER[pl.tier];
  const pts = (pl.routes || [pl.places]).map(r => r.map(id => placeById(id)[0]).filter(Boolean));
  const mode = pl.tier === 'easy' ? 'walking' : 'driving';
  const route0 = d.port ? [...pts[0], d.port] : pts[0];
  const isOpen = openSet ? openSet.has(pl.tier) : idx === 1 && !d.sea;
  return `<details class="plan" data-k="${pl.tier}" style="--c:${T.c}" ${isOpen ? 'open' : ''}>
    <summary><div class="tier">${T.i} ${T.fa} ${wxBadge(pl, d)} ${planXmasBadge(pl)}</div><h3>${esc(pl.title)}</h3>
      <div class="meta"><span>⏱ ${esc(pl.time)}</span><span>💶 ${esc(pl.cost)}</span><span>${EFF[pl.effort] || ''}</span></div></summary>
    <div class="body"><p class="sum">${esc(pl.summary)}</p>${planXmas(pl)}
      <ol class="steps">${pl.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
      ${pl.transport && pl.transport !== '—' ? `<div class="trans">🚏 ${esc(pl.transport)}</div>` : ''}
      ${planTravel(pl, d)}${climbLine(pl, d)}${planShoes(pl)}
      ${pts[0].length ? `<div class="btns">
        <button class="btn" data-plan="${pl.tier}">🗺 نمایش روی نقشه</button>
        <a class="btn alt" href="${gmapDir(route0, mode)}" target="_blank" rel="noopener">مسیر در Google Maps</a>
        <a class="btn alt" href="${amapDir(pts[0][0], mode)}" target="_blank" rel="noopener">Apple Maps (اولین مقصد)</a>
        ${pts[1] ? `<a class="btn alt" href="${gmapDir(d.port ? [...pts[1], d.port] : pts[1], mode)}" target="_blank" rel="noopener">مسیر دوم در Google Maps</a>` : ''}
      </div>` : ''}
    </div></details>`;
}
let lastDayRendered = null;
function renderDay() {
  const d = day();
  const openSet = lastDayRendered === d.id ? new Set($$('#v-day details.plan').filter(x => x.open).map(x => x.dataset.k)) : null;
  lastDayRendered = d.id;
  const dep = portTime(d, d.dep), arr = portTime(d, d.arr), aa = d.allAboard ? portTime(d, allAboard(d)) : null;
  const mine = custom.filter(c => c.day === d.id);
  const list = d.places.filter(p => catFilter === 'all' || (catFilter === 'star' ? starred.has(p.id) : p.cat === catFilter));
  $('#v-day').innerHTML = `
  <div class="hero">
    <h1><small>${esc(d.dow)} ${dateFa(d)} · ${fa('روز ' + d.n)}</small>${esc(d.sea ? 'روز دریا' : d.islandFa)}${d.town ? ` <span class="ltr" style="font-size:15px;opacity:.8">· ${esc(d.town)}</span>` : ''}</h1>
    <p>${esc(d.headline)}</p>
    <div class="chips">
      ${arr ? `<span class="chip">⚓ رسیدن <b>${hm(arr)}</b></span>` : ''}
      ${dep ? `<span class="chip">🚢 حرکت <b>${hm(dep)}</b></span>` : ''}
      ${aa ? `<span class="chip">⏰ ${d.embark ? 'آخرین چک‌این حدود' : 'all aboard'} <b>${hm(aa)}</b></span>` : ''}
      ${sunUvChips(d)}
    </div>
  </div>
  ${toolsRow(d)}
  ${holCard(d)}
  ${meetCard(d)}
  ${wxCard(d)}
  ${d.embark || d.last ? '' : islTeaser(d)}
  <p style="margin:12px 4px 0">${esc(d.intro)}</p>
  <ul class="notes">${d.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
  ${d.checklist ? `<h2 class="sec">✅ ${d.last ? 'صبح آخر' : 'عصر اول در کشتی'}</h2><ol class="check">${d.checklist.map(c => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
  ${d.plans.length ? `<h2 class="sec">سه پیشنهاد برای امروز <small>هر کس هر کدام را که دوست دارد</small></h2>${d.plans.map((p, i) => planCard(p, d, i, openSet)).join('')}` : ''}
  ${d.places.length || mine.length ? `<h2 class="sec">جاها <small>${fa(d.places.length)} مکان</small></h2>
  <div class="filters">${[['all', 'همه'], ['see', '👁 دیدنی'], ['eat', '🍽 خوراک'], ['vibe', '✨ حال‌وهوا'], ['star', '⭐ ذخیره‌شده']].map(([k, t]) => `<button data-f="${k}" class="${catFilter === k ? 'on' : ''}">${t}</button>`).join('')}</div>
  ${list.map(p => placeCard(p, d, d.places.indexOf(p) + 1)).join('') || '<div class="empty">موردی نیست</div>'}
  ${mine.length ? `<h2 class="sec">📌 اضافه‌شده توسط شما</h2>${mine.map(p => placeCard(p, d)).join('')}` : ''}` : ''}
  ${d.last || d.embark || d.sea ? '' : `<div class="btns" style="margin-top:16px"><button class="btn or" data-go="ret">⛴ تنظیم هشدار بازگشت</button><button class="btn alt" data-vote="1">🗳 رأی دادن در تلگرام</button></div>`}`;
  bindCommon($('#v-day'));
  $$('#v-day .filters button').forEach(b => b.onclick = () => { catFilter = b.dataset.f; renderDay(); });
  if ($('#mt-me')) $('#mt-me').onchange = e => { settings.me = e.target.value; saveAll(); renderDay(); };
  // fetch walking routes + hill data for the plan cards (once; cached for offline)
  if (navigator.onLine && d.plans.length) {
    const legs = d.plans.flatMap(p => planLegs(p, d)).filter(l => l.m === 'w');
    const redraw = () => { if (view === 'day' && day() === d) { const y = scrollY; renderDay(); scrollTo(0, y); } };
    queueRoutes(legs, () => { queueElev(legs, redraw); redraw(); });
    queueElev(legs, redraw);
  }
}
function islTeaser(d) {
  const x = (window.ISLANDS || []).find(i => i.days.includes(d.id));
  if (!x) return '';
  return `<button class="teaser" data-isltab="1"><img src="${esc(x.photo.src)}" alt="" loading="lazy" crossorigin="anonymous" onerror="this.remove()"><span>🏝 آشنایی با ${esc(x.fa)}<small>دیدنی‌ها، عکس‌ها و منابع</small></span></button>`;
}
function bindCommon(root) {
  $$('[data-isltab]', root).forEach(b => b.onclick = () => { islJump = true; show('isl'); });
  $$('[data-star]', root).forEach(b => b.onclick = () => { const id = b.dataset.star; starred.has(id) ? starred.delete(id) : starred.add(id); saveAll(); b.textContent = starred.has(id) ? '⭐' : '☆'; toast(starred.has(id) ? 'به ذخیره‌ها اضافه شد' : 'از ذخیره‌ها حذف شد'); });
  $$('[data-onmap]', root).forEach(b => b.onclick = () => { closeSheet(); focusId = b.dataset.onmap; show('map'); });
  $$('[data-plan]', root).forEach(b => b.onclick = () => { planSel = b.dataset.plan; show('map'); });
  $$('[data-share]', root).forEach(b => b.onclick = () => sharePlace(b.dataset.share));
  $$('[data-go]', root).forEach(b => b.onclick = () => show(b.dataset.go));
  $$('[data-vote]', root).forEach(b => b.onclick = () => tgVote(day()));
  $$('[data-tool]', root).forEach(b => b.onclick = () => tool(b.dataset.tool));
  $$('[data-meetmap]', root).forEach(b => b.onclick = () => { meetFocus = b.dataset.meetmap; show('map'); });
}

/* ---------- MAP view ---------- */
let meetFocus = null;
let map, layers, planSel = 'all', focusId = null, meMarker, meCircle, tileLayer, landLayer;
function initMap() {
  if (map) return;
  map = L.map('map', { zoomControl: true, attributionControl: true, preferCanvas: false });
  map.attributionControl.setPrefix('');
  // offline base: island outlines
  const land = [];
  for (const k in MAPS) for (const r of MAPS[k].rings) land.push(smoothRing(r, MAPS[k].smooth).map(([x, y]) => [y, x]));
  // offline fallback only: a rough island outline, shown below the tiles and only when street tiles can't be loaded
  map.createPane('land'); map.getPane('land').style.zIndex = 150;
  landLayer = L.polygon(land, { pane: 'land', color: '#b9a07a', weight: 1.5, fillColor: '#efe6d2', fillOpacity: 1, interactive: false });
  // offline: stretch the saved zoom-16 tiles instead of asking for missing zoom 17+ tiles
  tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, maxNativeZoom: navigator.onLine ? 19 : 16, crossOrigin: true, attribution: '© OpenStreetMap' }).addTo(map);
  addEventListener('offline', () => { tileLayer.options.maxNativeZoom = 16; tileLayer.redraw(); });
  addEventListener('online', () => { tileLayer.options.maxNativeZoom = 19; tileLayer.redraw(); });
  tileLayer.on('tileerror', () => { if (!map.hasLayer(landLayer)) landLayer.addTo(map); });
  tileLayer.on('load', () => { if (navigator.onLine && map.hasLayer(landLayer)) landLayer.remove(); });
  if (!navigator.onLine) landLayer.addTo(map);
  addEventListener('offline', () => { if (!map.hasLayer(landLayer)) landLayer.addTo(map); });
  layers = L.layerGroup().addTo(map);
  $('#locate').onclick = () => locate(m => { drawMe(); map.setView([m.lat, m.lon], Math.max(map.getZoom(), 15)); });
  $('#fitall').onclick = () => fitDay();
}
function smoothRing(r, smooth) {
  if (!smooth || r.length < 4) return r;
  const out = [], n = r.length - 1;   // closed ring
  for (let i = 0; i < n; i++) {
    const p0 = r[(i - 1 + n) % n], p1 = r[i], p2 = r[(i + 1) % n], p3 = r[(i + 2) % n];
    for (let t = 0; t < 1; t += 0.25) {
      const t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(out[0]); return out;
}
function pinIcon(color, label, dim) {
  return L.divIcon({ className: '', html: `<div class="pin${dim ? ' dim' : ''}" style="--c:${color}"><span>${label}</span></div>`, iconSize: [28, 28], iconAnchor: [14, 28], popupAnchor: [0, -26] });
}
function popupHtml(p, d) {
  return `<b>${esc(p.name)}</b>${p.xmas ? `<span class="xmp ${p.xmas[0]}">🎄 ${XM[p.xmas[0]][0]} ${esc(p.xmas[2] || XM[p.xmas[0]][1])}</span><br>` : ''}${esc((p.desc || p.note || '').slice(0, 140))}${(p.desc || '').length > 140 ? '…' : ''}
  <div class="btns"><a class="btn sm" href="${gmapPlace(p, d)}" target="_blank" rel="noopener">Google Maps</a><a class="btn sm alt" href="${amapPlace(p, d)}" target="_blank" rel="noopener">Apple Maps</a><button class="btn sm alt" data-detail="${esc(p.id)}">بیشتر</button></div>`;
}
function renderMap() {
  initMap();
  const d = day();
  const bar = [['all', 'همهٔ جاها', '#0b2545'], ...d.plans.map(p => [p.tier, TIER[p.tier].i + ' ' + TIER[p.tier].fa, TIER[p.tier].hex])];
  $('#mapbar').innerHTML = d.map && d.plans.length ? bar.map(([k, t, c]) => `<button data-k="${k}" class="${planSel === k ? 'on' : ''}" style="--c:${c}">${t}</button>`).join('') : (d.sea ? '<span class="small">امروز در دریا هستیم؛ نقشه‌ای برای امروز نیست.</span>' : '<span class="small">امروز برنامهٔ گشت نداریم؛ محل کشتی روی نقشه است.</span>');
  $$('#mapbar button').forEach(b => b.onclick = () => { planSel = b.dataset.k; renderMap(); });
  layers.clearLayers();
  if (!d.map) { map.setView([28.6, -15.5], 7); return; }
  const plan = d.plans.find(p => p.tier === planSel);
  const inPlan = new Set(plan ? plan.places : d.places.map(p => p.id));
  // routes
  const allLegs = d.plans.flatMap(p => planLegs(p, d));
  if (navigator.onLine) queueRoutes(allLegs, () => { if (view === 'map' && day() === d) drawRoutes(d.plans.find(p => p.tier === planSel), d); });
  drawRoutes(plan, d);
  $('#legend').hidden = !d.plans.length;
  $('#legend').innerHTML = plan ? `<span><i class="lg d"></i>ماشین/تاکسی</span><span><i class="lg w"></i>پیاده</span><span><i class="lg c"></i>تله‌کابین</span><span><i class="lg t"></i>شن یا مسیر خاکی</span>` : '<span class="small">برای دیدن مسیر، یکی از برنامه‌ها را بالای نقشه انتخاب کنید.</span>';
  d.places.forEach((p, i) => {
    if (!isFinite(p.lat) || !isFinite(p.lon)) return;   // listed without a confirmed address: no pin
    const m = L.marker([p.lat, p.lon], { icon: pinIcon(CATHEX[p.cat], fa(i + 1), !inPlan.has(p.id)), zIndexOffset: inPlan.has(p.id) ? 500 : 0 }).addTo(layers);
    m.bindPopup(popupHtml(p, d), { maxWidth: 260 });
    m._pid = p.id;
  });
  custom.filter(c => c.day === d.id && c.lat).forEach(p => {
    L.marker([p.lat, p.lon], { icon: pinIcon(CATHEX.mine, '📌') }).addTo(layers).bindPopup(popupHtml(p, d), { maxWidth: 260 })._pid = p.id;
  });
  const MT = meets[d.id];
  if (MT && MT.g) MT.g.forEach(g => {
    const ll = meetLL(d, g); if (!ll) return;
    const mk = L.marker([ll.lat, ll.lon], { icon: L.divIcon({ className: '', html: `<div class="meetpin" style="--c:${TIER[g.k].hex}">🤝</div>`, iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] }), zIndexOffset: 1500 }).addTo(layers);
    mk.bindPopup(`<b>قرار ${TIER[g.k].i} ${TIER[g.k].fa}</b>${g.t ? 'ساعت ' + fa(g.t) + ' · ' : ''}${esc(meetPlaceName(d, g))}${g.i.length ? '<br>👤 ' + g.i.map(i => esc(MT.p[i] || '')).join('، ') : ''}${g.x ? '<br>📝 ' + esc(g.x) : ''}`);
    mk._meet = g.k;
  });
  if (d.port) L.marker([d.port.lat, d.port.lon], { icon: L.divIcon({ className: '', html: '<div class="shipico">🛳</div>', iconSize: [28, 28], iconAnchor: [14, 14] }), zIndexOffset: 1000 }).addTo(layers).bindPopup(`<b>${esc(d.port.name)}</b>کشتی ما · ${d.last ? `رسیدن ${hm(portTime(d, d.arr))}، پیاده شدن` : d.embark ? `حرکت ${hm(portTime(d, d.dep))}` : `all aboard ${hm(portTime(d, allAboard(d)))}`}`);
  drawMe();
  setTimeout(() => {
    map.invalidateSize();
    if (meetFocus) {
      const k = meetFocus; meetFocus = null; let hit = null;
      layers.eachLayer(l => { if (l._meet === k) hit = l; });
      if (hit) { map.setView(hit.getLatLng(), 16); hit.openPopup(); return; }
    }
    if (focusId) {
      const [p] = placeById(focusId); focusId = null;
      if (p) { map.setView([p.lat, p.lon], 15); layers.eachLayer(l => { if (l._pid === p.id) l.openPopup(); }); return; }
    }
    fitDay(plan);
  }, 60);
}
let routeLayer;
function drawRoutes(plan, d) {
  if (routeLayer) routeLayer.remove();
  routeLayer = L.layerGroup().addTo(map);
  if (!plan || !plan.paths) return;
  const col = TIER[plan.tier].hex;
  plan.paths.forEach((p, ri) => parsePath(p, d).forEach(l => {
    const r = RT[rtKey(l.m, l.a, l.b)];
    const pts = r ? r.c : [[l.a.lat, l.a.lon], [l.b.lat, l.b.lon]];
    const approx = !r && (l.m === 'w' || l.m === 'd');
    const op = ri ? .55 : .9;
    if (l.m === 'd') {
      L.polyline(pts, { color: '#ffffff', weight: 8, opacity: op, interactive: false }).addTo(routeLayer);
      L.polyline(pts, { color: col, weight: 5, opacity: op, dashArray: approx ? '6 8' : null }).addTo(routeLayer);
    } else if (l.m === 'w') {
      L.polyline(pts, { color: col, weight: 6, opacity: op, dashArray: approx ? '1 12' : '1 9', lineCap: 'round' }).addTo(routeLayer);
    } else if (l.m === 'c') {
      L.polyline(pts, { color: '#5e35b1', weight: 4, opacity: op, dashArray: '12 8' }).addTo(routeLayer);
      const mid = [(l.a.lat + l.b.lat) / 2, (l.a.lon + l.b.lon) / 2];
      L.marker(mid, { icon: L.divIcon({ className: '', html: '<div class="legico">🚡</div>', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false }).addTo(routeLayer);
    } else {
      L.polyline(pts, { color: '#a0522d', weight: 5, opacity: op, dashArray: '2 7', lineCap: 'round' }).addTo(routeLayer);
    }
  }));
}
function fitDay(plan) {
  const d = day(); if (!d.map) return;
  const ids = plan ? plan.places : null;
  const pts = d.places.filter(p => (!ids || ids.includes(p.id)) && isFinite(p.lat) && isFinite(p.lon)).map(p => [p.lat, p.lon]);
  if (d.port) pts.push([d.port.lat, d.port.lon]);
  if (pts.length) map.fitBounds(pts, { padding: [36, 36], maxZoom: 15 });
}
function drawMe() {
  if (!map || !me) return;
  if (!meMarker) {
    meMarker = L.marker([me.lat, me.lon], { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 2000 }).addTo(map).bindPopup('شما اینجا هستید');
    meCircle = L.circle([me.lat, me.lon], { radius: me.acc || 30, color: '#1e88e5', weight: 1, fillOpacity: .08, interactive: false }).addTo(map);
  } else { meMarker.setLatLng([me.lat, me.lon]); meCircle.setLatLng([me.lat, me.lon]).setRadius(me.acc || 30); }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-detail]'); if (!b) return;
  const [p, d] = placeById(b.dataset.detail); if (!p) return;
  openSheet(placeCard(p, d));
});

/* ---------- RETURN view ---------- */
let retCalc = null;
async function routeTo(from, to, prof) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://routing.openstreetmap.de/routed-${prof}/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`, { signal: ctl.signal });
    if (!r.ok) return null; const j = await r.json(); const R = j.routes && j.routes[0];
    return R ? { km: R.distance / 1000, min: R.duration / 60 } : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
async function routedReturn(d, pos) {
  if (!navigator.onLine) return null;
  const [w, c] = await Promise.all([routeTo(pos, d.port, 'foot'), routeTo(pos, d.port, 'car')]);
  return w || c ? { w, c } : null;
}
function routedMin(rt, mode, d) {
  if (!rt) return null;
  if (mode === 'walk') return rt.w ? rt.w.min * (d.map === 'madeira' ? 1.3 : 1.1) : null;   // hills and crowds
  if (!rt.c) return null;
  const drive = rt.c.min * 1.25;                                                       // town traffic
  return mode === 'taxi' ? drive + 10 : mode === 'car' ? drive + 15 : drive * 1.4 + 20;
}
function computeReturn(d, distKm, rt) {
  const roadKm = rt ? (rt.w || rt.c).km : null;
  const mode = settings.mode === 'auto' ? autoMode(rt && rt.w ? rt.w.km : distKm * 1.3 > 2.3 ? 99 : distKm) : settings.mode;
  const tmin = routedMin(rt, mode, d) ?? travelMin(distKm, mode, d);
  const aa = portTime(d, allAboard(d));
  const leave = new Date(aa - (settings.buffer + tmin) * 60000);
  leave.setUTCMinutes(Math.floor(leave.getUTCMinutes() / 5) * 5, 0, 0);
  const alarm = new Date(leave - 15 * 60000);
  const alt = mode === 'walk' ? ['taxi', routedMin(rt, 'taxi', d) ?? travelMin(distKm, 'taxi', d)] : ['walk', routedMin(rt, 'walk', d) ?? travelMin(distKm, 'walk', d)];
  return { mode, tmin, aa, leave, alarm, distKm, rt, routed: !!(rt && routedMin(rt, mode, d) != null), alt,
    showKm: mode === 'walk' ? (rt && rt.w ? rt.w.km : null) : (rt && rt.c ? rt.c.km : null) };
}
function renderRet() {
  const d = day();
  const el = $('#v-ret');
  if (d.sea || !d.allAboard || d.embark) {
    el.innerHTML = `<div class="hero"><h1><small>${esc(d.dow)} ${dateFa(d)}</small>${d.sea ? 'روز دریا' : d.embark ? 'سوار شدن' : 'پیاده شدن'}</h1><p>${d.sea ? 'امروز در دریا هستیم؛ هشدار بازگشت لازم نیست.' : d.embark ? 'امروز فقط سوار کشتی می‌شویم؛ آخرین زمان چک‌این را روی بلیت یا اپ MSC ببینید.' : 'امروز سفر تمام می‌شود. نکته‌های پیاده شدن را در صفحهٔ برنامه ببینید.'}</p></div>`;
    return;
  }
  const aaT = portTime(d, allAboard(d)), dep = portTime(d, d.dep);
  const r = retCalc && retCalc.day === d.id ? retCalc : null;
  const now = new Date();
  el.innerHTML = `
  <div class="hero"><h1><small>${esc(d.dow)} ${dateFa(d)} · ${esc(d.islandFa)}</small>بازگشت به کشتی</h1>
    <div class="chips"><span class="chip">🚢 حرکت <b>${hm(dep)}</b></span><span class="chip">⏰ all aboard <b>${hm(aaT)}</b></span></div>
    ${d.allAboardNote ? `<p>${esc(d.allAboardNote)}</p>` : ''}${statusLine(d)}</div>

  <div class="card"><h3>تنظیمات</h3>
    <div class="row"><label>ساعت all aboard</label><input type="time" id="aa" value="${allAboard(d)}"> <span class="small">از برنامهٔ روزانهٔ کشتی</span></div>
    <div class="row"><label>فاصلهٔ اطمینان</label><div class="seg" id="buf">${[15, 30, 45, 60].map(b => `<button data-b="${b}" class="${settings.buffer === b ? 'on' : ''}">${fa(b)} دقیقه</button>`).join('')}</div></div>
    <div class="row"><label>وسیلهٔ برگشت</label><div class="seg" id="mode">${[['auto', 'خودکار'], ...Object.entries(MODES).map(([k, v]) => [k, v.icon + ' ' + v.fa])].map(([k, t]) => `<button data-m="${k}" class="${settings.mode === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
  </div>

  <div class="card"><h3>📍 از جایی که هستم</h3>
    <p class="small" style="margin:0">موقعیت گوشی بدون اینترنت هم کار می‌کند. زمان راه تقریبی است و برای تاکسی ۱۰ دقیقه پیدا کردن ماشین را هم حساب می‌کند.</p>
    <div class="btns"><button class="btn or" id="calc">📍 محاسبه از موقعیت من</button></div>
    <div class="btns">${[['نزدیک کشتی', 1], ['در شهر', 4], ['۱۵ کیلومتر', 15], ['۳۰ کیلومتر', 30], ['۵۰ کیلومتر', 50]].map(([t, k]) => `<button class="btn sm alt" data-km="${k}">${t}</button>`).join('')}</div>
    ${r ? `
    <div class="res">
      <div><span class="small">${r.showKm != null ? 'مسیر تا کشتی' : 'فاصلهٔ مستقیم تا کشتی'}</span><b>${fmtKm(r.showKm ?? r.distKm)}</b></div>
      <div><span class="small">زمان راه (${MODES[r.mode].icon} ${MODES[r.mode].fa})</span><b>${dur(r.tmin)}</b></div>
      <div class="hot"><span class="small">حرکت به سمت کشتی تا</span><b>${hm(r.leave)}</b></div>
      <div class="hot"><span class="small">زنگ هشدار پیشنهادی</span><b>${hm(r.alarm)}</b></div>
    </div>
    <p class="small">${r.routed ? '✓ بر اساس مسیر واقعی خیابان‌ها و پیاده‌روها (OpenStreetMap)' : '≈ تقریبی، بر اساس فاصلهٔ مستقیم' + (r.src === 'gps' && !navigator.onLine ? '؛ برای محاسبهٔ دقیق‌تر کمی اینترنت لازم است' : '')}. ${MODES[r.alt[0]].icon} با ${MODES[r.alt[0]].fa}: حدود ${dur(r.alt[1])}.</p>
    ${now > r.leave ? '<div class="warn">⚠️ همین حالا به سمت کشتی حرکت کنید!</div>' : `<p class="small">تا زمان حرکت: ${dur((r.leave - now) / 60000)}${r.src === 'gps' ? ' · بر اساس موقعیت ساعت ' + hm(new Date(r.at)) : ''}</p>`}
    <div class="btns"><button class="btn sm" data-tool="taxi">🚕 کارت تاکسی برای راننده</button><a class="btn sm alt" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${d.port.lat},${d.port.lon}&travelmode=${r.mode === 'walk' ? 'walking' : 'driving'}">مسیر تا کشتی در Google Maps</a><a class="btn sm alt" target="_blank" rel="noopener" href="https://maps.apple.com/?daddr=${d.port.lat},${d.port.lon}&dirflg=${r.mode === 'walk' ? 'w' : 'd'}">Apple Maps</a></div>
    <h3 style="margin-top:12px">🔔 هشدار بگذارید</h3>
    <div class="btns">
      <button class="btn" id="ics">📅 افزودن به تقویم گوشی</button>
      ${isAndroid ? `<a class="btn" href="${androidAlarm(r)}">⏰ زنگ ساعت اندروید</a>` : ''}
      <button class="btn alt" id="inapp">📲 هشدار داخل اپ</button>
      <button class="btn alt" id="cpy">کپی ساعت</button>
    </div>
    <p class="small">${isIOS ? 'در آیفون: «افزودن به تقویم» را بزنید و در پنجره‌ای که باز می‌شود Add را بزنید. یا در اپ Clock یک زنگ برای ساعت ' + hm(r.alarm) + ' بگذارید.' : 'رویداد تقویم دو یادآور دارد: ساعت زنگ و ساعت حرکت.'} هشدار داخل اپ فقط وقتی اپ باز است کار می‌کند. اگر جای دیگری رفتید، دوباره «محاسبه» را بزنید و هشدار را به‌روز کنید.</p>
    ` : ''}
  </div>
  <div class="btns" style="margin-top:12px"><button class="btn alt" data-tool="taxi">🚕 کارت تاکسی</button><button class="btn alt" data-tool="back">✅ رسیدم به کشتی</button><button class="btn alt" data-tool="sos">🆘 اضطراری</button></div>`;
  bindCommon(el);
  $('#aa').onchange = e => { settings.aa[d.id] = e.target.value; saveAll(); if (retCalc) recalc(); renderRet(); };
  $$('#buf button').forEach(b => b.onclick = () => { settings.buffer = +b.dataset.b; saveAll(); recalc(); renderRet(); });
  $$('#mode button').forEach(b => b.onclick = () => { settings.mode = b.dataset.m; saveAll(); recalc(); renderRet(); });
  $('#calc').onclick = () => locate(async m => {
    const dist = km(m, d.port);
    if (dist > 150) { toast('شما در این جزیره نیستید؛ فاصلهٔ دستی را انتخاب کنید'); return; }
    retCalc = Object.assign(computeReturn(d, dist), { day: d.id, src: 'gps', at: Date.now(), pos: m }); renderRet();
    if (navigator.onLine) {
      toast('در حال محاسبهٔ مسیر واقعی…', 2000);
      const rt = await routedReturn(d, m);
      if (rt && retCalc && retCalc.at && retCalc.day === d.id) { retCalc = Object.assign(computeReturn(d, dist, rt), { day: d.id, src: 'gps', at: retCalc.at, pos: m }); renderRet(); }
    }
  });
  $$('[data-km]').forEach(b => b.onclick = () => { retCalc = Object.assign(computeReturn(d, +b.dataset.km), { day: d.id, src: 'manual' }); renderRet(); });
  if (r) {
    $('#ics').onclick = () => downloadIcs(d, r);
    $('#inapp').onclick = () => scheduleInApp(d, r);
    $('#cpy').onclick = () => copy(`⛴ ${d.islandFa}: حرکت به سمت کشتی تا ${hm(r.leave)} · all aboard ${hm(r.aa)}`);
  }
}
function recalc() { if (!retCalc) return; const d = DAYS.find(x => x.id === retCalc.day); retCalc = Object.assign(computeReturn(d, retCalc.distKm, retCalc.rt), { day: d.id, src: retCalc.src, at: retCalc.at, pos: retCalc.pos }); }
function androidAlarm(r) {
  // Android clock intent (port time = UTC; phone should be on local time)
  const loc = new Date(r.alarm.getTime());
  const H = loc.getHours(), M = loc.getMinutes();
  return `intent:#Intent;action=android.intent.action.SET_ALARM;i.android.intent.extra.alarm.HOUR=${H};i.android.intent.extra.alarm.MINUTES=${M};S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent('برگشت به کشتی')};B.android.intent.extra.alarm.SKIP_UI=false;end`;
}
function icsDate(dt) { return dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
function downloadIcs(d, r) {
  const mins = Math.round((r.leave - r.alarm) / 60000);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jazireh-gard//FA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:jg-${d.id}-${Date.now()}@jazireh-gard`, `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(r.leave)}`, `DTEND:${icsDate(r.aa)}`,
    `SUMMARY:⛴ حرکت به سمت کشتی (${d.islandFa})`,
    `DESCRIPTION:all aboard ساعت ${hm(r.aa)}. حرکت کشتی ${hm(portTime(d, d.dep))}.`,
    `LOCATION:${d.port.name}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:-PT${mins}M`, 'DESCRIPTION:⛴ ۱۵ دقیقه تا حرکت به سمت کشتی', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', 'DESCRIPTION:⛴ الان به سمت کشتی حرکت کنید', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `kashti-${d.id}.ics`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  toast('فایل تقویم ساخته شد؛ آن را باز کنید و اضافه کنید');
}
let inAppTimers = [];
async function scheduleInApp(d, r) {
  if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} }
  inAppTimers.forEach(clearTimeout); inAppTimers = [];
  const fire = (msg) => {
    try { navigator.vibrate && navigator.vibrate([400, 200, 400, 200, 800]); } catch (e) {}
    beep();
    if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) navigator.serviceWorker.ready.then(reg => reg.showNotification('جزیره‌گرد', { body: msg, tag: 'ret', renotify: true, requireInteraction: true }));
    alertBox(msg);
  };
  const now = Date.now();
  [[r.alarm, `۱۵ دقیقه تا حرکت به سمت کشتی (${hm(r.leave)})`], [r.leave, 'الان به سمت کشتی حرکت کنید! ⛴']].forEach(([t, msg]) => { if (t - now > 0) inAppTimers.push(setTimeout(() => fire(msg), t - now)); });
  store.set('inapp', { day: d.id, alarm: r.alarm.getTime(), leave: r.leave.getTime() });
  toast(inAppTimers.length ? `هشدار داخل اپ برای ${hm(r.alarm)} تنظیم شد (اپ باید باز بماند)` : 'زمان هشدار گذشته است');
}
function beep() {
  try { const C = new (window.AudioContext || window.webkitAudioContext)(); [0, .5, 1].forEach(s => { const o = C.createOscillator(), g = C.createGain(); o.frequency.value = 880; o.connect(g); g.connect(C.destination); g.gain.setValueAtTime(.4, C.currentTime + s); g.gain.exponentialRampToValueAtTime(.001, C.currentTime + s + .4); o.start(C.currentTime + s); o.stop(C.currentTime + s + .45); }); } catch (e) {}
}
function alertBox(msg) { openSheet(`<div style="text-align:center;padding:20px 0"><div style="font-size:64px">⛴</div><div class="big">${esc(msg)}</div><div class="btns" style="justify-content:center"><button class="btn or" onclick="document.getElementById('sheet').hidden=true">باشه</button></div></div>`); }
function restoreInApp() {
  const s = store.get('inapp', null); if (!s) return;
  const d = DAYS.find(x => x.id === s.day); if (!d) return;
  const r = { alarm: new Date(s.alarm), leave: new Date(s.leave) };
  const now = Date.now();
  [[r.alarm, `۱۵ دقیقه تا حرکت به سمت کشتی (${hm(r.leave)})`], [r.leave, 'الان به سمت کشتی حرکت کنید! ⛴']].forEach(([t, msg]) => { if (t - now > 0) inAppTimers.push(setTimeout(() => { beep(); try { navigator.vibrate && navigator.vibrate([400, 200, 800]); } catch (e) {} alertBox(msg); }, t - now)); });
}

/* ---------- SAVED view ---------- */
function renderSaved() {
  const items = [];
  for (const d of DAYS) for (const p of d.places) if (starred.has(p.id)) items.push([p, d]);
  const el = $('#v-saved');
  el.innerHTML = `
  <div class="card"><h3>➕ افزودن مکان یا لینک</h3>
    <p class="small" style="margin:0 0 6px">جایی پیدا کردید؟ اضافه کنید و با گروه به اشتراک بگذارید. لینک Google Maps را بچسبانید تا مکانش خودکار روی نقشه بیاید.</p>
    <input type="text" id="c-name" placeholder="نام (مثلاً یک کافه)">
    <textarea id="c-note" rows="2" placeholder="توضیح کوتاه" style="margin-top:6px"></textarea>
    <input type="url" id="c-url" placeholder="لینک (Google Maps، سایت، اینستاگرام…)" style="margin-top:6px;direction:ltr">
    <div class="row"><label>روز</label><select id="c-day">${DAYS.filter(d => !d.sea && d.map).map(d => `<option value="${d.id}" ${d.id === day().id ? 'selected' : ''}>${fa('روز ' + d.n)} · ${esc(d.islandFa)}</option>`).join('')}</select>
      <select id="c-cat">${['see', 'eat', 'vibe'].map(k => `<option value="${k}">${CAT[k].i} ${CAT[k].fa}</option>`).join('')}</select></div>
    <div class="btns"><button class="btn alt" id="c-here">📍 موقعیت فعلی من</button><span class="small" id="c-loc"></span></div>
    <div class="btns"><button class="btn or" id="c-add">افزودن</button></div>
  </div>
  <h2 class="sec">📌 اضافه‌شده‌ها <small>${fa(custom.length)}</small></h2>
  ${custom.map(p => placeCard(p, DAYS.find(d => d.id === p.day)).replace('<div class="btns">', `<div class="btns"><button class="btn sm alt" data-del="${esc(p.id)}">🗑 حذف</button>`)).join('') || '<div class="empty">هنوز چیزی اضافه نکرده‌اید</div>'}
  <h2 class="sec">⭐ ستاره‌دارها <small>${fa(items.length)}</small></h2>
  ${items.map(([p, d]) => `<div class="small" style="margin:8px 4px -4px">${fa('روز ' + d.n)} · ${esc(d.islandFa)}</div>` + placeCard(p, d)).join('') || '<div class="empty">با ☆ کنار هر مکان، آن را اینجا نگه دارید</div>'}
  ${custom.length || items.length ? `<div class="btns" style="margin-top:14px"><a class="btn" id="share-all" target="_blank" rel="noopener">↗ ارسال همهٔ ذخیره‌ها به تلگرام</a><button class="btn alt" id="export">📤 خروجی برای سازمان‌دهنده</button></div>` : ''}`;
  bindCommon(el);
  let here = null;
  $('#c-here').onclick = () => locate(m => { here = m; $('#c-loc').textContent = '✓ ' + fa(m.lat.toFixed(4) + ', ' + m.lon.toFixed(4)); });
  $('#c-add').onclick = () => {
    const name = $('#c-name').value.trim(), url = $('#c-url').value.trim();
    if (!name && !url) { toast('نام یا لینک را بنویسید'); return; }
    let ll = here ? { lat: here.lat, lon: here.lon } : parseLatLon(url);
    if (url && !/^https:\/\//i.test(url)) { toast('لینک باید با https شروع شود'); return; }
    const item = { id: 'c' + Date.now().toString(36), name: name || 'لینک', note: $('#c-note').value.trim(), url, day: $('#c-day').value, cat: $('#c-cat').value, ...(ll || {}) };
    item.desc = item.note;
    custom.push(item); saveAll(); renderSaved();
    toast(ll ? 'اضافه شد و روی نقشه است' : 'اضافه شد (بدون مکان روی نقشه)');
  };
  $$('[data-del]', el).forEach(b => b.onclick = () => { if (!confirm('حذف شود؟')) return; custom = custom.filter(c => c.id !== b.dataset.del); saveAll(); renderSaved(); });
  const sa = $('#share-all');
  if (sa) {
    const pack = { s: [...starred], c: custom.map(slim) };
    sa.href = tgShare(APP_URL + '#list=' + b64e(pack), 'جاهای پیشنهادی من برای سفر 🏝 (با جزیره‌گرد باز کنید)');
    $('#export').onclick = () => copy(JSON.stringify(pack));
  }
}
const slim = c => { const o = { n: c.name, d: c.day, k: c.cat }; if (c.note) o.t = c.note; if (c.url) o.u = c.url; if (c.lat) { o.a = +c.lat.toFixed(5); o.o = +c.lon.toFixed(5); } return o; };
const unslim = o => ({ id: 'c' + Math.random().toString(36).slice(2, 9), name: String(o.n || 'مکان').slice(0, 80), note: String(o.t || '').slice(0, 300), desc: String(o.t || '').slice(0, 300), url: /^https:\/\//i.test(o.u || '') ? o.u : '', day: DAYS.some(d => d.id === o.d) ? o.d : 'd2', cat: ['see', 'eat', 'vibe'].includes(o.k) ? o.k : 'see', ...(isFinite(o.a) && isFinite(o.o) ? { lat: +o.a, lon: +o.o } : {}) });
function parseLatLon(u) {
  if (!u) return null;
  let m = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u.match(/[?&](?:q|query|ll|daddr|destination)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/);
  return m ? { lat: +m[1], lon: +m[2] } : null;
}
function sharePlace(id) {
  const [p, d] = placeById(id); if (!p) return;
  let url;
  if (id.startsWith('c')) url = APP_URL + '#add=' + b64e(slim(p));
  else url = APP_URL + '#p=' + id;
  const text = `📍 ${p.name} — ${d ? d.islandFa : ''}\n${(p.desc || p.note || '').slice(0, 120)}`;
  if (navigator.share) { navigator.share({ title: p.name, text, url }).catch(() => {}); }
  else window.open(tgShare(url, text), '_blank');
}
function handleHash() {
  const h = location.hash.slice(1); if (!h) return;
  history.replaceState(null, '', location.pathname);
  try {
    if (h.startsWith('p=')) { const [p, d] = placeById(h.slice(2)); if (p) { cur = DAYS.indexOf(d); focusId = p.id; show('map'); } return; }
    if (h.startsWith('tg=')) { const t = b64d(h.slice(3)); if (t && t.t && t.c) { TG = t; store.set('tg', TG); toast(`به گروه «${t.n || ''}» وصل شد ✓`); show('more'); } return; }
    if (h.startsWith('meet=')) { importMeet(b64d(h.slice(5))); return; }
    if (h.startsWith('add=')) { const it = unslim(b64d(h.slice(4))); confirmImport([it], []); return; }
    if (h.startsWith('list=')) { const pk = b64d(h.slice(5)); confirmImport((pk.c || []).map(unslim), (pk.s || []).filter(id => placeById(id)[0])); return; }
  } catch (e) { toast('لینک قابل خواندن نیست'); }
}
function confirmImport(items, stars) {
  openSheet(`<h3>افزودن به ذخیره‌های شما؟</h3>
  ${items.map(p => `<div class="place" style="--c:var(--mine)"><div class="dot">📌</div><div><div class="nm">${esc(p.name)}</div><p>${esc(p.note)}</p><div class="dist">${esc((DAYS.find(d => d.id === p.day) || {}).islandFa || '')}${p.lat ? ' · روی نقشه' : ''}</div></div></div>`).join('')}
  ${stars.length ? `<p>${fa(stars.length)} مکان ستاره‌دار از فهرست برنامه</p>` : ''}
  <div class="btns"><button class="btn or" id="imp-ok">بله، اضافه کن</button><button class="btn alt" onclick="document.getElementById('sheet').hidden=true">نه</button></div>`);
  $('#imp-ok').onclick = () => {
    items.forEach(it => { if (!custom.some(c => c.name === it.name && c.day === it.day)) custom.push(it); });
    stars.forEach(s => starred.add(s)); saveAll(); closeSheet(); toast('اضافه شد ✓'); show('saved');
  };
}

/* ---------- ISLANDS view ---------- */
function img(ph, cls) {
  if (!ph) return '';
  return `<figure class="${cls || 'ph'}"><img src="${esc(ph.src)}" alt="" loading="lazy" crossorigin="anonymous" onerror="this.parentNode.classList.add('noimg')">
    <figcaption>📷 <a href="${esc(ph.page)}" target="_blank" rel="noopener">${esc(ph.author)}</a> · ${esc(ph.lic)} · Wikimedia Commons</figcaption></figure>`;
}
function renderIsl() {
  const I = window.ISLANDS || [];
  const curIsl = I.find(x => x.days.includes(day().id));
  $('#v-isl').innerHTML = `<div class="filters" id="isl-nav">${I.map(x => `<button data-isl="${x.id}" class="${curIsl && curIsl.id === x.id ? 'on' : ''}">${esc(x.fa)}</button>`).join('')}</div>` +
  I.map(x => `<article class="isl" id="isl-${x.id}">
    ${img(x.photo, 'hero-ph')}
    <div class="isl-b"><h2>${esc(x.fa)} <span class="ltr small">${esc(x.name)}</span></h2>
    <div class="small">${x.days.map(id => { const d = DAYS.find(z => z.id === id); return `<button class="btn sm alt" data-gotoday="${id}">${fa('روز ' + d.n)} · ${esc(d.dow)} ${dateFa(d)}</button>`; }).join(' ')}</div>
    <p>${esc(x.intro)}</p>
    <h3>✨ دیدنی‌های شاخص</h3>
    ${x.high.map(h => `<div class="hl">${h.photo ? img(h.photo) : ''}<b class="ltr">${esc(h.t)}</b><p>${esc(h.d)}</p></div>`).join('')}
    <h3>🍽 چه بخوریم</h3><p>${esc(x.food)}</p>
    <div class="srcs">📚 منابع: ${x.src.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join(' · ')}</div>
    </div></article>`).join('') + '<p class="small" style="text-align:center">عکس‌ها از Wikimedia Commons با مجوز آزاد؛ نام عکاس و مجوز زیر هر عکس است. عکس‌ها با اینترنت بار می‌شوند و بعد از یک بار دیدن آفلاین هم می‌مانند.</p>';
  $$('#isl-nav button').forEach(b => b.onclick = () => { const el = $('#isl-' + b.dataset.isl); el && el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $$('[data-gotoday]').forEach(b => b.onclick = () => { cur = DAYS.findIndex(d => d.id === b.dataset.gotoday); store.set('day', cur); show('day'); });
  if (curIsl && islJump) { islJump = false; setTimeout(() => { const el = $('#isl-' + curIsl.id); el && el.scrollIntoView({ block: 'start' }); }, 30); }
}
let islJump = false;

/* ---------- TELEGRAM POLL via the group's bot ---------- */
let TG = store.get('tg', null);    // {t: bot token, c: chat id, n: group name, l: optional invite link}
async function tgApi(method, params) {
  const r = await fetch(`https://api.telegram.org/bot${TG.t}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}) });
  const j = await r.json(); if (!j.ok) throw new Error(j.description || 'telegram'); return j.result;
}
function pollSpec(d) {
  const q = fa(`🗳 برنامهٔ ${d.dow} ${+d.date.slice(8)} دسامبر · ${d.islandFa}`);
  const opts = d.plans.map(p => fa(`${TIER[p.tier].i} ${p.title}`).slice(0, 100));
  opts.push('🛳 می‌مانم روی کشتی');
  return { q, opts };
}
function tgMsgLink(msgId) {
  const c = String(TG.c);
  if (c.startsWith('-100')) return `https://t.me/c/${c.slice(4)}/${msgId}`;
  return TG.l || 'tg://';
}
async function tgVote(d) {
  if (!TG) { show('more'); toast('اول ربات گروه را وصل کنید (پایین همین صفحه)'); return; }
  if (!navigator.onLine) { toast('برای نظرسنجی اینترنت لازم است'); return; }
  const { q, opts } = pollSpec(d);
  toast('در حال بررسی تلگرام…', 2500);
  try {
    const chat = await tgApi('getChat', { chat_id: TG.c });
    const pin = chat.pinned_message;
    let msgId;
    if (pin && pin.poll && pin.poll.question === q) msgId = pin.message_id;        // someone already created it
    else {
      await tgApi('sendMessage', { chat_id: TG.c, text: pollText(d), disable_web_page_preview: true });
      const m = await tgApi('sendPoll', { chat_id: TG.c, question: q, options: opts, is_anonymous: false, allows_multiple_answers: false });
      msgId = m.message_id;
      try { await tgApi('pinChatMessage', { chat_id: TG.c, message_id: msgId, disable_notification: false }); } catch (e) { /* bot not admin: poll still works */ }
      toast('نظرسنجی در گروه ساخته شد ✓');
    }
    store.set('poll-' + d.id, msgId);
    location.href = tgMsgLink(msgId);
  } catch (e) { toast('خطای تلگرام: ' + e.message, 5000); }
}
function tgSetupLink() { return APP_URL + '#tg=' + b64e(TG); }
async function tgFindChats(token) {
  const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`); const j = await r.json();
  if (!j.ok) throw new Error(j.description);
  const chats = {};
  for (const u of j.result) { const c = (u.my_chat_member || u.message || u.chat_member || {}).chat; if (c && (c.type === 'group' || c.type === 'supergroup')) chats[c.id] = c.title; }
  return chats;
}

/* ---------- MORE view ---------- */
let pollDay = null;
function pollText(d) {
  const L = [1, 2, 3, 4].map(n => `▫️ گزینهٔ ${n}:`);
  const lines = [`🗳 برنامهٔ فردا · ${d.dow} ${dateFa(d)} · ${d.islandFa}`,
    d.sea ? '🌊 روز دریا' : d.arr ? `⚓ کشتی ${hm(portTime(d, d.arr))} تا ${hm(portTime(d, d.dep))} · ⏰ all aboard ${hm(portTime(d, allAboard(d)))}` : `🚢 حرکت کشتی ${hm(portTime(d, d.dep))} · آخرین چک‌این حدود ${hm(portTime(d, allAboard(d)))}`, '',
    ...(d.hol ? [d.hol.t, ''] : []),
    ...pollWx(d),
    ...d.plans.map((p, i) => `${L[i]} ${TIER[p.tier].i} ${p.title}\n    ⏱ ${p.time} · 💶 ${p.cost} · ${EFF[p.effort]}${wxBadge(p, d).includes('bad') ? '\n    ⚠️ با هوای پیش‌بینی‌شده توصیه نمی‌شود' : ''}`),
    `${L[d.plans.length]} 🛳 می‌مانم روی کشتی`, '',
    'لطفاً با عدد گزینه جواب بدهید 🙏'];
  return fa(lines.join('\n')) + `\nجزئیات و نقشه در جزیره‌گرد: ${APP_URL}`;
}
function pollWx(d) {
  const S = d.wx && wxSummary(d); if (!S) return [];
  const a = S.cond.includes('wind') ? d.wx.wind : S.cond.includes('rain') ? d.wx.rain : S.cond.includes('cloud') && d.wx.cloud ? d.wx.cloud : d.wx.good;
  return [`${WXI(S.code)} هوا: ${Math.round(S.tmax)}° · باد تا ${Math.round(S.gust)} کیلومتر بر ساعت · احتمال باران ${Math.round(S.pp)}٪`, `💡 ${a}`, ''];
}
function renderMore() {
  const t = todayISO();
  let next = DAYS.findIndex(d => d.date > t && d.plans.length && !d.sea);
  if (pollDay == null) pollDay = next >= 0 ? next : DAYS.findIndex(d => d.plans.length && !d.sea);
  const pd = DAYS[pollDay];
  $('#v-more').innerHTML = `
  <div class="card"><h3>📊 نظرسنجی شب قبل</h3>
    <p class="small" style="margin:0">متن آماده برای گروه تلگرام. هر کس گزینهٔ خودش را انتخاب می‌کند؛ لازم نیست همه با هم باشند.</p>
    <div class="row"><select id="pd">${DAYS.map((d, i) => d.plans.length && !d.sea ? `<option value="${i}" ${i === pollDay ? 'selected' : ''}>${fa('روز ' + d.n)} · ${esc(d.islandFa)} · ${dateFa(d)}</option>` : '').join('')}</select></div>
    <div class="poll" id="poll">${esc(pollText(pd))}</div>
    <div class="btns"><button class="btn or" id="pvote">🗳 رأی دادن در تلگرام</button><button class="btn alt" id="pcopy">کپی متن</button></div>
    <p class="small">${TG ? `وصل به گروه «${esc(TG.n || '')}». اولین نفری که این دکمه را بزند، نظرسنجی را در گروه می‌سازد و سنجاق می‌کند؛ بقیه به همان نظرسنجی می‌رسند.` : 'برای ساختن خودکار نظرسنجی در گروه، ربات گروه را در پایین همین صفحه وصل کنید. تا آن موقع می‌توانید متن را کپی کنید.'}</p></div>

  <div class="card"><h3>🤖 ربات گروه تلگرام</h3>
    ${TG ? `<p style="margin:0">✓ وصل به «${esc(TG.n || TG.c)}»</p>
      <div class="btns"><a class="btn" target="_blank" rel="noopener" href="${tgShare(tgSetupLink(), 'برای وصل شدن جزیره‌گرد به نظرسنجی‌های گروه، این لینک را یک بار باز کنید 👇 (لطفاً بیرون گروه نفرستید)')}">ارسال لینک اتصال به گروه</a><button class="btn alt" id="tgoff">قطع اتصال</button></div>
      <p class="small">لینک اتصال کلید ربات را دارد؛ فقط در گروه خودمان بفرستید.</p>`
    : `<p class="small" style="margin:0">فقط سازمان‌دهنده یک بار انجام می‌دهد: ۱) در تلگرام به @BotFather پیام دهید، /newbot را بزنید و توکن را بگیرید. ۲) ربات را به گروه اضافه کنید و ادمین کنید (اجازهٔ سنجاق پیام). ۳) یک پیام در گروه بفرستید. ۴) توکن را اینجا بچسبانید.</p>
      <input type="text" id="tgtok" placeholder="توکن ربات (123456:ABC…)" style="direction:ltr;margin-top:6px">
      <div class="btns"><button class="btn" id="tgfind">پیدا کردن گروه</button></div><div id="tgchats"></div>`}
  </div>

  <div class="card"><h3>📋 چسباندن لینک</h3>
    <p class="small" style="margin:0">اگر اپ را روی صفحهٔ اصلی آیفون نصب کرده‌اید، لینک‌هایی که در تلگرام می‌زنید در Safari باز می‌شوند، نه در اپ. لینک را در تلگرام کپی کنید (انگشت را روی لینک نگه دارید ← Copy) و اینجا بچسبانید.</p>
    <input type="url" id="pastelink" placeholder="https://behroozbashokooh.github.io/cruise-2026/#…" style="direction:ltr;margin-top:6px">
    <div class="btns"><button class="btn" id="pastego">اعمال لینک</button></div></div>

  <div class="card"><h3>🧰 ابزارهای ${fa('روز ' + day().n)} · ${esc(day().sea ? 'دریا' : day().islandFa)}</h3>${toolsRow(day()) || '<p class="small">امروز ابزاری لازم نیست.</p>'}</div>

  <h2 class="sec">💡 نکته‌های مهم</h2>
  ${TIPS.map(x => `<div class="tip"><b>${esc(x.t)}</b>${esc(x.d)}</div>`).join('')}

  <div class="card"><h3>📲 نصب روی گوشی</h3>
    <p style="margin:0"><b>آیفون:</b> در Safari دکمهٔ Share ← Add to Home Screen.<br><b>اندروید:</b> در Chrome منوی ⋮ ← Install app یا Add to Home screen.</p>
    <p class="small">بعد از یک بار باز شدن با اینترنت، اپ بدون اینترنت هم کار می‌کند. پیش از سفر، با وای‌فای «ذخیرهٔ نقشهٔ همهٔ روزها» را بزنید تا نقشهٔ مسیرها و جاها بدون اینترنت هم دیده شود (چند دقیقه طول می‌کشد).</p>
    <div class="btns"><button class="btn alt" id="dlall">📥 ذخیرهٔ نقشهٔ همهٔ روزها ${DAYS.filter(d => d.map && d.plans.length).every(dlDone) ? '✓' : ''}</button></div>
    <p class="small" id="ver">نسخهٔ ${fa(window.TRIP.version)}</p></div>`;
  $('#pd').onchange = e => { pollDay = +e.target.value; renderMore(); };
  $('#pcopy').onclick = () => copy(pollText(pd));
  $('#pvote').onclick = () => tgVote(pd);
  $('#pastego').onclick = () => { const v = $('#pastelink').value.trim(); const i = v.indexOf('#'); if (i < 0) { toast('این لینک چیزی برای افزودن ندارد'); return; } history.replaceState(null, '', location.pathname + v.slice(i)); handleHash(); };
  if ($('#tgoff')) $('#tgoff').onclick = () => { if (confirm('اتصال ربات از این گوشی حذف شود؟')) { TG = null; store.set('tg', null); renderMore(); } };
  if ($('#tgfind')) $('#tgfind').onclick = async () => {
    const tok = $('#tgtok').value.trim(); if (!/^\d+:[\w-]+$/.test(tok)) { toast('توکن درست نیست'); return; }
    try {
      const chats = await tgFindChats(tok);
      const ids = Object.keys(chats);
      $('#tgchats').innerHTML = ids.length ? ids.map(id => `<button class="btn sm alt" data-chat="${esc(id)}">${esc(chats[id])}</button>`).join(' ') : '<p class="small">گروهی پیدا نشد. ربات را به گروه اضافه کنید، یک پیام در گروه بفرستید و دوباره امتحان کنید.</p>';
      $$('[data-chat]').forEach(b => b.onclick = () => { TG = { t: tok, c: b.dataset.chat, n: chats[b.dataset.chat] }; store.set('tg', TG); toast('وصل شد ✓'); renderMore(); });
    } catch (e) { toast('خطا: ' + e.message, 4000); }
  };
  $('#dlall').onclick = downloadAll;
  bindCommon($('#v-more'));
}
/* ======================================================================
   EXTRA TOOLS: holidays · taxi & phrase cards · SOS · countdown · sun/UV
   hill climb · offline map download · groups & meeting points
   ====================================================================== */

/* ---------- sun & UV ---------- */
function sunsetUTC(lat, lon, iso) {
  const r = Math.PI / 180, [y, m, dd] = iso.split('-').map(Number);
  const n = Math.round(Date.UTC(y, m - 1, dd, 12) / 864e5 + 2440587.5 - 2451545.0);
  const Js = n - lon / 360;
  const M = (357.5291 + 0.98560028 * Js) % 360;
  const C = 1.9148 * Math.sin(M * r) + 0.02 * Math.sin(2 * M * r) + 0.0003 * Math.sin(3 * M * r);
  const lam = (M + C + 180 + 102.9372) % 360;
  const Jt = 2451545 + Js + 0.0053 * Math.sin(M * r) - 0.0069 * Math.sin(2 * lam * r);
  const dec = Math.asin(Math.sin(lam * r) * Math.sin(23.4397 * r));
  const w = Math.acos((Math.sin(-0.833 * r) - Math.sin(lat * r) * Math.sin(dec)) / (Math.cos(lat * r) * Math.cos(dec)));
  return new Date((Jt + w / r / 360 - 2440587.5) * 864e5);
}
function uvFor(d) {
  const D = wx && wx.daily && wx.daily[d.id + 'p']; if (!D || !D.time) return null;
  const i = D.time.indexOf(d.date); return i >= 0 && D.uv_index_max[i] != null ? D.uv_index_max[i] : null;
}
const UVL = v => v < 3 ? 'کم' : v < 6 ? 'متوسط' : v < 8 ? 'زیاد' : v < 11 ? 'خیلی زیاد' : 'شدید';
function sunUvChips(d) {
  if (!d.port || d.sea) return '';
  const ss = sunsetUTC(d.port.lat, d.port.lon, d.date), uv = uvFor(d);
  return `<span class="chip">🌅 غروب <b>${hm(ss)}</b></span>${uv != null ? `<span class="chip">☀️ UV <b>${fa(Math.round(uv))}</b> ${UVL(uv)}</span>` : ''}`;
}
function sunUvAdvice(d) {
  const uv = uvFor(d), ss = sunsetUTC(d.port.lat, d.port.lon, d.date), out = [];
  if (uv != null && uv >= 3) out.push(['🧴', `شاخص UV ${fa(Math.round(uv))} (${UVL(uv)}) است؛ حتی در دسامبر ضدآفتاب، کلاه و عینک آفتابی بردارید.`]);
  const dep = d.dep && portTime(d, d.dep);
  if (dep && dep > ss) out.push(['🌅', `هوا ساعت ${hm(ss)} تاریک می‌شود و کشتی بعد از آن حرکت می‌کند؛ اگر بعدازظهر بیرون هستید، چراغ‌قوهٔ گوشی و یک لایهٔ گرم کافی است.`]);
  return out;
}

/* ---------- Christmas ---------- */
const XM = { open: ['✅', 'باز'], short: ['🕑', 'ساعت کوتاه‌تر'], check: ['❓', 'پیش از رفتن چک کنید'], closed: ['⛔', 'بسته'] };
// keep Latin-script names in order inside Persian text
const bidi = t => esc(t).replace(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .'’&-]*[A-Za-zÀ-ÿ0-9]|[A-Za-zÀ-ÿ]/g, m => `<bdi>${m}</bdi>`);
const holCard = d => d.hol ? `<div class="hol"><b>${bidi(d.hol.t)}</b><p>${bidi(d.hol.d)}</p></div>` : '';
const xmBadge = p => p.xmas ? `<div class="xm ${p.xmas[0]}">🎄 ${XM[p.xmas[0]][0]} <b>${esc(p.xmas[2] || XM[p.xmas[0]][1])}</b> · ${bidi(p.xmas[1])}</div>` : '';
function planXmas(pl) {
  const ps = pl.places.map(id => placeById(id)[0]).filter(p => p && p.xmas);
  const cl = ps.filter(p => p.xmas[0] === 'closed'), ck = ps.filter(p => p.xmas[0] === 'check');
  if (!cl.length && !ck.length) return '';
  const nm = a => a.map(p => `<bdi>${esc(p.name)}</bdi>`).join('، ');
  return `<div class="xm ${cl.length ? 'closed' : 'check'}">🎄 ${cl.length ? `⛔ امروز بسته: ${nm(cl)}` : ''}${cl.length && ck.length ? '<br>' : ''}${ck.length ? `❓ پیش از رفتن چک کنید: ${nm(ck)}` : ''}</div>`;
}
const planXmasBadge = pl => pl.places.some(id => { const p = placeById(id)[0]; return p && p.xmas && p.xmas[0] === 'closed'; }) ? '<span class="wxb bad">🎄 بخشی امروز بسته</span>' : '';

/* ---------- tools row ---------- */
function toolsRow(d) {
  const t = [];
  if (!d.sea && d.taxi && !d.embark && !d.last) t.push(['taxi', '🚕', 'کارت تاکسی']);
  if (!d.sea) t.push(['phr', '🗣', 'عبارت‌ها'], ['sos', '🆘', 'اضطراری']);
  if (d.map && d.plans.length) t.push(['dl', '📥', dlDone(d) ? 'نقشه آفلاین ✓' : 'نقشهٔ آفلاین']);
  if (d.plans.length && !d.sea) t.push(['meet', '👥', 'گروه‌ها و قرار']);
  return t.length ? `<div class="tools">${t.map(([k, i, l]) => `<button data-tool="${k}"><i>${i}</i>${l}</button>`).join('')}</div>` : '';
}
function tool(k, d) {
  d = d || day();
  ({ taxi: () => openTaxi(d), phr: () => openPhrases(d), sos: () => openSos(d), dl: () => downloadDay(d), meet: () => openMeetEditor(d), back: () => sendBack(d) })[k]();
}

/* ---------- speech ----------
   iPhone Safari quirks: speak() right after cancel() is dropped, voices load late, and an utterance
   that isn't kept referenced can be discarded. If nothing starts, offer Google Translate's speaker. */
let VOICES = [];
function loadVoices() { try { VOICES = speechSynthesis.getVoices() || []; } catch (e) {} }
if ('speechSynthesis' in window) { loadVoices(); try { speechSynthesis.addEventListener('voiceschanged', loadVoices); } catch (e) { speechSynthesis.onvoiceschanged = loadVoices; } }
function gtSpeak(text, lang) { return `https://translate.google.com/?sl=${lang}&tl=fa&op=translate&text=${encodeURIComponent(text)}`; }
function say(text, lang) {
  const fallback = msg => {
    openSheet(`<h3>🔊 صدا پخش نشد</h3><p>${msg}</p>
      <ul class="notes"><li>کلید کنار آیفون (Ring/Silent) را روی زنگ بگذارید؛ در حالت بی‌صدا ممکن است صدای این دکمه پخش نشود.</li><li>صدای مدیا را بالا ببرید و دوباره امتحان کنید.</li></ul>
      <div class="taxicard" style="margin-top:10px"><div class="tc-b" style="font-size:22px">${esc(text)}</div></div>
      <div class="btns"><button class="btn" id="say-again">🔊 دوباره امتحان</button><a class="btn alt" target="_blank" rel="noopener" href="${gtSpeak(text, lang)}">خواندن در Google Translate</a></div>`);
    $('#say-again').onclick = () => say(text, lang);
  };
  if (!('speechSynthesis' in window) || !window.SpeechSynthesisUtterance) { fallback('این مرورگر خواندن متن را پشتیبانی نمی‌کند.'); return; }
  const code = lang === 'pt' ? 'pt-PT' : 'es-ES';
  if (!VOICES.length) loadVoices();
  const v = VOICES.find(x => x.lang === code) || VOICES.find(x => (x.lang || '').replace('_', '-').startsWith(lang));
  const u = new SpeechSynthesisUtterance(text);
  u.lang = v ? v.lang : code; if (v) u.voice = v; u.rate = 0.9; u.volume = 1;
  window.__jgUtt = u;                               // keep a reference (Safari may drop it otherwise)
  let started = false;
  u.onstart = () => { started = true; };
  u.onerror = e => { if (!started && e.error !== 'interrupted' && e.error !== 'canceled') fallback('خطای پخش: ' + esc(e.error || '')); };
  const go = () => { try { speechSynthesis.resume(); } catch (e) {} speechSynthesis.speak(u); };
  if (speechSynthesis.speaking || speechSynthesis.pending) { speechSynthesis.cancel(); setTimeout(go, 120); }
  else go();                                         // call speak() directly inside the tap
  toast('🔊 …', 1200);
  setTimeout(() => { if (!started && !speechSynthesis.speaking) fallback('گوشی متن را نخواند.'); }, 2500);
}

/* ---------- taxi card ---------- */
function taxiText(d, p) {
  const pt = d.lang === 'pt', ship = window.TRIP.ship;
  if (!p) return pt ? { a: 'Por favor, leve-me ao porto:', b: d.taxi, c: `O meu navio: ${ship} · parte às ${d.dep}` }
                    : { a: 'Por favor, lléveme al puerto:', b: d.taxi, c: `Mi barco: ${ship} · sale a las ${d.dep}` };
  return { a: pt ? 'Por favor, leve-me a:' : 'Por favor, lléveme a:', b: p.name, c: d.town || d.island };
}
function openTaxi(d, pid) {
  const p = pid ? placeById(pid)[0] : null, T = taxiText(d, p), dst = p || d.port;
  const opts = d.places.filter(x => isFinite(x.lat)).map(x => `<option value="${esc(x.id)}" ${x.id === pid ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  openSheet(`<div class="taxicard" id="txc" lang="${d.lang}"><div class="tc-a">${esc(T.a)}</div><div class="tc-b">${esc(T.b)}</div><div class="tc-c">${esc(T.c)}</div></div>
    <p class="small">این کارت را به راننده نشان دهید. معنی: «لطفاً مرا ${p ? 'به این مقصد' : `به ترمینال کشتی‌ها ببرید؛ کشتی من ${esc(window.TRIP.ship)} است و ساعت ${hm(portTime(d, d.dep))} حرکت می‌کند`}${p ? ' ببرید' : ''}».</p>
    <div class="row"><label>مقصد</label><select id="tx-d"><option value="">⛴ کشتی</option>${opts}</select></div>
    <div class="btns"><button class="btn" id="tx-say">🔊 بلند بخوان</button><button class="btn alt" id="tx-big">⛶ تمام‌صفحه</button>
      <a class="btn alt" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${dst.lat},${dst.lon}&travelmode=driving">مسیر در Google Maps</a></div>
    <p class="small">برای ده نفر معمولاً دو یا سه تاکسی لازم است یا یک تاکسی بزرگ ۸ نفره؛ جملهٔ درخواستش در «عبارت‌ها» هست.</p>`);
  $('#tx-d').onchange = e => openTaxi(d, e.target.value || null);
  $('#tx-say').onclick = () => say(`${T.a} ${T.b}`, d.lang);
  $('#tx-big').onclick = () => $('#txc').classList.add('full');
  $('#txc').onclick = () => $('#txc').classList.remove('full');
}

/* ---------- phrases ---------- */
let phrLang = null;
function openPhrases(d) {
  const L = phrLang || d.lang || 'es', P = window.PHRASES || [], c = L === 'pt' ? [3, 4] : [1, 2];
  openSheet(`<h3>🗣 عبارت‌های کاربردی</h3>
    <div class="seg" id="ph-l"><button data-l="es" class="${L === 'es' ? 'on' : ''}">اسپانیایی · قناری</button><button data-l="pt" class="${L === 'pt' ? 'on' : ''}">پرتغالی · مادیرا</button></div>
    <p class="small">روی هر عبارت بزنید تا گوشی آن را بلند بخواند. بیشتر گوشی‌ها بدون اینترنت هم می‌خوانند.</p>
    <div class="phr">${P.map((x, i) => `<button class="ph" data-ph="${i}"><span class="ph-f">${esc(x[0])}</span><span class="ph-o" lang="${L}">${esc(x[c[0]])}</span><span class="ph-p">${esc(x[c[1]])}</span><i>🔊</i></button>`).join('')}</div>`);
  $$('#ph-l button').forEach(b => b.onclick = () => { phrLang = b.dataset.l; openPhrases(d); });
  $$('[data-ph]').forEach(b => b.onclick = () => say(P[+b.dataset.ph][c[0]].replace(/\s*\/.*$/, ''), L));
}

/* ---------- SOS ---------- */
function openSos(d) {
  const at = me && d.port && km(me, d.port) < 80 ? me : d.port;
  const pt = d.lang === 'pt';
  const near = q => `https://www.google.com/maps/search/${encodeURIComponent(q)}/@${(+at.lat).toFixed(5)},${(+at.lon).toFixed(5)},15z`;
  const ag = (settings.agent || {})[d.id] || (meets[d.id] && meets[d.id].a) || '';
  openSheet(`<h3>🆘 اضطراری · ${esc(d.islandFa || 'کشتی')}</h3>
    <a class="btn sosb" href="tel:112">📞 ۱۱۲ · اورژانس، پلیس، آتش‌نشانی</a>
    <p class="small">شمارهٔ ۱۱۲ در اسپانیا و پرتغال رایگان است و معمولاً به انگلیسی هم جواب می‌دهند.</p>
    <div class="card"><b>⛴ نمایندهٔ کشتی در بندر (Port agent)</b>
      <p class="small" style="margin:2px 0">اگر جا ماندید یا به کشتی نرسیدید با او تماس بگیرید. شماره‌اش معمولاً در برنامهٔ روزانهٔ کشتی یا اپ MSC هست.</p>
      <div class="row"><input type="tel" id="ag" value="${esc(ag)}" placeholder="+34 …" style="direction:ltr;flex:1">${ag ? `<a class="btn sm" href="tel:${esc(ag.replace(/[^\d+]/g, ''))}">📞 تماس</a>` : ''}</div></div>
    ${(d.er || []).length ? `<div class="card"><b>🏥 بیمارستان با اورژانس</b>${d.er.map(([n, t]) => `<div class="erh"><span class="ltr">${esc(n)}</span><div class="btns"><a class="btn sm alt" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(n + ', ' + t)}">Google Maps</a><a class="btn sm alt" target="_blank" rel="noopener" href="https://maps.apple.com/?q=${encodeURIComponent(n + ', ' + t)}">Apple Maps</a></div></div>`).join('')}
      <p class="small">در کشتی هم مرکز پزشکی (Medical Centre) هست.</p></div>` : ''}
    ${at ? `<div class="card"><b>📍 نزدیک ${at === me ? 'شما' : 'بندر'}</b><div class="btns">
      <a class="btn sm alt" target="_blank" rel="noopener" href="${near(pt ? 'farmácia' : 'farmacia')}">💊 داروخانه</a>
      <a class="btn sm alt" target="_blank" rel="noopener" href="${near(pt ? 'multibanco' : 'cajero automático')}">🏧 خودپرداز</a>
      <a class="btn sm alt" target="_blank" rel="noopener" href="${near(pt ? 'casa de banho pública' : 'aseos públicos')}">🚻 دستشویی</a>
      <a class="btn sm alt" target="_blank" rel="noopener" href="${near(pt ? 'praça de táxis' : 'parada de taxi')}">🚕 ایستگاه تاکسی</a></div>
      <p class="small">داروخانه‌ای که شب یا روز تعطیل باز است: <bdi>${pt ? 'farmácia de serviço' : 'farmacia de guardia'}</bdi>.${d.hol && d.date === '2026-12-25' ? ' امروز تعطیل رسمی است؛ دنبال همین داروخانه‌ها بگردید.' : ''}</p></div>` : ''}
    <div class="card"><b>🧭 اگر از گروه جدا شدید</b><p class="small" style="margin:2px 0">مستقیم به کشتی برگردید و در گروه تلگرام خبر بدهید. کارت تاکسی آدرس بندر را به زبان محلی دارد.</p>
      <div class="btns">${d.taxi && !d.embark && !d.last ? '<button class="btn sm" data-tool="taxi">🚕 کارت تاکسی</button>' : ''}<button class="btn sm alt" data-tool="phr">🗣 عبارت‌ها</button></div></div>`);
  $('#ag').onchange = e => { settings.agent = settings.agent || {}; settings.agent[d.id] = e.target.value.trim().slice(0, 30); saveAll(); openSos(d); };
}

/* ---------- all-aboard countdown (header strip on the current port day) ---------- */
function leaveFor(d) {
  const s = store.get('inapp', null); if (s && s.day === d.id) return s.leave;
  return retCalc && retCalc.day === d.id ? +retCalc.leave : null;
}
function cdUpdate() {
  const el = $('#cd'); if (!el) return;
  const d = DAYS.find(x => x.date === todayISO());
  let html = '', cls = '';
  if (d && !d.sea && !d.last && d.allAboard) {
    const now = Date.now(), aa = portTime(d, allAboard(d)), arr = d.arr ? portTime(d, d.arr) : null;
    if (d.embark) { if (now < aa) html = `🧳 آخرین چک‌این حدود ${hm(aa)} · ${dur((aa - now) / 6e4)} مانده`; cls = 'calm'; }
    else if (arr && now < arr) { html = `⚓ کشتی ${hm(arr)} به ${esc(d.islandFa)} می‌رسد · all aboard ${hm(aa)}`; cls = 'calm'; }
    else if (now < aa) {
      const left = (aa - now) / 6e4, lv = leaveFor(d);
      html = `⏳ ${dur(left)} تا all aboard (${hm(aa)})${lv && lv > now ? ` · حرکت شما ${hm(new Date(lv))}` : ''}`;
      cls = left <= 30 ? 'danger' : left <= 90 ? 'warn' : '';
    } else if (now < aa + 30 * 6e4) { html = `⚠️ زمان all aboard (${hm(aa)}) گذشت؛ اگر هنوز بیرون هستید فوراً برگردید`; cls = 'danger'; }
  }
  el.hidden = !html; el.className = 'cd ' + cls; el.innerHTML = html ? `<span>${html}</span><b>‹</b>` : '';
}

/* ---------- hill climb on walking legs (Open-Meteo elevation, cached) ---------- */
let EL = store.get('el', {});
const elQ = []; let elBusy = false;
function resample(c, step) {   // c: [[lat,lon]…] → points every `step` km, with distance along the line
  const out = [[c[0][0], c[0][1], 0]]; let acc = 0, carry = 0;
  for (let i = 1; i < c.length; i++) {
    const a = { lat: c[i - 1][0], lon: c[i - 1][1] }, b = { lat: c[i][0], lon: c[i][1] }, seg = km(a, b);
    let t = step - carry;
    while (t <= seg) { const f = seg ? t / seg : 0; out.push([a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f, acc + t]); t += step; }
    carry = seg - (t - step); acc += seg;
  }
  const z = c[c.length - 1]; if (acc - out[out.length - 1][2] > 0.005) out.push([z[0], z[1], acc]);
  return out;
}
function climb(pts, z) {
  const s = z.map((v, i) => (z[Math.max(0, i - 1)] + v + z[Math.min(z.length - 1, i + 1)]) / 3);
  let up = 0, down = 0, ref = s[0];
  for (const v of s) { if (v - ref >= 2) { up += v - ref; ref = v; } else if (ref - v >= 2) { down += ref - v; ref = v; } }
  let steep = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const dk = pts[j][2] - pts[i][2]; if (dk >= 0.15) { steep = Math.max(steep, Math.abs(s[j] - s[i]) / (dk * 1000)); break; } }
  return { up: Math.round(up), down: Math.round(down), steep: +steep.toFixed(3) };
}
function queueElev(legs, onDone) {
  legs.forEach(l => {
    if (l.m !== 'w') return;
    const key = rtKey('w', l.a, l.b), r = RT[key];
    if (!r || EL[key] || elQ.some(j => j.key === key)) return;
    elQ.push({ key, pts: resample(r.c, Math.max(0.05, r.km / 95)).slice(0, 100) });
  });
  if (elQ.length) runElev(onDone);
}
async function runElev(onDone) {
  if (elBusy || !navigator.onLine) return; elBusy = true; let got = 0;
  try {
    while (elQ.length) {
      const batch = []; let n = 0;
      while (elQ.length && (!batch.length || n + elQ[0].pts.length <= 100)) { const j = elQ.shift(); batch.push(j); n += j.pts.length; }
      const all = batch.flatMap(j => j.pts);
      const r = await fetch('https://api.open-meteo.com/v1/elevation?latitude=' + all.map(p => p[0].toFixed(5)).join(',') + '&longitude=' + all.map(p => p[1].toFixed(5)).join(','));
      if (!r.ok) break;
      const e = (await r.json()).elevation; if (!Array.isArray(e) || e.length !== all.length) break;
      let k = 0;
      for (const j of batch) { EL[j.key] = climb(j.pts, e.slice(k, k + j.pts.length)); k += j.pts.length; got++; }
      await new Promise(res => setTimeout(res, 300));
    }
  } catch (e) { /* keep what we have */ }
  store.set('el', EL); elBusy = false;
  if (got && onDone) onDone();
}
function climbLine(pl, d) {
  if (!pl.paths) return '';
  const w = parsePath(pl.paths[0], d).filter(l => l.m === 'w');
  if (!w.length) return '';
  const c = w.map(l => EL[rtKey('w', l.a, l.b)]).filter(Boolean);
  if (!c.length) return '';
  const up = c.reduce((s, x) => s + x.up, 0), st = Math.max(...c.map(x => x.steep));
  const txt = up < 15 ? 'مسیر پیاده تقریباً صاف است' : `حدود ${fa(Math.round(up / 5) * 5)} متر سربالایی در مسیر پیاده${st >= 0.1 ? ' · شیب تند در بخشی از مسیر' : st >= 0.06 ? ' · چند سربالایی ملایم' : ''}`;
  return `<div class="trans ${st >= 0.1 || up >= 120 ? 'hill' : ''}">⛰ ${txt}</div>`;
}

/* ---------- offline map download (z ≤ 16, per OSM tile policy) ---------- */
const TILE_URL = 'https://tile.openstreetmap.org/';
function tileXY(lat, lon, z) { const n = 2 ** z, r = lat * Math.PI / 180; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)]; }
function dayTiles(d) {
  const set = new Set();
  const add = (lat, lon, z, r) => { const [x, y] = tileXY(lat, lon, z); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) set.add(`${z}/${x + i}/${y + j}`); };
  const pts = d.places.filter(p => isFinite(p.lat)).map(p => [p.lat, p.lon]).concat([[d.port.lat, d.port.lon]]);
  const la = pts.map(p => p[0]), lo = pts.map(p => p[1]);
  for (let z = 9; z <= 12; z++) {
    const [x0, y0] = tileXY(Math.max(...la), Math.min(...lo), z), [x1, y1] = tileXY(Math.min(...la), Math.max(...lo), z);
    for (let x = x0 - 1; x <= x1 + 1; x++) for (let y = y0 - 1; y <= y1 + 1; y++) set.add(`${z}/${x}/${y}`);
  }
  for (const [a, o] of pts) for (let z = 13; z <= 16; z++) add(a, o, z, 1);
  for (const l of d.plans.flatMap(p => planLegs(p, d))) {
    const r = RT[rtKey(l.m, l.a, l.b)], c = r ? r.c : [[l.a.lat, l.a.lon], [l.b.lat, l.b.lon]];
    const foot = l.m !== 'd';
    for (const [a, o] of resample(c, foot ? 0.1 : 0.4)) { add(a, o, 13, 0); add(a, o, 14, 0); add(a, o, 15, foot ? 1 : 0); if (foot) add(a, o, 16, 1); }
  }
  return [...set];
}
const dlDone = d => !!(store.get('dl', {})[d.id]);
let dlBusy = false;
async function downloadDay(d, quiet) {
  if (!navigator.onLine) { toast('برای ذخیرهٔ نقشه اینترنت لازم است'); return false; }
  if (!('caches' in window)) { toast('این مرورگر ذخیرهٔ نقشه را پشتیبانی نمی‌کند'); return false; }
  if (dlBusy) { toast('در حال ذخیرهٔ نقشه…'); return false; }
  dlBusy = true; let ok = false;
  try {
    toast(`📥 آماده کردن نقشهٔ ${d.islandFa}…`, 3000);
    await queueRoutes(d.plans.flatMap(p => planLegs(p, d)));
    const tiles = dayTiles(d).slice(0, 1500), total = tiles.length, c = await caches.open('jg-tiles');
    let done = 0, fail = 0;
    const worker = async () => {
      while (tiles.length && fail <= 40) {
        const u = TILE_URL + tiles.shift() + '.png';
        try {
          if (!(await c.match(u, { ignoreVary: true }))) { const r = await fetch(u, { mode: 'cors', credentials: 'omit' }); if (r.ok) await c.put(u, r); else fail++; }
        } catch (e) { fail++; }
        if (++done % 40 === 0) toast(`📥 نقشهٔ ${d.islandFa}: ${fa(Math.round(done / total * 100))}٪`, 3000);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    ok = fail <= 40;
    if (ok) { const dl = store.get('dl', {}); dl[d.id] = Date.now(); store.set('dl', dl); }
    if (!quiet) toast(ok ? `✓ نقشهٔ ${d.islandFa} برای استفادهٔ بدون اینترنت ذخیره شد` : 'ذخیرهٔ نقشه کامل نشد؛ با اینترنت بهتر دوباره بزنید', 4500);
  } finally { dlBusy = false; if (view === 'day' && !quiet) { const y = scrollY; renderDay(); scrollTo(0, y); } }
  return ok;
}
async function downloadAll() {
  if (!navigator.onLine) { toast('برای ذخیرهٔ نقشه اینترنت لازم است'); return; }
  const ds = DAYS.filter(d => d.map && d.plans.length);
  let n = 0;
  for (const d of ds) { toast(`📥 ${fa(++n)} از ${fa(ds.length)}: نقشهٔ ${d.islandFa}…`, 4000); if (!(await downloadDay(d, true))) { toast('ذخیره نیمه‌کاره ماند؛ دوباره امتحان کنید', 4500); return; } }
  toast('✓ نقشهٔ همهٔ روزها ذخیره شد', 4500); if (view === 'more') renderMore();
}

/* ---------- groups & meeting points ---------- */
let meets = store.get('meets', {});
const KLABEL = k => k === 'ship' ? '🛳 روی کشتی' : TIER[k].i + ' ' + TIER[k].fa;
function meetLL(d, g) {
  if (!g.m || g.k === 'ship') return null;
  if (g.m === 'port') return d.port;
  if (Array.isArray(g.m)) return { lat: g.m[0], lon: g.m[1] };
  const p = placeById(g.m)[0]; return p && isFinite(p.lat) ? p : null;
}
function meetPlaceName(d, g) {
  if (g.m === 'port') return 'جلوی کشتی';
  if (Array.isArray(g.m)) return 'نقطهٔ روی نقشه';
  const p = placeById(g.m)[0]; return p ? p.name : '';
}
function meetCard(d) {
  const M = meets[d.id]; if (!M || !M.g || !M.g.length) return '';
  const mi = M.p.indexOf(settings.me);
  return `<div class="meet"><h3>👥 گروه‌ها و قرارهای امروز</h3>
    ${M.g.map(g => {
      const mine = mi >= 0 && g.i.includes(mi), ll = meetLL(d, g);
      return `<div class="mg${mine ? ' mine' : ''}" style="--c:${g.k === 'ship' ? '#0b2545' : TIER[g.k].hex}"><div class="mg-h">${KLABEL(g.k)}${mine ? ' <span class="you">شما</span>' : ''}</div>
        ${g.i.length ? `<div class="small">👤 ${g.i.map(i => esc(M.p[i] || '')).join('، ')}</div>` : ''}
        ${g.k !== 'ship' && (g.t || g.m) ? `<div>🤝 قرار${g.t ? ` ساعت <b>${fa(g.t)}</b>` : ''}${g.m ? `: <bdi>${esc(meetPlaceName(d, g))}</bdi>` : ''}</div>` : ''}
        ${g.x ? `<div class="small">📝 ${esc(g.x)}</div>` : ''}
        ${ll ? `<div class="btns"><button class="btn sm alt" data-meetmap="${g.k}">🗺 روی نقشه</button><a class="btn sm alt" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${ll.lat},${ll.lon}&travelmode=walking">مسیر پیاده</a></div>` : ''}</div>`;
    }).join('')}
    <div class="row"><label>من</label><select id="mt-me"><option value="">نام شما را انتخاب کنید</option>${M.p.map(n => `<option ${n === settings.me ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    <div class="btns"><button class="btn" data-tool="back">✅ رسیدم به کشتی</button><button class="btn alt" data-tool="meet">✏️ ویرایش گروه‌ها</button></div></div>`;
}
function openMeetEditor(d) {
  const prev = meets[d.id] || { d: d.id, p: [], g: [] };
  const people = (settings.people && settings.people.length) ? settings.people : prev.p;
  const ks = [...d.plans.map(p => p.tier), 'ship'];
  const gOf = n => { const i = prev.p.indexOf(n); return i < 0 ? '' : ((prev.g.find(g => g.i.includes(i)) || {}).k || ''); };
  openSheet(`<h3>👥 گروه‌ها و قرار · ${fa('روز ' + d.n)} · ${esc(d.islandFa)}</h3>
    <details ${people.length ? '' : 'open'}><summary class="small">✏️ نام همسفرها (${fa(people.length)} نفر)</summary>
      <textarea id="mt-names" rows="6" placeholder="هر نام در یک خط">${esc(people.join('\n'))}</textarea>
      <div class="btns"><button class="btn sm" id="mt-savenames">ذخیرهٔ نام‌ها</button></div></details>
    ${people.length ? `<p class="small">بعد از نظرسنجی، هر نفر با کدام برنامه می‌رود؟</p>
    <div class="mt-people">${people.map((n, i) => `<div class="mt-p"><b>${esc(n)}</b><select data-pi="${i}"><option value="">—</option>${ks.map(k => `<option value="${k}" ${gOf(n) === k ? 'selected' : ''}>${KLABEL(k)}</option>`).join('')}</select></div>`).join('')}</div>
    <h4 style="margin:14px 0 4px">🤝 قرار هر گروه</h4>
    ${d.plans.map(pl => { const k = pl.tier, g = prev.g.find(x => x.k === k) || {};
      return `<div class="mt-g"><b>${KLABEL(k)}</b> <span class="small">${esc(pl.title)}</span>
        <div class="row"><select data-gm="${k}" style="flex:1"><option value="">بدون قرار</option><option value="port" ${g.m === 'port' ? 'selected' : ''}>⛴ جلوی کشتی</option>${pl.places.map(id => placeById(id)[0]).filter(p => p && isFinite(p.lat)).map(p => `<option value="${esc(p.id)}" ${g.m === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}${Array.isArray(g.m) ? '<option value="ll" selected>📍 نقطهٔ انتخاب‌شده قبلی</option>' : ''}<option value="me">📍 موقعیت فعلی من</option></select>
        <input type="time" data-gt="${k}" value="${esc(g.t || '')}"></div>
        <input type="text" data-gx="${k}" value="${esc(g.x || '')}" placeholder="یادداشت (مثلاً ناهار در …)" maxlength="120"></div>`; }).join('')}
    <div class="row"><label>📞 نمایندهٔ کشتی</label><input type="tel" id="mt-ag" style="direction:ltr;flex:1" value="${esc(prev.a || (settings.agent || {})[d.id] || '')}" placeholder="+34 …"></div>
    <div class="btns"><button class="btn or" id="mt-send">📣 ذخیره و ارسال به گروه</button><button class="btn alt" id="mt-save">فقط ذخیره</button>${meets[d.id] ? '<button class="btn alt" id="mt-del">پاک کردن</button>' : ''}</div>
    <p class="small">${TG ? `پیام با ربات مستقیم در گروه «${esc(TG.n || '')}» فرستاده می‌شود.` : 'تلگرام باز می‌شود تا پیام را در گروه بفرستید.'} هر کس لینک داخل پیام را باز کند، گروه و محل قرارش را در برنامهٔ روز و روی نقشه می‌بیند.</p>` : ''}`);
  $('#mt-savenames').onclick = () => {
    settings.people = [...new Set($('#mt-names').value.split('\n').map(s => s.trim().slice(0, 30)).filter(Boolean))].slice(0, 30);
    saveAll(); openMeetEditor(d);
  };
  if (!people.length) return;
  const collect = () => {
    const g = {};
    $$('[data-pi]').forEach(s => { if (s.value) (g[s.value] = g[s.value] || { k: s.value, i: [] }).i.push(+s.dataset.pi); });
    $$('[data-gm]').forEach(s => {
      const k = s.dataset.gm, t = $(`[data-gt="${k}"]`).value, x = $(`[data-gx="${k}"]`).value.trim();
      if (!s.value && !t && !x) return;
      const o = g[k] = g[k] || { k, i: [] };
      if (s.value === 'me') o.m = me ? [+me.lat.toFixed(5), +me.lon.toFixed(5)] : 'port';
      else if (s.value === 'll') o.m = (prev.g.find(z => z.k === k) || {}).m;
      else if (s.value) o.m = s.value;
      if (t) o.t = t; if (x) o.x = x.slice(0, 120);
    });
    const order = [...d.plans.map(p => p.tier), 'ship'];
    return { d: d.id, p: people, g: Object.values(g).sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k)), a: $('#mt-ag').value.trim().slice(0, 30) };
  };
  const save = () => { const M = collect(); meets[d.id] = M; store.set('meets', meets); return M; };
  const needMe = () => $$('[data-gm]').some(s => s.value === 'me') && !me;
  $('#mt-save').onclick = () => { const go = () => { save(); closeSheet(); toast('ذخیره شد ✓'); render(); }; needMe() ? locate(go) : go(); };
  $('#mt-send').onclick = () => { const go = () => { const M = save(); closeSheet(); render(); sendMeet(d, M); }; needMe() ? locate(go) : go(); };
  if ($('#mt-del')) $('#mt-del').onclick = () => { delete meets[d.id]; store.set('meets', meets); closeSheet(); render(); };
}
const meetLink = M => APP_URL + '#meet=' + b64e(M);
function meetText(d, M) {
  const L = [`👥 گروه‌ها و قرارهای ${d.dow} ${dateFa(d)} · ${d.islandFa}`, `⏰ all aboard ساعت ${allAboard(d)}`, ''];
  for (const g of M.g) {
    const pl = d.plans.find(p => p.tier === g.k);
    L.push(g.k === 'ship' ? '🛳 روی کشتی' : `${TIER[g.k].i} ${TIER[g.k].fa}: ${pl ? pl.title : ''}`);
    if (g.i.length) L.push(`    👤 ${g.i.map(i => M.p[i]).join('، ')}`);
    if (g.k !== 'ship' && (g.t || g.m)) L.push(`    🤝 قرار${g.t ? ' ساعت ' + g.t : ''}${g.m ? ': ' + meetPlaceName(d, g) : ''}`);
    if (g.x) L.push(`    📝 ${g.x}`);
  }
  return fa(L.join('\n')) + (M.a ? `\n\n📞 نمایندهٔ کشتی در بندر: ${M.a}` : '') + `\n\nگروه‌ها و محل قرار روی نقشه 👇\n${meetLink(M)}`;
}
function shareText(text) {
  if (navigator.share) navigator.share({ text }).catch(() => {});
  else window.open('https://t.me/share/url?url=' + encodeURIComponent(text), '_blank');
}
async function sendMeet(d, M) {
  const text = meetText(d, M);
  if (TG && navigator.onLine) {
    try { await tgApi('sendMessage', { chat_id: TG.c, text, disable_web_page_preview: true }); toast('در گروه تلگرام فرستاده شد ✓'); return; }
    catch (e) { toast('ربات نتوانست بفرستد؛ با تلگرام بفرستید'); }
  }
  shareText(text);
}
function sendBack(d) {
  if (!settings.me) {
    const ppl = settings.people || [];
    if (ppl.length) { askMe(ppl, () => sendBack(d)); return; }
    const n = (prompt('نام شما؟') || '').trim().slice(0, 30); if (!n) return; settings.me = n; saveAll();
  }
  shareText(`✅ ${settings.me} سوار کشتی شد · ساعت ${hm(new Date())}`);
}
function askMe(ppl, then) {
  openSheet(`<h3>شما کدام هستید؟</h3><p class="small">فقط یک بار؛ برای نشان دادن گروه خودتان و پیام «رسیدم».</p>
    <div class="btns">${ppl.map((n, i) => `<button class="btn alt" data-me="${i}">${esc(n)}</button>`).join('')}</div>`);
  $$('[data-me]').forEach(b => b.onclick = () => { settings.me = ppl[+b.dataset.me]; saveAll(); closeSheet(); render(); then && then(); });
}
function importMeet(raw) {
  const d = DAYS.find(x => x.id === raw.d); if (!d || !Array.isArray(raw.g)) throw new Error('bad');
  const p = (Array.isArray(raw.p) ? raw.p : []).map(x => String(x).slice(0, 30)).slice(0, 30);
  const okM = m => m === 'port' || (typeof m === 'string' && d.places.some(x => x.id === m)) ? m
    : Array.isArray(m) && m.length === 2 && m.every(v => isFinite(v)) ? m.map(Number) : undefined;
  const g = raw.g.filter(x => x && (x.k === 'ship' || (TIER[x.k] && d.plans.some(pl => pl.tier === x.k)))).map(x => {
    const o = { k: x.k, i: (x.i || []).filter(i => Number.isInteger(i) && i >= 0 && i < p.length) };
    const m = okM(x.m); if (m) o.m = m;
    if (/^\d\d:\d\d$/.test(x.t || '')) o.t = x.t;
    if (x.x) o.x = String(x.x).slice(0, 120);
    return o;
  });
  const M = { d: d.id, p, g, a: raw.a ? String(raw.a).slice(0, 30) : '' };
  meets[d.id] = M; store.set('meets', meets);
  if (p.length) { settings.people = p; saveAll(); }
  cur = DAYS.indexOf(d); show('day'); toast('گروه‌ها و قرارها رسید ✓');
  if (p.length && !p.includes(settings.me)) askMe(p);
}

/* ---------- sheet & navigation ---------- */
function openSheet(html) { $('#sheet-body').innerHTML = html; $('#sheet').hidden = false; bindCommon($('#sheet-body')); }
function closeSheet() { $('#sheet').hidden = true; }
$('#sheet-x').onclick = closeSheet;
$('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
function show(v) {
  view = v;
  $$('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  render();
  if (v !== 'map') window.scrollTo(0, 0);
}
$$('#tabs button').forEach(b => b.onclick = () => { if (b.dataset.v === 'isl') islJump = true; show(b.dataset.v); });
function render() {
  renderDays(); cdUpdate();
  ({ day: renderDay, map: renderMap, ret: renderRet, saved: renderSaved, more: renderMore, isl: renderIsl })[view]();
}
function net() { const n = $('#net'); n.textContent = navigator.onLine ? 'آنلاین' : 'آفلاین'; n.classList.toggle('off', !navigator.onLine); }
addEventListener('online', () => { net(); fetchWx(); }); addEventListener('offline', net);
addEventListener('hashchange', handleHash);

/* periodic refresh of countdowns */
setInterval(cdUpdate, 30000);
$('#cd').onclick = () => show('ret');
setInterval(() => { if (view === 'day' || view === 'ret') { const y = scrollY; render(); scrollTo(0, y); } }, 60000);

/* ---------- self-updating ----------
   The app checks GitHub for a new version when it comes back on screen, every 10 minutes while open,
   and when the connection returns. A new version is applied at a moment that doesn't interrupt:
   while the app is in the background, when it comes back on screen, or by tapping the banner. */
let swReg = null, updateReady = false;
function applyUpdate() {
  if (window.__jgReloaded) return; window.__jgReloaded = true;
  try { sessionStorage.setItem('jg.view', view); sessionStorage.setItem('jg.scroll', String(scrollY)); } catch (e) {}
  location.reload();
}
function checkForUpdate() { if (swReg && navigator.onLine) swReg.update().catch(() => {}); }
function showUpdateBanner() {
  if ($('#upd')) return;
  const b = document.createElement('button'); b.id = 'upd'; b.className = 'upd';
  b.textContent = '🔄 نسخهٔ تازهٔ برنامه آماده است · برای به‌روزرسانی بزنید';
  b.onclick = applyUpdate; document.body.appendChild(b);
}
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; r.update().catch(() => {}); }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;                       // first install: nothing to refresh
    updateReady = true;
    if (document.visibilityState === 'hidden') applyUpdate(); else showUpdateBanner();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (updateReady) applyUpdate(); else checkForUpdate();
  });
  addEventListener('online', checkForUpdate);
  setInterval(checkForUpdate, 10 * 60 * 1000);
}
try { const v = sessionStorage.getItem('jg.view'); if (v) { view = v; sessionStorage.removeItem('jg.view'); $$('.view').forEach(x => x.hidden = x.id !== 'v-' + v); $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); } } catch (e) {}
net(); restoreInApp(); render(); handleHash(); fetchWx();
try { const y = +sessionStorage.getItem('jg.scroll'); if (y) { sessionStorage.removeItem('jg.scroll'); setTimeout(() => scrollTo(0, y), 50); } } catch (e) {}
locate(() => { if (view === 'day') renderDay(); }, true);
window.JG = { DAYS, computeReturn, parseLatLon, b64e, b64d, pollText, show, sunsetUTC, dayTiles, climb, resample, meetText, get EL() { return EL; } };   // for testing
})();
