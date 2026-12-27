/*
 * FileSure — Company Story · core tests
 * Run: node tests/run-tests.js
 * Uses only Node built-ins. No test framework is needed.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const api = require('../app.js');

const ROOT = path.join(__dirname, '..');
const dataText = fs.readFileSync(path.join(ROOT, 'data', 'filings.json'), 'utf8');
const dataModel = api.parseFilingsText(dataText).model;

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  PASS  ' + name);
  } catch (err) {
    failures.push({ name, err });
    console.log('  FAIL  ' + name + '\n        ' + (err && err.message ? err.message.split('\n')[0] : err));
  }
}
function approx(actual, expected, tolerance, label) {
  const tol = tolerance == null ? 0.0001 : tolerance;
  assert.ok(typeof actual === 'number' && Math.abs(actual - expected) <= tol, (label || 'value') + ': expected ' + expected + ' (±' + tol + '), got ' + actual);
}
function collectStrings(value, out) {
  out = out || [];
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach(function (v) { collectStrings(v, out); });
  else if (value && typeof value === 'object') Object.keys(value).forEach(function (k) { collectStrings(value[k], out); });
  return out;
}

console.log('\nFileSure — Company Story tests\n');

/* ---------------- Unit conversion ---------------- */

test('INR converts to ₹ lakh by dividing by 100,000', function () {
  const r = api.convertToLakh(1840000, 'rupees');
  assert.strictEqual(r.status, 'ok');
  approx(r.value, 18.4);
  approx(api.convertToLakh(-310000, 'rupees').value, -3.1);
  approx(api.convertToLakh('1200000', 'INR').value, 12);
});

test('Lakhs stay unchanged', function () {
  const r = api.convertToLakh(96.4, 'lakhs');
  assert.strictEqual(r.status, 'ok');
  approx(r.value, 96.4);
  approx(api.convertToLakh(214.7, 'Lakh').value, 214.7);
});

test('Crores multiply by 100', function () {
  const r = api.convertToLakh(6.38, 'crores');
  assert.strictEqual(r.status, 'ok');
  approx(r.value, 638);
  approx(api.convertToLakh(0.54, 'Crore').value, 54);
});

test('Zero is a valid value, missing values are not zero', function () {
  const zero = api.convertToLakh(0, 'lakhs');
  assert.strictEqual(zero.status, 'ok');
  assert.strictEqual(zero.value, 0);
  assert.strictEqual(api.convertToLakh(null, 'lakhs').status, 'missing');
  assert.strictEqual(api.convertToLakh(undefined, 'lakhs').value, null);
  assert.strictEqual(api.convertToLakh('', 'lakhs').status, 'missing');
  assert.strictEqual(api.convertToLakh('abc', 'lakhs').status, 'missing');
});

test('Unsupported or missing units are flagged, not guessed', function () {
  const bad = api.convertToLakh(75, 'dollars');
  assert.strictEqual(bad.status, 'unsupported-unit');
  assert.strictEqual(bad.value, null);
  const noUnit = api.convertToLakh(75, null);
  assert.strictEqual(noUnit.status, 'missing-unit');
  assert.strictEqual(noUnit.value, null);
  assert.strictEqual(api.convertToLakh(75, 'millions').status, 'unsupported-unit');
});

test('INR-named fields use the rupee conversion', function () {
  const recs = dataModel.records;
  const inc = recs.find(function (r) { return r.id === 'S1001'; });
  approx(inc.capitalLakh, 1);
  const all = recs.find(function (r) { return r.id === 'S1077'; });
  approx(all.raisedLakh, 45);
  const loan = recs.find(function (r) { return r.id === 'S1102'; });
  approx(loan.loanLakh, 120);
});

/* ---------------- Dates and financial years ---------------- */

test('Dates: ISO and DD/MM/YYYY are accepted', function () {
  assert.strictEqual(api.parseFilingDate('2016-07-11').iso, '2016-07-11');
  const dmy = api.parseFilingDate('29/10/2019');
  assert.strictEqual(dmy.iso, '2019-10-29');
  assert.strictEqual(dmy.format, 'dmy');
  assert.strictEqual(api.parseFilingDate('2022-12-15').format, 'iso');
});

test('Dates: impossible dates and junk are rejected', function () {
  assert.strictEqual(api.parseFilingDate('2023-02-30'), null);
  assert.strictEqual(api.parseFilingDate('31/02/2021'), null);
  assert.strictEqual(api.parseFilingDate('29/10/2019abc'), null);
  assert.strictEqual(api.parseFilingDate('not a date'), null);
  assert.strictEqual(api.parseFilingDate(''), null);
  assert.strictEqual(api.parseFilingDate(null), null);
  assert.strictEqual(api.parseFilingDate(20191029), null);
});

test('Financial years: YYYY-YY is parsed and checked', function () {
  assert.deepStrictEqual(api.parseFinancialYear('2016-17'), { start: 2016, end: 2017, label: '2016-17' });
  assert.deepStrictEqual(api.parseFinancialYear('1999-00'), { start: 1999, end: 2000, label: '1999-00' });
  assert.strictEqual(api.parseFinancialYear('2016-18'), null);
  assert.strictEqual(api.parseFinancialYear('FY2016'), null);
  assert.strictEqual(api.parseFinancialYear(null), null);
});

test('Form types are classified', function () {
  assert.strictEqual(api.classifyForm('Incorporation'), 'incorporation');
  assert.strictEqual(api.classifyForm('Accounts'), 'accounts');
  assert.strictEqual(api.classifyForm('Annual return'), 'annual-return');
  assert.strictEqual(api.classifyForm('Share allotment'), 'share-allotment');
  assert.strictEqual(api.classifyForm('Loan registered'), 'loan-registered');
  assert.strictEqual(api.classifyForm('Loan repaid'), 'loan-repaid');
  assert.strictEqual(api.classifyForm('Director left'), 'director-left');
  assert.strictEqual(api.classifyForm('Director joined'), 'director-joined');
  assert.strictEqual(api.classifyForm('Something else'), 'other');
});

