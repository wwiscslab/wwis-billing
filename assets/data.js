/* =====================================================================
   Wisdom Wealth International School — Billing System
   data.js : local database, helpers, bill maths and message building
   ===================================================================== */
(function (global) {
  'use strict';

  const DB_KEY = 'wwis.billing.db.v1';
  const SESSION_KEY = 'wwis.billing.session';
  const REMEMBER_KEY = 'wwis.billing.remember';
  const DB_VERSION = 1;

  /* ------------------------------------------------------------------ */
  /* Bill types                                                          */
  /* ------------------------------------------------------------------ */
  const BILL_TYPES = {
    school: {
      key: 'school',
      label: 'School Fee',
      short: 'School fee',
      billTitle: 'SCHOOL FEES INVOICE',
      receiptWord: 'School Fees',
      accent: '#1d4ed8',
      icon: 'school',
      defaults: [
        { desc: 'Tuition fee', size: '', qty: 1, rate: 0 },
        { desc: 'Development / activity fee', size: '', qty: 1, rate: 0 },
        { desc: 'Examination fee', size: '', qty: 1, rate: 0 }
      ],
      defaultNote: 'Please clear the outstanding balance before the end of the term.'
    },
    bus: {
      key: 'bus',
      label: 'Bus Fee',
      short: 'Bus fee',
      billTitle: 'TRANSPORT (BUS) FEE INVOICE',
      receiptWord: 'Bus Fees',
      accent: '#0e7490',
      icon: 'bus',
      defaults: [
        { desc: 'Bus fee — term transport', size: '', qty: 1, rate: 0 },
        { desc: 'Route maintenance levy', size: '', qty: 1, rate: 0 }
      ],
      defaultNote: 'Bus fees are payable termly and in advance. Seats are reserved on payment.'
    },
    uniform: {
      key: 'uniform',
      label: 'Uniform Fee',
      short: 'Uniform fee',
      billTitle: 'SCHOOL UNIFORM INVOICE',
      receiptWord: 'Uniform',
      accent: '#b45309',
      icon: 'uniform',
      defaults: [
        { desc: 'School shirt', size: '', qty: 1, rate: 0 },
        { desc: 'Trousers / skirt', size: '', qty: 1, rate: 0 },
        { desc: 'School sweater', size: '', qty: 1, rate: 0 }
      ],
      defaultNote: 'Uniform items are issued immediately upon payment. Please confirm sizes at collection.'
    }
  };

  const CURRENCIES = {
    UGX: { name: 'Ugandan Shillings', unit: 'Ugandan Shilling', symbol: 'USh', decimals: 0 },
    KES: { name: 'Kenyan Shillings', unit: 'Kenyan Shilling', symbol: 'KSh', decimals: 0 },
    TZS: { name: 'Tanzanian Shillings', unit: 'Tanzanian Shilling', symbol: 'TSh', decimals: 0 },
    RWF: { name: 'Rwandan Francs', unit: 'Rwandan Franc', symbol: 'FRw', decimals: 0 },
    NGN: { name: 'Nigerian Naira', unit: 'Naira', symbol: '₦', decimals: 2 },
    GHS: { name: 'Ghanaian Cedis', unit: 'Ghanaian Cedi', symbol: 'GH₵', decimals: 2 },
    ZAR: { name: 'South African Rand', unit: 'Rand', symbol: 'R', decimals: 2 },
    USD: { name: 'US Dollars', unit: 'US Dollar', symbol: '$', decimals: 2 },
    GBP: { name: 'British Pounds', unit: 'Pound Sterling', symbol: '£', decimals: 2 },
    EUR: { name: 'Euros', unit: 'Euro', symbol: '€', decimals: 2 },
    INR: { name: 'Indian Rupees', unit: 'Indian Rupee', symbol: '₹', decimals: 2 }
  };

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  const DEFAULT_WA_TEMPLATE = [
    '*{{school}}*',
    '_{{billLabel}}_',
    '──────────────────',
    'Bill No: {{number}}',
    'Date: {{date}}',
    'Student: *{{student}}*',
    'Admission No: {{admission}}',
    'Class / Grade: {{grade}}',
    'Term: {{term}}    Month: {{month}}',
    '{{route}}',
    '',
    '*Bill details*',
    '{{items}}',
    '',
    'Subtotal: {{subtotal}}',
    'Discount: -{{discount}}',
    '*TOTAL: {{total}}*',
    'Paid: {{paid}}',
    '*Balance: {{balance}}*',
    'Status: {{status}}',
    '',
    '{{notes}}',
    'Payment due: {{dueDate}}',
    '',
    '{{payment}}',
    '',
    'Thank you,',
    '{{school}}',
    '{{contact}}'
  ].join('\n');

  const DEFAULT_SETTINGS = {
    schoolName: 'Wisdom Wealth International School',
    tagline: 'Knowledge · Integrity · Excellence',
    address: 'Plot 24, Kampala Road, P.O. Box 5077, Kampala, Uganda',
    phone: '+256 700 000 000',
    email: 'bursar@wisdomwealth.ac.ug',
    website: 'www.wisdomwealth.ac.ug',
    logo: '',
    currency: 'UGX',
    currencySymbol: 'USh',
    billPrefix: 'WWIS',
    nextNumber: 1,
    countryCode: '256',
    terms: ['Term 1', 'Term 2', 'Term 3'],
    classes: ['Nursery', 'KG 1', 'KG 2', 'KG 3',
      'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6',
      'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'],
    bank: 'Bank: Stanbic Bank · Account name: Wisdom Wealth International School · A/C: 9030012345678 · Mobile Money: 0700 000 000',
    footer: 'This bill is computer generated. Please retain it as proof of payment.',
    signatory: 'Mrs. Grace Nansubuga',
    signatoryTitle: 'Bursar',
    waTemplate: DEFAULT_WA_TEMPLATE
  };

  /* ------------------------------------------------------------------ */
  /* Small utilities                                                     */
  /* ------------------------------------------------------------------ */
  const uid = () =>
    'b_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);

  const clone = (v) => JSON.parse(JSON.stringify(v));

  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  const escapeHtml = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const escapeReg = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function fmtMoney(amount, settings) {
    const cfg = CURRENCIES[(settings && settings.currency) || 'UGX'] || CURRENCIES.UGX;
    const symbol = (settings && settings.currencySymbol) || cfg.symbol;
    const n = round2(amount || 0);
    const dec = Number.isInteger(n) ? 0 : 2;
    const body = n.toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: 2
    });
    const glued = /^[^\w]/.test(symbol) ? '' : ' ';
    return symbol + glued + body;
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
    if (!m) return String(iso);
    return `${+m[3]} ${MONTHS[+m[2] - 1].slice(0, 3)} ${m[1]}`;
  }

  function todayISO() {
    const d = new Date();
    const p = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function addDaysISO(iso, days) {
    const d = iso ? new Date(iso + 'T12:00:00') : new Date();
    d.setDate(d.getDate() + (days || 0));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /* ------------------------------------------------------------------ */
  /* Number to words                                                     */
  /* ------------------------------------------------------------------ */
  const ONES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven',
    'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
    'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty',
    'Seventy', 'Eighty', 'Ninety'];

  function threeToWords(n) {
    let out = '';
    if (n >= 100) {
      out += ONES[Math.floor(n / 100)] + ' Hundred';
      n %= 100;
      if (n) out += ' and ';
    }
    if (n >= 20) {
      out += TENS[Math.floor(n / 10)];
      if (n % 10) out += '-' + ONES[n % 10];
    } else if (n > 0) {
      out += ONES[n];
    }
    return out;
  }

  function numberToWords(value) {
    let n = Math.floor(Math.abs(Number(value) || 0));
    if (n === 0) return 'Zero';
    const groups = [
      { size: 1e9, name: 'Billion' },
      { size: 1e6, name: 'Million' },
      { size: 1e3, name: 'Thousand' }
    ];
    const parts = [];
    for (const g of groups) {
      const count = Math.floor(n / g.size);
      if (count) {
        parts.push(threeToWords(count) + ' ' + g.name);
        n %= g.size;
      }
    }
    if (n) parts.push(threeToWords(n));
    return parts.join(' ');
  }

  function amountInWords(amount, settings) {
    const cfg = CURRENCIES[(settings && settings.currency) || 'UGX'] || CURRENCIES.UGX;
    const n = round2(amount || 0);
    const whole = Math.floor(n);
    const cents = Math.round((n - whole) * 100);
    let words = numberToWords(whole) + ' ' + cfg.unit;
    if (whole !== 1) words += 's';
    if (cents) words += ' and ' + numberToWords(cents) + ' cents';
    return words + ' only';
  }

  /* ------------------------------------------------------------------ */
  /* Phone + WhatsApp                                                    */
  /* ------------------------------------------------------------------ */
  function normalizePhone(raw, countryCode) {
    let digits = String(raw == null ? '' : raw).replace(/[^\d+]/g, '');
    const hadPlus = digits.startsWith('+');
    digits = digits.replace(/\+/g, '');
    const cc = String(countryCode == null ? '' : countryCode).replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (!hadPlus && cc && digits.startsWith('0')) digits = cc + digits.slice(1);
    else if (!hadPlus && cc && digits.length <= 9 && !digits.startsWith(cc)) digits = cc + digits;
    return digits;
  }

  function waLink(phone, text) {
    const digits = String(phone || '').replace(/\D/g, '');
    const base = digits ? 'https://wa.me/' + digits : 'https://wa.me/';
    return base + '?text=' + encodeURIComponent(text || '');
  }

  /* ------------------------------------------------------------------ */
  /* Bill maths                                                          */
  /* ------------------------------------------------------------------ */
  function computeTotals(bill) {
    const items = (bill && bill.items) || [];
    const subtotal = round2(items.reduce((sum, it) =>
      sum + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0));
    const discount = Math.min(Math.max(Number(bill && bill.discount) || 0, 0), subtotal);
    const total = round2(subtotal - discount);
    const paid = Math.min(Math.max(Number(bill && bill.amountPaid) || 0, 0), total);
    const balance = round2(total - paid);
    let status = 'Unpaid';
    if (total > 0 && balance <= 0) status = 'Paid';
    else if (paid > 0) status = 'Part paid';
    return { subtotal, discount, total, paid, balance, status, count: items.length };
  }

  function billItemsText(bill, settings) {
    const items = (bill && bill.items) || [];
    if (!items.length) return '—';
    return items.map((it, i) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.rate) || 0;
      const size = it.size ? ` (${it.size})` : '';
      const amount = fmtMoney(qty * rate, settings);
      return `${i + 1}. ${it.desc || 'Item'}${size} — ${qty} × ${fmtMoney(rate, settings)} = ${amount}`;
    }).join('\n');
  }

  function buildBillMessage(bill, settings, totalsOverride) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    const t = totalsOverride || computeTotals(bill);
    const type = BILL_TYPES[bill.type] || BILL_TYPES.school;
    const values = {
      school: s.schoolName,
      billLabel: type.billTitle,
      number: bill.number || '—',
      date: fmtDate(bill.date),
      student: bill.studentName || '—',
      admission: bill.admissionNo || '—',
      grade: bill.grade || '—',
      term: bill.term || '—',
      month: bill.month || '—',
      route: bill.type === 'bus' && (bill.route || bill.stop)
        ? `Route: ${bill.route || '—'}\nStop: ${bill.stop || '—'}`
        : '',
      items: billItemsText(bill, s),
      subtotal: fmtMoney(t.subtotal, s),
      discount: fmtMoney(t.discount, s),
      total: fmtMoney(t.total, s),
      paid: fmtMoney(t.paid, s),
      balance: fmtMoney(t.balance, s),
      status: t.status,
      notes: bill.notes || '',
      dueDate: bill.dueDate ? fmtDate(bill.dueDate) : '—',
      payment: s.bank || '',
      contact: [s.phone, s.email].filter(Boolean).join(' · '),
      parent: bill.parentName || 'Parent/Guardian'
    };

    let template = s.waTemplate || DEFAULT_WA_TEMPLATE;
    let text = template.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (m, key) =>
      Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : m);

    // Tidy up empty placeholder lines and repeated blank lines.
    text = text.split('\n').filter((line, i, arr) => {
      if (line.trim() !== '') return true;
      return i > 0 && i < arr.length - 1;
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();

    return text;
  }

  /* ------------------------------------------------------------------ */
  /* Password hashing (salted SHA-256, JS fallback if unavailable)       */
  /* ------------------------------------------------------------------ */
  const SALT = 'wwis::v1::';

  async function hashPassword(password) {
    const input = SALT + String(password || '');
    if (global.crypto && global.crypto.subtle && global.TextEncoder) {
      try {
        const buf = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
        return 'sha256$' + Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (err) { /* fall through */ }
    }
    // cyrb53 fallback — only used if WebCrypto is not available.
    let h1 = 0xdeadbeef ^ input.length;
    let h2 = 0x41c6ce57 ^ input.length;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'fb$' + (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }

  async function verifyPassword(db, password) {
    const user = db.users && db.users[0];
    if (!user) return null;
    if (!user.passHash) return null;
    const hash = await hashPassword(password);
    return hash === user.passHash ? user : null;
  }

  /* ------------------------------------------------------------------ */
  /* Database                                                            */
  /* ------------------------------------------------------------------ */
  function defaultDB() {
    return {
      version: DB_VERSION,
      createdAt: new Date().toISOString(),
      settings: clone(DEFAULT_SETTINGS),
      users: [{
        id: 'u_admin',
        username: 'admin',
        name: 'Administrator',
        role: 'Bursar',
        passHash: ''
      }],
      bills: [],
      sendLog: []
    };
  }

  function readDB() {
    try {
      const raw = global.localStorage.getItem(DB_KEY);
      if (!raw) return null;
      const db = JSON.parse(raw);
      if (!db || typeof db !== 'object') return null;
      db.settings = Object.assign({}, clone(DEFAULT_SETTINGS), db.settings || {});
      db.users = Array.isArray(db.users) && db.users.length ? db.users : defaultDB().users;
      db.bills = Array.isArray(db.bills) ? db.bills : [];
      db.sendLog = Array.isArray(db.sendLog) ? db.sendLog : [];
      return db;
    } catch (err) {
      console.warn('Could not read local database:', err);
      return null;
    }
  }

  function writeDB(db) {
    db.version = DB_VERSION;
    db.updatedAt = new Date().toISOString();
    try {
      global.localStorage.setItem(DB_KEY, JSON.stringify(db));
      return true;
    } catch (err) {
      console.error('Could not save local database:', err);
      throw new Error('Storage is full or blocked. Try removing the logo or exporting a backup, then erase old bills.');
    }
  }

  async function initDB() {
    let db = readDB();
    if (!db) {
      db = defaultDB();
      db.users[0].passHash = await hashPassword('WWIS@2026');
      writeDB(db);
      return { db, firstRun: true };
    }
    if (!db.users[0].passHash) {
      db.users[0].passHash = await hashPassword('WWIS@2026');
      writeDB(db);
    }
    return { db, firstRun: false };
  }

  function nextBillNumber(db) {
    const s = db.settings;
    const year = new Date().getFullYear();
    const seq = Math.max(1, Number(s.nextNumber) || 1);
    return {
      number: `${(s.billPrefix || 'WWIS').toUpperCase()}-${year}-${String(seq).padStart(4, '0')}`,
      nextNumber: seq + 1
    };
  }

  /* ------------------------------------------------------------------ */
  /* Share links (public, read-only bill view)                           */
  /* ------------------------------------------------------------------ */
  function toBase64Url(text) {
    return btoa(unescape(encodeURIComponent(text)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function fromBase64Url(code) {
    let value = String(code || '').replace(/-/g, '+').replace(/_/g, '/');
    while (value.length % 4) value += '=';
    return decodeURIComponent(escape(atob(value)));
  }

  function str(value, max) {
    return String(value == null ? '' : value).slice(0, max || 300);
  }

  function encodeShareData(bill, settings) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    const payload = {
      v: 1,
      b: {
        number: str(bill.number, 40),
        type: BILL_TYPES[bill.type] ? bill.type : 'school',
        studentName: str(bill.studentName, 120),
        admissionNo: str(bill.admissionNo, 40),
        grade: str(bill.grade, 60),
        term: str(bill.term, 40),
        month: str(bill.month, 20),
        date: str(bill.date, 10),
        dueDate: str(bill.dueDate, 10),
        parentName: str(bill.parentName, 120),
        items: (Array.isArray(bill.items) ? bill.items : []).slice(0, 40).map((it) => ({
          desc: str(it.desc, 160),
          size: str(it.size, 30),
          qty: Math.max(0, Number(it.qty) || 0),
          rate: Math.max(0, Number(it.rate) || 0)
        })),
        discount: Math.max(0, Number(bill.discount) || 0),
        amountPaid: Math.max(0, Number(bill.amountPaid) || 0),
        method: str(bill.method, 40),
        notes: str(bill.notes, 600),
        route: str(bill.route, 120),
        stop: str(bill.stop, 120)
      },
      s: {
        schoolName: str(s.schoolName, 120),
        tagline: str(s.tagline, 160),
        address: str(s.address, 240),
        phone: str(s.phone, 60),
        email: str(s.email, 120),
        website: str(s.website, 120),
        currency: CURRENCIES[s.currency] ? s.currency : 'UGX',
        currencySymbol: str(s.currencySymbol, 6),
        bank: str(s.bank, 400),
        footer: str(s.footer, 240),
        signatory: str(s.signatory, 120),
        signatoryTitle: str(s.signatoryTitle, 80)
      }
    };
    return toBase64Url(JSON.stringify(payload));
  }

  function decodeShareData(code) {
    try {
      const payload = JSON.parse(fromBase64Url(code));
      if (!payload || payload.v !== 1 || !payload.b || !payload.s) return null;
      const b = payload.b;
      const type = BILL_TYPES[b.type] ? b.type : null;
      if (!type) return null;
      const bill = {
        number: str(b.number, 40) || 'BILL',
        type,
        studentName: str(b.studentName, 120),
        admissionNo: str(b.admissionNo, 40),
        grade: str(b.grade, 60),
        term: str(b.term, 40),
        month: str(b.month, 20),
        date: /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : '',
        dueDate: /^\d{4}-\d{2}-\d{2}$/.test(b.dueDate) ? b.dueDate : '',
        parentName: str(b.parentName, 120),
        items: (Array.isArray(b.items) ? b.items : []).slice(0, 40).map((it) => ({
          desc: str(it && it.desc, 160),
          size: str(it && it.size, 30),
          qty: Math.max(0, Number(it && it.qty) || 0),
          rate: Math.max(0, Number(it && it.rate) || 0)
        })),
        discount: Math.max(0, Number(b.discount) || 0),
        amountPaid: Math.max(0, Number(b.amountPaid) || 0),
        method: str(b.method, 40),
        notes: str(b.notes, 600),
        route: str(b.route, 120),
        stop: str(b.stop, 120)
      };
      const source = payload.s;
      const settings = Object.assign({}, DEFAULT_SETTINGS, {
        schoolName: str(source.schoolName, 120) || DEFAULT_SETTINGS.schoolName,
        tagline: str(source.tagline, 160),
        address: str(source.address, 240),
        phone: str(source.phone, 60),
        email: str(source.email, 120),
        website: str(source.website, 120),
        currency: CURRENCIES[source.currency] ? source.currency : 'UGX',
        currencySymbol: str(source.currencySymbol, 6) || CURRENCIES[source.currency]?.symbol || 'USh',
        bank: str(source.bank, 400),
        footer: str(source.footer, 240),
        signatory: str(source.signatory, 120),
        signatoryTitle: str(source.signatoryTitle, 80),
        logo: ''
      });
      return { bill, settings };
    } catch (err) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */
  global.WWIS = {
    DB_KEY,
    SESSION_KEY,
    REMEMBER_KEY,
    BILL_TYPES,
    CURRENCIES,
    MONTHS,
    DEFAULT_SETTINGS,
    DEFAULT_WA_TEMPLATE,
    uid,
    clone,
    round2,
    escapeHtml,
    escapeReg,
    fmtMoney,
    fmtDate,
    todayISO,
    addDaysISO,
    numberToWords,
    amountInWords,
    normalizePhone,
    waLink,
    computeTotals,
    billItemsText,
    buildBillMessage,
    encodeShareData,
    decodeShareData,
    hashPassword,
    verifyPassword,
    initDB,
    readDB,
    writeDB,
    nextBillNumber,
    defaultDB
  };
})(typeof window !== 'undefined' ? window : globalThis);
