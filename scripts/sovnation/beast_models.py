"""The animals of SovNation's map, each drawn once by hand (beast_kit.py), and
the coats they come in. Where they live is src/client/render/gl/places/Fauna.ts.

A coat gives each letter of the drawing its colour; "h": None takes the horns
away (hinds, ewes), a mane of the coat's own colour makes a lioness.
"""

from beast_kit import Beast, Drawn

INK = (44, 36, 46)
HORN = (226, 210, 178)
ANTLER = (170, 128, 88)
MILK = (235, 222, 195)
ROSE = (226, 160, 150)

BEASTS: dict[str, tuple[object, list[dict]]] = {}


def beast(name, model, *coats):
    BEASTS[name] = (model, list(coats))


def coat(a, b=None, d=INK, s=INK, f=None, h=HORN, w=MILK, p=ROSE, g=(112, 150, 70), leg=None):
    return {"a": a, "b": b or a, "d": d, "s": s, "f": f or a, "h": h, "e": INK, "w": w, "p": p, "g": g}


# ----------------------------------------------------------- kept by people

beast(
    "cow",
    Beast(
        """
.abbaaabb.
aabbbaaabb
aabbaaaabb
.aaaaabbw.
.
.
""",
        """
..........h.h
.........aaaa
.........aaae
..........aff
.
.
.
""",
        """
.........aa
..........aa
..........aaa
..........aae
...........ff
""",
        legs=(1, 3, 6, 8),
        tall=2,
        tail=(((-1, 4, "a"), (-1, 3, "d")), ((-1, 4, "a"), (-2, 3, "d"))),
    ),
    coat((231, 218, 193), (70, 56, 60), f=ROSE, h=HORN),
    coat((176, 104, 62), (231, 215, 185), f=(240, 222, 204)),
    coat((158, 100, 62), (138, 84, 52), f=(226, 200, 176)),
)
beast(
    "ox",
    Beast(
        """
.......aa.
.aaaaaaaaa
aaaaaaaaaa
aaaaaaaaaa
.aaaaaaab.
.
.
""",
        """
.........h..h
.........hhh.
.........aaaa
.........aaae
..........aff
.........b...
.
.
""",
        """
.........aa.
..........aah
..........aah
..........aae
...........ff
""",
        legs=(1, 3, 6, 8),
        tall=2,
        tail=(((-1, 4, "a"), (-1, 3, "d")), ((-1, 4, "a"), (-2, 3, "d"))),
    ),
    coat((226, 214, 196), (196, 180, 166), f=(120, 104, 104)),
    coat((166, 98, 58), (140, 82, 50), f=(96, 62, 50)),
    coat((92, 66, 60), (74, 54, 54), f=(60, 46, 50)),
)
beast(
    "buffalo",
    Beast(
        """
.aaaaaaaa.
aaaaaaaaaa
aaaaaaaaaa
.aaaaaaaa.
.
.
""",
        """
.......h......
.......hh..hh.
........hhhh..
.........aaaa.
.........aaae.
..........aff.
.
.
""",
        """
........h..
........hh.
.........hha
..........hha
..........aae
...........ff
""",
        legs=(1, 3, 6, 8),
        tall=2,
        tail=(((-1, 4, "a"), (-1, 3, "d")), ((-1, 4, "a"), (-2, 3, "d"))),
    ),
    coat((98, 88, 96), f=(128, 112, 112), h=(196, 184, 168)),
    coat((82, 72, 82), f=(112, 98, 102), h=(196, 184, 168)),
)
beast(
    "yak",
    Beast(
        """
......aaa..
.aaaaaaaaa.
aaaaaaaaaaa
aaaaaaaaaaa
aaaaaaaaaaa
a.a.a.a.a.a
.
""",
        """
...........h.h
...........hh.
..........aaaa
..........aaae
...........aff
.
.
""",
        """
..........aah
..........aaah
...........aae
............ff
""",
        legs=(2, 4, 7, 9),
        trim=(5,),
        tall=1,
        tail=(((-1, 4, "w"), (-1, 3, "w"), (-1, 2, "w")), ((-1, 4, "w"), (-2, 3, "w"), (-2, 2, "w"))),
        young=((3, 4, 5), 2, 0),
    ),
    coat((78, 62, 66), f=(196, 184, 178), w=(110, 92, 92)),
    coat((222, 206, 178), f=(196, 172, 160)),
    coat((132, 88, 62), f=(206, 184, 164), w=(168, 124, 92)),
)
HORSE_TAIL = (
    ((-1, 5, "d"), (-2, 4, "d"), (-2, 3, "d"), (-2, 2, "d")),
    ((-1, 5, "d"), (-2, 5, "d"), (-3, 4, "d"), (-3, 3, "d")),
)
beast(
    "horse",
    Beast(
        """
.aaaaaaaa.
aaaaaaaaaa
aaaaaaaaa.
aa.....aa.
.
.
.
""",
        """
..........a..
.........daa.
........daaae
........daaaff
........daa..
.
.
.
.
.
""",
        """
.........da.
.........daa
..........daa
..........daae
...........aff
""",
        legs=(0, 2, 7, 9),
        trim=(3, 5),
        tall=3,
        tail=HORSE_TAIL,
        young=((3, 4, 5), 1, 0),
    ),
    coat((168, 98, 58), d=(60, 42, 46), f=(120, 74, 54)),
    coat((112, 70, 54), d=(48, 36, 42), f=(82, 56, 50)),
    coat((224, 209, 183), d=(196, 186, 180), f=(196, 176, 168)),
    coat((222, 176, 106), d=(233, 215, 175), f=(206, 160, 104)),
)
beast(
    "donkey",
    Beast(
        """
.aaaaaaa.
aaaaaaaaa
aaaaaaaa.
.wwwwww..
.
.
""",
        """
.........a.a
.........aa.
........daae
........daaww
........da...
.
.
.
.
""",
        """
........da
........daaa
.........aaa
..........aae
...........ww
""",
        legs=(1, 2, 6, 7),
        tall=2,
        tail=(((-1, 4, "a"), (-1, 3, "d")), ((-1, 4, "a"), (-2, 3, "d"))),
    ),
    coat((156, 146, 148), d=(84, 74, 82), w=(222, 207, 183)),
    coat((126, 102, 90), d=(70, 56, 60), w=(232, 220, 204)),
)
beast(
    "ewe",
    Beast(
        """
..aaaaa..
.aaaaaaa.
aaaaaaaaa
.aaaaaaa.
.
.
""",
        """
.......aa...
.......dfff.
........fff.
........ff..
.
.
""",
        """
........a..
........dff
.........ff
.........ff
""",
        legs=(2, 3, 6, 7),
        tall=2,
        leg="d",
        tail=(((-1, 3, "a"),), ((-1, 4, "a"),)),
        young=((3, 4, 5), 1, 0),
    ),
    coat((235, 222, 193), d=(70, 58, 64), f=(74, 62, 68)),
    coat((233, 218, 186), d=(214, 190, 168), f=(226, 204, 182)),
    coat((214, 194, 168), d=(96, 74, 68), f=(120, 88, 74)),
)
beast(
    "goat",
    Beast(
        """
.aaaaaa.
aaaabbaa
.aaabba.
.
.
.
""",
        """
......hh..
.......haa
.......aaae
.......aaff
.........w.
.
.
.
""",
        """
.......ha.
........aa
........haa
.........ae
.........wff
""",
        legs=(0, 2, 5, 7),
        tall=3,
        tail=(((-1, 5, "a"),), ((-1, 6, "a"),)),
        young=((3, 4), 0, 1),
    ),
    coat((229, 215, 186), (190, 150, 116), f=(212, 180, 156), h=(132, 112, 100)),
    coat((94, 68, 60), (222, 200, 174), f=(120, 88, 74), h=(168, 146, 126)),
    coat((186, 126, 78), (232, 212, 184), f=(150, 100, 70), h=(120, 100, 92)),
)
beast(
    "pig",
    Beast(
        """
.aaaaaaa.
aabbaaaaa
aabbaaaaa
.aaaaaaa.
.
""",
        """
........a..
........aae
........aaap
........aaap
.
.
""",
        """
........a..
........aae
........aaap
.........aap
""",
        legs=(1, 2, 6, 7),
        tall=1,
        hoof="a",
        tail=(((-1, 3, "p"),), ((-1, 4, "p"),)),
    ),
    coat((240, 180, 170), p=(222, 132, 132)),
    coat((240, 184, 174), (92, 70, 76), p=(222, 132, 132)),
)
beast(
    "llama",
    Beast(
        """
.aaaaaa..
aaaaaaaaa
aaaaaaaaa
.aaaaaaa.
.
.
""",
        """
.......a.a.
.......aaa.
.......aaeff
.......aaff
.......aa..
.......aaa.
.
.
.
.
.
""",
        """
.......aa.
........aaa
.........aa
.........aae
..........ff
""",
        legs=(1, 2, 6, 7),
        tall=2,
        tail=(((-1, 5, "a"), (-1, 4, "a")), ((-1, 5, "a"), (-2, 5, "a"))),
        young=((3, 4, 5), 1, 0),
    ),
    coat((231, 215, 181), f=(222, 196, 168)),
    coat((178, 118, 76), f=(110, 80, 70)),
    coat((208, 160, 108), f=(240, 226, 204)),
)
CAMEL_TAIL = (((-1, 6, "a"), (-1, 5, "d")), ((-1, 6, "a"), (-2, 5, "d")))
CAMEL_UP = """
............aa.
...........aaae
...........aaff
...........aa..
..........aa...
.........aaa...
.........aa....
.
.
.
.
"""
CAMEL_DOWN = """
.........aa
..........aa
..........aaa
...........aa
...........aae
............ff
"""
beast(
    "camel",
    Beast(
        """
....aa....
...aaaa...
.aaaaaaaa.
aaaaaaaaaa
.aaaaaaaa.
.
.
.
.
""",
        CAMEL_UP,
        CAMEL_DOWN,
        legs=(1, 2, 7, 8),
        trim=(2, 8),
        tall=4,
        hoof="a",
        tail=CAMEL_TAIL,
        young=((3, 4, 5), 0, 1),
    ),
    coat((222, 178, 112), f=(196, 148, 96), d=(140, 96, 66)),
    coat((200, 146, 88), f=(168, 118, 78), d=(120, 82, 60)),
    coat((240, 218, 176), f=(214, 180, 138), d=(176, 134, 96)),
)
beast(
    "bactrian",
    Beast(
        """
...d...d..
..aad.aad.
.aaaaaaaaa
aaaaaaaaaa
.aaaaaaaa.
.
.
.
""",
        """
............aa.
...........aaae
...........daff
..........dda..
..........da...
.........dd....
.
.
.
.
""",
        CAMEL_DOWN,
        legs=(1, 2, 7, 8),
        trim=(1, 9),
        tall=3,
        hoof="a",
        tail=(((-1, 5, "a"), (-1, 4, "d")), ((-1, 5, "a"), (-2, 4, "d"))),
        young=((3, 4, 5), 0, 1),
    ),
    coat((172, 112, 68), f=(196, 148, 104), d=(112, 72, 54)),
    coat((206, 158, 104), f=(222, 186, 138), d=(142, 96, 66)),
)

