"""Two helpers for the guide build.
  python finish.py pages body.pdf pages.json   -> find which page each heading marker is on
  python finish.py merge cover.pdf body.pdf out.pdf
"""
import json
import re
import sys
from pypdf import PdfReader, PdfWriter

cmd = sys.argv[1]
if cmd == 'pages':
    reader = PdfReader(sys.argv[2])
    found = {}
    for i, page in enumerate(reader.pages):
        text = (page.extract_text() or '').replace('\n', '').replace(' ', '')
        for m in re.finditer(r'QQ([a-z0-9-]+)QQ', text):
            found.setdefault(m.group(1), i + 1)
    json.dump(found, open(sys.argv[3], 'w'))
    print(len(found), 'headings located,', len(reader.pages), 'pages')
elif cmd == 'merge':
    w = PdfWriter()
    for f in sys.argv[2:4]:
        for p in PdfReader(f).pages:
            w.add_page(p)
    w.add_metadata({'/Title': 'SLPPCS User Guide', '/Subject': 'User guide for the Student Learning Progress and Parent Communication System',
                    '/Author': 'SLPPCS project', '/Keywords': 'SLPPCS, user guide, school, parents, teachers'})
    # Bookmarks for chapters.
    pages = json.load(open(sys.argv[5])) if len(sys.argv) > 5 else {}
    titles = json.load(open(sys.argv[6])) if len(sys.argv) > 6 else {}
    w.add_outline_item('Cover', 0)
    w.add_outline_item('Contents', 1)
    for hid, pg in sorted(pages.items(), key=lambda kv: kv[1]):
        if hid in titles:
            w.add_outline_item(titles[hid], pg)  # +1 for cover, -1 for 0-index
    with open(sys.argv[4], 'wb') as fh:
        w.write(fh)
    print('wrote', sys.argv[4])
