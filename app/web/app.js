'use strict';
const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const store = {get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch {} }};

// Every text on the page goes in as text, never as HTML, because chat names can contain anything.
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'style') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else if (k.startsWith('on')) e[k] = v;
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(k => k != null));
  return e;
}
const use = id => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); u.setAttribute('href', '#' + id); s.append(u); return s };

// ---------- words and numbers ----------
const whole = n => Math.round(n).toLocaleString('en-US');
// All sums are kept in dollars. These turn them into the chosen currency at the very end.
let coin = 'USD', rates = {date: '', rates: {USD: 1}};
const rate = () => rates.rates[coin];
const cash = (v, o) => new Intl.NumberFormat('en-US', {style: 'currency', currency: coin, currencyDisplay: coin === 'USD' ? 'narrowSymbol' : 'symbol', ...o}).format(v);
const big = v => v >= 1e7 ? cash(v, {notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1}) : cash(v, {maximumFractionDigits: 0, minimumFractionDigits: 0});
const money = n => { const v = n * rate(); return v > 0 && v < 1 ? 'under ' + big(1) : big(v) };
const cents = n => { const v = n * rate(); return v >= 100 ? big(v) : v > 0 && v < 1 && cash(1) === big(1) ? 'under ' + big(1) : cash(v) };
const price = n => { const v = n * rate(); return coin === 'USD' ? big(v) === '$' + v ? big(v) : cash(v) : v >= 100 ? big(v) : cash(v, {minimumFractionDigits: 0, maximumFractionDigits: v < 1 ? 4 : 2}) };
const many = (n, one, more) => whole(n) + ' ' + (Math.round(n) === 1 ? one : more || one + 's');
const short = n => n >= 1e9 ? +(n / 1e9).toFixed(1) + ' billion' : n >= 1e6 ? +(n / 1e6).toFixed(1) + ' million' : n >= 1e4 ? whole(n / 1000) + ',000' : whole(n);
const words = tokens => tokens * .75;
const share = (a, b) => { const p = b ? a / b * 100 : 0; return p > 0 && p < 1 ? 'under 1%' : Math.round(p) + '%' };
const day = (d, o) => new Date(d.length === 7 ? d + '-01T12:00' : d + 'T12:00').toLocaleDateString('en-GB', o);
const hour = n => (n % 12 || 12) + (n % 24 < 12 ? ' am' : ' pm');
const date = ts => new Date(ts * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: new Date(ts * 1000).getFullYear() === new Date().getFullYear() ? undefined : 'numeric'});
const iso = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const FAMILIES = {opus: 'Opus', fable: 'Fable', sonnet: 'Sonnet', haiku: 'Haiku', other: 'Others'};
const ABOUT = {opus: 'Very strong. The main worker for big jobs.', fable: 'The strongest and most expensive. For the hardest jobs.', sonnet: 'Quick and good. For everyday jobs.', haiku: 'Small, fast and very cheap. For simple jobs.', other: ''};
const PARTS = {remember: ['Saving the chat to memory', 'New messages and files are saved, so reading them again is cheap.'], write: ['Writing', 'Answers, code and thinking.'], reread: ['Reading the chat again', 'The older messages, read again before every step.'], new: ['Reading brand new text', 'Text that was not saved to memory, and web searches.']};
const TOOLS = {Bash: 'Ran a command', PowerShell: 'Ran a command (PowerShell)', Read: 'Opened a file', Edit: 'Changed a file', MultiEdit: 'Changed a file in many places', Write: 'Wrote a file', Grep: 'Searched inside files', Glob: 'Looked for files', WebSearch: 'Searched the web', WebFetch: 'Read a web page', Agent: 'Started a helper', Task: 'Started a helper', TodoWrite: 'Updated its to-do list', Skill: 'Used a skill', ToolSearch: 'Looked for a tool', NotebookEdit: 'Changed a notebook', AskUserQuestion: 'Asked you a question'};
const toolName = n => TOOLS[n] || (n.startsWith('mcp__') ? n.slice(5).split('__').map(s => s.replace(/^plugin_/, '').replace(/[_-]+/g, ' ')).join(': ') : n.replace(/([a-z])([A-Z])/g, '$1 $2'));
const JOBS = [['run', 'Ran commands', /^(Bash|PowerShell|BashOutput|KillShell|Monitor)$/], ['open', 'Opened files', /^(Read|NotebookRead)$/], ['change', 'Wrote and changed files', /^(Edit|MultiEdit|Write|NotebookEdit)$/], ['search-i', 'Searched your files', /^(Grep|Glob|LS)$/], ['web', 'Looked on the web', /^Web(Search|Fetch)$/], ['man', 'Started helpers', /^(Agent|Task)$/], ['screen', 'Used a browser or the screen', /browser|chrome|playwright|computer/i], ['other-i', 'Everything else', /./]];
const colour = f => ({'--c': `var(--${f})`});

// ---------- state ----------
let range = {r: '7'}, data = null, metric = 'cost', project = null, sort = {k: 'cost', up: false}, rows = 12, ticket = 0;
let hidden = store.get('cud-hide') === '1', priceList = null, alias = new Map();
const number = (key, first) => { if (!alias.has(key)) alias.set(key, [...alias.keys()].filter(k => k.startsWith('p:') === first).length + 1); return alias.get(key) };
const chatName = c => hidden ? 'Chat ' + number(c.id, false) : c.title;
const projectName = p => hidden ? 'Project ' + number('p:' + p, true) : p;

// ---------- small helpers ----------
const tip = $('tip');
function showTip(at, ...content) {
  tip.replaceChildren(...content); tip.style.opacity = 1;
  const b = at instanceof Element ? at.getBoundingClientRect() : at, w = tip.offsetWidth, t = tip.offsetHeight;
  const x = Math.max(8, Math.min(innerWidth - w - 8, b.left + b.width / 2 - w / 2)), y = b.top - t - 10 < 8 ? b.bottom + 10 : b.top - t - 10;
  tip.style.transform = `translate(${x}px,${y}px)`;
}
const hideTip = () => { tip.style.opacity = 0 };
addEventListener('scroll', hideTip, {passive: true});
const hover = (e, make) => { e.onpointerenter = e.onfocus = e.onclick = () => showTip(...make()); e.onpointerleave = e.onblur = hideTip; return e };

const shown = {};
function count(id, to, format) {
  const e = $(id), from = shown[id] || 0; shown[id] = to;
  if (calm || from === to || document.hidden) return void (e.textContent = format(to));
  const t0 = performance.now();
  const step = t => { if (shown[id] !== to) return; const k = Math.min(1, (t - t0) / 1000); e.textContent = format(k < 1 ? from + (to - from) * (1 - (1 - k) ** 4) : to); if (k < 1) requestAnimationFrame(step) };
  requestAnimationFrame(step); setTimeout(() => { if (shown[id] === to) e.textContent = format(to) }, 1200);
}

// A part of the page grows in when it is first seen, and again when another time is chosen.
const seen = new IntersectionObserver(list => list.forEach(x => { if (x.isIntersecting) { x.target.classList.remove('wait'); seen.unobserve(x.target) } }), {rootMargin: '0px 0px -60px'});
function replay() { document.querySelectorAll('.show').forEach(s => { s.classList.add('wait'); s.offsetWidth; seen.unobserve(s); seen.observe(s) }) }

function trouble(text) { $('toast').textContent = text || ''; $('toast').hidden = !text }

// ---------- drawing ----------
function spanText(d) {
  if (range.r === '1') return 'today';
  if (range.r === '0') return 'since your records began';
  if (range.r !== 'own') return `in the last ${range.r} days`;
  const o = {day: 'numeric', month: 'long'};
  return d.first === d.last ? 'on ' + day(d.first, o) : `from ${day(d.first, o)} to ${day(d.last, o)}`;
}

// Isotype: a bigger number is more of the same picture, never a bigger picture.
const STEPS = [1, 2, 5];
function unitFor(max, most) { if (!(max > 0)) return 1; let p = 10 ** Math.floor(Math.log10(max / most)); for (;; p *= 10) for (const s of STEPS) if (max / (s * p) <= most) return s * p }
// The last piece is cut to size, but never so thin that it cannot be seen.
const pieces = (n, make) => Array.from({length: n > 0 ? Math.max(1, Math.ceil(n - .02)) : 0}, (_, i) => make(i, Math.max(.35, Math.min(1, n - i))));
const book = (f, props) => h('i', {class: 'book', style: {...colour(f), ...props}});
const icon = (id, props) => { const s = use(id); for (const [k, v] of Object.entries(props)) s.style.setProperty(k, v); return s };