# ---------------------------------------------------------- woods and meadows

beast(
    "deer",
    Beast(
        """
.aaaaaaa.
aaaaaaaaa
waaaaaaa.
.
.
.
.
""",
        """
........h.h.h
........hhhh.
.........hh..
.........aaa.
........aaaeff
........aaa..
........aa...
.
.
.
.
.
""",
        """
........aa.
.........aa
.........aha
..........hhh
..........aae
...........aff
""",
        legs=(1, 2, 6, 7),
        trim=(5,),
        tall=4,
        tail=(((-1, 5, "w"),), ((-1, 6, "w"),)),
        young=((3, 4, 5), 0, 1),
    ),
    coat((186, 112, 64), f=(140, 88, 62), h=ANTLER, w=(235, 217, 183)),
    coat((198, 128, 76), f=(156, 100, 70), h=None, w=(235, 217, 183)),
    coat((176, 108, 66), f=(140, 88, 62), h=None, w=(235, 217, 183)),
)
beast(
    "gazelle",
    Beast(
        """
.aaaaaa.
aaaaaaaa
wdddddd.
.wwwww..
.
.
.
""",
        """
........h..
........hh.
........aa.
.......aaae
.......wadff
.......w...
.
.
.
.
.
""",
        """
.......aa.
........aa
........ah
.........aa
.........wae
..........ff
""",
        legs=(1, 2, 5, 6),
        tall=3,
        tail=(((-1, 5, "d"),), ((-1, 6, "d"),)),
        young=((3, 4), 0, 0),
    ),
    coat((220, 164, 96), d=(96, 64, 54), h=(70, 56, 58), w=(237, 222, 192)),
    coat((206, 146, 86), d=(88, 60, 54), h=(70, 56, 58), w=(237, 222, 192)),
)
beast(
    "oryx",
    Beast(
        """
.aaaaaaaa.
aaaaaaaaaa
aaaaaaaaa.
.ddddddd..
.
.
.
""",
        """
.......h....
.......hh...
........hh..
.........haa.
........aadae
........aaadf
........aa...
.
.
.
.
.
""",
        """
........aa.
.......hhaa
.........hda
..........aae
...........df
""",
        legs=(1, 2, 7, 8),
        tall=3,
        leg="d",
        tail=(((-1, 5, "a"), (-1, 4, "d")), ((-1, 5, "a"), (-2, 4, "d"))),
        young=((3, 4, 5), 0, 1),
    ),
    coat((235, 220, 190), d=(96, 72, 66), h=(66, 54, 58), f=(110, 82, 74)),
    coat((206, 190, 176), d=(62, 50, 56), h=(56, 46, 52), f=(82, 66, 66)),
)
beast(
    "ibex",
    Beast(
        """
.aaaaaaa.
aaaaaaaaa
aaaaaaaa.
.wwwww...
.
.
.
""",
        """
.....hhh...
....h..hh..
....h...haa
........aaae
........aaff
.........d..
.
.
.
.
""",
        """
.....hhh.
....h..aa
.......haa
........haa
.........aae
.........dff
""",
        legs=(1, 2, 6, 7),
        tall=3,
        tail=(((-1, 5, "d"),), ((-1, 6, "d"),)),
        young=((3, 4, 5), 0, 1),
    ),
    coat((168, 122, 86), d=(92, 66, 58), h=(120, 98, 88), f=(136, 96, 74), w=(232, 214, 190)),
    coat((186, 142, 104), d=(108, 80, 66), h=(136, 112, 98), f=(150, 110, 84), w=(238, 222, 200)),
)
beast(
    "reindeer",
    Beast(
        """
.aaaaaaa.
aaaaaaaww
waaaaaaw.
.aaaaaa..
.
.
.
""",
        """
.......h...h.
.......hh.hh.
........hhh..
.........aaa.
........waaeff
........www..
........ww...
.
.
.
.
""",
        """
........ww.
........www
........hhaa
.......hh.aae
...........ff
""",
        legs=(1, 2, 6, 7),
        trim=(5,),
        tall=3,
        tail=(((-1, 5, "w"),), ((-1, 6, "w"),)),
        young=((3, 4, 5), 1, 0),
    ),
    coat((142, 116, 104), f=(104, 84, 82), h=(206, 178, 146), w=(227, 211, 183)),
    coat((168, 142, 126), f=(120, 98, 92), h=(206, 178, 146), w=(231, 217, 190)),
    coat((226, 216, 204), f=(170, 148, 138), h=(196, 166, 136), w=(237, 226, 202)),
)
beast(
    "moose",
    Beast(
        """
.......aaa.
.aaaaaaaaaa
aaaaaaaaaaa
aaaaaaaaaaa
.aaaaaaaaa.
.
.
.
.
""",
        """
.........h.h.hhh
.........hhhhhh.
..........hhhh..
...........aaa..
..........aaaeaa
..........aaaaff
...........a..ff
...........d....
.
.
.
.
""",
        """
..........aaa
...........aah
...........ahhh
............hhe
............aaa
.............ff
""",
        legs=(1, 2, 8, 9),
        trim=(3, 5, 6),
        tall=4,
        tail=(((-1, 6, "a"),), ((-1, 7, "a"),)),
        young=((3, 4, 5, 6), 0, 1),
    ),
    coat((106, 72, 58), f=(156, 122, 100), h=(214, 184, 142), d=(78, 56, 52), w=(180, 150, 130)),
    coat((124, 84, 64), f=(166, 130, 106), h=None, d=(88, 62, 54)),
)
beast(
    "bison",
    Beast(
        """
......ddd..
....adddddd
.aaaadddddd
aaaaadddddd
aaaaaaddddd
.aaaaa.ddd.
.
.
""",
        """
..........h...
..........hddd
..........ddde
..........dddd
...........ddd
...........dd.
.
.
.
""",
        """
..........h..
..........hdd
..........dddd
..........ddde
...........ddd
............d
""",
        legs=(1, 3, 7, 9),
        trim=(3,),
        tall=2,
        tail=(((-1, 4, "a"), (-1, 3, "d")), ((-1, 4, "a"), (-2, 3, "d"))),
        young=((3, 4, 7), 1, 0),
    ),
    coat((150, 98, 64), d=(82, 56, 52), h=(222, 208, 184)),
    coat((164, 112, 74), d=(94, 64, 56), h=(222, 208, 184)),
)
beast(
    "boar",
    Beast(
        """
.....ddd..
.aadddaad.
aaaaaaaaaa
aaaaaaaaa.
.aabaabb..
.
.
""",
        """
.........d...
.........da..
.........aae..
.........aaaaf
..........aapp
...........ww.
.
.
""",
        """
.........aa.
.........aaa
.........aaae
..........aaff
...........wff
""",
        legs=(1, 3, 6, 8),
        trim=(3,),
        tall=2,
        tail=(((-1, 4, "d"),), ((-1, 5, "d"),)),
        young=((3, 4, 5, 7), 2, 0),
    ),
    coat((128, 98, 82), (150, 120, 98), d=(58, 46, 52), f=(168, 136, 122), p=(190, 140, 132)),
    coat((146, 116, 94), (166, 136, 110), d=(72, 56, 58), f=(176, 144, 128), p=(196, 146, 136)),
)
BEAR_BODY = """
.aaaaaaaaa.
aaaaaaaaaaa
aaaaaaaaaaa
aaaaaaaaaaa
.aaaaaaaa..
.
.
"""
beast(
    "bear",
    Beast(
        BEAR_BODY,
        """
..........a.a
..........aaaa
..........aaae
..........aaaff
...........aaf
.
.
.
""",
        """
..........aa.
..........aaa
..........aaaa
...........aae
...........aff
""",
        legs=(0, 3, 7, 9),
        trim=(4,),
        tall=2,
        thick=2,
        hoof="a",
        poses={
            # Two bears are at it standing up.
            "push": [
                """
.......a.a.
.......aaaa
......aaaaeff
......aaaaaf.
.....aaaaaaaa
....aaaaaaa.aa
....aaaaaa....
....aaaaaa....
...aaaaaa.....
...aa.aaa.....
...aa..aa.....
""",
                """
........a.a..
........aaaa.
.......aaaaef
.......aaaaaf.
.....aaaaaaaaa
....aaaaaaa.aa
....aaaaaa....
....aaaaaa....
...aaaaaa.....
...aa.aaa.....
..aa...aa.....
""",
            ]
        },
        young=((3, 4, 5, 6), 1, 0),
    ),
    coat((132, 84, 58), f=(196, 156, 120)),
    coat((74, 58, 62), f=(176, 136, 108)),
    coat((158, 108, 70), f=(206, 168, 130)),
)
beast(
    "icebear",
    Beast(
        """
..aaaaaaaa..
.aaaaaaaaaa.
aaaaaaaaaaaa
aaaaaaaaaaa.
.aaaaaaaaa..
.
.
""",
        """
...........aa..
..........aaaa.
..........aaaef
..........aaaad
...........aa..
.
.
.
""",
        """
..........aa.
..........aaa
...........aaa
...........aaef
............aad
""",
        legs=(0, 3, 7, 9),
        trim=(4,),
        tall=2,
        thick=2,
        hoof="a",
        young=((3, 4, 5, 6), 1, 0),
    ),
    coat((235, 224, 197), f=(226, 214, 198)),
    coat((231, 215, 180), f=(222, 206, 186)),
)
beast(
    "panda",
    Beast(
        """
.aaaaaadd.
aaaaaaaddd
aaaaaaaddd
aaaaaaaddd
.aaaaaadd.
.
.
""",
        """
.........d.d
.........aaaa
.........aade
.........aaaaf
..........aaa
.
.
.
""",
        """
.........d..
.........aaa
.........aada
.........aaaf
""",
        legs=(0, 2, 6, 8),
        tall=2,
        thick=2,
        leg="d",
        poses={
            # Sat down to its bamboo.
            "graze": [
                """
...d..d...
...aaaa...
...adad.g.
...aaaa.g.
..ddaaddg.
.dddaadddd
.daaaaaag.
.aaaaaaa..
.dddaaddd.
.dd...ddd.
""",
                """
...d..d...
...aaaa.g.
...adadg..
...aaaag..
..ddaadd..
.dddaaddd.
.daaaaaag.
.aaaaaaa..
.dddaaddd.
.dd...ddd.
""",
            ]
        },
        young=((3, 4, 5), 1, 0),
    ),
    coat((235, 222, 195), d=(58, 48, 56), f=(80, 64, 68)),
)
FOX_TAIL = (
    ((-1, 3, "a"), (-2, 3, "a"), (-3, 2, "a"), (-4, 2, "w"), (-2, 2, "a"), (-3, 3, "a")),
    ((-1, 3, "a"), (-2, 4, "a"), (-3, 4, "a"), (-4, 5, "w"), (-2, 3, "a"), (-3, 5, "a")),
)
beast(
    "fox",
    Beast(
        """
aaaaaaa
aaaaaaa
.awwww.
.
.
""",
        """
.......a.a
.......aaa
.......aaeaf
.......www..
.
.
.
""",
        """
.......aa
........aa
........aae
.........waf
""",
        legs=(0, 1, 5, 6),
        trim=(4, 5),
        tall=2,
        leg="d",
        tail=FOX_TAIL,
        low="""
.......a.a.
.......aaaa
.......aaeaf
........www.
.
""",
        young=((2, 3), 0, 0),
    ),
    coat((222, 112, 48), d=(84, 56, 56), f=INK),
    coat((208, 100, 50), d=(84, 56, 56), f=INK),
)
beast(
    "fennec",
    Beast(
        """
aaaaaa
aaaaaa
.wwww.
.
.
""",
        """
.....a..a.
.....aa.aa
......aaa.
......aaeaf
......www..
.
.
.
""",
        """
......a.a
......aaa
.......aae
........waf
""",
        legs=(0, 1, 4, 5),
        trim=(4,),
        tall=2,
        tail=(
            ((-1, 3, "a"), (-2, 3, "a"), (-3, 2, "d"), (-2, 2, "a")),
            ((-1, 3, "a"), (-2, 4, "a"), (-3, 5, "d"), (-2, 3, "a")),
        ),
        young=((2,), 0, 0),
    ),
    coat((240, 212, 158), d=(176, 134, 92), f=INK),
    coat((232, 200, 142), d=(168, 126, 86), f=INK),
)
beast(
    "whitefox",
    Beast(
        """
aaaaaaa
aaaaaaa
.aaaaa.
.
.
""",
        """
.......a.a
.......aaa
.......aaeaf
.......aaa..
.
.
.
""",
        """
.......aa
........aa
........aae
.........aaf
""",
        legs=(0, 1, 5, 6),
        trim=(4, 5),
        tall=2,
        hoof="a",
        tail=FOX_TAIL,
        young=((2, 3), 0, 0),
    ),
    coat((235, 226, 203), f=INK),
    coat((212, 209, 198), f=INK),
)
beast(
    "wolf",
    Beast(
        """
.ddddddd.
aaaaaaaaa
aaaaaaaa.
.wwwwww..
.
.
.
""",
        """
.........d.d
.........aaa
........aaaeaf
........aaaww.
........aa....
.
.
.
.
""",
        """
........aa.
........aaa
.........aaa
..........aae
...........waf
""",
        legs=(0, 1, 6, 7),
        trim=(3, 4, 5),
        tall=3,
        hoof="a",
        tail=(
            ((-1, 5, "a"), (-2, 4, "a"), (-2, 3, "a"), (-3, 3, "d")),
            ((-1, 5, "a"), (-2, 5, "a"), (-3, 4, "a"), (-4, 4, "d")),
        ),
        young=((2, 3, 4), 1, 1),
    ),
    coat((168, 160, 160), d=(104, 96, 104), f=INK, w=(232, 226, 218)),
    coat((142, 126, 118), d=(88, 76, 80), f=INK, w=(222, 210, 196)),
)
beast(
    "hare",
    Drawn(
        {
            "stand": [
                """
....a.a
....a.a
....aaa
.aa.aae
aaaaaaa
waaaaa.
.aa.aa.
""",
                """
....a..
....aaa
....aaa
.aa.aae
aaaaaaa
waaaaa.
.aa.aa.
""",
            ],
            "walk": [
                """
....aa.
.aa.aaa
aaaaaae
waaaaa.
.aa.aa.
""",
                """
...aa...
.aa.aaa.
aaaaaaae
waaaaa..
a.a..a..
""",
                """
....aa.
.aa.aaa
aaaaaae
waaaaa.
.aa.aa.
""",
                """
....aa.
.aa.aaa
aaaaaae
waaaaa.
aa..aa.
""",
            ],
            "run": [
                """
...aa....
.aaa.aaa.
waaaaaaae
aaaaaaa..
a......a.
""",
                """
....aa..
.aaa.aaa
waaaaaae
.aaaaa..
a....a..
""",
                """
....aa.
.aaaaaa
waaaaae
.aaaa..
..aaa..
""",
                """
...aa...
.aaa.aaa
waaaaaae
aaaaaa..
.a....a.
""",
            ],
            "graze": [
                """
....aa.
.aaa.aa
aaaaaae
waaaaa.
.aa.aa.
""",
                """
....a..
.aaaaaa
aaaaaae
waaaaag
.aa.aa.
""",
            ],
            "push": [
                """
...a.a.
...aaa.
...aae.
..aaaaa
.waaa..
.aaaa..
..aa...
.aaa...
""",
                """
...a.a.
...aaa.
...aae.
..aaa..
.waaaaa
.aaaa..
..aa...
.aaa...
""",
            ],
            "lie": [
                """
.aa.aa.
aaaaaae
waaaaaa
""",
                """
.......
.aaaaa.
waaaaaa
""",
            ],
            "dead": [
                """
.aaa...
waaaaaa
..a.a..
""",
            ],
        },
        leaps=(2, 1, 0, 2),
    ),
    coat((180, 140, 104), w=(235, 220, 192)),
    coat((156, 122, 98), w=(235, 220, 192)),
)

