// Renders guide/guide.html to PDF. Pass a JSON file of {headingId: pageNumber} as argv[2] to fill the contents page.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const DIR = __dirname;
const pagesFile = process.argv[2];
const out = process.argv[3] || path.join(DIR, 'body.pdf');
const pages = pagesFile && fs.existsSync(pagesFile) ? JSON.parse(fs.readFileSync(pagesFile, 'utf8')) : {};
(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await browser.newPage();
  await page.goto('file:///' + path.join(DIR, 'guide.html').replace(/\\/g, '/'), { waitUntil: 'networkidle0' });
  await page.evaluate((pages) => {
    const list = document.getElementById('toc-list');
    // Number sections as <chapter>.<n>, so cross-references like "section 3.4" match the headings.
    let chap = ''; let n = 0;
    document.querySelectorAll('h1.chapter, h2[id]').forEach((h) => {
      if (h.tagName === 'H1') { chap = h.querySelector('.chapter-no').textContent.replace(/^(Chapter|Appendix) /, ''); n = 0; return; }
      n += 1;
      h.insertAdjacentHTML('afterbegin', `<span class="secno">${chap}.${n}</span> `);
    });
    document.querySelectorAll('h1.chapter, h2[id]').forEach((h) => {
      const id = h.id;
      let title;
      if (h.tagName === 'H1') {
        const no = h.querySelector('.chapter-no').textContent.replace('Chapter ', '');
        title = `${no}. ${h.childNodes[h.childNodes.length - 1].textContent}`;
        if (/Appendix/.test(no)) title = `${no}: ${h.childNodes[h.childNodes.length - 1].textContent}`;
      } else {
        title = h.textContent;
      }
      const li = document.createElement('li');
      li.className = h.tagName === 'H1' ? 'l1' : 'l2';
      li.innerHTML = `<span></span><span class="dots"></span><span class="pg">${pages[id] || ''}</span>`;
      li.firstChild.textContent = title;
      list.appendChild(li);
      const mk = document.createElement('span');
      mk.className = 'mk';
      mk.textContent = ` QQ${id}QQ`;
      h.appendChild(mk);
    });
  }, pages);
  await page.pdf({
    path: out, format: 'A4', printBackground: true, displayHeaderFooter: true,
    margin: { top: '18mm', bottom: '20mm', left: '18mm', right: '18mm' },
    headerTemplate: '<div></div>',
    footerTemplate: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:7.5pt;color:#6b7385;width:100%;padding:0 18mm;display:flex;justify-content:space-between;">
      <span>SLPPCS User Guide</span><span>Page <span class="pageNumber"></span></span></div>`,
  });
  const cover = await browser.newPage();
  await cover.goto('file:///' + path.join(DIR, 'cover.html').replace(/\\/g, '/'), { waitUntil: 'networkidle0' });
  await cover.pdf({ path: path.join(DIR, 'cover.pdf'), format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  console.log('rendered', out);
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
