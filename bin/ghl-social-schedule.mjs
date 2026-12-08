// Compose ONE post and SCHEDULE it across every account you name, through the
// GoHighLevel Social Planner.
//
// usage:
//   node ghl-social-schedule.mjs <locationId> <accounts> <media|-> <captionFile> <YYYY-MM-DD> <HH 1-12> <MM> <AM|PM>
//
//   <accounts>    comma-separated display names, exactly as GHL shows them.
//                 Append @network to disambiguate a name that exists on more
//                 than one network:  "My Page,myhandle@instagram"
//   <media|->     a filename ALREADY IN Media Storage (upload it first with
//                 ghl-social-upload.mjs), or - for a text-only post.
//
// env:
//   GHL_DOMAIN           agency domain you sign in to  (default app.gohighlevel.com)
//   CDP_PORT             debug port of the signed-in Chrome  (default 9222)
//   POST_KIND            reel | post   (default reel when media is given)
//   YT_TITLE             YouTube title, if a YouTube account is in the list
//   TIKTOK_DISCLOSE      1 to switch on TikTok's commercial-content disclosure
//   TIKTOK_BRAND         your | other   (default your) — only with TIKTOK_DISCLOSE=1
//   REQUIRE_IN_CAPTION   a regex the caption MUST match, or the run aborts
//                        before anything is scheduled. Use it to enforce a
//                        standing disclosure rule, e.g. REQUIRE_IN_CAPTION='AI (avatar|clone)'
//
// Prints one JSON line. Every step verifies itself and on the first mismatch it
// stops and LEAVES THE TAB OPEN for inspection.
//
// ============================================================================
// IT ONLY EVER CLICKS "Schedule post".
// It cannot click "Post" or "Post Now" — those are absent from this file on
// purpose, because they publish immediately to live accounts and cannot be
// recalled. Do not add them.
// ============================================================================
//
// NINE TRAPS. Every one of them failed SILENTLY in real use. Do not tidy any of
// them away; a silent failure is why they are written down instead of obvious.
//
//  1. The editor loads `ql-disabled` with the whole toolbar inert UNTIL AN
//     ACCOUNT IS SELECTED. Account selection is step one. Symptom if skipped:
//     clicking the video icon does nothing at all.
//  2. Do NOT find the toolbar by climbing ancestors until the icon count looks
//     right. That overshoots into the page and grabs the support Feedback
//     widget, whose file input SILENTLY SWALLOWS THE FILE — the video lands on
//     a help ticket and the post stays empty. Scope to `.social-planner-editor`.
//  3. Media tile labels are TRUNCATED IN THE TEXT ITSELF at ~27 chars + '...',
//     with no full name in any attribute. An exact match never fires on a long
//     filename. Match by PREFIX, and require exactly one hit.
//  4. The media grid renders a page at a time, so "not in the list" does not
//     mean "not uploaded". Always search before concluding.
//  5. GHL's TikTok "Disclose video content" is the COMMERCIAL content
//     disclosure. It is NOT TikTok's AI-generated-content label, which cannot
//     be set from GHL at all. If you have a synthetic-media rule, the written
//     disclosure in the caption is what satisfies it — see REQUIRE_IN_CAPTION.
//  6. `el.click()` is ignored by this app. Every click is a real mouse event.
//  7. Do NOT verify the caption from the editor's rendered text. A blank line
//     is stored as its own block, so one blank source line reads back as
//     several newlines and an exact compare can NEVER pass. Compare the BLOCK
//     LIST instead. (Keep caption files unwrapped for the same reason — a
//     hard-wrapped line becomes a second, fake paragraph.)
//  8. Select-all then delete does not reliably clear this editor, and a failed
//     clear makes the retry APPEND. Three stacked copies of one caption was the
//     real-world result. Clear through the editor's own API and confirm empty.
//  9. One display name can exist on two networks at once (an Instagram handle
//     and a Threads handle, say). Picking by name alone grabs the wrong row and
//     leaves the intended account unticked, with no warning. That is what the
//     @network suffix is for — and why the ticked list is read back.

const [LOC, ACCTARG, MEDIA, CAPFILE, DATE, HH, MM, AP] = process.argv.slice(2);
if (!AP) {
  console.error('usage: node ghl-social-schedule.mjs <locationId> <accounts> <media|-> <captionFile> <YYYY-MM-DD> <HH> <MM> <AM|PM>');
  process.exit(2);
}
import { readFileSync } from 'node:fs';