# -------------------------------------------------------------- the far lands

ZEBRA_TAIL = (((-1, 5, "s"), (-1, 4, "s"), (-1, 3, "s")), ((-1, 5, "s"), (-2, 4, "s"), (-2, 3, "s")))
beast(
    "zebra",
    Beast(
        """
.asasasas.
asasasasas
asasasasa.
.a.a.a.a..
.
.
.
""",
        """
.........s.a
........ssas.
........sasae
........saasss
........ass..
.
.
.
.
.
""",
        """
........ssa.
.........sas
..........sas
..........sase
...........ass
""",
        legs=(1, 2, 7, 8),
        trim=(3, 4),
        tall=3,
        tail=ZEBRA_TAIL,
        young=((3, 4), 1, 0),
    ),
    coat((237, 224, 197), s=(58, 48, 56), d=(58, 48, 56)),
)
beast(
    "giraffe",
    Beast(
        """
......sa.
.aasasaa.
aasaasaaa
asaasaaa.
.
.
.
.
.
""",
        """
...........h.
..........daa.
..........daaeff
.........dsaa...
.........das....
.........dsa....
........daa.....
........dsa.....
........das.....
........daa.....
.
.
.
.
.
.
.
""",
        """
........da...
.........das..
..........dsa.
...........daa
............das
.............aae
..............ff
""",
        legs=(1, 2, 6, 7),
        trim=(3, 4, 5),
        tall=5,
        hoof="d",
        tail=(((-1, 6, "a"), (-1, 5, "d"), (-1, 4, "d")), ((-1, 6, "a"), (-2, 5, "d"), (-2, 4, "d"))),
        low="""
............h..
...........daa.
..........dsaaeff
.........dsaa....
........dsa......
........das......
........daa......
.
.
.
.
.
.
""",
        young=((3, 4), 0, 2),
        sway=False,
        leaps=(1, 0, 0, 0),
    ),
    coat((244, 204, 124), s=(180, 104, 58), d=(136, 84, 58), h=(110, 76, 62), f=(222, 184, 128)),
    coat((236, 192, 112), s=(160, 88, 52), d=(124, 76, 54), h=(110, 76, 62), f=(214, 174, 120)),
)
beast(
    "elephant",
    Beast(
        """
...aaaaaa....
.aaaaaaaaaaa.
aaaaaaaaaaaaa
aaaaaaaaaaaaa
aaaaaaaaaaaa.
aaaaaaaaaaaa.
.aaaaaaaaaa..
.
.
.
""",
        """
.............aa..
.........bbbaaaa.
.........bbbbaaea
.........bbbbaaaa
..........bbbwwaa
..........bb...wa
................a
................a
................aa
.
""",
        """
.............aa..
.........bbbaaaa.
.........bbbbaaea
.........bbbbaaaa
..........bbbwwaa
..........bb...wa
...............aa
...............a.
..............aa.
..............g..
""",
        legs=(1, 4, 8, 10),
        trim=(4, 6),
        tall=3,
        thick=2,
        hoof="a",
        tail=(((-1, 7, "a"), (-1, 6, "a"), (-1, 5, "d")), ((-1, 7, "a"), (-2, 6, "a"), (-2, 5, "d"))),
        low="""
..................a
.............aa..aa
.........bbbaaaa.a.
.........bbbbaaeaa.
.........bbbbaaaa..
..........bbbwwww..
..........bb.......
.
.
.
.
""",
        young=((3, 4, 5, 6, 7), 2, 1),
        leaps=(0, 0, 0, 0),
    ),
    coat((150, 144, 152), (126, 118, 130), d=(84, 76, 88), w=(237, 222, 188)),
    coat((166, 152, 148), (140, 124, 126), d=(92, 78, 84), w=(237, 222, 188)),
)
beast(
    "rhino",
    Beast(
        """
..aaaaaaaaa..
.aaaaaaaaaaa.
aaaaaaaaaaaaa
aaaaaaaaaaaaa
aaaaaaaaaaaa.
.aaaaaaaaaa..
.
.
""",
        """
............a....
............aaa.h
............aaaeh
............aaaahh
.............aaaf.
.
.
.
""",
        """
............aa..
............aaa.
............aaaeh
.............aaahh
..............aaf
""",
        legs=(1, 4, 8, 10),
        trim=(3, 4, 5, 6, 7),
        tall=2,
        thick=2,
        hoof="a",
        tail=(((-1, 5, "a"), (-1, 4, "d")), ((-1, 5, "a"), (-2, 4, "d"))),
        young=((3, 4, 5, 6), 2, 0),
        leaps=(1, 0, 0, 0),
    ),
    coat((156, 148, 150), h=(236, 224, 200), f=(134, 124, 130)),
)
beast(
    "hippo",
    Beast(
        """
..aaaaaaaaa..
.aaaaaaaaaaa.
aaaaaaaaaaaaa
aaaaaaaaaaaaa
.aaabbbbaaaa.
.
""",
        """
............a.a..
............aaaa.
............aaaeaa
............aaaaff
.............bbbff
.
.
""",
        """
............aaa..
............aaaeaa
............aaaaff
.............bbbff
""",
        legs=(1, 4, 8, 10),
        trim=(3, 4, 5, 6, 7),
        tall=1,
        thick=2,
        hoof="a",
        tail=(((-1, 4, "a"),), ((-1, 5, "a"),)),
        poses={
            "push": [
                """
..................
..............aaa.
..............aaaff
..aaaaaaaaa.a.aaa.w
.aaaaaaaaaaaaeaa...
aaaaaaaaaaaaaaap...
aaaaaaaaaaaaaaapp..
.aaabbbbaaaaabbbffw
.aa.aa..aa.aa..bff.
""",
                """
..aaaaaaaaa.a.a....
.aaaaaaaaaaaaaaa..
aaaaaaaaaaaaaaaeaa
aaaaaaaaaaaaaaaaff
.aaabbbbaaaaabbbff
.aa.aa..aa.aa.....
""",
            ]
        },
        young=((3, 4, 5, 6), 1, 0),
        leaps=(0, 0, 0, 0),
    ),
    coat((144, 118, 130), (206, 160, 156), f=(176, 138, 146)),
)
LION_TAIL = (
    ((-1, 5, "a"), (-2, 4, "a"), (-2, 3, "a"), (-3, 2, "d")),
    ((-1, 5, "a"), (-2, 5, "a"), (-3, 6, "a"), (-4, 6, "d")),
)
beast(
    "lion",
    Beast(
        """
.aaaaaaa..
aaaaaaaaa.
aaaaaaaaa.
.aaaaaaa..
.
.
""",
        """
.........sss.
........sssaa
........sssaae
........sssaaff
........ssssa.
.........ss...
.
.
""",
        """
.........ss.
........sssaa
........sssaae
........ssssaff
.........sss..
""",
        legs=(1, 2, 7, 8),
        trim=(3, 4, 5, 6),
        tall=2,
        hoof="a",
        tail=LION_TAIL,
        young=((3, 4, 5), 1, 0),
    ),
    coat((222, 170, 96), s=(140, 84, 52), d=(110, 72, 54), f=(240, 214, 170)),
    coat((226, 178, 108), s=(226, 178, 108), d=(110, 72, 54), f=(244, 222, 182)),
    coat((216, 166, 98), s=(216, 166, 98), d=(110, 72, 54), f=(244, 222, 182)),
)
CAT_UP = """
..........a.a
..........aaaa
.........aaaae
.........aaaaff
...........ww.
.
.
"""
CAT_DOWN = """
.........aa..
.........aaaa
..........aaae
...........wff
"""
CAT_TAIL = (
    ((-1, 4, "a"), (-2, 3, "a"), (-2, 2, "s"), (-3, 1, "s")),
    ((-1, 4, "a"), (-2, 5, "a"), (-2, 6, "s"), (-3, 7, "s")),
)
beast(
    "tiger",
    Beast(
        """
.asaasasa.
aasasasasa
aasaasaasa
.wwwwwwww.
.
.
""",
        CAT_UP,
        CAT_DOWN,
        legs=(0, 2, 7, 8),
        trim=(3, 4, 5, 6),
        tall=2,
        hoof="a",
        tail=CAT_TAIL,
        young=((3, 4), 1, 0),
    ),
    coat((232, 142, 60), s=(66, 48, 52), f=(235, 215, 181)),
)
beast(
    "leopard",
    Beast(
        """
.asaasaas.
aaasaasaaa
asaasaasaa
.wawawaww.
.
.
""",
        CAT_UP,
        CAT_DOWN,
        legs=(0, 2, 7, 8),
        trim=(3, 4, 5, 6),
        tall=2,
        hoof="a",
        tail=CAT_TAIL,
        young=((3, 4), 1, 0),
    ),
    coat((234, 178, 90), s=(96, 62, 52), f=(235, 213, 175)),
)
beast(
    "irbis",
    Beast(
        """
.asaasaas.
aaasaasaaa
asaasaasaa
.wawawaww.
.
.
""",
        CAT_UP,
        CAT_DOWN,
        legs=(0, 2, 7, 8),
        trim=(3, 4, 5, 6),
        tall=2,
        hoof="a",
        tail=CAT_TAIL,
        young=((3, 4), 1, 0),
    ),
    coat((226, 224, 226), s=(112, 106, 118), f=(233, 222, 202)),
)
beast(
    "capybara",
    Beast(
        """
..aaaaaa..
.aaaaaaaa.
aaaaaaaaaa
aaaaaaaaaa
.bbbbbbbb.
.
""",
        """
..........a...
.........aaaa.
.........aaeaf
.........aaaaf
..........bbb.
.
.
""",
        """
.........aa...
.........aaaa.
.........aaeaf
..........aaaf
""",
        legs=(1, 2, 7, 8),
        tall=1,
        hoof="d",
        young=((3, 4, 5), 2, 0),
    ),
    coat((168, 112, 72), (140, 92, 66), f=(98, 68, 60)),
    coat((182, 126, 82), (152, 102, 72), f=(108, 76, 64)),
)
beast(
    "monkey",
    Drawn(
        {
            "stand": [
                """
......aaa.
.....aabba
.....abeb.
.a...aabb.
a...aaaa..
a...aaaaa.
a..aaab.a.
.aaaaab.b.
..aaaaa...
..aaa.bb..
""",
                """
......aaa.
.....aabba
.....abeb.
aa...aabb.
a...aaaa..
a...aaaa..
a..aaabaa.
.aaaaab.b.
..aaaaa...
..aaa.bb..
""",
            ],
            "walk": [
                """
.a.......aaa.
a.......aabba
a.......abeb.
.a.aaaaaaabb.
..aaaaaaaa...
..aaaaaaa....
..a.a..a.a...
.a..a..a..a..
""",
                """
.a.......aaa.
a.......aabba
a.......abeb.
.a.aaaaaaabb.
..aaaaaaaa...
..aaaaaaa....
...aa..aa....
...aa...aa...
""",
                """
aa.......aaa.
a.......aabba
.a......abeb.
.a.aaaaaaabb.
..aaaaaaaa...
..aaaaaaa....
..a.a..a.a...
..a..a.a..a..
""",
                """
aa.......aaa.
a.......aabba
.a......abeb.
.a.aaaaaaabb.
..aaaaaaaa...
..aaaaaaa....
...aa..aa....
..aa...aa....
""",
            ],
            "graze": [
                """
......aaa.
.....aabba
.....abeb.
.a...aabbg
a...aaaa.b
a...aaaaaa
a..aaab...
.aaaaab...
..aaaaa...
..aaa.bb..
""",
                """
......aaa.
.....aabba
.....abeb.
.a...aabb.
a...aaaa..
a...aaaaag
a..aaab..b
.aaaaab...
..aaaaa...
..aaa.bb..
""",
            ],
            "drink": [
                """
.a..........
a...........
a..aaaa.....
.aaaaaaaaaa.
..aaaaaabba.
..a.a.aabeb.
.aa.aa.a.bb.
""",
                """
aa..........
a...........
a..aaaa.....
.aaaaaaaaaa.
..aaaaaabba.
..a.a.aabeb.
.aa.aa.a.bb.
""",
            ],
            "push": [
                """
..b...aaa.b
..a..aabbaa
...a.abeb.a
....aaabbaa
....aaaaaa.
....aaaa...
...aaaab...
..aaaaa....
aaaa.aa....
...a..a....
..bb..bb...
""",
                """
......aaa..
.....aabba.
.....abeb.b
....aaabb.a
....aaaaaaa
....aaaa...
...aaaab...
..aaaaa....
aaaa.aa....
...a..a....
..bb..bb...
""",
            ],
            "lie": [
                """
........aaa.
.......aabba
..aaaa.abeb.
.aaaaaaaabb.
aaaaaaaaaab.
aaaa.aaabbb.
""",
                """
............
..aaaa.aaa..
.aaaaaaabba.
aaaaaaaabbb.
aaaa.aaaabb.
""",
            ],
            "dead": [
                """
..aaaaaaaa..
aaaaaaaabba.
a.aa.a.abbb.
""",
            ],
        }
    ),
    coat((150, 116, 92), (232, 170, 148)),
    coat((176, 142, 112), (236, 178, 156)),
)
beast(
    "kangaroo",
    Drawn(
        {
            "stand": [
                """
..........a.a..
..........a.a..
..........aaa..
.........aaea..
.........aaaaf.
.........abb...
........aabb...
.......aaabaa..
......aaaabb.d.
.....aaaaabb...
....aaaaaab....
...aaaaaaa.....
..aaaa.aaa.....
aaaa....aadd...
""",
                """
..........aa...
..........a.a..
..........aaa..
.........aaea..
.........aaaaf.
.........abb...
........aabb...
.......aaabb...
......aaaabaad.
.....aaaaabb...
....aaaaaab....
...aaaaaaa.....
..aaaa.aaa.....
aaaa....aadd...
""",
            ],
            "walk": [
                """
..........aa...
..........aaa..
.........aaea..
........aaaaaf.
......aaaaab...
.....aaaaabb...
...aaaaaabaa...
aaaaaaaabb.d...
aaaaaaab.......
...aaaa........
..aaa..........
.daa...........
""",
                """
.........aa....
.........aaa...
........aaaea..
.......aaaaaaf.
.....aaaaaabb..
...aaaaaaabaa..
aaaaaaaaabb.d..
aaaaaaaaaa.....
.....aaaaaa....
........aad....
""",
                """
..........a.a..
..........aaa..
.........aaea..
........aaaaaf.
aa....aaaaab...
aaa.aaaaaabb...
.aaaaaaaabaa...
...aaaaabb.d...
....aaaaa......
......aaa......
.......aaa.....
........aadd...
""",
                """
..........a.a..
..........a.a..
..........aaa..
.........aaea..
.........aaaaf.
........aabb...
.......aaabb...
......aaaabaa..
.....aaaaabb.d.
....aaaaabb....
...aaaaaaa.....
aaaaa.aaaa.....
aa......aadd...
""",
            ],
            "run": [
                """
..........aa..
.........aaea.
.......aaaaaaf
.....aaaaab...
a.aaaaaabaa...
aaaaaaabb.d...
.aaaaab.......
.aaa..........
aa............
a.............
""",
                """
.........aa...
.........aaea.
.......aaaaaaf
....aaaaaab...
aaaaaaaabbaa..
aaaaaaabb..d..
..aaaaa.......
...aaaaaa.....
.......aad....
""",
                """
..........aa..
.........aaea.
a......aaaaaaf
aa..aaaaaab...
aaaaaaaabbaa..
..aaaaabb..d..
...aaaaaa.....
......aaaa....
.........aadd.
""",
                """
.........aa...
.........aaa..
........aaea..
a......aaaaaf.
aa..aaaaaab...
aaaaaaaabaa...
..aaaaabb.d...
...aaaaa......
.....aaa......
......aadd....
""",
            ],
            "graze": [
                """
......aa.......
....aaaaaa.....
...aaaaaaaa....
..aaaaaaaaaa.aa
..aaaaaaabbaaa.
.aaaaaaab.aaaea
aaa..aaa...daaf
aa....aadd..d..
""",
                """
......aa.......
....aaaaaa.....
...aaaaaaaa.a..
..aaaaaaaaaaaaa
..aaaaaaabbaaea
.aaaaaaab.d.aaf
aaa..aaa..d....
aa....aadd.....
""",
            ],
            "push": [
                """
.........a.a...
.........a.a...
.........aaa...
........aaea...
........aaaaf..
........abb....
.......aabaaa..
......aaabb..d.
.....aaaabaad..
....aaaaabb....
...aaaaaab.....
..aaaaaaa......
.aaaa.aaa......
aaa....aadd....
""",
                """
.......a.a.....
.......a.a.....
.......aaa.....
......aaea.....
......aaaaf....
......abb......
.....aabaaad...
....aaabb......
...aaaabb......
...aaaaaaaaadd.
..aaaaaaaa.....
..aaaa.........
.aaaa..........
aaaa...........
""",
            ],
            "lie": [
                """
...........a.a.
...........a.a.
...........aaa.
..........aaea.
..........aaaaf
....aaaaaaaa...
..aaaaaaaabb...
aaaaaaaaabbaad.
aa..aaadd......
""",
                """
...............
...............
...............
...............
....aaa........
..aaaaaaaa.aaa.
.aaaaaaaabbaaaa
aaaaaaaabbbaaaf
aa..aaadd.dd...
""",
            ],
            "dead": [
                """
....aaa........
..aaaaaaaa..aa.
aaaaaaaaaaaaaa.
aa.aaabbbb.aaaf
...aadd.dd.....
""",
            ],
        },
        small=Drawn(
            {
                "stand": [
                    """
.....a.a
.....aaa
.....aea
.....aaf
....ab..
...aabd.
..aaab..
.aaaa...
aaa.add.
""",
                    """
.....aa.
.....aaa
.....aea
.....aaf
....ab..
...aab..
..aaabd.
.aaaa...
aaa.add.
""",
                ],
                "walk": [
                    """
.....aa.
.....aea
...aaaaf
.aaaab..
aaaab.d.
..aa....
.da.....
""",
                    """
.....aa.
.....aea
...aaaaf
aaaaab..
aaaaa.d.
...aad..
""",
                    """
.....a.a
.....aea
aa.aaaaf
aaaaab..
..aaa.d.
...aa...
....add.
""",
                    """
.....a.a
.....aaa
.....aea
....aaaf
...aab..
..aaabd.
aaaaa...
aa..add.
""",
                ],
                "run": [
                    """
......aa
.....aea
...aaaaf
aaaaab..
aaaaa.d.
.aa.....
da......
""",
                    """
.....aa.
.....aea
aaaaaaaf
aaaaab..
...aa.d.
....ad..
""",
                    """
......aa
aa...aea
.aaaaaaf
..aaab..
...aa.d.
.....add
""",
                    """
.....aa.
aa...aea
.aaaaaaf
..aaab..
..aaa.d.
....add.
""",
                ],
                "lie": [
                    """
......a.a
......aea
..aaaaaaf
aaaaaab..
a..add...
""",
                    """
.........
..aaa....
.aaaaaaa.
aaaaaabaf
a..add...
""",
                ],
            },
            leaps=(2, 5, 1, 0),
            hops=(1, 3, 0, 0),
        ),
        leaps=(3, 7, 2, 0),
        hops=(1, 4, 0, 0),
    ),
    coat((190, 112, 72), (232, 190, 152), f=(80, 58, 60), d=(86, 52, 44)),
    coat((160, 134, 124), (220, 204, 190), f=(80, 62, 66), d=(74, 60, 64)),
)