/* ---------------- Formatting ---------------- */

test('Number and percentage formatting', function () {
  assert.strictEqual(api.formatLakh(1124.6), '₹1,124.6 L');
  assert.strictEqual(api.formatLakh(-22.6), '−₹22.6 L');
  assert.strictEqual(api.formatLakh(0), '₹0 L');
  assert.strictEqual(api.formatLakh(null), '—');
  assert.strictEqual(api.formatPct(54.5168, true), '+54.5%');
  assert.strictEqual(api.formatPct(-98.6034, true), '−98.6%');
  assert.strictEqual(api.formatPct(12521.773, true), '+12,521.8%');
  assert.strictEqual(api.formatPct(9.0965, false), '9.1%');
  assert.strictEqual(api.formatPct(-11.397, false), '−11.4%');
  assert.strictEqual(api.formatDateLong('2016-07-11'), '11 July 2016');
  assert.strictEqual(api.formatDateShort('2019-10-29'), '29 Oct 2019');
});

test('Growth edge cases return a reason, not a fake number', function () {
  approx(api.computeGrowth(150, 100).pct, 50);
  assert.strictEqual(api.computeGrowth(5, 0).pct, null);
  assert.strictEqual(api.computeGrowth(5, -10).pct, null);
  assert.ok(api.computeGrowth(5, -10).reason.length > 0);
  assert.strictEqual(api.computeGrowth(null, 100).pct, null);
  assert.strictEqual(api.computeGrowth(100, null).pct, null);
  approx(api.growthPctValue(1124.6, 891), 26.2177, 0.001);
});

/* ---------------- Real data: counts and overview ---------------- */

test('Real file: counts match the source JSON', function () {
  assert.strictEqual(dataModel.counts.raw, 19);
  assert.strictEqual(dataModel.counts.unique, 18);
  assert.strictEqual(dataModel.counts.duplicates, 1);
  assert.strictEqual(dataModel.counts.malformed, 0);
  assert.strictEqual(dataModel.counts.primaryAccounts, 8);
  assert.strictEqual(dataModel.counts.supersededAccounts, 1);
});

test('Real file: overview fields', function () {
  const ov = dataModel.overview;
  assert.strictEqual(dataModel.company.name, 'Tarangini Packaging Private Limited');
  assert.ok(dataModel.company.note.indexOf('made up') !== -1);
  assert.strictEqual(ov.incorporation.id, 'S1001');
  assert.strictEqual(ov.incorporation.dateIso, '2016-07-11');
  assert.deepStrictEqual(ov.directors, ['Meera Joshi', 'Arvind Rao']);
  assert.strictEqual(ov.reportingPeriod.fromLabel, '2016-17');
  assert.strictEqual(ov.reportingPeriod.toLabel, '2024-25');
  assert.strictEqual(ov.reportingPeriod.totalYears, 9);
  assert.strictEqual(ov.reportingPeriod.yearsOnRecord, 8);
  assert.strictEqual(ov.filingRecords.raw, 19);
  assert.strictEqual(ov.filingRecords.unique, 18);
});

/* ---------------- Real data: series and unit normalization ---------------- */

test('Real file: yearly series uses normalized ₹ lakh values', function () {
  const expectedRevenue = [18.4, 96.4, 214.7, 198.3, null, 412.9, 638, 8.91, 1124.6];
  const expectedProfit = [-3.1, 4.1, 18.2, -22.6, null, 29.8, 54, 0.77, 102.3];
  const expectedFy = ['2016-17', '2017-18', '2018-19', '2019-20', '2020-21', '2021-22', '2022-23', '2023-24', '2024-25'];
  assert.strictEqual(dataModel.series.length, 9);
  dataModel.series.forEach(function (entry, i) {
    assert.strictEqual(entry.fy, expectedFy[i]);
    if (expectedRevenue[i] == null) {
      assert.strictEqual(entry.revenueLakh, null, entry.fy + ' revenue must stay null');
      assert.strictEqual(entry.profitLakh, null, entry.fy + ' profit must stay null');
      assert.strictEqual(entry.primary, null);
    } else {
      approx(entry.revenueLakh, expectedRevenue[i], 0.0001, entry.fy + ' revenue');
      approx(entry.profitLakh, expectedProfit[i], 0.0001, entry.fy + ' profit');
      assert.ok(entry.primary, entry.fy + ' must have a primary record');
    }
  });
});

test('Real file: units are converted per filing (rupees, lakhs, crores)', function () {
  assert.strictEqual(dataModel.series[0].primary.id, 'S1014');
  assert.strictEqual(dataModel.series[0].primary.unitKey, 'rupees');
  assert.strictEqual(dataModel.series[6].primary.id, 'S1204');
  assert.strictEqual(dataModel.series[6].primary.unitKey, 'crores');
  assert.strictEqual(dataModel.series[8].primary.unitKey, 'lakhs');
  const unitCounts = {};
  dataModel.unitsUsed.forEach(function (u) { unitCounts[u.key] = u.count; });
  assert.deepStrictEqual(unitCounts, { rupees: 1, lakhs: 7, crores: 1 });
});

/* ---------------- Duplicate detection ---------------- */