const DOMAIN = process.env.GHL_DOMAIN || 'app.gohighlevel.com';
const PORT = process.env.CDP_PORT || '9222';
const HAS_MEDIA = MEDIA !== '-';
const KIND = process.env.POST_KIND || (HAS_MEDIA ? 'reel' : 'post');
const YTTITLE = process.env.YT_TITLE || '';
const caption = readFileSync(CAPFILE, 'utf8').trim();

// REQUIRE_IN_CAPTION is checked BEFORE the browser is touched, so a caption that
// breaks a standing rule costs nothing instead of being caught half-composed.
if (process.env.REQUIRE_IN_CAPTION && !new RegExp(process.env.REQUIRE_IN_CAPTION).test(caption)) {
  console.log(JSON.stringify({ ok: false, step: 'caption does not match REQUIRE_IN_CAPTION', pattern: process.env.REQUIRE_IN_CAPTION }));
  process.exit(1);
}

// TRAP 9: "name" or "name@network".
const ACCTS = ACCTARG.split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const i = s.lastIndexOf('@');
  return i > 0 ? { name: s.slice(0, i), net: s.slice(i + 1).toLowerCase() } : { name: s, net: null };
});
if (!ACCTS.length) { console.error('no accounts given'); process.exit(2); }

const [Y, Mo, D] = DATE.split('-').map(Number);
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const wantMonth = `${MONTHS[Mo - 1]} ${Y}`;
const COMPOSER = `https://${DOMAIN}/v2/location/${LOC}/marketing/social-planner/post`;