# -------------------------------------------------------------------- birds


def runner(neck="b", head="b"):
    """A great bird that runs: ostrich, emu, rhea."""
    n, k = neck, head
    return {
        "stand": [
            f"""
........{k}{k}.
........{k}ep
........{n}..
.......{n}...
..aaa..{n}...
waaaaa{n}{n}...
waaaaaa....
.aaaaa.....
...{n}{n}......
...{n}.{n}.....
...{n}.{n}.....
...{n}{n}{n}{n}....
""",
            f"""
.......{k}{k}..
......{n}{k}{k}p
.......{n}...
.......{n}...
..aaa..{n}...
waaaaa{n}{n}...
waaaaaa....
.aaaaa.....
...{n}{n}......
...{n}.{n}.....
...{n}.{n}.....
...{n}{n}{n}{n}....
""",
        ],
        "walk": [
            f"""
.........{k}{k}.
.........{k}ep
.........{n}..
........{n}...
..aaa..{n}....
waaaaa{n}{n}....
waaaaaa.....
.aaaaa......
...{n}.{n}......
..{n}...{n}.....
..{n}...{n}.....
.{n}{n}...{n}{n}....
""",
            f"""
........{k}{k}.
........{k}ep
........{n}..
.......{n}...
..aaa..{n}...
waaaaa{n}{n}...
waaaaaa....
.aaaaa.....
...{n}{n}......
...{n}{n}......
...{n}.{n}.....
..{n}..{n}{n}....
""",
            f"""
.........{k}{k}.
.........{k}ep
.........{n}..
........{n}...
..aaa..{n}....
waaaaa{n}{n}....
waaaaaa.....
.aaaaa......
...{n}.{n}......
..{n}...{n}.....
.{n}....{n}.....
.{n}....{n}{n}....
""",
            f"""
........{k}{k}.
........{k}ep
........{n}..
.......{n}...
..aaa..{n}...
waaaaa{n}{n}...
waaaaaa....
.aaaaa.....
...{n}{n}......
...{n}.{n}.....
..{n}..{n}.....
..{n}{n}.{n}{n}....
""",
        ],
        "graze": [
            f"""
..aaa......
waaaaa.....
waaaaaa....
.aaaaa{n}{n}...
...{n}{n}...{n}..
...{n}.{n}...{n}.
...{n}.{n}..{k}{k}.
...{n}{n}{n}{n}.pe..
""",
            f"""
..aaa......
waaaaa.....
waaaaaa{n}...
.aaaaa..{n}..
...{n}{n}....{n}.
...{n}.{n}..{k}{k}.
...{n}.{n}..pe.
...{n}{n}{n}{n}.....
""",
        ],
        "run": [
            f"""
..........{k}{k}.
..........{k}ep
.w.......{n}..
w.aaa...{n}...
.waaaaa{n}{n}...
wwaaaaaa....
..aaaaa.....
...{n}..{n}.....
..{n}....{n}{n}...
.{n}......{n}...
.{n}..........
""",
            f"""
..........{k}{k}.
.........{n}{k}ep
.........{n}..
.waaa...{n}...
w.aaaaa{n}{n}...
.waaaaaa....
..aaaaa.....
...{n}{n}.......
....{n}{n}......
....{n}.{n}.....
...{n}........
""",
            f"""
..........{k}{k}.
..........{k}ep
.w.......{n}..
w.aaa...{n}...
.waaaaa{n}{n}...
wwaaaaaa....
..aaaaa.....
....{n}{n}......
...{n}..{n}.....
..{n}...{n}.....
..{n}.....{n}...
""",
            f"""
..........{k}{k}.
.........{n}{k}ep
.........{n}..
.waaa...{n}...
w.aaaaa{n}{n}...
.waaaaaa....
..aaaaa.....
....{n}{n}......
....{n}{n}......
...{n}..{n}.....
.......{n}....
""",
        ],
        "lie": [
            f"""
........{k}{k}.
........{k}ep
.......{n}...
..aaa..{n}...
waaaaa{n}{n}...
waaaaaa....
.aaaaa.....
""",
            f"""
..aaa......
waaaaa.....
waaaaaa{n}{n}..
.aaaaa..{k}{k}p
""",
        ],
        "push": [
            f"""
.......{k}{k}..
.......{k}ep.
w......{n}...
.w.....{n}...
.waaa..{n}...
wwaaaa{n}{n}...
.waaaaa....
w.aaaaa....
...{n}{n}......
...{n}.{n}.....
...{n}.{n}.....
...{n}{n}{n}{n}....
""",
            f"""
.........{k}{k}.
w.......{n}{k}ep
.w......{n}...
.w.....{n}...
wwaaa..{n}...
.waaaa{n}{n}...
wwaaaaa....
..aaaaa....
...{n}{n}......
...{n}.{n}.....
...{n}.{n}.....
...{n}{n}{n}{n}....
""",
        ],
        "dead": [
            f"""
..aaa......
waaaaa.....
waaaaa{n}{n}{n}{k}p
...{n}.{n}.....
""",
        ],
    }