function drawTop(d) {
  const t = d.total, b = v => h('b', {}, v);
  $('lead').textContent = `Claude did work ${spanText(d)}`;
  count('money', t.cost, money);
  let text = '';
  if (d.compare && t.cost) {
    const r = t.cost / d.compare, base = d.days === 1 ? 'a normal day' : `the ${d.days} days before`;
    text = r > 1.1 ? (r >= 2 ? `${r.toFixed(1)} times ${base}` : `${Math.round((r - 1) * 100)}% more than ${base}`) : r < .9 ? `${Math.round((1 - r) * 100)}% less than ${base}${range.r === '1' ? ', so far' : ''}` : `About the same as ${base}`;
  }
  $('compare').textContent = text;
  const books = words(t.output) / 80000;
  $('story').replaceChildren(...(t.steps ? ['Claude wrote ', b(short(words(t.output)) + ' words'), books >= 1 ? `, as many as ${many(books, 'real book')},` : '', ' and read ', b(short(words(t.input + t.read + t.written))), '.', ...(t.helper ? [' Helpers did ', b(share(t.helper, t.cost)), ' of the work.'] : [])] : ['Nothing in this time. Choose a longer time at the top.']));
}

// Five numbers, each next to the same number for the time before.
function drawFacts(d) {
  const t = d.total, p = d.before, w = d.busy, base = d.days === 1 ? 'a normal day' : 'before';
  const than = (now, was) => { if (!p || !was || !now) return null; const r = now / was; return h('small', {}, r > 1.1 ? (r >= 2 ? `${r.toFixed(1)} times ${d.days === 1 ? base : 'the time ' + base}` : `${Math.round((r - 1) * 100)}% more than ${base}`) : r < .9 ? `${Math.round((1 - r) * 100)}% less than ${base}` : `about the same as ${base}`) };
  $('facts').replaceChildren(...(t.steps ? [
    [whole(d.chats.length), d.chats.length === 1 ? 'chat' : 'chats', than(d.chats.length, p?.chats)],
    [whole(t.steps), t.steps === 1 ? 'step' : 'steps', than(t.steps, p?.steps)],
    [cents(t.cost / t.steps), 'for one step', than(t.cost / t.steps, p && p.steps && p.cost / p.steps)],
    [spell(w.hours), 'of work by Claude', h('small', {}, `on ${many(d.active_days, 'day')}`)],
    [whole(w.most), w.most === 1 ? 'chat at a time' : 'chats at once, at most', w.most > 1 ? h('small', {}, `${date(w.most_at)}, ${hour(new Date(w.most_at * 1000).getHours())}`) : null],
  ] : []).map(([n, name, more]) => h('div', {}, h('b', {}, n), h('span', {}, name), more)));
}
const spell = x => x < 1 ? many(x * 60, 'minute') : many(x, 'hour');

const METRICS = {cost: [v => v * rate(), v => money(v / rate())], steps: [v => v, v => many(v, 'step')], output: [words, v => short(v) + ' words'], tokens: [v => v, v => short(v) + ' tokens']};
function keyText(k, unit, long) {
  if (unit === 'hour') return long ? `${hour(+k)} to ${hour(+k + 1)}` : hour(+k);
  if (unit === 'month') return day(k, long ? {month: 'long', year: 'numeric'} : {month: 'short'});
  return day(k, long ? {weekday: 'long', day: 'numeric', month: 'long'} : data.days <= 10 ? {weekday: 'short'} : {day: 'numeric', month: 'short'});
}
// Units are round in the chosen currency, so they are already converted.
const unitMoney = v => v >= 1 ? big(v) : cash(v, {minimumFractionDigits: 2, maximumFractionDigits: 6});
const plainMoney = v => v < 1 ? '<1' : v >= 1e4 ? new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1}).format(v) : whole(v);
let opened = null;
function drawStacks(d) {
  const [conv, format] = METRICS[metric], fams = Object.keys(FAMILIES), box = $('stacks');
  if (!box.clientHeight) return;  // another page is open; it is drawn when this one opens
  const list = d.series.map(s => ({key: s.key, f: fams.map(f => [f, conv(s[f]?.[metric] || 0)]).filter(x => x[1])})).map(s => ({...s, sum: s.f.reduce((a, x) => a + x[1], 0)}));
  const max = Math.max(...list.map(s => s.sum), 0), few = list.length <= 10, room = box.clientHeight - 34, one = unitFor(max, few ? 18 : 24), high = Math.max(1, Math.ceil(max / one)), gap = room / high > 14 ? 3 : 1;
  box.style.setProperty('--h', Math.min(34, Math.floor(room / high) - gap) + 'px'); box.style.setProperty('--gap', gap + 'px');
  // A long currency name does not fit above a narrow pile, so there the number stands alone.
  const wide = Math.max(...list.map(s => big(s.sum).length)) * 9.5 < box.clientWidth / list.length, pileLabel = v => wide ? money(v / rate()) : plainMoney(v);
  box.replaceChildren(...list.map((s, x) => {
    const at = v => { let sum = 0; return (s.f.find(([, y]) => (sum += y) > v) || s.f.at(-1))[0] };
    const name = keyText(s.key, d.unit, true), all = s.sum ? format(s.sum) : 'nothing';
    const pile = h('div', {class: 'pile', ...(d.unit === 'hour' ? {role: 'img'} : {role: 'button'}), tabindex: 0, 'aria-label': `${name}: ${all}`},
      pieces(s.sum / one, (i, w) => book(at((i + w / 2) * one), {'--w': w, '--i': x * 260 / list.length + i * 38})), few && s.sum ? h('em', {}, metric === 'output' || metric === 'tokens' ? short(s.sum) : metric === 'steps' ? whole(s.sum) : pileLabel(s.sum)) : null);
    hover(pile, () => {
      const r = (pile.querySelector('.book:last-of-type') || pile).getBoundingClientRect(), p = pile.getBoundingClientRect();
      return [{left: p.left, width: p.width, top: s.sum ? r.top - 26 : p.bottom - 20, bottom: p.bottom}, h('b', {}, `${name}: ${all}`), ...(s.f.length > 1 ? s.f.map(([f, v]) => h('div', {}, h('span', {}, FAMILIES[f]), h('span', {}, format(v)))) : []), ...(d.unit !== 'hour' && s.sum ? [`Click to open this ${d.unit}`] : [])];
    });
    // A pile opens its own day or month. A finger sees the numbers first and opens with a second tap.
    if (d.unit !== 'hour' && s.sum) {
      let touch = false;
      const open = () => { hideTip(); const a = d.unit === 'day' ? s.key : s.key + '-01', b = d.unit === 'day' ? a : iso(new Date(+a.slice(0, 4), +a.slice(5, 7), 0, 12)); choose(a, b > d.today ? d.today : b); $('tabs').lastElementChild.focus({preventScroll: true}) };
      pile.onpointerdown = e => { touch = e.pointerType === 'touch' };
      pile.onclick = () => { if (touch && opened !== pile) { opened = pile; pile.onfocus() } else open() };
      pile.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } };
    }
    return pile;
  }));
  const every = few ? 1 : d.unit === 'hour' ? 6 : Math.max(1, Math.ceil(list.length / (innerWidth < 600 ? 4 : 8)));
  $('days').replaceChildren(...list.map((s, i) => h('span', {}, i % every ? '' : keyText(s.key, d.unit))));
  $('unit').replaceChildren(book('other', {}), max ? `One book is ${metric === 'cost' ? unitMoney(one) + ' of work' : format(one)}` : 'No books yet');
  const used = fams.filter(f => list.some(s => s.f.some(x => x[0] === f)));
  $('legend').replaceChildren(...used.map(f => h('span', {}, book(f, {}), FAMILIES[f])));
}

function drawHeat(d) {
  const at = {}; let max = 0; d.heat.forEach(c => { at[c.d + '-' + c.h] = c; max = Math.max(max, c.steps) });
  const out = [h('span')];
  for (let x = 0; x < 24; x++) out.push(h('em', {}, x % 6 ? '' : hour(x)));
  WEEK.forEach((name, y) => {
    out.push(h('span', {}, name.slice(0, 3)));
    for (let x = 0; x < 24; x++) {
      const c = at[y + '-' + x], e = h('div', {class: 'cell', style: {'--v': c ? Math.sqrt(c.steps / max) : 0, '--i': x + y}});
      out.push(hover(e, () => [e, h('b', {}, `${name}, ${hour(x)} to ${hour(x + 1)}`), c ? `${many(c.steps, 'step')}, ${cents(c.cost)}` : 'Nothing']));
    }
  });
  $('heat').replaceChildren(...out);
  const best = d.heat.reduce((a, c) => c.steps > (a?.steps || 0) ? c : a, null);
  $('hoursLead').textContent = best ? `You and Claude are busiest on ${WEEK[best.d]}, ${hour(best.h)} to ${hour(best.h + 1)}` : 'Your week, hour by hour';
  $('heatText').textContent = best ? 'A bigger square means more steps.' : 'Nothing in this time. Choose a longer time at the top.';
}

