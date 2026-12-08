/* =====================================================================
   Wisdom Wealth International School — Billing System
   app.js : UI, authentication, bill editor, WhatsApp and settings
   ===================================================================== */
(function () {
  'use strict';

  const W = window.WWIS;
  const {
    BILL_TYPES, CURRENCIES, MONTHS,
    fmtMoney, fmtDate, todayISO, addDaysISO, amountInWords,
    computeTotals, buildBillMessage, waLink, normalizePhone,
    escapeHtml, clone, uid, writeDB, nextBillNumber
  } = W;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = escapeHtml;

  let db = null;
  let currentUser = null;
  let draft = null;
  let editingId = null;
  let publicBillData = null;
  let failedLogins = 0;
  let lockUntil = 0;

  /* ================================================================== */
  /* Boot                                                               */
  /* ================================================================== */
  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    const shareCode = readShareCode();
    if (shareCode) {
      const shared = W.decodeShareData(shareCode);
      if (shared) {
        showSharedBill(shared);
        return;
      }
      toast('That bill link is invalid or was cut short. Ask the school to send it again.', 'err');
    }

    try {
      const res = await W.initDB();
      db = res.db;
    } catch (err) {
      console.error(err);
      toast('Could not open the local database. Check that this browser allows local storage.', 'err');
      return;
    }

    populateStaticSelects();
    bindLogin();
    bindShell();
    bindBillForm();
    bindHistory();
    bindWhatsApp();
    bindSettings();
    setTodayChip();
    renderSettings();

    // Show the default-credentials hint only on the bursar's own machine and
    // only while the password is still the factory default.
    try {
      const host = window.location.hostname;
      const isLocalHost = window.location.protocol === 'file:' ||
        host === '' || host === 'localhost' || host === '127.0.0.1' || host === '::1';
      const defaultHash = await W.hashPassword('WWIS@2026');
      if (!isLocalHost || (db.users[0] && db.users[0].passHash !== defaultHash)) {
        const hint = $('#demoHint');
        if (hint) hint.hidden = true;
      }
    } catch (err) { /* ignore */ }

    restoreSession();
  }

  function populateStaticSelects() {
    const monthSel = $('#f_month');
    monthSel.innerHTML = MONTHS.map((m) => `<option value="${m}">${m}</option>`).join('');

    const termSel = $('#f_term');
    termSel.innerHTML = db.settings.terms
      .map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');

    const gradeList = $('#gradeList');
    gradeList.innerHTML = db.settings.classes
      .map((g) => `<option value="${esc(g)}"></option>`).join('');

    const currencySel = $('#s_currency');
    currencySel.innerHTML = Object.keys(CURRENCIES)
      .map((code) => `<option value="${code}">${code} — ${esc(CURRENCIES[code].name)}</option>`)
      .join('');
  }

  function setTodayChip() {
    const d = new Date();
    $('#todayChip').textContent = d.toLocaleDateString('en-GB', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    });
    const hour = d.getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    $('#greeting').textContent = greeting;
  }

  /* ------------------------------------------------------------------ */
  /* Public, read-only shared bill                                      */
  /* ------------------------------------------------------------------ */
  function readShareCode() {
    const match = /^#bill=([A-Za-z0-9_-]+)$/.exec(window.location.hash || '');
    return match ? match[1] : '';
  }

  function showSharedBill(data) {
    publicBillData = data;
    $('#loginView').hidden = true;
    $('#appView').hidden = true;
    const view = $('#publicView');
    view.hidden = false;
    $('#publicSchool').textContent = data.settings.schoolName;
    $('#publicBill').innerHTML = sheetHTML(data.bill, data.settings);
    document.title = `${data.bill.number} — ${data.settings.schoolName}`;

    $('#publicPrintBtn').addEventListener('click', () => {
      printHTML(sheetHTML(data.bill, data.settings), `${data.bill.number} — ${data.bill.studentName || 'Bill'}`);
    });
    $('#publicAppBtn').addEventListener('click', () => {
      window.location.href = window.location.href.split('#')[0];
    });
    window.scrollTo(0, 0);
  }

  function makeBillLink(bill) {
    const base = window.location.href.split('#')[0];
    return base + '#bill=' + W.encodeShareData(bill, db.settings);
  }

  function linkIsLocal() {
    return window.location.protocol === 'file:';
  }

  function linkMessage(bill, link) {
    const t = BILL_TYPES[bill.type] || BILL_TYPES.school;
    return [
      `Dear ${bill.parentName || 'Parent/Guardian'},`,
      '',
      `Here is the ${t.label.toLowerCase()} bill for ${bill.studentName} (${bill.number}).`,
      'Open this link to view, save or print it:',
      link,
      '',
      db.settings.schoolName,
      [db.settings.phone, db.settings.email].filter(Boolean).join(' · ')
    ].join('\n');
  }

  /* ================================================================== */
  /* Login / session                                                    */
  /* ================================================================== */
  function bindLogin() {
    const remembered = localStorage.getItem(W.REMEMBER_KEY);
    if (remembered) {
      $('#loginUser').value = remembered;
      $('#rememberUser').checked = true;
      $('#loginPass').focus();
    }

    $('#togglePass').addEventListener('click', () => {
      const input = $('#loginPass');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      $('#togglePass').textContent = show ? 'Hide' : 'Show';
      $('#togglePass').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });

    $('#loginForm').addEventListener('submit', handleLogin);
  }

  async function handleLogin(e) {
    e.preventDefault();
    const errBox = $('#loginError');
    const btn = $('#loginBtn');
    errBox.hidden = true;

    if (Date.now() < lockUntil) {
      const secs = Math.ceil((lockUntil - Date.now()) / 1000);
      return showLoginError(`Too many attempts. Please wait ${secs}s and try again.`);
    }

    const username = $('#loginUser').value.trim();
    const password = $('#loginPass').value;

    if (!username || !password) {
      return showLoginError('Enter both your user ID and password.');
    }

    btn.disabled = true;
    btn.textContent = 'Signing in…';

    try {
      const user = await W.verifyPassword(db, password);
      const match = user && user.username.toLowerCase() === username.toLowerCase();
      if (!match) throw new Error('Invalid user ID or password.');

      if ($('#rememberUser').checked) {
        localStorage.setItem(W.REMEMBER_KEY, username);
      } else {
        localStorage.removeItem(W.REMEMBER_KEY);
      }

      try {
        sessionStorage.setItem(W.SESSION_KEY, JSON.stringify({ username: user.username, at: Date.now() }));
      } catch (err) { /* storage may be blocked; the app still works for this session */ }      failedLogins = 0;
      $('#loginPass').value = '';
      enterApp(user);
    } catch (err) {
      failedLogins += 1;
      if (failedLogins >= 5) {
        lockUntil = Date.now() + 30000;
        failedLogins = 0;
        showLoginError('Too many failed attempts. Sign-in is locked for 30 seconds.');
      } else {
        showLoginError(err.message + ` (${5 - failedLogins} attempt${5 - failedLogins === 1 ? '' : 's'} left)`);
      }
      $('#loginPass').select();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  }

  function showLoginError(message) {
    const box = $('#loginError');
    box.textContent = message;
    box.hidden = false;
  }

  function restoreSession() {
    try {
      const raw = sessionStorage.getItem(W.SESSION_KEY);
      if (!raw) return;
      const session = JSON.parse(raw);
      const user = db.users.find((u) => u.username.toLowerCase() === String(session.username).toLowerCase());
      if (user) enterApp(user);
    } catch (err) { /* ignore */ }
  }

  function enterApp(user) {
    currentUser = user;
    $('#loginView').hidden = true;
    $('#appView').hidden = false;
    document.title = `${db.settings.schoolName} — Billing System`;
    $('#userName').textContent = user.name || user.username;
    $('#userRole').textContent = user.role || 'Staff';
    $('#userAvatar').textContent = (user.name || user.username || 'A').trim().charAt(0).toUpperCase();
    updateBrandName();
    startNewBill('school');
    renderAll();
    switchView('dashboard');
  }

  function logout() {
    try { sessionStorage.removeItem(W.SESSION_KEY); } catch (err) { /* ignore */ }
    currentUser = null;
    draft = null;
    editingId = null;
    $('#appView').hidden = true;
    $('#loginView').hidden = false;
    document.body.classList.remove('nav-open');
    $('#loginPass').value = '';
    $('#loginError').hidden = true;
    document.title = 'Wisdom Wealth International School — Billing System';
    window.scrollTo(0, 0);
  }

  function updateBrandName() {
    const name = db.settings.schoolName || 'Wisdom Wealth International School';
    const parts = name.split(' ');
    const first = parts.slice(0, 2).join(' ');
    const rest = parts.slice(2).join(' ') || 'International School';
    const strong = $('.brand-text strong');
    const span = $('.brand-text span');
    if (strong) strong.textContent = first;
    if (span) span.textContent = rest;
  }

  /* ================================================================== */
  /* Shell / navigation                                                 */
  /* ================================================================== */
  const VIEW_META = {
    dashboard: ['Dashboard', 'Overview of billing at the school'],
    bill: ['Bill editor', 'Edit the template, then save, print or send it'],
    history: ['Bills & records', 'Every bill saved on this computer'],
    whatsapp: ['WhatsApp', 'Send bills to parents and manage the message template'],
    settings: ['Settings', 'School profile, billing preferences and backups']
  };

  function bindShell() {
    $('#logoutBtn').addEventListener('click', async () => {
      const ok = await confirmDialog('Sign out?', 'You will need your user ID and password to sign back in.', 'Sign out');
      if (ok) logout();
    });

    $('#menuBtn').addEventListener('click', () => document.body.classList.add('nav-open'));
    $('#sidebarClose').addEventListener('click', closeNav);
    $('#sidebarScrim').addEventListener('click', closeNav);

    $('#mainNav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-item');
      if (!btn) return;
      const view = btn.dataset.view;
      if (view === 'bill') openNewBill(btn.dataset.type || 'school');
      else switchView(view);
      closeNav();
    });

    document.addEventListener('click', (e) => {
      const openType = e.target.closest('[data-open-type]');
      if (openType) { openNewBill(openType.dataset.openType); return; }
      const go = e.target.closest('[data-go]');
      if (go) switchView(go.dataset.go);
    });

    $('#quickNew').addEventListener('click', chooseBillType);
    $('#historyNewBtn').addEventListener('click', chooseBillType);
  }

  function closeNav() {
    document.body.classList.remove('nav-open');
  }

  function switchView(name) {
    if (!VIEW_META[name]) name = 'dashboard';
    $$('.view').forEach((v) => { v.hidden = v.dataset.view !== name; });
    $$('#mainNav .nav-item').forEach((b) => {
      b.classList.toggle('is-active',
        b.dataset.view === name && (name !== 'bill' || b.dataset.type === (draft && draft.type)));
    });
    $('#pageTitle').textContent = name === 'bill' && draft
      ? `${BILL_TYPES[draft.type].label} bill`
      : VIEW_META[name][0];
    $('#pageSubtitle').textContent = name === 'bill' && draft
      ? `Editing a ${BILL_TYPES[draft.type].label.toLowerCase()} template — ${draft.number || 'new bill'}`
      : VIEW_META[name][1];
    window.scrollTo(0, 0);
  }

  async function chooseBillType() {
    const picked = await showModal(`
      <h3>Create a new bill</h3>
      <p>Choose the fee you want to bill. You can edit every detail on the next screen.</p>
      <div class="type-pick">
        ${Object.keys(BILL_TYPES).map((key) => {
          const t = BILL_TYPES[key];
          return `<button class="pick-btn" data-pick="${key}" style="--accent:${t.accent}">
            <span class="pick-icon">${typeIcon(t.icon)}</span>
            <span><strong>${esc(t.label)}</strong><small>${key === 'school' ? 'Tuition and termly charges' : key === 'bus' ? 'Transport by route' : 'Uniform items and sizes'}</small></span>
          </button>`;
        }).join('')}
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" data-close>Cancel</button></div>
    `, {
      onMount(el, finish) {
        $$('.pick-btn', el).forEach((b) => b.addEventListener('click', () => finish(b.dataset.pick)));
      }
    });
    if (picked) openNewBill(picked);
  }

  function typeIcon(name) {
    const icons = {
      school: '<svg viewBox="0 0 24 24"><path d="M3 9 12 3l9 6v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm6 12v-6h6v6M7 9h.01M12 9h.01M17 9h.01"/></svg>',
      bus: '<svg viewBox="0 0 24 24"><path d="M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm0 6h17M7 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm10 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5 16h14"/></svg>',
      uniform: '<svg viewBox="0 0 24 24"><path d="m9 3 3 2 3-2 5 3v4h-3v11H7V10H4V6Zm-2 7v-4l2-1.2 3 2 3-2L17 6v4M9 14h6"/></svg>'
    };
    return icons[name] || icons.school;
  }

  /* ================================================================== */
  /* Bill editor                                                        */
  /* ================================================================== */
  function defaultTermForNow() {
    const m = new Date().getMonth();
    const terms = db.settings.terms;
    const guess = m < 4 ? 'Term 1' : m < 8 ? 'Term 2' : 'Term 3';
    return terms.includes(guess) ? guess : (terms[0] || '');
  }

  function newDraft(type) {
    const t = BILL_TYPES[type] || BILL_TYPES.school;
    const now = todayISO();
    return {
      id: null,
      number: nextBillNumber(db).number,
      type,
      studentName: '',
      admissionNo: '',
      grade: '',
      term: defaultTermForNow(),
      month: MONTHS[new Date().getMonth()],
      date: now,
      dueDate: addDaysISO(now, 14),
      parentName: '',
      parentPhone: '',
      items: clone(t.defaults),
      discount: 0,
      amountPaid: 0,
      method: 'Cash',
      notes: t.defaultNote,
      route: '',
      stop: ''
    };
  }

  function openNewBill(type) {
    if (!BILL_TYPES[type]) type = 'school';
    startNewBill(type);
    switchView('bill');
    closeNav();
  }

  function startNewBill(type) {
    editingId = null;
    draft = newDraft(type);
    applyTypeUI(type);
    fillForm(draft);
    renderPreview(draft);
    clearBillError();
  }

  function loadBill(id) {
    const bill = db.bills.find((b) => b.id === id);
    if (!bill) { toast('That bill could not be found.', 'err'); return; }
    editingId = id;
    draft = clone(bill);
    if (!draft.items || !draft.items.length) draft.items = clone(BILL_TYPES[draft.type].defaults);
    applyTypeUI(draft.type);
    fillForm(draft);
    renderPreview(draft);
    clearBillError();
    switchView('bill');
  }

  function applyTypeUI(type) {
    const t = BILL_TYPES[type] || BILL_TYPES.school;
    $('#billForm').classList.toggle('bill-type-uniform', type === 'uniform');
    $('#busFields').hidden = type !== 'bus';
    $('#itemsHint').textContent = type === 'uniform'
      ? 'Include the size for each uniform item.'
      : 'Add each charge on its own line.';
    $('#billHeading').textContent = `${t.label} bill`;
    $('#billSubheading').textContent = type === 'uniform'
      ? 'Add uniform items, sizes and quantities. Everything stays editable.'
      : type === 'bus'
        ? 'Set the route, period and transport charges. Everything stays editable.'
        : 'Set the term, month and school charges. Everything stays editable.';
    $('#itemsHead').querySelector('.size-col').classList.toggle('hide', type !== 'uniform');
    $('#billNumberBadge').textContent = draft && draft.number ? draft.number : 'New';
  }

  function fillForm(d) {
    $('#f_id').value = d.id || '';
    $('#f_type').value = d.type;
    $('#f_studentName').value = d.studentName || '';
    $('#f_admissionNo').value = d.admissionNo || '';
    $('#f_grade').value = d.grade || '';
    $('#f_term').value = d.term || '';
    $('#f_month').value = d.month || MONTHS[new Date().getMonth()];
    $('#f_date').value = d.date || todayISO();
    $('#f_dueDate').value = d.dueDate || '';
    $('#f_route').value = d.route || '';
    $('#f_stop').value = d.stop || '';
    $('#f_discount').value = d.discount || 0;
    $('#f_paid').value = d.amountPaid || 0;
    $('#f_method').value = d.method || 'Cash';
    $('#f_parentName').value = d.parentName || '';
    $('#f_parentPhone').value = d.parentPhone || '';
    $('#f_notes').value = d.notes || '';
    renderItems(d.items);
    updateBadge();
    updateItemsTotalNote();
  }

  function renderItems(items) {
    const uniform = draft && draft.type === 'uniform';
    const body = $('#itemsBody');
    body.innerHTML = (items || []).map((it, i) => `
      <div class="item-row" data-index="${i}">
        <div class="ifield if-desc">
          <input class="item-desc" data-k="desc" type="text" value="${esc(it.desc || '')}" placeholder="Item or charge description" aria-label="Description">
        </div>
        <div class="ifield if-size ${uniform ? '' : 'hide'}">
          <span class="if-lab">Size</span>
          <input class="item-size ${uniform ? '' : 'hide'}" data-k="size" type="text" value="${esc(it.size || '')}" placeholder="Size" aria-label="Size">
        </div>
        <div class="ifield if-qty">
          <span class="if-lab">Qty</span>
          <input class="item-qty" data-k="qty" type="number" min="0" step="1" value="${Number(it.qty) || 0}" aria-label="Quantity">
        </div>
        <div class="ifield if-rate">
          <span class="if-lab">Price</span>
          <input class="item-rate" data-k="rate" type="number" min="0" step="any" value="${Number(it.rate) || 0}" aria-label="Unit price">
        </div>
        <div class="item-amount">${fmtMoney((Number(it.qty) || 0) * (Number(it.rate) || 0), db.settings)}</div>
        <button type="button" class="item-del" data-del="${i}" title="Remove line" aria-label="Remove line">×</button>
      </div>
    `).join('') || '<p class="hint">No items yet — use “Add item”.</p>';
  }

  function bindBillForm() {
    const form = $('#billForm');

    form.addEventListener('input', (e) => {
      if (e.target.closest('#itemsBody')) return; // handled by delegation below
      syncDraftFromForm();
      renderPreview(draft);
      clearBillError();
    });

    form.addEventListener('change', (e) => {
      syncDraftFromForm();
      renderPreview(draft);
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      saveBill();
    });

    $('#itemsBody').addEventListener('input', (e) => {
      const row = e.target.closest('.item-row');
      const key = e.target.dataset.k;
      if (!row || !key) return;
      const idx = Number(row.dataset.index);
      if (!draft.items[idx]) return;
      if (key === 'desc' || key === 'size') {
        draft.items[idx][key] = e.target.value;
      } else {
        draft.items[idx][key] = Math.max(0, Number(e.target.value) || 0);
      }
      const item = draft.items[idx];
      row.querySelector('.item-amount').textContent = fmtMoney((Number(item.qty) || 0) * (Number(item.rate) || 0), db.settings);
      updateItemsTotalNote();
      renderPreview(draft);
      clearBillError();
    });

    $('#itemsBody').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (!del) return;
      const idx = Number(del.dataset.del);
      draft.items.splice(idx, 1);
      if (!draft.items.length) draft.items.push({ desc: '', size: '', qty: 1, rate: 0 });
      renderItems(draft.items);
      updateItemsTotalNote();
      renderPreview(draft);
    });

    $('#addItemBtn').addEventListener('click', () => {
      draft.items.push({ desc: '', size: '', qty: 1, rate: 0 });
      renderItems(draft.items);
      updateItemsTotalNote();
      const rows = $$('#itemsBody .item-row');
      const last = rows[rows.length - 1];
      if (last) last.querySelector('.item-desc').focus();
      renderPreview(draft);
    });

    $('#saveBillBtn').addEventListener('click', () => saveBill());
    $('#printBillBtn').addEventListener('click', printBill);
    $('#waBillBtn').addEventListener('click', async () => {
      const bill = await saveBill({ silent: true });
      if (bill) sendBillWhatsApp(bill);
    });
    $('#copyMsgBtn').addEventListener('click', () => {
      syncDraftFromForm();
      copyText(buildBillMessage(draft, db.settings));
    });
    $('#copyLinkBtn').addEventListener('click', copyBillLink);
    $('#sendLinkBtn').addEventListener('click', async () => {
      const bill = await saveBill({ silent: true });
      if (bill) sendBillLink(bill);
    });
    $('#resetBillBtn').addEventListener('click', async () => {
      const ok = await confirmDialog('Clear this template?', 'The details you typed on this bill will be removed. Saved bills are not affected.', 'Clear template', true);
      if (ok) {
        startNewBill(draft.type);
        toast('Template cleared. You can start again.', 'ok');
      }
    });
  }

  function syncDraftFromForm() {
    if (!draft) return;
    draft.studentName = $('#f_studentName').value.trim();
    draft.admissionNo = $('#f_admissionNo').value.trim();
    draft.grade = $('#f_grade').value.trim();
    draft.term = $('#f_term').value;
    draft.month = $('#f_month').value;
    draft.date = $('#f_date').value;
    draft.dueDate = $('#f_dueDate').value;
    draft.route = $('#f_route').value.trim();
    draft.stop = $('#f_stop').value.trim();
    draft.discount = Math.max(0, Number($('#f_discount').value) || 0);
    draft.amountPaid = Math.max(0, Number($('#f_paid').value) || 0);
    draft.method = $('#f_method').value;
    draft.parentName = $('#f_parentName').value.trim();
    draft.parentPhone = $('#f_parentPhone').value.trim();
    draft.notes = $('#f_notes').value.trim();
    draft.items = readItemsFromDOM();
  }

  function readItemsFromDOM() {
    return $$('#itemsBody .item-row').map((row) => ({
      desc: (row.querySelector('.item-desc').value || '').trim(),
      size: (row.querySelector('.item-size').value || '').trim(),
      qty: Math.max(0, Number(row.querySelector('.item-qty').value) || 0),
      rate: Math.max(0, Number(row.querySelector('.item-rate').value) || 0)
    }));
  }

  function validateDraft() {
    if (!draft.studentName) {
      $('#f_studentName').focus();
      return 'Enter the student’s full name.';
    }
    if (!draft.grade) {
      $('#f_grade').focus();
      return 'Enter the student’s class or grade.';
    }
    const clean = draft.items.filter((it) => it.desc && it.qty > 0 && it.rate > 0);
    if (!clean.length) {
      return 'Add at least one bill item with a description, quantity and amount greater than zero.';
    }
    const t = computeTotals(draft);
    if (t.total <= 0) return 'The bill total must be greater than zero.';
    return null;
  }

  async function saveBill(opts) {
    opts = opts || {};
    if (!draft) return null;
    syncDraftFromForm();
    const problem = validateDraft();
    if (problem) {
      showBillError(problem);
      if (!opts.silent) toast(problem, 'err');
      return null;
    }
    clearBillError();

    const cleanItems = draft.items.filter((it) => it.desc || it.rate > 0);
    const totals = computeTotals(draft);
    const data = {
      id: draft.id || uid(),
      number: draft.number || nextBillNumber(db).number,
      type: draft.type,
      studentName: draft.studentName,
      admissionNo: draft.admissionNo,
      grade: draft.grade,
      term: draft.term,
      month: draft.month,
      date: draft.date,
      dueDate: draft.dueDate,
      parentName: draft.parentName,
      parentPhone: draft.parentPhone,
      items: cleanItems,
      discount: Math.min(draft.discount, totals.subtotal),
      amountPaid: Math.min(draft.amountPaid, totals.total),
      method: draft.method,
      notes: draft.notes,
      route: draft.route,
      stop: draft.stop,
      updatedAt: new Date().toISOString()
    };
    if (!draft.id) data.createdAt = new Date().toISOString();

    try {
      if (draft.id) {
        const idx = db.bills.findIndex((b) => b.id === draft.id);
        if (idx >= 0) {
          data.createdAt = db.bills[idx].createdAt || data.createdAt;
          db.bills[idx] = data;
        } else {
          db.bills.push(data);
        }
      } else {
        const seq = nextBillNumber(db);
        data.number = seq.number;
        db.settings.nextNumber = seq.nextNumber;
        db.bills.push(data);
      }
      writeDB(db);
    } catch (err) {
      toast(err.message || 'Could not save the bill.', 'err');
      return null;
    }

    draft = clone(data);
    editingId = data.id;
    $('#f_id').value = data.id;
    renderItems(draft.items);
    updateItemsTotalNote();
    updateBadge();
    renderAll();
    if (!opts.silent) toast(`Bill ${data.number} saved.`, 'ok');
    return data;
  }

  function updateBadge() {
    const badge = $('#billNumberBadge');
    if (!badge) return;
    badge.textContent = draft.id ? `${draft.number} · saved` : `${draft.number} · preview`;
  }

  function updateItemsTotalNote() {
    const note = $('#itemsTotalNote');
    if (!note) return;
    const t = computeTotals(Object.assign({}, draft, { items: readItemsFromDOM() }));
    note.innerHTML = `<span>${t.count} line${t.count === 1 ? '' : 's'} · total after discount</span><strong>${fmtMoney(t.total, db.settings)}</strong>`;
  }

  function showBillError(msg) {
    const box = $('#billError');
    box.textContent = msg;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function clearBillError() {
    const box = $('#billError');
    if (box) box.hidden = true;
  }

  /* ------------------------------------------------------------------ */
  /* Bill sheet markup                                                  */
  /* ------------------------------------------------------------------ */
  function yearOf(bill) {
    const d = bill.date || todayISO();
    const y = String(d).slice(0, 4);
    return /^\d{4}$/.test(y) ? y : String(new Date().getFullYear());
  }

  function statusBadge(status) {
    const cls = status === 'Paid' ? 'badge-paid' : status === 'Part paid' ? 'badge-part' : 'badge-unpaid';
    return `<span class="badge ${cls}">${esc(status)}</span>`;
  }

  function typePill(type) {
    const t = BILL_TYPES[type] || BILL_TYPES.school;
    return `<span class="type-pill tp-${type}">${esc(t.short)}</span>`;
  }

  function sheetHTML(bill, settingsOverride) {
    const s = settingsOverride || db.settings;
    const t = computeTotals(bill);
    const type = BILL_TYPES[bill.type] || BILL_TYPES.school;
    const logo = s.logo || 'assets/crest.svg';
    const number = bill.number || 'PREVIEW';
    const year = yearOf(bill);
    const statusCls = t.status === 'Paid' ? 'Paid' : t.status === 'Part paid' ? 'Part' : 'Unpaid';
    const stamp = t.status === 'Paid' ? 'Paid in full' : t.status === 'Part paid' ? 'Part payment received' : 'Payment due';

    const itemRows = (bill.items || []).filter((it) => it.desc || it.rate > 0).map((it, i) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.rate) || 0;
      const size = it.size ? `<span class="item-sub">Size: ${esc(it.size)}</span>` : '';
      return `<tr>
        <td>${i + 1}</td>
        <td class="item-name">${esc(it.desc || 'Item')}${size}</td>
        <td class="num">${qty}</td>
        <td class="num">${fmtMoney(rate, s)}</td>
        <td class="num">${fmtMoney(qty * rate, s)}</td>
      </tr>`;
    }).join('');

    const routeLine = bill.type === 'bus' && (bill.route || bill.stop)
      ? `<p class="sheet-route"><strong>Route:</strong> ${esc(bill.route || '—')}${bill.stop ? ` · <strong>Stop:</strong> ${esc(bill.stop)}` : ''}</p>`
      : '';

    return `<div class="bill-sheet" style="--accent:${type.accent}">
      <div class="sheet-band"></div>
      <div class="sheet-inner">
        <header class="sheet-head">
          <div class="sheet-brand">
            <img class="sheet-logo" src="${esc(logo)}" alt="">
            <div class="sheet-brand-text">
              <h1>${esc(s.schoolName)}</h1>
              ${s.tagline ? `<p class="sheet-tagline">${esc(s.tagline)}</p>` : ''}
              <p class="sheet-contact">${esc(s.address)}<br>${esc([s.phone, s.email].filter(Boolean).join(' · '))}</p>
            </div>
          </div>
          <div class="sheet-type">
            <span class="sheet-kicker">Official bill</span>
            <h2>${esc(type.billTitle)}</h2>
            <table class="sheet-meta">
              <tr><td>Bill no.</td><td>${esc(number)}</td></tr>
              <tr><td>Date</td><td>${fmtDate(bill.date)}</td></tr>
              <tr><td>Due date</td><td>${bill.dueDate ? fmtDate(bill.dueDate) : '—'}</td></tr>
            </table>
          </div>
        </header>

        <div class="sheet-rule"></div>

        <div class="sheet-parties">
          <div>
            <span class="sheet-label">Billed to</span>
            <h3>${esc(bill.studentName || 'Student name')}</h3>
            <p>${bill.admissionNo ? `Admission no. ${esc(bill.admissionNo)}<br>` : ''}${bill.grade ? `Class / Grade: ${esc(bill.grade)}` : 'Class / Grade: —'}</p>
            ${bill.parentName ? `<p>Parent / guardian: ${esc(bill.parentName)}</p>` : ''}
            ${routeLine}
          </div>
          <div class="sheet-period">
            <span class="sheet-label">Billing period</span>
            <div><span>Academic year</span><strong>${esc(year)}</strong></div>
            <div><span>Term</span><strong>${esc(bill.term || '—')}</strong></div>
            <div><span>Month</span><strong>${esc(bill.month || '—')}</strong></div>
            <div><span>Payment method</span><strong>${esc(bill.method || '—')}</strong></div>
          </div>
        </div>

        <table class="sheet-items">
          <thead>
            <tr>
              <th style="width:22px">#</th>
              <th>Description</th>
              <th class="num qty-col">Qty</th>
              <th class="num rate-col">Unit price</th>
              <th class="num amt-col">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemRows || '<tr><td colspan="5" class="sheet-empty">No bill items yet — add a charge on the left.</td></tr>'}
          </tbody>
        </table>

        <div class="sheet-bottom">
          <div class="sheet-left">
            <p class="sheet-words"><strong>Amount in words</strong><em>${esc(amountInWords(t.total, s))}</em></p>
            ${bill.notes ? `<p class="sheet-note">${esc(bill.notes)}</p>` : ''}
            ${s.bank ? `<div class="sheet-payment"><strong>Payment details</strong>${esc(s.bank)}</div>` : ''}
          </div>
          <div class="sheet-totals">
            <div class="trow"><span>Subtotal</span><span>${fmtMoney(t.subtotal, s)}</span></div>
            ${t.discount > 0 ? `<div class="trow discount"><span>Discount / waiver</span><span>− ${fmtMoney(t.discount, s)}</span></div>` : ''}
            <div class="trow total"><span>Total payable</span><span>${fmtMoney(t.total, s)}</span></div>
            ${t.paid > 0 ? `<div class="trow paid"><span>Amount paid</span><span>${fmtMoney(t.paid, s)}</span></div>` : ''}
            <div class="trow balance"><span>Balance due</span><span>${fmtMoney(t.balance, s)}</span></div>
            <span class="sheet-status status-${statusCls}">${esc(t.status)}</span>
          </div>
        </div>

        <div class="sheet-sign">
          <div class="sheet-stamp">${esc(stamp)}</div>
          <div class="sheet-signature">
            <div class="line"></div>
            <strong>${esc(s.signatory || '')}</strong>
            <span>${esc(s.signatoryTitle || 'Bursar')}</span>
          </div>
        </div>

        <footer class="sheet-footer">
          <span>${esc(s.footer || '')}</span>
          <span>${esc(s.website || '')}</span>
        </footer>
      </div>
    </div>`;
  }

  function renderPreview(bill) {
    if (!bill) return;
    $('#billPreview').innerHTML = sheetHTML(bill);
  }

  /* ------------------------------------------------------------------ */
  /* Print & WhatsApp                                                   */
  /* ------------------------------------------------------------------ */
  function printHTML(html, title) {
    const previousTitle = document.title;
    const root = $('#printRoot');
    root.innerHTML = html;
    document.title = title || previousTitle;
    const cleanup = () => {
      root.innerHTML = '';
      document.title = previousTitle;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      try { window.print(); } catch (err) { toast('Printing is not available in this browser.', 'err'); }
      setTimeout(cleanup, 2000);
    }, 30);
  }

  function printBill() {
    if (!draft) return;
    syncDraftFromForm();
    printHTML(sheetHTML(draft), `${draft.number} — ${draft.studentName || 'Bill'}`);
  }

  async function copyBillLink() {
    if (!draft) return;
    if (linkIsLocal()) {
      toast('This copy runs from a local file. Host the app (or use start.bat) so the link opens for parents.', 'err');
      return;
    }
    syncDraftFromForm();
    await copyText(makeBillLink(draft));
  }

  async function sendBillLink(bill) {
    if (!bill) return;
    if (linkIsLocal()) {
      toast('Host the app first so parents can open the link. You can still use “Send on WhatsApp”.', 'err');
      return;
    }
    if (!bill.parentPhone) {
      if (bill.id) loadBill(bill.id);
      toast('Add the parent’s WhatsApp number first, then send the link.', 'err');
      const phone = $('#f_parentPhone');
      if (phone) setTimeout(() => phone.focus(), 100);
      return;
    }
    const link = makeBillLink(bill);
    const phone = normalizePhone(bill.parentPhone, db.settings.countryCode);
    openExternal(waLink(phone, linkMessage(bill, link)), 'Open WhatsApp', 'Your browser blocked the new tab. Use the button below to open WhatsApp.');
    logSend(bill, phone, 'link');
    toast('WhatsApp opened with a private bill link — press send inside WhatsApp.', 'ok');
  }

  async function sendBillWhatsApp(bill) {
    if (!bill) return;
    if (!bill.parentPhone) {
      if (bill.id) loadBill(bill.id);
      toast('Add the parent’s WhatsApp number first, then send again.', 'err');
      const phone = $('#f_parentPhone');
      if (phone) setTimeout(() => phone.focus(), 100);
      return;
    }
    const message = buildBillMessage(bill, db.settings);
    const phone = normalizePhone(bill.parentPhone, db.settings.countryCode);
    const url = waLink(phone, message);
    openExternal(url, 'Open WhatsApp', 'Your browser blocked the new tab. Use the button below to open WhatsApp.');
    logSend(bill, phone);
    toast('WhatsApp opened with the bill ready — press send inside WhatsApp.', 'ok');
  }

  function openExternal(url, title, message) {
    let win = null;
    try { win = window.open(url, '_blank'); } catch (err) { win = null; }
    if (win) {
      try { win.opener = null; } catch (err) { /* ignore */ }
      return;
    }
    showModal(`
      <h3>${esc(title || 'Open link')}</h3>
      <p>${esc(message || 'Your browser blocked the new tab. Use the button below.')}</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-close>Close</button>
        <a class="btn btn-whatsapp" href="${esc(url)}" target="_blank" rel="noopener">Open WhatsApp</a>
      </div>
    `);
  }

  function logSend(bill, phone, channel) {
    const entry = {
      id: uid(),
      billId: bill.id || null,
      billNumber: bill.number || 'UNSAVED',
      student: bill.studentName || 'Student',
      studentId: bill.admissionNo || '',
      phone,
      channel: channel || 'message',
      at: new Date().toISOString()
    };
    db.sendLog.unshift(entry);
    db.sendLog = db.sendLog.slice(0, 100);
    if (bill.id) {
      const found = db.bills.find((b) => b.id === bill.id);
      if (found) {
        found.waSentAt = entry.at;
        found.waSentTo = phone;
      }
    }
    try { writeDB(db); } catch (err) { console.warn(err); }
    renderSendLog();
    renderAll();
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext !== false) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast('Copied to clipboard.', 'ok');
    } catch (err) {
      toast('Could not copy automatically. Select the message text and copy it manually.', 'err');
    }
  }

  /* ================================================================== */
  /* Dashboard                                                          */
  /* ================================================================== */
  function renderAll() {
    renderStats();
    renderRecent();
    renderHistory();
    renderWaBills();
    renderSendLog();
    if (draft) renderPreview(draft);
  }

  function renderStats() {
    const bills = db.bills;
    const totals = bills.map((b) => computeTotals(b));
    const billed = totals.reduce((s, t) => s + t.total, 0);
    const collected = totals.reduce((s, t) => s + t.paid, 0);
    const outstanding = totals.reduce((s, t) => s + t.balance, 0);
    const students = new Set(bills.map((b) => (b.studentName || '').toLowerCase()).filter(Boolean)).size;
    const now = new Date();
    const thisMonth = bills.filter((b) => {
      const d = b.date ? new Date(b.date + 'T12:00:00') : null;
      return d && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    $('#statGrid').innerHTML = `
      <div class="stat">
        <span>Total billed</span>
        <strong>${fmtMoney(billed, db.settings)}</strong>
        <small>${bills.length} bill${bills.length === 1 ? '' : 's'} on record</small>
      </div>
      <div class="stat green">
        <span>Collected</span>
        <strong>${fmtMoney(collected, db.settings)}</strong>
        <small>Payments received</small>
      </div>
      <div class="stat red">
        <span>Outstanding</span>
        <strong>${fmtMoney(outstanding, db.settings)}</strong>
        <small>Still owed by parents</small>
      </div>
      <div class="stat gold">
        <span>This month</span>
        <strong>${thisMonth}</strong>
        <small>${thisMonth === 1 ? 'bill raised' : 'bills raised'} · ${students} student${students === 1 ? '' : 's'} billed</small>
      </div>`;
  }

  function billRow(bill) {
    const t = computeTotals(bill);
    return `<tr data-id="${bill.id}">
      <td>
        <span class="strong">${esc(bill.number)}</span>
        <span class="sub">${bill.waSentAt ? 'Sent on WhatsApp' : fmtDate(bill.date)}</span>
      </td>
      <td>
        <span class="strong">${esc(bill.studentName)}</span>
        <span class="sub">${esc([bill.grade, bill.admissionNo].filter(Boolean).join(' · '))}</span>
      </td>
      <td>${typePill(bill.type)}</td>
      <td class="num strong">${fmtMoney(t.total, db.settings)}</td>
      <td>${statusBadge(t.status)}</td>
      <td>
        <div class="row-actions">
          <button class="row-btn" data-act="open" data-id="${bill.id}" title="Open bill" aria-label="Open bill">${icon('edit')}</button>
          <button class="row-btn wa" data-act="wa" data-id="${bill.id}" title="Send on WhatsApp" aria-label="Send on WhatsApp">${icon('wa')}</button>
        </div>
      </td>
    </tr>`;
  }

  function renderRecent() {
    const bills = db.bills.slice().sort((a, b) =>
      new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0)).slice(0, 6);
    $('#recentTable').querySelector('tbody').innerHTML = bills.map(billRow).join('');
    $('#recentEmpty').hidden = bills.length > 0;
    $('#recentTable').closest('.table-wrap').hidden = bills.length === 0;
  }

  /* ================================================================== */
  /* History                                                            */
  /* ================================================================== */
  function bindHistory() {
    const rerender = () => renderHistory();
    $('#historySearch').addEventListener('input', rerender);
    $('#historyType').addEventListener('change', rerender);
    $('#historyStatus').addEventListener('change', rerender);

    const handle = (e) => {
      const btn = e.target.closest('[data-act]');
      const row = e.target.closest('tr[data-id]');
      if (!btn) {
        if (row) loadBill(row.dataset.id);
        return;
      }
      const id = btn.dataset.id;
      if (btn.dataset.act === 'open') loadBill(id);
      if (btn.dataset.act === 'wa') {
        const bill = db.bills.find((b) => b.id === id);
        if (bill) sendBillWhatsApp(bill);
      }
    };
    $('#recentTable').querySelector('tbody').addEventListener('click', handle);
  }

  function renderHistory() {
    if (!$('#historyTable')) return;
    const q = $('#historySearch').value.trim().toLowerCase();
    const type = $('#historyType').value;
    const status = $('#historyStatus').value;

    let bills = db.bills.slice().sort((a, b) =>
      new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0));

    if (q) {
      bills = bills.filter((b) =>
        [b.studentName, b.number, b.parentName, b.parentPhone, b.admissionNo, b.grade]
          .some((v) => String(v || '').toLowerCase().includes(q)));
    }
    if (type) bills = bills.filter((b) => b.type === type);
    if (status) bills = bills.filter((b) => computeTotals(b).status === status);

    const tbody = $('#historyTable').querySelector('tbody');
    tbody.innerHTML = bills.map((b) => {
      const t = computeTotals(b);
      return `<tr data-id="${b.id}">
        <td class="strong">${esc(b.number)}<span class="sub">${fmtDate(b.date)}</span></td>
        <td><span class="strong">${esc(b.studentName)}</span><span class="sub">${esc([b.grade, b.parentName].filter(Boolean).join(' · '))}</span></td>
        <td>${typePill(b.type)}</td>
        <td>${esc(b.term || '—')}<span class="sub">${esc(b.month || '')}</span></td>
        <td class="num strong">${fmtMoney(t.total, db.settings)}</td>
        <td class="num ${t.balance > 0 ? 'strong' : ''}">${fmtMoney(t.balance, db.settings)}</td>
        <td>${statusBadge(t.status)}</td>
        <td>
          <div class="row-actions">
            <button class="row-btn" data-act="open" data-id="${b.id}" title="Open / edit" aria-label="Open bill">${icon('edit')}</button>
            <button class="row-btn wa" data-act="wa" data-id="${b.id}" title="Send on WhatsApp" aria-label="Send on WhatsApp">${icon('wa')}</button>
            <button class="row-btn danger" data-act="delete" data-id="${b.id}" title="Delete bill" aria-label="Delete bill">${icon('trash')}</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    $('#historyEmpty').hidden = bills.length > 0;
    $('#historyTable').closest('.table-wrap').hidden = bills.length === 0;
    $('#historyCount').textContent = `${bills.length} bill${bills.length === 1 ? '' : 's'}`;
    const sum = bills.reduce((s, b) => s + computeTotals(b).total, 0);
    $('#historySum').textContent = bills.length ? `Total shown: ${fmtMoney(sum, db.settings)}` : '';

    tbody.onclick = async (e) => {
      const btn = e.target.closest('[data-act]');
      const row = e.target.closest('tr[data-id]');
      if (!btn) {
        if (row) loadBill(row.dataset.id);
        return;
      }
      const id = btn.dataset.id;
      if (btn.dataset.act === 'open') return loadBill(id);
      if (btn.dataset.act === 'wa') {
        const bill = db.bills.find((b) => b.id === id);
        if (bill) sendBillWhatsApp(bill);
        return;
      }
      if (btn.dataset.act === 'delete') {
        const bill = db.bills.find((b) => b.id === id);
        if (!bill) return;
        const ok = await confirmDialog('Delete this bill?', `Bill ${bill.number} for ${esc(bill.studentName)} will be permanently removed. This cannot be undone.`, 'Delete bill', true);
        if (!ok) return;
        db.bills = db.bills.filter((b) => b.id !== id);
        db.sendLog = db.sendLog.filter((l) => l.billId !== id);
        try { writeDB(db); } catch (err) { toast(err.message, 'err'); }
        if (editingId === id) startNewBill(bill.type);
        renderAll();
        toast('Bill deleted.', 'ok');
      }
    };
  }

  function icon(name) {
    const icons = {
      edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
      wa: '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.2-5.2A8.5 8.5 0 1 1 21 11.5Z"/></svg>',
      trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>'
    };
    return icons[name] || '';
  }

  /* ================================================================== */
  /* WhatsApp page                                                      */
  /* ================================================================== */
  function bindWhatsApp() {
    const insertAtCursor = (text) => {
      const ta = $('#waTemplate');
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || 0;
      ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
      ta.focus();
      ta.selectionStart = ta.selectionEnd = start + text.length;
    };

    const placeholders = ['school', 'billLabel', 'number', 'date', 'student', 'admission',
      'grade', 'term', 'month', 'route', 'items', 'subtotal', 'discount', 'total',
      'paid', 'balance', 'status', 'notes', 'dueDate', 'payment', 'contact', 'parent'];
    $('#placeholderList').innerHTML = placeholders
      .map((p) => `<button type="button" data-ph="${p}">{{${p}}}</button>`).join('');
    $('#placeholderList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ph]');
      if (b) insertAtCursor(`{{${b.dataset.ph}}}`);
    });

    $('#saveWaBtn').addEventListener('click', () => {
      const template = $('#waTemplate').value.trim();
      const country = $('#waCountry').value.replace(/\D/g, '');
      if (!template) { toast('The message template cannot be empty.', 'err'); return; }
      db.settings.waTemplate = $('#waTemplate').value;
      db.settings.countryCode = country;
      try { writeDB(db); } catch (err) { toast(err.message, 'err'); return; }
      toast('WhatsApp template saved.', 'ok');
      updateWaPreview();
    });

    $('#resetWaBtn').addEventListener('click', async () => {
      const ok = await confirmDialog('Restore the default template?', 'Your current WhatsApp message template will be replaced with the original one.', 'Restore default');
      if (!ok) return;
      db.settings.waTemplate = W.DEFAULT_WA_TEMPLATE;
      try { writeDB(db); } catch (err) { toast(err.message, 'err'); }
      renderWhatsAppSettings();
      toast('Default template restored.', 'ok');
    });

    $('#waBillSelect').addEventListener('change', updateWaPreview);
    $('#waOpenBtn').addEventListener('click', () => {
      const bill = db.bills.find((b) => b.id === $('#waBillSelect').value);
      if (bill) sendBillWhatsApp(bill);
    });
    $('#waCopyBtn').addEventListener('click', () => {
      const bill = db.bills.find((b) => b.id === $('#waBillSelect').value);
      if (bill) copyText(buildBillMessage(bill, db.settings));
    });

    $('#clearLogBtn').addEventListener('click', async () => {
      if (!db.sendLog.length) return toast('The send log is already empty.', 'ok');
      const ok = await confirmDialog('Clear the send log?', 'This only clears the history list. Bills are not affected.', 'Clear log');
      if (!ok) return;
      db.sendLog = [];
      try { writeDB(db); } catch (err) { toast(err.message, 'err'); }
      renderSendLog();
      toast('Send log cleared.', 'ok');
    });

    renderWhatsAppSettings();
  }

  function renderWhatsAppSettings() {
    $('#waCountry').value = db.settings.countryCode || '';
    $('#waTemplate').value = db.settings.waTemplate || W.DEFAULT_WA_TEMPLATE;
    renderWaBills();
    updateWaPreview();
  }

  function renderWaBills() {
    const sel = $('#waBillSelect');
    if (!sel) return;
    const previous = sel.value;
    const bills = db.bills.slice().sort((a, b) =>
      new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0));
    sel.innerHTML = `<option value="">— Choose a saved bill —</option>` + bills.map((b) => {
      const t = computeTotals(b);
      return `<option value="${b.id}">${esc(b.number)} · ${esc(b.studentName)} · ${esc(fmtMoney(t.balance, db.settings))} due</option>`;
    }).join('');
    if (bills.some((b) => b.id === previous)) sel.value = previous;
    updateWaPreview();
  }

  function updateWaPreview() {
    const sel = $('#waBillSelect');
    const pre = $('#waPreview');
    if (!sel || !pre) return;
    const bill = db.bills.find((b) => b.id === sel.value);
    if (bill) {
      pre.textContent = buildBillMessage(bill, db.settings);
      pre.hidden = false;
    } else {
      pre.textContent = '';
      pre.hidden = true;
    }
    const disabled = !bill;
    $('#waOpenBtn').disabled = disabled;
    $('#waCopyBtn').disabled = disabled;
  }

  function renderSendLog() {
    const list = $('#sendLog');
    if (!list) return;
    if (!db.sendLog.length) {
      list.innerHTML = '<li class="empty">No bills sent yet. Open a bill and choose “Send on WhatsApp”.</li>';
      return;
    }
    list.innerHTML = db.sendLog.slice(0, 12).map((l) => {
      const when = new Date(l.at);
      const time = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' +
        when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      return `<li>
        <span class="log-icon">${icon('wa')}</span>
        <span class="log-body">
          <strong>${esc(l.student)}</strong>
          <small>${esc(l.billNumber)} · ${esc(l.phone || 'no number')}</small>
        </span>
        <span class="log-time">${esc(time)}</span>
      </li>`;
    }).join('');
  }

  /* ================================================================== */
  /* Settings                                                           */
  /* ================================================================== */
  function bindSettings() {
    $('#s_currency').addEventListener('change', () => {
      const cfg = CURRENCIES[$('#s_currency').value];
      if (cfg) $('#s_currencySymbol').value = cfg.symbol;
    });
    $('#saveSettingsBtn').addEventListener('click', saveSettings);
    $('#logoInput').addEventListener('change', handleLogo);
    $('#removeLogoBtn').addEventListener('click', () => {
      db.settings.logo = '';
      try { writeDB(db); } catch (err) { toast(err.message, 'err'); }
      renderLogo();
      renderAll();
      toast('Default crest restored.', 'ok');
    });
    $('#passwordForm').addEventListener('submit', changePassword);
    $('#exportBtn').addEventListener('click', exportBackup);
    $('#importInput').addEventListener('change', importBackup);
    $('#demoBtn').addEventListener('click', loadDemoBills);
    $('#wipeBtn').addEventListener('click', wipeData);
  }

  function renderSettings() {
    const s = db.settings;
    $('#s_schoolName').value = s.schoolName || '';
    $('#s_tagline').value = s.tagline || '';
    $('#s_address').value = s.address || '';
    $('#s_phone').value = s.phone || '';
    $('#s_email').value = s.email || '';
    $('#s_website').value = s.website || '';
    $('#s_signatory').value = s.signatory || '';
    $('#s_signatoryTitle').value = s.signatoryTitle || '';
    $('#s_currency').value = s.currency || 'UGX';
    $('#s_currencySymbol').value = s.currencySymbol || '';
    $('#s_billPrefix').value = s.billPrefix || 'WWIS';
    $('#s_nextNumber').value = s.nextNumber || 1;
    $('#s_terms').value = (s.terms || []).join(', ');
    $('#s_classes').value = (s.classes || []).join(', ');
    $('#s_bank').value = s.bank || '';
    $('#s_footer').value = s.footer || '';
    renderLogo();
    renderWhatsAppSettings();
  }

  function renderLogo() {
    const img = $('#logoPreview img');
    const hero = $('.hero-crest');
    const crests = $$('.crest');
    const src = db.settings.logo || 'assets/crest.svg';
    if (img) img.src = src;
    if (hero) hero.src = src;
    crests.forEach((c) => { c.src = src; });
  }

  function handleLogo(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 1200000) {
      toast('That image is too large. Please use one under 1.2 MB.', 'err');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      db.settings.logo = String(reader.result || '');
      try { writeDB(db); } catch (err) { toast(err.message, 'err'); return; }
      renderLogo();
      renderAll();
      toast('Logo updated.', 'ok');
    };
    reader.onerror = () => toast('Could not read that image.', 'err');
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function saveSettings() {
    const name = $('#s_schoolName').value.trim();
    if (!name) { toast('The school name cannot be empty.', 'err'); $('#s_schoolName').focus(); return; }
    const parseList = (v, fallback) => {
      const list = String(v).split(',').map((x) => x.trim()).filter(Boolean);
      return list.length ? Array.from(new Set(list)) : fallback;
    };
    const nextNumber = Math.max(1, Math.floor(Number($('#s_nextNumber').value) || 1));

    db.settings.schoolName = name;
    db.settings.tagline = $('#s_tagline').value.trim();
    db.settings.address = $('#s_address').value.trim();
    db.settings.phone = $('#s_phone').value.trim();
    db.settings.email = $('#s_email').value.trim();
    db.settings.website = $('#s_website').value.trim();
    db.settings.signatory = $('#s_signatory').value.trim();
    db.settings.signatoryTitle = $('#s_signatoryTitle').value.trim();
    db.settings.currency = $('#s_currency').value;
    db.settings.currencySymbol = $('#s_currencySymbol').value.trim() || CURRENCIES[db.settings.currency].symbol;
    db.settings.billPrefix = ($('#s_billPrefix').value.trim() || 'WWIS').toUpperCase();
    db.settings.nextNumber = nextNumber;
    db.settings.terms = parseList($('#s_terms').value, ['Term 1', 'Term 2', 'Term 3']);
    db.settings.classes = parseList($('#s_classes').value, W.DEFAULT_SETTINGS.classes);
    db.settings.bank = $('#s_bank').value.trim();
    db.settings.footer = $('#s_footer').value.trim();

    try { writeDB(db); } catch (err) { toast(err.message, 'err'); return; }

    populateStaticSelects();
    $('#s_currency').value = db.settings.currency;
    if (draft) {
      if (!db.settings.terms.includes(draft.term)) draft.term = db.settings.terms[0] || '';
      $('#f_term').value = draft.term;
      $('#f_month').value = draft.month;
      renderPreview(draft);
    }
    updateBrandName();
    renderAll();
    toast('Settings saved.', 'ok');
  }

  async function changePassword(e) {
    e.preventDefault();
    const errBox = $('#pwError');
    errBox.hidden = true;
    const current = $('#pw_current').value;
    const next = $('#pw_new').value;
    const confirm = $('#pw_confirm').value;

    const user = await W.verifyPassword(db, current);
    if (!user) { errBox.textContent = 'Your current password is not correct.'; errBox.hidden = false; return; }
    if (next.length < 6) { errBox.textContent = 'The new password must be at least 6 characters.'; errBox.hidden = false; return; }
    if (next !== confirm) { errBox.textContent = 'The new passwords do not match.'; errBox.hidden = false; return; }

    user.passHash = await W.hashPassword(next);
    try { writeDB(db); } catch (err) { errBox.textContent = err.message; errBox.hidden = false; return; }
    $('#passwordForm').reset();
    $('#demoHint').hidden = true;
    toast('Password updated. Use the new password next time you sign in.', 'ok');
  }

  function exportBackup() {
    try {
      const payload = JSON.stringify(db, null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `WWIS-backup-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Backup exported. Keep it somewhere safe.', 'ok');
    } catch (err) {
      toast('Could not export the backup.', 'err');
    }
  }

  function importBackup(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      let data;
      try { data = JSON.parse(String(reader.result)); } catch (err) {
        return toast('That file is not a valid backup.', 'err');
      }
      if (!data || typeof data !== 'object' || !data.settings || !Array.isArray(data.bills)) {
        return toast('That file does not look like a WWIS backup.', 'err');
      }
      const ok = await confirmDialog('Import this backup?', 'This will replace all bills, settings and the login on this computer with the backup file.', 'Import backup', true);
      if (!ok) return;
      const merged = Object.assign(W.defaultDB(), data);
      merged.settings = Object.assign({}, W.DEFAULT_SETTINGS, data.settings || {});
      merged.users = Array.isArray(data.users) && data.users.length ? data.users : W.defaultDB().users;
      merged.bills = data.bills;
      merged.sendLog = Array.isArray(data.sendLog) ? data.sendLog : [];
      db = merged;
      try { writeDB(db); } catch (err) { return toast(err.message, 'err'); }
      populateStaticSelects();
      renderSettings();
      startNewBill('school');
      renderAll();
      const user = db.users.find((u) => u.username === (currentUser && currentUser.username)) || db.users[0];
      currentUser = user;
      $('#userName').textContent = user.name || user.username;
      $('#userRole').textContent = user.role || 'Staff';
      $('#userAvatar').textContent = (user.name || user.username || 'A').charAt(0).toUpperCase();
      updateBrandName();
      toast('Backup imported successfully.', 'ok');
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function loadDemoBills() {
    const ok = await confirmDialog('Load demo bills?', 'This adds seven sample bills (school, bus and uniform) so you can see how records look. You can delete them later.', 'Load demo bills');
    if (!ok) return;

    const samples = [
      {
        studentName: 'Amina Nakato', admissionNo: 'WWIS/2026/014', grade: 'Grade 5',
        parentName: 'Mr. John Nakato', parentPhone: '+256 772 123 456', type: 'school',
        term: 'Term 2', month: 'May', daysAgo: 2, paid: 300000,
        items: [
          { desc: 'Tuition fee — Term 2', size: '', qty: 1, rate: 450000 },
          { desc: 'Development / activity fee', size: '', qty: 1, rate: 80000 },
          { desc: 'Examination fee', size: '', qty: 1, rate: 30000 }
        ],
        notes: 'Please clear the balance before the end of the term.'
      },
      {
        studentName: 'Brian Okello', admissionNo: 'WWIS/2026/031', grade: 'Grade 8',
        parentName: 'Mrs. Sarah Okello', parentPhone: '+256 701 987 654', type: 'bus',
        term: 'Term 2', month: 'May', daysAgo: 5, paid: 0,
        route: 'Route A — Kampala Road', stop: 'Kabalagala Stage',
        items: [
          { desc: 'Bus fee — Term 2 (Route A)', size: '', qty: 1, rate: 180000 },
          { desc: 'Route maintenance levy', size: '', qty: 1, rate: 20000 }
        ],
        notes: 'Bus fees are payable termly and in advance.'
      },
      {
        studentName: 'Chloe Namusoke', admissionNo: 'WWIS/2026/008', grade: 'Grade 3',
        parentName: 'Mr. Peter Namusoke', parentPhone: '+256 782 445 221', type: 'uniform',
        term: 'Term 2', month: 'May', daysAgo: 8, paid: 95000,
        items: [
          { desc: 'School shirt', size: 'M', qty: 2, rate: 25000 },
          { desc: 'Trousers / skirt', size: 'M', qty: 2, rate: 35000 },
          { desc: 'School sweater', size: 'S', qty: 1, rate: 45000 }
        ],
        notes: 'Uniform items are issued immediately upon payment.'
      },
      {
        studentName: 'Daniel Ssemwanga', admissionNo: 'WWIS/2026/022', grade: 'Grade 6',
        parentName: 'Mrs. Betty Ssemwanga', parentPhone: '+256 704 111 900', type: 'school',
        term: 'Term 1', month: 'February', daysAgo: 45, paid: 560000,
        items: [
          { desc: 'Tuition fee — Term 1', size: '', qty: 1, rate: 450000 },
          { desc: 'Development / activity fee', size: '', qty: 1, rate: 80000 },
          { desc: 'Examination fee', size: '', qty: 1, rate: 30000 }
        ],
        notes: ''
      },
      {
        studentName: 'Esther Kirabo', admissionNo: 'WWIS/2026/040', grade: 'Grade 10',
        parentName: 'Mr. Moses Kirabo', parentPhone: '+256 773 600 118', type: 'bus',
        term: 'Term 1', month: 'March', daysAgo: 38, paid: 100000,
        route: 'Route B — Entebbe Road', stop: 'Kajjansi Junction',
        items: [
          { desc: 'Bus fee — Term 1 (Route B)', size: '', qty: 1, rate: 220000 }
        ],
        notes: ''
      },
      {
        studentName: 'Farouk Mugisha', admissionNo: 'WWIS/2026/019', grade: 'Grade 7',
        parentName: 'Mrs. Aisha Mugisha', parentPhone: '+256 759 230 411', type: 'uniform',
        term: 'Term 1', month: 'February', daysAgo: 60, paid: 140000,
        items: [
          { desc: 'School shirt', size: 'L', qty: 2, rate: 25000 },
          { desc: 'Trousers / skirt', size: 'L', qty: 2, rate: 35000 },
          { desc: 'Sports kit', size: 'L', qty: 1, rate: 40000 }
        ],
        notes: ''
      },
      {
        studentName: 'Grace Atim', admissionNo: 'WWIS/2026/047', grade: 'Grade 4',
        parentName: 'Mr. Simon Atim', parentPhone: '+256 705 333 277', type: 'school',
        term: 'Term 3', month: 'September', daysAgo: 100, paid: 0,
        items: [
          { desc: 'Tuition fee — Term 3', size: '', qty: 1, rate: 450000 },
          { desc: 'Examination fee', size: '', qty: 1, rate: 30000 }
        ],
        notes: ''
      }
    ];

    let seq = db.settings.nextNumber;
    const year = new Date().getFullYear();
    samples.forEach((s) => {
      const items = s.items.map((it) => Object.assign({}, it));
      const disc = 0;
      const totals = computeTotals({ items, discount: disc, amountPaid: s.paid });
      const date = addDaysISO(todayISO(), -s.daysAgo);
      db.bills.push({
        id: uid(),
        number: `${db.settings.billPrefix || 'WWIS'}-${year}-${String(seq++).padStart(4, '0')}`,
        type: s.type,
        studentName: s.studentName,
        admissionNo: s.admissionNo,
        grade: s.grade,
        term: s.term,
        month: s.month,
        date,
        dueDate: addDaysISO(date, 14),
        parentName: s.parentName,
        parentPhone: s.parentPhone,
        items,
        discount: disc,
        amountPaid: Math.min(s.paid, totals.total),
        method: s.paid > 0 ? 'Mobile Money' : 'Cash',
        notes: s.notes || '',
        route: s.route || '',
        stop: s.stop || '',
        createdAt: new Date(date + 'T09:30:00').toISOString(),
        updatedAt: new Date(date + 'T09:30:00').toISOString()
      });
    });
    db.settings.nextNumber = seq;
    try { writeDB(db); } catch (err) { toast(err.message, 'err'); return; }
    renderAll();
    switchView('history');
    toast('Demo bills loaded. Open one to see the template.', 'ok');
  }

  async function wipeData() {
    const ok = await confirmDialog(
      'Erase everything?',
      'All bills, settings and the changed password will be deleted. The app returns to the default login (admin / WWIS@2026). Export a backup first if you might need this data.',
      'Erase all data', true
    );
    if (!ok) return;
    try {
      localStorage.removeItem(W.DB_KEY);
      sessionStorage.removeItem(W.SESSION_KEY);
    } catch (err) { /* ignore */ }
    window.location.reload();
  }

  /* ================================================================== */
  /* Modal, confirm, toast                                              */
  /* ================================================================== */
  function showModal(html, opts) {
    opts = opts || {};
    const root = $('#modalRoot');
    return new Promise((resolve) => {
      root.innerHTML = `<div class="modal-backdrop"><div class="modal ${opts.wide ? 'modal-wide' : ''}">${html}</div></div>`;
      const back = root.firstElementChild;
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        root.innerHTML = '';
        document.removeEventListener('keydown', onKey);
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') finish(null);
        if (e.key === 'Enter' && opts.submitOnEnter) {
          const submit = back.querySelector('form');
          if (submit) { e.preventDefault(); submit.requestSubmit(); }
        }
      };
      document.addEventListener('keydown', onKey);
      back.addEventListener('click', (e) => {
        if (e.target === back) finish(null);
        if (e.target.closest('[data-close]')) finish(null);
      });
      if (opts.onMount) opts.onMount(back, finish);
    });
  }

  async function confirmDialog(title, message, confirmText, danger) {
    const ok = await showModal(`
      <h3>${esc(title)}</h3>
      <p>${message}</p>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="modalConfirm">${esc(confirmText || 'Confirm')}</button>
      </div>
    `, {
      onMount(el, finish) {
        el.querySelector('#modalConfirm').addEventListener('click', () => finish(true));
      }
    });
    return ok === true;
  }

  function toast(message, kind) {
    const root = $('#toasts');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 240);
    }, 4200);
  }

  /* ------------------------------------------------------------------ */
  /* PWA: install + offline support (only when served over http/https)  */
  /* ------------------------------------------------------------------ */
  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode is optional */ });
    });
  }

})(window);
