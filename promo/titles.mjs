// Draws the film's text plates (one see-through 1080x1920 picture per caption) from promo/edit.json.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';

const edit = JSON.parse(readFileSync('promo/edit.json', 'utf8'));
mkdirSync('promo/work/titles', { recursive: true });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// *word* marks the words to pick out in colour
// ~words~ take up their room but stay unseen: the plate keeps its size when the punchline arrives
const mark = (s) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/~([^~]+)~/g, '<span style="opacity:0">$1</span>');
const css = `
  html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; }
  body { font-family: "Futura", "Helvetica Neue", sans-serif; font-stretch: condensed; color: #fff; }
  .cap { position: absolute; left: 44px; right: 44px; top: 150px; text-align: center; }
  .who { display: inline-block; font: 700 30px/1 "SF Mono", Menlo, monospace; letter-spacing: 0.14em; color: #0c0717; background: var(--k); padding: 10px 18px 9px; border-radius: 8px; margin-bottom: 18px; }
  .line { font-weight: 800; font-size: var(--size, 84px); line-height: 1.04; letter-spacing: 0.005em; text-transform: uppercase;
    background: rgba(12, 7, 23, 0.86); border: 3px solid var(--k); border-radius: 22px; padding: 26px 30px 24px; box-shadow: 0 14px 50px rgba(0, 0, 0, 0.55); }
  .line em { font-style: normal; color: var(--k); }
  .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; background: rgba(10, 5, 22, 0.80); }
  .end h1 { font-weight: 800; font-size: 190px; line-height: 0.92; margin: 0; color: #ffd23f; text-transform: uppercase; text-shadow: 0 8px 0 #b3186f, 0 0 60px rgba(255, 60, 170, 0.55); transform: skew(-6deg); }
  .end h2 { font: 700 40px/1 "SF Mono", Menlo, monospace; letter-spacing: 0.3em; margin: 26px 0 70px; color: #7fe7ff; }
  .end p { font-weight: 800; font-size: 64px; line-height: 1.16; margin: 0 60px; text-transform: uppercase; }
  .end p em { font-style: normal; color: #ff5fb7; }
  .end .url { margin-top: 80px; font: 700 50px/1 "SF Mono", Menlo, monospace; color: #0c0717; background: #ffd23f; padding: 24px 34px 22px; border-radius: 16px; }
  .end small { margin-top: 34px; font: 600 30px/1.3 "SF Mono", Menlo, monospace; color: #c9bfe6; letter-spacing: 0.06em; }
`;
const COL = { ai: '#ff5fb7', ci: '#7fe7ff', pm: '#ffd23f', reviewer: '#9dff8a', mum: '#ffb07a', handmade: '#c9a7ff', none: '#ffd23f' };
const WHO = { ai: 'YESBOT, YOUR AI', ci: 'THE REPORT BOT', pm: 'THE PRODUCT MANAGER', reviewer: 'THE LAST REAL DEVELOPER', mum: 'YOUR MUM', handmade: 'THE HANDMADE DEV' };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
let n = 0;
for (const t of edit.titles) {
  let body;
  if (t.end) body = `<div class="end"><h1>SHIP IT!</h1><h2>VIBE CODING PINBALL</h2><p>${t.lines.map(mark).join('<br>')}</p><div class="url">${esc(t.url)}</div><small>${esc(t.small || '')}</small></div>`;
  else body = `<div class="cap" style="--k:${COL[t.who || 'none']};--size:${t.size || 84}px;${t.top ? `top:${t.top}px` : ''}">${t.who && WHO[t.who] ? `<div class="who">${WHO[t.who]}</div><br>` : ''}<div class="line">${mark(t.text)}</div></div>`;
  await page.setContent(`<style>${css}</style>${body}`);
  await page.screenshot({ path: `promo/work/titles/${t.id}.png`, omitBackground: true });
  n++;
}
await browser.close();
console.log('titles', n);