// How many chats worked together, in hours of the clock.
function drawOnce(d) {
  const w = d.busy, most = Math.max(...w.levels) * 60, one = ([1, 2, 5, 10, 15, 30].find(m => most / m <= 16) || unitFor(most / 60, 16) * 60) / 60, names = ['One chat alone', '2 or 3 chats', '4 to 7 chats', '8 chats or more'];
  $('onceUnit').textContent = w.hours ? `One clock is ${one < 1 ? many(one * 60, 'minute') : many(one, 'hour')}` : '';
  $('onceRows').replaceChildren(...(w.hours ? names.map((n, i) => w.levels[i] ? row(n, spell(w.levels[i]), pieces(w.levels[i] / one, (k, x) => icon('clock-i', {'--w': x, '--i': k}))) : null).filter(Boolean) : [nothing()]));
  $('onceText').textContent = w.most > 1 ? `Claude worked for ${spell(w.hours)}. One chat after another, it would have taken ${spell(w.sum)}. Many chats at once save time, but they also empty the week faster.` : '';
}

function drawYear(d) {
  const end = new Date(d.today + 'T12:00'), start = new Date(end); start.setDate(end.getDate() - 364); start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const vals = Object.values(d.calendar).sort((a, b) => a - b), top = vals[Math.floor(vals.length * .95)] || 1, out = [];
  let col = 1, month = -1, run = 0, best = 0, used = 0, busy = ['', 0];
  for (const x = new Date(start); x <= end; x.setDate(x.getDate() + 1)) {
    const k = iso(x), v = d.calendar[k] || 0, w = (x.getDay() + 6) % 7;
    if (w === 0 && x.getMonth() !== month) { month = x.getMonth(); if (col < 52) out.push(h('em', {style: {'grid-column': col}}, x.toLocaleDateString('en-GB', {month: 'short'}))) }
    const e = h('div', {class: 'cell', style: {'--v': Math.min(1, Math.sqrt(v / top)), '--i': col, 'grid-column': col, 'grid-row': w + 2}});
    out.push(hover(e, () => [e, h('b', {}, day(k, {weekday: 'long', day: 'numeric', month: 'long'})), v ? cents(v) : 'No records']));
    run = v ? run + 1 : 0; best = Math.max(best, run); used += v > 0; if (v > busy[1]) busy = [k, v];
    if (w === 6) col++;
  }
  $('cal').replaceChildren(...out);
  $('yearText').textContent = used ? `A bigger square means more work. Claude worked for you on ${many(used, 'day')}. Your longest run without a day off was ${many(best, 'day')}. The biggest day was ${day(busy[0], {day: 'numeric', month: 'long'})}, with ${money(busy[1])}.` : 'A bigger square means more work. Yours will show here.';
}

const nothing = () => h('p', {class: 'empty'}, 'Nothing in this time. Choose a longer time at the top.');
const row = (name, value, pics, click) => h(click ? 'button' : 'div', {class: 'row', onclick: click}, h('span', {}, name), h('span', {}, value), pics && h('div', {class: 'count', 'aria-hidden': 'true'}, pics));
const partsOf = p => ({...p, new: (p.new || 0) + (p.search || 0)});

// Shares out whole coins so that they always add up to the full number.
function shareOut(values, coins) {
  const all = values.reduce((a, b) => a + b, 0), exact = values.map(v => v / all * coins), out = exact.map(Math.floor);
  exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).slice(0, coins - out.reduce((a, b) => a + b, 0)).forEach(([, i]) => out[i]++);
  return out;
}
// A hundred coins and what each colour stands for. items: [name, text, dollars, colour]
function hundred(coins, key, items, label) {
  const n = shareOut(items.map(x => x[2]), 100); let i = 0;
  $(coins).replaceChildren(...items.flatMap(([name, , v, c], x) => Array.from({length: n[x]}, () => { const e = h('i', {class: 'coin', style: {...colour(c), '--i': i++}}); return hover(e, () => [e, h('b', {}, name), `${cents(v)} in all`]) })));
  $(key).replaceChildren(...items.map(([name, text, , c], x) => h('div', {}, h('i', {class: 'coin', style: colour(c)}), h('span', {}, name), h('b', {}, label(n[x])), h('small', {}, text))));
  return n;
}
function drawMoney(d) {
  const all = d.total.cost, p = partsOf(d.parts), keys = Object.keys(PARTS).sort((a, b) => p[b] - p[a]);
  $('moneyLead').textContent = 'Where the money goes';
  if (!all) { $('coins').replaceChildren(); $('coinKey').replaceChildren(nothing()); return void ($('saved').textContent = '') }
  const n = hundred('coins', 'coinKey', keys.map(k => [...PARTS[k], p[k], k]), n => n ? big(n) : 'under ' + big(1));
  $('moneyLead').textContent = `Out of every ${big(100)}, ${big(n[0])} went on ${{remember: 'saving chats to memory', write: 'writing', reread: 'reading chats again', new: 'reading new text'}[keys[0]]}`;
  $('saved').textContent = d.saved >= 1 ? `Without its memory, Claude would have to read every old message at the full price. That would have added ${money(d.saved)}.` : '';
}

// The same tokens at the prices of one Claude.
function drawSame(d) {
  const all = d.total.cost, list = [['other', 'What you used', all], ...['fable', 'opus', 'sonnet', 'haiku'].map(f => [f, 'All with ' + newestName(f), d.same[f]])], one = unitFor(Math.max(...list.map(x => x[2])) * rate(), 16);
  $('sameUnit').textContent = all ? `One book is ${unitMoney(one)}` : '';
  $('sameRows').replaceChildren(...(all ? list.map(([f, name, v]) => row(name, cents(v), pieces(v * rate() / one, (i, w) => book(f, {'--w': w, '--i': i})))) : [nothing()]));
}
const newestName = f => Object.entries(priceList?.models || {}).find(([id, p]) => p.latest && id.includes(f))?.[1].name || FAMILIES[f];

// A few chats usually take most of the money.
function drawFew(d) {
  const c = d.chats, all = d.total.cost, sum = (a, b) => c.slice(a, b).reduce((x, y) => x + y.cost, 0);
  if (!all) { $('fewLead').textContent = 'Your chats'; $('fewCoins').replaceChildren(); return void $('fewKey').replaceChildren(nothing()) }
  const top = c.length > 25 ? 5 : 1, next = c.length > 25 ? 25 : c.length > 5 ? 5 : c.length;
  const items = [[top > 1 ? `The ${top} biggest chats` : 'The biggest chat', top > 1 ? `${cents(sum(0, top) / top)} for each, on average` : cents(sum(0, 1)), sum(0, top), 'fable'], [`The next ${next - top}`, next > top ? `${cents(sum(top, next) / (next - top))} for each` : null, sum(top, next), 'opus'], [`The other ${whole(c.length - next)}`, c.length > next ? `${cents(sum(next) / (c.length - next))} for each` : null, sum(next), 'reread']].filter(x => x[2] > 0);
  hundred('fewCoins', 'fewKey', items, n => n ? n + '%' : 'under 1%');
  $('fewLead').textContent = c.length === 1 ? 'You had one chat' : `${top > 1 ? `${top} of your ${whole(c.length)} chats` : `One of your ${whole(c.length)} chats`} took ${share(sum(0, top), all)} of the money`;
}

// One coin is 1% of the work. The three amounts never count the same money twice.
function drawWaste(d) {
  const w = d.waste, all = d.total.cost, sum = w.long + w.back + w.small, coins = v => pieces(v / all * 100, (i, x) => h('i', {class: 'coin', style: {...colour('fable'), '--w': x, '--i': i}}));
  const kinds = [[w.long, 'Reading very long chats', w.long_chats && many(w.long_chats, 'chat')], [w.back, 'Coming back after a long break', w.breaks && many(w.breaks, 'time')], [w.small, 'Small jobs on a strong Claude', w.small_chats && many(w.small_chats, 'chat')]].sort((a, b) => b[0] - a[0]);
  $('wasteRows').replaceChildren(...(all ? kinds.map(([v, name, n]) => row([name, h('small', {}, n || 'none')], cents(v), v ? coins(v) : null)) : [nothing()]));
  const pct = v => v > 0 && v < .01 ? 'under 1%' : Math.round(v * 100) + '%', before = w.habits_before;
  $('saveLead').textContent = all && sum / all >= .01 ? `Up to ${money(sum)} could have been saved` : 'Tips from your own chats';
  $('wasteText').textContent = !all ? '' : `Together that is up to ${money(sum)}, or ${share(sum, all)} of the work. Some of it was useful, so see it as room to save.` + (before == null ? '' : ` Long chats and breaks took ${pct(w.habits)}. In the ${d.days} days before, they took ${pct(before)}.`);
  const top = d.chats.filter(c => c.save * rate() >= .01).sort((a, b) => b.save - a.save).slice(0, 6), one = unitFor((top[0]?.save || 0) * rate(), 16);
  $('saveUnit').textContent = top.length ? `One coin is ${unitMoney(one)}` : '';
  $('saveRows').replaceChildren(...(top.length ? top.map(c => row([chatName(c), h('small', {}, `${projectName(c.project)}, ${date(c.last)}`)], cents(c.save), pieces(c.save * rate() / one, (i, x) => h('i', {class: 'coin', style: {...colour('fable'), '--w': x, '--i': i}})), () => openChat(c.id))) : [h('p', {class: 'empty'}, all ? 'No chat stands out. Well done.' : 'Nothing in this time.')]));
}

