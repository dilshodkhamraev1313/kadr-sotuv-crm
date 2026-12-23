// Kadr Sotuv CRM — frontend (GitHub Pages, Supabase)
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const CFG = window.CRM_CONFIG || {};
let RECOVERY = /type=recovery/.test(location.hash + location.search);
const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const MEMBER_COLS = 'workspace_id,user_id,role,display_name,email,tg_user_id,tg_username,active,created_at';
const DEFAULT_OBJECTIONS = ['Qimmat', "Vaqti yo'q", 'Oila bilan maslahat', "Pasport yo'q", 'Ishonchsizlik', 'Keyinroq', 'Boshqa variant'];
const RESULTS = [['answered', "✅ Ko'tardi"], ['no_answer', "📵 Ko'tarmadi"], ['busy', '⏳ Band'], ['wrong_number', "🚫 Noto'g'ri raqam"]];
const RESULT_TXT = Object.fromEntries(RESULTS);
const TEMPS = [['hot', '🔥 Issiq'], ['warm', "🙂 O'rtacha"], ['cold', '❄️ Sovuq']];
const TEMP_TXT = Object.fromEntries(TEMPS);
const ROLE_TXT = { owner: 'Egasi', manager: 'Menejer', operator: 'Operator', super: 'Super admin' };
const METHODS = [['naqd', 'Naqd'], ['karta', 'Karta'], ['otkazma', "O'tkazma"], ['click', 'Click'], ['payme', 'Payme']];
const STATUS_TXT = { reserved: ['Bron', 'warn'], partial: ['Qisman', 'warn'], paid: ["To'langan", 'ok'], cancelled: ['Bekor', 'bad'] };
const CLOSED_KINDS = ['won', 'lost', 'later'];

const S = {
  user: null, ctx: null, wsId: null, role: null, ws: null,
  stages: [], reasons: [], products: [], members: [], leads: [], fus: [], deals: [],
  mine: false, leadView: localStorage.getItem('crm_leadview') || 'kanban',
  filters: { q: '', stage: '', temp: '', who: '', src: '' },
  salesFilter: 'all', report: null, reportRange: null, openLead: null, loading: false,
};

// ---------------- Yordamchilar ----------------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TK = 5 * 3600e3; // Toshkent UTC+5, yozgi vaqt yo'q
const tk = d => { const x = new Date(new Date(d).getTime() + TK); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), h: x.getUTCHours(), mi: x.getUTCMinutes(), dow: x.getUTCDay() }; };
const fromTk = (y, m, d, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h, mi) - TK);
const p2 = n => String(n).padStart(2, '0');
const isoDay = d => { const t = tk(d); return `${t.y}-${p2(t.m)}-${p2(t.d)}`; };
const today = () => isoDay(new Date());
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1, d + n)); return x.toISOString().slice(0, 10); };
const fmtDT = d => { if (!d) return '—'; const t = tk(d), n = tk(new Date()); const same = t.y === n.y && t.m === n.m && t.d === n.d;
  return same ? `bugun ${p2(t.h)}:${p2(t.mi)}` : `${p2(t.d)}.${p2(t.m)}${t.y !== n.y ? '.' + t.y : ''} ${p2(t.h)}:${p2(t.mi)}`; };
const fmtD = iso => { if (!iso) return '—'; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
const toLocalInput = d => { const t = tk(d); return `${t.y}-${p2(t.m)}-${p2(t.d)}T${p2(t.h)}:${p2(t.mi)}`; };
const fromLocalInput = v => { const [a, b] = v.split('T'); const [y, m, d] = a.split('-').map(Number); const [h, mi] = (b || '0:0').split(':').map(Number); return fromTk(y, m, d, h, mi); };
const ago = d => { const m = Math.floor((Date.now() - new Date(d)) / 60000); if (m < 1) return 'hozir'; if (m < 60) return m + ' daq'; const h = Math.floor(m / 60); if (h < 24) return `${h} soat ${m % 60} daq`; return Math.floor(h / 24) + ' kun'; };
const mins = d => (Date.now() - new Date(d)) / 60000;
const num = v => v === null || v === undefined || v === '' ? null : Number(v);
function money(v, cur = S.ws?.currency) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (cur === 'UZS') return Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ') + " so'm";
  const s = Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return (n < 0 ? '−' : '') + (cur === 'USD' ? '$' + s : s + ' ' + (cur || ''));
}
const pct = v => v === null || v === undefined ? '—' : v + '%';
const isManager = () => ['super', 'owner', 'manager'].includes(S.role);
const isOwner = () => ['super', 'owner'].includes(S.role);
const me = () => S.user?.id;
const stageById = id => S.stages.find(s => s.id === id);
const stageByKind = k => S.stages.find(s => s.kind === k);
const memberName = id => id ? (S.members.find(m => m.user_id === id)?.display_name || (id === me() ? 'Siz (admin)' : '—')) : '—';
// Tanlov ro'yxatlari uchun: faol xodimlar + jamoada bo'lmagan super admin (o'zi)
const staff = (keep) => {
  const list = S.members.filter(m => m.active || m.user_id === keep);
  if (me() && !S.members.some(m => m.user_id === me())) list.push({ user_id: me(), display_name: 'Siz (admin)', active: true });
  return list;
};
const leadById = id => S.leads.find(l => l.id === id);
const productById = id => S.products.find(p => p.id === id);
const settings = () => S.ws?.settings || {};
const slaMin = () => Number(settings().sla_minutes || 15);
const digits = s => String(s || '').replace(/\D/g, '');
const tgLink = l => { const d = digits(l.phone_norm || l.phone); return d.length >= 9 ? `https://t.me/+${d}` : null; };
const errText = e => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');