CHICK = Drawn(
    {
        "stand": ["""
...aa
...ap
.aaa.
aaaa.
.b.b.
""", """
..aa.
..aap
.aaa.
aaaa.
.b.b.
"""],
        "walk": ["""
...aa
...ap
.aaa.
aaaa.
b...b
""", """
...aa
...ap
.aaa.
aaaa.
..bb.
"""],
        "graze": ["""
.aa..
aaaa.
.aaaa
.b.bp
""", """
.aa..
aaaaa
.aaap
.b.b.
"""],
        "lie": ["""
...aa
...ap
.aaa.
aaaa.
""", """
.aa..
aaaaa
.aaap
"""],
    }
)
beast("ostrich", Drawn(runner(), small=CHICK, leaps=(1, 0, 1, 0)),
      coat((58, 50, 58), (232, 172, 158), p=(222, 150, 96), w=(237, 224, 198)),
      coat((132, 112, 104), (226, 180, 162), p=(222, 150, 96), w=(230, 220, 208)))
beast("emu", Drawn(runner(), small=CHICK, leaps=(1, 0, 1, 0)),
      coat((112, 84, 70), (92, 76, 84), p=(70, 58, 64), w=(142, 110, 90)))
beast("rhea", Drawn(runner(), small=CHICK, leaps=(1, 0, 1, 0)),
      coat((166, 152, 144), (212, 190, 170), p=(150, 116, 92), w=(214, 204, 194)))