function drawTips(d) {
  const about = t => { const c = d.chats.find(c => c.id === t.chat); return c && h('button', {onclick: () => openChat(c.id)}, chatName(c)) };
  const T = {
    long: t => ['Start a new chat sooner', [`${many(t.count, 'chat')} grew past ${whole(words(200000))} words, and Claude read all of it again at every step. The biggest was `, about(t), `, which passed that at step ${whole(t.step)}. A new chat there would have saved up to ${cents(t.own)}.`], 'When one job is done, start a new chat. In a long job, type /compact.'],
    back: t => ['Finish a chat in one go', [`${many(t.count, 'time')} you came back after more than an hour, and the whole chat had to be saved again. It happened most in `, about(t), `: ${many(t.times, 'time')}, for ${cents(t.own)}.`], 'After a long break, start a new chat and tell Claude in a few lines where you stopped.'],
    small: t => ['Give small jobs to Sonnet', [`${many(t.count, 'short chat')} ran on Opus or Fable. One of them was `, about(t), '.'], 'Type /model and choose Sonnet before a small job.'],
    helper: t => ['Let Sonnet do the helping', ['Many of your helpers run on Opus or Fable, most of all in ', h('b', {}, projectName(t.project)), '. This is the difference if Sonnet had done all of it.'], 'Tell Claude: “Use Sonnet for helpers, unless the job is hard.”'],
    fable: t => ['Keep Fable for the hardest jobs', ['Fable costs twice as much as Opus. You used it most in ', about(t), '.'], 'Type /model and choose Opus for normal work.'],
    start: t => ['Make your chats start lighter', [`Half of your chats begin with ${short(words(t.size))} words or more before any work is done. Claude reads them again at every step. A light start is about ${short(words(t.light))}.`], 'Type /context in a new chat to see what fills it. Switch off the tools and skills you do not use.'],
  };
  $('tipList').replaceChildren(...(d.tips.length ? d.tips.map(t => { const [a, why, act] = T[t.kind](t); return h('li', {}, h('b', {}, a), h('p', {class: 'saves'}, `Could save up to ${money(t.value)}`), h('p', {}, ...why), h('p', {class: 'do'}, act)) }) : [h('li', {}, h('p', {}, d.total.cost ? 'Nothing stands out in this time. You are already using Claude well.' : 'Nothing in this time. Choose a longer time at the top.'))]));
  $('tipNote').textContent = d.tips.length > 1 ? 'Some of these savings overlap, so do not add them up.' : '';
  drawPlan();
}

const KINDS = [['read', 'Read again', 'The older part of the chat, once more before every step.', 'reread'], ['written', 'Saved to memory', 'New messages and files, stored so that reading them again is cheap.', 'remember'], ['output', 'Written by Claude', 'Answers, code and thinking.', 'write'], ['input', 'Brand new', 'Text that was not saved to memory.', 'new']];
let by = 'day', tokenRowsShown = 8;
function drawTokens(d) {
  const t = d.total, p = d.parts, one = Math.max(1, unitFor(Math.max(...KINDS.map(k => t[k[0]])), 40));
  $('tokenLead').textContent = t.tokens ? `Claude went through ${short(t.tokens)} tokens` : 'Every token';
  $('tokenUnit').textContent = t.tokens ? `One page is ${short(one)} tokens` : '';
  $('tokenRows').replaceChildren(...(t.tokens ? KINDS.map(([k, name, text, part]) => h('div', {class: 'row token'}, h('span', {}, h('b', {}, name), h('small', {}, text)), h('span', {}, `${short(t[k])} tokens`, h('small', {}, cents(p[part]))), h('div', {class: 'count', style: {color: `var(--${part})`}, 'aria-hidden': 'true'}, pieces(t[k] / one, (i, w) => icon('sheet', {'--w': w, '--i': i}))))) : [nothing()]));
  $('tokenText').textContent = t.tokens ? `${share(t.read, t.tokens)} of them were read again, but that is only ${share(p.reread, t.cost)} of the money, because reading again is cheap. Writing is ${share(t.output, t.tokens)} of the tokens and ${share(p.write, t.cost)} of the money.` : '';
  const list = {
    day: () => d.series.map(s => { const o = {tokens: 0, read: 0, written: 0, output: 0, input: 0}; for (const f in FAMILIES) for (const k in o) o[k] += s[f]?.[k] || 0; return {...o, name: keyText(s.key, d.unit, true)} }).filter(x => x.tokens).reverse(),
    chat: () => d.chats.map(c => ({...c, name: chatName(c), open: () => openChat(c.id)})), project: () => d.projects.map(x => ({...x, name: projectName(x.name)})), model: () => d.models,
  }[by]();
  if (by !== 'day') list.sort((a, b) => b.tokens - a.tokens);
  $('tokenName').textContent = {day: {hour: 'Hour', day: 'Day', month: 'Month'}[d.unit], chat: 'Chat', project: 'Project', model: 'Claude'}[by];
  document.querySelector('[data-by=day]').textContent = {hour: 'hour', day: 'day', month: 'month'}[d.unit];
  $('tokenList').replaceChildren(...list.slice(0, tokenRowsShown).map(x => h('tr', {}, h('td', {}, x.open ? h('button', {class: 'link', onclick: x.open}, x.name) : x.name), h('td', {}, h('b', {}, short(x.tokens))), ...['read', 'written', 'output', 'input'].map(k => h('td', {}, short(x[k]))))));
  $('tokenMore').hidden = list.length <= tokenRowsShown; $('tokenMore').textContent = `Show more (${whole(list.length - tokenRowsShown)} left)`;
}
function drawPlan() {
  const paid = +$('planPrice').value; if (!data || !(paid > 0)) return void ($('planOut').textContent = 'Type what you pay to see if it is worth it.');
  const from = new Date(data.today + 'T12:00'); from.setDate(from.getDate() - 29);
  const worth = Object.entries(data.calendar).reduce((a, [k, v]) => k >= iso(from) ? a + v : a, 0), r = worth * rate() / paid;
  $('planOut').textContent = `In the last 30 days Claude did work worth ${money(worth)}. ` + (r >= 1.05 ? `That is ${r >= 10 ? whole(r) : r.toFixed(1)} times what you pay.` : `That is less than what you pay, so a smaller plan may be enough.`);
}

const COLS = [['title', 'Chat'], ['cost', 'Worth'], ['steps', 'Steps', 'hide'], ['peak', 'Longest', 'hide'], ['last', 'Last used', 'hide']];
function drawChats(d) {
  const q = $('search').value.trim().toLowerCase(), one = unitFor((d.chats[0]?.cost || 0) * rate(), 10);
  const list = d.chats.filter(c => (!project || c.project === project) && (!q || (chatName(c) + ' ' + projectName(c.project)).toLowerCase().includes(q)));
  list.sort((a, b) => { const x = a[sort.k], y = b[sort.k]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * (sort.up ? 1 : -1) });
  $('chatUnit').replaceChildren(...(d.chats.length ? [book('other', {}), `One book is ${unitMoney(one)}`] : []));
  $('chatHead').replaceChildren(h('tr', {}, COLS.flatMap(([k, name, c]) => [h('th', {class: c, 'aria-sort': sort.k === k ? (sort.up ? 'ascending' : 'descending') : null}, h('button', {onclick: () => { sort = {k, up: sort.k === k ? !sort.up : k === 'title'}; drawChats(d) }}, name)), ...(k === 'title' ? [h('td', {class: 'hide'})] : [])])));
  $('chatRows').replaceChildren(...list.slice(0, rows).map(c => h('tr', {onclick: () => openChat(c.id)},
    h('td', {}, h('button', {}, chatName(c)), h('small', {}, `${projectName(c.project)}, mostly ${FAMILIES[c.family]}`)),
    h('td', {class: 'hide'}, h('div', {class: 'count', 'aria-hidden': 'true'}, pieces(c.cost * rate() / one, (i, w) => book(c.family, {'--w': w, '--i': i})))),
    h('td', {}, h('b', {}, cents(c.cost))), h('td', {class: 'hide'}, whole(c.steps)), h('td', {class: 'hide'}, short(words(c.peak)) + ' words'), h('td', {class: 'hide'}, date(c.last)))));
  if (!list.length) $('chatRows').append(h('tr', {}, h('td', {colspan: 6, class: 'empty'}, q ? 'No chat has these words in its name.' : 'No chats in this time.')));
  $('more').hidden = list.length <= rows; $('more').textContent = `Show more (${whole(list.length - rows)} left)`;
  $('chip').hidden = !project; if (project) $('chip').replaceChildren(`Only ${projectName(project)}. `, h('button', {onclick: () => { project = null; drawChats(d) }}, 'Show all projects'));
}

