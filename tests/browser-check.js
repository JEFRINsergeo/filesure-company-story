/*
 * FileSure — Company Story · real browser check
 * Run: node tests/browser-check.js
 *
 * What it does:
 *   - Starts a small local static server for the project folder.
 *   - Opens the site in headless Chrome (or Edge) with the DevTools protocol.
 *   - Checks the rendered page, tooltips, mobile layout and error states.
 *   - Collects uncaught JavaScript errors and console errors.
 *   - Saves full-page screenshots to the system temp folder (prints the paths).
 *
 * Needs Node 22+ (global WebSocket and fetch) and Chrome or Edge installed.
 * No npm packages are used.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const SHOT_DIR = path.join(os.tmpdir(), 'filesure-shots');
const PORT_DEBUG = 9333;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png'
};
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

let passed = 0;
const failures = [];
function check(name, fn) {
  try { fn(); passed += 1; console.log('  PASS  ' + name); }
  catch (err) { failures.push({ name: name, err: err }); console.log('  FAIL  ' + name + '\n        ' + (err && err.message ? err.message.split('\n')[0] : err)); }
}
async function checkAsync(name, fn) {
  try { await fn(); passed += 1; console.log('  PASS  ' + name); }
  catch (err) { failures.push({ name: name, err: err }); console.log('  FAIL  ' + name + '\n        ' + (err && err.message ? err.message.split('\n')[0] : err)); }
}

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const filePath = path.join(ROOT, rel);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', function () { resolve({ server: server, port: server.address().port }); });
  });
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  return candidates.find(function (p) { return fs.existsSync(p); }) || null;
}

async function launchBrowser(exe, profileDir) {
  const child = spawn(exe, [
    '--headless=new', '--remote-debugging-port=' + PORT_DEBUG, '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profileDir, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--hide-scrollbars', '--disable-extensions', '--window-size=1280,900', 'about:blank'
  ], { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch('http://127.0.0.1:' + PORT_DEBUG + '/json/version');
      if (res.ok) return child;
    } catch (err) { /* not ready */ }
    await sleep(150);
  }
  throw new Error('The browser did not start on the debugging port.');
}

function connect(wsUrl) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const listeners = [];
    let nextId = 1;
    ws.addEventListener('message', function (ev) {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      } else {
        listeners.forEach(function (fn) { fn(msg); });
      }
    });
    ws.addEventListener('open', function () {
      resolve({
        send: function (method, params) {
          return new Promise(function (res, rej) {
            const id = nextId++;
            pending.set(id, { resolve: res, reject: rej });
            ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
          });
        },
        on: function (fn) { listeners.push(fn); },
        close: function () { ws.close(); }
      });
    });
    ws.addEventListener('error', function () { reject(new Error('Could not connect to the browser debugging socket.')); });
  });
}

