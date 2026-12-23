# User guide source

`guide.html` is the text of `userguide.pdf` (project root), `cover.html` is the cover and `img/` holds the screenshots. Edit the HTML, then rebuild the PDF.

The build tools are not project dependencies. They need `puppeteer-core` (any recent version, run with Microsoft Edge) and Python with `pypdf`.

```
npm install --no-save puppeteer-core        # in a scratch folder, not in the project
node build-guide.js "" pass1.pdf                      # first pass: find the page of each heading
python finish.py pages pass1.pdf pages.json
node build-guide.js pages.json body.pdf               # second pass: contents page with page numbers
python finish.py pages body.pdf pages2.json           # should match pages.json
python finish.py merge cover.pdf body.pdf ../../userguide.pdf pages2.json titles.json
```

`titles.json` maps chapter ids to bookmark titles (`{"c1": "Chapter 1: About SLPPCS", ...}`); leave it out to skip chapter bookmarks.

`shots.js` retakes the screenshots against a running app on http://localhost:3000 loaded with the bulk test data (`npm run db:reset:bulk`). Its API error check looks for port 4300; change it if your API runs elsewhere.