function drawRest(d) {
  const all = d.total.cost, fam = {}; let i = 0;
  d.models.forEach(m => { const f = fam[m.family] ||= {cost: 0, steps: 0}; f.cost += m.cost; f.steps += m.steps });
  $('men').replaceChildren(...(all ? Object.keys(FAMILIES).filter(f => fam[f]).sort((a, b) => fam[b].cost - fam[a].cost).map(f => h('div', {title: ABOUT[f] || null}, h('p', {}, h('b', {}, FAMILIES[f]), h('small', {}, `${share(fam[f].cost, all)}, ${many(fam[f].steps, 'step')}`)), h('div', {class: 'crowd', style: colour(f), 'aria-hidden': 'true'}, pieces(fam[f].cost / all * 20, (n, w) => icon('man', {'--w': w, '--i': i++}))))) : [nothing()]));
  $('versions').replaceChildren(...d.models.map(m => h('tr', {}, h('td', {}, m.name), h('td', {}, whole(m.steps)), h('td', {}, short(words(m.output))), h('td', {}, m.priced ? cents(m.cost) : 'price unknown'))));

  const p = d.projects, one = unitFor((p[0]?.cost || 0) * rate(), 16);
  $('projectUnit').textContent = p.length ? `One folder is ${unitMoney(one)}` : '';
  $('projectRows').replaceChildren(...(p.length ? p.slice(0, 5).map(x => row(projectName(x.name), cents(x.cost), pieces(x.cost * rate() / one, (n, w) => icon('folder', {'--w': w, '--i': n})), () => { project = x.name; rows = 12; drawChats(d); history.pushState(null, '', '#/chats'); show('chats'); $('chats').scrollIntoView() })) : [nothing()]));
  $('allProjects').hidden = p.length <= 5;
  $('projectList').replaceChildren(...p.map(x => h('tr', {}, h('td', {}, projectName(x.name), h('small', {}, `${many(x.chats, 'chat')}, ${many(x.steps, 'step')}`)), h('td', {}, cents(x.cost)))));

  const jobs = JOBS.map(([id, name]) => ({id, name, uses: 0}));
  d.tools.forEach(t => { jobs[JOBS.findIndex(j => j[2].test(t.name))].uses += t.uses });
  const done = jobs.filter(j => j.uses).sort((a, b) => b.uses - a.uses), each = Math.max(1, unitFor(done[0]?.uses || 0, 14));
  $('toolUnit').textContent = done.length ? `One picture is ${many(each, 'time')}` : '';
  $('toolRows').replaceChildren(...(done.length ? done.map(j => row(j.name, many(j.uses, 'time'), pieces(j.uses / each, (n, w) => icon(j.id, {'--w': w, '--i': n})))) : [nothing()]));
  $('toolList').replaceChildren(...d.tools.map(t => h('tr', {}, h('td', {}, toolName(t.name)), h('td', {}, many(t.uses, 'time')))));
}

function drawPrices() {
  $('priceText').replaceChildren(`Public prices for 1 million tokens, about 750,000 words. Checked on ${day(priceList.checked, {day: 'numeric', month: 'long', year: 'numeric'})} on `, h('a', {href: priceList.source, target: '_blank', rel: 'noopener'}, 'Anthropic’s price page'), '.' + (coin === 'USD' ? '' : ` Anthropic’s prices are in US dollars. Here one dollar is ${cash(rate(), {minimumFractionDigits: 0, maximumFractionDigits: rate() < 100 ? 3 : 0})}, the rate of ${day(rates.date, {day: 'numeric', month: 'long', year: 'numeric'})}.`));
  const line = ([id, p]) => h('tr', {}, h('td', {}, p.name, p.latest && h('small', {}, ABOUT[Object.keys(FAMILIES).find(f => id.includes(f))]), p.long_prompt && h('small', {}, `${p.long_prompt.multiplier} times this price when it reads over ${whole(p.long_prompt.over)} tokens at once.`)), h('td', {}, price(p.input)), h('td', {}, price(p.read)), h('td', {}, price(p.output)));
  const all = Object.entries(priceList.models);
  $('priceNow').replaceChildren(...all.filter(([, p]) => p.latest).map(line)); $('priceOld').replaceChildren(...all.filter(([, p]) => !p.latest).map(line));
}

function draw(fresh) {
  const d = data;
  alias = new Map([...d.chats.map((c, i) => [c.id, i + 1]), ...d.projects.map((p, i) => ['p:' + p.name, i + 1])]);
  if (!d.projects.some(p => p.name === project)) project = null;
  $('coinTitle').textContent = `One coin is ${big(1)} out of every ${big(100)}.`; $('planSign').textContent = cash(0).replace(/[\d.,\s]/g, '');
  drawTop(d); drawFacts(d); drawStacks(d); drawHeat(d); drawOnce(d); drawSame(d); drawFew(d); drawYear(d); drawMoney(d); drawWaste(d); drawTips(d); drawTokens(d); drawChats(d); drawRest(d); drawWeek();
  if (fresh) replay();
}

// ---------- this week ----------
let weekData = null, cup = null, usedBy = 'week';
const about = h => h * 60 < 90 ? many(Math.max(5, Math.round(h * 12) * 5), 'minute') : h < 48 ? many(h, 'hour') : many(h / 24, 'day');
const clock = ts => { const d = new Date(ts * 1000), n = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : d.toLocaleDateString('en-GB', {weekday: 'long'})) + ' at ' + d.toLocaleTimeString('en-US', {hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined}).toLowerCase() };
const localTime = ts => { const d = new Date(ts * 1000); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16) };
const ago = s => s < 90 ? 'just now' : s < 5400 ? many(s / 60, 'minute') + ' ago' : many(s / 3600, 'hour') + ' ago';
const percent = p => p > 0 && p < .05 ? 'under 0.1%' : p > 0 && p < 1 ? p.toFixed(1) + '%' : Math.round(p) + '%';
const level = p => p < 10 ? ' dry' : p < 25 ? ' low' : '';
const smallGlass = (now, was, i) => h('span', {class: 'sg' + level(now), 'aria-hidden': 'true'}, h('span', {}, was > now ? h('i', {class: 'was', style: {'--v': was, '--i': i}}) : null, h('i', {style: {'--v': now > 0 ? Math.max(3, now) : 0, '--i': i}})));

