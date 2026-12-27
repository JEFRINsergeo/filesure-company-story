/*
 * FileSure — Company Story
 * Vanilla JavaScript. No dependencies, no build step.
 *
 * Layout of this file:
 *   1. Formatting and parsing helpers (pure)
 *   2. Data model: validation, normalization, anomalies, timeline (pure)
 *   3. Story builder (pure)
 *   4. Chart geometry and tooltip data (pure)
 *   5. Browser rendering and start-up (DOM)
 *
 * The pure functions are exported for Node tests when `module` exists.
 */
(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MINUS = '\u2212';
  const DAY_MS = 86400000;
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const UNIT_DEFS = {
    rupees: { key: 'rupees', label: 'rupees', factor: 1 / 100000, words: ['rupees', 'rupee', 'inr', 'rs', '\u20b9'] },
    lakhs: { key: 'lakhs', label: 'lakhs', factor: 1, words: ['lakhs', 'lakh', 'lac', 'lacs'] },
    crores: { key: 'crores', label: 'crores', factor: 100, words: ['crores', 'crore', 'cr'] }
  };
  const UNIT_ALIASES = {};
  Object.keys(UNIT_DEFS).forEach(function (key) {
    UNIT_DEFS[key].words.forEach(function (word) { UNIT_ALIASES[word] = key; });
  });

  /* ======================================================================
   * 1. Helpers
   * ==================================================================== */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function roundTo(value, digits) {
    const factor = Math.pow(10, digits);
    const r = Math.round((value + Number.EPSILON) * factor) / factor;
    return r === 0 ? 0 : r;
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function cleanString(value) {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  }

  function plural(count, one, many) {
    return count === 1 ? one : (many || one + 's');
  }

  function joinWords(list) {
    const items = list.filter(Boolean);
    if (items.length <= 1) return items.join('');
    if (items.length === 2) return items[0] + ' and ' + items[1];
    return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
  }

  function toFiniteNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
      const text = value.trim().replace(/,/g, '');
      if (text === '') return null;
      const n = Number(text);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  function formatNumber(value, maxDigits) {
    if (value == null || !Number.isFinite(value)) return '\u2014';
    const digits = maxDigits == null ? 2 : maxDigits;
    const rounded = roundTo(value, digits);
    const text = new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(rounded);
    return rounded < 0 ? MINUS + text.replace('-', '') : text;
  }

  function formatLakh(value) {
    if (value == null || !Number.isFinite(value)) return '\u2014';
    const rounded = roundTo(value, 2);
    if (rounded === 0) return '\u20b90 L';
    if (rounded < 0) return MINUS + '\u20b9' + formatNumber(Math.abs(rounded), 2) + ' L';
    return '\u20b9' + formatNumber(rounded, 2) + ' L';
  }

  function formatDeltaLakh(delta) {
    if (delta == null || !Number.isFinite(delta)) return '\u2014';
    const rounded = roundTo(delta, 2);
    if (rounded === 0) return '\u20b90 L';
    return (rounded > 0 ? '+' : MINUS) + '\u20b9' + formatNumber(Math.abs(rounded), 2) + ' L';
  }

  function formatPct(pct, signed) {
    if (pct == null || !Number.isFinite(pct)) return '\u2014';
    const rounded = roundTo(pct, 1);
    const text = formatNumber(Math.abs(rounded), 1) + '%';
    if (rounded < 0) return MINUS + text;
    if (rounded === 0) return '0.0%';
    return (signed === false ? '' : '+') + text;
  }

  function formatDateLong(iso) {
    const p = isoParts(iso);
    return p ? p.day + ' ' + MONTHS_LONG[p.month - 1] + ' ' + p.year : 'Date not available';
  }

  function formatDateShort(iso) {
    const p = isoParts(iso);
    return p ? p.day + ' ' + MONTHS_SHORT[p.month - 1] + ' ' + p.year : 'Date not available';
  }

  function isoParts(iso) {
    if (typeof iso !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return null;
    return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  }

  function buildIsoDate(year, month, day) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
    if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return { iso: year + '-' + pad2(month) + '-' + pad2(day), year: year, month: month, day: day, ts: date.getTime() };
  }

  /**
   * Accepts ISO dates (YYYY-MM-DD) and day-first dates (DD/MM/YYYY).
   * If only the second number can be a month, it is read as MM/DD/YYYY.
   * Returns { iso, ts, format } or null when the date is not valid.
   */
  function parseFilingDate(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!text) return null;
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    if (m) {
      const parsed = buildIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
      return parsed ? Object.assign(parsed, { format: 'iso' }) : null;
    }
    m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(text);
    if (m) {
      let a = Number(m[1]);
      let b = Number(m[2]);
      const year = Number(m[3]);
      let format = 'dmy';
      if (a <= 12 && b > 12) {
        // Only MM/DD/YYYY can be valid here.
        const day = b;
        const month = a;
        const parsed = buildIsoDate(year, month, day);
        return parsed ? Object.assign(parsed, { format: 'mdy' }) : null;
      }
      if (a > 12 && b <= 12) format = 'dmy';
      const parsed = buildIsoDate(year, b, a);
      return parsed ? Object.assign(parsed, { format: format }) : null;
    }
    return null;
  }

  function parseFinancialYear(value) {
    if (typeof value !== 'string') return null;
    const m = /^(\d{4})\s*[-\u2013\/]\s*(\d{2}|\d{4})$/.exec(value.trim());
    if (!m) return null;
    const start = Number(m[1]);
    if (m[2].length === 4) {
      if (Number(m[2]) !== start + 1) return null;
    } else {
      const expected = String(start + 1).slice(-2);
      if (m[2] !== expected) return null;
    }
    const end = start + 1;
    return { start: start, end: end, label: start + '-' + String(end).slice(-2) };
  }

  function fyStartFromIso(iso) {
    const p = isoParts(iso);
    if (!p) return null;
    return p.month >= 4 ? p.year : p.year - 1;
  }

  function normalizeUnit(raw) {
    if (typeof raw !== 'string') return null;
    const text = raw.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
    if (!text) return null;
    return UNIT_ALIASES[text] || null;
  }

  function convertFinancial(rawValue, unitRaw) {
    if (rawValue == null || !Number.isFinite(rawValue)) return { status: 'missing', value: null };
    if (unitRaw == null || unitRaw === '') return { status: 'missing-unit', value: null };
    const key = normalizeUnit(unitRaw);
    if (!key) return { status: 'unsupported-unit', value: null };
    return { status: 'ok', value: roundTo(rawValue * UNIT_DEFS[key].factor, 4) };
  }

  /** Public helper: convert an amount in the given unit to ₹ lakh. */
  function convertToLakh(amount, unitRaw) {
    const n = toFiniteNumber(amount);
    if (n == null) return { status: 'missing', value: null };
    const unit = cleanString(unitRaw);
    return convertFinancial(n, unit);
  }

  function inrToLakh(value) {
    const n = toFiniteNumber(value);
    return n == null ? null : roundTo(n / 100000, 4);
  }

  function marginPct(profit, revenue) {
    if (profit == null || revenue == null || !Number.isFinite(profit) || !Number.isFinite(revenue)) return null;
    if (revenue <= 0) return null;
    return (profit / revenue) * 100;
  }

  function growthPctValue(current, previous) {
    if (current == null || previous == null || !Number.isFinite(current) || !Number.isFinite(previous)) return null;
    if (previous <= 0) return null;
    return ((current - previous) / previous) * 100;
  }

  /** Growth for the dashboard cards, with a reason when it cannot be shown. */
  function computeGrowth(current, previous, previousLabel) {
    const label = previousLabel || 'the prior year';
    if (current == null) return { pct: null, reason: 'No value is available for the latest year.' };
    if (previous == null) return { pct: null, reason: 'No value is available for ' + label + '.' };
    if (previous === 0) return { pct: null, reason: label + ' has a value of zero, so growth cannot be calculated.' };
    if (previous < 0) return { pct: null, reason: label + ' is negative, so percentage growth is not shown.' };
    return { pct: ((current - previous) / previous) * 100, reason: null };
  }

  function flag(code, severity, message) {
    return { code: code, severity: severity, message: message };
  }

  function classifyForm(form) {
    const text = typeof form === 'string' ? form.trim() : '';
    if (!text) return 'other';
    if (/incorporat/i.test(text)) return 'incorporation';
    if (/annual\s*return/i.test(text)) return 'annual-return';
    if (/allotment/i.test(text)) return 'share-allotment';
    if (/loan/i.test(text) && /(register|registered|registration)/i.test(text)) return 'loan-registered';
    if (/loan/i.test(text) && /(repaid|repay|repayment|paid)/i.test(text)) return 'loan-repaid';
    if (/director/i.test(text) && /(left|resign|cease)/i.test(text)) return 'director-left';
    if (/director/i.test(text) && /(join|appoint)/i.test(text)) return 'director-joined';
    if (/account|balance\s*sheet|financial\s*statement/i.test(text)) return 'accounts';
    return 'other';
  }

  function canonicalFiling(raw) {
    const out = {};
    Object.keys(raw).sort().forEach(function (key) {
      const value = raw[key];
      if (key === 'filed') {
        const parsed = parseFilingDate(value);
        out[key] = parsed ? 'date:' + parsed.iso : 'raw:' + String(value);
      } else if (typeof value === 'string') {
        out[key] = 's:' + value.trim();
      } else if (typeof value === 'number') {
        out[key] = 'n:' + (Number.isFinite(value) ? String(value) : 'NaN');
      } else {
        out[key] = 'v:' + JSON.stringify(value === undefined ? null : value);
      }
    });
    return JSON.stringify(out);
  }

  /* ======================================================================
   * 2. Data model
   * ==================================================================== */

  function DataProblem(title, message, hints) {
    this.name = 'DataProblem';
    this.title = title;
    this.message = message;
    this.hints = hints || [];
  }
  DataProblem.prototype = Object.create(Error.prototype);

  function makeAnomaly(type, severity, title, summary, items, handling, refs) {
    return {
      type: type,
      severity: severity,
      title: title,
      summary: summary || '',
      items: items || [],
      handling: handling || '',
      refs: (refs || []).filter(Boolean)
    };
  }

  function compareRecordsAsc(a, b) {
    const av = a.dateValid ? a.dateTs : Infinity;
    const bv = b.dateValid ? b.dateTs : Infinity;
    if (av !== bv) return av - bv;
    return a.index - b.index;
  }

  function compareRecordsDesc(a, b) {
    const av = a.dateValid ? a.dateTs : -Infinity;
    const bv = b.dateValid ? b.dateTs : -Infinity;
    if (av !== bv) return bv - av;
    return b.index - a.index;
  }

  function normalizeFiling(raw, index) {
    const flags = [];
    let id = '';
    const idRaw = raw.id;
    if (typeof idRaw === 'string' && idRaw.trim()) id = idRaw.trim();
    else if (typeof idRaw === 'number' && Number.isFinite(idRaw)) id = String(idRaw);
    const idProvided = Boolean(id);
    if (!id) {
      id = 'REC-' + (index + 1);
      flags.push(flag('missing-id', 'medium', 'Record ' + (index + 1) + ' has no filing ID. The temporary ID ' + id + ' is used.'));
    }

    const formRaw = cleanString(raw.form);
    if (!formRaw) flags.push(flag('missing-form', 'medium', id + ': the filing type is missing. It is shown as “Unknown filing”.'));
    const form = formRaw || 'Unknown filing';
    const type = classifyForm(formRaw);

    const parsedDate = parseFilingDate(raw.filed);
    const dateRaw = raw.filed === undefined || raw.filed === null ? null : String(raw.filed);
    if (!parsedDate) {
      flags.push(flag('invalid-date', 'medium', id + ': the filing date ' + (dateRaw ? '“' + dateRaw + '”' : '(missing)') + ' is not valid. The record is placed at the end of the timeline.'));
    }

    const parsedFy = parseFinancialYear(raw.financial_year);
    const fyRaw = raw.financial_year === undefined || raw.financial_year === null || raw.financial_year === '' ? null : String(raw.financial_year);
    if (fyRaw !== null && !parsedFy) {
      flags.push(flag('invalid-fy', 'medium', id + ': the financial year “' + fyRaw + '” is not in the expected YYYY-YY format.'));
    }

    const unitRaw = cleanString(raw.unit);
    const unitKey = normalizeUnit(raw.unit);

    return {
      index: index,
      id: id,
      idProvided: idProvided,
      formRaw: formRaw,
      form: form,
      type: type,
      dateRaw: dateRaw,
      dateIso: parsedDate ? parsedDate.iso : null,
      dateTs: parsedDate ? parsedDate.ts : null,
      dateFormat: parsedDate ? parsedDate.format : null,
      dateValid: Boolean(parsedDate),
      fyRaw: fyRaw,
      fyLabel: parsedFy ? parsedFy.label : null,
      fyStart: parsedFy ? parsedFy.start : null,
      fyValid: Boolean(parsedFy),
      unitRaw: unitRaw,
      unitKey: unitKey,
      note: cleanString(raw.note),
      isRevised: typeof raw.note === 'string' && /revis/i.test(raw.note),
      raw: raw,
      flags: flags,
      role: null,
      supersededBy: null,
      duplicateCount: 0,
      revenueRaw: toFiniteNumber(raw.revenue),
      profitRaw: toFiniteNumber(raw.profit),
      revenueStatus: null,
      profitStatus: null,
      revenueLakh: null,
      profitLakh: null,
      capitalLakh: inrToLakh(raw.capital_inr),
      raisedLakh: inrToLakh(raw.raised_inr),
      loanLakh: inrToLakh(raw.amount_inr)
    };
  }

  function accountsValuePhrase(rec) {
    let revenue;
    if (rec.revenueStatus === 'ok') revenue = formatLakh(rec.revenueLakh) + ' revenue';
    else if (rec.revenueStatus === 'missing') revenue = 'no revenue figure';
    else revenue = 'a revenue figure that cannot be converted';
    let profit;
    if (rec.profitStatus === 'ok') {
      profit = rec.profitLakh < 0 ? 'a loss of ' + formatLakh(Math.abs(rec.profitLakh)) : 'a profit of ' + formatLakh(rec.profitLakh);
    } else if (rec.profitStatus === 'missing') profit = 'no profit figure';
    else profit = 'a profit figure that cannot be converted';
    return 'reported ' + revenue + ' and ' + profit;
  }

  function rawFactsText(rec) {
    const bits = [rec.form];
    if (rec.fyLabel) bits.push('FY ' + rec.fyLabel);
    if (rec.revenueRaw != null) bits.push('revenue ' + formatNumber(rec.revenueRaw, 2) + (rec.unitRaw ? ' ' + rec.unitRaw : ''));
    if (rec.profitRaw != null) bits.push('profit ' + formatNumber(rec.profitRaw, 2) + (rec.unitRaw ? ' ' + rec.unitRaw : ''));
    return bits.join(', ');
  }

  function buildModel(data) {
    let root = data;
    if (Array.isArray(root)) root = { filings: root };
    if (!isPlainObject(root)) {
      throw new DataProblem('The filings file is not a JSON object', 'The file must contain a JSON object with a “company” name and a “filings” list.', ['Open data/filings.json and check that the top level is an object: { "company": "…", "filings": [ … ] }.', 'Correct the file and reload this page.']);
    }
    if (!Object.prototype.hasOwnProperty.call(root, 'filings')) {
      throw new DataProblem('The filings file has no filings list', 'The required property “filings” is missing, so there are no records to show.', ['Add a “filings” array to data/filings.json.', 'Each item in the array must be a filing record.']);
    }
    if (!Array.isArray(root.filings)) {
      throw new DataProblem('The “filings” property is not a list', 'The “filings” property must be an array of filing records.', ['Change “filings” in data/filings.json to an array: "filings": [ … ].']);
    }

    const companyName = cleanString(root.company);
    const note = cleanString(root.note);
    const company = { name: companyName || 'Company name not provided', nameMissing: !companyName, note: note };
    const filings = root.filings;

    if (filings.length === 0) {
      return {
        ok: true, empty: true, company: company,
        counts: { raw: 0, unique: 0, duplicates: 0, malformed: 0, primaryAccounts: 0, supersededAccounts: 0 }
      };
    }

    const anomalies = [];
    const allRecords = [];
    const malformedEntries = [];
    filings.forEach(function (raw, index) {
      if (!isPlainObject(raw)) {
        malformedEntries.push(index + 1);
        return;
      }
      allRecords.push(normalizeFiling(raw, index));
    });

    /* ---- Duplicate detection by filing ID ---- */
    const byId = new Map();
    allRecords.forEach(function (rec) {
      if (!byId.has(rec.id)) byId.set(rec.id, []);
      byId.get(rec.id).push(rec);
    });
    const uniqueRecords = [];
    let duplicateCount = 0;
    byId.forEach(function (group) {
      const first = group[0];
      uniqueRecords.push(first);
      if (group.length < 2) return;
      duplicateCount += group.length - 1;
      first.duplicateCount = group.length - 1;
      const firstCanon = canonicalFiling(first.raw);
      const details = group.map(function (rec) {
        return { rec: rec, identical: canonicalFiling(rec.raw) === firstCanon };
      });
      const allSame = details.every(function (d) { return d.identical; });
      first.flags.push(allSame
        ? flag('duplicate-collapsed', 'medium', first.id + ': ' + (group.length - 1) + ' identical duplicate record' + (group.length > 2 ? 's were' : ' was') + ' collapsed into one.')
        : flag('duplicate-conflict', 'high', first.id + ': a duplicate ID has different content. The first record is kept; review the conflict.'));

      const items = [];
      items.push(group.length + ' records share the ID ' + first.id + ' (file positions: ' + group.map(function (r) { return r.index + 1; }).join(', ') + ').');
      const dateList = group.map(function (r) { return r.dateRaw ? '“' + r.dateRaw + '”' : '(missing)'; }).join(' and ');
      items.push('Dates as written: ' + dateList + '. ' + (allSame
        ? 'After date normalization' + (first.dateIso ? ' (' + first.dateIso + ')' : '') + ', every field in the records is identical.'
        : 'After date normalization, the records still differ in content.'));
      if (allSame) {
        items.push('Record content: ' + rawFactsText(first) + '.');
      } else {
        details.forEach(function (d, i) {
          items.push((i === 0 ? 'Record kept: ' : 'Duplicate ' + i + ': ') + rawFactsText(d.rec) + '.');
        });
      }
      anomalies.push(makeAnomaly(
        'duplicate', allSame ? 'medium' : 'high',
        (allSame ? 'Duplicate filing ID ' : 'Conflicting duplicate filing ID ') + first.id,
        allSame
          ? 'ID ' + first.id + ' appears ' + group.length + ' times in the file. The records hold the same data; only the date format is different.'
          : 'ID ' + first.id + ' appears ' + group.length + ' times in the file with different content.',
        items,
        allSame
          ? 'The duplicate is counted once. ' + first.id + ' appears once in the timeline and once in the yearly series. The overview shows both the file count and the unique count.'
          : 'The first record is kept. The later record with the same ID is left out of the timeline and the series. The conflict is listed here for manual review.',
        [first.id]
      ));
    });

    /* ---- Accounts filings: group by financial year, select primary ---- */
    const accountsGroups = new Map();
    const unlinkedAccounts = [];
    const financialIssues = [];
    const revisionGroups = [];

    uniqueRecords.forEach(function (rec) {
      if (rec.type !== 'accounts') return;
      if (!rec.fyValid) {
        rec.role = 'unlinked';
        rec.flags.push(flag('accounts-missing-fy', 'high', rec.id + ': the accounts filing has no valid financial year, so it is not placed in the yearly series.'));
        unlinkedAccounts.push(rec);
        return;
      }
      if (!accountsGroups.has(rec.fyStart)) accountsGroups.set(rec.fyStart, []);
      accountsGroups.get(rec.fyStart).push(rec);
    });

    const orderedGroupFys = Array.from(accountsGroups.keys()).sort(function (a, b) { return a - b; });
    orderedGroupFys.forEach(function (fyStart) {
      const group = accountsGroups.get(fyStart);
      let primary;
      if (group.length === 1) {
        primary = group[0];
      } else {
        const revised = group.filter(function (r) { return r.isRevised; });
        const pool = (revised.length ? revised : group).slice().sort(compareRecordsDesc);
        primary = pool[0];
      }
      group.forEach(function (rec) {
        rec.role = rec === primary ? 'primary' : 'superseded';
        if (rec !== primary) rec.supersededBy = primary.id;
        const rev = convertFinancial(rec.revenueRaw, rec.unitRaw);
        const prof = convertFinancial(rec.profitRaw, rec.unitRaw);
        rec.revenueStatus = rev.status;
        rec.revenueLakh = rev.value;
        rec.profitStatus = prof.status;
        rec.profitLakh = prof.value;
        [['revenue', rev.status, rec.revenueRaw], ['profit', prof.status, rec.profitRaw]].forEach(function (row) {
          const metric = row[0], status = row[1], rawValue = row[2];
          if (status === 'ok') return;
          let message;
          if (status === 'missing') message = rec.id + ': ' + metric + ' is not reported. It is shown as a gap, not as zero.';
          else if (status === 'missing-unit') message = rec.id + ': the unit is not stated, so ' + metric + ' (' + formatNumber(rawValue) + ') cannot be converted to ₹ lakh.';
          else message = rec.id + ': the unit “' + rec.unitRaw + '” is not supported, so ' + metric + ' cannot be converted to ₹ lakh.';
          rec.flags.push(flag(status === 'unsupported-unit' ? 'unsupported-unit' : 'missing-value', status === 'unsupported-unit' ? 'high' : 'medium', message));
          financialIssues.push({ id: rec.id, fy: rec.fyLabel, metric: metric, status: status, unitRaw: rec.unitRaw, rawValue: rawValue });
        });
      });

      if (group.length > 1) {
        const ordered = group.slice().sort(compareRecordsAsc);
        const hasRevised = group.some(function (r) { return r.isRevised; });
        const revisedUsed = hasRevised && primary.isRevised;
        const superseded = group.filter(function (r) { return r !== primary; });
        const items = ordered.map(function (r) {
          let line = r.id + ' — filed ' + (r.dateValid ? formatDateLong(r.dateIso) : 'a date that is not valid') + ': ' + accountsValuePhrase(r);
          if (r.isRevised) line += ', marked “Revised”';
          line += r === primary ? ' — used as the primary record.' : ' — superseded.';
          return line;
        });
        const earlier = ordered.filter(function (r) { return r !== primary; }).pop() || null;
        if (earlier && earlier.revenueStatus === 'ok' && primary.revenueStatus === 'ok') {
          let diff = 'Revised filing minus the earlier filing: revenue ' + formatDeltaLakh(primary.revenueLakh - earlier.revenueLakh);
          if (earlier.profitStatus === 'ok' && primary.profitStatus === 'ok') diff += ', profit ' + formatDeltaLakh(primary.profitLakh - earlier.profitLakh);
          items.push(diff + '.');
        }
        const supersededIds = superseded.map(function (r) { return r.id; });
        const title = (hasRevised ? 'Revised accounts for FY ' : 'Multiple accounts filings for FY ') + primary.fyLabel + ' (' + joinWords(ordered.map(function (r) { return r.id; })) + ')';
        const summary = group.length + ' accounts filings exist for FY ' + primary.fyLabel + '. ' + primary.id + (primary.isRevised ? ' is marked “Revised” and is' : ' is') + ' used as the primary record' + (revisedUsed ? '; the earlier filing is kept for transparency.' : '.');
        const handling = primary.id + ' is used in the dashboard, charts and story for FY ' + primary.fyLabel + '. ' + (supersededIds.length ? joinWords(supersededIds) + ' remain' : 'Earlier records remain') + ' in the timeline with a “Superseded” badge. No figures are merged or changed.';
        anomalies.push(makeAnomaly('revised', revisedUsed ? 'info' : 'high', title, summary, items, handling, ordered.map(function (r) { return r.id; })));
        revisionGroups.push({ fy: primary.fyLabel, fyStart: fyStart, records: ordered, primary: primary, superseded: superseded });
      }
    });

    if (financialIssues.length) {
      const items = financialIssues.map(function (issue) {
        if (issue.status === 'missing') return issue.id + (issue.fy ? ' (FY ' + issue.fy + ')' : '') + ': ' + issue.metric + ' is not reported.';
        if (issue.status === 'missing-unit') return issue.id + (issue.fy ? ' (FY ' + issue.fy + ')' : '') + ': the unit is not stated for ' + issue.metric + ' (' + formatNumber(issue.rawValue) + ').';
        return issue.id + (issue.fy ? ' (FY ' + issue.fy + ')' : '') + ': the unit “' + issue.unitRaw + '” is not supported for ' + issue.metric + '.';
      });
      const hasUnsupported = financialIssues.some(function (i) { return i.status === 'unsupported-unit'; });
      anomalies.push(makeAnomaly('financial-data', hasUnsupported ? 'high' : 'medium', 'Financial values that cannot be shown',
        financialIssues.length + ' financial value' + (financialIssues.length === 1 ? ' cannot' : 's cannot') + ' be converted to ₹ lakh.',
        items,
        'These values are left empty. Charts show a gap for the affected metric and never use zero as a substitute. The records stay in the timeline with a flag.',
        financialIssues.map(function (i) { return i.id; })));
    }

    if (unlinkedAccounts.length) {
      anomalies.push(makeAnomaly('record-issue', 'high', 'Accounts filings without a valid financial year',
        unlinkedAccounts.length + ' accounts filing' + (unlinkedAccounts.length === 1 ? ' has' : 's have') + ' no usable financial year and cannot be placed in the yearly series.',
        unlinkedAccounts.map(function (r) { return r.id + ': financial year ' + (r.fyRaw ? '“' + r.fyRaw + '”' : '(missing)') + '.'; }),
        'These records stay in the timeline with a flag. They are not plotted in the charts and do not affect any financial figure.',
        unlinkedAccounts.map(function (r) { return r.id; })));
    }

    /* ---- Yearly series, including gaps for missing years ---- */
    const fyStarts = [];
    uniqueRecords.forEach(function (rec) {
      if (rec.fyValid && fyStarts.indexOf(rec.fyStart) === -1) fyStarts.push(rec.fyStart);
    });
    fyStarts.sort(function (a, b) { return a - b; });

    const primaryAccountsByFy = new Map();
    orderedGroupFys.forEach(function (fyStart) {
      const primary = (accountsGroups.get(fyStart) || []).find(function (r) { return r.role === 'primary'; });
      if (primary) primaryAccountsByFy.set(fyStart, primary);
    });

    const series = [];
    const missingYears = [];
    if (fyStarts.length) {
      for (let y = fyStarts[0]; y <= fyStarts[fyStarts.length - 1]; y++) {
        const fyLabel = y + '-' + String(y + 1).slice(-2);
        const primary = primaryAccountsByFy.get(y) || null;
        const superseded = primary ? (accountsGroups.get(y) || []).filter(function (r) { return r.role === 'superseded'; }) : [];
        const entry = {
          fyStart: y,
          fy: fyLabel,
          shortFy: fyLabel.slice(2),
          primary: primary,
          superseded: superseded,
          hasAccounts: Boolean(primary),
          revenueStatus: primary ? primary.revenueStatus : 'no-accounts',
          profitStatus: primary ? primary.profitStatus : 'no-accounts',
          revenueLakh: primary ? primary.revenueLakh : null,
          profitLakh: primary ? primary.profitLakh : null,
          unitKey: primary ? primary.unitKey : null,
          unitRaw: primary ? primary.unitRaw : null,
          marginPct: primary ? marginPct(primary.profitLakh, primary.revenueLakh) : null,
          flags: [],
          movement: null,
          scaleSuspicion: null
        };
        series.push(entry);
      }
    }

    series.forEach(function (entry, i) {
      if (entry.primary) return;
      missingYears.push(entry.fy);
      entry.flags.push(flag('missing-year', 'medium', 'No accounts filing on record for FY ' + entry.fy + '.'));
      const prior = series.slice(0, i).reverse().find(function (e) { return e.primary; }) || null;
      const next = series.slice(i + 1).find(function (e) { return e.primary; }) || null;
      let summary = 'No accounts filing is on record for FY ' + entry.fy + '.';
      if (prior && next) {
        summary += ' The nearest accounts records are FY ' + prior.fy + ' (' + prior.primary.id + ') before and FY ' + next.fy + ' (' + next.primary.id + ') after.';
      }
      const items = ['Expected period: 1 April ' + entry.fyStart + ' to 31 March ' + (entry.fyStart + 1) + '.'];
      const otherFilings = uniqueRecords.filter(function (r) { return r.fyValid && r.fyStart === entry.fyStart; });
      if (otherFilings.length) {
        items.push('Other filings for FY ' + entry.fy + ' in the file: ' + otherFilings.map(function (r) { return r.form + ' (' + r.id + ')'; }).join(', ') + '. These do not contain financial results.');
      } else {
        items.push('No other filing in the file is linked to FY ' + entry.fy + '.');
      }
      anomalies.push(makeAnomaly('missing-year', 'medium', 'No accounts filing for FY ' + entry.fy, summary, items,
        'FY ' + entry.fy + ' appears as a gap in the charts and is left empty in the revenue movement table. It is not treated as zero, and a one-year change across the gap is not calculated.', []));
    });

    /* ---- Loan order check ---- */
    const loanPairs = [];
    const loanRegs = uniqueRecords.filter(function (r) { return r.type === 'loan-registered'; });
    const loanRepays = uniqueRecords.filter(function (r) { return r.type === 'loan-repaid'; });
    loanRepays.forEach(function (repay) {
      const lender = cleanString(repay.raw.lender);
      const amount = repay.loanLakh;
      let candidates = loanRegs.filter(function (reg) {
        if (reg === repay) return false;
        const regLender = cleanString(reg.raw.lender);
        const sameLender = lender && regLender ? lender.toLowerCase() === regLender.toLowerCase() : false;
        const bothAmounts = amount != null && reg.loanLakh != null;
        if (bothAmounts) return sameLender && Math.abs(amount - reg.loanLakh) < 0.0001;
        return sameLender;
      });
      if (!candidates.length && loanRegs.length === 1) candidates = loanRegs.slice();
      candidates.forEach(function (reg) {
        if (!reg.dateValid || !repay.dateValid) return;
        if (repay.dateTs < reg.dateTs) {
          const days = Math.round((reg.dateTs - repay.dateTs) / DAY_MS);
          loanPairs.push({ repay: repay, reg: reg, days: days, lender: lender || cleanString(reg.raw.lender), amountLakh: amount != null ? amount : reg.loanLakh });
          repay.flags.push(flag('loan-order', 'high', repay.id + ': the repayment date (' + formatDateLong(repay.dateIso) + ') is before the loan registration date (' + reg.id + ', ' + formatDateLong(reg.dateIso) + ').'));
        }
      });
    });
    if (loanPairs.length) {
      const items = loanPairs.map(function (p) {
        const amt = p.amountLakh != null ? ' of ' + formatLakh(p.amountLakh) : '';
        const lendTo = p.lender ? ' to ' + p.lender : '';
        const lendFrom = p.lender ? ' from ' + p.lender : '';
        return p.repay.id + ' records a loan repayment' + amt + lendTo + ' on ' + formatDateLong(p.repay.dateIso) + '. ' + p.reg.id + ' records the matching loan registration' + amt + lendFrom + ' on ' + formatDateLong(p.reg.dateIso) + ' — ' + p.days + ' days later.';
      });
      anomalies.push(makeAnomaly('loan-order', 'high', 'Loan repayment dated before loan registration',
        loanPairs.length === 1 ? 'A loan repayment record is dated before the matching loan registration record.' : loanPairs.length + ' loan repayment records are dated before their matching registration records.',
        items,
        'Both records keep the dates written in the file and appear in the timeline in date order. The order is flagged for verification. The app does not change either date and makes no claim about whether a payment took place.',
        loanPairs.reduce(function (acc, p) { acc.push(p.repay.id, p.reg.id); return acc; }, [])));
    }

    /* ---- Scale check: a unit label that does not fit its neighbours ---- */
    const scaleSuspicions = [];
    for (let i = 1; i < series.length - 1; i++) {
      const prev = series[i - 1], curr = series[i], next = series[i + 1];
      if (!curr.primary || curr.revenueStatus !== 'ok') continue;
      if (!(curr.unitKey === 'lakhs' || curr.unitKey === 'rupees')) continue;
      if (!prev.primary || prev.revenueStatus !== 'ok' || !next.primary || next.revenueStatus !== 'ok') continue;
      if (!(curr.revenueLakh > 0)) continue;
      if (!(prev.revenueLakh >= 10 * curr.revenueLakh && next.revenueLakh >= 10 * curr.revenueLakh)) continue;
      const altRev = curr.unitKey === 'lakhs' ? roundTo(curr.revenueLakh * 100, 4) : null;
      const altProfit = curr.unitKey === 'lakhs' && curr.profitStatus === 'ok' && curr.profitLakh != null ? roundTo(curr.profitLakh * 100, 4) : null;
      const suspicion = {
        fy: curr.fy, id: curr.primary.id, unitRaw: curr.primary.unitRaw,
        prevFy: prev.fy, nextFy: next.fy, prevId: prev.primary.id, nextId: next.primary.id,
        prevRevenueLakh: prev.revenueLakh, nextRevenueLakh: next.revenueLakh,
        prevMargin: prev.marginPct, currMargin: curr.marginPct, nextMargin: next.marginPct,
        altRevenueLakh: altRev, altProfitLakh: altProfit,
        altRevenueGrowthPct: altRev != null ? growthPctValue(next.revenueLakh, altRev) : null,
        altProfitGrowthPct: altProfit != null && next.profitStatus === 'ok' ? growthPctValue(next.profitLakh, altProfit) : null
      };
      curr.scaleSuspicion = suspicion;
      scaleSuspicions.push(suspicion);
      const msg = curr.primary.id + ': labelled “' + curr.primary.unitRaw + '”, but revenue (' + formatLakh(curr.revenueLakh) + ') is less than one-tenth of both FY ' + prev.fy + ' (' + formatLakh(prev.revenueLakh) + ') and FY ' + next.fy + ' (' + formatLakh(next.revenueLakh) + '). The unit label is probably wrong. The app keeps the reported values.';
      curr.primary.flags.push(flag('scale-suspicion', 'high', msg));
      curr.flags.push(flag('scale-suspicion', 'high', msg));
    }

    /* ---- Year-on-year revenue movements ---- */
    const movements = [];
    let reportedSoFar = 0;
    series.forEach(function (entry, i) {
      const row = { fy: entry.fy, fyStart: entry.fyStart, revenue: entry.revenueStatus === 'ok' ? entry.revenueLakh : null, status: 'missing', pct: null, note: '' };
      if (!entry.primary) {
        entry.movement = { status: 'missing', pct: null, reason: null };
        row.status = 'missing';
        row.note = 'No accounts filing on record. Not treated as zero.';
        movements.push(row);
        return;
      }
      if (entry.revenueStatus === 'ok') reportedSoFar += 1;
      if (i === 0) {
        entry.movement = { status: 'base', pct: null };
        row.status = 'base';
        row.note = 'First financial year in the records.';
        movements.push(row);
        return;
      }
      const prev = series[i - 1];
      if (entry.revenueStatus !== 'ok') {
        entry.movement = { status: 'unavailable', pct: null, reason: 'Revenue for this year is not available, so a change cannot be calculated.' };
      } else if (!prev.primary) {
        entry.movement = { status: 'unavailable', pct: null, reason: 'A one-year change cannot be calculated because FY ' + prev.fy + ' has no accounts filing.' };
      } else if (prev.revenueStatus !== 'ok' || prev.revenueLakh == null) {
        entry.movement = { status: 'unavailable', pct: null, reason: 'FY ' + prev.fy + ' has no usable revenue figure, so a change cannot be calculated.' };
      } else if (!(prev.revenueLakh > 0)) {
        entry.movement = { status: 'unavailable', pct: null, reason: 'FY ' + prev.fy + ' revenue is zero or negative, so a percentage change is not meaningful.' };
      } else {
        const pct = ((entry.revenueLakh - prev.revenueLakh) / prev.revenueLakh) * 100;
        let status;
        if (pct >= 1000 || pct <= -90) status = 'extreme';
        else if (Math.abs(pct) >= 50) status = reportedSoFar <= 3 ? 'early-growth' : 'sharp';
        else status = 'normal';
        entry.movement = {
          status: status, pct: pct, prevFy: prev.fy, prevValue: prev.revenueLakh,
          prevUnitKey: prev.unitKey, currUnitKey: entry.unitKey,
          unitChanged: prev.unitKey !== entry.unitKey, reportedYearNumber: reportedSoFar
        };
        if (status === 'sharp' || status === 'extreme') {
          entry.flags.push(flag(status === 'extreme' ? 'movement-extreme' : 'movement-sharp', status === 'extreme' ? 'high' : 'medium',
            'FY ' + entry.fy + ': revenue changed ' + formatPct(pct, true) + ' from FY ' + prev.fy + ' (as reported).'));
        }
      }
      const mv = entry.movement;
      row.status = mv.status;
      row.pct = mv.pct;
      if (mv.status === 'base') row.note = 'First financial year in the records.';
      else if (mv.status === 'unavailable') row.note = mv.reason;
      else if (mv.status === 'normal') row.note = 'Within the normal range.';
      else if (mv.status === 'early-growth') row.note = 'Early growth from a small base. Shown for context; not treated as an anomaly.';
      else if (mv.status === 'sharp' || mv.status === 'extreme') {
        let note = mv.status === 'extreme' ? 'Flagged: extreme change.' : 'Flagged: sharp change after the early years.';
        if (mv.unitChanged) {
          note += ' The unit changes from ' + (UNIT_DEFS[mv.prevUnitKey] ? UNIT_DEFS[mv.prevUnitKey].label : 'another unit') + ' to ' + (UNIT_DEFS[mv.currUnitKey] ? UNIT_DEFS[mv.currUnitKey].label : 'another unit') + '.';
        }
        if (entry.scaleSuspicion) note += ' The unit label looks inconsistent.';
        else if (prev && prev.scaleSuspicion) note += ' The comparison base (FY ' + prev.fy + ') is flagged for a unit-label problem.';
        row.note = note;
      }
      movements.push(row);
    });

    const flaggedMovements = series.filter(function (e) { return e.movement && (e.movement.status === 'sharp' || e.movement.status === 'extreme'); });
    if (flaggedMovements.length) {
      const items = flaggedMovements.map(function (entry) {
        const mv = entry.movement;
        const index = series.indexOf(entry);
        const prev = index > 0 ? series[index - 1] : null;
        const dir = mv.pct > 0 ? 'rose' : 'fell';
        let text = 'FY ' + entry.fy + ': revenue ' + dir + ' ' + formatNumber(Math.abs(mv.pct), 1) + '% from ' + formatLakh(mv.prevValue) + ' in FY ' + mv.prevFy + ' to ' + formatLakh(entry.revenueLakh) + ' (as reported).';
        if (mv.unitChanged) {
          const prevUnit = UNIT_DEFS[mv.prevUnitKey] ? UNIT_DEFS[mv.prevUnitKey].label : 'another unit';
          const currUnit = UNIT_DEFS[mv.currUnitKey] ? UNIT_DEFS[mv.currUnitKey].label : (entry.unitRaw || 'another unit');
          const rawNote = entry.primary.revenueRaw != null && mv.currUnitKey !== 'lakhs' ? ' (' + formatNumber(entry.primary.revenueRaw, 2) + ' ' + entry.unitRaw + ')' : '';
          text += ' This filing reports in ' + currUnit + rawNote + '; the prior year reports in ' + prevUnit + '.';
        }
        if (mv.status === 'extreme') {
          if (entry.scaleSuspicion) text += ' The change is extreme, and the FY ' + entry.fy + ' unit label looks inconsistent (see the next item).';
          else if (prev && prev.scaleSuspicion) text += ' The comparison base (FY ' + prev.fy + ') is flagged for a unit-label problem, so this growth figure is not reliable.';
          else text += ' This is an extreme change and is flagged for review.';
        }
        if (mv.status === 'extreme' && prev && prev.scaleSuspicion && prev.scaleSuspicion.altRevenueLakh != null) {
          const sc = prev.scaleSuspicion;
          text += ' Hypothetical check: if FY ' + prev.fy + ' were read in crores (' + formatLakh(sc.altRevenueLakh) + ' revenue' + (sc.altProfitLakh != null ? ', ' + formatLakh(sc.altProfitLakh) + ' profit' : '') + '), revenue growth to FY ' + entry.fy + ' would be ' + formatPct(sc.altRevenueGrowthPct, true) + (sc.altProfitGrowthPct != null ? ' and profit growth ' + formatPct(sc.altProfitGrowthPct, true) : '') + '. This reading is not applied anywhere in the app.';
        }
        return text;
      });
      const extremeCount = flaggedMovements.filter(function (e) { return e.movement.status === 'extreme'; }).length;
      let summary = 'Revenue changed by 50% or more in ' + flaggedMovements.length + ' ' + plural(flaggedMovements.length, 'year') + ' after the first three reported years.';
      if (extremeCount) summary += ' ' + extremeCount + ' of these ' + plural(extremeCount, 'change') + (extremeCount === 1 ? ' is' : ' are') + ' extreme (a rise of 1,000% or more, or a fall of 90% or more).';
      anomalies.push(makeAnomaly('revenue-movements', extremeCount ? 'high' : 'medium', 'Unusual revenue movements (' + flaggedMovements.map(function (e) { return 'FY ' + e.fy; }).join(', ') + ')',
        summary, items,
        'Every calculation uses the reported values. Affected years are marked with an amber dot in the charts and with warnings on the dashboard. The app does not guess a corrected figure; any alternative reading is labelled hypothetical and is not used.',
        flaggedMovements.map(function (e) { return e.primary.id; })));
    }

    scaleSuspicions.forEach(function (sc) {
      const entry = series.find(function (e) { return e.scaleSuspicion === sc; });
      const items = [];
      items.push('Reported values: revenue ' + formatLakh(entry.revenueLakh) + (entry.profitStatus === 'ok' ? ' and profit ' + formatLakh(entry.profitLakh) : '') + ', with the unit label “' + sc.unitRaw + '”.');
      items.push('Nearby years: FY ' + sc.prevFy + ' (' + sc.prevId + ') had revenue ' + formatLakh(sc.prevRevenueLakh) + '; FY ' + sc.nextFy + ' (' + sc.nextId + ') had revenue ' + formatLakh(sc.nextRevenueLakh) + '. The FY ' + sc.fy + ' figure is less than one-tenth of both.');
      items.push('Profit margins: FY ' + sc.prevFy + ' ' + formatPct(sc.prevMargin, false) + ', FY ' + sc.fy + ' ' + formatPct(sc.currMargin, false) + ', FY ' + sc.nextFy + ' ' + formatPct(sc.nextMargin, false) + '. A unit change scales revenue and profit equally, so the margin does not change. Similar margins are consistent with a unit-label error. They do not prove one.');
      if (sc.altRevenueLakh != null) {
        items.push('If the same numbers are read in crores, they become ' + formatLakh(sc.altRevenueLakh) + ' revenue' + (sc.altProfitLakh != null ? ' and ' + formatLakh(sc.altProfitLakh) + ' profit' : '') + '. Revenue growth to FY ' + sc.nextFy + ' would then be ' + formatPct(sc.altRevenueGrowthPct, true) + (sc.altProfitGrowthPct != null ? ' (profit growth ' + formatPct(sc.altProfitGrowthPct, true) + ')' : '') + '.');
      }
      anomalies.push(makeAnomaly('unit-suspicion', 'high', 'FY ' + sc.fy + ' unit label looks inconsistent (' + sc.id + ')',
        'Filing ' + sc.id + ' is labelled “' + sc.unitRaw + '”, but its revenue is far below both the previous and the next year. The figures fit a filing in crores. The app does not change the label.',
        items,
        'The filing stays in the series as reported (' + formatLakh(entry.revenueLakh) + ' revenue' + (entry.profitStatus === 'ok' ? ', ' + formatLakh(entry.profitLakh) + ' profit' : '') + ') and is marked with an amber dot and a flag. Verify the unit with the original filing. Hypothetical values are shown here only and are not used in any calculation.',
        [sc.id, sc.prevId, sc.nextId]));
    });

    /* ---- Mixed units ---- */
    const unitUsage = new Map();
    uniqueRecords.forEach(function (rec) {
      if (rec.type !== 'accounts') return;
      const key = rec.unitKey || ('unknown:' + (rec.unitRaw || '(missing)'));
      if (!unitUsage.has(key)) unitUsage.set(key, []);
      unitUsage.get(key).push(rec);
    });
    const knownUnitKeys = ['rupees', 'lakhs', 'crores'].filter(function (k) { return unitUsage.has(k); });
    const unknownUnitKeys = Array.from(unitUsage.keys()).filter(function (k) { return k.indexOf('unknown:') === 0; });
    const unitsUsed = knownUnitKeys.map(function (key) {
      const recs = unitUsage.get(key);
      return { key: key, label: UNIT_DEFS[key].label, count: recs.length, ids: recs.map(function (r) { return r.id; }) };
    });
    if (unitUsage.size > 0) {
      const items = [];
      knownUnitKeys.forEach(function (key) {
        const recs = unitUsage.get(key);
        const sample = recs.find(function (r) { return r.revenueStatus === 'ok' && r.revenueRaw != null; }) || null;
        let line = UNIT_DEFS[key].label + ': ' + recs.length + ' ' + plural(recs.length, 'filing') + ' (' + recs.map(function (r) { return r.id; }).join(', ') + ').';
        if (sample) {
          const op = key === 'rupees' ? '÷ 100,000' : key === 'crores' ? '× 100' : '× 1';
          line += ' Example: revenue ' + formatNumber(sample.revenueRaw, 2) + ' ' + sample.unitRaw + ' ' + op + ' = ' + formatLakh(sample.revenueLakh) + '.';
        }
        items.push(line);
      });
      unknownUnitKeys.forEach(function (key) {
        const recs = unitUsage.get(key);
        items.push((recs[0].unitRaw || 'No unit') + ': ' + recs.length + ' ' + plural(recs.length, 'filing') + ' (' + recs.map(function (r) { return r.id; }).join(', ') + '). Not supported; excluded from the charts and flagged.');
      });
      if (scaleSuspicions.length) {
        items.push('The filing labelled “' + scaleSuspicions[0].unitRaw + '” (' + scaleSuspicions.map(function (s) { return s.id; }).join(', ') + ') has a scale that does not fit the label. It is flagged separately and is not corrected.');
      }
      const totalUnits = knownUnitKeys.length + unknownUnitKeys.length;
      const labels = knownUnitKeys.map(function (k) { return UNIT_DEFS[k].label; }).concat(unknownUnitKeys.map(function (k) { const recs = unitUsage.get(k); return '“' + (recs[0].unitRaw || 'no unit') + '”'; }));
      anomalies.push(makeAnomaly('mixed-units', 'info', 'Mixed financial units in accounts filings',
        totalUnits > 1 ? 'Accounts filings in this file use ' + totalUnits + ' different units: ' + joinWords(labels) + '. Every value is converted to ₹ lakh before comparison.' : 'Accounts filings use one unit: ' + labels.join('') + '.',
        items,
        'Each filing is converted with its own unit: rupees ÷ 100,000, lakhs × 1, crores × 100. A missing or unsupported unit stops conversion for that filing and is flagged; it is never guessed.',
        Array.from(unitUsage.values()).reduce(function (acc, list) { return acc.concat(list.map(function (r) { return r.id; })); }, [])));
    }

    if (malformedEntries.length) {
      anomalies.push(makeAnomaly('record-issue', 'medium', 'Malformed records skipped',
        malformedEntries.length + ' ' + plural(malformedEntries.length, 'entry', 'entries') + ' in the filings list ' + (malformedEntries.length === 1 ? 'is' : 'are') + ' not a filing object and ' + (malformedEntries.length === 1 ? 'was' : 'were') + ' skipped.',
        ['File positions skipped: ' + malformedEntries.join(', ') + '.'],
        'Skipped entries are counted in the file total and listed here. They do not appear in the timeline or the charts.', []));
    }

    /* ---- Timeline: dated filings and gap markers ---- */
    const timeline = [];
    uniqueRecords.forEach(function (rec) {
      timeline.push({
        kind: 'filing', id: rec.id, type: rec.type, title: eventTitle(rec),
        dateIso: rec.dateIso, dateRaw: rec.dateRaw, dateFormat: rec.dateFormat, dateValid: rec.dateValid,
        sortTs: rec.dateValid ? rec.dateTs : Infinity, order: rec.index, record: rec
      });
    });
    series.forEach(function (entry) {
      if (entry.primary) return;
      const iso = (entry.fyStart + 1) + '-03-31';
      timeline.push({
        kind: 'gap', id: 'GAP-' + entry.fy, type: 'gap', title: 'No accounts filing for FY ' + entry.fy,
        dateIso: iso, dateRaw: null, dateFormat: 'iso', dateValid: true,
        sortTs: Date.UTC(entry.fyStart + 1, 2, 31), order: 1e9 + entry.fyStart, record: null, fy: entry.fy, fyStart: entry.fyStart
      });
    });
    timeline.sort(function (a, b) {
      if (a.sortTs !== b.sortTs) return a.sortTs < b.sortTs ? -1 : 1;
      return a.order - b.order;
    });

    /* ---- Records with missing or invalid fields ---- */
    const fieldIssueCodes = ['invalid-date', 'invalid-fy', 'missing-id', 'missing-form', 'accounts-missing-fy'];
    const fieldIssueRecords = uniqueRecords.filter(function (rec) {
      return rec.flags.some(function (f) { return fieldIssueCodes.indexOf(f.code) !== -1; });
    });
    if (fieldIssueRecords.length) {
      const items = [];
      fieldIssueRecords.forEach(function (rec) {
        rec.flags.forEach(function (f) {
          if (fieldIssueCodes.indexOf(f.code) !== -1) items.push(f.message);
        });
      });
      anomalies.push(makeAnomaly('record-issue', 'medium', 'Records with missing or invalid fields',
        fieldIssueRecords.length + ' filing ' + plural(fieldIssueRecords.length, 'record') + ' ' + (fieldIssueRecords.length === 1 ? 'has' : 'have') + ' a missing or invalid field. ' + (fieldIssueRecords.length === 1 ? 'It stays' : 'They stay') + ' in the timeline with a flag.',
        items,
        'No field is guessed or silently corrected. Records with an invalid date are placed at the end of the timeline. An accounts record without a valid financial year stays out of the yearly series. Missing or invalid values never become zero.',
        fieldIssueRecords.map(function (r) { return r.id; })));
    }

    /* ---- Dashboard ---- */
    let latestIdx = -1;
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].primary) { latestIdx = i; break; }
    }
    const dashboard = {
      hasData: false, latestFy: null, latestId: null, priorFy: null,
      revenue: null, profit: null, marginPct: null, marginReason: null,
      revenueGrowth: { pct: null, reason: null, flagged: false, note: '' },
      profitGrowth: { pct: null, reason: null, flagged: false, note: '' },
      latestFlagged: false, latestFlagNote: ''
    };
    if (latestIdx >= 0) {
      const latest = series[latestIdx];
      const prior = latestIdx > 0 ? series[latestIdx - 1] : null;
      const revenue = latest.revenueStatus === 'ok' ? latest.revenueLakh : null;
      const profit = latest.profitStatus === 'ok' ? latest.profitLakh : null;
      const margin = marginPct(profit, revenue);
      dashboard.hasData = true;
      dashboard.latestFy = latest.fy;
      dashboard.latestId = latest.primary.id;
      dashboard.priorFy = prior ? prior.fy : null;
      dashboard.revenue = revenue;
      dashboard.profit = profit;
      dashboard.marginPct = margin;
      dashboard.marginReason = margin != null ? null : (revenue == null || profit == null ? 'Profit and revenue are both needed for the margin.' : 'Revenue is zero or negative, so the margin is not meaningful.');
      dashboard.latestFlagged = latest.flags.some(function (f) { return f.code === 'scale-suspicion'; });
      if (dashboard.latestFlagged) dashboard.latestFlagNote = 'This year’s data is flagged. See Data anomalies.';

      const growthFor = function (currVal, metric) {
        if (!prior) return { pct: null, reason: 'No earlier financial year is on record.', flagged: false, note: '' };
        const priorVal = prior.primary ? (metric === 'revenue' ? (prior.revenueStatus === 'ok' ? prior.revenueLakh : null) : (prior.profitStatus === 'ok' ? prior.profitLakh : null)) : null;
        const g = computeGrowth(currVal, priorVal, 'FY ' + prior.fy);
        if (currVal == null) g.reason = 'No ' + metric + ' value is reported for FY ' + latest.fy + '.';
        else if (!prior.primary) g.reason = 'FY ' + prior.fy + ' has no accounts filing.';
        else if (priorVal == null) g.reason = 'FY ' + prior.fy + ' has no usable ' + metric + ' value.';
        const flagged = g.pct != null && latest.flags.concat(prior.flags).some(function (f) { return f.code === 'scale-suspicion'; });
        return { pct: g.pct, reason: g.reason, flagged: flagged, note: flagged ? 'FY ' + prior.fy + ' data is flagged. This growth figure is not reliable. See Data anomalies.' : '' };
      };
      dashboard.revenueGrowth = growthFor(revenue, 'revenue');
      dashboard.profitGrowth = growthFor(profit, 'profit');
    }

    /* ---- Overview ---- */
    const incRecords = uniqueRecords.filter(function (r) { return r.type === 'incorporation'; }).slice().sort(compareRecordsAsc);
    const inc = incRecords.find(function (r) { return r.dateValid; }) || incRecords[0] || null;
    const directors = inc && Array.isArray(inc.raw.directors)
      ? inc.raw.directors.filter(function (d) { return typeof d === 'string' && d.trim() !== ''; }).map(function (d) { return d.trim(); })
      : [];
    const incorporation = inc ? {
      id: inc.id, dateIso: inc.dateIso, dateValid: inc.dateValid, raw: inc.dateRaw,
      capitalLakh: inc.capitalLakh, rawCapital: toFiniteNumber(inc.raw.capital_inr)
    } : null;
    const reportingPeriod = series.length ? {
      fromLabel: series[0].fy, toLabel: series[series.length - 1].fy,
      totalYears: series.length, yearsOnRecord: series.filter(function (e) { return e.primary; }).length
    } : null;
    const counts = {
      raw: filings.length,
      unique: uniqueRecords.length,
      duplicates: duplicateCount,
      malformed: malformedEntries.length,
      primaryAccounts: series.filter(function (e) { return e.primary; }).length,
      supersededAccounts: uniqueRecords.filter(function (r) { return r.type === 'accounts' && r.role === 'superseded'; }).length
    };

    const model = {
      ok: true,
      empty: false,
      company: company,
      counts: counts,
      records: uniqueRecords,
      series: series,
      timeline: timeline,
      movements: movements,
      anomalies: anomalies,
      dashboard: dashboard,
      revisionGroups: revisionGroups,
      missingYears: missingYears,
      loanPairs: loanPairs.map(function (p) { return { repayId: p.repay.id, regId: p.reg.id, days: p.days, lender: p.lender, amountLakh: p.amountLakh }; }),
      scaleSuspicions: scaleSuspicions.map(function (s) { return { fy: s.fy, id: s.id, unitRaw: s.unitRaw }; }),
      unitsUsed: unitsUsed,
      overview: {
        incorporation: incorporation,
        directors: directors,
        directorsMissing: directors.length === 0,
        reportingPeriod: reportingPeriod,
        filingRecords: { raw: counts.raw, unique: counts.unique, duplicates: counts.duplicates }
      }
    };
    model.story = buildStory(model);
    return model;
  }

  function parseFilingsData(data) {
    try {
      const model = buildModel(data);
      return { ok: true, model: model };
    } catch (err) {
      if (err instanceof DataProblem) return { ok: false, error: { title: err.title, message: err.message, hints: err.hints } };
      return { ok: false, error: { title: 'Unexpected error while reading the data', message: err && err.message ? err.message : String(err), hints: ['Check that every filing record uses the expected field names and value types.', 'Correct the file and reload this page.'] } };
    }
  }

  function parseFilingsText(text) {
    if (typeof text !== 'string' || text.trim() === '') {
      return { ok: false, error: { title: 'The filings file is empty', message: 'data/filings.json contains no text, so there are no records to read.', hints: ['Add the filings JSON to data/filings.json.', 'Reload this page after the file is saved.'] } };
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      return { ok: false, error: { title: 'The filings file is not valid JSON', message: 'The file could not be read as JSON: ' + (err && err.message ? err.message : 'syntax error') + '.', hints: ['Common causes: a missing comma, a missing quote or an extra bracket.', 'Validate data/filings.json with any JSON validator.', 'Correct the file and reload this page.'] } };
    }
    return parseFilingsData(data);
  }

  /* ---- Timeline text helpers ---- */

  function eventTitle(rec) {
    switch (rec.type) {
      case 'incorporation': return 'Incorporated';
      case 'accounts': return 'Accounts filed \u00b7 FY ' + (rec.fyLabel || 'year not stated');
      case 'annual-return': return 'Annual return' + (rec.fyLabel ? ' \u00b7 FY ' + rec.fyLabel : '');
      case 'share-allotment': return 'Share allotment';
      case 'loan-registered': return 'Loan registered';
      case 'loan-repaid': return 'Loan repaid';
      case 'director-left': return 'Director left';
      case 'director-joined': return 'Director joined';
      default: return rec.formRaw || 'Filing';
    }
  }

  function accountsSummaryText(rec) {
    let revenue;
    if (rec.revenueStatus === 'ok') revenue = formatLakh(rec.revenueLakh);
    else if (rec.revenueStatus === 'missing') revenue = 'not reported';
    else if (rec.revenueStatus === 'missing-unit') revenue = 'unit not stated';
    else if (rec.revenueStatus === 'unsupported-unit') revenue = 'unit \u201c' + rec.unitRaw + '\u201d not supported';
    else revenue = 'not placed in a financial year';
    let profit;
    if (rec.profitStatus === 'ok') profit = rec.profitLakh < 0 ? 'Loss ' + formatLakh(Math.abs(rec.profitLakh)) : 'Profit ' + formatLakh(rec.profitLakh);
    else if (rec.profitStatus === 'missing') profit = 'not reported';
    else if (rec.profitStatus === 'missing-unit') profit = 'unit not stated';
    else if (rec.profitStatus === 'unsupported-unit') profit = 'unit \u201c' + rec.unitRaw + '\u201d not supported';
    else profit = 'not placed in a financial year';
    return 'Revenue ' + revenue + ' \u00b7 ' + profit;
  }

  function eventDetailLines(rec) {
    const raw = rec.raw || {};
    const lines = [];
    const name = cleanString(raw.name);
    const lender = cleanString(raw.lender);
    if (rec.type === 'incorporation') {
      const directors = Array.isArray(raw.directors)
        ? raw.directors.filter(function (d) { return typeof d === 'string' && d.trim() !== ''; }).map(function (d) { return d.trim(); })
        : [];
      lines.push(directors.length ? 'Initial directors: ' + directors.join(', ') + '.' : 'Initial directors are not stated in this record.');
      if (rec.capitalLakh != null) lines.push('Capital on incorporation: ' + formatLakh(rec.capitalLakh) + ' (\u20b9' + formatNumber(toFiniteNumber(raw.capital_inr), 0) + ').');
      return lines;
    }
    if (rec.type === 'accounts') {
      lines.push(accountsSummaryText(rec));
      if (rec.unitKey && rec.unitKey !== 'lakhs' && (rec.revenueStatus === 'ok' || rec.profitStatus === 'ok')) {
        const u = UNIT_DEFS[rec.unitKey].label;
        const parts = [];
        if (rec.revenueStatus === 'ok' && rec.revenueRaw != null) parts.push(formatNumber(rec.revenueRaw, 2) + ' ' + rec.unitRaw + ' revenue');
        if (rec.profitStatus === 'ok' && rec.profitRaw != null) parts.push(formatNumber(rec.profitRaw, 2) + ' ' + rec.unitRaw + ' profit');
        lines.push('Reported in ' + u + (parts.length ? ' (' + parts.join(', ') + ')' : '') + '; converted to \u20b9 lakh.');
      }
      if (rec.role === 'superseded') lines.push('Superseded by ' + rec.supersededBy + '. Kept for transparency; not used in the charts.');
      else if (rec.role === 'primary' && rec.isRevised) lines.push('Revised filing. Used as the primary record for FY ' + rec.fyLabel + '.');
      return lines;
    }
    if (rec.type === 'annual-return') {
      const shareholders = toFiniteNumber(raw.shareholders);
      lines.push(shareholders != null ? 'Shareholders on record: ' + formatNumber(shareholders, 0) + '.' : 'Shareholders are not stated in this record.');
      return lines;
    }
    if (rec.type === 'share-allotment') {
      const shares = toFiniteNumber(raw.shares);
      lines.push(shares != null ? 'Shares allotted: ' + formatNumber(shares, 0) + '.' : 'Share count is not stated in this record.');
      if (rec.raisedLakh != null) lines.push('Amount raised: ' + formatLakh(rec.raisedLakh) + ' (\u20b9' + formatNumber(toFiniteNumber(raw.raised_inr), 0) + ').');
      return lines;
    }
    if (rec.type === 'loan-registered' || rec.type === 'loan-repaid') {
      lines.push('Lender: ' + (lender || 'not stated') + '.');
      if (rec.loanLakh != null) lines.push('Amount: ' + formatLakh(rec.loanLakh) + ' (\u20b9' + formatNumber(toFiniteNumber(raw.amount_inr), 0) + ').');
      else lines.push('Amount is not stated in this record.');
      return lines;
    }
    if (rec.type === 'director-left' || rec.type === 'director-joined') {
      lines.push('Director: ' + (name || 'not stated') + '.');
      return lines;
    }
    lines.push('Filing type \u201c' + (rec.formRaw || 'unknown') + '\u201d is not one of the standard types. Its details are not interpreted.');
    return lines;
  }

  function eventBadges(rec) {
    const badges = [];
    if (rec.role === 'superseded') badges.push({ text: 'Superseded by ' + rec.supersededBy, tone: 'muted' });
    if (rec.role === 'primary' && rec.isRevised) badges.push({ text: 'Revised \u00b7 primary', tone: 'info' });
    const labels = {
      'duplicate-collapsed': ['Duplicate removed', 'warn'],
      'duplicate-conflict': ['Duplicate conflict', 'warn'],
      'invalid-date': ['Invalid date', 'warn'],
      'invalid-fy': ['Invalid financial year', 'warn'],
      'accounts-missing-fy': ['No financial year', 'warn'],
      'missing-id': ['Missing ID', 'warn'],
      'missing-form': ['Missing filing type', 'warn'],
      'missing-value': ['Value not reported', 'warn'],
      'missing-unit': ['Unit not stated', 'warn'],
      'unsupported-unit': ['Unsupported unit', 'warn'],
      'scale-suspicion': ['Unit label flagged', 'warn'],
      'loan-order': ['Date order flagged', 'warn']
    };
    const seen = {};
    rec.flags.forEach(function (f) {
      const def = labels[f.code];
      if (!def || seen[def[0]]) return;
      seen[def[0]] = true;
      badges.push({ text: def[0], tone: def[1] });
    });
    if (rec.role === 'primary' && rec.isRevised && rec.flags.some(function (f) { return f.code === 'duplicate-collapsed'; })) {
      // Both badges are useful; nothing to add.
    }
    return badges;
  }

  /* ======================================================================
   * 3. Story builder
   * ==================================================================== */

  function profitPhrase(profit) {
    if (profit < 0) return 'a loss of ' + formatLakh(Math.abs(profit));
    return 'a profit of ' + formatLakh(profit);
  }

  function storyEventSentence(rec) {
    const raw = rec.raw || {};
    const date = rec.dateValid ? formatDateShort(rec.dateIso) : 'an unstated date';
    const name = cleanString(raw.name);
    const lender = cleanString(raw.lender);
    const shares = toFiniteNumber(raw.shares);
    const shareholders = toFiniteNumber(raw.shareholders);
    const amount = rec.loanLakh != null ? formatLakh(rec.loanLakh) : 'an unstated amount';
    let clause;
    switch (rec.type) {
      case 'annual-return':
        clause = 'the annual return' + (rec.fyLabel ? ' for FY ' + rec.fyLabel : '') + ' was filed' + (shareholders != null ? ' (shareholders on record: ' + formatNumber(shareholders, 0) + ')' : '') + '.';
        break;
      case 'share-allotment':
        clause = (shares != null ? formatNumber(shares, 0) + ' shares were allotted' : 'a share allotment was recorded') + (rec.raisedLakh != null ? ' and ' + formatLakh(rec.raisedLakh) + ' was raised' : '') + '.';
        break;
      case 'loan-registered':
        clause = 'a loan of ' + amount + (lender ? ' from ' + lender : '') + ' was registered.';
        break;
      case 'loan-repaid':
        clause = 'a loan repayment of ' + amount + (lender ? ' to ' + lender : '') + ' was recorded.' + (rec.flags.some(function (f) { return f.code === 'loan-order'; }) ? ' This date is before the loan registration record; the order is flagged.' : '');
        break;
      case 'director-left':
        clause = (name || 'a director') + ' left the board.';
        break;
      case 'director-joined':
        clause = (name || 'a director') + ' joined the board.';
        break;
      default:
        clause = 'a \u201c' + (rec.formRaw || rec.form) + '\u201d filing was recorded.';
    }
    return 'On ' + date + ', ' + clause;
  }

  function buildStory(model) {
    const blocks = [];
    const company = model.company, overview = model.overview, series = model.series, timeline = model.timeline, counts = model.counts;
    const name = company.nameMissing ? 'The company' : company.name;
    const intro = [];
    const inc = overview.incorporation;
    if (inc && inc.dateValid && inc.dateIso) {
      let s = name + ' was incorporated on ' + formatDateLong(inc.dateIso);
      if (overview.directors.length) s += ' with ' + joinWords(overview.directors) + ' as the initial directors';
      else s += ' (the incorporation record does not list directors)';
      s += '.';
      if (inc.capitalLakh != null) s += ' The capital recorded on incorporation is ' + formatLakh(inc.capitalLakh) + '.';
      intro.push(s);
    } else {
      intro.push('The file does not include a valid incorporation record for ' + name + '.');
    }
    if (series.length) {
      const withAccounts = series.filter(function (e) { return e.primary; }).length;
      const gaps = series.filter(function (e) { return !e.primary; }).map(function (e) { return 'FY ' + e.fy; });
      let s = 'The filing records cover FY ' + series[0].fy + ' to FY ' + series[series.length - 1].fy + '. They contain ' + counts.unique + ' unique filing records, with accounts on record for ' + withAccounts + ' of ' + series.length + ' financial years';
      if (gaps.length) s += ' (no accounts record for ' + joinWords(gaps) + ')';
      s += '. This story uses only those records.';
      intro.push(s);
      intro.push('All amounts are in \u20b9 lakh, converted from the unit written in each filing.');
    } else {
      intro.push('The file does not contain any usable accounts filings, so a financial story cannot be told from this data.');
    }
    blocks.push({ kind: 'intro', paragraphs: intro });

    const eventsByFy = new Map();
    timeline.forEach(function (ev) {
      if (ev.kind !== 'filing' || !ev.record) return;
      const rec = ev.record;
      if (rec.type === 'accounts' || rec.type === 'incorporation' || !rec.dateValid) return;
      const fs = fyStartFromIso(rec.dateIso);
      if (!eventsByFy.has(fs)) eventsByFy.set(fs, []);
      eventsByFy.get(fs).push(rec);
    });

    const firstPrimaryIdx = series.findIndex(function (e) { return e.primary; });

    series.forEach(function (entry, idx) {
      const primary = entry.primary;
      const badges = [];
      const facts = [];
      const paragraphs = [];
      const notes = [];

      if (!primary) {
        badges.push({ text: 'No accounts filing', tone: 'warn' });
        paragraphs.push('There is no accounts filing on record for FY ' + entry.fy + '. The financial results for this year are not known from this data. The year is not treated as zero and is left out of comparisons.');
        facts.push({ label: 'Accounts', value: 'Not on record' });
      } else {
        const filed = primary.dateValid ? formatDateLong(primary.dateIso) : 'a date that is not valid';
        const opener = idx === firstPrimaryIdx ? 'The first accounts filing on record' : 'The accounts filing';
        const revOk = entry.revenueStatus === 'ok' && entry.revenueLakh != null;
        const profOk = entry.profitStatus === 'ok' && entry.profitLakh != null;
        let sentence = opener + ' (' + primary.id + ', filed ' + filed + ') ';
        if (revOk && profOk) sentence += 'reported revenue of ' + formatLakh(entry.revenueLakh) + ' and ' + profitPhrase(entry.profitLakh) + '.';
        else if (revOk) sentence += 'reported revenue of ' + formatLakh(entry.revenueLakh) + ' and no profit figure.';
        else if (profOk) sentence += 'reported no revenue figure and ' + profitPhrase(entry.profitLakh) + '.';
        else sentence += 'has no usable revenue or profit figure in \u20b9 lakh.';
        paragraphs.push(sentence);

        if (primary.unitKey && primary.unitKey !== 'lakhs' && (revOk || profOk)) {
          const unitLabel = UNIT_DEFS[primary.unitKey].label;
          const parts = [];
          if (revOk && primary.revenueRaw != null) parts.push(formatNumber(primary.revenueRaw, 2) + ' ' + primary.unitRaw + ' revenue');
          if (profOk && primary.profitRaw != null) parts.push(formatNumber(primary.profitRaw, 2) + ' ' + primary.unitRaw + ' profit');
          paragraphs.push('The filing reports in ' + unitLabel + (parts.length ? ' (' + parts.join(', ') + ')' : '') + '. The app converts the values to \u20b9 lakh.');
          facts.push({ label: 'Reported unit', value: unitLabel + (primary.revenueRaw != null ? ' (' + formatNumber(primary.revenueRaw, 2) + ')' : '') });
        } else if (primary.revenueStatus === 'unsupported-unit' || primary.profitStatus === 'unsupported-unit') {
          notes.push('The unit \u201c' + primary.unitRaw + '\u201d is not supported, so no converted figures are shown for this year.');
        } else if ((primary.revenueRaw != null || primary.profitRaw != null) && primary.unitRaw == null) {
          notes.push('The unit is not stated in this filing, so the values cannot be converted to \u20b9 lakh.');
        }

        const revisionGroup = model.revisionGroups.find(function (g) { return g.fyStart === entry.fyStart; });
        if (revisionGroup) {
          const orderAsc = revisionGroup.records.slice().sort(compareRecordsAsc);
          const parts = orderAsc.map(function (r) {
            const label = r.id + (r.isRevised ? ', marked \u201cRevised\u201d' : '') + (r === revisionGroup.primary ? ' (used as primary)' : ' (superseded)');
            return label + ' ' + accountsValuePhrase(r);
          });
          let revSentence = orderAsc.length + ' accounts filings exist for FY ' + entry.fy + ': ' + parts.join('; ') + '.';
          revSentence += revisionGroup.primary.isRevised ? ' This story uses the revised figures from ' + revisionGroup.primary.id + '.' : ' This story uses ' + revisionGroup.primary.id + '.';
          paragraphs.push(revSentence);
          if (revisionGroup.primary.isRevised) badges.push({ text: 'Revised filing used', tone: 'info' });
        }

        const mv = entry.movement;
        if (mv) {
          if (mv.status === 'normal') {
            paragraphs.push('Revenue ' + (mv.pct >= 0 ? 'rose' : 'fell') + ' ' + formatNumber(Math.abs(mv.pct), 1) + '% from ' + formatLakh(mv.prevValue) + ' in FY ' + mv.prevFy + '.');
          } else if (mv.status === 'early-growth') {
            paragraphs.push('Revenue ' + (mv.pct >= 0 ? 'rose' : 'fell') + ' ' + formatNumber(Math.abs(mv.pct), 1) + '% from ' + formatLakh(mv.prevValue) + ' in FY ' + mv.prevFy + '. The base is small in these early years, so large percentage changes are expected.');
          } else if (mv.status === 'unavailable') {
            paragraphs.push(mv.reason);
          } else if (mv.status === 'sharp' || mv.status === 'extreme') {
            let s = 'Revenue ' + (mv.pct >= 0 ? 'rose' : 'fell') + ' ' + formatNumber(Math.abs(mv.pct), 1) + '% from ' + formatLakh(mv.prevValue) + ' in FY ' + mv.prevFy + ' to ' + formatLakh(entry.revenueLakh) + ' (as reported). This change is flagged for review.';
            if (mv.unitChanged) {
              const prevUnit = UNIT_DEFS[mv.prevUnitKey] ? UNIT_DEFS[mv.prevUnitKey].label : 'another unit';
              const currUnit = UNIT_DEFS[mv.currUnitKey] ? UNIT_DEFS[mv.currUnitKey].label : 'another unit';
              s += ' The prior year is reported in ' + prevUnit + ' and this year in ' + currUnit + '; values are converted before comparison.';
            }
            paragraphs.push(s);
            if (!entry.scaleSuspicion) badges.push({ text: 'Flagged movement', tone: 'warn' });
          }
        }

        if (entry.scaleSuspicion) {
          const sc = entry.scaleSuspicion;
          let s = 'This filing is labelled \u201c' + primary.unitRaw + '\u201d, but its revenue (' + formatLakh(entry.revenueLakh) + ') is far below both FY ' + sc.prevFy + ' (' + formatLakh(sc.prevRevenueLakh) + ') and FY ' + sc.nextFy + ' (' + formatLakh(sc.nextRevenueLakh) + '). The profit margin is ' + formatPct(sc.currMargin, false) + ' here, ' + formatPct(sc.prevMargin, false) + ' in FY ' + sc.prevFy + ' and ' + formatPct(sc.nextMargin, false) + ' in FY ' + sc.nextFy + '.';
          if (sc.altRevenueLakh != null) s += ' The figures fit a filing in crores (' + formatLakh(sc.altRevenueLakh) + ' revenue and ' + (sc.altProfitLakh != null ? formatLakh(sc.altProfitLakh) + ' profit' : 'no profit figure') + '), but the label says \u201c' + primary.unitRaw + '\u201d.';
          s += ' The app keeps the reported values and flags this record.';
          notes.push(s);
          badges.push({ text: 'Flagged data', tone: 'warn' });
        }

        const prevEntry = idx > 0 ? series[idx - 1] : null;
        if (prevEntry && prevEntry.scaleSuspicion && prevEntry.scaleSuspicion.altRevenueLakh != null && revOk) {
          const sc = prevEntry.scaleSuspicion;
          const s = 'Because FY ' + prevEntry.fy + ' is flagged, the growth figure above is not reliable. If FY ' + prevEntry.fy + ' were read in crores (' + formatLakh(sc.altRevenueLakh) + ' revenue and ' + (sc.altProfitLakh != null ? formatLakh(sc.altProfitLakh) + ' profit' : 'no profit figure') + '), revenue growth to FY ' + entry.fy + ' would be ' + formatPct(sc.altRevenueGrowthPct, true) + (sc.altProfitGrowthPct != null ? ' and profit growth ' + formatPct(sc.altProfitGrowthPct, true) : '') + '. That reading is hypothetical and is not applied.';
          notes.push(s);
          const base = idx - 2 >= 0 ? series[idx - 2] : null;
          if (base && base.primary && base.revenueStatus === 'ok' && base.profitStatus === 'ok' && revOk && profOk) {
            const rev2 = growthPctValue(entry.revenueLakh, base.revenueLakh);
            const prof2 = growthPctValue(entry.profitLakh, base.profitLakh);
            if (rev2 != null && prof2 != null) {
              paragraphs.push('Compared with FY ' + base.fy + ', two financial years earlier, reported revenue is ' + formatNumber(Math.abs(rev2), 1) + '% ' + (rev2 >= 0 ? 'higher' : 'lower') + ' and profit is ' + formatNumber(Math.abs(prof2), 1) + '% ' + (prof2 >= 0 ? 'higher' : 'lower') + '. This comparison does not use the flagged FY ' + prevEntry.fy + ' figures.');
            }
          }
        }

        facts.unshift(
          { label: 'Revenue', value: revOk ? formatLakh(entry.revenueLakh) : 'Not available' },
          { label: 'Result', value: profOk ? (entry.profitLakh < 0 ? 'Loss ' + formatLakh(Math.abs(entry.profitLakh)) : 'Profit ' + formatLakh(entry.profitLakh)) : 'Not available', tone: profOk ? (entry.profitLakh < 0 ? 'negative' : (entry.profitLakh > 0 ? 'positive' : null)) : null },
          { label: 'Profit margin', value: entry.marginPct != null ? formatPct(entry.marginPct, false) : 'Not available' },
          { label: 'Primary filing', value: primary.id + ' \u00b7 filed ' + (primary.dateValid ? formatDateShort(primary.dateIso) : 'date not valid') }
        );
      }

      const fyEvents = eventsByFy.get(entry.fyStart) || [];
      if (fyEvents.length) {
        paragraphs.push('Other filings dated in this financial year (1 April ' + entry.fyStart + ' to 31 March ' + (entry.fyStart + 1) + '): ' + fyEvents.map(storyEventSentence).join(' '));
      }

      blocks.push({ kind: 'year', fy: entry.fy, heading: 'FY ' + entry.fy, badges: badges, facts: facts, paragraphs: paragraphs, notes: notes });
    });

    const closingItems = [];
    if (model.missingYears.length) closingItems.push('No accounts filing exists for ' + joinWords(model.missingYears.map(function (fy) { return 'FY ' + fy; })) + '. Results for that year are unknown, not zero.');
    model.revisionGroups.forEach(function (g) {
      closingItems.push('FY ' + g.fy + ' has ' + g.records.length + ' accounts filings. The story uses ' + g.primary.id + (g.primary.isRevised ? ' (revised)' : '') + '; the earlier filing stays in the timeline.');
    });
    model.scaleSuspicions.forEach(function (sc) {
      closingItems.push('The unit label for FY ' + sc.fy + ' is unresolved. Growth figures that use FY ' + sc.fy + ' are not reliable.');
    });
    if (model.loanPairs.length) closingItems.push('The loan repayment record is dated before the loan registration record. The timing is flagged for verification.');
    const returns = model.records.filter(function (r) { return r.type === 'annual-return'; });
    closingItems.push('Annual return records in the file: ' + returns.length + (returns.length ? ' (' + returns.map(function (r) { return r.fyLabel ? 'FY ' + r.fyLabel : r.id; }).join(', ') + ')' : '') + '.');
    if (company.note) closingItems.push('The source file states: \u201c' + company.note + '\u201d');
    closingItems.push('This story makes no forecast and no claim beyond the filed records.');
    blocks.push({ kind: 'closing', heading: 'What the records do not show', items: closingItems });
    return blocks;
  }

  /* ======================================================================
   * 4. Chart geometry, tooltip data, SVG paths (pure)
   * ==================================================================== */

  function niceTicks(min, max, target) {
    if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
    if (min === max) {
      if (min === 0) max = 1;
      else { const pad = Math.abs(min) * 0.2; min -= pad; max += pad; }
    }
    const range = max - min;
    const rawStep = range / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    let step;
    if (norm <= 1) step = 1;
    else if (norm <= 2) step = 2;
    else if (norm <= 2.5) step = 2.5;
    else if (norm <= 5) step = 5;
    else step = 10;
    step *= mag;
    const niceMin = Math.floor(min / step) * step;
    const niceMax = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = niceMin; v <= niceMax + step / 2; v += step) ticks.push(roundTo(v, 6));
    return { min: niceMin, max: niceMax, step: step, ticks: ticks };
  }

  function buildChartGeometry(options) {
    const series = options.series || [];
    const metric = options.metric === 'profit' ? 'profit' : 'revenue';
    const height = options.height || 300;
    const width = Math.max(200, options.width || 520);
    const compact = width < 500;
    const margins = { top: 20, right: 12, bottom: 46, left: compact ? 44 : 56 };
    const n = series.length;
    if (!n) return { empty: true, reason: 'No financial years are on record, so there is nothing to plot.', metric: metric, width: width, height: height, containerWidth: width };

    let chartWidth = width;
    if (n > 12) chartWidth = Math.max(width, margins.left + margins.right + n * (compact ? 32 : 46));
    const plotW = chartWidth - margins.left - margins.right;
    const plotH = height - margins.top - margins.bottom;
    const plotBottom = margins.top + plotH;
    const slotW = plotW / n;
    const labelMode = slotW >= 44 ? 'full' : 'short';
    // On very narrow charts, show every second year label so labels never touch.
    const labelEvery = slotW < 26 ? 2 : 1;

    const valueOf = function (entry) {
      const status = metric === 'revenue' ? entry.revenueStatus : entry.profitStatus;
      const value = metric === 'revenue' ? entry.revenueLakh : entry.profitLakh;
      return status === 'ok' && value != null && Number.isFinite(value) ? value : null;
    };
    const values = series.map(valueOf).filter(function (v) { return v != null; });
    if (!values.length) {
      return { empty: true, reason: 'No ' + metric + ' values are available from the accounts filings.', metric: metric, width: width, height: height, containerWidth: width };
    }

    const min = Math.min.apply(null, values.concat([0]));
    const max = Math.max.apply(null, values.concat([0]));
    const scale = niceTicks(min, max, compact ? 4 : 5);
    const y = function (v) { return margins.top + ((scale.max - v) / (scale.max - scale.min)) * plotH; };
    const zeroY = y(0);
    const barW = Math.max(5, Math.min(slotW * 0.56, 44));
    const categories = [];
    const bars = [];
    const gaps = [];

    series.forEach(function (entry, i) {
      const center = margins.left + slotW * (i + 0.5);
      const value = valueOf(entry);
      const flagged = entry.flags.some(function (f) { return f.code === 'scale-suspicion'; });
      categories.push({ index: i, fy: entry.fy, shortFy: entry.shortFy, center: center, missing: value == null, flagged: flagged, showLabel: i % labelEvery === 0 });
      if (value == null) {
        const status = metric === 'revenue' ? entry.revenueStatus : entry.profitStatus;
        gaps.push({
          index: i, fy: entry.fy, center: center, x: center - barW / 2, width: barW,
          y: margins.top + 2, height: plotH - 4, status: status, hasAccounts: Boolean(entry.primary),
          label: entry.primary ? 'Not reported' : 'No data', flagged: flagged
        });
        return;
      }
      let top, barHeight, sign;
      if (value > 0) { sign = 'positive'; barHeight = Math.max(zeroY - y(value), 2); top = zeroY - barHeight; }
      else if (value < 0) { sign = 'negative'; top = zeroY; barHeight = Math.max(y(value) - zeroY, 2); }
      else { sign = 'zero'; top = zeroY - 1; barHeight = 2; }
      let flagY = null;
      if (flagged) {
        if (sign === 'negative') flagY = Math.min(plotBottom - 5, top + barHeight + 8);
        else flagY = Math.max(margins.top + 5, top - 8);
      }
      bars.push({
        index: i, fy: entry.fy, value: value, center: center,
        x: center - barW / 2, y: top, width: barW, height: barHeight, sign: sign, flagged: flagged, flagY: flagY
      });
    });

    const ticks = scale.ticks.map(function (v) { return { value: v, y: y(v), label: formatNumber(v, 2) }; });

    return {
      empty: false, metric: metric, width: chartWidth, height: height, containerWidth: width,
      compact: compact, labelMode: labelMode, labelEvery: labelEvery, margins: margins,
      plot: { left: margins.left, right: chartWidth - margins.right, top: margins.top, bottom: plotBottom, width: plotW, height: plotH },
      zeroY: zeroY, scale: scale, ticks: ticks, categories: categories, bars: bars, gaps: gaps,
      barCount: bars.length, gapCount: gaps.length
    };
  }

  function buildTooltipData(entry, metric) {
    const label = metric === 'revenue' ? 'Revenue' : 'Profit';
    const status = metric === 'revenue' ? entry.revenueStatus : entry.profitStatus;
    const value = metric === 'revenue' ? entry.revenueLakh : entry.profitLakh;
    const primary = entry.primary;
    const data = { fy: entry.fy, metric: label, valueText: '', valueTone: 'neutral', lines: [], warns: [], gap: false };
    if (!primary) {
      data.gap = true;
      data.valueText = 'No data';
      data.lines.push('No accounts filing on record for this year.');
      data.lines.push('Shown as a gap, not as zero.');
      data.warns.push('A one-year comparison across this year is not calculated.');
      return data;
    }
    const rawValue = metric === 'revenue' ? primary.revenueRaw : primary.profitRaw;
    data.lines.push('Filing ' + primary.id + ' \u00b7 filed ' + (primary.dateValid ? formatDateShort(primary.dateIso) : 'date not valid'));
    if (status === 'ok' && value != null) {
      if (metric === 'profit' && value < 0) { data.valueText = 'Loss ' + formatLakh(Math.abs(value)); data.valueTone = 'negative'; }
      else if (metric === 'profit' && value > 0) { data.valueText = 'Profit ' + formatLakh(value); data.valueTone = 'positive'; }
      else if (value < 0) { data.valueText = formatLakh(value); data.valueTone = 'negative'; }
      else { data.valueText = formatLakh(value); data.valueTone = value === 0 ? 'neutral' : 'positive'; }
      if (primary.unitKey && primary.unitKey !== 'lakhs' && rawValue != null) {
        const op = primary.unitKey === 'rupees' ? '\u00f7 100,000' : '\u00d7 100';
        data.lines.push('Reported as ' + formatNumber(rawValue, 2) + ' ' + primary.unitRaw + ' (' + op + ') \u2192 ' + formatLakh(value));
      }
    } else {
      data.gap = true;
      data.valueText = 'Not available';
      if (status === 'missing') data.lines.push(label + ' is not reported in this filing. Shown as a gap, not as zero.');
      else if (status === 'missing-unit') data.lines.push('The unit is not stated, so the value cannot be converted to \u20b9 lakh.');
      else data.lines.push('The unit \u201c' + (primary.unitRaw || 'missing') + '\u201d is not supported, so the value is not shown.');
    }
    if (primary.isRevised) {
      const sup = entry.superseded.map(function (r) { return r.id; });
      data.lines.push('Revised filing' + (sup.length ? ' \u00b7 original ' + sup.join(', ') + ' superseded' : '') + '.');
    }
    if (entry.movement && entry.movement.pct != null && entry.movement.status === 'sharp' || entry.movement && entry.movement.status === 'extreme') {
      data.lines.push('Revenue vs FY ' + entry.movement.prevFy + ': ' + formatPct(entry.movement.pct, true) + ' (flagged).');
    }
    entry.flags.forEach(function (f) {
      if (f.code === 'scale-suspicion') data.warns.push('Flagged: the unit label does not match the scale of nearby years.');
    });
    return data;
  }

  function barPath(x, y, w, h, sign) {
    const r = Math.min(3, w / 2, h / 2);
    if (r <= 0.5 || sign === 'zero') return 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + (-w) + 'Z';
    if (sign === 'negative') {
      const b = y + h;
      return 'M' + x + ' ' + y + 'H' + (x + w) + 'V' + (b - r) + 'Q' + (x + w) + ' ' + b + ' ' + (x + w - r) + ' ' + b + 'H' + (x + r) + 'Q' + x + ' ' + b + ' ' + x + ' ' + (b - r) + 'Z';
    }
    return 'M' + x + ' ' + (y + h) + 'V' + (y + r) + 'Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ' ' + y + ' ' + (x + w) + ' ' + (y + r) + 'V' + (y + h) + 'Z';
  }

  /* ======================================================================
   * 5. Browser rendering
   * ==================================================================== */

  const state = { model: null, dataUrl: 'data/filings.json', tooltipTarget: null, resizeTimer: null };

  function applyAttrs(node, attrs) {
    if (!attrs) return;
    Object.keys(attrs).forEach(function (key) {
      const value = attrs[key];
      if (value == null || value === false) return;
      if (key === 'text') node.textContent = String(value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    });
  }

  function appendChildren(node, children) {
    children.forEach(function (child) {
      if (Array.isArray(child)) { appendChildren(node, child); return; }
      if (child == null || child === false || child === true) return;
      if (typeof child === 'string' || typeof child === 'number') node.appendChild(document.createTextNode(String(child)));
      else node.appendChild(child);
    });
  }

  function el(tag, attrs) {
    const node = document.createElement(tag);
    applyAttrs(node, attrs);
    appendChildren(node, Array.prototype.slice.call(arguments, 2));
    return node;
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    applyAttrs(node, attrs);
    appendChildren(node, Array.prototype.slice.call(arguments, 2));
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function badgeEl(badge) {
    return el('span', { class: 'badge badge--' + (badge.tone || 'muted') }, badge.text);
  }

  /* ---- Tooltip ---- */

  function hideChartTooltip() {
    const tooltip = document.getElementById('chart-tooltip');
    if (tooltip) { tooltip.hidden = true; clear(tooltip); }
    state.tooltipTarget = null;
  }

  function showChartTooltip(target, data) {
    const tooltip = document.getElementById('chart-tooltip');
    if (!tooltip) return;
    clear(tooltip);
    tooltip.appendChild(el('p', { class: 'tt-title' }, 'FY ' + data.fy + ' · ' + data.metric));
    tooltip.appendChild(el('p', { class: 'tt-value tt-value--' + data.valueTone }, data.valueText));
    data.lines.forEach(function (line) { tooltip.appendChild(el('p', { class: 'tt-line' }, line)); });
    data.warns.forEach(function (line) { tooltip.appendChild(el('p', { class: 'tt-warn' }, line)); });
    tooltip.hidden = false;
    state.tooltipTarget = target;
    positionTooltip(target);
  }

  function positionTooltip(target) {
    const tooltip = document.getElementById('chart-tooltip');
    if (!tooltip || tooltip.hidden) return;
    const rect = target.getBoundingClientRect();
    const pad = 8;
    const tw = tooltip.offsetWidth || 240;
    const th = tooltip.offsetHeight || 120;
    let left = rect.left + rect.width / 2 - tw / 2;
    left = Math.max(pad, Math.min(left, window.innerWidth - tw - pad));
    let top = rect.top - th - 10;
    if (top < pad) top = rect.bottom + 10;
    if (top + th > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - th - pad);
    tooltip.style.left = Math.round(left) + 'px';
    tooltip.style.top = Math.round(top) + 'px';
  }

  function repositionTooltip() {
    const target = state.tooltipTarget;
    if (!target || !target.isConnected) { hideChartTooltip(); return; }
    const rect = target.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) { hideChartTooltip(); return; }
    positionTooltip(target);
  }

  function bindChartTip(target, getData) {
    const open = function () { showChartTooltip(target, getData()); };
    target.addEventListener('mouseenter', open);
    target.addEventListener('focus', open);
    target.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); open(); });
    target.addEventListener('mouseleave', hideChartTooltip);
    target.addEventListener('blur', hideChartTooltip);
    target.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') hideChartTooltip(); });
  }

  function ariaFromTip(tip) {
    return tip.valueText + '. ' + tip.lines.join(' ') + (tip.warns.length ? ' Warning: ' + tip.warns.join(' ') : '');
  }

  /* ---- Overview ---- */

  function renderOverview(model) {
    document.getElementById('company-name').textContent = model.company.name;
    const noteEl = document.getElementById('company-note');
    if (model.company.note) {
      noteEl.textContent = 'Data note from the source file: “' + model.company.note + '”';
      noteEl.hidden = false;
    } else {
      noteEl.hidden = true;
    }

    const wrapEl = document.getElementById('overview-facts');
    clear(wrapEl);
    const ov = model.overview;
    const c = model.counts;
    const rows = [];
    rows.push(['Incorporation date',
      ov.incorporation && ov.incorporation.dateValid ? formatDateLong(ov.incorporation.dateIso) : 'Not on record',
      ov.incorporation ? 'Filing ' + ov.incorporation.id + (ov.incorporation.capitalLakh != null ? ' · capital ' + formatLakh(ov.incorporation.capitalLakh) : '') : 'No incorporation filing was found.']);
    rows.push(['Initial directors',
      ov.directors.length ? ov.directors.join(', ') : 'Not stated',
      ov.directors.length ? 'From the incorporation filing' : 'The incorporation record does not list directors.']);
    rows.push(['Reporting period',
      ov.reportingPeriod
        ? ['FY ' + ov.reportingPeriod.fromLabel + ' – ', el('span', { class: 'nowrap' }, 'FY ' + ov.reportingPeriod.toLabel)]
        : 'No financial years',
      ov.reportingPeriod ? 'Accounts on record for ' + ov.reportingPeriod.yearsOnRecord + ' of ' + ov.reportingPeriod.totalYears + ' financial years' : 'No dated financial years were found.']);
    let recordsSub = c.unique + ' unique';
    if (c.duplicates) recordsSub += ' · ' + c.duplicates + ' duplicate' + (c.duplicates === 1 ? '' : 's') + ' removed';
    if (c.malformed) recordsSub += ' · ' + c.malformed + ' malformed skipped';
    rows.push(['Filing records', c.raw + ' ' + plural(c.raw, 'record'), recordsSub]);
    const unitLabels = (model.unitsUsed || []).map(function (u) { return u.label; });
    rows.push(['Financial units', '₹ lakh', unitLabels.length ? 'Converted from ' + joinWords(unitLabels) : 'No accounts values to convert']);

    rows.forEach(function (row) {
      wrapEl.appendChild(el('div', { class: 'fact' },
        el('dt', null, row[0]),
        el('dd', null, row[1]),
        row[2] ? el('dd', { class: 'fact-sub' }, row[2]) : null));
    });
  }

  /* ---- Dashboard ---- */

  function metricCard(opts) {
    return el('article', { class: 'metric-card' + (opts.warn ? ' metric-card--warn' : '') },
      el('p', { class: 'metric-label' }, opts.label),
      el('p', { class: 'metric-value ' + (opts.tone || 'tone--neutral') }, opts.value),
      opts.sub ? el('p', { class: 'metric-sub' }, opts.sub) : null,
      opts.warn ? el('p', { class: 'metric-warn' }, opts.warn) : null);
  }

  function renderDashboard(model) {
    const grid = document.getElementById('metric-grid');
    clear(grid);
    const d = model.dashboard;
    if (!d.hasData) {
      grid.appendChild(el('p', { class: 'metric-empty' }, 'No accounts filings are on record, so the latest revenue, profit, margin and growth cannot be shown.'));
      return;
    }
    const latest = model.series.find(function (e) { return e.fy === d.latestFy && e.primary; });
    const latestLabel = 'FY ' + d.latestFy + ' · filing ' + d.latestId + (latest && latest.primary && latest.primary.isRevised ? ' (revised)' : '');

    const revTone = d.revenue == null ? 'tone--neutral' : d.revenue > 0 ? 'tone--positive' : d.revenue < 0 ? 'tone--negative' : 'tone--neutral';
    grid.appendChild(metricCard({ label: 'Latest revenue', value: d.revenue != null ? formatLakh(d.revenue) : 'Not available', tone: revTone, sub: latestLabel, warn: d.latestFlagged ? d.latestFlagNote : null }));

    const profTone = d.profit == null ? 'tone--neutral' : d.profit > 0 ? 'tone--positive' : d.profit < 0 ? 'tone--negative' : 'tone--neutral';
    grid.appendChild(metricCard({ label: 'Latest profit', value: d.profit != null ? formatLakh(d.profit) : 'Not available', tone: profTone, sub: latestLabel + (d.profit != null && d.profit < 0 ? ' · loss' : ''), warn: d.latestFlagged ? d.latestFlagNote : null }));

    const marginTone = d.marginPct == null ? 'tone--neutral' : d.marginPct < 0 ? 'tone--negative' : 'tone--positive';
    grid.appendChild(metricCard({ label: 'Profit margin', value: d.marginPct != null ? formatPct(d.marginPct, false) : 'Not available', tone: marginTone, sub: 'Profit ÷ revenue · FY ' + d.latestFy, warn: d.marginPct == null ? d.marginReason : null }));

    const growthCard = function (label, g) {
      if (g.pct == null) return metricCard({ label: label, value: 'Not available', tone: 'tone--neutral', sub: g.reason || 'Growth cannot be calculated.' });
      const sub = d.priorFy ? 'FY ' + d.latestFy + ' vs FY ' + d.priorFy + ' (as reported)' : 'No earlier year on record';
      const tone = g.flagged ? 'tone--warn' : g.pct >= 0 ? 'tone--positive' : 'tone--negative';
      return metricCard({ label: label, value: formatPct(g.pct, true), tone: tone, sub: sub, warn: g.flagged ? g.note : null });
    };
    grid.appendChild(growthCard('Revenue growth', d.revenueGrowth));
    grid.appendChild(growthCard('Profit growth', d.profitGrowth));
  }

  /* ---- Charts ---- */

  function chartAriaLabel(geo, metric) {
    return (metric === 'revenue' ? 'Revenue' : 'Profit') + ' by financial year in rupees lakh. ' + geo.barCount + ' ' + plural(geo.barCount, 'year') + ' with values and ' + geo.gapCount + ' ' + plural(geo.gapCount, 'year') + ' shown as a gap. Each bar and gap can be focused to read its value.';
  }

  function renderChartInto(wrap, geo, model, metric, containerWidth) {
    clear(wrap);
    if (geo.empty) {
      wrap.classList.remove('chart-wrap--scroll');
      wrap.appendChild(el('div', { class: 'chart-empty' }, geo.reason || 'No data to plot.'));
      return;
    }
    wrap.classList.toggle('chart-wrap--scroll', geo.width > containerWidth + 1);
    const svg = svgEl('svg', {
      class: 'chart-svg' + (geo.compact ? ' chart-svg--compact' : ''), width: geo.width, height: geo.height, viewBox: '0 0 ' + geo.width + ' ' + geo.height,
      role: 'group', 'aria-label': chartAriaLabel(geo, metric)
    });

    geo.ticks.forEach(function (t) {
      svg.appendChild(svgEl('line', { class: t.value === 0 ? 'zero-line' : 'grid-line', x1: geo.plot.left, x2: geo.plot.right, y1: t.y, y2: t.y }));
      svg.appendChild(svgEl('text', { class: 'axis-label', x: geo.plot.left - 8, y: t.y + 3.5, 'text-anchor': 'end' }, t.label));
    });
    if (Math.abs(geo.zeroY - geo.plot.bottom) > 0.5) {
      svg.appendChild(svgEl('line', { class: 'grid-line', x1: geo.plot.left, x2: geo.plot.right, y1: geo.plot.bottom, y2: geo.plot.bottom }));
    }

    geo.categories.forEach(function (cat) {
      if (!cat.showLabel) return;
      const label = geo.labelMode === 'full' ? cat.fy : cat.shortFy;
      svg.appendChild(svgEl('text', { class: 'x-label' + (cat.missing ? ' x-label--missing' : ''), x: cat.center, y: geo.plot.bottom + 17, 'text-anchor': 'middle' }, label));
    });

    geo.gaps.forEach(function (gap) {
      const entry = model.series[gap.index];
      const tip = buildTooltipData(entry, metric);
      const rect = svgEl('rect', {
        class: 'gap-box', x: gap.x, y: gap.y, width: gap.width, height: gap.height, rx: 5,
        tabindex: '0', role: 'img', 'aria-label': 'FY ' + gap.fy + ': ' + ariaFromTip(tip)
      });
      bindChartTip(rect, function () { return tip; });
      svg.appendChild(rect);
      const midY = gap.y + gap.height / 2;
      svg.appendChild(svgEl('text', { class: 'gap-text', x: gap.center, y: midY, 'text-anchor': 'middle', transform: 'rotate(-90 ' + gap.center + ' ' + midY + ')' }, gap.label));
    });

    geo.bars.forEach(function (bar) {
      const entry = model.series[bar.index];
      const tip = buildTooltipData(entry, metric);
      const node = svgEl('path', {
        class: 'bar bar--' + bar.sign, d: barPath(bar.x, bar.y, bar.width, bar.height, bar.sign),
        tabindex: '0', role: 'img', 'aria-label': 'FY ' + bar.fy + ': ' + ariaFromTip(tip)
      });
      bindChartTip(node, function () { return tip; });
      svg.appendChild(node);
    });

    geo.bars.forEach(function (bar) {
      if (!bar.flagged || bar.flagY == null) return;
      svg.appendChild(svgEl('circle', { class: 'flag-dot', cx: bar.center, cy: bar.flagY, r: 3.4, 'aria-hidden': 'true' }));
    });

    wrap.appendChild(svg);
  }

  function renderCharts() {
    const model = state.model;
    if (!model || model.empty) return;
    hideChartTooltip();
    const revWrap = document.getElementById('revenue-chart');
    const profWrap = document.getElementById('profit-chart');
    const revWidth = Math.floor(revWrap.clientWidth) || 520;
    const profWidth = Math.floor(profWrap.clientWidth) || 520;
    const revGeo = buildChartGeometry({ series: model.series, metric: 'revenue', width: revWidth, height: revWidth < 500 ? 250 : 300 });
    const profGeo = buildChartGeometry({ series: model.series, metric: 'profit', width: profWidth, height: profWidth < 500 ? 250 : 300 });
    renderChartInto(revWrap, revGeo, model, 'revenue', revWidth);
    renderChartInto(profWrap, profGeo, model, 'profit', profWidth);

    const parts = ['Values are in ₹ lakh.'];
    model.missingYears.forEach(function (fy) { parts.push('FY ' + fy + ' has no accounts filing and is shown as a gap, not as zero.'); });
    model.revisionGroups.forEach(function (g) {
      if (g.primary.isRevised) parts.push('FY ' + g.fy + ' uses revised filing ' + g.primary.id + '; ' + joinWords(g.superseded.map(function (r) { return r.id; })) + ' is superseded and not plotted.');
    });
    model.scaleSuspicions.forEach(function (sc) { parts.push('The amber dot marks FY ' + sc.fy + ' (' + sc.id + '), whose unit label is flagged. See Data anomalies.'); });
    if (!model.series.some(function (e) { return e.primary; })) parts.push('No accounts filings are on record.');
    document.getElementById('chart-footnote').textContent = parts.join(' ');
  }

  /* ---- Timeline ---- */

  const WARN_CODES = ['scale-suspicion', 'loan-order', 'duplicate-collapsed', 'duplicate-conflict', 'invalid-date', 'invalid-fy', 'accounts-missing-fy', 'missing-value', 'missing-unit', 'unsupported-unit', 'missing-id', 'missing-form'];

  function renderTimeline(model) {
    const list = document.getElementById('timeline-list');
    clear(list);
    const frag = document.createDocumentFragment();
    let undatedAdded = false;

    model.timeline.forEach(function (ev) {
      if (ev.kind === 'filing' && !ev.dateValid && !undatedAdded) {
        undatedAdded = true;
        frag.appendChild(el('li', { class: 'tl-divider', role: 'presentation' }, 'Undated records'));
      }
      if (ev.kind === 'gap') {
        const li = el('li', { class: 'tl-item tl-item--gap' },
          el('span', { class: 'tl-dot', 'aria-hidden': 'true' }),
          el('div', { class: 'tl-date', title: formatDateLong(ev.dateIso) }, formatDateShort(ev.dateIso), el('small', null, 'FY end')),
          el('div', { class: 'tl-body tl-body--gap' },
            el('div', { class: 'tl-head' }, el('h3', { class: 'tl-title' }, ev.title), el('span', { class: 'badge badge--warn' }, 'Data gap')),
            el('p', { class: 'tl-meta' }, 'Gap marker · no filing record'),
            el('p', { class: 'tl-desc' }, 'No accounts record exists for FY ' + ev.fy + ' in the file. This marker uses the financial year end date (31 March ' + (ev.fyStart + 1) + ').'),
            el('p', { class: 'tl-desc' }, 'The year is shown as a gap in the charts and is not treated as zero.')));
        frag.appendChild(li);
        return;
      }

      const rec = ev.record;
      const isFlag = rec.flags.some(function (f) { return WARN_CODES.indexOf(f.code) !== -1; });
      let itemClass = 'tl-item';
      let bodyClass = 'tl-body';
      if (rec.role === 'superseded') {
        itemClass += ' tl-item--superseded';
        bodyClass += ' tl-body--superseded';
      } else if (rec.type === 'accounts') {
        itemClass += ' tl-item--accounts';
      }
      if (isFlag) {
        itemClass += ' tl-item--flag';
        bodyClass += ' tl-body--flag';
      }

      const dateEl = el('div', { class: 'tl-date', title: rec.dateValid ? formatDateLong(rec.dateIso) : 'Date not valid' },
        rec.dateValid ? formatDateShort(rec.dateIso) : 'Date not valid');
      if (rec.dateValid && rec.dateFormat === 'dmy' && rec.dateRaw) dateEl.appendChild(el('small', null, 'written as ' + rec.dateRaw));
      if (!rec.dateValid && rec.dateRaw) dateEl.appendChild(el('small', null, 'written as “' + rec.dateRaw + '”'));

      const badges = eventBadges(rec);
      const bodyEl = el('div', { class: bodyClass },
        el('div', { class: 'tl-head' },
          el('h3', { class: 'tl-title' }, ev.title),
          badges.length ? el('span', { class: 'badges' }, badges.map(badgeEl)) : null),
        el('p', { class: 'tl-meta' }, rec.id + ' · ' + (rec.formRaw || rec.form) + (rec.dateValid ? ' · filed ' + formatDateShort(rec.dateIso) : '')),
        eventDetailLines(rec).map(function (line) { return el('p', { class: 'tl-desc' }, line); }),
        rec.flags.filter(function (f) { return f.code === 'scale-suspicion' || f.code === 'loan-order'; }).map(function (f) { return el('p', { class: 'tl-desc' }, 'Flag: ' + f.message); }));

      frag.appendChild(el('li', { class: itemClass },
        el('span', { class: 'tl-dot', 'aria-hidden': 'true' }), dateEl, bodyEl));
    });

    list.appendChild(frag);
  }

  /* ---- Story ---- */

  function renderStory(model) {
    const root = document.getElementById('story-content');
    clear(root);
    (model.story || []).forEach(function (block) {
      if (block.kind === 'intro') {
        root.appendChild(el('div', { class: 'story-intro' }, block.paragraphs.map(function (p) { return el('p', null, p); })));
        return;
      }
      if (block.kind === 'year') {
        const facts = el('div', { class: 'story-facts' }, (block.facts || []).map(function (f) {
          return el('div', { class: 'story-fact' },
            el('span', { class: 'story-fact__label' }, f.label),
            el('span', { class: 'story-fact__value' + (f.tone ? ' tone--' + f.tone : '') }, f.value));
        }));
        const body = el('div', { class: 'story-body' },
          block.paragraphs.map(function (p) { return el('p', null, p); }),
          block.notes.map(function (n) { return el('p', { class: 'story-flagnote' }, n); }));
        root.appendChild(el('article', { class: 'story-year' },
          el('div', { class: 'story-year__side' },
            el('h3', null, block.heading),
            block.badges.length ? el('span', { class: 'badges' }, block.badges.map(badgeEl)) : null,
            facts),
          body));
        return;
      }
      if (block.kind === 'closing') {
        root.appendChild(el('div', { class: 'story-closing' },
          el('h3', null, block.heading),
          el('ul', null, block.items.map(function (item) { return el('li', null, item); }))));
      }
    });
  }

  /* ---- Anomalies ---- */

  const SEVERITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };

  function renderAnomalies(model) {
    const list = document.getElementById('anomaly-list');
    clear(list);
    if (!model.anomalies.length) {
      list.appendChild(el('p', { class: 'metric-empty' }, 'No data anomalies were found in the filing records.'));
      return;
    }
    const frag = document.createDocumentFragment();
    model.anomalies.forEach(function (a) {
      const card = el('article', { class: 'anomaly-card anomaly-card--' + a.severity },
        el('div', { class: 'anomaly-head' },
          el('span', { class: 'severity severity--' + a.severity }, SEVERITY_LABEL[a.severity] || a.severity),
          el('h3', null, a.title)),
        a.summary ? el('p', { class: 'anomaly-summary' }, a.summary) : null,
        a.items.length ? el('ul', { class: 'anomaly-items' }, a.items.map(function (item) { return el('li', null, item); })) : null,
        a.handling ? el('p', { class: 'anomaly-handling' }, el('strong', null, 'How the app handles it: '), a.handling) : null,
        a.refs.length ? el('div', { class: 'anomaly-refs' }, a.refs.map(function (ref) { return el('span', { class: 'ref-chip' }, ref); })) : null);
      frag.appendChild(card);
    });
    list.appendChild(frag);
  }

  /* ---- Revenue movement table ---- */

  const MOVEMENT_STATUS = {
    base: ['Base year', 'base'],
    normal: ['Normal', 'normal'],
    'early-growth': ['Early growth', 'early'],
    sharp: ['Flagged: sharp', 'sharp'],
    extreme: ['Flagged: extreme', 'extreme'],
    unavailable: ['Not comparable', 'muted'],
    missing: ['No data', 'muted']
  };

  function renderMovementsTable(model) {
    const body = document.getElementById('movement-body');
    clear(body);
    if (!model.movements.length) {
      body.appendChild(el('tr', null, el('td', { colspan: '5' }, 'No financial years are on record, so there are no movements to check.')));
      return;
    }
    const frag = document.createDocumentFragment();
    model.movements.forEach(function (m) {
      const meta = MOVEMENT_STATUS[m.status] || [m.status, 'muted'];
      const flagged = m.status === 'sharp' || m.status === 'extreme';
      const rowClass = flagged ? 'row--flag' : m.status === 'missing' ? 'row--missing' : null;
      frag.appendChild(el('tr', rowClass ? { class: rowClass } : null,
        el('td', null, 'FY ' + m.fy),
        el('td', { class: 'num' }, m.revenue != null ? formatNumber(m.revenue, 2) : '—'),
        el('td', { class: 'num' }, m.pct != null ? formatPct(m.pct, true) : '—'),
        el('td', null, el('span', { class: 'table-status table-status--' + meta[1] }, meta[0])),
        el('td', null, m.note || '—')));
    });
    body.appendChild(frag);
  }

  /* ---- Methodology ---- */

  function renderMethodology(model) {
    const c = model.counts;
    const sourceEl = document.getElementById('methodology-source');
    let text = 'Source: ' + state.dataUrl + ' · ' + c.raw + ' ' + plural(c.raw, 'record') + ' in the file · ' + c.unique + ' unique · ' + c.duplicates + ' ' + plural(c.duplicates, 'duplicate') + ' removed · ' + c.primaryAccounts + ' primary accounts ' + plural(c.primaryAccounts, 'record') + ' · ' + c.supersededAccounts + ' superseded · ' + model.anomalies.length + ' ' + plural(model.anomalies.length, 'anomaly', 'anomalies') + ' found (listed in Data anomalies).';
    if (c.malformed) text += ' ' + c.malformed + ' malformed ' + plural(c.malformed, 'entry', 'entries') + ' skipped.';
    sourceEl.textContent = text;

    const examples = document.getElementById('methodology-examples');
    clear(examples);
    const sampleLines = [];
    ['rupees', 'lakhs', 'crores'].forEach(function (key) {
      const rec = model.records.find(function (r) { return r.type === 'accounts' && r.role !== 'unlinked' && r.unitKey === key && r.revenueStatus === 'ok' && r.revenueRaw != null; });
      if (!rec) return;
      const op = key === 'rupees' ? '÷ 100,000' : key === 'crores' ? '× 100' : '× 1';
      sampleLines.push(rec.id + ' (FY ' + rec.fyLabel + '): revenue ' + formatNumber(rec.revenueRaw, 2) + ' ' + rec.unitRaw + ' ' + op + ' → ' + formatLakh(rec.revenueLakh) + '.');
    });
    if (sampleLines.length) {
      examples.appendChild(el('p', null, 'Conversions from this file:'));
      examples.appendChild(el('ul', null, sampleLines.map(function (line) { return el('li', null, line); })));
    }
  }

  /* ---- Page states and start-up ---- */

  function show(id) { const node = document.getElementById(id); if (node) node.hidden = false; }
  function hide(id) { const node = document.getElementById(id); if (node) node.hidden = true; }

  function renderFatal(error) {
    state.model = null;
    hideChartTooltip();
    hide('loading'); hide('empty'); hide('content'); show('fatal');
    document.getElementById('fatal-title').textContent = error.title || 'The filing data could not be loaded';
    document.getElementById('fatal-message').textContent = error.message || 'An unknown error occurred.';
    const hints = document.getElementById('fatal-hints');
    clear(hints);
    (error.hints || []).forEach(function (hint) { hints.appendChild(el('li', null, hint)); });
    document.title = 'Data problem — FileSure Company Story';
  }

  function renderEmpty(model) {
    state.model = model;
    hideChartTooltip();
    hide('loading'); hide('fatal'); hide('content'); show('empty');
    const companyEl = document.getElementById('empty-company');
    if (model.company && !model.company.nameMissing) {
      companyEl.textContent = model.company.name;
      companyEl.hidden = false;
    } else {
      companyEl.hidden = true;
    }
    document.getElementById('empty-message').textContent = 'The file ' + state.dataUrl + ' is valid JSON, but its “filings” list is empty, so there is nothing to show. No figures are invented or estimated.';
    document.title = 'No records — FileSure Company Story';
  }

  function renderAll(model) {
    state.model = model;
    hide('loading'); hide('fatal'); hide('empty'); show('content');
    document.title = (model.company.nameMissing ? 'Company Story' : model.company.name) + ' — FileSure';
    renderOverview(model);
    renderDashboard(model);
    renderTimeline(model);
    renderStory(model);
    renderAnomalies(model);
    renderMovementsTable(model);
    renderMethodology(model);
    renderCharts();
  }

  function loadData(url) {
    state.dataUrl = url;
    hide('fatal'); hide('empty'); hide('content'); show('loading');
    hideChartTooltip();
    const fail = function (error) { renderFatal(error); };
    fetch(url, { cache: 'no-store' }).then(function (response) {
      if (!response.ok) {
        fail({
          title: 'The filing data file could not be loaded (HTTP ' + response.status + ')',
          message: 'The page asked for ' + url + ', but the server returned HTTP ' + response.status + '.',
          hints: ['Check that the file ' + url + ' exists in the site folder.', 'Check that the server is running in the project folder.', 'Reload this page after fixing the file.']
        });
        return;
      }
      return response.text().then(function (text) {
        const result = parseFilingsText(text);
        if (!result.ok) { fail(result.error); return; }
        if (result.model.empty) { renderEmpty(result.model); return; }
        try {
          renderAll(result.model);
        } catch (err) {
          fail({
            title: 'The page could not show the data',
            message: err && err.message ? err.message : String(err),
            hints: ['Reload the page.', 'If the problem continues, check the browser console for details.']
          });
        }
      });
    }).catch(function () {
      const isFile = window.location.protocol === 'file:';
      fail({
        title: 'The filing data could not be loaded',
        message: isFile ? 'The page was opened directly from a file (file://), and the browser blocks reading data/filings.json that way.' : 'The request for ' + url + ' failed. Check that the file exists and the server is running.',
        hints: isFile
          ? ['Run a local web server in the project folder, for example: python -m http.server 8000', 'Then open http://127.0.0.1:8000/ in the browser.']
          : ['Check that ' + url + ' exists in the site folder.', 'If you are using a local server, check that it is running.', 'Reload this page to try again.']
      });
    });
  }

  function init() {
    const retry = document.getElementById('retry-btn');
    if (retry) retry.addEventListener('click', function () { loadData(state.dataUrl); });

    window.addEventListener('resize', function () {
      hideChartTooltip();
      if (state.resizeTimer) clearTimeout(state.resizeTimer);
      state.resizeTimer = setTimeout(function () {
        const content = document.getElementById('content');
        if (state.model && state.model.series && !state.model.empty && content && !content.hidden) renderCharts();
      }, 150);
    });
    let scrollFrame = 0;
    window.addEventListener('scroll', function () {
      if (!state.tooltipTarget || scrollFrame) return;
      scrollFrame = requestAnimationFrame(function () {
        scrollFrame = 0;
        repositionTooltip();
      });
    }, true);
    document.addEventListener('pointerdown', function (ev) {
      if (!state.tooltipTarget) return;
      const target = ev.target;
      if (target === state.tooltipTarget) return;
      if (target && typeof target.closest === 'function' && target.closest('.bar, .gap-box')) return;
      hideChartTooltip();
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') hideChartTooltip(); });

    let url = 'data/filings.json';
    try {
      const param = new URLSearchParams(window.location.search).get('data');
      if (param && param.trim()) url = param.trim();
    } catch (err) { /* keep the default path */ }
    loadData(url);
  }

  const api = {
    parseFilingsText: parseFilingsText,
    parseFilingsData: parseFilingsData,
    buildModel: buildModel,
    buildStory: buildStory,
    buildChartGeometry: buildChartGeometry,
    buildTooltipData: buildTooltipData,
    niceTicks: niceTicks,
    barPath: barPath,
    normalizeUnit: normalizeUnit,
    convertToLakh: convertToLakh,
    convertFinancial: convertFinancial,
    parseFilingDate: parseFilingDate,
    parseFinancialYear: parseFinancialYear,
    classifyForm: classifyForm,
    computeGrowth: computeGrowth,
    growthPctValue: growthPctValue,
    marginPct: marginPct,
    formatNumber: formatNumber,
    formatLakh: formatLakh,
    formatDeltaLakh: formatDeltaLakh,
    formatPct: formatPct,
    formatDateLong: formatDateLong,
    formatDateShort: formatDateShort,
    eventTitle: eventTitle,
    eventBadges: eventBadges,
    eventDetailLines: eventDetailLines
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.FileSure = api;

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