async function main() {
  console.log('\nFileSure — Company Story browser check\n');
  const browserExe = findBrowser();
  if (!browserExe) throw new Error('Chrome or Edge was not found. Set CHROME_PATH to the browser executable.');
  console.log('  Browser: ' + browserExe);

  const srv = await startServer();
  const base = 'http://127.0.0.1:' + srv.port + '/';
  const profileDir = path.join(os.tmpdir(), 'filesure-chrome-' + process.pid);
  fs.mkdirSync(profileDir, { recursive: true });
  fs.mkdirSync(SHOT_DIR, { recursive: true });

  let child = null;
  let cdp = null;
  let consoleErrors = [];
  let logErrors = [];

  try {
    child = await launchBrowser(browserExe, profileDir);
    const targetRes = await fetch('http://127.0.0.1:' + PORT_DEBUG + '/json/new?about:blank', { method: 'PUT' });
    const target = await targetRes.json();
    cdp = await connect(target.webSocketDebuggerUrl);

    cdp.on(function (msg) {
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        consoleErrors.push('uncaught: ' + ((d.exception && d.exception.description) || d.text));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push('console.error: ' + msg.params.args.map(function (a) { return a.value != null ? a.value : a.description; }).join(' '));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        logErrors.push(msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.bringToFront');

    async function evaluate(expression) {
      const r = await cdp.send('Runtime.evaluate', { expression: expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('Page script error: ' + ((d.exception && d.exception.description) || d.text));
      }
      return r.result.value;
    }
    async function waitFor(expression, timeout) {
      const start = Date.now();
      while (Date.now() - start < (timeout || 9000)) {
        try { if (await evaluate(expression)) return true; } catch (err) { /* page not ready */ }
        await sleep(100);
      }
      throw new Error('Timed out waiting for: ' + expression);
    }
    async function goto(url, readyExpr) {
      await cdp.send('Page.navigate', { url: url });
      await sleep(200);
      await waitFor('document.readyState === "complete"');
      await sleep(250);
      await waitFor(readyExpr || 'document.getElementById("loading").hidden === true', 9000);
      await sleep(200);
    }
    async function screenshot(file) {
      const m = await cdp.send('Page.getLayoutMetrics');
      const size = m.cssContentSize || m.contentSize;
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 } });
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      return { width: size.width, height: size.height };
    }

    /* ---------- 1. Main page, desktop ---------- */
    await goto(base);
    const desktop = await evaluate(`(function () {
      var q = function (s) { return document.querySelector(s); };
      var qa = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
      return {
        title: document.title,
        contentVisible: !q('#content').hidden,
        company: q('#company-name').textContent,
        note: q('#company-note').textContent,
        noteVisible: !q('#company-note').hidden,
        facts: qa('#overview-facts .fact').map(function (f) { return f.querySelector('dt').textContent + ' = ' + Array.prototype.slice.call(f.querySelectorAll('dd')).map(function (d) { return d.textContent; }).join(' / '); }),
        metrics: qa('#metric-grid .metric-card').map(function (c) {
          return { label: c.querySelector('.metric-label').textContent, value: c.querySelector('.metric-value').textContent, cls: c.querySelector('.metric-value').className, warn: c.querySelector('.metric-warn') ? c.querySelector('.metric-warn').textContent : null };
        }),
        revenueBars: qa('#revenue-chart .bar').length, revenueGaps: qa('#revenue-chart .gap-box').length,
        profitBars: qa('#profit-chart .bar').length, profitGaps: qa('#profit-chart .gap-box').length,
        profitNegative: qa('#profit-chart .bar--negative').length,
        profitPositive: qa('#profit-chart .bar--positive').length,
        flagDots: qa('#revenue-chart .flag-dot').length + qa('#profit-chart .flag-dot').length,
        firstXLabel: q('#revenue-chart .x-label').textContent,
        svgCount: qa('svg.chart-svg').length,
        timelineItems: qa('#timeline-list .tl-item').length,
        timelineGaps: qa('#timeline-list .tl-item--gap').length,
        firstTimeline: q('#timeline-list .tl-title').textContent,
        lastTimeline: qa('#timeline-list .tl-title').pop().textContent,
        storyYears: qa('#story-content .story-year').length,
        storyBlocks: qa('#story-content > *').length,
        anomalies: qa('#anomaly-list .anomaly-card').length,
        anomalyTitles: qa('#anomaly-list .anomaly-card h3').map(function (h) { return h.textContent; }),
        movementRows: qa('#movement-body tr').length,
        footnote: q('#chart-footnote').textContent,
        source: q('#methodology-source').textContent,
        overflow: document.documentElement.scrollWidth - window.innerWidth
      };
    })()`);

    check('Desktop: page renders with content and no loading state', function () {
      assert.strictEqual(desktop.contentVisible, true);
      assert.ok(desktop.title.indexOf('Tarangini Packaging Private Limited') !== -1, 'title: ' + desktop.title);
    });
    check('Desktop: overview shows company, dates, directors and record count', function () {
      assert.strictEqual(desktop.company, 'Tarangini Packaging Private Limited');
      assert.ok(desktop.noteVisible && desktop.note.indexOf('made up') !== -1);
      const facts = desktop.facts.join(' | ');
      assert.ok(facts.indexOf('Incorporation date = 11 July 2016') !== -1);
      assert.ok(facts.indexOf('Initial directors = Meera Joshi, Arvind Rao') !== -1);
      assert.ok(facts.indexOf('Reporting period = FY 2016-17 – FY 2024-25') !== -1);
      assert.ok(facts.indexOf('Filing records = 19 records') !== -1);
      assert.ok(facts.indexOf('18 unique') !== -1 && facts.indexOf('1 duplicate removed') !== -1);
    });
    check('Desktop: five dashboard cards with expected values', function () {
      assert.strictEqual(desktop.metrics.length, 5);
      const m = {};
      desktop.metrics.forEach(function (c) { m[c.label] = c; });
      assert.strictEqual(m['Latest revenue'].value, '₹1,124.6 L');
      assert.ok(m['Latest revenue'].cls.indexOf('tone--positive') !== -1);
      assert.strictEqual(m['Latest profit'].value, '₹102.3 L');
      assert.strictEqual(m['Profit margin'].value, '9.1%');
      assert.strictEqual(m['Revenue growth'].value, '+12,521.8%');
      assert.strictEqual(m['Profit growth'].value, '+13,185.7%');
      assert.ok(m['Revenue growth'].cls.indexOf('tone--warn') !== -1, 'flagged growth should use the warning colour');
      assert.ok(m['Revenue growth'].warn && m['Revenue growth'].warn.indexOf('2023-24') !== -1);
      assert.strictEqual(m['Latest revenue'].warn, null);
    });
    check('Desktop: charts render 8 bars, 1 gap, negative profit bars and flag dots', function () {
      assert.strictEqual(desktop.svgCount, 2);
      assert.strictEqual(desktop.revenueBars, 8);
      assert.strictEqual(desktop.revenueGaps, 1);
      assert.strictEqual(desktop.profitBars, 8);
      assert.strictEqual(desktop.profitGaps, 1);
      assert.strictEqual(desktop.profitNegative, 2);
      assert.strictEqual(desktop.profitPositive, 6);
      assert.strictEqual(desktop.flagDots, 2, 'one flag dot per chart');
      assert.strictEqual(desktop.firstXLabel, '2016-17');
      assert.ok(desktop.footnote.indexOf('FY 2020-21 has no accounts filing') !== -1);
      assert.ok(desktop.footnote.indexOf('S1171') !== -1);
      assert.ok(desktop.footnote.indexOf('S1239') !== -1);
    });
    check('Desktop: timeline and anomalies render fully', function () {
      assert.strictEqual(desktop.timelineItems, 19);
      assert.strictEqual(desktop.timelineGaps, 1);
      assert.strictEqual(desktop.firstTimeline, 'Incorporated');
      assert.strictEqual(desktop.lastTimeline, 'Accounts filed · FY 2024-25');
      assert.strictEqual(desktop.storyYears, 9);
      assert.strictEqual(desktop.anomalies, 7);
      assert.strictEqual(desktop.movementRows, 9);
      assert.ok(desktop.source.indexOf('19 records in the file') !== -1);
      assert.ok(desktop.source.indexOf('18 unique') !== -1);
    });
    check('Desktop: no horizontal overflow', function () {
      assert.ok(desktop.overflow <= 1, 'horizontal overflow: ' + desktop.overflow + 'px');
    });

    // Move the real mouse onto a chart item and read the tooltip.
    async function hoverTip(selector, index) {
      await evaluate(`(function () {
        var el = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        return true;
      })()`);
      await sleep(250);
      const pt = await evaluate(`(function () {
        var r = document.querySelectorAll(${JSON.stringify(selector)})[${index}].getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
      await sleep(120);
      return evaluate(`(function () {
        var tip = document.getElementById('chart-tooltip');
        return { hidden: tip.hidden, text: tip.textContent, left: tip.style.left, top: tip.style.top };
      })()`);
    }

    await checkAsync('Desktop: tooltips show on hover with values, units, gaps and warnings', async function () {
      const barTip = await hoverTip('#revenue-chart .bar', 0);
      assert.strictEqual(barTip.hidden, false, 'tooltip should show on bar hover');
      assert.ok(barTip.text.indexOf('FY 2016-17') !== -1, 'tooltip title: ' + barTip.text);
      assert.ok(barTip.text.indexOf('₹18.4 L') !== -1);
      assert.ok(barTip.text.indexOf('S1014') !== -1);
      assert.ok(barTip.text.indexOf('100,000') !== -1, 'tooltip should explain the rupee conversion');
      assert.ok(/px$/.test(barTip.left) && /px$/.test(barTip.top), 'tooltip should be positioned on screen');

      const gapTip = await hoverTip('#revenue-chart .gap-box', 0);
      assert.strictEqual(gapTip.hidden, false, 'tooltip should show on gap hover');
      assert.ok(gapTip.text.indexOf('FY 2020-21') !== -1);
      assert.ok(gapTip.text.indexOf('No data') !== -1);
      assert.ok(gapTip.text.indexOf('not as zero') !== -1);

      const lossTip = await hoverTip('#profit-chart .bar--negative', 0);
      assert.ok(lossTip.text.indexOf('Loss ₹3.1 L') !== -1, 'negative profit tooltip: ' + lossTip.text);

      const flaggedTip = await hoverTip('#revenue-chart .bar', 6);
      assert.ok(flaggedTip.text.indexOf('FY 2023-24') !== -1, 'flagged tooltip: ' + flaggedTip.text);
      assert.ok(flaggedTip.text.toLowerCase().indexOf('flagged') !== -1);
      assert.ok(flaggedTip.text.indexOf('−98.6%') !== -1);
      assert.ok(flaggedTip.text.indexOf('× 100') === -1, 'FY 2023-24 is filed in lakhs, so no conversion line is expected');

      const croreTip = await hoverTip('#profit-chart .bar', 4);
      assert.ok(croreTip.text.indexOf('FY 2021-22') !== -1, 'revised year tooltip: ' + croreTip.text);
      assert.ok(croreTip.text.indexOf('Revised filing') !== -1);
      assert.ok(croreTip.text.indexOf('S1166') !== -1);

      // Move the pointer well away from the chart.
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
      await sleep(120);
      const afterLeave = await evaluate(`document.getElementById('chart-tooltip').hidden`);
      assert.strictEqual(afterLeave, true, 'tooltip should hide when the pointer leaves');
    });

    const deskShot = await screenshot(path.join(SHOT_DIR, 'desktop.png'));
    console.log('  Saved desktop screenshot: ' + path.join(SHOT_DIR, 'desktop.png') + ' (' + deskShot.width + '×' + Math.round(deskShot.height) + ')');

    /* ---------- 2. Mobile layout ---------- */
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await goto(base);
    await sleep(350);
    const mobile = await evaluate(`(function () {
      var q = function (s) { return document.querySelector(s); };
      var qa = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
      var grid = q('#metric-grid');
      var svgs = qa('svg.chart-svg').map(function (s) { return { attr: Number(s.getAttribute('width')), parent: s.parentElement.clientWidth }; });
      var firstTl = q('#timeline-list .tl-item');
      return {
        innerWidth: window.innerWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        metricCols: getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length,
        xLabel: q('#revenue-chart .x-label').textContent,
        xLabelCount: qa('#revenue-chart .x-label').length,
        labelOverlap: (function () {
          var labels = qa('#revenue-chart .x-label');
          for (var i = 1; i < labels.length; i++) {
            if (labels[i].getBoundingClientRect().left < labels[i - 1].getBoundingClientRect().right - 0.5) return true;
          }
          return false;
        })(),
        compactSvg: qa('svg.chart-svg--compact').length,
        xFont: getComputedStyle(q('#revenue-chart .x-label')).fontSize,
        revenueBars: qa('#revenue-chart .bar').length,
        revenueGaps: qa('#revenue-chart .gap-box').length,
        profitNeg: qa('#profit-chart .bar--negative').length,
        svgs: svgs,
        tlCols: getComputedStyle(firstTl).gridTemplateColumns.split(' ').filter(Boolean).length,
        widest: Math.max.apply(null, qa('section, .metric-card, .chart-card, .anomaly-card, .timeline-card, .story-card, .methodology-card').map(function (n) { return n.getBoundingClientRect().right; }))
      };
    })()`);

    check('Mobile 375px: layout fits the viewport without horizontal scroll', function () {
      assert.ok(mobile.innerWidth <= 375 + 1, 'viewport width: ' + mobile.innerWidth);
      assert.ok(mobile.overflow <= 1, 'horizontal overflow: ' + mobile.overflow + 'px');
      assert.ok(mobile.widest <= 375 + 1, 'a card extends past the viewport: right=' + mobile.widest);
    });
    check('Mobile 375px: dashboard stacks and timeline uses the left rail', function () {
      assert.strictEqual(mobile.metricCols, 1);
      assert.strictEqual(mobile.tlCols, 1);
    });
    check('Mobile 375px: charts fit, use short year labels and keep all bars', function () {
      assert.strictEqual(mobile.revenueBars, 8);
      assert.strictEqual(mobile.revenueGaps, 1);
      assert.strictEqual(mobile.profitNeg, 2);
      assert.strictEqual(mobile.xLabel, '16-17');
      assert.strictEqual(mobile.xLabelCount, 9, 'all nine year labels are shown at 375px');
      assert.strictEqual(mobile.labelOverlap, false, 'mobile year labels must not touch');
      assert.strictEqual(mobile.compactSvg, 2, 'both charts use the compact style on mobile');
      assert.strictEqual(mobile.xFont, '9px');
      assert.strictEqual(mobile.svgs.length, 2);
      mobile.svgs.forEach(function (s, i) { assert.ok(s.attr <= s.parent + 2, 'chart ' + i + ' is wider than its container: ' + s.attr + ' > ' + s.parent); });
    });

    const mobShot = await screenshot(path.join(SHOT_DIR, 'mobile.png'));
    console.log('  Saved mobile screenshot: ' + path.join(SHOT_DIR, 'mobile.png') + ' (' + mobShot.width + '×' + Math.round(mobShot.height) + ')');

    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await sleep(200);

    /* ---------- 3. Error states and edge-case files ---------- */
    await goto(base + '?data=tests/fixtures/empty-file.json', 'document.getElementById("fatal").hidden === false');
    const emptyFile = await evaluate(`(function () {
      return { title: document.getElementById('fatal-title').textContent, message: document.getElementById('fatal-message').textContent,
        hints: document.querySelectorAll('#fatal-hints li').length, contentHidden: document.getElementById('content').hidden, loadingHidden: document.getElementById('loading').hidden };
    })()`);
    check('Empty file: friendly error panel, no crash', function () {
      assert.ok(/empty/i.test(emptyFile.title), emptyFile.title);
      assert.ok(emptyFile.message.length > 10);
      assert.ok(emptyFile.hints >= 1);
      assert.strictEqual(emptyFile.contentHidden, true);
      assert.strictEqual(emptyFile.loadingHidden, true);
    });

    await goto(base + '?data=tests/fixtures/invalid.json', 'document.getElementById("fatal").hidden === false');
    const invalidJson = await evaluate(`document.getElementById('fatal-title').textContent + ' | ' + document.getElementById('fatal-message').textContent`);
    check('Invalid JSON: friendly error panel, no crash', function () {
      assert.ok(/not valid JSON/i.test(invalidJson), invalidJson);
      assert.ok(/JSON/i.test(invalidJson.split('|')[1]));
    });

    await goto(base + '?data=tests/fixtures/empty-list.json', 'document.getElementById("empty").hidden === false');
    const emptyList = await evaluate(`(function () {
      return { company: document.getElementById('empty-company').textContent, message: document.getElementById('empty-message').textContent,
        contentHidden: document.getElementById('content').hidden, fatalHidden: document.getElementById('fatal').hidden };
    })()`);
    check('Empty filings list: empty state with company name', function () {
      assert.strictEqual(emptyList.company, 'Empty List Example Private Limited');
      assert.ok(emptyList.message.indexOf('empty') !== -1);
      assert.strictEqual(emptyList.contentHidden, true);
      assert.strictEqual(emptyList.fatalHidden, true);
    });

    await goto(base + '?data=tests/fixtures/messy.json');
    const messy = await evaluate(`(function () {
      var qa = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
      return {
        contentVisible: !document.getElementById('content').hidden,
        revenueGaps: qa('#revenue-chart .gap-box').length,
        profitGaps: qa('#profit-chart .gap-box').length,
        anomalies: qa('#anomaly-list .anomaly-card').length,
        lastTimeline: qa('#timeline-list .tl-title').pop().textContent,
        undatedDivider: qa('#timeline-list .tl-divider').length,
        lastDate: qa('#timeline-list .tl-date').pop().textContent,
        metrics: qa('#metric-grid .metric-card').map(function (c) { return c.querySelector('.metric-value').textContent; })
      };
    })()`);
    check('Messy data: renders with gaps, flags and an undated section at the end', function () {
      assert.strictEqual(messy.contentVisible, true);
      assert.strictEqual(messy.revenueGaps, 2);
      assert.strictEqual(messy.profitGaps, 2);
      assert.ok(messy.anomalies >= 4, 'anomaly cards: ' + messy.anomalies);
      assert.strictEqual(messy.undatedDivider, 1);
      assert.ok(messy.lastDate.indexOf('Date not valid') !== -1, messy.lastDate);
      assert.ok(messy.lastTimeline.indexOf('Accounts filed') !== -1 || messy.lastTimeline.length > 0);
      assert.ok(messy.metrics.indexOf('Not available') !== -1, 'missing metrics should say Not available, not zero');
    });

    await goto(base + '?data=data/missing-file.json', 'document.getElementById("fatal").hidden === false');
    const missingFile = await evaluate(`document.getElementById('fatal-title').textContent`);
    check('Missing data file: HTTP 404 shows a clear error', function () {
      assert.ok(/HTTP 404/.test(missingFile), missingFile);
    });

    /* ---------- 4. Console errors ---------- */
    check('No uncaught JavaScript errors or console errors on any page', function () {
      assert.deepStrictEqual(consoleErrors, []);
    });
    check('No browser log errors (failed resources) on the pages', function () {
      // The deliberate missing-file test makes one 404 network entry, which is expected.
      const unexpected = logErrors.filter(function (entry) { return entry.indexOf('missing-file.json') === -1; });
      assert.deepStrictEqual(unexpected, []);
    });
  } finally {
    try { if (cdp) cdp.close(); } catch (err) { /* ignore */ }
    try { if (child) child.kill(); } catch (err) { /* ignore */ }
    try { srv.server.close(); } catch (err) { /* ignore */ }
    await sleep(400);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (err) { /* ignore */ }
  }

  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  console.log('Screenshots kept for review in: ' + SHOT_DIR + '\n');
  if (failures.length) {
    failures.forEach(function (f) { console.log('FAILED: ' + f.name + '\n' + (f.err && f.err.stack ? f.err.stack : f.err) + '\n'); });
    process.exit(1);
  }
}

main().catch(function (err) {
  console.log('\nBrowser check could not run: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