test('Duplicate S1081 is detected and counted once', function () {
  const s1081 = dataModel.records.filter(function (r) { return r.id === 'S1081'; });
  assert.strictEqual(s1081.length, 1, 'unique records should hold one S1081');
  assert.strictEqual(s1081[0].index, 6, 'the first S1081 (in file order) is kept');
  assert.strictEqual(s1081[0].duplicateCount, 1);
  const timelineS1081 = dataModel.timeline.filter(function (e) { return e.id === 'S1081'; });
  assert.strictEqual(timelineS1081.length, 1);
  assert.strictEqual(timelineS1081[0].dateIso, '2019-10-29');
  const dup = dataModel.anomalies.find(function (a) { return a.type === 'duplicate'; });
  assert.ok(dup, 'duplicate anomaly should exist');
  assert.ok(dup.title.indexOf('S1081') !== -1);
  const text = collectStrings(dup).join(' ');
  assert.ok(text.indexOf('29/10/2019') !== -1, 'raw DD/MM/YYYY date should be shown');
  assert.ok(text.indexOf('2019-10-29') !== -1, 'normalized date should be shown');
  assert.strictEqual(dataModel.series[2].primary.id, 'S1081');
  assert.strictEqual(dataModel.series[2].superseded.length, 0);
});

/* ---------------- Revised filing selection ---------------- */

test('Revised filing S1171 is the primary FY 2021-22 record; S1166 is retained', function () {
  const fy = dataModel.series.find(function (e) { return e.fy === '2021-22'; });
  assert.strictEqual(fy.primary.id, 'S1171');
  approx(fy.revenueLakh, 412.9);
  approx(fy.profitLakh, 29.8);
  assert.strictEqual(fy.superseded.length, 1);
  assert.strictEqual(fy.superseded[0].id, 'S1166');
  assert.strictEqual(fy.superseded[0].role, 'superseded');
  assert.strictEqual(fy.superseded[0].supersededBy, 'S1171');
  approx(fy.superseded[0].revenueLakh, 402.9);
  approx(fy.superseded[0].profitLakh, 31.5);

  const s1166Timeline = dataModel.timeline.find(function (e) { return e.id === 'S1166'; });
  const s1171Timeline = dataModel.timeline.find(function (e) { return e.id === 'S1171'; });
  assert.ok(s1166Timeline && s1171Timeline, 'both records stay in the timeline');
  assert.strictEqual(api.eventBadges(s1171Timeline.record).some(function (b) { return /Revised/.test(b.text); }), true);
  assert.strictEqual(api.eventBadges(s1166Timeline.record).some(function (b) { return /Superseded by S1171/.test(b.text); }), true);

  const rev = dataModel.anomalies.find(function (a) { return a.type === 'revised'; });
  assert.ok(rev);
  assert.ok(rev.title.indexOf('S1166') !== -1 && rev.title.indexOf('S1171') !== -1);
  const text = collectStrings(rev).join(' ');
  assert.ok(text.indexOf('₹10 L') !== -1 || text.indexOf('+₹10 L') !== -1, 'revenue difference should be shown');
  assert.ok(text.indexOf('−₹1.7 L') !== -1, 'profit difference should be shown');
  assert.ok(rev.handling.indexOf('S1171') !== -1);
});

/* ---------------- Missing-year handling ---------------- */

test('Missing FY 2020-21 is a gap, not zero', function () {
  const gap = dataModel.series.find(function (e) { return e.fy === '2020-21'; });
  assert.strictEqual(gap.primary, null);
  assert.strictEqual(gap.hasAccounts, false);
  assert.strictEqual(gap.revenueLakh, null);
  assert.strictEqual(gap.profitLakh, null);
  assert.strictEqual(gap.revenueStatus, 'no-accounts');
  assert.deepStrictEqual(dataModel.missingYears, ['2020-21']);
  const anomaly = dataModel.anomalies.find(function (a) { return a.type === 'missing-year'; });
  assert.ok(anomaly);
  assert.ok(anomaly.title.indexOf('2020-21') !== -1);
  assert.ok(anomaly.handling.indexOf('not treated as zero') !== -1);

  const row = dataModel.movements.find(function (m) { return m.fy === '2020-21'; });
  assert.strictEqual(row.status, 'missing');
  assert.strictEqual(row.revenue, null);
  assert.strictEqual(row.pct, null);
  const nextRow = dataModel.movements.find(function (m) { return m.fy === '2021-22'; });
  assert.strictEqual(nextRow.status, 'unavailable');
  assert.strictEqual(nextRow.pct, null);
  assert.ok(nextRow.note.indexOf('FY 2020-21') !== -1);
});

/* ---------------- Dashboard ---------------- */

test('Dashboard: latest figures, margin and growth', function () {
  const d = dataModel.dashboard;
  assert.strictEqual(d.hasData, true);
  assert.strictEqual(d.latestFy, '2024-25');
  assert.strictEqual(d.latestId, 'S1266');
  assert.strictEqual(d.priorFy, '2023-24');
  approx(d.revenue, 1124.6);
  approx(d.profit, 102.3);
  approx(d.marginPct, (102.3 / 1124.6) * 100, 0.0001);
  approx(d.marginPct, 9.0966, 0.0005);
  approx(d.revenueGrowth.pct, ((1124.6 - 8.91) / 8.91) * 100, 0.0001);
  approx(d.revenueGrowth.pct, 12521.77, 0.01);
  approx(d.profitGrowth.pct, ((102.3 - 0.77) / 0.77) * 100, 0.0001);
  approx(d.profitGrowth.pct, 13185.71, 0.01);
  assert.strictEqual(d.revenueGrowth.flagged, true, 'growth based on flagged FY 2023-24 must carry a warning');
  assert.strictEqual(d.profitGrowth.flagged, true);
  assert.ok(d.revenueGrowth.note.indexOf('2023-24') !== -1);
});

/* ---------------- Revenue movements and unit suspicion ---------------- */

