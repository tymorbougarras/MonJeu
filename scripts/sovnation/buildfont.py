import sys; import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from glyphs_text import G as TG
from glyphs_deco import D as DG

U=100
ACC = {  # name: (rows top->bottom)
 'acute': [".#","#."], 'grave': ["#.",".#"], 'circ': [".#.","#.#"],
 'diaer': ["#.#"], 'tilde': [".#.#","#.#."],
}
def compose(base, accent, caps_top, gap_rows=1):
    rows, desc = base
    return ('acc', rows, desc, ACC[accent])

def build(name, glyphs, cap_rows, ascent_rows, descent_rows, space_w, out, lower_to_upper=False, xtop_rows=None):
    upm = (ascent_rows+descent_rows)*U
    order=['.notdef','space']; cmap={32:'space'}; shapes={}; adv={}
    def add(ch, rows, desc, extra=None):
        gname = 'uni%04X'%ord(ch)
        if gname in shapes: return
        order.append(gname); cmap[ord(ch)]=gname
        w=len(rows[0])
        rects=[]
        n=len(rows)
        for i,r in enumerate(rows):
            y=(n-1-i)*U
            for xx,c in enumerate(r):
                if c=='#': rects.append((xx*U,y,U,U))
        for j,r in enumerate(desc):
            y=-(j+1)*U
            for xx,c in enumerate(r):
                if c=='#': rects.append((xx*U,y,U,U))
        if extra:
            for (xx,y) in extra: rects.append((xx*U,y*U,U,U))
        shapes[gname]=rects; adv[gname]=(w+1)*U
    for ch,(rows,desc) in glyphs.items(): add(ch,rows,desc)
    if lower_to_upper:
        for ch in list(glyphs):
            if ch.isalpha() and ch.isupper() and ch.lower()!=ch and ch.lower() not in glyphs:
                add(ch.lower(), *glyphs[ch])
    # accented
    def accented(ch, basech, acc, lower):
        if basech not in glyphs: return
        rows,desc = glyphs[basech]
        w=len(rows[0]); a=ACC[acc]; aw=len(a[0])
        off=(w-aw)//2
        n=len(rows)
        if lower and not lower_to_upper:
            top = (xtop_rows+1)  # rows above baseline where accent bottom sits
        else:
            top = n+1
        extra=[]
        for i,r in enumerate(a):
            y = top + (len(a)-1-i)
            for xx,c in enumerate(r):
                if c=='#': extra.append((off+xx,y))
        base_rows = rows
        if basech in ('i','j') and not lower_to_upper:
            base_rows = [r if k!=1 else '.'*len(r) for k,r in enumerate(rows)]
        add(ch, base_rows, desc, extra)
    table = {'À':('A','grave'),'Â':('A','circ'),'Ä':('A','diaer'),'Á':('A','acute'),'Ã':('A','tilde'),
      'È':('E','grave'),'É':('E','acute'),'Ê':('E','circ'),'Ë':('E','diaer'),
      'Î':('I','circ'),'Ï':('I','diaer'),'Í':('I','acute'),'Ì':('I','grave'),
      'Ô':('O','circ'),'Ö':('O','diaer'),'Ó':('O','acute'),'Ò':('O','grave'),'Õ':('O','tilde'),
      'Ù':('U','grave'),'Û':('U','circ'),'Ü':('U','diaer'),'Ú':('U','acute'),'Ñ':('N','tilde'),'Ÿ':('Y','diaer')}
    for ch,(b,a) in table.items():
        if lower_to_upper:
            accented(ch,b,a,False); accented(ch.lower(),b,a,False)
        else:
            accented(ch,b,a,False); accented(ch.lower(),b.lower(),a,True)
    # cedilla
    for C,lower in (('C',False),('c',True)):
        src = 'C' if lower_to_upper else C
        if src in glyphs:
            rows,desc=glyphs[src]; w=len(rows[0]); mid=w//2
            ced = [(mid,-1),(mid-1,-2)] if descent_rows>=2 else [(mid,-1),(mid-1,-1)]
            add('Ç' if C=='C' else 'ç', rows, desc, ced)
            if lower_to_upper and C=='C': add('ç', rows, desc, ced)
    # Œ œ
    if not lower_to_upper:
        add('Œ',[".####","#.#..","#.#..","#.###","#.#..","#.#..","#.#..",".####"],[])
        add('œ',["....."]*3+[".#.#.","#.#.#","#.###","#.#..",".#.##"],[])
    else:
        add('Œ',[".#####","##.#..","##.#..","##.###","##.#..","##.#..","##.#..","##.#..","##.#..",".#####"],[])
        add('œ',*glyphs.get('Œ',([".#####","##.#..","##.#..","##.###","##.#..","##.#..","##.#..","##.#..","##.#..",".#####"],[])))
    # NBSP and narrow NBSP
    for cp in (0xA0,0x202F,0x2009):
        cmap[cp]='space'
    fb=FontBuilder(upm, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    glyf={}
    for gname in order:
        pen=TTGlyphPen(None)
        for (x,y,w,h) in shapes.get(gname,[]):
            pen.moveTo((x,y)); pen.lineTo((x,y+h)); pen.lineTo((x+w,y+h)); pen.lineTo((x+w,y)); pen.closePath()
        glyf[gname]=pen.glyph()
    adv['.notdef']=space_w*U; adv['space']=space_w*U
    fb.setupGlyf(glyf)
    metrics={g:(adv[g], glyf[g].xMin if hasattr(glyf[g],'xMin') and glyf[g].numberOfContours else 0) for g in order}
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=ascent_rows*U, descent=-descent_rows*U)
    fb.setupNameTable({'familyName':name,'styleName':'Regular','copyright':'SovNation, drawn for the game. SIL Open Font License 1.1.','version':'Version 1.000'})
    fb.setupOS2(sTypoAscender=ascent_rows*U, sTypoDescender=-descent_rows*U, sTypoLineGap=0, usWinAscent=ascent_rows*U, usWinDescent=descent_rows*U, sxHeight=(xtop_rows or cap_rows)*U, sCapHeight=cap_rows*U, fsType=0)
    fb.setupPost()
    fb.font.flavor='woff2'; fb.font.save(out+'.woff2')
    print(name, len(order),'glyphs', upm)

build('SovText', TG, 8, 11, 3, 4, os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../src/client/fonts/sovnation/SovText'), xtop_rows=5)
build('SovDeco', DG, 10, 13, 1, 4, os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../src/client/fonts/sovnation/SovDeco'), lower_to_upper=True)