function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hide'), err ? 5000 : 2600);
}
async function q(promise, okMsg) {
  const { data, error } = await promise;
  if (error) { toast(errText(error), true); throw error; }
  if (okMsg) toast(okMsg);
  return data;
}
function modal(title, body, { ok = 'Saqlash', danger = false, onOk } = {}) {
  return new Promise(resolve => {
    const m = $('#modal');
    m.innerHTML = `<div class="box"><h3>${esc(title)}</h3><form id="mform"><div class="stack">${body}</div>
      <div class="acts"><button type="button" class="btn" data-x="cancel">Bekor</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(ok)}</button></div></form></div>`;
    m.classList.remove('hide');
    const close = v => { m.classList.add('hide'); m.innerHTML = ''; resolve(v); };
    m.onclick = e => { if (e.target === m || e.target.dataset.x === 'cancel') close(null); };
    const f = $('#mform', m);
    f.onsubmit = async e => {
      e.preventDefault();
      const vals = Object.fromEntries(new FormData(f).entries());
      $$('input[type=checkbox]', f).forEach(c => { vals[c.name] = c.checked; });
      if (onOk) {
        const btn = $('button[type=submit]', f); btn.disabled = true;
        try { const r = await onOk(vals, f); if (r === false) { btn.disabled = false; return; } close(r ?? vals); }
        catch (err) { btn.disabled = false; if (!err?.code && !err?.details) toast(errText(err), true); }
      } else close(vals);
    };
    setTimeout(() => $('input,select,textarea', f)?.focus(), 30);
  });
}
const confirmBox = (title, text, ok = 'Ha') => modal(title, `<p>${esc(text)}</p>`, { ok, danger: true }).then(Boolean);
const opt = (v, label, sel) => `<option value="${esc(v)}"${String(sel ?? '') === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
const field = (label, inner) => `<label class="f"><span>${esc(label)}</span>${inner}</label>`;
const tempChip = t => t ? `<span class="chip ${t}">${TEMP_TXT[t]}</span>` : '';
const stageChip = id => { const s = stageById(id); return s ? `<span class="chip">${esc(s.emoji)} ${esc(s.name)}</span>` : ''; };

// ---------------- Ma'lumot yuklash ----------------
async function fetchAll(build) {
  const out = []; let from = 0;
  for (;;) {
    const data = await q(build().range(from, from + 999));
    out.push(...data); if (data.length < 1000) break; from += 1000;
  }
  return out;
}
async function loadContext() {
  S.ctx = await q(sb.rpc('my_context'));
  const list = S.ctx.workspaces || [];
  const saved = localStorage.getItem('crm_ws');
  const w = list.find(x => x.id === saved) || list[0];
  S.wsId = w?.id || null; S.role = w?.role || (S.ctx.is_super ? 'super' : null);
}
async function loadData() {
  if (!S.wsId) return;
  S.loading = true;
  const ws = S.wsId;
  const [wsRow, stages, reasons, products, members, leads, fus, deals] = await Promise.all([
    q(sb.from('workspaces').select('*').eq('id', ws).single()),
    q(sb.from('stages').select('*').eq('workspace_id', ws).order('sort')),
    q(sb.from('lost_reasons').select('*').eq('workspace_id', ws).order('sort')),
    q(sb.from('products').select('*').eq('workspace_id', ws).order('created_at')),
    q(sb.from('members').select(MEMBER_COLS).eq('workspace_id', ws).order('created_at')),
    fetchAll(() => sb.from('leads').select('*').eq('workspace_id', ws).order('submitted_at', { ascending: false })),
    q(sb.from('followups').select('*').eq('workspace_id', ws).eq('done', false).order('due_at')),
    fetchAll(() => sb.from('deals').select('*').eq('workspace_id', ws).order('created_at', { ascending: false })),
  ]);
  Object.assign(S, { ws: wsRow, stages, reasons, products, members, leads, fus, deals, loading: false });
}

// ---------------- Kirish ----------------
function renderAuth(mode = 'login', note = '') {
  $('#app').innerHTML = `<div class="auth"><div class="card">
    <div class="brand" style="color:var(--ink)"><i style="color:#fff">K</i> Kadr Sotuv CRM</div>
    <p class="muted small" style="margin:6px 0 0">Lidlar, qo'ng'iroqlar va sotuvlar bir joyda</p>
    <div class="tabs"><button data-act="authmode" data-m="login" class="${mode === 'login' ? 'on' : ''}">Kirish</button>
      <button data-act="authmode" data-m="signup" class="${mode === 'signup' ? 'on' : ''}">Ro'yxatdan o'tish</button></div>
    <form id="authf" class="stack">
      ${mode === 'signup' ? field('Ismingiz', '<input name="name" required autocomplete="name">') : ''}
      ${field('Email', '<input name="email" type="email" required autocomplete="email">')}
      ${field('Parol', `<input name="password" type="password" required minlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}">`)}
      <button class="btn primary" style="width:100%">${mode === 'login' ? 'Kirish' : "Ro'yxatdan o'tish"}</button>
      ${mode === 'login' ? `<button type="button" id="forgot" class="btn" style="width:100%;background:none;border:0;text-decoration:underline">Parolni unutdim</button>` : ''}
      ${note ? `<div class="note">${esc(note)}</div>` : ''}
    </form></div></div>`;
  const fg = $('#forgot');
  if (fg) fg.onclick = async () => {
    const email = $('#authf input[name=email]').value.trim();
    if (!email) return toast('Avval emailingizni yozing', true);
    fg.disabled = true;
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    fg.disabled = false;
    if (error) return toast(/rate|seconds/i.test(error.message) ? "Biroz kutib, qayta urinib ko'ring" : errText(error), true);
    renderAuth('login', "Emailingizga parolni tiklash havolasi yuborildi. Pochtani (Spam papkasini ham) tekshiring.");
  };
  $('#authf').onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target).entries());
    const btn = $('button', e.target); btn.disabled = true;
    try {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email: v.email.trim(), password: v.password });
        if (error) throw error;
      } else {
        const { data, error } = await sb.auth.signUp({ email: v.email.trim(), password: v.password, options: { data: { name: v.name } } });
        if (error) throw error;
        if (!data.session) return renderAuth('login', "Emailingizga tasdiqlash xati yuborildi. Havolani bosing, so'ng shu yerda kiring.");
      }
    } catch (err) {
      btn.disabled = false;
      const m = errText(err);
      toast(/Invalid login/i.test(m) ? "Email yoki parol noto'g'ri" : /not confirmed/i.test(m) ? 'Email hali tasdiqlanmagan — pochtangizni tekshiring' : m, true);
    }
  };
}

function renderNewPassword() {
  $('#app').innerHTML = `<div class="auth"><div class="card">
    <div class="brand" style="color:var(--ink)"><i style="color:#fff">K</i> Kadr Sotuv CRM</div>
    <p class="muted small" style="margin:6px 0 0">Yangi parol o'rnating</p>
    <form id="npf" class="stack">
      ${field('Yangi parol', '<input name="password" type="password" required minlength="6" autocomplete="new-password">')}
      ${field('Yana bir marta', '<input name="password2" type="password" required minlength="6" autocomplete="new-password">')}
      <button class="btn primary" style="width:100%">Saqlash</button>
    </form></div></div>`;
  $('#npf').onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target).entries());
    if (v.password !== v.password2) return toast('Parollar bir xil emas', true);
    const btn = $('button', e.target); btn.disabled = true;
    const { data, error } = await sb.auth.updateUser({ password: v.password });
    if (error) { btn.disabled = false; return toast(errText(error), true); }
    RECOVERY = false; history.replaceState(null, '', location.pathname);
    toast('Parol saqlandi');
    const { data: s } = await sb.auth.getSession();
    boot(s.session || (data.user ? { user: data.user } : null));
  };
}

// ---------------- Qobiq ----------------
const VIEWS = [['today', 'Bugun'], ['leads', 'Lidlar'], ['sales', 'Sotuvlar'], ['report', 'Hisobot'], ['settings', 'Sozlamalar']];
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith('lead=')) return { view: localStorage.getItem('crm_lastview') || 'today', lead: h.slice(5) };
  const v = h || 'today';
  return { view: [...VIEWS.map(x => x[0]), 'admin'].includes(v) ? v : 'today' };
}
function shell() {
  const r = route();
  const untaken = S.leads.filter(l => !l.assigned_to && stageById(l.stage_id)?.kind === 'new').length;
  const overdue = S.fus.filter(f => new Date(f.due_at) < new Date() && (!S.mine || f.assigned_to === me())).length;
  const wsList = S.ctx.workspaces || [];
  const meName = S.members.find(m => m.user_id === me())?.display_name || S.user.email;
  const nav = [...VIEWS, ...(S.ctx.is_super ? [['admin', 'Admin']] : [])].map(([k, t]) => {
    const b = k === 'today' && untaken + overdue ? `<span class="badge">${untaken + overdue}</span>` : '';
    return `<a href="#${k}" class="${r.view === k ? 'on' : ''}">${t}${b}</a>`;
  }).join('');
  return `<header class="top"><div class="bar">
    <div class="brand"><i>K</i></div>
    ${wsList.length > 1 ? `<select id="wsSel">${wsList.map(w => opt(w.id, w.name, S.wsId)).join('')}</select>` : `<b>${esc(S.ws?.name || '')}</b>`}
    <nav class="nav">${nav}</nav>
    <div class="me"><span class="who">${esc(meName)} · ${ROLE_TXT[S.role] || ''}</span><button class="btn sm" data-act="logout">Chiqish</button></div>
  </div></header><main id="main"></main>`;
}
async function render() {
  if (!S.user) return renderAuth();
  if (!S.wsId) {
    if (S.ctx?.is_super) { $('#app').innerHTML = shell(); $('#main').innerHTML = viewAdmin(); return; }
    $('#app').innerHTML = `<div class="auth"><div class="card stack"><h1>Salom!</h1>
      <p>Siz hali hech bir biznes jamoasiga qo'shilmagansiz.</p>
      <p class="muted small">Biznes egasiga emailingizni yuboring: <b>${esc(S.user.email)}</b> — u sizni Sozlamalar → Jamoa bo'limidan qo'shadi. So'ng sahifani yangilang.</p>
      <div class="row"><button class="btn primary" data-act="reload">Yangilash</button><button class="btn" data-act="logout">Chiqish</button></div></div></div>`;
    return;
  }
  const r = route();
  if (r.view !== 'admin') localStorage.setItem('crm_lastview', r.view);
  $('#app').innerHTML = shell();
  const main = $('#main');
  if (r.view === 'today') main.innerHTML = viewToday();
  else if (r.view === 'leads') main.innerHTML = viewLeads();
  else if (r.view === 'sales') main.innerHTML = viewSales();
  else if (r.view === 'report') { main.innerHTML = '<div class="empty">Hisobot tayyorlanmoqda…</div>'; renderReport(); }
  else if (r.view === 'settings') { main.innerHTML = viewSettings(); fillSettingsAsync(); }
  else if (r.view === 'admin') main.innerHTML = viewAdmin();
  if (r.view === 'today') loadTodayKpis();
  if (r.view === 'leads' && S.leadView === 'kanban') bindKanban();
  if (r.lead && S.openLead !== r.lead) openLead(r.lead);
  else if (!r.lead && S.openLead) closeDrawer(false);
}
// Faqat asosiy ko'rinishni qayta chizish (fokusni buzmaslik uchun qidiruvda)
function rerenderMain() {
  const r = route(); const main = $('#main'); if (!main) return render();
  if (r.view === 'leads') { main.innerHTML = viewLeads(); if (S.leadView === 'kanban') bindKanban(); }
  else if (r.view === 'today') { main.innerHTML = viewToday(); loadTodayKpis(); }
  else if (r.view === 'sales') main.innerHTML = viewSales();
}

// ---------------- Bugun ----------------
function leadRow(l, extra = '', cls = '') {
  const s = stageById(l.stage_id);
  return `<div class="item ${cls}" data-act="lead" data-id="${l.id}">
    <div class="grow"><div class="t">${esc(l.name || 'Ismsiz')} ${tempChip(l.temperature)}</div>
      <div class="sub">${esc(l.phone)} · ${s ? esc(s.emoji + ' ' + s.name) : ''}${l.city ? ' · ' + esc(l.city) : ''}${l.repeat_count ? ` · 🔁 ${l.repeat_count}` : ''}</div></div>
    ${extra}</div>`;
}
function viewToday() {
  const now = new Date(); const t = today();
  const mineOk = id => !S.mine || id === me();
  const fuOver = S.fus.filter(f => new Date(f.due_at) < now && mineOk(f.assigned_to));
  const fuToday = S.fus.filter(f => new Date(f.due_at) >= now && isoDay(f.due_at) === t && mineOk(f.assigned_to));
  const untaken = S.leads.filter(l => !l.assigned_to && stageById(l.stage_id)?.kind === 'new')
    .sort((a, b) => new Date(a.submitted_at) - new Date(b.submitted_at));
  const myNew = S.leads.filter(l => l.assigned_to && mineOk(l.assigned_to) && ['new', 'no_answer'].includes(stageById(l.stage_id)?.kind) && !l.next_action_at);
  const hot = S.leads.filter(l => l.temperature === 'hot' && mineOk(l.assigned_to) && !l.next_action_at && !CLOSED_KINDS.includes(stageById(l.stage_id)?.kind) && !['reserved', 'deposit'].includes(stageById(l.stage_id)?.kind));
  const fuRow = (f, late) => { const l = leadById(f.lead_id); if (!l) return '';
    return leadRow(l, `<div class="r" style="text-align:right"><div class="${late ? 'timer late' : 'timer'}">${fmtDT(f.due_at)}</div>
      <div class="tiny muted">${esc(f.note || '')}${S.mine ? '' : ' · ' + esc(memberName(f.assigned_to))}</div></div>
      <button class="btn sm" data-act="fudone" data-id="${f.id}" title="Bajarildi">✓</button>`, late ? 'overdue' : ''); };
  const sec = (title, n, body) => `<div class="section-title">${title} <span class="count">${n}</span></div>${n ? `<div class="list">${body}</div>` : '<div class="list"><div class="empty">Hech narsa yo\'q 👌</div></div>'}`;
  return `<div class="spread" style="margin-bottom:12px"><h2>Bugun, ${fmtD(t)}</h2>
      <div class="row"><button class="btn sm ${S.mine ? 'on' : ''}" data-act="mine">👤 Mening ishlarim</button><button class="btn sm" data-act="newlead">+ Lid</button></div></div>
    <div class="kpis" id="todayKpis"><div class="kpi"><div class="l">Yuklanmoqda…</div><div class="v">·</div></div></div>
    ${sec('🆕 Olinmagan yangi lidlar', untaken.length, untaken.map(l => leadRow(l,
      `<div style="text-align:right"><div class="timer ${mins(l.submitted_at) > slaMin() ? 'late' : ''}" data-since="${l.submitted_at}">${ago(l.submitted_at)}</div><div class="tiny muted">${esc(l.ad || l.campaign || l.source || '')}</div></div>
       <button class="btn sm primary" data-act="take" data-id="${l.id}">Men oldim</button>`, mins(l.submitted_at) > slaMin() ? 'sla' : '')).join(''))}
    ${sec('⏰ Muddati o\'tgan eslatmalar', fuOver.length, fuOver.map(f => fuRow(f, true)).join(''))}
    ${sec('📅 Bugungi eslatmalar', fuToday.length, fuToday.map(f => fuRow(f, false)).join(''))}
    ${sec('📞 Qo\'ng\'iroq kutayotgan lidlar', myNew.length, myNew.map(l => leadRow(l, `<div class="tiny muted" style="text-align:right">${l.call_attempts} urinish<br>${esc(memberName(l.assigned_to))}</div>`)).join(''))}
    ${sec('🔥 Issiq, lekin keyingi qadam yo\'q', hot.length, hot.map(l => leadRow(l, `<div class="tiny muted">${l.last_contact_at ? 'oxirgi aloqa ' + fmtDT(l.last_contact_at) : ''}</div>`)).join(''))}`;
}
async function loadTodayKpis() {
  const t = today();
  try {
    const r = await q(sb.rpc('report', { p_ws: S.wsId, p_from: t, p_to: t }));
    const el = $('#todayKpis'); if (!el) return;
    el.innerHTML = kpi('Bugungi lidlar', r.leads) + kpi('Gaplashildi', r.contacted) + kpi('Yangi bitimlar', r.deals, money(r.revenue))
      + kpi('Bugun kassaga', money(r.cash), '', 'good') + kpi('Kutilayotgan qarz', money(r.receivable), 'barcha ochiq bitimlar')
      + kpi('1-qo\'ng\'iroq (median)', r.ttfc_median_min === null ? '—' : r.ttfc_median_min + ' daq', `maqsad ≤ ${slaMin()} daq`, r.ttfc_median_min > slaMin() ? 'bad' : '');
  } catch { /* toast ko'rsatildi */ }
}
const kpi = (l, v, s = '', cls = '') => `<div class="kpi ${cls}"><div class="l">${esc(l)}</div><div class="v">${esc(v ?? '—')}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}</div>`;

// ---------------- Lidlar ----------------
function filteredLeads() {
  const f = S.filters; const qq = f.q.trim().toLowerCase(); const qd = digits(qq);
  return S.leads.filter(l => {
    if (S.mine && l.assigned_to !== me()) return false;
    if (f.stage && l.stage_id !== f.stage) return false;
    if (f.temp && (f.temp === 'none' ? l.temperature : l.temperature !== f.temp)) return false;
    if (f.who && (f.who === 'none' ? l.assigned_to : l.assigned_to !== f.who)) return false;
    if (f.src && (l.ad || l.campaign || l.source) !== f.src) return false;
    if (qq) {
      const hay = `${l.name} ${l.city || ''} ${l.profession || ''} ${JSON.stringify(l.answers)}`.toLowerCase();
      if (!hay.includes(qq) && !(qd.length >= 3 && (l.phone_norm || '').includes(qd))) return false;
    }
    return true;
  });
}
function viewLeads() {
  const f = S.filters; const list = filteredLeads();
  const sources = [...new Set(S.leads.map(l => l.ad || l.campaign || l.source).filter(Boolean))].sort();
  const toolbar = `<div class="toolbar">
    <input type="search" id="lq" placeholder="🔍 Ism, telefon, shahar…" value="${esc(f.q)}">
    <select data-flt="stage"><option value="">Barcha bosqichlar</option>${S.stages.map(s => opt(s.id, s.emoji + ' ' + s.name, f.stage)).join('')}</select>
    <select data-flt="temp"><option value="">Har qanday harorat</option>${TEMPS.map(([k, t]) => opt(k, t, f.temp)).join('')}${opt('none', 'Baholanmagan', f.temp)}</select>
    <select data-flt="who"><option value="">Barcha xodimlar</option>${opt('none', 'Hech kimga biriktirilmagan', f.who)}${S.members.map(m => opt(m.user_id, m.display_name, f.who)).join('')}</select>
    ${sources.length ? `<select data-flt="src"><option value="">Barcha manbalar</option>${sources.map(s => opt(s, s, f.src)).join('')}</select>` : ''}
    <button class="btn sm ${S.mine ? 'on' : ''}" data-act="mine">👤 Meniki</button>
    <span class="grow"></span>
    <span class="muted small">${list.length} ta</span>
    <div class="row" style="gap:0"><button class="btn sm ${S.leadView === 'kanban' ? 'on' : ''}" data-act="lview" data-v="kanban">Kanban</button><button class="btn sm ${S.leadView === 'list' ? 'on' : ''}" data-act="lview" data-v="list">Ro'yxat</button></div>
    <button class="btn sm" data-act="exportLeads">⬇ Excel</button>
    <button class="btn sm primary" data-act="newlead">+ Lid</button></div>`;
  if (S.leadView === 'list') {
    const rows = list.slice(0, 500).map(l => `<tr class="click" data-act="lead" data-id="${l.id}">
      <td><b>${esc(l.name || 'Ismsiz')}</b></td><td>${esc(l.phone)}</td><td>${stageChip(l.stage_id)}</td><td>${tempChip(l.temperature)}</td>
      <td>${esc(memberName(l.assigned_to))}</td><td>${esc(l.city || '')}</td><td class="small">${esc(l.ad || l.campaign || l.source || '')}</td>
      <td class="small">${fmtDT(l.submitted_at)}</td><td class="small">${l.next_action_at ? fmtDT(l.next_action_at) : ''}</td></tr>`).join('');
    return toolbar + `<div class="tbl-wrap"><table><thead><tr><th>Ism</th><th>Telefon</th><th>Bosqich</th><th>Harorat</th><th>Mas'ul</th><th>Shahar</th><th>Manba</th><th>Kelgan</th><th>Keyingi qadam</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="9" class="empty">Lid topilmadi</td></tr>'}</tbody></table></div>${list.length > 500 ? '<p class="muted small">Birinchi 500 tasi ko\'rsatildi — filtrlang yoki Excelga yuklab oling.</p>' : ''}`;
  }
  const cols = S.stages.filter(s => !f.stage || s.id === f.stage).map(s => {
    const items = list.filter(l => l.stage_id === s.id);
    const total = isManager() || true ? items.reduce((a, l) => a + (S.deals.filter(d => d.lead_id === l.id && d.status !== 'cancelled').reduce((x, d) => x + Number(d.amount), 0)), 0) : 0;
    return `<div class="col" data-stage="${s.id}"><h4><span>${esc(s.emoji)} ${esc(s.name)}</span><span class="muted">${items.length}${total ? ' · ' + money(total) : ''}</span></h4>
      <div class="cards">${items.slice(0, 150).map(l => `<div class="kcard" draggable="true" data-id="${l.id}" data-act="lead">
        <div class="t">${esc(l.name || 'Ismsiz')} ${tempChip(l.temperature)}</div>
        <div class="sub">${esc(l.phone)}${l.city ? ' · ' + esc(l.city) : ''}</div>
        <div class="sub">${l.assigned_to ? '👤 ' + esc(memberName(l.assigned_to)) : '<span style="color:var(--warn)">olinmagan</span>'} · ${ago(l.submitted_at)}${l.next_action_at ? ' · ⏰ ' + fmtDT(l.next_action_at) : ''}</div>
      </div>`).join('')}${items.length > 150 ? `<div class="tiny muted">+${items.length - 150} ta — ro'yxat ko'rinishida</div>` : ''}</div></div>`;
  }).join('');
  return toolbar + `<div class="kanban">${cols}</div>`;
}
function bindKanban() {
  let dragId = null;
  $$('.kcard').forEach(c => {
    c.addEventListener('dragstart', e => { dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    c.addEventListener('dragend', () => c.classList.remove('dragging'));
  });
  $$('.col').forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drop'); });
    col.addEventListener('dragleave', () => col.classList.remove('drop'));
    col.addEventListener('drop', e => { e.preventDefault(); col.classList.remove('drop');
      const id = dragId || e.dataTransfer.getData('text/plain'); if (id) moveStage(id, col.dataset.stage); });
  });
}
async function moveStage(leadId, stageId) {
  const l = leadById(leadId); const st = stageById(stageId);
  if (!l || !st || l.stage_id === stageId) return false;
  const patch = { stage_id: stageId };
  if (st.kind === 'lost') {
    const v = await modal('Rad etish sababi', field('Sabab', `<select name="r" required><option value="">Tanlang…</option>${S.reasons.map(r => opt(r.id, r.name)).join('')}</select>`), { ok: 'Rad etildi' });
    if (!v) return false; patch.lost_reason_id = v.r;
  }
  const row = await q(sb.from('leads').update(patch).eq('id', leadId).select().single());
  Object.assign(l, row); rerenderMain();
  if (S.openLead === leadId) openLead(leadId, true);
  toast(`${st.emoji} ${st.name}`);
  return true;
}

// ---------------- Qo'ng'iroq qoralamasi ----------------
// Yozilayotgan izoh karta qayta chizilsa, yopilsa yoki sahifa yangilansa ham yo'qolmasin; faqat saqlangach tozalanadi.
const draftKey = id => `crm_draft_${me()}_${id}`;
function clearDraft(id) { try { localStorage.removeItem(draftKey(id)); } catch { /* */ } }
function saveDraft() {
  const form = $('#callForm'); const id = form?.dataset.id; if (!id) return;
  const picks = {};
  $$('[data-group]', form).forEach(g => { const on = $$('.pick.on', g).map(b => b.dataset.v); if (on.length) picks[g.dataset.group] = on; });
  const d = { q: $('#cfQ').value, n: $('#cfN').value, due: $('#cfDue').value, picks };
  if (!d.q.trim() && !d.n.trim() && !Object.keys(picks).length) return clearDraft(id);
  try { localStorage.setItem(draftKey(id), JSON.stringify(d)); } catch { /* xotira yopiq bo'lsa — avvalgidek */ }
}
function restoreDraft() {
  const form = $('#callForm'); if (!form) return;
  let d; try { d = JSON.parse(localStorage.getItem(draftKey(form.dataset.id))); } catch { /* */ }
  if (!d) return;
  $('#cfQ').value = d.q || ''; $('#cfN').value = d.n || ''; $('#cfDue').value = d.due || '';
  $$('[data-group]', form).forEach(g => $$('.pick', g).forEach(b => b.classList.toggle('on', !!d.picks?.[g.dataset.group]?.includes(b.dataset.v))));
  $('#cfDue').classList.toggle('hide', !d.picks?.fu?.includes('custom'));
}

// ---------------- Lid kartochkasi (drawer) ----------------
async function openLead(id, keepScroll = false) {
  S.openLead = id;
  const d = $('#drawer');
  const prevScroll = keepScroll ? $('.panel', d)?.scrollTop : 0;
  if (!keepScroll) { d.innerHTML = '<div class="panel"><div class="empty">Yuklanmoqda…</div></div>'; d.classList.remove('hide'); }
  try {
    const [lead, acts, fus, deals] = await Promise.all([
      q(sb.from('leads').select('*').eq('id', id).single()),
      q(sb.from('lead_activities').select('*').eq('lead_id', id).order('created_at', { ascending: false }).limit(300)),
      q(sb.from('followups').select('*').eq('lead_id', id).order('due_at', { ascending: false })),
      q(sb.from('deals').select('*').eq('lead_id', id).order('created_at')),
    ]);
    const pays = deals.length ? await q(sb.from('payments').select('*').in('deal_id', deals.map(x => x.id)).order('paid_at')) : [];
    if (S.openLead !== id) return;
    const i = S.leads.findIndex(l => l.id === id); if (i >= 0) S.leads[i] = lead; else S.leads.unshift(lead);
    S.deals = S.deals.filter(x => x.lead_id !== id).concat(deals);
    S.fus = S.fus.filter(f => f.lead_id !== id).concat(fus.filter(f => !f.done)).sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
    const f = document.activeElement; const foc = ['cfQ', 'cfN'].includes(f?.id) ? [f.id, f.selectionStart, f.selectionEnd] : null;
    d.innerHTML = `<div class="panel">${drawerHtml(lead, acts, fus, deals, pays)}</div>`;
    restoreDraft();
    if (foc) { const t = $('#' + foc[0]); t.focus({ preventScroll: true }); t.setSelectionRange(foc[1], foc[2]); }
    d.classList.remove('hide');
    if (keepScroll) $('.panel', d).scrollTop = prevScroll;
  } catch { if (!keepScroll) closeDrawer(); }
}
function closeDrawer(updateHash = true) {
  S.openLead = null; const d = $('#drawer'); d.classList.add('hide'); d.innerHTML = '';
  if (updateHash && location.hash.startsWith('#lead=')) history.replaceState(null, '', '#' + (localStorage.getItem('crm_lastview') || 'today'));
}
function drawerHtml(l, acts, fus, deals, pays) {
  const st = stageById(l.stage_id); const tg = tgLink(l);
  const labels = settings().answer_labels || [];
  const ans = l.answers || {};
  const labeled = labels.filter(a => ans[a.key] !== undefined && ans[a.key] !== '');
  const otherAns = Object.entries(ans).filter(([k]) => !labels.some(a => a.key === k));
  const objections = settings().objections || DEFAULT_OBJECTIONS;
  const openFus = fus.filter(f => !f.done);
  const tl = acts.map(a => {
    let ic = '📝', txt = esc(a.body || '');
    if (a.kind === 'call') { ic = '📞'; txt = `<b>${RESULT_TXT[a.call_result] || ''}</b>${a.interest ? ' · ' + TEMP_TXT[a.interest] : ''}${a.objections?.length ? '<br>E\'tiroz: ' + a.objections.map(esc).join(', ') : ''}${a.questions ? '<br>Savol: ' + esc(a.questions) : ''}${a.body ? '<br>' + esc(a.body) : ''}`; }
    else if (a.kind === 'stage') ic = '➡️'; else if (a.kind === 'assign') ic = '👤'; else if (a.kind === 'payment') ic = '💰'; else if (a.kind === 'deal') ic = '🤝'; else if (a.kind === 'system') ic = '⚙️';
    return `<li><div class="ic">${ic}</div><div class="grow"><div>${txt || '—'}</div><div class="meta">${fmtDT(a.created_at)}${a.created_by ? ' · ' + esc(memberName(a.created_by)) : ''}</div></div></li>`;
  }).join('');
  const dealHtml = deals.map(dl => {
    const [stt, cls] = STATUS_TXT[dl.status] || [dl.status, ''];
    const dp = pays.filter(p => p.deal_id === dl.id);
    const rate = dl.amount > 0 ? Math.min(100, Math.max(0, 100 * dl.paid / dl.amount)) : 0;
    return `<div class="deal"><div class="spread"><div><b>${esc(dl.title || productById(dl.product_id)?.name || 'Bitim')}</b>${dl.qty > 1 ? ` × ${dl.qty}` : ''} <span class="chip ${cls}">${stt}</span></div>
      <div class="num"><b>${money(dl.paid)}</b> / ${money(dl.amount)}</div></div>
      <div class="bar-bg"><i style="width:${rate}%"></i></div>
      ${dp.length ? `<div class="tiny muted" style="margin-top:6px">${dp.map(p => `${fmtD(p.paid_at)} · ${money(p.amount)} · ${esc(p.method)}${p.note ? ' · ' + esc(p.note) : ''}`).join('<br>')}</div>` : ''}
      ${dl.note ? `<div class="tiny muted">${esc(dl.note)}</div>` : ''}
      ${dl.status !== 'cancelled' ? `<div class="row" style="margin-top:8px"><button class="btn sm primary" data-act="pay" data-id="${dl.id}">+ To'lov</button>
        ${isManager() ? `<button class="btn sm ghost danger" data-act="dealcancel" data-id="${dl.id}">Bekor qilish</button>` : ''}</div>` : ''}</div>`;
  }).join('');
  const notes = acts.filter(a => ['note', 'call'].includes(a.kind) && (a.body || a.questions)).slice(0, 3);
  return `<div class="dh"><div class="spread"><div class="grow">
      <h2>${esc(l.name || 'Ismsiz')} ${tempChip(l.temperature)} ${l.score ? `<span class="chip">${l.score} ball</span>` : ''}</h2>
      <div class="row" style="margin-top:4px"><a class="phone-big" href="tel:+${digits(l.phone_norm || l.phone)}">📞 ${esc(l.phone)}</a>${tg ? `<a class="btn sm" href="${tg}" target="_blank" rel="noopener">Telegram</a>` : ''}</div></div>
      <button class="btn ghost" data-act="close" aria-label="Yopish">✕</button></div></div>
    <div class="db stack">
      <div class="card"><div class="grid2">
        ${field('Bosqich', `<select data-lf="stage_id">${S.stages.map(s => opt(s.id, s.emoji + ' ' + s.name, l.stage_id)).join('')}</select>`)}
        ${field("Mas'ul", `<select data-lf="assigned_to"><option value="">— biriktirilmagan —</option>${staff(l.assigned_to).map(m => opt(m.user_id, m.display_name, l.assigned_to)).join('')}</select>`)}
        ${field('Mahsulot', `<select data-lf="product_id"><option value="">—</option>${S.products.map(p => opt(p.id, p.name, l.product_id)).join('')}</select>`)}
        ${field('Harorat', `<select data-lf="temperature"><option value="">—</option>${TEMPS.map(([k, t]) => opt(k, t, l.temperature)).join('')}</select>`)}
        ${field('Ism', `<input data-lf="name" value="${esc(l.name)}">`)}
        ${field('Shahar', `<input data-lf="city" value="${esc(l.city || '')}">`)}
        ${field('Kasb', `<input data-lf="profession" value="${esc(l.profession || '')}">`)}
        ${field('Telefon', `<input data-lf="phone" value="${esc(l.phone)}">`)}
      </div>${st?.kind === 'lost' ? `<div style="margin-top:10px">${field('Rad sababi', `<select data-lf="lost_reason_id"><option value="">—</option>${S.reasons.map(r => opt(r.id, r.name, l.lost_reason_id)).join('')}</select>`)}</div>` : ''}
      ${!l.assigned_to ? `<button class="btn primary" style="margin-top:10px;width:100%" data-act="take" data-id="${l.id}">✋ Men oldim</button>` : ''}</div>

      <div class="card" id="callForm" data-id="${l.id}"><h3>📞 Qo'ng'iroq natijasi</h3>
        <div class="chips" style="margin-top:10px" data-group="result">${RESULTS.map(([k, t]) => `<button class="pick" data-act="pick" data-v="${k}">${t}</button>`).join('')}</div>
        <div class="muted small" style="margin:12px 0 6px">Qiziqish</div>
        <div class="chips" data-group="interest">${TEMPS.map(([k, t]) => `<button class="pick" data-act="pick" data-v="${k}">${t}</button>`).join('')}</div>
        <div class="muted small" style="margin:12px 0 6px">E'tirozlar</div>
        <div class="chips" data-group="obj" data-multi="1">${objections.map(o => `<button class="pick" data-act="pick" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>
        <div class="grid2" style="margin-top:12px">${field('Mijoz savollari', '<textarea id="cfQ" rows="2"></textarea>')}${field('Izoh', '<textarea id="cfN" rows="2"></textarea>')}</div>
        <div class="muted small" style="margin:12px 0 6px">Keyingi qo'ng'iroq</div>
        <div class="chips" data-group="fu">${[['1h', '1 soatdan keyin'], ['18', 'Bugun 18:00'], ['tom10', 'Ertaga 10:00'], ['3d', '3 kundan keyin'], ['custom', 'Boshqa vaqt']].map(([k, t]) => `<button class="pick" data-act="pick" data-v="${k}">${t}</button>`).join('')}</div>
        <input type="datetime-local" id="cfDue" class="hide" style="margin-top:8px">
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="savecall" data-id="${l.id}">Saqlash</button><button class="btn" data-act="savenote" data-id="${l.id}">Faqat izoh</button></div>
        ${notes.length ? `<div class="muted small" style="margin:14px 0 0">Saqlangan izohlar</div><ul class="tl">${notes.map(a => `<li><div class="ic">📝</div><div class="grow"><div style="white-space:pre-wrap">${esc([a.body, a.questions && 'Savol: ' + a.questions].filter(Boolean).join('\n'))}</div><div class="meta">${fmtDT(a.created_at)}${a.created_by ? ' · ' + esc(memberName(a.created_by)) : ''}</div></div></li>`).join('')}</ul>` : ''}
      </div>

      <div class="card"><div class="spread"><h3>⏰ Eslatmalar</h3><button class="btn sm" data-act="addfu" data-id="${l.id}">+ Eslatma</button></div>
        ${openFus.length ? `<ul class="tl" style="margin-top:8px">${openFus.map(f => `<li><div class="ic">${new Date(f.due_at) < new Date() ? '🔴' : '🕒'}</div><div class="grow"><div><b>${fmtDT(f.due_at)}</b> ${esc(f.note)}</div><div class="meta">${esc(memberName(f.assigned_to))}</div></div><button class="btn sm" data-act="fudone" data-id="${f.id}">✓ Bajarildi</button></li>`).join('')}</ul>` : '<div class="muted small" style="margin-top:6px">Ochiq eslatma yo\'q</div>'}</div>

      <div class="card"><div class="spread"><h3>🤝 Bitim va to'lovlar</h3><button class="btn sm primary" data-act="newdeal" data-id="${l.id}">+ Bitim</button></div>
        <div style="margin-top:10px">${dealHtml || '<div class="muted small">Hali bitim yo\'q. Mijoz rozi bo\'lsa — "+ Bitim".</div>'}</div></div>

      <div class="card"><h3>📋 Forma javoblari</h3><dl class="kv" style="margin-top:10px">
        ${labeled.map(a => `<dt>${esc(a.label)}</dt><dd>${esc(ans[a.key])}</dd>`).join('')}
        ${otherAns.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</dd>`).join('')}
        <dt>Kelgan</dt><dd>${fmtDT(l.submitted_at)}${l.repeat_count ? ` · 🔁 ${l.repeat_count} marta qayta yozgan` : ''}</dd>
        <dt>Manba</dt><dd>${esc([l.source, l.platform].filter(Boolean).join(' · '))}</dd>
        ${l.campaign ? `<dt>Kampaniya</dt><dd>${esc(l.campaign)}</dd>` : ''}${l.adset ? `<dt>Auditoriya</dt><dd>${esc(l.adset)}</dd>` : ''}
        ${l.ad ? `<dt>Reklama</dt><dd>${esc(l.ad)}</dd>` : ''}${l.form_name ? `<dt>Forma</dt><dd>${esc(l.form_name)}</dd>` : ''}
        <dt>Urinishlar</dt><dd>${l.call_attempts} ta qo'ng'iroq${l.last_contact_at ? ' · oxirgi ' + fmtDT(l.last_contact_at) : ''}</dd>
      </dl></div>

      <div class="card"><h3>🕓 Tarix</h3><ul class="tl" style="margin-top:6px">${tl || '<li class="muted">Bo\'sh</li>'}</ul></div>
      ${isOwner() ? `<button class="btn ghost danger" data-act="dellead" data-id="${l.id}">🗑 Lidni o'chirish</button>` : ''}
    </div>`;
}
function quickDue(v) {
  const n = new Date(); const t = tk(n);
  if (v === '1h') return new Date(n.getTime() + 3600e3);
  if (v === '18') { const x = fromTk(t.y, t.m, t.d, 18); return x > n ? x : fromTk(t.y, t.m, t.d + 1, 10); }
  if (v === 'tom10') return fromTk(t.y, t.m, t.d + 1, 10);
  if (v === '3d') return fromTk(t.y, t.m, t.d + 3, 10);
  return null;
}
async function saveLeadField(el) {
  const k = el.dataset.lf; const l = leadById(S.openLead); if (!l) return;
  let v = el.value.trim();
  if (['assigned_to', 'product_id', 'lost_reason_id', 'temperature'].includes(k)) v = v || null;
  if (k === 'stage_id') { const ok = await moveStage(l.id, v); if (!ok) el.value = l.stage_id; return; }
  if ((l[k] ?? null) === v) return;
  const row = await q(sb.from('leads').update({ [k]: v }).eq('id', l.id).select().single(), 'Saqlandi');
  Object.assign(l, row); if (['assigned_to', 'temperature'].includes(k)) openLead(l.id, true);
}
async function saveCall(leadId, noteOnly) {
  const form = $('#callForm'); const l = leadById(leadId);
  const pick = g => $$(`[data-group="${g}"] .pick.on`, form).map(b => b.dataset.v);
  const result = pick('result')[0]; const interest = pick('interest')[0] || null; const obj = pick('obj');
  const qs = $('#cfQ').value.trim(); const note = $('#cfN').value.trim(); const fu = pick('fu')[0];
  if (!noteOnly && !result) return toast(note || qs ? "Hali saqlanmadi: qo'ng'iroq natijasini tanlang yoki «Faqat izoh»ni bosing" : "Qo'ng'iroq natijasini tanlang", true);
  if (noteOnly && !note && !qs) return toast('Izoh yozing', true);
  let due = null;
  if (fu === 'custom') { const v = $('#cfDue').value; if (!v) return toast('Vaqtni kiriting', true); due = fromLocalInput(v); }
  else if (fu) due = quickDue(fu);
  $$('button', form).forEach(b => { b.disabled = true; });
  try {
    await q(sb.from('lead_activities').insert(noteOnly
      ? { workspace_id: S.wsId, lead_id: leadId, kind: 'note', body: [note, qs && 'Savol: ' + qs].filter(Boolean).join('\n'), created_by: me() }
      : { workspace_id: S.wsId, lead_id: leadId, kind: 'call', call_result: result, interest, objections: obj, questions: qs || null, body: note || null, created_by: me() }));
    if (due) await q(sb.from('followups').insert({ workspace_id: S.wsId, lead_id: leadId, due_at: due.toISOString(),
      note: result === 'answered' ? (qs || note || "Qayta qo'ng'iroq").slice(0, 120) : "Qayta qo'ng'iroq", assigned_to: l?.assigned_to || me() }));
    clearDraft(leadId);
    toast(due ? `Saqlandi · eslatma ${fmtDT(due)}` : 'Saqlandi');
    await openLead(leadId, true); rerenderMain();
  } catch { $$('button', form).forEach(b => { b.disabled = false; }); }
}
async function addFollowup(leadId) {
  const l = leadById(leadId);
  const def = toLocalInput(quickDue('tom10'));
  const v = await modal('Yangi eslatma', field('Qachon', `<input type="datetime-local" name="due" required value="${def}">`)
    + field('Nima qilish kerak', `<input name="note" value="Qayta qo'ng'iroq" required>`)
    + field("Kimga", `<select name="who">${staff().map(m => opt(m.user_id, m.display_name, l?.assigned_to || me())).join('')}</select>`));
  if (!v) return;
  await q(sb.from('followups').insert({ workspace_id: S.wsId, lead_id: leadId, due_at: fromLocalInput(v.due).toISOString(), note: v.note, assigned_to: v.who || me() }), 'Eslatma qo\'shildi');
  await openLead(leadId, true); rerenderMain();
}
async function doneFollowup(id) {
  await q(sb.from('followups').update({ done: true }).eq('id', id), 'Bajarildi ✓');
  S.fus = S.fus.filter(f => f.id !== id);
  const l = await q(sb.from('leads').select('*').eq('id', S.fus.find(f => f.id === id)?.lead_id || S.openLead || '00000000-0000-0000-0000-000000000000').maybeSingle()).catch(() => null);
  if (l) { const i = S.leads.findIndex(x => x.id === l.id); if (i >= 0) S.leads[i] = l; }
  if (S.openLead) await openLead(S.openLead, true);
  await loadData(); rerenderMain();
}
async function takeLead(id) {
  const row = await q(sb.from('leads').update({ assigned_to: me() }).eq('id', id).select().single(), "Lid sizga biriktirildi — qo'ng'iroq qiling");
  const l = leadById(id); if (l) Object.assign(l, row);
  if (S.openLead === id) await openLead(id, true); else location.hash = 'lead=' + id;
  rerenderMain();
}
async function newLead() {
  const v = await modal('Yangi lid', field('Ism', '<input name="name" required>') + field('Telefon', '<input name="phone" required placeholder="+998 90 123 45 67">')
    + `<div class="grid2">${field('Shahar', '<input name="city">')}${field('Manba', `<select name="source">${(settings().sources ? settings().sources.map(t => [t, t]) : [['manual', 'Qo\'lda'], ['instagram', 'Instagram (direct)'], ['telegram', 'Telegram'], ['tanish', 'Tanish-bilish'], ['qongiroq', 'Kiruvchi qo\'ng\'iroq']]).map(([k, t]) => opt(k, t, settings().sources ? settings().sources[0] : 'manual')).join('')}</select>`)}</div>`
    + field('Izoh', '<textarea name="note" rows="2"></textarea>'), { ok: "Qo'shish" });
  if (!v) return;
  const row = await q(sb.from('leads').insert({ workspace_id: S.wsId, name: v.name.trim(), phone: v.phone.trim(), city: v.city || null, source: v.source, assigned_to: me() }).select().single(), 'Lid qo\'shildi');
  if (v.note) await q(sb.from('lead_activities').insert({ workspace_id: S.wsId, lead_id: row.id, kind: 'note', body: v.note, created_by: me() }));
  S.leads.unshift(row); location.hash = 'lead=' + row.id;
}
async function newDeal(leadId) {
  const l = leadById(leadId); const prods = S.products.filter(p => p.active);
  const p0 = productById(l?.product_id) || prods[0];
  const v = await modal('Yangi bitim', field('Mahsulot', `<select name="product" id="dProd">${prods.map(p => opt(p.id, `${p.name} — ${money(p.price)}`, p0?.id)).join('')}<option value="">Boshqa (qo'lda)</option></select>`)
    + `<div class="grid2">${field('Soni (kishi)', '<input name="qty" id="dQty" type="number" min="1" value="1" required>')}${field(`Umumiy summa (${S.ws.currency})`, `<input name="amount" id="dAmt" type="number" min="0" step="0.01" required value="${p0 ? p0.price : ''}">`)}</div>`
    + field('Izoh', '<input name="note" placeholder="masalan: chegirma 100$, 2 kishi">'),
    { ok: 'Bitim ochish', onOk: async vals => {
      const p = productById(vals.product); const qty = Math.max(1, parseInt(vals.qty) || 1);
      const row = await q(sb.from('deals').insert({ workspace_id: S.wsId, lead_id: leadId, product_id: p?.id || null, title: p?.name || 'Bitim', qty,
        amount: Number(vals.amount), cost: p && p.cost !== null ? Number(p.cost) * qty : null, note: vals.note || null }).select().single(), "Bitim ochildi — endi to'lovni kiriting");
      return row;
    } });
  if (!v) return;
  await openLead(leadId, true); await loadData(); rerenderMain();
}
// Bitim modali: mahsulot/son o'zgarsa summani qayta hisoblash
document.addEventListener('input', e => {
  if (e.target.id === 'dProd' || e.target.id === 'dQty') {
    const p = productById($('#dProd')?.value); const qty = Math.max(1, parseInt($('#dQty')?.value) || 1);
    if (p && $('#dAmt')) $('#dAmt').value = Number(p.price) * qty;
  }
});
async function addPayment(dealId) {
  const d = S.deals.find(x => x.id === dealId); const rest = d ? Math.max(0, d.amount - d.paid) : '';
  const v = await modal("To'lov qabul qilish", `<div class="grid2">${field(`Summa (${S.ws.currency})`, `<input name="amount" type="number" step="0.01" min="0.01" required value="${rest}">`)}${field('Sana', `<input name="date" type="date" required value="${today()}">`)}</div>`
    + field('Usul', `<select name="method">${METHODS.map(([k, t]) => opt(k, t, 'naqd')).join('')}</select>`) + field('Izoh', '<input name="note">')
    + `<label class="row small"><input type="checkbox" name="refund" style="width:auto;min-height:0"> Bu qaytarilgan pul (refund)</label>`, { ok: 'Kiritish' });
  if (!v) return;
  const amt = Math.abs(Number(v.amount)) * (v.refund ? -1 : 1);
  await q(sb.from('payments').insert({ workspace_id: S.wsId, deal_id: dealId, amount: amt, paid_at: v.date, method: v.method, note: v.note || null }), v.refund ? 'Qaytarish kiritildi' : "To'lov kiritildi 💰");
  await openLead(d?.lead_id || S.openLead, true); await loadData(); rerenderMain();
}
async function cancelDeal(id) {
  if (!await confirmBox('Bitimni bekor qilish', "Bitim bekor qilinadi (to'lovlar tarixda qoladi). Davom etamizmi?", 'Bekor qilish')) return;
  await q(sb.from('deals').update({ status: 'cancelled', closed_at: new Date().toISOString() }).eq('id', id), 'Bitim bekor qilindi');
  await openLead(S.openLead, true); await loadData(); rerenderMain();
}
async function deleteLead(id) {
  if (!await confirmBox("Lidni o'chirish", "Lid, uning tarixi, bitim va to'lovlari butunlay o'chadi. Qaytarib bo'lmaydi.", "O'chirish")) return;
  await q(sb.from('leads').delete().eq('id', id), "Lid o'chirildi");
  S.leads = S.leads.filter(l => l.id !== id); closeDrawer(); rerenderMain();
}