test('Revenue movement statuses and values', function () {
  const byFy = {};
  dataModel.movements.forEach(function (m) { byFy[m.fy] = m; });
  assert.strictEqual(byFy['2016-17'].status, 'base');
  assert.strictEqual(byFy['2017-18'].status, 'early-growth');
  assert.strictEqual(byFy['2018-19'].status, 'early-growth');
  assert.strictEqual(byFy['2019-20'].status, 'normal');
  assert.strictEqual(byFy['2020-21'].status, 'missing');
  assert.strictEqual(byFy['2021-22'].status, 'unavailable');
  assert.strictEqual(byFy['2022-23'].status, 'sharp');
  assert.strictEqual(byFy['2023-24'].status, 'extreme');
  assert.strictEqual(byFy['2024-25'].status, 'extreme');
  approx(byFy['2017-18'].pct, 423.9130, 0.001);
  approx(byFy['2018-19'].pct, 122.7178, 0.001);
  approx(byFy['2019-20'].pct, -7.6386, 0.001);
  approx(byFy['2022-23'].pct, 54.5168, 0.001);
  approx(byFy['2023-24'].pct, -98.6034, 0.001);
  approx(byFy['2024-25'].pct, 12521.7733, 0.01);
});

test('FY 2023-24 unit label is flagged, not corrected', function () {
  const entry = dataModel.series.find(function (e) { return e.fy === '2023-24'; });
  approx(entry.revenueLakh, 8.91, 0.0001, 'reported value must stay as filed');
  approx(entry.profitLakh, 0.77, 0.0001);
  assert.ok(entry.scaleSuspicion, 'scale suspicion should be attached');
  approx(entry.scaleSuspicion.altRevenueLakh, 891);
  approx(entry.scaleSuspicion.altProfitLakh, 77);
  approx(entry.scaleSuspicion.altRevenueGrowthPct, 26.2177, 0.001);
  approx(entry.scaleSuspicion.altProfitGrowthPct, 32.8571, 0.001);
  assert.ok(entry.primary.flags.some(function (f) { return f.code === 'scale-suspicion'; }));
  const anomaly = dataModel.anomalies.find(function (a) { return a.type === 'unit-suspicion'; });
  assert.ok(anomaly);
  assert.ok(anomaly.title.indexOf('S1239') !== -1);
  const text = collectStrings(anomaly).join(' ');
  assert.ok(text.indexOf('₹891 L') !== -1, 'hypothetical crore value should be shown');
  assert.ok(/hypothetical|Hypothetical/.test(text));
  assert.ok(text.indexOf('does not change the label') !== -1);
});

test('Unusual revenue movements anomaly lists FY 2022-23, FY 2023-24, FY 2024-25', function () {
  const anomaly = dataModel.anomalies.find(function (a) { return a.type === 'revenue-movements'; });
  assert.ok(anomaly);
  assert.ok(anomaly.title.indexOf('2022-23') !== -1 && anomaly.title.indexOf('2023-24') !== -1 && anomaly.title.indexOf('2024-25') !== -1);
  const text = collectStrings(anomaly).join(' ');
  assert.ok(text.indexOf('54.5%') !== -1);
  assert.ok(text.indexOf('98.6%') !== -1);
  assert.ok(text.indexOf('12,521.8%') !== -1);
  assert.ok(text.indexOf('26.2%') !== -1, 'hypothetical growth should be shown');
  assert.ok(text.indexOf('profit growth +32.9%') !== -1);
  assert.ok(text.indexOf('hypothetical') !== -1 || text.indexOf('Hypothetical') !== -1);
});

test('Loan repayment before registration is detected with day count', function () {
  assert.strictEqual(dataModel.loanPairs.length, 1);
  assert.strictEqual(dataModel.loanPairs[0].repayId, 'S1190');
  assert.strictEqual(dataModel.loanPairs[0].regId, 'S1102');
  assert.strictEqual(dataModel.loanPairs[0].days, 204);
  const anomaly = dataModel.anomalies.find(function (a) { return a.type === 'loan-order'; });
  assert.ok(anomaly);
  const text = collectStrings(anomaly).join(' ');
  assert.ok(text.indexOf('30 June 2019') !== -1);
  assert.ok(text.indexOf('20 January 2020') !== -1);
  assert.ok(text.indexOf('204 days') !== -1);
  assert.ok(text.indexOf('Sample Bank') !== -1);
  const s1190 = dataModel.records.find(function (r) { return r.id === 'S1190'; });
  assert.ok(s1190.flags.some(function (f) { return f.code === 'loan-order'; }));
});

test('All expected anomalies are present', function () {
  const types = dataModel.anomalies.map(function (a) { return a.type; });
  ['duplicate', 'revised', 'missing-year', 'loan-order', 'revenue-movements', 'unit-suspicion', 'mixed-units'].forEach(function (t) {
    assert.ok(types.indexOf(t) !== -1, 'missing anomaly type: ' + t);
  });
  assert.strictEqual(dataModel.anomalies.length, 7);
});

/* ---------------- Timeline ---------------- */

test('Timeline is sorted by date and keeps filing order on equal dates', function () {
  const tl = dataModel.timeline;
  assert.strictEqual(tl.length, 19, '18 unique records + 1 gap marker');
  let previous = -Infinity;
  tl.forEach(function (ev) {
    assert.ok(ev.sortTs >= previous, 'timeline out of order at ' + ev.id);
    previous = ev.sortTs;
  });
  assert.strictEqual(tl[0].id, 'S1001');
  assert.strictEqual(tl[0].dateIso, '2016-07-11');
  assert.strictEqual(tl[tl.length - 1].id, 'S1266');
  assert.deepStrictEqual(tl.map(function (e) { return e.id; }), [
    'S1001', 'S1014', 'S1015', 'S1042', 'S1043', 'S1077', 'S1190', 'S1081', 'S1102',
    'S1130', 'S1131', 'S1129', 'GAP-2020-21', 'S1166', 'S1171', 'S1204', 'S1205', 'S1239', 'S1266'
  ]);
  const sameDay = tl.filter(function (e) { return e.dateIso === '2020-12-02'; }).map(function (e) { return e.id; });
  assert.deepStrictEqual(sameDay, ['S1130', 'S1131']);
  assert.strictEqual(tl[6].dateIso, '2019-06-30', 'loan repayment appears before loan registration');
});