// These rows are drawn again every minute. Whoever is on one with the keyboard stays there.
const rowOf = id => [...document.querySelectorAll('[data-id]')].find(e => e.offsetWidth && e.dataset.id === id);
const chatRow = (id, r) => { r.dataset.id = id; return r };
function keepFocus() { const e = document.activeElement, id = e?.dataset?.id, box = e?.parentElement; return () => { if (id) [...box.children].find(r => r.dataset.id === id)?.focus({preventScroll: true}) } }
function drawWeek() {
  const w = weekData; if (!w) return;
  const back = keepFocus(), g = w.glass, full = g.known ? g.full : 0, of = v => full ? percent(v / full * 100) : cents(v);
  drawGlass();
  $('mini').hidden = !g.known;
  if (g.known) { $('mini').firstElementChild.replaceWith(smallGlass(g.percent, 0, 0)); $('miniText').textContent = `${percent(g.percent)} left` }
  document.title = g.known ? `${percent(g.percent)} left, Claude usage` : 'Claude Usage Dashboard';

  const on = view === 'week';
  $('dayByDay').classList.toggle('off', !on || !g.known); $('pace').classList.toggle('off', !g.known);
  $('shelf').replaceChildren(...w.days.map((x, i) => {
    const name = day(x.day, {weekday: 'short'}), lost = x.cost / g.full * 100;
    return h('div', {class: x.future ? 'later' : null}, smallGlass(x.to, x.future ? 0 : x.from, i), h('p', {class: x.today ? 'now' : null}, h('b', {}, x.today ? 'Today' : name), h('small', {}, x.future ? 'to come' : lost > 0 ? `used ${percent(lost)}` : 'nothing used')));
  }));

  $('liveUnit').textContent = w.live.length ? 'One page is 20,000 tokens that Claude reads again at every step.' : '';
  $('liveRows').replaceChildren(...(w.live.length ? w.live.map(c => {
    const doing = [c.model, c.tool && toolName(c.tool).toLowerCase(), ago(w.now - c.last)].filter(Boolean).join(', '), long = c.size > 200000;
    return chatRow(c.id, row([chatName(c), h('small', {}, doing), h('small', {}, `${many(c.steps, 'step')} in the last hour${c.helpers ? `, ${share(c.helpers, c.steps)} by helpers` : ''}. ${cents(c.cost)} in all.`), long ? h('small', {class: 'long-now'}, 'Very long. A new chat would be cheaper.') : null], [cents(c.hour), h('small', {}, 'last hour')], pieces(c.size / 20000, (i, x) => icon('sheet', {'--w': x, '--i': i, color: long && i >= 10 ? 'var(--fable)' : 'var(--reread)'})), () => openChat(c.id)));
  }) : [h('p', {class: 'empty'}, 'No chat has worked in the last 10 minutes.')]));

  const u = w.used[usedBy], one = full ? full / 100 : unitFor((u.chats[0]?.cost || 0) * rate(), 16) / rate(), rest = u.cost - u.chats.reduce((a, c) => a + c.cost, 0);
  document.querySelector('[data-w=week]').textContent = w.resets ? 'this week' : 'last 7 days';
  $('usedUnit').textContent = u.count ? full ? 'One coin is 1% of a whole week.' : `One coin is ${unitMoney(one * rate())}` : '';
  $('usedRows').replaceChildren(...(u.count ? u.chats.map(c => chatRow(c.id, row([chatName(c), h('small', {}, `${projectName(c.project)}, ${many(c.steps, 'step')}${c.helper > c.cost * .05 ? `, helpers did ${share(c.helper, c.cost)}` : ''}`)], full ? [of(c.cost), h('small', {}, cents(c.cost))] : cents(c.cost), pieces(c.cost / one, (i, x) => h('i', {class: 'coin', style: {...colour('fable'), '--w': x, '--i': i}})), () => openChat(c.id)))) : [h('p', {class: 'empty'}, 'No work in this time.')]));
  const three = u.chats.slice(0, 3).reduce((a, c) => a + c.cost, 0);
  $('usedText').textContent = u.count ? `${many(u.count, 'chat')} used ${full ? of(u.cost) + ' of a week' : money(u.cost)}.` + (u.count > 3 ? ` The first three took ${share(three, u.cost)} of that.` : '') + (rest > 0 ? ` ${many(u.count - u.chats.length, 'smaller chat')} not shown here took ${share(rest, u.cost)}.` : '') : '';

  if (g.known) {
    const wait = (g.resets - w.now) / 3600;
    $('paceRows').replaceChildren(...[['hour', 'the last hour'], ['day', 'the last 24 hours'], ['week', 'this whole week']].map(([k, name]) => {
      const v = w.pace[k], hours = v > 0 ? g.left / v : Infinity;
      return row([`At the speed of ${name}`, h('small', {}, `${cents(v)} an hour`)], g.left <= 0 ? 'empty now' : !v ? 'nothing used' : hours >= wait ? 'lasts until the reset' : `empty ${clock(w.now + hours * 3600)}`);
    }), ...(g.left > 0 && wait > 24 ? [row('To make it last, use up to', `${money(g.left / wait * 24)} a day`)] : []));
    warn(g);
  }
  back();
  // The newest week without any work ends the list, so a new user does not see eight empty lines.
  const weeks = w.weeks.slice(0, w.weeks.findLastIndex(x => x.cost > 0) + 1), top = unitFor(Math.max(0, ...weeks.map(x => x.cost)) * rate(), 20);
  $('weeks').classList.toggle('off', !on || !weeks.length); $('weekUnit').textContent = `One book is ${unitMoney(top)}`;
  $('weekRows').replaceChildren(...weeks.map(x => row(`${date(x.start)} to ${date(x.end)}`, cents(x.cost), pieces(x.cost * rate() / top, (i, p) => book('other', {'--w': p, '--i': i})))));
}

// ---------- a warning before the week is empty ----------
const LEVELS = [25, 10, 5], warning = () => store.get('cud-warn') === '1' && window.Notification?.permission === 'granted';
function drawWarn() { const on = warning(); $('warn').setAttribute('aria-pressed', on); $('warn').textContent = on ? 'Warnings are on' : 'Warn me at 25%, 10% and 5%' }
function warn(g) {
  const hit = LEVELS.filter(x => g.percent <= x).at(-1), key = Math.round(g.resets / 3600) + ':' + hit;
  if (!warning() || !hit || store.get('cud-warned') === key) return;
  store.set('cud-warned', key); new Notification(`${percent(g.percent)} of your Claude week is left`, {body: `It fills up again ${clock(g.resets)}.`, icon: '/icon.svg'});
}
$('warn').onclick = async () => {
  if (warning()) store.set('cud-warn', '0');
  else if (!window.Notification || await Notification.requestPermission() !== 'granted') return void ($('warnText').textContent = 'Your browser does not allow messages from this page. You can change that in the settings of the browser.');
  else { store.set('cud-warn', '1'); if (cup?.known) warn(cup) }
  drawWarn();
};
$('usedBy').onclick = e => { const w = e.target.dataset?.w; if (!w) return; usedBy = w; document.querySelectorAll('#usedBy button').forEach(b => b.setAttribute('aria-pressed', b.dataset.w === w)); drawWeek() };

// ---------- the glass ----------
function drawGlass() {
  const g = cup; if (!g) return;
  if (g.resets && document.activeElement !== $('resetNow')) $('resetNow').value = localTime(g.resets);
  if (!g.known) {
    $('level').style.setProperty('--v', 0); $('left').textContent = 'How much of your week is left?'; $('leftRows').replaceChildren(); $('readingBox').open = true;
    return void ($('sure').textContent = g.resets ? 'There is no work in the records for this week yet, so the glass cannot be measured.' : 'Claude does not write down how much of your plan is left. Type what it shows you once, and the glass will follow your work from there.');
  }
  const p = g.percent, wait = (g.resets - g.now) / 3600, pct = percent(p);
  // Even a nearly empty glass keeps a little liquid that can be seen.
  $('level').style.setProperty('--v', g.left > 0 ? Math.max(.045, p / 100) : 0);
  $('cup').setAttribute('class', p < 10 ? 'dry' : p < 25 ? 'low' : ''); $('cup').setAttribute('aria-label', `A glass that is ${pct} full`);
  $('left').textContent = g.left > 0 ? `About ${pct} of your week is left` : 'The glass is empty';
  $('sure').textContent = (g.left > 0 ? `That is work worth about ${money(g.left)}. It can be anything from ${money(g.low)} to ${money(g.high)}, because Claude only gives a round number. ` : 'If Claude still works, type the new number below. ') + `A full week is about ${money(g.full)}.`;
  const kinds = ['opus', 'sonnet', 'fable', 'haiku'].filter(f => g.steps[f] >= 1).slice(0, 3);
  $('leftRows').replaceChildren(...[
    g.left > 0 && kinds.length && [['Enough for about', h('small', {}, 'One of these, at the usual size of your steps')], kinds.map(f => h('div', {}, `${whole(g.steps[f])} ${FAMILIES[f]} steps`))],
    ['Full again', `${clock(g.resets)}, in ${about(wait)}`],
    [g.new_week ? 'Measured last week' : 'Claude’s last number', g.new_week ? 'type a new number soon' : `${+g.used.toFixed(1)}% used, ${clock(g.read_at).replace('today at ', 'at ')}`],
  ].filter(Boolean).map(([a, b]) => row(a, b)));
}
async function loadGlass() { try { weekData = await (await fetch('/api/week')).json(); cup = weekData.glass; drawWeek() } catch {} }
$('tell').onsubmit = async e => {
  e.preventDefault();
  const r = await fetch('/api/glass', {method: 'POST', body: JSON.stringify({used: +$('usedNow').value, resets: new Date($('resetNow').value) / 1000})}).catch(() => null), got = await r?.json();
  if (!r?.ok) return trouble(got?.error || 'The number could not be saved. Try again in a moment.');
  trouble(); $('usedNow').value = ''; $('readingBox').open = false; await loadGlass();
  const s = document.querySelector('.glass-pic'); s.classList.add('wait'); s.getBoundingClientRect(); s.classList.remove('wait');
};
setInterval(() => { if (!document.hidden || warning()) loadGlass() }, 60000);