// ---------------- Sotuvlar ----------------
function viewSales() {
  const f = S.salesFilter;
  const list = S.deals.filter(d => f === 'all' ? d.status !== 'cancelled' : f === 'debt' ? ['reserved', 'partial'].includes(d.status) : d.status === f);
  const sum = k => list.reduce((a, d) => a + Number(d[k] || 0), 0);
  const rows = list.map(d => { const l = leadById(d.lead_id); const [stt, cls] = STATUS_TXT[d.status];
    return `<tr class="click" data-act="lead" data-id="${d.lead_id}"><td>${fmtD(isoDay(d.created_at))}</td><td><b>${esc(l?.name || '—')}</b><div class="tiny muted">${esc(l?.phone || '')}</div></td>
      <td>${esc(d.title)}${d.qty > 1 ? ' × ' + d.qty : ''}</td><td class="r num">${money(d.amount)}</td><td class="r num">${money(d.paid)}</td>
      <td class="r num" style="${d.amount - d.paid > 0 && d.status !== 'cancelled' ? 'color:var(--bad)' : ''}">${money(d.status === 'cancelled' ? 0 : d.amount - d.paid)}</td>
      <td><span class="chip ${cls}">${stt}</span></td><td>${esc(memberName(d.created_by))}</td></tr>`; }).join('');
  const fb = (k, t) => `<button class="btn sm ${f === k ? 'on' : ''}" data-act="sfilter" data-v="${k}">${t}</button>`;
  return `<div class="spread" style="margin-bottom:12px"><h2>Sotuvlar</h2><div class="row">${fb('all', 'Hammasi')}${fb('debt', 'Qarzdorlar')}${fb('paid', "To'langan")}${fb('cancelled', 'Bekor')}<button class="btn sm" data-act="exportDeals">⬇ Excel</button></div></div>
    <div class="kpis" style="margin-bottom:12px">${kpi('Bitimlar', list.length)}${kpi('Kelishilgan summa', money(sum('amount')))}${kpi("To'langan", money(sum('paid')), '', 'good')}${kpi('Qoldiq (qarz)', money(f === 'cancelled' ? 0 : sum('amount') - sum('paid')), '', 'bad')}</div>
    <div class="tbl-wrap"><table><thead><tr><th>Sana</th><th>Mijoz</th><th>Mahsulot</th><th class="r">Summa</th><th class="r">To'langan</th><th class="r">Qoldiq</th><th>Holat</th><th>Sotgan</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="8" class="empty">Bitim yo\'q</td></tr>'}</tbody></table></div>`;
}