test('Timeline has all required event types', function () {
  const types = dataModel.timeline.map(function (e) { return e.kind === 'gap' ? 'gap' : e.type; });
  ['incorporation', 'share-allotment', 'loan-registered', 'loan-repaid', 'director-left', 'director-joined', 'accounts', 'annual-return', 'gap'].forEach(function (t) {
    assert.ok(types.indexOf(t) !== -1, 'timeline is missing: ' + t);
  });
  const titles = dataModel.timeline.map(function (e) { return e.title; });
  assert.ok(titles.indexOf('Incorporated') !== -1);
  assert.ok(titles.indexOf('Share allotment') !== -1);
  assert.ok(titles.indexOf('Loan registered') !== -1);
  assert.ok(titles.indexOf('Loan repaid') !== -1);
  assert.ok(titles.indexOf('Director left') !== -1);
  assert.ok(titles.indexOf('Director joined') !== -1);
  const s1171 = dataModel.timeline.find(function (e) { return e.id === 'S1171'; });
  assert.ok(api.eventDetailLines(s1171.record).some(function (l) { return /Revised filing/.test(l); }));
  const s1001 = dataModel.timeline.find(function (e) { return e.id === 'S1001'; });
  const lines = api.eventDetailLines(s1001.record).join(' ');
  assert.ok(lines.indexOf('Meera Joshi') !== -1 && lines.indexOf('Arvind Rao') !== -1);
  assert.ok(lines.indexOf('₹1 L') !== -1);
});

/* ---------------- Charts ---------------- */

test('Revenue chart geometry: 8 bars, 1 gap, flagged bar', function () {
  const g = api.buildChartGeometry({ series: dataModel.series, metric: 'revenue', width: 520, height: 300 });
  assert.strictEqual(g.empty, false);
  assert.strictEqual(g.barCount, 8);
  assert.strictEqual(g.gapCount, 1);
  assert.strictEqual(g.gaps[0].fy, '2020-21');
  assert.strictEqual(g.gaps[0].label, 'No data');
  assert.ok(g.bars.every(function (b) { return b.sign === 'positive'; }));
  const highest = g.bars.reduce(function (a, b) { return b.value > a.value ? b : a; });
  assert.strictEqual(highest.fy, '2024-25');
  const flaggedBars = g.bars.filter(function (b) { return b.flagged; });
  assert.deepStrictEqual(flaggedBars.map(function (b) { return b.fy; }), ['2023-24']);
  assert.ok(flaggedBars[0].flagY != null);
  assert.strictEqual(g.labelMode, 'full');
  g.bars.forEach(function (b) {
    assert.ok(b.height >= 2, 'bars must stay visible');
    assert.ok(b.y >= g.plot.top - 0.5 && b.y + b.height <= g.plot.bottom + 0.5, 'bars must stay inside the plot');
    assert.ok(b.x >= g.plot.left - 0.5 && b.x + b.width <= g.plot.right + 0.5, 'bars must stay inside the plot');
  });
  g.ticks.forEach(function (t) {
    assert.ok(t.y >= g.plot.top - 0.5 && t.y <= g.plot.bottom + 0.5);
  });
  assert.ok(g.ticks.some(function (t) { return t.value === 0; }), 'zero tick must exist');
  assert.ok(g.ticks[g.ticks.length - 1].value >= 1124.6, 'axis must cover the largest value');
  assert.ok(g.ticks[0].value <= 0, 'axis must start at or below zero');
});

test('Profit chart geometry: negative bars below the zero line', function () {
  const g = api.buildChartGeometry({ series: dataModel.series, metric: 'profit', width: 520, height: 300 });
  assert.strictEqual(g.empty, false);
  assert.strictEqual(g.barCount, 8);
  assert.strictEqual(g.gapCount, 1);
  const negatives = g.bars.filter(function (b) { return b.sign === 'negative'; });
  assert.deepStrictEqual(negatives.map(function (b) { return b.fy; }), ['2016-17', '2019-20']);
  negatives.forEach(function (b) {
    approx(b.y, g.zeroY, 0.001, 'negative bar starts at zero line');
    assert.ok(b.y + b.height > g.zeroY, 'negative bar must extend below the zero line');
  });
  const positives = g.bars.filter(function (b) { return b.sign === 'positive'; });
  assert.strictEqual(positives.length, 6);
  positives.forEach(function (b) {
    assert.ok(b.y + b.height <= g.zeroY + 0.001, 'positive bar must end at or above the zero line');
  });
  assert.ok(g.ticks[0].value <= -22.6, 'axis must include the largest loss');
  assert.ok(g.ticks[g.ticks.length - 1].value >= 102.3, 'axis must include the largest profit');
});

