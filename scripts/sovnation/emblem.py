"""SovNation's emblem, v2: the real Earth turning (sampled from the World
map), MUN'int's laurels in bordeaux, a champagne-gold double ring with a
glint that runs around it, and a white star. 16 frames of 64px."""
import math, sys
from PIL import Image
R = sys.argv[1]; MAPSRC = sys.argv[2]
S = 64; FRAMES = 16
BOR=(176,18,62); BOR_HI=(232,58,104); BOR_LO=(110,10,38); BOR_DEEP=(60,5,22)
MAU=(139,63,217); MAU_HI=(181,123,255); MAU_LO=(90,31,158); MAU_DEEP=(48,15,92)
WHITE=(255,255,255); CREAM=(243,236,225); NIGHT=(11,6,20)
GOLD=(215,180,106); CHAMP=(241,220,166); GOLD_LO=(143,109,46)
BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5]
def dith(x,y,t): return t > (BAYER[(y&3)*4+(x&3)]+.5)/16
world = Image.open(MAPSRC).convert('L'); WW,WH = world.size; wp = world.load()
# The map's land is bright in blue/grey (generator: blue channel); sample a mask.
def land(lon, lat):
    u = (lon/(2*math.pi)) % 1.0; v = 0.5 - lat/math.pi
    x = int(u*WW) % WW; y = min(WH-1, max(0, int(v*WH)))
    return wp[x,y] > 128
cx=cy=(S-1)/2
GR=15.5  # globe radius
def put(px,x,y,c):
    if 0<=x<S and 0<=y<S: px[x,y]=c+(255,)
def frame(f):
    im=Image.new("RGBA",(S,S),(0,0,0,0)); px=im.load()
    rot=2*math.pi*f/FRAMES
    for y in range(S):
        for x in range(S):
            dx=x-cx; dy=y-cy; d=math.hypot(dx,dy)
            # outer double ring: gold 29.5-31, gap, bordeaux 27.6-28.4
            if 29.2<=d<=31.0:
                ang=math.atan2(dy,dx)
                lit = -math.cos(ang+math.pi*0.75)  # light from top-left
                c = CHAMP if lit>0.55 else GOLD if lit>-0.4 else GOLD_LO
                if d>30.3: c = GOLD_LO if lit<0.2 else GOLD
                put(px,x,y,c)
            elif 27.6<=d<=28.5:
                put(px,x,y,BOR_HI if dy<0 else BOR)
            elif d<=GR:
                nx=dx/GR; ny=dy/GR; nz=math.sqrt(max(0,1-nx*nx-ny*ny))
                lat=math.asin(-ny); lon=math.atan2(nx,nz)+rot
                light=max(0,(-nx*.55 - ny*.55 + nz*.65))
                if land(lon,lat):
                    c = CREAM if dith(x,y,light*1.25) else CHAMP if dith(x,y,.35+light) else GOLD
                else:
                    c = MAU if dith(x,y,light*1.15) else (MAU_LO if dith(x,y,.45+light) else MAU_DEEP)
                    gl=(lon%(math.pi/4)); gt=(lat%(math.pi/6))
                    if (gl<.07 or gt<.05): c = MAU_HI if light>.45 else MAU
                if d>GR-1.0: c = MAU_DEEP if not (dx<0 and dy<0) else c
                if (dx+6)**2+(dy+6.5)**2<=2.2: c=WHITE
                put(px,x,y,c)
            elif d<=GR+1.2:
                put(px,x,y, WHITE if (dx<-2 and dy<-2) else MAU_HI if dy<5 else MAU_LO)
    # laurels: stem arcs and paired leaves, bordeaux, lit from above
    def leaf(ax,ay,ang,L=4.2,W=1.7):
        ca,sa=math.cos(ang),math.sin(ang)
        for y in range(int(ay-6),int(ay+7)):
            for x in range(int(ax-6),int(ax+7)):
                u=(x-ax)*ca+(y-ay)*sa; v=-(x-ax)*sa+(y-ay)*ca
                q=(u/L)**2+(v/W)**2
                if q<=1:
                    c = BOR_HI if v<-0.3 else BOR if v<0.7 else BOR_LO
                    if q>0.7 and v>0: c=BOR_DEEP
                    if abs(v)<0.35 and u<L*0.6: c=BOR_LO  # midrib
                    put(px,x,y,c)
    RR=22.2
    for side in (-1,1):
        for a in range(0,400):
            th=math.radians(16+a*0.35)  # from bottom, up to ~156 deg
            x=int(round(cx+side*RR*math.sin(th))); y=int(round(cy+RR*math.cos(th)))
            put(px,x,y,GOLD_LO)
        for k in range(7):
            th=math.radians(30+k*19)
            tang=math.atan2(-math.sin(th), side*math.cos(th))
            for outer in (1,-1):
                rr=RR+outer*2.6
                ax=cx+side*rr*math.sin(th+math.radians(5)); ay=cy+rr*math.cos(th+math.radians(5))
                leaf(ax,ay,tang+side*outer*0.55, 3.3 - k*0.1, 1.45)
    # gold tie at the bottom, a small bow
    bx,by=int(cx),int(cy+RR)
    for (x,y,c) in [(-2,0,GOLD),(-1,0,CHAMP),(0,0,CHAMP),(1,0,GOLD),(2,0,GOLD_LO),(-1,1,GOLD),(0,1,GOLD),(1,1,GOLD_LO),(-2,2,GOLD_LO),(2,2,GOLD_LO)]:
        put(px,bx+x,by+y,c)
    # white star at the top, between the laurel tips
    sx,sy=int(round(cx)),int(round(cy-RR-1))
    for (x,y) in [(0,-2),(0,-1),(0,0),(0,1),(0,2),(-1,0),(-2,0),(1,0),(2,0)]: put(px,sx+x,sy+y,WHITE)
    for (x,y) in [(-1,-1),(1,-1),(-1,1),(1,1)]: put(px,sx+x,sy+y,CHAMP)
    # gold diamonds at the four points of the ring
    for ang in (0, math.pi/2, math.pi, 3*math.pi/2):
        dxp=int(round(cx+30.1*math.cos(ang))); dyp=int(round(cy+30.1*math.sin(ang)))
        for (x,y) in [(0,-2),(-1,-1),(0,-1),(1,-1),(-2,0),(-1,0),(0,0),(1,0),(2,0),(-1,1),(0,1),(1,1),(0,2)]:
            put(px,dxp+x,dyp+y, WHITE if (x,y)==(0,0) else CHAMP if y<=0 else GOLD)
    # the glint: a bright arc that runs around the gold ring
    ga = 2*math.pi*f/FRAMES - math.pi*0.75
    for y in range(S):
        for x in range(S):
            dx=x-cx; dy=y-cy; d=math.hypot(dx,dy)
            if 29.2<=d<=31.0:
                da=(math.atan2(dy,dx)-ga+math.pi)%(2*math.pi)-math.pi
                if abs(da)<0.13: put(px,x,y,WHITE)
                elif abs(da)<0.26: put(px,x,y,CHAMP)
    # crisp night outline around everything
    out=im.copy(); op=out.load()
    for y in range(S):
        for x in range(S):
            if px[x,y][3]==0:
                for ddx,ddy in ((1,0),(-1,0),(0,1),(0,-1)):
                    xx,yy=x+ddx,y+ddy
                    if 0<=xx<S and 0<=yy<S and px[xx,yy][3]:
                        op[x,y]=NIGHT+(255,); break
    return out