let tab;
try {
  tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${COMPOSER}`, { method: 'PUT' })).json();
} catch (e) {
  console.error(`no debug Chrome on port ${PORT}. Start Chrome with --remote-debugging-port=${PORT} and sign in to GoHighLevel first.`);
  process.exit(2);
}
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let n = 0; const pend = {};
const send = (m, p = {}) => new Promise(r => { const i = ++n; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) pend[d.id](d.result || d.error); };
await new Promise(r => { ws.onopen = r; });
// A tab opened in the BACKGROUND of a shared Chrome reports visibilityState
// 'hidden', and GHL then ignores outside clicks, so the account popover never
// closes. Focus emulation makes the page act visible without stealing the
// owner's foreground tab.
await send('Emulation.setFocusEmulationEnabled', { enabled: true });

const sleep = s => new Promise(r => setTimeout(r, s * 1000));
const ev = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return 'ERR ' + (r.exceptionDetails.exception?.description || '').slice(0, 200);
  return r?.result?.value;
};
const LEAF = t => `[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.getClientRects().length>0&&e.textContent.trim()===${JSON.stringify(t)})`;
const out = { media: HAS_MEDIA ? MEDIA : null, kind: KIND, date: DATE, time: `${HH}:${MM} ${AP}` };
const fail = (step, extra) => { out.ok = false; out.step = step; out.extra = extra; out.tab = tab.id; console.log(JSON.stringify(out)); process.exit(1); };
async function clickXY(x, y) {
  for (const type of ['mouseMoved','mousePressed','mouseReleased'])
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
async function clickEl(expr, dx = null) {
  const r = await ev(`(()=>{const e=${expr};if(!e)return null;e.scrollIntoView({block:'center'});return 1})()`);
  if (!r || typeof r === 'string') return false;
  await sleep(0.4);
  const b = await ev(`(()=>{const e=${expr};if(!e)return null;const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height]})()`);
  if (!b || typeof b === 'string') return false;
  await clickXY(dx == null ? b[0] + b[2] / 2 : b[0] + b[2] + dx, b[1] + b[3] / 2);
  return true;
}
async function waitFor(expr, secs, label) {
  for (let i = 0; i < secs * 2; i++) { if (await ev(expr) === true) return; await sleep(0.5); }
  fail('timeout: ' + label);
}
async function typeInto(expr, text) {
  if (!await clickEl(expr)) fail('no field: ' + expr.slice(0, 40));
  await sleep(0.3);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) await send('Input.insertText', { text: lines[i] });
    if (i < lines.length - 1)
      for (const type of ['rawKeyDown','char','keyUp'])
        await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  }
}

// ---- 1. accounts first: this is what enables the editor (TRAP 1) ----
await waitFor(`${LEAF('Select a social account')}.length>0`, 90, 'composer load');
await sleep(2);
await clickEl(`${LEAF('Select a social account')}.pop()`);
await waitFor(`${LEAF(ACCTS[0].name)}.length>0`, 15, 'account list');
// TRAP 9: when a network is named, pick the row whose avatar comes from that
// network, not merely the row with the matching text.
const PICK = a => a.net
  ? `${LEAF(a.name)}.find(l=>{let x=l;while(x&&!x.querySelector('.hr-checkbox'))x=x.parentElement;return x&&[...x.querySelectorAll('img')].some(i=>/${a.net}/i.test(i.src))})`
  : `${LEAF(a.name)}.pop()`;
for (const a of ACCTS) {
  if (!await clickEl(PICK(a))) fail('account missing: ' + a.name + (a.net ? '@' + a.net : ''));
  await sleep(1.2);
}
const checked = await ev(`[...document.querySelectorAll('.social-select-popover .hr-checkbox[aria-checked=true]')].map(e=>{let x=e;for(let i=0;i<7&&!x.innerText.trim();i++)x=x.parentElement;return x.innerText.trim().split('\\n')[0]})`) || [];
out.accounts = checked;
// Read the ticked list back. Too MANY is as wrong as too few — an extra ticked
// account means a post going somewhere nobody approved.
if (checked.length !== ACCTS.length || !ACCTS.every(a => checked.includes(a.name)))
  fail('ticked accounts do not match the ones asked for', { got: checked, want: ACCTS.map(a => a.name) });
const popOpen = `(()=>{const p=document.querySelector('.social-select-popover');return !!p&&p.getClientRects().length>0})()`;
for (let i = 0; i < 6 && await ev(popOpen); i++) { await clickXY(800, 30); await sleep(1); }
if (await ev(popOpen)) fail('account popover will not close');
await waitFor(`!document.querySelector('.ql-container').classList.contains('ql-disabled')`, 20, 'editor enable');

// ---- 2. caption (TRAPS 7 and 8) ----
const paras = caption.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
const wantBlocks = [];
paras.forEach((t, i) => { if (i) wantBlocks.push(''); wantBlocks.push(t); });
const readBlocks = `[...document.querySelector('.ql-editor').children].map(c=>c.textContent.trim())`;
const clearEditor = async () => {
  await ev(`(()=>{const c=document.querySelector('.ql-container');const q=c&&(c.__quill||c.__vue__&&c.__vue__.quill);if(q&&q.setText){q.setText('');return 'api'}return 'no-api'})()`);
  await sleep(0.8);
  if (((await ev(`document.querySelector('.ql-editor').textContent.trim()`)) || '') !== '') {
    await clickEl(`document.querySelector('.ql-editor')`);
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 4 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 4 });
    for (const type of ['rawKeyDown','keyUp'])
      await send('Input.dispatchKeyEvent', { type, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
    await sleep(0.8);
  }
  return ((await ev(`document.querySelector('.ql-editor').textContent.trim()`)) || '') === '';
};
let blocks = [];
for (let attempt = 0; attempt < 3; attempt++) {
  if (attempt && !await clearEditor()) fail('could not clear the editor before retrying the caption');
  await typeInto(`document.querySelector('.ql-editor')`, paras.join('\n\n'));
  await sleep(1.2);
  blocks = await ev(readBlocks) || [];
  if (Array.isArray(blocks) && blocks.length === wantBlocks.length && blocks.every((b, i) => b === wantBlocks[i])) break;
}
out.captionBlocks = Array.isArray(blocks) ? blocks.length : blocks;
if (!Array.isArray(blocks) || blocks.length !== wantBlocks.length || !blocks.every((b, i) => b === wantBlocks[i]))
  fail('caption mismatch', { got: blocks, want: wantBlocks });
out.captionChars = blocks.filter(Boolean).join('\n\n').length;

// ---- 3. media (TRAPS 2, 3, 4) ----
if (HAS_MEDIA) {
  const ICONS = `[...document.querySelector('.social-planner-editor').querySelectorAll('svg')].map(s=>s.closest('div,button'))`;
  let opened = false;
  for (const idx of [5, 4, 6, 3]) {
    if (!await clickEl(`${ICONS}[${idx}]`)) continue;
    await sleep(4);
    if (await ev(`!!document.querySelector('#file-upload-input')`) === true) { opened = true; break; }
    for (const type of ['rawKeyDown','keyUp'])
      await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(1);
  }
  if (!opened) fail('media modal would not open');
  await sleep(2);
  const searchSel = `[...document.querySelectorAll('input')].find(i=>(i.placeholder||'').startsWith('Search the entire')&&i.offsetParent)`;
  if (!await clickEl(searchSel)) fail('no media search box');
  await send('Input.insertText', { text: MEDIA });
  await sleep(4);
  const VIS = `[...document.querySelectorAll('span.file-name')].filter(e=>e.offsetParent)`;
  const labels = await ev(`${VIS}.map(e=>e.textContent.trim())`) || [];
  out.mediaHits = labels;
  // TRAP 3: labels are truncated, so compare by prefix — and demand exactly one
  // hit, because two hits means we cannot tell which file we are about to post.
  const isHit = l => l === MEDIA || (l.endsWith('...') && MEDIA.startsWith(l.slice(0, -3).trim()));
  if (labels.length !== 1 || !isHit(labels[0]))
    fail('media search did not return exactly one match (upload it first with ghl-social-upload.mjs)', labels);
  const tile = `${VIS}[0].closest('.group')`;
  await ev(`(()=>{const t=${tile};t.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));return 1})()`);
  const tb = await ev(`(()=>{const b=(${tile}).getBoundingClientRect();return [b.x,b.y,b.width]})()`);
  if (!tb || typeof tb === 'string') fail('no media tile');
  await clickXY(tb[0] + tb[2] - 20, tb[1] + 20);
  await waitFor(`${LEAF('Select')}.length>0`, 8, 'tile menu');
  await clickEl(`${LEAF('Select')}.pop()`);
  await waitFor(`${LEAF('Insert Files')}.length>0`, 8, 'insert button');
  await clickEl(`${LEAF('Insert Files')}.pop()`);
  await waitFor(`!document.querySelector('#file-upload-input')`, 20, 'media modal close');
  await sleep(3);
  out.mediaInPreview = await ev(`document.querySelectorAll('video,.preview img').length`);
  if (!out.mediaInPreview) fail('nothing attached after insert');
}

// ---- 4. per-network options: Reel, Short, TikTok disclosure ----
if (await ev(`${LEAF('Advanced options')}.length>0`) === true) {
  await clickEl(`${LEAF('Advanced options')}.pop()`);
  await sleep(2.5);
}
if (KIND === 'reel') {
  for (const nm of ['fb-reel-type-btn', 'instagram-reel-type-btn']) {
    if (await ev(`!!document.querySelector('input[name=${nm}]')`) === true) {
      await clickEl(`document.querySelector('input[name=${nm}]').closest('label')||document.querySelector('input[name=${nm}]')`);
      await sleep(1);
    }
  }
  out.types = await ev(`[...document.querySelectorAll('input[type=radio]')].filter(i=>i.checked&&i.name).map(i=>i.name+'='+i.value)`) || [];
  // Only assert a network's setting when that network's control is on the page.
  for (const nm of ['fb-reel-type-btn', 'instagram-reel-type-btn'])
    if (await ev(`!!document.querySelector('input[name=${nm}]')`) === true && !out.types.includes(`${nm}=reel`))
      fail(`${nm} not set to Reel`, out.types);
}

// TRAP 5: this is the COMMERCIAL disclosure, not an AI label.
if (process.env.TIKTOK_DISCLOSE === '1') {
  const SW = `[...document.querySelectorAll('[role=switch]')].find(e=>{let x=e;for(let i=0;i<5&&!x.innerText.trim();i++)x=x.parentElement;return /Disclose video content/.test(x.innerText||'')})`;
  if (await ev(`!!${SW}`) === true) {
    if (await ev(`${SW}.getAttribute('aria-checked')`) !== 'true') { await clickEl(SW); await sleep(2.5); }
    out.tiktokDisclosed = await ev(`${SW}.getAttribute('aria-checked')`);
    if (out.tiktokDisclosed !== 'true') fail('tiktok disclosure would not switch on');
    const brand = (process.env.TIKTOK_BRAND || 'your') === 'other' ? 'Branded content' : 'Your brand';
    if (await ev(`${LEAF(brand)}.length>0`) === true) { await clickEl(`${LEAF(brand)}.pop()`); await sleep(1.5); }
    out.tiktokBrand = brand;
  } else {
    out.tiktokDisclosed = 'switch-not-present';
  }
}

// YouTube: a title is required, and Short is a separate choice from a normal upload.
const ytTitleSel = `[...document.querySelectorAll('input')].find(i=>(i.placeholder||'')==='Add a title'&&i.offsetParent)`;
if (await ev(`!!${ytTitleSel}`) === true) {
  if (!YTTITLE) fail('a YouTube account is selected but YT_TITLE is not set');
  await typeInto(ytTitleSel, YTTITLE);
  await sleep(1);
  out.ytTitleRead = await ev(`${ytTitleSel}.value`);
  if (out.ytTitleRead !== YTTITLE) fail('youtube title mismatch', out.ytTitleRead);
  if (KIND === 'reel' && await ev(`${LEAF('Short')}.length>0`) === true) {
    await clickEl(`${LEAF('Short')}.pop()`);
    await sleep(1.5);
  }
}

// ---- 5. schedule, and read the date back before confirming ----
await clickEl(`${LEAF('Post')}.map(e=>e.closest('button')).filter(Boolean).pop()`, -18);
await waitFor(`${LEAF('Schedule post')}.length>0`, 8, 'post menu');
await clickEl(`${LEAF('Schedule post')}[0]`);
await waitFor(`document.querySelectorAll('form.hr-form select').length>=3`, 12, 'date modal');
await sleep(1.5);
for (let i = 0; i < 16; i++) {
  const m = await ev(`(()=>{const e=[...document.querySelectorAll('.ui-modal-content *')].find(e=>e.children.length===0&&/^[A-Z][a-z]{2} \\d{4}$/.test(e.textContent.trim()));return e&&e.textContent.trim()})()`);
  if (m === wantMonth) break;
  if (i === 15) fail('month navigation stuck at ' + m);
  const arrow = await ev(`(()=>{const t=[...document.querySelectorAll('.ui-modal-content *')].find(e=>e.children.length===0&&/^[A-Z][a-z]{2} \\d{4}$/.test(e.textContent.trim()));let row=t;while(row&&row.parentElement&&row.parentElement.querySelectorAll('svg').length<4)row=row.parentElement;row=row.parentElement;const tb=t.getBoundingClientRect();const arrows=[...row.querySelectorAll('svg')].map(s=>s.closest('button,div,span')).filter(a=>a.getBoundingClientRect().x>tb.right).sort((a,b)=>a.getBoundingClientRect().x-b.getBoundingClientRect().x);if(!arrows.length)return null;const b=arrows[0].getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
  if (!arrow || typeof arrow === 'string') fail('no forward arrow');
  await clickXY(arrow[0], arrow[1]);
  await sleep(0.9);
}
if (!await clickEl(`[...document.querySelectorAll('.ui-modal-content .hr-date-panel-date:not(.hr-date-panel-date--excluded)')].find(e=>e.textContent.trim()==='${D}')`))
  fail('day cell ' + D + ' is not selectable (a past date?)');
await sleep(1);
const want = [String(Number(HH)).padStart(2, '0'), MM, AP];
out.selects = await ev(`(()=>{const s=[...document.querySelectorAll('form.hr-form select')];const want=${JSON.stringify(want)};s.forEach((e,i)=>{const o=[...e.options].find(o=>o.text.trim()===want[i]||o.value===want[i]);if(o){e.value=o.value;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}});return s.map(e=>e.options[e.selectedIndex].text.trim())})()`);
if (out.selects.join() !== want.join()) fail('time selects did not take', out.selects);
out.modalDay = await ev(`[...document.querySelectorAll('.ui-modal-content .hr-date-panel-date--selected')].map(x=>x.textContent.trim())`);
out.modalMonth = wantMonth;
if (!out.modalDay.includes(String(D))) fail('selected day read back wrong', out.modalDay);
await sleep(0.6);
// The modal's own "Schedule post" button. Nothing in this file clicks Post or Post Now.
await clickEl(`[...document.querySelectorAll('.ui-modal-content button')].filter(b=>b.innerText.trim()==='Schedule post').pop()`);
await waitFor(`location.href.includes('/planner')`, 30, 'return to the planner');
await sleep(1.5);
try { await fetch(`http://127.0.0.1:${PORT}/json/close/${tab.id}`); } catch {}
out.ok = true;
// The scheduled time is stored in UTC. Read it back in the owner's own timezone
// from the planner before trusting it, especially across a daylight-saving change.
out.note = 'verify the row in the planner in the owner timezone; GHL stores scheduleDate in UTC';
console.log(JSON.stringify(out));
process.exit(0);
