import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../analytics.js', import.meta.url), 'utf8');
const websiteId = source.match(/const websiteId = '([^']*)'/)[1];

// A small browser boundary lets us check tracking without sending test visits to Umami.
function browser({ hostname = 'junebrink.com', pathname = '/projects/db-journey/index.html', withEnding = true } = {}) {
  const scripts = [];
  const tracked = [];
  const cookieWrites = [];
  const listeners = {};
  const intervals = [];
  const observers = [];
  const ending = { id: 'learning-title' };
  const document = {
    head: { append: tag => scripts.push(tag) },
    createElement: tag => ({ tag, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; } }),
    addEventListener: (name, callback) => { listeners[name] = callback; },
    getElementById: id => (withEnding && id === 'learning-title' ? ending : null),
    visibilityState: 'visible',
    get cookie() { return ''; },
    set cookie(value) { cookieWrites.push(value); },
  };
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
  }
  // Objects created inside the sandbox have another realm's prototypes, so copy them out as plain data.
  const window = { umami: { track: (name, data) => tracked.push(JSON.parse(JSON.stringify([name, data]))) } };
  const context = {
    window, document, location: { hostname, pathname }, IntersectionObserver,
    setInterval: callback => { intervals.push({ callback, cleared: false }); return intervals.length - 1; },
    clearInterval: id => { intervals[id].cleared = true; },
  };
  vm.runInNewContext(source, context);
  return {
    scripts, tracked, cookieWrites, listeners, intervals, observers, document, ending,
    click(href) {
      const link = { getAttribute: () => href };
      listeners.click?.({ target: { closest: selector => (selector === 'a[href]' ? link : null) } });
    },
    tick(times) {
      for (let i = 0; i < times; i++) for (const interval of intervals) if (!interval.cleared) interval.callback();
    },
  };
}

test('a real Umami website ID is configured', () => {
  assert.match(websiteId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test('loads the Umami Cloud tracker once on both production hostnames, with no banner or cookies', () => {
  for (const hostname of ['junebrink.com', 'www.junebrink.com']) {
    const page = browser({ hostname });
    assert.equal(page.scripts.length, 1);
    assert.equal(page.scripts[0].src, 'https://cloud.umami.is/script.js');
    assert.equal(page.scripts[0].defer, true);
    assert.equal(page.scripts[0].attributes['data-website-id'], websiteId);
    assert.equal(page.scripts[0].attributes['data-domains'], 'junebrink.com,www.junebrink.com');
    assert.equal(page.cookieWrites.length, 0);
  }
});

test('localhost, file previews and other hosts never send analytics traffic', () => {
  for (const hostname of ['localhost', '127.0.0.1', '', 'mooze0123.github.io', 'example.com']) {
    const page = browser({ hostname });
    assert.equal(page.scripts.length, 0);
    page.click('assets/documents/oskar-junebrink-cv.pdf');
    page.tick(10);
    assert.deepEqual(page.tracked, []);
  }
});

test('CV, email and LinkedIn clicks are recorded with the page they came from', () => {
  const page = browser({ pathname: '/index.html' });
  page.click('assets/documents/oskar-junebrink-cv.pdf');
  page.click('mailto:oskarjunebrink@gmail.com');
  page.click('https://www.linkedin.com/in/oskar-junebrink');
  page.click('projects/db-journey/index.html');
  assert.deepEqual(page.tracked, [
    ['cv-open', { page: '/' }],
    ['email-click', { page: '/' }],
    ['linkedin-click', { page: '/' }],
  ]);
});

test('case studies record read-30s once, counting only visible time', () => {
  const page = browser();
  page.document.visibilityState = 'hidden';
  page.tick(10);
  assert.deepEqual(page.tracked, []);
  page.document.visibilityState = 'visible';
  page.tick(5);
  assert.deepEqual(page.tracked, []);
  page.tick(1);
  assert.deepEqual(page.tracked, [['read-30s', { project: 'db-journey' }]]);
  page.tick(10);
  assert.equal(page.tracked.length, 1);
});

test('case studies record read-to-end once when "What I learned" comes into view', () => {
  const page = browser();
  const [observer] = page.observers;
  assert.deepEqual(observer.targets, [page.ending]);
  observer.callback([{ isIntersecting: false }]);
  assert.deepEqual(page.tracked, []);
  observer.callback([{ isIntersecting: true }]);
  assert.deepEqual(page.tracked, [['read-to-end', { project: 'db-journey' }]]);
  assert.equal(observer.disconnected, true);
});

test('the homepage and project overview add no reading events', () => {
  for (const pathname of ['/', '/index.html', '/projects/index.html']) {
    const page = browser({ pathname });
    assert.equal(page.intervals.length, 0);
    assert.equal(page.observers.length, 0);
  }
});

test('every HTML page includes exactly one shared integration, and every case study has a closing section', async () => {
  async function pages(directory) {
    const result = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (['.git', 'dist', 'node_modules'].includes(entry.name)) continue;
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) result.push(...await pages(path));
      else if (entry.name.endsWith('.html')) result.push(path);
    }
    return result;
  }
  const root = fileURLToPath(new URL('..', import.meta.url));
  const htmlPages = await pages(root);
  assert.equal(htmlPages.length, 10);
  for (const path of htmlPages) {
    const html = await readFile(path, 'utf8');
    const scripts = [...html.matchAll(/<script src="([^"]*analytics\.js)(?:\?v=[\w.-]+)?" defer><\/script>/g)];
    assert.equal(scripts.length, 1, path);
    assert.equal(resolve(dirname(path), scripts[0][1]), resolve(root, 'analytics.js'), path);
    assert.equal(html.includes('googletagmanager.com'), false, path);
    if (/projects[\\/][^\\/]+[\\/]index\.html$/.test(path)) {
      assert.equal(html.includes('id="learning-title"'), true, path);
    }
  }
});