frames=[frame(f) for f in range(FRAMES)]
sheet=Image.new("RGBA",(S*FRAMES,S),(0,0,0,0))
for i,fr in enumerate(frames): sheet.paste(fr,(i*S,0))
sheet.save(f"{R}/images/SovEmblemSprite.png")
frames[0].save(f"{R}/images/SovEmblem.png")
prev=Image.new("RGBA",(S*4*4,S*4),(28,20,36,255))
for i in range(4): prev.paste(frames[i*4].resize((S*4,S*4),Image.NEAREST),(i*S*4,0),frames[i*4].resize((S*4,S*4),Image.NEAREST))
prev.save("/tmp/shots/emblem_preview.png")
from PIL import ImageDraw
def icon(rounded):
    bg=Image.new("RGBA",(72,72),(0,0,0,0)); d=ImageDraw.Draw(bg)
    if rounded: d.rounded_rectangle((0,0,71,71),radius=12,fill=NIGHT+(255,))
    else: d.rectangle((0,0,71,71),fill=NIGHT+(255,))
    bg.paste(frames[0],(4,4),frames[0]); return bg
icon(False).resize((504,504),Image.NEAREST).resize((512,512),Image.NEAREST).save(f"{R}/icons/icon512_maskable.png")
icon(True).resize((504,504),Image.NEAREST).resize((512,512),Image.NEAREST).save(f"{R}/icons/icon512_rounded.png")
icon(True).resize((288,288),Image.NEAREST).save(f"{R}/images/SN.png")
p=frames[0].load(); rs=[]
for y in range(S):
    x=0
    while x<S:
        c=p[x,y]
        if c[3]:
            x0=x
            while x<S and p[x,y]==c: x+=1
            rs.append(f'<rect x="{x0}" y="{y}" width="{x-x0}" height="1" fill="#{c[0]:02x}{c[1]:02x}{c[2]:02x}"/>')
        else: x+=1
open(f"{R}/images/Favicon.svg","w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {S} {S}" shape-rendering="crispEdges">'+"".join(rs)+"</svg>\n")