test('Chart geometry adapts to mobile width and long histories', function () {
  const mobile = api.buildChartGeometry({ series: dataModel.series, metric: 'revenue', width: 300, height: 250 });
  assert.strictEqual(mobile.barCount, 8);
  assert.strictEqual(mobile.labelMode, 'short');
  assert.strictEqual(mobile.compact, true);
  assert.strictEqual(mobile.width, 300, 'nine years fit the mobile width without scrolling');
  assert.ok(mobile.plot.width > 0 && mobile.plot.height > 0);
  mobile.bars.forEach(function (b) { assert.ok(b.x >= mobile.plot.left - 0.5 && b.x + b.width <= mobile.plot.right + 0.5); });
  assert.strictEqual(mobile.categories.every(function (c) { return c.showLabel; }), true, 'all nine labels fit at 300px');

  const narrow = api.buildChartGeometry({ series: dataModel.series, metric: 'revenue', width: 240, height: 250 });
  assert.strictEqual(narrow.labelEvery, 2, 'very narrow charts show every second label');
  assert.strictEqual(narrow.categories.filter(function (c) { return c.showLabel; }).length, 5);

  const longSeries = [];
  for (let y = 1980; y < 2025; y++) {
    longSeries.push({
      fy: y + '-' + String(y + 1).slice(-2), shortFy: String(y + 1).slice(-2),
      primary: { id: 'L' + y }, superseded: [], hasAccounts: true,
      revenueStatus: 'ok', profitStatus: 'ok', revenueLakh: 100 + (y - 1980) * 5, profitLakh: 10,
      flags: [], movement: null
    });
  }
  const longGeo = api.buildChartGeometry({ series: longSeries, metric: 'revenue', width: 520, height: 300 });
  assert.strictEqual(longGeo.barCount, 45);
  assert.ok(longGeo.width > 520, 'long histories should become horizontally scrollable');
  assert.ok(longGeo.plot.width / 45 >= 46, 'each year keeps a readable slot on long histories');
});

test('Empty chart geometry is reported, not drawn', function () {
  const g = api.buildChartGeometry({ series: [], metric: 'revenue', width: 520, height: 300 });
  assert.strictEqual(g.empty, true);
  assert.ok(g.reason.length > 0);
  const g2 = api.buildChartGeometry({ series: dataModel.series, metric: 'revenue', width: 520, height: 300 });
  assert.strictEqual(g2.empty, false);
});

test('Tooltip data: value, units, revision, loss and gap', function () {
  const revEntry = dataModel.series.find(function (e) { return e.fy === '2016-17'; });
  const revTip = api.buildTooltipData(revEntry, 'revenue');
  assert.strictEqual(revTip.valueText, '₹18.4 L');
  assert.ok(revTip.lines.join(' ').indexOf('÷ 100,000') !== -1);
  assert.ok(revTip.lines.join(' ').indexOf('S1014') !== -1);

  const croreTip = api.buildTooltipData(dataModel.series.find(function (e) { return e.fy === '2022-23'; }), 'revenue');
  assert.strictEqual(croreTip.valueText, '₹638 L');
  assert.ok(croreTip.lines.join(' ').indexOf('× 100') !== -1);

  const lossTip = api.buildTooltipData(dataModel.series.find(function (e) { return e.fy === '2019-20'; }), 'profit');
  assert.strictEqual(lossTip.valueText, 'Loss ₹22.6 L');
  assert.strictEqual(lossTip.valueTone, 'negative');

  const revisedTip = api.buildTooltipData(dataModel.series.find(function (e) { return e.fy === '2021-22'; }), 'revenue');
  assert.ok(revisedTip.lines.join(' ').indexOf('Revised filing') !== -1);
  assert.ok(revisedTip.lines.join(' ').indexOf('S1166') !== -1);

  const gapTip = api.buildTooltipData(dataModel.series.find(function (e) { return e.fy === '2020-21'; }), 'revenue');
  assert.strictEqual(gapTip.valueText, 'No data');
  assert.strictEqual(gapTip.gap, true);
  assert.ok(gapTip.lines.join(' ').indexOf('not as zero') !== -1);

  const flaggedTip = api.buildTooltipData(dataModel.series.find(function (e) { return e.fy === '2023-24'; }), 'revenue');
  assert.ok(flaggedTip.warns.length > 0);
  assert.ok(flaggedTip.lines.join(' ').indexOf('−98.6%') !== -1);
});

test('SVG bar path builder returns closed paths', function () {
  const d1 = api.barPath(10, 20, 30, 60, 'positive');
  const d2 = api.barPath(10, 20, 30, 60, 'negative');
  assert.ok(/^M.*Z$/.test(d1) && /^M.*Z$/.test(d2));
  assert.ok(d1 !== d2);
});

/* ---------------- Error handling: bad files ---------------- */

test('Empty file text gives an understandable error', function () {
  const r = api.parseFilingsText('');
  assert.strictEqual(r.ok, false);
  assert.ok(/empty/i.test(r.error.title));
  assert.ok(r.error.message.length > 0);
  assert.ok(Array.isArray(r.error.hints) && r.error.hints.length > 0);
  assert.strictEqual(api.parseFilingsText('   \n ').ok, false);
});

test('Invalid JSON gives an understandable error', function () {
  const r = api.parseFilingsText('{ "company": "X", "filings": [ }');
  assert.strictEqual(r.ok, false);
  assert.ok(/not valid JSON/i.test(r.error.title));
  assert.ok(r.error.hints.length > 0);
  const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'invalid.json'), 'utf8');
  assert.strictEqual(api.parseFilingsText(fixture).ok, false);
});

test('Missing or wrong root properties are rejected clearly', function () {
  const cases = [
    ['{}', /no filings list/i],
    ['{"filings": "nope"}', /not a list/i],
    ['null', /not a JSON object/i],
    ['42', /not a JSON object/i],
    ['"text"', /not a JSON object/i]
  ];
  cases.forEach(function (pair) {
    const r = api.parseFilingsText(pair[0]);
    assert.strictEqual(r.ok, false, pair[0] + ' should fail');
    assert.ok(pair[1].test(r.error.title), pair[0] + ' → ' + r.error.title);
  });
});

