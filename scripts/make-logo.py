# Builds the FormStar logo files in public/Images/brand/ (November 20, 2026). Needs fonttools, brotli and
# uharfbuzz; reads Inter from public/fonts. Usage: python3 make-logo.py <out folder> (expects ../inter.ttf next to it).
import math, io, json, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import uharfbuzz as hb

NAVY='#0b2447'; BLUE='#1d5bdb'; GOLD='#f2b21b'; WHITE='#ffffff'
OUT=sys.argv[1]

# ---- the icon, drawn on a 48 x 48 grid -------------------------------------------------------
def star(cx, cy, R, r, rot=-90):
    pts=[]
    for k in range(10):
        a=math.radians(rot+k*36); rr=R if k%2==0 else r
        pts.append((cx+rr*math.cos(a), cy+rr*math.sin(a)))
    return 'M'+' L'.join(f'{x:.2f} {y:.2f}' for x,y in pts)+'Z'
STAR=star(35.4, 36.0, 11.0, 4.9)
HULL=star(35.4, 36.0, 11.0, 11.0*math.cos(math.radians(36)))  # the pentagon through the points: the cut follows the star's outline
DOC='M12.5 4.5H25.5L37.5 16.5V38.5a5 5 0 0 1-5 5H12.5a5 5 0 0 1-5-5V9.5a5 5 0 0 1 5-5Z'
FOLD='M25.5 4.5V13a3.5 3.5 0 0 0 3.5 3.5h8.5'
LINES=[(13.6,17.5,28.4),(13.6,24,28.4),(13.6,30.5,20.2)]
def paint(fill=None, stroke=None):
    # plain colors become attributes; CSS variables (the site sprite) become one style attribute
    if (fill or '').startswith('var(') or (stroke or '').startswith('var('):
        parts=[]
        if fill: parts.append(f'fill:{fill}')
        if stroke: parts.append(f'stroke:{stroke}')
        return f' style="{";".join(parts)}"'
    a=''
    if fill: a+=f' fill="{fill}"'
    if stroke: a+=f' stroke="{stroke}"'
    return a
def icon(ink, lines, starc, mid='fs-logo-cut', bg=None, bgr=0):
    o=[]
    if bg: o.append(f'<rect width="48" height="48" rx="{bgr}" fill="{bg}"/>')
    o.append(f'<mask id="{mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48"><rect width="48" height="48" fill="#fff"/><path d="{STAR}" fill="#000" stroke="#000" stroke-width="6.6" stroke-linejoin="round"/><rect x="27" y="40" width="21" height="8" fill="#000"/></mask>')
    o.append(f'<g mask="url(#{mid})" fill="none" stroke-linecap="round" stroke-linejoin="round">')
    o.append(f'<path d="{DOC}"{paint(stroke=ink)} stroke-width="4.6"/><path d="{FOLD}"{paint(stroke=ink)} stroke-width="4.6"/>')
    o.append(''.join(f'<path d="M{x1} {y}H{x2}"{paint(stroke=lines)} stroke-width="4.2"/>' for x1,y,x2 in LINES))
    o.append('</g>')
    o.append(f'<path d="{STAR}"{paint(fill=starc, stroke=starc)} stroke-width="2.2" stroke-linejoin="round"/>')
    return ''.join(o)

# ---- the wordmark: Inter ExtraBold (800), the site's own font, as outlines -------------------
font=TTFont(OUT+'/../inter.ttf')
inst=instancer.instantiateVariableFont(font, {'wght':800})
buf=io.BytesIO(); inst.save(buf); data=buf.getvalue()
face=hb.Face(data); hbf=hb.Font(face); upem=face.upem
b=hb.Buffer(); b.add_str('FormStar'); b.guess_segment_properties(); hb.shape(hbf,b,{'kern':True,'liga':True})
gs=inst.getGlyphSet(); order=inst.getGlyphOrder()
track=-0.03*upem
x=0; paths=[]; bp=BoundsPen(gs)
for info,pos in zip(b.glyph_infos,b.glyph_positions):
    name=order[info.codepoint]
    pen=SVGPathPen(gs); tp=TransformPen(pen,(1,0,0,-1,x+pos.x_offset,0)); gs[name].draw(tp); paths.append(pen.getCommands())
    tb=TransformPen(bp,(1,0,0,-1,x+pos.x_offset,0)); gs[name].draw(tb)
    x+=pos.x_advance+track
xmin,ymin,xmax,ymax=bp.bounds   # y is flipped: ymin is the cap top (negative)
cap=inst['OS/2'].sCapHeight
WORD=' '.join(paths)
def lockup(ink, lines, starc, word, bg=None, mid='fs-logo-cut'):
    # icon 2.15 x cap height tall; the word's baseline sits at the icon's 78% line
    s=cap*2.15/48.0
    ih=48*s; gap=ih*0.30
    pad=ih*0.18 if bg else 0
    wx=-xmin+ih+gap
    W=ih+gap+(xmax-xmin)+2*pad; H=ih+2*pad
    base=ih*0.775
    g=[]
    if bg: g.append(f'<rect width="{W:.0f}" height="{H:.0f}" fill="{bg}"/>')
    g.append(f'<g transform="translate({pad:.1f} {pad:.1f})"><g transform="scale({s:.4f})">{icon(ink,lines,starc,mid)}</g>')
    g.append(f'<g transform="translate({wx:.1f} {base:.1f})" fill="{word}"><path d="{WORD}"/></g></g>')
    return W,H,''.join(g)
def svg(w,h,body,title='FormStar'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" width="{w/ (h/48):.0f}" height="48" role="img" aria-label="{title}"><title>{title}</title>{body}</svg>\n'
files={}
W,H,b1=lockup(NAVY,BLUE,GOLD,NAVY); files['formstar-logo.svg']=svg(W,H,b1)
W,H,b2=lockup(NAVY,NAVY,NAVY,NAVY); files['formstar-logo-navy.svg']=svg(W,H,b2)
W,H,b3=lockup(WHITE,WHITE,GOLD,WHITE); files['formstar-logo-white.svg']=svg(W,H,b3)
W,H,b4=lockup(WHITE,WHITE,WHITE,WHITE,bg=NAVY); files['formstar-logo-reversed.svg']=svg(W,H,b4)
ic=lambda body: f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" role="img" aria-label="FormStar"><title>FormStar</title>{body}</svg>\n'
files['formstar-icon.svg']=ic(icon(NAVY,BLUE,GOLD))
files['formstar-icon-navy.svg']=ic(icon(NAVY,NAVY,NAVY))
files['formstar-icon-white.svg']=ic(icon(WHITE,WHITE,WHITE))
# app icon and favicon: the mark in white on the brand blue, inset, with the gold star
app=f'<rect width="48" height="48" rx="11" fill="{BLUE}"/><g transform="translate(6.5 6.5) scale(0.73)">{icon(WHITE,WHITE,GOLD,"fs-app-cut")}</g>'
files['formstar-app-icon.svg']=ic(app)
files['favicon.svg']=ic(app)
for n,t in files.items(): open(f'{OUT}/{n}','w').write(t)
# the sprite symbol for the site: colors from CSS custom properties so the footer can reverse it
sym=('<symbol id="i-logo" viewBox="0 0 48 48">'
     + icon('var(--fs-logo-ink, #0b2447)','var(--fs-logo-lines, #1d5bdb)','var(--fs-logo-star, #f2b21b)')
     + '</symbol>')
open(f'{OUT}/symbol.txt','w').write(sym)
print('wrote', sorted(files), 'cap', cap, 'upem', upem, 'word width', round(xmax-xmin))