def wader(tip="d"):
    """A bird on long legs: flamingo, crane, stork."""
    t = tip
    return {
        "stand": [
            f"""
.....aa.
.....aep
......ap
.....a..
....a...
.aaaa...
{t}aaaaa..
{t}{t}aaa...
...b....
...b....
...b....
""",
            f"""
.....aa.
....aaep
.....a..
.....a..
....a...
.aaaa...
{t}aaaaa..
{t}{t}aaa...
...b....
..bb....
...b....
""",
        ],
        "walk": [
            f"""
......aa.
......aep
.......p.
.....aa..
....a....
.aaaa....
{t}aaaaa...
{t}{t}aaa....
..b.b....
.b...b...
.b...b...
""",
            f"""
.....aa.
.....aep
......p.
.....a..
....a...
.aaaa...
{t}aaaaa..
{t}{t}aaa...
...b....
...bb...
...b....
""",
        ],
        "graze": [
            f"""
.aaa....
{t}aaaaa..
{t}{t}aaa.a.
...b..a.
...b.aa.
...b.pe.
""",
            f"""
.aaa....
{t}aaaaaa.
{t}{t}aaa.a.
...b.aa.
...b.pe.
...b....
""",
        ],
        "run": [
            f"""
..{t}{t}......
...aa..aa.
.{t}aaaaaaep
{t}{t}aaaa....
bb........
""",
            f"""
.......aa.
.{t}aaaaaaep
{t}{t}aaaaa...
b..aaa....
bb..{t}{t}....
""",
            f"""
..{t}{t}......
...aa..aa.
.{t}aaaaaaep
{t}{t}aaaa....
bb........
""",
            f"""
.......aa.
.{t}aaaaaaep
{t}{t}aaaaa...
b..aaa....
bb..{t}{t}....
""",
        ],
        "lie": [
            f"""
.aaaa...
{t}aaaaa..
{t}{t}aaa...
...b....
...b....
...b....
""",
        ],
        "push": [
            f"""
.....aa.
.....aep
{t}{t}...ap..
.aa.a...
.aaaa.{t}{t}
..aaaaa.
{t}{t}aaa...
...b....
...b....
..bb....
""",
            f"""
......p.
.....ep.
{t}....aa.
{t}{t}.a....
.aaaaa.{t}
..aaaa{t}{t}
{t}{t}aaa...
...b....
...bb...
...b....
""",
        ],
        "dead": [
            f"""
.aaa.....
{t}aaaaaaap
{t}{t}aa.....
..bbb....
""",
        ],
    }