// ---------------- Hisobot ----------------
function presetRange(p) {
  const t = today(); const [y, m] = t.split('-').map(Number);
  if (p === 'today') return [t, t];
  if (p === '7') return [addDays(t, -6), t];
  if (p === '30') return [addDays(t, -29), t];
  if (p === 'month') return [`${y}-${p2(m)}-01`, t];
  if (p === 'prev') { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; const last = new Date(Date.UTC(py, pm, 0)).getUTCDate(); return [`${py}-${p2(pm)}-01`, `${py}-${p2(pm)}-${p2(last)}`]; }
  if (p === 'contract' && S.ws.contract_start) return [S.ws.contract_start, S.ws.contract_end && S.ws.contract_end < t ? S.ws.contract_end : t];
  return null;
}
async function renderReport(range) {
  S.reportRange = range || S.reportRange || presetRange('month');
  const [from, to] = S.reportRange;
  const main = $('#main'); if (!main) return;
  let r;
  try { r = await q(sb.rpc('report', { p_ws: S.wsId, p_from: from, p_to: to })); } catch { main.innerHTML = '<div class="empty">Hisobotni yuklab bo\'lmadi</div>'; return; }
  S.report = r;
  if (route().view !== 'report') return;
  const cur = r.currency;
  const m = v => money(v, cur);
  const hb = (items, key = 'cnt', label = x => x.name) => { const max = Math.max(1, ...items.map(x => Number(x[key]))); return items.length
    ? `<div class="hbars">${items.map(x => `<div class="hbar"><div class="lbl" title="${esc(label(x))}">${esc(label(x))}</div><div class="track"><i style="width:${100 * x[key] / max}%"></i></div><div class="n">${x[key]}</div></div>`).join('')}</div>` : '<div class="muted small">Ma\'lumot yo\'q</div>'; };
  const pb = (k, t) => `<button class="btn sm" data-act="rpreset" data-v="${k}">${t}</button>`;
  const temp = r.by_temp || {};
  const funnel = [['Lidlar', r.leads], ['Gaplashildi', r.contacted], ['Bron / bitim', r.reserved], ['Avans to\'lagan', r.deposit], ["To'liq to'lagan", r.won]];
  const fmax = Math.max(1, r.leads);
  main.innerHTML = `<div class="spread" style="margin-bottom:12px"><h2>Hisobot</h2>
      <div class="row">${pb('today', 'Bugun')}${pb('7', '7 kun')}${pb('30', '30 kun')}${pb('month', 'Shu oy')}${pb('prev', "O'tgan oy")}${S.ws.contract_start ? pb('contract', 'Shartnoma davri') : ''}
        <input type="date" id="rFrom" value="${from}" style="width:auto"><input type="date" id="rTo" value="${to}" style="width:auto"><button class="btn sm" data-act="rcustom">Ko'rsatish</button>
        <button class="btn sm" data-act="exportReport">⬇ Excel</button></div></div>
    <p class="muted small" style="margin:-4px 0 12px">${fmtD(from)} — ${fmtD(to)} · lidlar kelgan sana bo'yicha, kassa to'lov sanasi bo'yicha</p>
    <div class="kpis">
      ${kpi('Lidlar', r.leads, r.auto_lost ? `${r.auto_lost} tasi avtomatik rad` : '')}
      ${r.can_manage ? kpi('Reklama xarajati', m(r.ad_spend), r.ad_spend ? '' : 'Sozlamalarda kiriting') : ''}
      ${r.can_manage ? kpi('Lid narxi (CPL)', m(r.cpl)) : ''}
      ${kpi('Bitimlar', r.deals, `konversiya ${pct(r.conversion)}`, 'accent')}
      ${r.can_manage ? kpi('Mijoz narxi (CAC)', m(r.cac)) : ''}
      ${kpi('Sotuv summasi', m(r.revenue), `o'rtacha chek ${m(r.avg_check)}`)}
      ${kpi('Kassaga tushgan', m(r.cash), '', 'good')}
      ${kpi('Qarz (ochiq bitimlar)', m(r.receivable), '', r.receivable > 0 ? 'bad' : '')}
      ${r.can_manage ? kpi('Sof foyda', r.cost_known ? m(r.profit) : '—', r.cost_known ? 'sotuv − tannarx − reklama' : 'tannarx kiritilmagan', r.cost_known && r.profit < 0 ? 'bad' : 'good') : ''}
      ${r.can_manage ? kpi('ROMI', pct(r.romi), r.cost_known ? '' : 'tannarxsiz hisoblangan') : ''}
      ${kpi("1-qo'ng'iroqqacha", r.ttfc_median_min === null ? '—' : r.ttfc_median_min + ' daq', r.ttfc_avg_min !== null ? `o'rtacha ${r.ttfc_avg_min} daq` : '')}
    </div>
    ${r.can_manage && !r.cost_known ? '<div class="note" style="margin-top:12px">Sof foydani ko\'rish uchun Sozlamalar → Mahsulotlar bo\'limida tannarxni (bir kishiga ketadigan xarajat) kiriting.</div>' : ''}
    <div class="two" style="margin-top:12px">
      <div class="card"><h3>Voronka</h3><div class="hbars" style="margin-top:12px">${funnel.map(([n, v], i) => `<div class="hbar"><div class="lbl">${n}</div><div class="track"><i style="width:${100 * v / fmax}%;opacity:${1 - i * .12}"></i></div><div class="n">${v}${i && r.leads ? ` <span class="tiny muted">${Math.round(100 * v / r.leads)}%</span>` : ''}</div></div>`).join('')}</div></div>
      <div class="card"><h3>Bosqichlar (hozirgi holat)</h3><div style="margin-top:12px">${hb(r.by_stage, 'cnt', x => x.emoji + ' ' + x.name)}</div></div>
      <div class="card"><h3>Lid sifati (harorat)</h3><div style="margin-top:12px">${hb([['🔥 Issiq', temp.hot], ["🙂 O'rtacha", temp.warm], ['❄️ Sovuq', temp.cold], ['Baholanmagan', temp.none]].map(([name, cnt]) => ({ name, cnt: cnt || 0 })))}</div></div>
      <div class="card"><h3>E'tirozlar</h3><div style="margin-top:12px">${hb(r.objections)}</div></div>
      <div class="card"><h3>Rad etish sabablari</h3><div style="margin-top:12px">${hb(r.lost_reasons)}</div></div>
      <div class="card chart"><h3>Kunlar bo'yicha</h3>${dailyChart(r.daily, cur)}</div>
    </div>
    <div class="section-title">Reklama / manba bo'yicha</div>
    <div class="tbl-wrap"><table><thead><tr><th>Manba</th><th class="r">Lidlar</th><th class="r">Bitim</th><th class="r">Konversiya</th><th class="r">Sotuv</th></tr></thead><tbody>
      ${r.by_source.map(s => `<tr><td>${esc(s.name)}</td><td class="r">${s.leads}</td><td class="r">${s.deals}</td><td class="r">${s.leads ? Math.round(100 * s.deals / s.leads) : 0}%</td><td class="r num">${m(s.revenue)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">—</td></tr>'}</tbody></table></div>
    <div class="section-title">Xodimlar</div>
    <div class="tbl-wrap"><table><thead><tr><th>Xodim</th><th class="r">Biriktirilgan lid</th><th class="r">Qo'ng'iroq</th><th class="r">Ko'tarilgan</th><th class="r">Bitim</th><th class="r">Sotuv</th></tr></thead><tbody>
      ${r.by_operator.map(o => `<tr><td>${esc(o.name)}</td><td class="r">${o.leads}</td><td class="r">${o.calls}</td><td class="r">${o.answered}${o.calls ? ` <span class="tiny muted">${Math.round(100 * o.answered / o.calls)}%</span>` : ''}</td><td class="r">${o.deals}</td><td class="r num">${m(o.revenue)}</td></tr>`).join('')}</tbody></table></div>`;
}
function dailyChart(days, cur) {
  if (!days.length) return '<div class="muted small">—</div>';
  const W = 600, H = 170, pad = 22, n = days.length, bw = (W - pad * 2) / n;
  const maxL = Math.max(1, ...days.map(d => d.leads)); const maxC = Math.max(1, ...days.map(d => Number(d.cash)));
  const bars = days.map((d, i) => { const h = (H - 40) * d.leads / maxL; const x = pad + i * bw;
    return `<rect x="${x + bw * .15}" y="${H - 20 - h}" width="${Math.max(1, bw * .7)}" height="${h}" rx="2" fill="var(--accent)" opacity=".85"><title>${fmtD(d.day)}: ${d.leads} lid, ${money(d.cash, cur)}</title></rect>`; }).join('');
  const pts = days.map((d, i) => `${pad + i * bw + bw / 2},${H - 20 - (H - 40) * Number(d.cash) / maxC}`).join(' ');
  const step = Math.ceil(n / 8);
  const labels = days.map((d, i) => i % step === 0 ? `<text x="${pad + i * bw + bw / 2}" y="${H - 5}" font-size="10" text-anchor="middle" fill="#6b7280">${fmtD(d.day).slice(0, 5)}</text>` : '').join('');
  return `<div class="legend" style="margin:8px 0"><span><i style="background:var(--accent)"></i>Lidlar (max ${maxL})</span><span><i style="background:var(--ok)"></i>Kassa (max ${money(maxC, cur)})</span></div>
    <svg viewBox="0 0 ${W} ${H}">${bars}${days.some(d => Number(d.cash)) ? `<polyline points="${pts}" fill="none" stroke="var(--ok)" stroke-width="2"/>` : ''}${labels}</svg>`;
}

// ---------------- Excel ----------------
async function xlsx() { return import(XLSX_URL); }
async function exportSheets(name, sheets) {
  const X = await xlsx(); const wb = X.utils.book_new();
  for (const [title, rows] of sheets) X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{ '': "Ma'lumot yo'q" }]), title.slice(0, 31));
  X.writeFile(wb, `${name}-${today()}.xlsx`);
}
function exportLeads() {
  const labels = settings().answer_labels || [];
  const rows = filteredLeads().map(l => {
    const r = { 'Kelgan': fmtDT(l.submitted_at), 'Ism': l.name, 'Telefon': l.phone, 'Shahar': l.city || '', 'Kasb': l.profession || '',
      'Bosqich': stageById(l.stage_id)?.name || '', 'Harorat': l.temperature ? TEMP_TXT[l.temperature] : '', 'Ball': l.score,
      "Mas'ul": l.assigned_to ? memberName(l.assigned_to) : '', "Qo'ng'iroqlar": l.call_attempts, 'Oxirgi aloqa': l.last_contact_at ? fmtDT(l.last_contact_at) : '',
      'Keyingi qadam': l.next_action_at ? fmtDT(l.next_action_at) : '', 'Rad sababi': S.reasons.find(x => x.id === l.lost_reason_id)?.name || '',
      'Manba': l.source, 'Kampaniya': l.campaign || '', 'Auditoriya': l.adset || '', 'Reklama': l.ad || '', 'Forma': l.form_name || '' };
    for (const a of labels) r[a.label.replace(/^\W+\s*/, '')] = l.answers?.[a.key] ?? '';
    return r;
  });
  exportSheets('lidlar', [['Lidlar', rows]]);
}
function exportDeals() {
  exportSheets('sotuvlar', [['Bitimlar', S.deals.map(d => ({ 'Sana': fmtD(isoDay(d.created_at)), 'Mijoz': leadById(d.lead_id)?.name || '', 'Telefon': leadById(d.lead_id)?.phone || '',
    'Mahsulot': d.title, 'Soni': d.qty, 'Summa': Number(d.amount), "To'langan": Number(d.paid), 'Qoldiq': d.status === 'cancelled' ? 0 : d.amount - d.paid,
    'Tannarx': d.cost === null ? '' : Number(d.cost), 'Holat': STATUS_TXT[d.status][0], 'Sotgan': memberName(d.created_by), 'Izoh': d.note || '' }))]]);
}
function exportReport() {
  const r = S.report; if (!r) return;
  const sum = [['Davr', `${fmtD(r.from)} — ${fmtD(r.to)}`], ['Lidlar', r.leads], ['Gaplashildi', r.contacted], ['Bitimlar', r.deals], ['Konversiya %', r.conversion],
    ['Sotuv summasi', r.revenue], ["O'rtacha chek", r.avg_check], ['Kassaga tushgan', r.cash], ['Qarz', r.receivable], ['Avtomatik rad', r.auto_lost],
    ["1-qo'ng'iroq median (daq)", r.ttfc_median_min]];
  if (r.can_manage) sum.push(['Reklama xarajati', r.ad_spend], ['CPL', r.cpl], ['CAC', r.cac], ['ROMI %', r.romi], ['Tannarx', r.cost], ['Sof foyda', r.profit]);
  exportSheets('hisobot', [
    ['Umumiy', sum.map(([k, v]) => ({ "Ko'rsatkich": k, 'Qiymat': v ?? '' }))],
    ['Manbalar', r.by_source.map(s => ({ Manba: s.name, Lidlar: s.leads, Bitim: s.deals, Sotuv: Number(s.revenue) }))],
    ['Xodimlar', r.by_operator.map(o => ({ Xodim: o.name, Lidlar: o.leads, "Qo'ng'iroq": o.calls, "Ko'tarilgan": o.answered, Bitim: o.deals, Sotuv: Number(o.revenue) }))],
    ["E'tirozlar", r.objections.map(o => ({ "E'tiroz": o.name, Soni: o.cnt }))],
    ['Rad sabablari', r.lost_reasons.map(o => ({ Sabab: o.name, Soni: o.cnt }))],
    ['Kunlar', r.daily.map(d => ({ Sana: fmtD(d.day), Lidlar: d.leads, Kassa: Number(d.cash) }))],
  ]);
}
async function importLeads(file) {
  const X = await xlsx();
  const wb = X.read(await file.arrayBuffer());
  const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
  if (!rows.length) return toast('Faylda qator topilmadi', true);
  if (!await confirmBox('Eski lidlarni import qilish', `${rows.length} ta qator topildi. Takroriy raqamlar o'tkazib yuboriladi, Telegramga xabar yuborilmaydi. Boshlaymizmi?`, 'Import')) return;
  const secret = await q(sb.rpc('get_intake_secret', { p_ws: S.wsId }));
  const stat = {}; const out = $('#importStat');
  for (let i = 0; i < rows.length; i++) {
    const lead = { ...rows[i], _import: true, _source: rows[i]._source || 'import' };
    const { data, error } = await sb.rpc('intake_lead', { p_secret: secret, p_lead: lead });
    const k = error ? 'xato' : data?.status || 'ok'; stat[k] = (stat[k] || 0) + 1;
    if (out && (i % 10 === 0 || i === rows.length - 1)) out.textContent = `${i + 1}/${rows.length} · ` + Object.entries(stat).map(([a, b]) => `${a}: ${b}`).join(', ');
  }
  toast('Import tugadi'); await loadData();
}