test('Empty filings list is a valid empty state', function () {
  const r = api.parseFilingsText(fs.readFileSync(path.join(__dirname, 'fixtures', 'empty-list.json'), 'utf8'));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.model.empty, true);
  assert.strictEqual(r.model.company.name, 'Empty List Example Private Limited');
  assert.strictEqual(r.model.counts.raw, 0);
  const bare = api.parseFilingsText('{"filings": []}');
  assert.strictEqual(bare.ok, true);
  assert.strictEqual(bare.model.empty, true);
  assert.strictEqual(bare.model.company.nameMissing, true);
});

test('Missing properties, unsupported units, bad dates and conflicts do not crash', function () {
  const r = api.parseFilingsText(fs.readFileSync(path.join(__dirname, 'fixtures', 'messy.json'), 'utf8'));
  assert.strictEqual(r.ok, true);
  const m = r.model;
  assert.strictEqual(m.company.name, 'Messy Data Example');
  assert.strictEqual(m.counts.raw, 7);
  assert.strictEqual(m.counts.unique, 6, 'conflicting T5 duplicate is dropped from the series');
  assert.strictEqual(m.counts.duplicates, 1);

  // T3: unsupported unit -> no value, flagged
  const fy2122 = m.series.find(function (e) { return e.fy === '2021-22'; });
  assert.strictEqual(fy2122.primary.id, 'T3');
  assert.strictEqual(fy2122.revenueStatus, 'unsupported-unit');
  assert.strictEqual(fy2122.revenueLakh, null);
  assert.strictEqual(fy2122.profitLakh, null);
  assert.ok(fy2122.primary.flags.some(function (f) { return f.code === 'unsupported-unit'; }));

  // T2: revenue present, profit missing -> profit stays null
  const fy2021 = m.series.find(function (e) { return e.fy === '2020-21'; });
  approx(fy2021.revenueLakh, 50);
  assert.strictEqual(fy2021.profitStatus, 'missing');
  assert.strictEqual(fy2021.profitLakh, null);

  // T4: invalid date 2023-02-30 and missing revenue
  const t4 = m.records.find(function (x) { return x.id === 'T4'; });
  assert.strictEqual(t4.dateValid, false);
  assert.ok(t4.flags.some(function (f) { return f.code === 'invalid-date'; }));
  const fy2223 = m.series.find(function (e) { return e.fy === '2022-23'; });
  assert.strictEqual(fy2223.revenueStatus, 'missing');
  assert.strictEqual(fy2223.revenueLakh, null);
  approx(fy2223.profitLakh, 3);
  const lastTimeline = m.timeline[m.timeline.length - 1];
  assert.strictEqual(lastTimeline.id, 'T4', 'undated record is placed last');
  assert.strictEqual(lastTimeline.dateValid, false);

  // T5: conflict duplicate -> first kept, second dropped
  const t5 = m.records.filter(function (x) { return x.id === 'T5'; });
  assert.strictEqual(t5.length, 1);
  assert.strictEqual(t5[0].raw.lender, 'First Bank');
  const dupAnomaly = m.anomalies.find(function (a) { return a.type === 'duplicate'; });
  assert.strictEqual(dupAnomaly.severity, 'high');
  assert.ok(/Conflicting/.test(dupAnomaly.title));

  // Missing id record gets a temporary ID and a flag
  const rec7 = m.records.find(function (x) { return x.id === 'REC-7'; });
  assert.ok(rec7, 'record without ID should get a temporary ID');
  assert.ok(rec7.flags.some(function (f) { return f.code === 'missing-id'; }));

  // Charts treat missing/unsupported values as gaps
  const geo = api.buildChartGeometry({ series: m.series, metric: 'profit', width: 520, height: 300 });
  assert.strictEqual(geo.gapCount, 2, 'missing profit and unsupported unit are both gaps');
  assert.deepStrictEqual(geo.gaps.map(function (g) { return g.fy; }), ['2020-21', '2021-22']);
  const geoRev = api.buildChartGeometry({ series: m.series, metric: 'revenue', width: 520, height: 300 });
  assert.strictEqual(geoRev.gapCount, 2, 'unsupported unit and missing revenue are both gaps');
  assert.ok(m.anomalies.some(function (a) { return a.type === 'financial-data'; }), 'financial-data anomaly expected');
  assert.ok(m.anomalies.some(function (a) { return a.type === 'mixed-units'; }));

  // No story paragraph may contain broken tokens
  const storyText = collectStrings(m.story).join(' ');
  assert.ok(!/NaN|undefined|Infinity/.test(storyText), 'story must not contain NaN/undefined/Infinity');
});

test('Malformed entries are skipped and reported', function () {
  const r = api.parseFilingsData({ company: 'Malformed Test', filings: [null, 5, { id: 'M1', form: 'Incorporation', filed: '2021-01-01' }] });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.model.counts.raw, 3);
  assert.strictEqual(r.model.counts.unique, 1);
  assert.strictEqual(r.model.counts.malformed, 2);
  assert.ok(r.model.anomalies.some(function (a) { return a.title === 'Malformed records skipped'; }));
});

