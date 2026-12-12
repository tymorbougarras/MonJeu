from PIL import Image
import math
OUT='/home/claude/monjeu/src/client/styles/sovnation/px/'
INK=(11,6,20); GOLD=(215,180,106); CHAMP=(241,220,166); BORD=(232,58,104); WHITE=(255,255,255); MAUVE=(181,123,255)
def depth(x,y,S,R):
    # mirror to top-left
    mx=min(x,S-1-x); my=min(y,S-1-y)
    if mx<R and my<R:
        cx,cy=R,R; px,py=mx+.5,my+.5
        return R-math.hypot(px-cx,py-cy)
    return min(mx,my)
def side(x,y,S):
    mx=min(x,S-1-x); my=min(y,S-1-y)
    if my<=mx: return 'top' if y<S/2 else 'bottom'
    return 'left' if x<S/2 else 'right'
def make(name, C, R, layers, scale=2):
    S=2*C+1
    im=Image.new('RGBA',(S,S),(0,0,0,0))
    for y in range(S):
        for x in range(S):
            d=depth(x,y,S,R)
            if d<0: continue
            L=int(math.floor(d))
            col=layers(L, side(x,y,S), x, y, S)
            if col: im.putpixel((x,y),col)
    im=im.resize((S*scale,S*scale),Image.NEAREST)
    im.save(OUT+name+'.png')
def a(c,al): return c+(int(al*255),)
# Buttons: halo, ink outline | box: light top/left, dark bottom/right, thick base.
def btn(neon):
    def f(L,s,x,y,S):
        if L==0: return a(WHITE,neon)
        if L==1: return a(INK,1)
        if L==2: return a(WHITE,.55) if s in('top','left') else a((0,0,0),.45)
        if L==3 and s=='bottom': return a((0,0,0),.3)
        if L==3 and s=='top': return a(WHITE,.18)
    return f
make('btn',6,4,btn(.28)); make('btn-hover',6,4,btn(1.0))
def pressed(L,s,x,y,S):
    if L==0: return a(WHITE,.6)
    if L==1: return a(INK,1)
    if L==2: return a((0,0,0),.5) if s in('top','left') else a(WHITE,.25)
make('btn-pressed',6,4,pressed)
# Inputs: sunken.
def inp(L,s,x,y,S):
    if L==0: return a(WHITE,.16)
    if L==1: return a(INK,1)
    if L==2: return a((0,0,0),.55) if s in('top','left') else a(WHITE,.22)
    if L==3 and s=='top': return a((0,0,0),.25)
make('input',6,3,inp)
def inpf(L,s,x,y,S):
    if L==0: return a(MAUVE,.9)
    return inp(L,s,x,y,S)
make('input-focus',6,3,inpf)
# Panels: MUN'int double frame in champagne, pixel-rounded, gold corner diamonds.
def panel(L,s,x,y,S):
    if L==0: return a(WHITE,.12)
    if L==1: return a(CHAMP,1)
    if L==2: return a(INK,.9)
    if L==3: return a(GOLD,.0)
    if L==4: return a(BORD,.95)
    if L==5: return a(WHITE,.06) if s in ('top','left') else None
make_panel_C=12
def panel_with_diamond(L,s,x,y,S):
    c=panel(L,s,x,y,S)
    mx=min(x,S-1-x); my=min(y,S-1-y)
    # diamond centred at (8,8) in each corner
    if abs(mx-8)+abs(my-8)<=2 and L>=5:
        return a(CHAMP,1) if abs(mx-8)+abs(my-8)<=1 else a(GOLD,1)
    return c
make('panel',12,6,panel_with_diamond)
# Small cards (HUD, list items): single champagne line.
def card(L,s,x,y,S):
    if L==0: return a(WHITE,.1)
    if L==1: return a(INK,1)
    if L==2: return a(GOLD,.85)
    if L==3: return a(WHITE,.12) if s in('top','left') else a((0,0,0),.3)
make('card',6,4,card)
def cardsel(L,s,x,y,S):
    if L==0: return a(WHITE,.95)
    if L==1: return a(INK,1)
    if L==2: return a(CHAMP,1)
    if L==3: return a(WHITE,.25) if s in('top','left') else a((0,0,0),.3)
make('card-selected',6,4,cardsel)
print('ok')