// ---------------- Sozlamalar ----------------
function viewSettings() {
  const meM = S.members.find(m => m.user_id === me());
  const lc = S.ctx.link_codes?.[S.wsId];
  const w = S.ws; const st = settings();
  const card = (title, body, sub = '') => `<div class="card"><h3>${title}</h3>${sub ? `<p class="muted small" style="margin:4px 0 0">${sub}</p>` : ''}<div style="margin-top:12px">${body}</div></div>`;
  let h = '<h2 style="margin-bottom:12px">Sozlamalar</h2><div class="two"><div class="stack">';
  h += card('👤 Mening profilim', meM ? `<form data-form="profile" class="stack">${field("Ko'rinadigan ism", `<input name="display_name" value="${esc(meM.display_name)}" required>`)}<button class="btn primary">Saqlash</button></form>` : '<p class="muted small">Siz bu jamoa a\'zosi emassiz (super admin).</p>');
  if (lc) h += card('🤖 Telegram bot', lc.linked
    ? `<p>✅ Telegram ulangan${meM?.tg_username ? ' (@' + esc(meM.tg_username) + ')' : ''}. Guruhdagi "Men oldim" tugmasi siz nomingizdan ishlaydi.</p>`
    : `<p class="small">Guruhdagi "Men oldim" va "Bajarildi" tugmalari ishlashi uchun Telegram akkauntingizni ulang:</p>
       ${CFG.BOT_USERNAME && !CFG.BOT_USERNAME.startsWith('YOUR') ? `<a class="btn primary" target="_blank" rel="noopener" href="https://t.me/${esc(CFG.BOT_USERNAME)}?start=${esc(lc.code)}">Telegramni ulash</a>` : ''}
       <p class="muted small">Yoki botga yozing: <span class="code">/start ${esc(lc.code)}</span></p>`);
  if (isOwner()) {
    h += card('💬 Telegram guruh', `<form data-form="tg" class="stack"><div class="grid2">${field('Guruh chat ID', `<input name="tg_chat_id" value="${esc(w.tg_chat_id ?? '')}" placeholder="-100…">`)}${field('Mavzu (topic) ID', `<input name="tg_thread_id" value="${esc(w.tg_thread_id ?? '')}" placeholder="ixtiyoriy">`)}</div>
      <div class="row"><button class="btn primary">Saqlash</button><button type="button" class="btn" data-act="tgtest">Sinov xabari</button></div></form>`,
      'Botni guruhga admin qilib qo\'shing va guruhda <b>/id</b> deb yozing — bot chat ID ni aytadi.');
    h += card('⚙️ Ish tartibi', `<form data-form="rules" class="stack"><div class="grid2">
      ${field('Shartnoma boshlanishi', `<input type="date" name="contract_start" value="${esc(w.contract_start || '')}">`)}${field('Shartnoma tugashi', `<input type="date" name="contract_end" value="${esc(w.contract_end || '')}">`)}
      ${field("Yangi lidga javob (daqiqa)", `<input type="number" min="1" name="sla_minutes" value="${esc(st.sla_minutes ?? 15)}">`)}${field("Eslatma kechikkanda ogohlantirish (daqiqa)", `<input type="number" min="1" name="overdue_minutes" value="${esc(st.overdue_minutes ?? 30)}">`)}
      ${field('Ish boshlanishi (soat)', `<input type="number" min="0" max="23" name="wh_start" value="${esc(st.work_hours?.start ?? 9)}">`)}${field('Ish tugashi (soat)', `<input type="number" min="1" max="24" name="wh_end" value="${esc(st.work_hours?.end ?? 21)}">`)}</div>
      ${field("E'tiroz variantlari (vergul bilan)", `<input name="objections" value="${esc((st.objections || DEFAULT_OBJECTIONS).join(', '))}">`)}
      <button class="btn primary">Saqlash</button></form>`, "Ish vaqtidan tashqari kelgan lid uchun SLA ogohlantirishi ertalab yuboriladi.");
  }
  if (isManager()) {
    h += card('🎁 Mahsulotlar', `${S.products.map(p => `<form data-form="product" data-id="${p.id}" class="deal"><div class="grid2">${field('Nomi', `<input name="name" value="${esc(p.name)}" required>`)}
        ${field(`Narxi (${w.currency})`, `<input name="price" type="number" step="0.01" min="0" value="${p.price}" required>`)}${field(`Tannarx — 1 kishiga (${w.currency})`, `<input name="cost" type="number" step="0.01" min="0" value="${p.cost ?? ''}" placeholder="kiritilmagan">`)}
        ${field('Faol', `<select name="active">${opt('true', 'Ha', String(p.active))}${opt('false', "Yo'q", String(p.active))}</select>`)}${field('Boshlanish', `<input type="date" name="start_date" value="${p.start_date || ''}">`)}${field('Tugash', `<input type="date" name="end_date" value="${p.end_date || ''}">`)}</div>
        <div class="row" style="margin-top:8px"><button class="btn sm primary">Saqlash</button></div></form>`).join('')}
      <button class="btn sm" data-act="addproduct" style="margin-top:8px">+ Mahsulot</button>`, 'Tannarx kiritilsa, hisobotda sof foyda chiqadi.');
    h += card('📣 Reklama xarajati', `<div id="adList" class="muted small">Yuklanmoqda…</div>
      <form data-form="ad" class="grid3" style="margin-top:10px;align-items:end">${field('Boshlanish', `<input type="date" name="period_start" required value="${presetRange('month')[0]}">`)}${field('Tugash', `<input type="date" name="period_end" required value="${today()}">`)}
        ${field(`Summa (${w.currency})`, '<input type="number" name="amount" step="0.01" min="0" required>')}${field('Kanal', '<input name="channel" value="Meta">')}${field('Izoh', '<input name="note">')}<button class="btn primary">+ Qo\'shish</button></form>`,
      'Ads Manager\'dagi sarfni davr bo\'yicha kiriting (masalan haftalik). CPL, CAC va ROMI shundan hisoblanadi.');
  }
  h += '</div><div class="stack">';
  if (isOwner()) {
    h += card('👥 Jamoa', `<div class="tbl-wrap" style="box-shadow:none"><table><thead><tr><th>Ism</th><th>Rol</th><th>TG</th><th>Faol</th></tr></thead><tbody>
      ${S.members.map(m => `<tr><td>${esc(m.display_name)}<div class="tiny muted">${esc(m.email || '')}</div></td>
        <td><select data-mem="role" data-id="${m.user_id}" style="min-width:110px">${['owner', 'manager', 'operator'].map(r => opt(r, ROLE_TXT[r], m.role)).join('')}</select></td>
        <td>${m.tg_user_id ? '✅' : '—'}</td><td><input type="checkbox" data-mem="active" data-id="${m.user_id}" ${m.active ? 'checked' : ''} style="width:auto;min-height:0"></td></tr>`).join('')}</tbody></table></div>
      <form data-form="member" class="stack" style="margin-top:12px">${field('Email', '<input type="email" name="email" required>')}<div class="grid2">${field('Ismi', '<input name="display" required>')}${field('Rol', `<select name="role">${opt('operator', 'Operator')}${opt('manager', 'Menejer')}${opt('owner', 'Egasi')}</select>`)}</div><button class="btn primary">+ Jamoaga qo'shish</button></form>`,
      "Avval xodim shu saytda \"Ro'yxatdan o'tish\" qilsin, keyin emailini shu yerga kiriting. Operator: lidlar va qo'ng'iroqlar. Menejer: + reklama xarajati va foyda. Egasi: hammasi.");
    h += card('❌ Rad etish sabablari', `${S.reasons.map(r => `<div class="spread" style="padding:4px 0"><span>${esc(r.name)}</span><button class="btn sm ghost danger" data-act="delreason" data-id="${r.id}">✕</button></div>`).join('')}
      <form data-form="reason" class="row" style="margin-top:8px"><input name="name" placeholder="Yangi sabab" required class="grow" style="width:auto"><button class="btn">+</button></form>`);
    h += card('🔌 Lid qabul qilish (Google Sheets)', `<div class="stack small"><div>URL:<div class="code">${esc(CFG.SUPABASE_URL)}/rest/v1/rpc/intake_lead</div></div>
      <div>Maxfiy kalit: <div class="code" id="secretBox">••••••••</div></div><button class="btn sm" data-act="showsecret">Kalitni ko'rsatish</button></div>`, 'Apps Script shu kalit bilan lidlarni yuboradi. Kalitni hech kimga bermang.');
    h += card('📥 Eski lidlarni import', `<input type="file" id="importFile" accept=".xlsx,.xls,.csv"><div id="importStat" class="muted small" style="margin-top:8px"></div>`,
      "Excel/CSV ustunlari: full_name (yoki ism), phone_number (yoki telefon), city, campaign_name, ad_name, created_time va forma savollari. Takrorlar o'tkazib yuboriladi.");
  }
  h += '</div></div>';
  return h;
}
async function fillSettingsAsync() {
  if (!isManager()) return;
  const list = await q(sb.from('ad_spend').select('*').eq('workspace_id', S.wsId).order('period_start', { ascending: false })).catch(() => []);
  const el = $('#adList'); if (!el) return;
  el.classList.remove('muted', 'small');
  el.innerHTML = list.length ? `<table><thead><tr><th>Davr</th><th>Kanal</th><th class="r">Summa</th><th></th></tr></thead><tbody>${list.map(a => `<tr><td>${fmtD(a.period_start)} — ${fmtD(a.period_end)}${a.note ? `<div class="tiny muted">${esc(a.note)}</div>` : ''}</td><td>${esc(a.channel)}</td><td class="r num">${money(a.amount)}</td><td><button class="btn sm ghost danger" data-act="delad" data-id="${a.id}">✕</button></td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="2">Jami</td><td class="r num">${money(list.reduce((s, a) => s + Number(a.amount), 0))}</td><td></td></tr></tfoot></table>` : '<span class="muted small">Hali kiritilmagan</span>';
}
async function submitForm(f) {
  const kind = f.dataset.form; const v = Object.fromEntries(new FormData(f).entries());
  if (kind === 'profile') {
    await q(sb.from('members').update({ display_name: v.display_name.trim() }).eq('workspace_id', S.wsId).eq('user_id', me()), 'Saqlandi');
  } else if (kind === 'tg') {
    await q(sb.from('workspaces').update({ tg_chat_id: v.tg_chat_id.trim() || null, tg_thread_id: v.tg_thread_id.trim() || null }).eq('id', S.wsId), 'Saqlandi');
  } else if (kind === 'rules') {
    const st = { ...settings(), sla_minutes: Number(v.sla_minutes), overdue_minutes: Number(v.overdue_minutes),
      work_hours: { start: Number(v.wh_start), end: Number(v.wh_end) }, objections: v.objections.split(',').map(s => s.trim()).filter(Boolean) };
    await q(sb.from('workspaces').update({ settings: st, contract_start: v.contract_start || null, contract_end: v.contract_end || null }).eq('id', S.wsId), 'Saqlandi');
  } else if (kind === 'product') {
    await q(sb.from('products').update({ name: v.name, price: Number(v.price), cost: num(v.cost), active: v.active === 'true', start_date: v.start_date || null, end_date: v.end_date || null }).eq('id', f.dataset.id), 'Saqlandi');
  } else if (kind === 'ad') {
    if (v.period_end < v.period_start) return toast("Tugash sanasi boshlanishdan oldin bo'lmasin", true);
    await q(sb.from('ad_spend').insert({ workspace_id: S.wsId, period_start: v.period_start, period_end: v.period_end, amount: Number(v.amount), channel: v.channel || 'Meta', note: v.note || null }), 'Qo\'shildi');
    f.reset(); return fillSettingsAsync();
  } else if (kind === 'member') {
    await q(sb.rpc('add_member', { p_ws: S.wsId, p_email: v.email.trim(), p_role: v.role, p_display: v.display.trim() }), "Jamoaga qo'shildi");
  } else if (kind === 'reason') {
    await q(sb.from('lost_reasons').insert({ workspace_id: S.wsId, name: v.name.trim(), sort: S.reasons.length + 1 }), "Qo'shildi");
  } else if (kind === 'createws') {
    const id = await q(sb.rpc('create_workspace', { p_name: v.name.trim(), p_slug: v.slug.trim(), p_currency: v.currency }), 'Biznes yaratildi');
    await loadContext(); S.wsId = id; S.role = 'super'; localStorage.setItem('crm_ws', id);
    await loadData(); location.hash = 'settings'; return render();
  }
  await loadData(); render();
}

// ---------------- Admin ----------------
function viewAdmin() {
  const list = S.ctx.workspaces || [];
  return `<h2 style="margin-bottom:12px">Admin — mijoz bizneslar</h2><div class="two"><div class="list">${list.map(w => `<div class="item" data-act="switchws" data-id="${w.id}"><div class="grow"><div class="t">${esc(w.name)}</div><div class="sub">${esc(w.slug)} · ${esc(w.currency)}</div></div>${w.id === S.wsId ? '<span class="chip ok">tanlangan</span>' : ''}</div>`).join('') || '<div class="empty">Hali biznes yo\'q</div>'}</div>
    <div class="card"><h3>+ Yangi mijoz biznes</h3><p class="muted small">Har bir mijoz alohida — ma'lumotlari boshqalarga ko'rinmaydi. Standart bosqichlar va rad sabablari avtomatik yaratiladi.</p>
      <form data-form="createws" class="stack" style="margin-top:12px">${field('Nomi', '<input name="name" required placeholder="Masalan: Medlayt">')}${field('Qisqa nom (lotin, bo\'shliqsiz)', '<input name="slug" required pattern="[a-z0-9-]+" placeholder="medlayt">')}
      ${field('Valyuta', `<select name="currency">${opt('USD', 'USD ($)', 'USD')}${opt('UZS', "UZS (so'm)")}</select>`)}<button class="btn primary">Yaratish</button></form>
      <p class="muted small" style="margin-top:10px">Keyin: Sozlamalar → Jamoa'dan biznes egasini qo'shing, Telegram guruh va Apps Script'ni ulang.</p></div></div>`;
}