// ---------- one chat ----------
let openId = null;
async function openChat(id) {
  hideTip(); openId = id;
  const r = await fetch('/api/chat?id=' + encodeURIComponent(id)).catch(() => null);
  if (!r?.ok) return trouble('This chat could not be opened. Try again in a moment.');
  const c = await r.json(), box = $('chat'), L = c.line, max = Math.max(...L.map(p => p.size), 1), n = L.at(-1).n;
  const X = p => n > 1 ? (p.n - 1) / (n - 1) * 100 : 50, Y = p => 100 - p.size / max * 96;
  const path = L.map((p, i) => (i ? 'L' : 'M') + X(p).toFixed(2) + ' ' + Y(p).toFixed(2)).join('');
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none');
  for (const [cls, dd] of [['area', path + `L${X(L.at(-1))} 100L${X(L[0])} 100Z`], ['edge', path]]) { const e = document.createElementNS(NS, 'path'); e.setAttribute('class', cls); e.setAttribute('d', dd); svg.append(e) }
  const over = max > c.limit && h('i', {class: 'limit', style: {top: 100 - c.limit / max * 96 + '%'}}, h('span', {}, 'Very long'));
  const hair = h('i', {class: 'hair'}), line = h('div', {class: 'line-chart', role: 'img', 'aria-label': `The chat grew to ${short(words(max))} words in ${many(n, 'step')}`}, svg, over || null, hair);
  line.onpointermove = line.onpointerdown = e => {
    const b = line.getBoundingClientRect(), at = (e.clientX - b.left) / b.width * 100, p = L.reduce((a, q) => Math.abs(X(q) - at) < Math.abs(X(a) - at) ? q : a);
    hair.style.cssText = `opacity:1;left:${X(p)}%`;
    showTip({left: b.left + X(p) / 100 * b.width, width: 0, top: b.top + Y(p) / 100 * b.height, bottom: b.bottom}, h('b', {}, `Step ${whole(p.n)}`), `${short(words(p.size))} words long, ${cents(p.spent)} so far`);
  };
  line.onpointerleave = () => { hideTip(); hair.style.opacity = 0 };
  const parts = partsOf(c.parts), keys = Object.keys(PARTS).sort((a, b) => (parts[b] || 0) - (parts[a] || 0)), n20 = shareOut(keys.map(k => parts[k] || 1e-9), 20), b = v => h('b', {}, v);
  const first = date(c.first), last = date(c.last), close = h('button', {class: 'x', 'aria-label': 'Close', onclick: () => box.close()}, use('close'));
  box.replaceChildren(
    h('header', {}, h('div', {}, h('h2', {id: 'chatTitle'}, chatName(c)), h('p', {}, `${projectName(c.project)}, ${first === last ? first : first + ' to ' + last}`)), close),
    h('p', {class: 'story'}, 'Work worth ', b(cents(c.cost)), ' in ', b(many(c.steps, 'step')), '. Claude wrote ', b(short(words(c.output)) + ' words'), '.', ...(c.helper > 0 ? [' Helpers did ', b(share(c.helper, c.cost)), ' of it.'] : []), ' It worked for ', b(spell(c.hours)), '.'),
    h('h3', {}, 'How long the chat got'), h('p', {}, 'Claude reads this much again before each step. A drop means the chat was shortened.'), line, h('div', {class: 'ends'}, h('span', {}, 'First step'), h('span', {}, 'Last step')),
    ...(c.long >= .01 || c.back >= .01 ? [h('p', {class: 'could'}, ...(c.long >= .01 ? [`It passed ${whole(words(c.limit))} words at step ${whole(c.over)}. A new chat there would have saved up to `, b(cents(c.long)), '. '] : []), ...(c.back >= .01 ? ['Saving it again after long breaks cost ', b(cents(c.back)), '.'] : []))] : []),
    h('h3', {}, 'What the money went on'), h('p', {}, 'One coin is 5% of it.'), ...keys.map((k, x) => row(PARTS[k][0], cents(parts[k] || 0), Array.from({length: n20[x]}, () => h('i', {class: 'coin', style: colour(k)})))),
    ...(c.dear.length > 1 ? [h('h3', {}, 'The most expensive steps'), h('p', {}, `These ${c.dear.length} took ${share(c.dear.reduce((a, s) => a + s.cost, 0), c.cost)} of the money.`), ...c.dear.map(s => row([s.n ? `Step ${whole(s.n)}` : 'A step by a helper', h('small', {}, [`${date(s.ts)}, ${new Date(s.ts * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}).toLowerCase()}`, s.back ? 'saved the whole chat again after a break' : s.tools.length ? toolName(s.tools[0]).toLowerCase() : `wrote ${short(words(s.output))} words`].join(', '))], cents(s.cost)))] : []),
    h('h3', {}, 'Tokens'), ...KINDS.map(([k, name]) => row(name, short(c.tokens[k]))),
    h('h3', {}, 'Which Claude'), ...c.models.map(m => row(h('span', {class: 'key'}, book(m.family, {}), m.name), cents(m.cost))),
    ...(c.tools.length ? [h('h3', {}, 'What it did'), ...c.tools.map(t => row(toolName(t.name), many(t.uses, 'time')))] : []));
  if (!box.open) box.showModal();
  box.scrollTop = 0;
}
$('chat').onclick = e => { if (e.target === $('chat')) $('chat').close() };
$('chat').onclose = () => { const e = document.activeElement; hideTip(); if (e === document.body || $('chat').contains(e)) rowOf(openId)?.focus({preventScroll: true}) };

// ---------- the reading scene ----------
const scene = {on: false, skipped: false, t0: 0, from: 0, books: 0, papers: [], raf: 0};
const SLOTS = 40, SPINES = ['opus', 'sonnet', 'fable', 'haiku', 'opus', 'fable', 'sonnet'];
const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
function sceneStart(s) {
  Object.assign(scene, {on: true, t0: performance.now(), from: s.done, books: 0, papers: []});
  $('piles').replaceChildren(...Array.from({length: 10}, () => h('div')));
  $('reading').hidden = false; $('reading').classList.remove('bye'); $('readStatus').textContent = 'Reading your chats';
  document.body.style.overflow = 'hidden';
  if (!calm) scene.raf = requestAnimationFrame(sceneFrame);
}
function sceneStep(s) {
  const part = s.total ? Math.min(1, s.done / s.total) : 0, secs = (performance.now() - scene.t0) / 1000, speed = (s.done - scene.from) / secs, left = (s.total - s.done) / speed;
  count('readPct', part * 100, n => Math.floor(n) + '%');
  const wait = secs < 1.5 || !(speed > 0) ? 'Working out the time left' : left > 90 ? `About ${Math.ceil(left / 60)} minutes left` : left > 8 ? `About ${Math.ceil(left / 5) * 5} seconds left` : 'Almost done';
  $('readText').replaceChildren(`${size(s.done)} of ${size(s.total)} read. ${whole(s.steps)} steps found.`, h('br'), wait + (secs > 12 ? '. Next time it only reads what is new.' : '.'));
  for (const piles = $('piles').children; scene.books < Math.floor(part * SLOTS); scene.books++) piles[scene.books * 7 % 10].append(book(SPINES[scene.books * 5 % 7], {}));
}
// Loose pages fly in from the edges and land in the open book.
function sceneFrame(t) {
  if (!scene.on) return;
  const c = $('papers'), g = c.getContext('2d'), ratio = Math.min(devicePixelRatio, 2), box = document.querySelector('.open-book').getBoundingClientRect();
  if (c.width !== Math.round(c.clientWidth * ratio)) { c.width = c.clientWidth * ratio; c.height = c.clientHeight * ratio }
  const W = c.clientWidth, H = c.clientHeight, tx = box.left + box.width / 2, ty = box.top + 40;
  g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, W, H);
  if (scene.papers.length < 26 && t - (scene.last || 0) > 95) {
    scene.last = t; const side = Math.random() < .5 ? -1 : 1;
    scene.papers.push({t, life: 1900 + Math.random() * 1300, x: side < 0 ? -50 : W + 50, y: Math.random() * H * .85, cx: tx + side * W * (.1 + Math.random() * .22), cy: ty - 190 - Math.random() * 180, spin: (Math.random() - .5) * 9, s: .7 + Math.random() * .6});
  }
  scene.papers = scene.papers.filter(p => t - p.t < p.life);
  for (const p of scene.papers) {
    const k = (t - p.t) / p.life, e = k * k * (3 - 2 * k), u = 1 - e, x = u * u * p.x + 2 * u * e * p.cx + e * e * tx, y = u * u * p.y + 2 * u * e * p.cy + e * e * ty, s = p.s * (1 - e * .62);
    g.save(); g.translate(x, y); g.rotate(p.spin * u); g.scale(s, s * (.55 + .45 * Math.abs(Math.cos(k * 7 + p.spin)))); g.globalAlpha = Math.min(1, k * 6, (1 - k) * 7);
    g.fillStyle = '#fdfdfb'; g.fillRect(-19, -25, 38, 50); g.fillStyle = '#16191b'; for (let i = 0; i < 6; i++) g.fillRect(-13, -17 + i * 6.5, i === 5 ? 14 : 26, 2);
    g.restore();
  }
  scene.raf = requestAnimationFrame(sceneFrame);
}
function sceneEnd() {
  if (!scene.on) return; scene.on = false; cancelAnimationFrame(scene.raf); document.body.style.overflow = '';
  $('readStatus').textContent = 'Your page is ready'; $('reading').classList.add('bye'); shown.money = 0;
  setTimeout(() => { $('reading').hidden = true }, calm ? 0 : 700); if (data) draw(true);
}
$('skip').onclick = () => { scene.skipped = true; sceneEnd() };

// ---------- loading ----------
async function load(fresh) {
  const my = ++ticket, q = new URLSearchParams(), today = new Date();
  if (range.r === 'own') { q.set('first', range.first); q.set('last', range.last) }
  else if (range.r !== '0') { const f = new Date(today); f.setDate(f.getDate() - range.r + 1); q.set('first', iso(f)) }
  const r = await fetch('/api/summary?' + q); if (!r.ok) throw new Error((await r.json()).error);
  const d = await r.json(); if (my !== ticket) return;
  const first = !data; data = d; loadGlass(); if (!scene.on) draw(fresh || first);
}

