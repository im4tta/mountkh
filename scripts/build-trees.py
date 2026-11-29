"""Build src/data/cambodianTrees.json from the.BUR tree data.

Sources (fetched once, not at runtime):
  - Cambodian Tree Gallery (180 species, from the 2004 Cambodia Tree Seed Project list)
      https://thebur.site/tool-box/tree-gallery/   -> extracted to species.json
  - 21 Cambodian Endangered Trees (detailed tree models)
      https://thebur.site/tool-box/cambodian-tree-species/  -> sp21.json, catalogue.js
Only factual traits are kept (size, crown form, leaf habit, colours, flowering months,
elevation, provinces). No photos, no code.

usage: python3 scripts/build-trees.py <dir with species.json, sp21.json, catalogue.js>
"""
import difflib, json, re, sys
from pathlib import Path

src = Path(sys.argv[1])
gallery = json.loads((src / 'species.json').read_text())
detailed = json.loads((src / 'sp21.json').read_text())
cat_txt = (src / 'catalogue.js').read_text()
catalogue, _ = json.JSONDecoder().raw_decode(cat_txt[cat_txt.index('(') + 1:])
provinces = {c['id']: c.get('provinces') or [] for c in catalogue}

MONTHS = {m: i + 1 for i, m in enumerate('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split())}

def det(x, label):
    for d in x['details']:
        for i in d['items']:
            if i['label'] == label:
                return i['value']
    return None

def num(v):
    if v is None: return None
    m = re.search(r'\d+(?:\.\d+)?', str(v).replace(',', ''))
    return float(m.group()) if m else None

def months(text):
    if not text: return []
    if 'All year' in text: return list(range(1, 13))
    out = []
    for a, b in re.findall(r'([A-Z][a-z]{2})\s*[–-]\s*([A-Z][a-z]{2})', text):
        if a in MONTHS and b in MONTHS:
            i = MONTHS[a]
            while True:
                out.append(i)
                if i == MONTHS[b]: break
                i = i % 12 + 1
    if not out:
        out = [MONTHS[m] for m in re.findall(r'[A-Z][a-z]{2}', text) if m in MONTHS]
    return sorted(set(out))

def elev(text):
    if not text: return None
    n = [float(v.replace(',', '')) for v in re.findall(r'\d[\d,]*', str(text))]
    return [n[0], n[1]] if len(n) >= 2 else ([0, n[0]] if n else None)

FLOWER = [('red', '#d8342c'), ('orange', '#ee8a2a'), ('purple', '#9a6ac4'), ('violet', '#9a6ac4'), ('mauve', '#b07ac0'),
          ('pinkish white', '#f4c9d6'), ('pink', '#ef8fb4'), ('golden', '#f2b51c'), ('yellow', '#efc53a'),
          ('cream', '#f1ead0'), ('white', '#f6f3ea')]
def flower(text):
    if not text: return None
    t = text.lower()
    if 'inconspicuous' in t or t.startswith('green') or t == 'none': return None
    for k, v in FLOWER:
        if k in t: return v
    return None

def habit_code(text):
    t = (text or '').lower()
    if 'semi' in t: return 'S'
    if 'deciduous' in t: return 'D'
    return 'E'

LEAF = {
    'E': ['#1f3d1b', '#30562a', '#5d8743'],
    'S': ['#29491f', '#3e6732', '#719a4e'],
    'D': ['#2f5124', '#4a743b', '#89ab5c'],
}

def from_gallery(x):
    name = x['name']
    h = x['height'] or num(det(x, 'Max height (m)'))
    br = (x.get('branching') or '')
    note = (x.get('formNote') or '').lower()
    form = x.get('form') or ''
    if not h or 'N/A' in br or 'herb' in (x.get('habit') or '').lower():
        return None
    hab = habit_code(x.get('habit'))
    sp = dict(arch='de', bole=0.3, w=0.75, shape='round', tiers=False, droop=0.1, leaders=3)
    if br.startswith('Low (shrub') or h <= 6:
        sp.update(arch='shrub', w=1.0, bole=0.05)
    elif 'Unbranched (palm)' in br:
        sp.update(arch='palm', w=0.4, bole=0.85)
    elif 'bamboo' in br.lower():
        sp.update(arch='bamboo', w=0.55, bole=0.2)
    elif 'Dracaena' in br:
        sp.update(arch='shrub', w=0.5, bole=0.4)
    else:
        sp['bole'] = {'Low': 0.15, 'Medium': 0.3, 'High': 0.5}.get(br, 0.3)
        if form == 'Vertical':
            sp.update(arch='ex', w=0.38, shape='ovoid')
        elif form == 'Horizontal':
            sp.update(arch='de', w=1.05, shape='umbrella', leaders=4)
        elif form == 'Weeping':
            sp.update(arch='de', w=0.8, shape='round', droop=0.65)
        if any(k in note for k in ('conical', 'pyramidal')):
            sp.update(arch='ex', shape='conical', w=min(sp['w'], 0.5))
        if any(k in note for k in ('tier', 'whorl', 'pagoda', 'horizontal branches')):
            sp.update(arch='ex', tiers=True, w=max(sp['w'], 0.55))
        if 'umbrella' in note or 'flat' in note:
            sp.update(shape='umbrella', w=max(sp['w'], 0.95))
        if any(k in note for k in ('spreading', 'wide', 'broad')):
            sp['w'] = max(sp['w'], 0.9)
        if 'narrow' in note or 'columnar' in note:
            sp.update(w=0.32, shape='ovoid' if sp['arch'] == 'ex' else sp['shape'])
        if any(k in note for k in ('drooping', 'pendulous', 'weeping', 'hanging')):
            sp['droop'] = max(sp['droop'], 0.55)
        if 'emergent' in note:
            sp.update(bole=0.55)
        ct = num(det(x, 'Clear trunk height (m)'))
        if ct and ct < h:
            sp['bole'] = round(min(0.7, max(sp['bole'], ct / h * 0.8)), 2)
    dens = det(x, 'Canopy density (est.)') or 'Medium'
    return dict(
        id=re.sub(r'[^a-z]+', '-', name.lower()).strip('-'),
        sci=name, km=x.get('khmer') or '', en=x.get('english') or '',
        hab=hab, h=min(h, 55), **sp,
        dens={'Low': 0.55, 'Medium': 0.8, 'High': 1.0}.get(dens, 0.8),
        leaf=LEAF[hab], bark='#5a4a3c',
        fl=months(x.get('flowering')), fc=flower(x.get('flowerColour')),
        elev=elev(det(x, 'Elevation (m)')), prov=None, native=(x.get('status') or '').startswith('Native'),
        coast=('tidal' in (x.get('canal') or '').lower() or x.get('family') == 'Rhizophoraceae'),
    )

def from_detailed(o, base):
    t = o['model']['tree']; c = t.get('crown') or {}
    arch = {'excurrent': 'ex', 'decurrent': 'de', 'shrub': 'shrub'}.get(t.get('arch'), 'de')
    shape = c.get('shape') or ('round' if arch != 'ex' else 'ovoid')
    if shape in ('ovate',): shape = 'ovoid'
    habit = habit_code(t.get('habit'))
    sp = dict(
        id=o['id'], sci=o['binomial'], km=o.get('khmer') or (base or {}).get('km', ''),
        en=(base or {}).get('en', '') or o.get('cambodian', ''),
        hab=habit if habit != 'E' or not base else base['hab'],
        h=t['height'][2], arch=arch, bole=t.get('clearBole') or (t.get('fork') or 0.3),
        w=c.get('width') or t.get('width') or 0.7, shape=shape, tiers=bool(c.get('tiers')),
        droop=c.get('droop') or 0.1, leaders=t.get('leaders') or 3,
        dens=t.get('density') or 0.85, leaf=t['leaf']['colors'], bark=(t.get('bark') or {}).get('base', '#5a4a3c'),
        needle=t['leaf'].get('type') == 'needle', buttress=bool(t.get('buttress')),
        fl=(o['model'].get('calendar') or {}).get('flowering') or (base or {}).get('fl', []),
        fc=(base or {}).get('fc'), elev=(base or {}).get('elev'),
        prov=provinces.get(o['id']) or None, native=True, typical=t['height'][1], coast=(base or {}).get('coast', False),
    )
    if arch == 'ex' and t.get('fork') and not t.get('clearBole'):
        sp['bole'] = t['fork']
    return sp

out = {}
for x in gallery:
    s = from_gallery(x)
    if s: out[s['sci']] = s
gnames = list(out.keys())
for o in detailed:
    m = difflib.get_close_matches(o['binomial'], gnames, n=1, cutoff=0.85)
    base = out.pop(m[0]) if m else None
    s = from_detailed(o, base)
    out[s['sci']] = s

species = sorted(out.values(), key=lambda s: s['sci'])
for s in species:
    for k in [k for k, v in s.items() if v in (None, False, [], '')]:
        del s[k]
dest = Path(__file__).resolve().parent.parent / 'src' / 'data' / 'cambodianTrees.json'
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps({
    'source': 'the.BUR (thebur.site) by Siborey Sean, after the Cambodia Tree Seed Project (2004)',
    'species': species,
}, ensure_ascii=False, separators=(',', ':')))
from collections import Counter
print(len(species), 'species ->', dest, dest.stat().st_size, 'bytes')
print(Counter(s['arch'] for s in species), Counter(s['hab'] for s in species))
print(sum(1 for s in species if s.get('fc')), 'with visible flowers;', sum(1 for s in species if s.get('elev')), 'with elevation')