// ---------------- Hodisalar ----------------
const ACT = {
  authmode: el => renderAuth(el.dataset.m),
  logout: async () => { await sb.auth.signOut(); },
  reload: () => location.reload(),
  lead: el => { location.hash = 'lead=' + el.dataset.id; },
  close: () => closeDrawer(),
  take: el => takeLead(el.dataset.id),
  fudone: el => doneFollowup(el.dataset.id),
  mine: () => { S.mine = !S.mine; render(); },
  newlead: () => newLead(),
  lview: el => { S.leadView = el.dataset.v; localStorage.setItem('crm_leadview', S.leadView); rerenderMain(); },
  exportLeads: () => exportLeads(),
  exportDeals: () => exportDeals(),
  exportReport: () => exportReport(),
  pick: el => {
    const g = el.closest('[data-group]');
    if (g.dataset.multi) el.classList.toggle('on');
    else { const was = el.classList.contains('on'); $$('.pick', g).forEach(b => b.classList.remove('on')); if (!was) el.classList.add('on'); }
    if (g.dataset.group === 'fu') $('#cfDue').classList.toggle('hide', !(el.dataset.v === 'custom' && el.classList.contains('on')));
    if (g.dataset.group === 'result' && el.classList.contains('on') && ['no_answer', 'busy'].includes(el.dataset.v)) {
      const fu = $('[data-group="fu"]'); if (!$('.pick.on', fu)) $('[data-v="1h"]', fu)?.classList.add('on');
    }
    saveDraft();
  },
  savecall: el => saveCall(el.dataset.id, false),
  savenote: el => saveCall(el.dataset.id, true),
  addfu: el => addFollowup(el.dataset.id),
  newdeal: el => newDeal(el.dataset.id),
  pay: el => addPayment(el.dataset.id),
  dealcancel: el => cancelDeal(el.dataset.id),
  dellead: el => deleteLead(el.dataset.id),
  sfilter: el => { S.salesFilter = el.dataset.v; rerenderMain(); },
  rpreset: el => { const r = presetRange(el.dataset.v); if (r) renderReport(r); },
  rcustom: () => { const a = $('#rFrom').value, b = $('#rTo').value; if (a && b && a <= b) renderReport([a, b]); else toast("Sanalarni to'g'ri tanlang", true); },
  tgtest: async () => { const r = await q(sb.rpc('tg_test', { p_ws: S.wsId })); toast(r?.ok ? 'Sinov xabari yuborildi — guruhni tekshiring' : 'Yuborilmadi: chat ID va bot tokenini tekshiring', !r?.ok); },
  showsecret: async () => { $('#secretBox').textContent = await q(sb.rpc('get_intake_secret', { p_ws: S.wsId })); },
  addproduct: async () => {
    const v = await modal('Yangi mahsulot', field('Nomi', '<input name="name" required>') + `<div class="grid2">${field(`Narxi (${S.ws.currency})`, '<input name="price" type="number" step="0.01" min="0" required>')}${field('Tannarx (1 kishiga)', '<input name="cost" type="number" step="0.01" min="0">')}</div>`);
    if (!v) return;
    await q(sb.from('products').insert({ workspace_id: S.wsId, name: v.name, price: Number(v.price), cost: num(v.cost) }), "Qo'shildi");
    await loadData(); render();
  },
  delad: async el => { if (!await confirmBox("O'chirish", "Bu reklama xarajati yozuvi o'chiriladi.", "O'chirish")) return; await q(sb.from('ad_spend').delete().eq('id', el.dataset.id), "O'chirildi"); fillSettingsAsync(); },
  delreason: async el => { if (!await confirmBox("O'chirish", "Sabab ro'yxatdan olib tashlanadi.", "O'chirish")) return;
    const { error } = await sb.from('lost_reasons').delete().eq('id', el.dataset.id);
    if (error) return toast(/foreign key|violates/i.test(error.message) ? "Bu sabab lidlarda ishlatilgan — o'chirib bo'lmaydi" : errText(error), true);
    toast("O'chirildi"); await loadData(); render(); },
  switchws: el => switchWs(el.dataset.id),
};
async function switchWs(id) {
  const w = (S.ctx.workspaces || []).find(x => x.id === id); if (!w) return;
  S.wsId = id; S.role = w.role; localStorage.setItem('crm_ws', id);
  S.filters = { q: '', stage: '', temp: '', who: '', src: '' }; S.report = null; S.reportRange = null;
  closeDrawer(); await loadData(); location.hash = 'today'; render();
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.id === 'drawer') closeDrawer(); return; }
  if (el.tagName === 'A' && el.getAttribute('href')?.startsWith('http')) return;
  // kanban kartochkasini sudrash paytidagi click'ni e'tiborsiz qoldirish
  const fn = ACT[el.dataset.act]; if (!fn) return;
  e.preventDefault(); Promise.resolve(fn(el, e)).catch(() => {});
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'wsSel') return switchWs(t.value);
  if (t.dataset.lf && t.tagName === 'SELECT') return saveLeadField(t).catch(() => {});
  if (t.dataset.flt) { S.filters[t.dataset.flt] = t.value; return rerenderMain(); }
  if (t.dataset.mem) {
    const patch = t.dataset.mem === 'active' ? { active: t.checked } : { role: t.value };
    return q(sb.from('members').update(patch).eq('workspace_id', S.wsId).eq('user_id', t.dataset.id), 'Saqlandi').then(loadData).catch(() => loadData().then(render));
  }
  if (t.id === 'importFile' && t.files[0]) return importLeads(t.files[0]).catch(err => toast(errText(err), true));
});
document.addEventListener('focusout', e => { const t = e.target; if (t.dataset?.lf && t.tagName === 'INPUT') saveLeadField(t).catch(() => {}); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#modal').classList.contains('hide') && S.openLead) closeDrawer();
  if (e.key === 'Enter' && e.target.dataset?.lf && e.target.tagName === 'INPUT') e.target.blur();
});
document.addEventListener('submit', e => { const f = e.target; if (!f.dataset.form) return; e.preventDefault(); submitForm(f).catch(() => {}); });
let searchT;
document.addEventListener('input', e => {
  if (['cfQ', 'cfN', 'cfDue'].includes(e.target.id)) return saveDraft();
  if (e.target.id !== 'lq') return;
  S.filters.q = e.target.value; clearTimeout(searchT);
  searchT = setTimeout(() => { const pos = e.target.selectionStart; rerenderMain(); const n = $('#lq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 200);
});
window.addEventListener('hashchange', () => render());

// SLA taymerlarini yangilash va davriy sinxronlash
setInterval(() => $$('[data-since]').forEach(el => { el.textContent = ago(el.dataset.since); el.classList.toggle('late', mins(el.dataset.since) > slaMin()); }), 15000);
async function refresh() {
  if (!S.user || !S.wsId || S.loading || !$('#modal').classList.contains('hide')) return;
  const a = document.activeElement;
  if (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && a.id !== 'lq') return; // yozayotgan bo'lsa xalaqit bermaymiz
  try { await loadData(); const v = route().view; if (['today', 'leads', 'sales'].includes(v)) rerenderMain(); if (!document.querySelector('.drop')) $('#app header') && ($('#app header').outerHTML = shell().match(/<header[\s\S]*<\/header>/)[0]); } catch { /* */ }
}
setInterval(refresh, 60000);
window.addEventListener('focus', refresh);

// ---------------- Ishga tushirish ----------------
async function boot(session) {
  S.user = session?.user || null;
  if (RECOVERY && S.user) return renderNewPassword();
  if (!S.user) { S.ctx = null; S.wsId = null; return render(); }
  try { await loadContext(); await loadData(); } catch { /* toast */ }
  render();
}
if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes('YOUR-PROJECT')) {
  $('#app').innerHTML = '<div class="auth"><div class="card"><h1>Sozlash kerak</h1><p class="muted">web/config.js faylida SUPABASE_URL va SUPABASE_ANON_KEY ni kiriting.</p></div></div>';
} else {
  let booted = false;
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') { RECOVERY = true; booted = true; return setTimeout(renderNewPassword, 0); }
    if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN' && (!booted || session?.user?.id !== S.user?.id) || ev === 'SIGNED_OUT') {
      booted = true; setTimeout(() => boot(session), 0);
    }
  });
}
