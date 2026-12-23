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
const chatName = c => hidden ? 'Chat ' + (alias.get(c.id) || '') : c.title;
const projectName = p => hidden ? 'Project ' + (alias.get('p:' + p) || '') : p;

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
  $('story').replaceChildren(...(t.steps ? ['You had ', b(many(d.chats.length, 'chat')), ' and Claude took ', b(many(t.steps, 'step')), '. It wrote ', b(short(words(t.output)) + ' words'), books >= 1 ? `, as many as ${many(books, 'real book')},` : '', ' and read ', b(short(words(t.input + t.read + t.written))), '.', ...(t.helper ? [' Helpers did ', b(share(t.helper, t.cost)), ' of the work.'] : [])] : ['Nothing in this time. Choose a longer time at the top.']));
}

const METRICS = {cost: [v => v * rate(), v => money(v / rate())], steps: [v => v, v => many(v, 'step')], output: [words, v => short(v) + ' words']};
function keyText(k, unit, long) {
  if (unit === 'hour') return long ? `${hour(+k)} to ${hour(+k + 1)}` : hour(+k);
  if (unit === 'month') return day(k, long ? {month: 'long', year: 'numeric'} : {month: 'short'});
  return day(k, long ? {weekday: 'long', day: 'numeric', month: 'long'} : data.days <= 10 ? {weekday: 'short'} : {day: 'numeric', month: 'short'});
}
// Units are round in the chosen currency, so they are already converted.
const unitMoney = v => v >= 1 ? big(v) : cash(v, {minimumFractionDigits: 2, maximumFractionDigits: 6});
const plainMoney = v => v < 1 ? '<1' : v >= 1e4 ? new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1}).format(v) : whole(v);
function drawStacks(d) {
  const [conv, format] = METRICS[metric], fams = Object.keys(FAMILIES), box = $('stacks');
  const list = d.series.map(s => ({key: s.key, f: fams.map(f => [f, conv(s[f]?.[metric] || 0)]).filter(x => x[1])})).map(s => ({...s, sum: s.f.reduce((a, x) => a + x[1], 0)}));
  const max = Math.max(...list.map(s => s.sum), 0), few = list.length <= 10, room = box.clientHeight - 34, one = unitFor(max, few ? 18 : 24), high = Math.max(1, Math.ceil(max / one)), gap = room / high > 14 ? 3 : 1;
  box.style.setProperty('--h', Math.min(34, Math.floor(room / high) - gap) + 'px'); box.style.setProperty('--gap', gap + 'px');
  // A long currency name does not fit above a narrow pile, so there the number stands alone.
  const wide = Math.max(...list.map(s => big(s.sum).length)) * 9.5 < box.clientWidth / list.length, pileLabel = v => wide ? money(v / rate()) : plainMoney(v);
  box.replaceChildren(...list.map((s, x) => {
    const at = v => { let sum = 0; return (s.f.find(([, y]) => (sum += y) > v) || s.f.at(-1))[0] };
    const name = keyText(s.key, d.unit, true), all = s.sum ? format(s.sum) : 'nothing';
    const pile = h('div', {class: 'pile', tabindex: 0, role: 'img', 'aria-label': `${name}: ${all}`},
      pieces(s.sum / one, (i, w) => book(at((i + w / 2) * one), {'--w': w, '--i': x * 260 / list.length + i * 38})), few && s.sum ? h('em', {}, metric === 'output' ? short(s.sum) : metric === 'steps' ? whole(s.sum) : pileLabel(s.sum)) : null);
    return hover(pile, () => {
      const r = (pile.querySelector('.book:last-of-type') || pile).getBoundingClientRect(), p = pile.getBoundingClientRect();
      return [{left: p.left, width: p.width, top: s.sum ? r.top - 26 : p.bottom - 20, bottom: p.bottom}, h('b', {}, `${name}: ${all}`), ...(s.f.length > 1 ? s.f.map(([f, v]) => h('div', {}, h('span', {}, FAMILIES[f]), h('span', {}, format(v)))) : [])];
    });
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
  $('heatText').textContent = best ? `A bigger square means more steps. Your busiest hour is ${WEEK[best.d]}, ${hour(best.h)} to ${hour(best.h + 1)}.` : 'Nothing in this time.';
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
  $('cal').replaceChildren(...out); $('calScroll').scrollLeft = 9999;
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
function drawMoney(d) {
  const all = d.total.cost, p = partsOf(d.parts), keys = Object.keys(PARTS).sort((a, b) => p[b] - p[a]);
  if (!all) { $('coins').replaceChildren(); $('coinKey').replaceChildren(nothing()); return void ($('saved').textContent = '') }
  const n = shareOut(keys.map(k => p[k]), 100); let i = 0;
  $('coins').replaceChildren(...keys.flatMap((k, x) => Array.from({length: n[x]}, () => { const e = h('i', {class: 'coin', style: {...colour(k), '--i': i++}}); return hover(e, () => [e, h('b', {}, PARTS[k][0]), `${cents(p[k])} in all`]) })));
  $('coinKey').replaceChildren(...keys.map((k, x) => h('div', {}, h('i', {class: 'coin', style: colour(k)}), h('span', {}, PARTS[k][0]), h('b', {}, n[x] ? big(n[x]) : 'under ' + big(1)), h('small', {}, PARTS[k][1]))));
  $('saved').textContent = d.saved >= 1 ? `Without its memory, Claude would have to read every old message at the full price. That would have added ${money(d.saved)}.` : '';
}

function drawTips(d) {
  const T = {
    back: t => [`Coming back after a long break cost ${money(t.value)}`, 'Claude keeps a chat in memory for up to an hour. After that it has to save the whole chat again. For a new job on another day, start a new chat.'],
    long: t => [`${many(t.count, 'very long chat')} used ${money(t.value)}`, 'These chats grew longer than two full books, and Claude read all of it again at every step. Start a new chat for each new job, or type /compact to shorten a long one.'],
    fable: t => [`Fable did ${money(t.value)} of the work`, 'Fable is the strongest Claude and costs twice as much as Opus. Keep it for the hardest jobs.'],
    helper: t => [`Helpers used ${money(t.value)}`, 'Helpers are extra Claudes that work at the same time. They are fast, but each one has to read everything for itself. Ask for them only for big jobs.'],
    memory: t => [`Remembering your chats cost ${money(t.value)}`, `Only ${share(d.parts.write, d.total.cost)} went on writing. Shorter chats and smaller files mean there is less to carry along.`],
  };
  $('tipList').replaceChildren(...(d.tips.length ? d.tips.map(t => { const [a, b] = T[t.kind](t); return h('li', {}, h('b', {}, a), h('p', {}, b)) }) : [h('li', {}, h('p', {}, 'Nothing stands out in this time. You are already using Claude well.'))]));
  drawPlan();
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
  $('projectRows').replaceChildren(...(p.length ? p.slice(0, 5).map(x => row(projectName(x.name), cents(x.cost), pieces(x.cost * rate() / one, (n, w) => icon('folder', {'--w': w, '--i': n})), () => { project = x.name; rows = 12; drawChats(d); $('chats').scrollIntoView() })) : [nothing()]));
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
  $('coinTitle').textContent = `Out of every ${big(100)}`; $('planSign').textContent = cash(0).replace(/[\d.,\s]/g, '');
  drawTop(d); drawStacks(d); drawHeat(d); drawYear(d); drawMoney(d); drawTips(d); drawChats(d); drawRest(d);
  if (fresh) replay();
}

// ---------- one chat ----------
async function openChat(id) {
  hideTip();
  const r = await fetch('/api/chat?id=' + encodeURIComponent(id)).catch(() => null);
  if (!r?.ok) return trouble('This chat could not be opened. Try again in a moment.');
  const c = await r.json(), box = $('chat'), L = c.line, max = Math.max(...L.map(p => p.size), 1), n = L.at(-1).n;
  const X = p => n > 1 ? (p.n - 1) / (n - 1) * 100 : 50, Y = p => 100 - p.size / max * 96;
  const path = L.map((p, i) => (i ? 'L' : 'M') + X(p).toFixed(2) + ' ' + Y(p).toFixed(2)).join('');
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none');
  for (const [cls, dd] of [['area', path + `L${X(L.at(-1))} 100L${X(L[0])} 100Z`], ['edge', path]]) { const e = document.createElementNS(NS, 'path'); e.setAttribute('class', cls); e.setAttribute('d', dd); svg.append(e) }
  const hair = h('i', {class: 'hair'}), line = h('div', {class: 'line-chart', role: 'img', 'aria-label': `The chat grew to ${short(words(max))} words in ${many(n, 'step')}`}, svg, hair);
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
    h('p', {class: 'story'}, 'Work worth ', b(cents(c.cost)), ' in ', b(many(c.steps, 'step')), '. Claude wrote ', b(short(words(c.output)) + ' words'), '.', ...(c.helper > 0 ? [' Helpers did ', b(share(c.helper, c.cost)), ' of it.'] : [])),
    h('h3', {}, 'How long the chat got'), h('p', {}, 'Claude reads this much again before each step. A drop means the chat was shortened.'), line, h('div', {class: 'ends'}, h('span', {}, 'First step'), h('span', {}, 'Last step')),
    h('h3', {}, 'What the money went on'), h('p', {}, 'One coin is 5% of it.'), ...keys.map((k, x) => row(PARTS[k][0], cents(parts[k] || 0), Array.from({length: n20[x]}, () => h('i', {class: 'coin', style: colour(k)})))),
    h('h3', {}, 'Which Claude'), ...c.models.map(m => row(h('span', {class: 'key'}, book(m.family, {}), m.name), cents(m.cost))),
    ...(c.tools.length ? [h('h3', {}, 'What it did'), ...c.tools.map(t => row(toolName(t.name), many(t.uses, 'time')))] : []));
  if (!box.open) box.showModal();
  box.scrollTop = 0;
}
$('chat').onclick = e => { if (e.target === $('chat')) $('chat').close() };
$('chat').onclose = hideTip;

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
  const first = !data; data = d; if (!scene.on) draw(fresh || first);
}

let version = -1, drawn = 0, busy = false;
async function poll() {
  let next = 4000;
  try {
    const s = await (await fetch('/api/status')).json(), share = s.total ? s.done / s.total : 0;
    trouble(s.error ? `Reading your chats stopped: ${s.error}. Press “Read new chats” to try again.` : !s.folders && !s.demo && !s.steps ? 'No Claude Code chats found on this computer. Use Claude Code once, or start with --demo to look around.' : '');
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
setInterval(() => { if (!document.hidden && $('demo').hidden && !$('refresh').disabled) scan() }, 120000);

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
$('own').onsubmit = e => { e.preventDefault(); let a = $('first').value, b = $('last').value; if (a > b) [a, b] = [b, a]; range = {r: 'own', first: a, last: b}; pick('own'); load(true).catch(x => trouble(x.message)) };
$('metric').onclick = e => { const m = e.target.dataset?.m; if (!m) return; metric = m; document.querySelectorAll('#metric button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m)); drawStacks(data); const s = $('stacks').parentElement; s.classList.add('wait'); s.offsetWidth; s.classList.remove('wait') };
$('refresh').onclick = scan;
$('search').oninput = () => { rows = 12; drawChats(data) };
$('more').onclick = () => { rows += 25; drawChats(data) };
$('planPrice').value = store.get('cud-plan') || '';
$('planPrice').oninput = () => { store.set('cud-plan', $('planPrice').value); drawPlan() };
$('plan').onsubmit = e => e.preventDefault();
$('csv').onclick = () => {
  const safe = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"' };
  const lines = [['Chat', 'Project', 'Claude', 'Steps', 'Words written', 'First used', 'Last used', 'Worth in ' + coin], ...data.chats.map(c => [chatName(c), projectName(c.project), FAMILIES[c.family], c.steps, Math.round(words(c.output)), iso(new Date(c.first * 1000)), iso(new Date(c.last * 1000)), (c.cost * rate()).toFixed(2)])];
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

names(); pick('7');
fetch('/api/prices').then(r => r.json()).then(p => { priceList = p; drawPrices() });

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