beast("flamingo", Drawn(wader("d"), leaps=(7, 8, 7, 8)),
      coat((248, 150, 166), (232, 112, 120), d=(212, 76, 92), p=(74, 58, 64)),
      coat((252, 186, 190), (236, 130, 134), d=(230, 104, 116), p=(74, 58, 64)))
beast("crane", Drawn(wader("d"), leaps=(7, 8, 7, 8)),
      coat((235, 224, 200), (88, 76, 86), d=(58, 50, 60), p=(200, 64, 58)))
beast("stork", Drawn(wader("d"), leaps=(7, 8, 7, 8)),
      coat((235, 224, 200), (224, 92, 64), d=(58, 50, 60), p=(230, 104, 64)))
beast(
    "penguin",
    Drawn(
        {
            "stand": ["""
.dd..
.dep.
ddww.
ddww.
ddww.
.dww.
..pp.
""", """
.ddp.
.de..
ddww.
ddww.
ddww.
.dww.
..pp.
"""],
            "walk": ["""
..dd.
..dep
.dww.
ddwwd
.dww.
.dww.
..p..
""", """
.dd..
.dep.
.dww.
ddwwd
.dww.
.dww.
...p.
"""],
            "graze": ["""
.....
.....
.ddd.
dddwep
ddwww.
.dww..
..pp..
""", """
.....
.ddd..
ddddep
ddwww.
ddww..
.dww..
..pp..
"""],
            "run": ["""
.dddddd.
pdddddep
.wwwwww.
"""],
            "lie": ["""
......d..
.ddddddep
pwwwwwww.
""", """
.........
.dddddddp
pwwwwwww.
"""],
            "push": ["""
..dd..
d.dep.
.ddww.
..dwwd
..dww.
..dww.
...pp.
""", """
...dd.
..ddep
..dww.
.ddwwd
d.dww.
..dww.
...pp.
"""],
        },
        small=Drawn({"stand": ["""
.aa.
.aep
aaa.
aaaa
.aa.
""", """
.aap
.ae.
aaa.
aaaa
.aa.
"""], "walk": ["""
.aa.
.aep
aaa.
aaaa
.p..
""", """
..aa
..aep
.aaa
aaaa
..p.
"""], "lie": ["""
.aaaep
aaaaa.
"""]}),
    ),
    coat((168, 162, 168), d=(58, 52, 66), p=(242, 166, 62)),
)