test('Long filing history builds quickly and stays sorted', function () {
  const filings = [];
  for (let y = 1985; y <= 2024; y++) {
    filings.push({ id: 'A' + y, form: 'Accounts', filed: y + 1 + '-10-30', financial_year: y + '-' + String(y + 1).slice(-2), unit: 'lakhs', revenue: 100 + (y - 1985) * 10, profit: 10 });
  }
  for (let i = 0; i < 560; i++) {
    const y = 1985 + (i % 40);
    filings.push({ id: 'R' + i, form: 'Annual return', filed: y + 1 + '-11-28', financial_year: y + '-' + String(y + 1).slice(-2), shareholders: 2 + (i % 5) });
  }
  const start = Date.now();
  const r = api.parseFilingsData({ company: 'Long History Ltd', filings: filings });
  const elapsed = Date.now() - start;
  assert.strictEqual(r.ok, true);
  const m = r.model;
  assert.strictEqual(m.counts.unique, 600);
  assert.strictEqual(m.series.length, 40);
  assert.strictEqual(m.timeline.length, 600);
  assert.ok(elapsed < 2000, '600 records should build in under 2 s (took ' + elapsed + ' ms)');
  let previous = -Infinity;
  m.timeline.forEach(function (ev) { assert.ok(ev.sortTs >= previous); previous = ev.sortTs; });
  const geo = api.buildChartGeometry({ series: m.series, metric: 'revenue', width: 520, height: 300 });
  assert.strictEqual(geo.barCount, 40);
  assert.ok(geo.width > 520);
  const storyText = collectStrings(m.story).join(' ');
  assert.ok(!/NaN|undefined|Infinity/.test(storyText));
});

/* ---------------- Story ---------------- */

test('Story covers every financial year and respects the data rules', function () {
  const blocks = dataModel.story;
  assert.strictEqual(blocks[0].kind, 'intro');
  assert.strictEqual(blocks[blocks.length - 1].kind, 'closing');
  const years = blocks.filter(function (b) { return b.kind === 'year'; });
  assert.strictEqual(years.length, 9);
  assert.deepStrictEqual(years.map(function (y) { return y.heading; }), ['FY 2016-17', 'FY 2017-18', 'FY 2018-19', 'FY 2019-20', 'FY 2020-21', 'FY 2021-22', 'FY 2022-23', 'FY 2023-24', 'FY 2024-25']);

  const intro = collectStrings(blocks[0]).join(' ');
  assert.ok(intro.indexOf('11 July 2016') !== -1);
  assert.ok(intro.indexOf('Meera Joshi and Arvind Rao') !== -1);
  assert.ok(intro.indexOf('FY 2020-21') !== -1);

  const y2021 = years.find(function (y) { return y.fy === '2020-21'; });
  const t2021 = collectStrings(y2021).join(' ');
  assert.ok(t2021.indexOf('not known') !== -1);
  assert.ok(t2021.indexOf('not treated as zero') !== -1);
  assert.ok(t2021.indexOf('₹') === -1 || /₹0/.test(t2021) === false, 'no rupee figure should be invented for the missing year');
  assert.ok(t2021.indexOf('Farah Khan') !== -1 && t2021.indexOf('Arvind Rao') !== -1, 'director change should be mentioned');

  const y2122 = years.find(function (y) { return y.fy === '2021-22'; });
  const t2122 = collectStrings(y2122).join(' ');
  assert.ok(t2122.indexOf('S1166') !== -1 && t2122.indexOf('S1171') !== -1);
  assert.ok(t2122.indexOf('₹412.9 L') !== -1);
  assert.ok(t2122.indexOf('revised') !== -1);
  assert.ok(y2122.badges.some(function (b) { return /Revised/.test(b.text); }));

  const y2223 = years.find(function (y) { return y.fy === '2022-23'; });
  const t2223 = collectStrings(y2223).join(' ');
  assert.ok(t2223.indexOf('₹638 L') !== -1);
  assert.ok(t2223.indexOf('crores') !== -1);
  assert.ok(t2223.indexOf('54.5%') !== -1);

  const y2324 = years.find(function (y) { return y.fy === '2023-24'; });
  const t2324 = collectStrings(y2324).join(' ');
  assert.ok(t2324.indexOf('₹8.91 L') !== -1);
  assert.ok(t2324.indexOf('₹891 L') !== -1);
  assert.ok(t2324.indexOf('flags this record') !== -1);
  assert.ok(y2324.badges.some(function (b) { return b.text === 'Flagged data'; }));

  const y2425 = years.find(function (y) { return y.fy === '2024-25'; });
  const t2425 = collectStrings(y2425).join(' ');
  assert.ok(t2425.indexOf('₹1,124.6 L') !== -1);
  assert.ok(t2425.indexOf('₹102.3 L') !== -1);
  assert.ok(t2425.indexOf('9.1%') !== -1);
  assert.ok(t2425.indexOf('12,521.8%') !== -1);
  assert.ok(t2425.indexOf('26.2%') !== -1);
  assert.ok(t2425.indexOf('32.9%') !== -1);
  assert.ok(t2425.indexOf('hypothetical') !== -1);
  assert.ok(t2425.indexOf('76.3%') !== -1, 'two-year revenue comparison should be present');
  assert.ok(t2425.indexOf('89.4%') !== -1, 'two-year profit comparison should be present');

  const closing = collectStrings(blocks[blocks.length - 1]).join(' ');
  assert.ok(closing.indexOf('made up') !== -1, 'source note should be quoted');
  assert.ok(closing.indexOf('no forecast') !== -1);
});

test('No model text contains broken tokens', function () {
  const text = collectStrings({ story: dataModel.story, anomalies: dataModel.anomalies, movements: dataModel.movements, timeline: dataModel.timeline.map(function (e) { return { title: e.title, id: e.id }; }) }).join(' ');
  assert.ok(!/NaN|undefined|Infinity/.test(text), 'found a broken token in generated text');
  assert.ok(!/\bnull\b/.test(text), 'found "null" in generated text');
});

/* ---------------- Summary ---------------- */

console.log('\n' + passed + ' passed, ' + failures.length + ' failed\n');
if (failures.length) {
  failures.forEach(function (f) { console.log('FAILED: ' + f.name + '\n' + (f.err && f.err.stack ? f.err.stack : f.err) + '\n'); });
  process.exit(1);
}
