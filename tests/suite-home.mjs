import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('css/suite-home.css');

function directory(search) {
  const location = new URL('https://example.org/' + search);
  const routes = {classList:{toggle(){}}, querySelectorAll: () => links};
  const logo = {};
  const extra = {hidden:true};
  const panels = [...html.matchAll(/<section [^>]*data-group="([^"]+)"[^>]*>/g)]
    .map(([tag, group]) => ({dataset:{group}, hidden:tag.includes(' hidden')}));
  const links = [...html.matchAll(/<a [^>]*data-audience="([^"]+)"[^>]*>/g)]
    .map(([tag, audience]) => ({
      dataset:{audience}, hidden:tag.includes(' hidden'),
      set href(value) { this.url = new URL(value, location).href; },
      get href() { return this.url; },
      setAttribute(key, value) { this[key] = value; },
      addEventListener(key, fn) { this[key] = fn; }
    }));
  const primary = {isConnected:true,replaceWith(next){this.isConnected=false;next.isConnected=true;}};
  const document = {
    createElement: () => ({ ...primary, isConnected:false }),
    querySelector: selector => ({'.routes':routes, '.logo':logo,'.hero .lead':{textContent:'Intro'},'.hero-actions [data-tool="guided"]':primary})[selector],
    querySelectorAll: selector => ({'[data-group]':panels, '[data-member-only]':[extra]})[selector],
    getElementById: () => ({scrollIntoView(){}})
  };
  const history = { pushState(_, title, next) { location.href = next; } };
  const start = html.indexOf('const routes =');
  const end = html.indexOf('/* Back, Forward');
  assert.ok(start > 0 && end > start);
  const context = vm.createContext({document, history, location, URL, URLSearchParams});
  vm.runInContext(html.slice(start, end), context);
  context.chooseDirectory();
  return {
    location, logo, extra,
    visible: () => links.filter(x => !x.hidden).map(x => x.dataset.audience),
    selected: () => panels.filter(x => !x.hidden).map(x => x.dataset.group),
    click: name => links.find(x => x.dataset.audience === name).click({preventDefault() {}}),
    restore: query => { location.search = query; context.chooseDirectory(); }
  };
}

test('member links and help start hidden and print never forces hidden panels open', () => {
  assert.match(html, /data-audience="member" hidden/);
  assert.match(html, /data-group="member" hidden/);
  assert.doesNotMatch(css, /\[hidden\]\{display:block/);
  assert.doesNotMatch(html, /id="tools"[^>]*tabindex/);
  assert.match(css, /a:focus-visible/);
  for (const query of ['', '?audience=organisation', '?audience=Member', '?view=member', '?audience=unknown#tools']) {
    const page = directory(query);
    assert.deepEqual(page.visible(), ['organisation', 'practitioner']);
    assert.deepEqual(page.selected(), ['organisation']);
    assert.equal(page.extra.hidden, true);
  }
});

test('public navigation preserves unrelated parameters without creating a member link', () => {
  const page = directory('?source=test');
  page.click('practitioner');
  assert.equal(page.location.searchParams.get('source'), 'test');
  assert.equal(page.location.hash, '#tools');
  assert.deepEqual(page.selected(), ['practitioner']);
  assert.deepEqual(page.visible(), ['organisation','practitioner']);
  assert.deepEqual(directory(page.location.search).selected(), ['practitioner']);
  page.click('organisation');
  assert.deepEqual(page.selected(), ['organisation']);
});

test('members can change view and return, and public history hides their menu again', () => {
  const page = directory('?audience=member');
  assert.deepEqual(page.selected(), ['member']);
  assert.equal(page.logo.href, '/?audience=member');
  assert.equal(page.extra.hidden, false);
  page.click('practitioner');
  assert.deepEqual(page.selected(), ['practitioner']);
  assert.deepEqual(directory(page.location.search).visible(), ['organisation','practitioner','member']);
  page.click('member');
  assert.deepEqual(page.selected(), ['member']);
  page.restore('?audience=organisation');
  assert.equal(page.logo.href, '/');
  assert.equal(page.extra.hidden, true);
  assert.deepEqual(page.visible(), ['organisation','practitioner']);
  assert.deepEqual(page.selected(), ['organisation']);
});

test('practitioner rows, header links and distinct tool icons', () => {
  const block = name => html.split('id="tools-' + name + '"')[1].split('<div class="guides">')[0].split('<section class="tool-group"')[0];
  const practitioner = block('practitioner');
  assert.match(block('member'),/href="evidence-network.html"/);
  assert.doesNotMatch(practitioner,/evidence-network.html/);
  assert.deepEqual([...practitioner.matchAll(/<h3 id="row-[^"]+">([^<]+)/g)].map(m=>m[1]), ['Record','Review','Practise','Set-up']);
  assert.deepEqual([...practitioner.matchAll(/<h4><a href="([^"]+)"/g)].map(m=>m[1]),
    ['#adult','#child','#da','#active','#cases','#dashboard','#marac','#profiler','next-session.html','#activelearning']);
  const header = html.split('</header>')[0];
  assert.match(header, /id="accountHome" href="\/account.html"/);
  assert.match(header, /id="organisationSettings" href="#admin" data-tool="admin"/);
  for (const group of ['practitioner','member']) {
    const icons = [...block(group).matchAll(/<use href="#([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(icons).size, group === 'member' ? 9 : 10);
    for (const icon of icons) assert.ok(html.includes('id="' + icon + '"'));
  }
});

test('booking and privacy routes work without an email client and version matches release', () => {
  assert.doesNotMatch(html, /mailto:/i);
  assert.equal(html.match(/class="demo" href="https:\/\/calendly.com\/timatyeo09\/tim-atyeo"/g)?.length, 2);
  assert.ok(html.includes('Ask about a Discovery Pilot.'));
  assert.ok(html.includes('Behavioural Intelligence Lab Limited'));
  assert.ok(html.includes('href="/privacy.html"'));
  assert.ok(read('privacy.html').includes('<h1>Privacy notice</h1>'));
  const version = JSON.parse(read('package.json')).version;
  assert.ok(html.includes('Version ' + version));
  assert.ok(read('sw.js').includes('bil-v' + version));
});
