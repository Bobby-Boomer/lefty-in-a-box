// Upload local files into the GoHighLevel Social Planner's Media Storage.
//
// usage: node ghl-social-upload.mjs <locationId> <file1> [file2 ...]
//
// env:
//   GHL_DOMAIN  the agency domain you sign in to   (default app.gohighlevel.com)
//   CDP_PORT    the debug port of the signed-in Chrome   (default 9222)
//
// Needs a Chrome already running with remote debugging on CDP_PORT, already
// signed in to GoHighLevel. It opens its own tab and closes it on success; on
// any failure it LEAVES THE TAB OPEN so you can see what the page looked like.
//
// It prints one JSON line: { ok, uploaded, missing, tab }.
//
// WHY THIS EXISTS RATHER THAN A CLICK ON "UPLOAD": GHL's own Upload menu opens
// the operating system's file picker, which the browser-control protocol cannot
// drive at all. The file has to be fed to the input directly.
//
// FOUR TRAPS. Each one failed SILENTLY — no error, no modal, just nothing — so
// none of them are redundant and none of them should be "simplified" away.
//
//  1. The composer's editor loads with class `ql-disabled` and the entire
//     toolbar inert UNTIL A SOCIAL ACCOUNT IS SELECTED. So selecting an account
//     is step one, not a detail. Symptom if you skip it: you click the video
//     icon and absolutely nothing happens. (This one cost half an hour.)
//     The account picked here is only ever used to wake the editor up. This
//     script does not compose or send anything.
//  2. Do NOT find the toolbar by climbing ancestors until you count enough
//     icons. That climb overshoots the editor, lands on the page, and picks up
//     the support Feedback widget — whose file input SWALLOWS THE FILE. The
//     upload attaches to a help ticket and your post stays empty. Scope to
//     `.social-planner-editor`, which holds exactly the editor's own icons.
//  3. The media grid renders a page at a time, so a name missing from the list
//     does not mean the upload failed. Wait and re-read before concluding.
//  4. `el.click()` is ignored by this app. Every click here is a real mouse
//     event dispatched at the element's measured position.
//
// Filenames are load-bearing: the scheduler finds media by searching the
// library for the filename, so keep them distinctive and keep them stable.

const [LOC, ...FILES] = process.argv.slice(2);
if (!LOC || !FILES.length) {
  console.error('usage: node ghl-social-upload.mjs <locationId> <files...>');
  process.exit(2);
}
const DOMAIN = process.env.GHL_DOMAIN || 'app.gohighlevel.com';
const PORT = process.env.CDP_PORT || '9222';
const basenames = FILES.map(f => f.split('/').pop());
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
// 'hidden', and GHL then ignores outside clicks, so popovers never close.
// Focus emulation makes the page behave as visible without stealing the
// owner's foreground tab.
await send('Emulation.setFocusEmulationEnabled', { enabled: true });

const sleep = s => new Promise(r => setTimeout(r, s * 1000));
const ev = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return 'ERR ' + (r.exceptionDetails.exception?.description || '').slice(0, 200);
  return r?.result?.value;
};
const LEAF = t => `[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.getClientRects().length>0&&e.textContent.trim()===${JSON.stringify(t)})`;
const fail = (step, extra) => { console.log(JSON.stringify({ ok: false, step, extra, tab: tab.id })); process.exit(1); };
async function clickXY(x, y) {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
async function clickEl(expr) {
  const r = await ev(`(()=>{const e=${expr};if(!e)return null;e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height]})()`);
  if (!r || typeof r === 'string') return false;
  await clickXY(r[0] + r[2] / 2, r[1] + r[3] / 2);
  return true;
}

// ---- 1. wait for the composer ----
for (let i = 0; i < 90; i++) { if (await ev(`${LEAF('Select a social account')}.length>0`)) break; await sleep(1); }
if (!await ev(`${LEAF('Select a social account')}.length>0`)) fail('composer never loaded');
await sleep(2);

// ---- 2. select ONE account, purely to enable the editor (TRAP 1) ----
await clickEl(`${LEAF('Select a social account')}.pop()`);
await sleep(3);
const first = await ev(`(()=>{const e=document.querySelector('.social-select-popover .hr-checkbox');if(!e)return null;let x=e;for(let i=0;i<7&&!x.innerText.trim();i++)x=x.parentElement;return x.innerText.trim().split('\\n')[0]})()`);
if (!first) fail('no connected accounts in the picker — connect one in GHL first (it is an OAuth grant, the owner has to do it)');
if (!await clickEl(`${LEAF(first)}.pop()`)) fail('could not select ' + first);
await sleep(2);
for (let i = 0; i < 5; i++) {
  await clickXY(800, 30); await sleep(1);
  if (!await ev(`(()=>{const p=document.querySelector('.social-select-popover');return !!p&&p.getClientRects().length>0})()`)) break;
}
for (let i = 0; i < 20; i++) { if (!await ev(`document.querySelector('.ql-container').classList.contains('ql-disabled')`)) break; await sleep(1); }
if (await ev(`document.querySelector('.ql-container').classList.contains('ql-disabled')`)) fail('editor still disabled after selecting ' + first);

// ---- 3. open Media Storage (TRAP 2: scope to the editor's own icons) ----
const ICONS = `[...document.querySelector('.social-planner-editor').querySelectorAll('svg')].map(s=>s.closest('div,button'))`;
let opened = false;
for (const idx of [5, 4, 3, 6, 2]) {
  if (!await clickEl(`${ICONS}[${idx}]`)) continue;
  await sleep(4);
  if (await ev(`${LEAF('Media Storage')}.length>0`) || await ev(`!!document.querySelector('#file-upload-input')`)) {
    opened = true; console.error('media modal opened via icon ' + idx); break;
  }
  for (const type of ['rawKeyDown', 'keyUp'])
    await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(1);
}
if (!opened) fail('media modal would not open from any toolbar icon', await ev(`${ICONS}.map((d,i)=>i+':'+(d.querySelector('path')?.getAttribute('d')||'').slice(0,24))`));
await sleep(2);

// ---- 4. feed the files straight into the input (the file picker is undriveable) ----
await send('DOM.enable');
const doc = await send('DOM.getDocument', { depth: -1, pierce: true });
const q = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#file-upload-input' });
if (!q?.nodeId) fail('no #file-upload-input in the modal', await ev(`[...document.querySelectorAll('input[type=file]')].map(i=>({id:i.id,multiple:i.multiple}))`));
const setRes = await send('DOM.setFileInputFiles', { files: FILES, nodeId: q.nodeId });
if (setRes?.code) fail('setFileInputFiles', setRes);

// ---- 5. wait for every basename to appear in the library (TRAP 3) ----
let present = [];
for (let i = 0; i < 300; i++) {
  present = await ev(`[...document.querySelectorAll('span.file-name')].map(e=>e.textContent.trim())`) || [];
  if (Array.isArray(present) && basenames.every(b => present.includes(b))) break;
  await sleep(2);
}
const missing = Array.isArray(present) ? basenames.filter(b => !present.includes(b)) : basenames;
console.log(JSON.stringify({ ok: missing.length === 0, uploaded: basenames.length - missing.length, missing, tab: tab.id }, null, 1));
if (missing.length) process.exit(1);
try { await fetch(`http://127.0.0.1:${PORT}/json/close/${tab.id}`); } catch {}
process.exit(0);
