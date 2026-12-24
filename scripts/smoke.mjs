// Opens the built web app in a real (headless) Chrome with a pretend signed-in session and reports every error the page throws.
// Used by .github/workflows/smoke.yml. Prints what is on screen, then tries the Life tabs (Medicines, Mind map).
import puppeteer from 'puppeteer-core';

const URL_ = process.argv[2] || 'http://localhost:4173/';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 800, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGE ERROR: ${e.message}\n${(e.stack || '').split('\n').slice(0, 6).join('\n')}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text().slice(0, 400)}`); });
page.on('requestfailed', (r) => { if (/\.(js|css)(\?|$)/.test(r.url())) errors.push(`FAILED TO LOAD: ${r.url()}`); });

if (process.env.NATIVE) {
  // pretend to be inside the Android app: Capacitor decides "native" from this object; native calls simply never answer
  await page.evaluateOnNewDocument(() => { window.androidBridge = { postMessage() {} }; });
}
await page.evaluateOnNewDocument(() => {
  try {
    localStorage.setItem('life_app_user_session', JSON.stringify({ uid: 'smoke-user', email: 's@example.com', displayName: 'Smoke', photoURL: null, lastLoginAt: new Date().toISOString(), isActive: true }));
  } catch { /* ignore */ }
});
await page.goto(URL_, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 6000));
const show = async (label) => {
  const info = await page.evaluate(() => ({ rootLen: document.getElementById('root')?.innerHTML.length ?? -1, text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300) }));
  console.log(`--- ${label}: root html ${info.rootLen} chars\n${info.text}`);
  await page.screenshot({ path: `smoke-${label}.png` });
};
await show('start');

const clickText = async (text) => page.evaluate((t) => {
  const els = [...document.querySelectorAll('button, [role=button], a')];
  const el = els.find((e) => (e.textContent || '').trim().toLowerCase() === t.toLowerCase()) || els.find((e) => (e.textContent || '').trim().toLowerCase().includes(t.toLowerCase()));
  if (el) { el.click(); return true; }
  return false;
}, text);

for (const step of [['More'], ['Life'], ['Medicines'], ['Medicines'], ['Medicines', 'meds'], ['Report', 'report'], ['Mind map'], ['Mind map']]) {
  const [text, label] = step;
  const ok = await clickText(text);
  await new Promise((r) => setTimeout(r, 1500));
  console.log(`click "${text}": ${ok ? 'found' : 'not found'}`);
  if (label) await show(label);
}
await show('end');

console.log('\n=== ERRORS ===');
console.log(errors.length ? [...new Set(errors)].join('\n\n') : 'none');
await browser.close();
process.exit(errors.some((e) => e.startsWith('PAGE ERROR') || e.startsWith('FAILED')) ? 1 : 0);