let version = -1, drawn = 0, busy = false;
async function poll() {
  let next = 4000;
  try {
    const s = await (await fetch('/api/status')).json(), share = s.total ? s.done / s.total : 0;
    trouble(s.error ? `Reading your chats stopped: ${s.error}. The page tries again by itself in two minutes.` : !s.folders && !s.demo && !s.steps ? 'No Claude Code chats found on this computer. Use Claude Code once, or start with --demo to look around.' : '');
    $('demo').hidden = !s.demo; $('refresh').disabled = s.scanning;
    $('refresh').textContent = s.scanning ? `Reading, ${Math.floor(share * 100)}%` : 'Read new chats';
    $('refresh').title = (s.at ? `Last read at ${new Date(s.at * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}` : '');
    $('thin').classList.toggle('on', s.scanning && !scene.on); $('thin').firstElementChild.style.transform = `scaleX(${share})`;
    if (s.scanning) {
      next = 400;
      // Only a big read gets the full scene; the small ones show a thin line at the top.
      if (!scene.on && !scene.skipped && s.total - s.done > 4e8) sceneStart(s);
      if (scene.on) sceneStep(s);
    } else if (scene.on) { sceneStep(s); setTimeout(sceneEnd, calm ? 0 : 900); await load(); version = s.version; next = 1500 }
    if (!busy && s.version !== version && !scene.on && (!s.scanning || Date.now() - drawn > 6000)) { busy = true; try { await load(); version = s.version; drawn = Date.now() } finally { busy = false } }
  } catch { next = 5000; trouble('The page lost its connection. Start the dashboard again, and this page will come back by itself.') }
  setTimeout(poll, next);
}
const scan = () => { scene.skipped = !!data && !document.querySelector('#demo:not([hidden])'); $('refresh').disabled = true; fetch('/api/scan', {method: 'POST'}).catch(() => {}) };
setInterval(() => { if ((!document.hidden || warning()) && $('demo').hidden && !$('refresh').disabled) scan() }, 120000);

// ---------- pages ----------
const VIEWS = [...document.querySelectorAll('#views a')].map(a => a.hash.slice(2));
let view = null;
function show(v) {
  const changed = view !== null && view !== v; view = v; store.set('cud-view', v); hideTip();
  if (!wanted()) history.replaceState(null, '', '#/' + v);  // so that Back can return to the first page
  document.querySelectorAll('[data-view]').forEach(s => s.classList.toggle('off', s.dataset.view !== v));
  document.querySelectorAll('#views a').forEach(a => a.hash === '#/' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('whenRow').hidden = v === 'week';  // a week goes from reset to reset, so there is no time to choose
  drawWeek(); if (v === 'work' && data) drawStacks(data); if (v === 'habits') $('calScroll').scrollLeft = 9999;
  if (changed) { scrollTo({top: 0, behavior: 'instant'}); replay() }
}
const wanted = () => VIEWS.find(v => location.hash === '#/' + v);
addEventListener('hashchange', () => { const v = wanted(); if (v) show(v) });

// ---------- controls ----------
function pick(r) {
  range.r = r;
  document.querySelectorAll('#tabs button').forEach(b => { const on = b.dataset.r === r; b.setAttribute('aria-pressed', on); });
}
$('tabs').onclick = e => {
  const r = e.target.dataset?.r; if (!r) return;
  $('own').hidden = r !== 'own'; rows = 12;
  if (r === 'own') { $('first').value ||= data?.first || iso(new Date()); $('last').value ||= data?.last || iso(new Date()); $('first').max = $('last').max = iso(new Date()); return void $('first').focus() }
  pick(r); load(true).catch(x => trouble(x.message));
};
function choose(a, b) { if (a > b) [a, b] = [b, a]; range = {r: 'own', first: a, last: b}; $('first').value = a; $('last').value = b; $('own').hidden = false; pick('own'); load(true).catch(x => trouble(x.message)) }
$('own').onsubmit = e => { e.preventDefault(); choose($('first').value, $('last').value) };
$('metric').onclick = e => { const m = e.target.dataset?.m; if (!m) return; metric = m; document.querySelectorAll('#metric button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m)); drawStacks(data); const s = $('stacks').parentElement; s.classList.add('wait'); s.offsetWidth; s.classList.remove('wait') };
$('tokenBy').onclick = e => { const b = e.target.dataset?.by; if (!b) return; by = b; tokenRowsShown = 8; document.querySelectorAll('#tokenBy button').forEach(x => x.setAttribute('aria-pressed', x.dataset.by === b)); drawTokens(data) };
$('tokenMore').onclick = () => { tokenRowsShown += 25; drawTokens(data) };
$('refresh').onclick = scan;
$('search').oninput = () => { rows = 12; drawChats(data) };
$('more').onclick = () => { rows += 25; drawChats(data) };
$('planPrice').value = store.get('cud-plan') || '';
$('planPrice').oninput = () => { store.set('cud-plan', $('planPrice').value); drawPlan() };
$('plan').onsubmit = e => e.preventDefault();
$('csv').onclick = () => {
  const safe = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"' };
  const lines = [['Chat', 'Project', 'Claude', 'Steps', 'Words written', 'First used', 'Last used', 'Tokens', 'Read again', 'Saved to memory', 'Written', 'Brand new', 'Worth in ' + coin, 'Could be saved in ' + coin], ...data.chats.map(c => [chatName(c), projectName(c.project), FAMILIES[c.family], c.steps, Math.round(words(c.output)), iso(new Date(c.first * 1000)), iso(new Date(c.last * 1000)), c.tokens, c.read, c.written, c.output, c.input, (c.cost * rate()).toFixed(2), (c.save * rate()).toFixed(2)])];
  const a = h('a', {href: URL.createObjectURL(new Blob(['\ufeff' + lines.map(l => l.map(safe).join(',')).join('\r\n')], {type: 'text/csv'})), download: `claude-chats-${data.first}-to-${data.last}.csv`}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function names() { $('names').setAttribute('aria-pressed', hidden); $('names').textContent = hidden ? 'Show names' : 'Hide names' }
$('names').onclick = () => { hidden = !hidden; store.set('cud-hide', hidden ? '1' : '0'); names(); $('search').value = ''; if (data) draw() };
function theme(t) { document.documentElement.dataset.theme = t; $('theme').setAttribute('aria-checked', t === 'dark') }
$('theme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', b = $('theme').getBoundingClientRect(), root = document.documentElement.style;
  store.set('cud-theme', t); root.setProperty('--x', b.left + b.width / 2 + 'px'); root.setProperty('--y', b.top + b.height / 2 + 'px');
  document.startViewTransition && !calm ? document.startViewTransition(() => theme(t)) : theme(t);
};
const sys = matchMedia('(prefers-color-scheme:dark)'); theme(store.get('cud-theme') || (sys.matches ? 'dark' : 'light')); sys.onchange = () => { if (!store.get('cud-theme')) theme(sys.matches ? 'dark' : 'light') };
addEventListener('resize', () => { if (data) drawStacks(data) });

names(); pick('7'); drawWarn();
// The first visit starts with the work. Once the glass is filled, the week matters most.
show(wanted() || VIEWS.find(v => v === store.get('cud-view')) || 'work');
fetch('/api/prices').then(r => r.json()).then(p => { priceList = p; drawPrices(); if (data) drawSame(data) });

// The list says "AED, UAE Dirham", but the closed box has room for the code only.
const names3 = new Intl.DisplayNames('en', {type: 'currency'});
function listCurrencies() {
  $('currency').replaceChildren(...Object.keys(rates.rates).sort().map(c => h('option', {value: c}, c === coin ? c : `${c}, ${names3.of(c)}`)));
  $('currency').value = coin;
}
async function useCurrency(code) {
  const before = coin, paid = +$('planPrice').value / rate();
  if (rates.rates[code]) coin = code;
  // Dollars need no rate, so only another currency ever asks for one.
  if (coin !== 'USD') { const r = await fetch('/api/rates', {method: 'POST'}).catch(() => null); if (r?.ok) rates = await r.json(); if (!rate()) coin = 'USD' }
  store.set('cud-coin', coin); listCurrencies();
  if (paid > 0 && coin !== before) { $('planPrice').value = +(paid * rate()).toPrecision(4); store.set('cud-plan', $('planPrice').value) }
  if (priceList) drawPrices(); if (data) draw();
}
$('currency').onchange = () => useCurrency($('currency').value);
const ready = fetch('/api/rates').then(r => r.json()).then(r => {
  rates = r; const mine = store.get('cud-coin'); if (rates.rates[mine]) coin = mine;
  listCurrencies(); if (coin !== 'USD') useCurrency(coin);
}).catch(() => {});
ready.finally(() => load(true).catch(() => {}).finally(poll));
