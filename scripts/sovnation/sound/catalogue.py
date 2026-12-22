"""What each sound is for and what is heard, in French, with the one it
replaces: the listening page is made from this (page.py)."""

E = "effects"
AL = "alerts"
UI = "interface"
AM = "ambience"
MU = "music"

GESTES = [
    ("tap", "Bouton", "click"),
    ("select", "Choisir une case", "click-1"),
    ("open", "Ouvrir une fenêtre", None),
    ("close", "Fermer une fenêtre", None),
    ("on", "Activer un réglage", None),
    ("off", "Couper un réglage", None),
    ("tick", "Curseur, molette", "slider"),
    ("refuse", "Action impossible", None),
    ("confirm", "Valider", None),
]

# Sounds that exist only together on the page: what the hand hears in a row.
# name: [(when, which)]
SCENES = {}
WHEEL = [
    ("wheel-open", "la roue s'ouvre", {"atlas": "Un cadran de verre qui tourne et se pose.", "dossier": "La fiche glisse, puis le sceau.", "crise": "Un relais, et le radar qui balaie."}),
    ("wheel-some", "les choix arrivent", {"atlas": "Une bulle après l'autre.", "dossier": "Les étiquettes une par une.", "crise": "Les touches s'allument une par une."}),
    ("wheel-hover", "passer d'un choix à l'autre", {}),
    ("wheel-pick", "choisir", {}),
    ("wheel-blocked", "choix impossible", {}),
    ("wheel-close", "refermer", {}),
]
STYLES = (("atlas", "Atlas"), ("dossier", "Dossier"), ("crise", "Salle de crise"))


def _wheel():
    rows = []
    for folder, style in STYLES:
        u = f"ui/{folder}/"
        SCENES[u + "wheel-scene"] = [(0, u + "wheel-open"), (0, u + "wheel-some"), (0.95, u + "wheel-hover"), (1.2, u + "wheel-hover"), (1.4, u + "wheel-hover"), (1.95, u + "wheel-pick"), (1.95, u + "wheel-close")]
        rows.append((u + "wheel-scene", f"{style} : du début à la fin", "On ouvre, on passe sur trois choix, on en prend un.", None))
        for key, label, what in WHEEL:
            rows.append((u + key, f"{style} : {label}", what.get(folder, ""), None))
    return rows


# What came after the first page was approved: first on it.
LATEST = [
    ("Nouveau : le globe et les paysages", "La carte quitte la table et devient un globe de bureau, en laiton et en papier. Et chaque partie du monde a son paysage.", E, [
        ("globe/rise", "Monter vers le globe", "La grande feuille se courbe, ses deux bords se soudent, la boule tourne cran par cran et s'arrête sur ton pays.", None),
        ("globe/dive", "Plonger vers un pays", "Quelques crans, la traversée des nuages, la carte se repose sur la table.", None),
        ("globe/notch-1 globe/notch-2 globe/notch-3", "Tourner le globe à la main", "Un cran de laiton, tout petit.", None),
    ]),
    ("Nouveau : la fin des grands navires", "Chaque son dure ce que dure la scène à l'écran, et frappe aux mêmes instants.", E, [
        ("war/carrier-lost", "Porte-avions coulé", "Quatorze secondes : le premier coup, la coque qui retombe, les soutes, la mer qui se referme sur un chœur grave, les chaudières sous l'eau.", None),
        ("war/warship-lost-1 war/warship-lost-2", "Navire de guerre coulé", "Sept secondes : l'explosion, la coque qui se couche, l'eau.", None),
        ("war/sub-lost", "Sous-marin coulé", "Cinq secondes : un coup étouffé, la coque qui plie, tout son air qui remonte.", None),
    ]),
    ("Nouveau : la guerre vue de près", "Les scènes dessinées par le fil des effets ont chacune leur son.", E, [
        ("war/airdrop", "Assaut aéroporté", "L'avion passe, les toiles s'ouvrent une à une, puis les tirs au sol.", None),
        ("war/landing-1 war/landing-2", "Débarquement sous le feu", "Les trois vagues qui touchent le sable, sous les tirs.", None),
        ("war/bomb-stick-1 war/bomb-stick-2", "Largage d'un bombardier", "Sept coups qui se suivent, comme à l'image.", None),
        ("war/bomber-falls-1 war/bomber-falls-2", "Bombardier abattu", "Deux secondes de chute, puis le sol.", None),
        ("war/plane-falls-1 war/plane-falls-2", "Chasseur abattu", "Recalé : la chute dure 1,4 seconde.", None),
        ("war/gun-burst-1 war/gun-burst-2 war/gun-burst-3", "Combat entre chasseurs", "Une rafale courte, là-haut.", None),
        ("war/shell-hit-1 war/shell-hit-2 war/shell-hit-3", "Obus qui tombe", "Un coup sec, de la terre ou de l'eau.", None),
        ("war/catapult-1 war/catapult-2", "Chasseur catapulté d'un porte-avions", "La vapeur, puis le départ.", None),
        ("war/front-breakthrough", "Front : la percée", "Une ruée : beaucoup de bottes, peu de tirs. Une boucle.", None),
        ("war/front-siege", "Front : le siège", "Des canons lourds et lents contre des murs. Une boucle.", None),
        ("war/burning", "Terre brûlée après une bombe", "Des braises et un vent chaud, vingt-cinq secondes à l'écran. Une boucle.", None),
        ("build/done", "Chantier terminé", "Deux derniers coups, la lumière qui passe sur le bâtiment, et ses annexes qui se posent autour.", None),
        ("build/town", "Une ville sort de terre", "Sept petites maisons de bois posées une à une, au rythme où elles montent.", None),
        ("build/town-grows", "Une ville grandit", "Les trois notes de l'amélioration, et cinq maisons de plus dans la rue.", None),
    ]),
    ("Nouveau : vos opérations", "Un son par type d'attaque coordonnée, et la foule de la touche G qui frappe le front.", E, [
        ("order/clash-1 order/clash-2 order/clash-3", "Touche G : l'armée frappe le front", "Le tambour, le poids de tous, puis la poussée, au rythme des vagues de soldats.", None),
        ("order/op-salvo", "Salve de sous-marins", "Un écho de sonar, trois tubes qui s'ouvrent.", None),
        ("order/op-bombers", "Raid de bombardiers", "Trois équipages lancent leurs moteurs, de gauche à droite.", None),
        ("order/op-saturation", "Saturation", "Trois horloges en désordre, puis ensemble.", None),
        ("order/op-landing", "Grand débarquement", "Une corne, l'eau, le tambour de l'attaque.", None),
        ("order/op-assault", "Assaut aéroporté", "Les sangles accrochées une à une, le roulement, les moteurs.", None),
        ("order/airlift", "Troupes déplacées par avion", "Des bottes sur la rampe, la porte, les moteurs.", None),
        ("order/defend", "Défendre la côte", "Une cloche, des bottes qui courent, des sacs de sable, une culasse.", None),
        ("alert/airborne", "Alerte : parachutistes sur vous", "Des moteurs qui remplissent l'air, une trompette bouchée qui descend trois notes, les voiles qui s'ouvrent une à une au bord de l'écran.", None),
        ("alert/salvo", "Alerte : salve de missiles sur vous", "Un sonar qui s'accélère, puis les éclats au bord de l'écran.", None),
    ]),
    ("Nouveau : la paix", "Une flûte seule là où la guerre avait des tambours. Ni les notes ni l'instrument des alliances.", E, [
        ("state/peace-asked", "On vous propose la paix", "Le tambour s'arrête au loin, une flûte pose sa question.", None),
        ("state/peace-sent", "Vous proposez la paix", "Une feuille pliée, les deux premières notes.", None),
        ("state/peace-signed", "Paix signée", "La flûte a sa réponse, le sceau, et des cloches au loin dans deux villes.", None),
        ("state/peace-refused", "Paix refusée", "La flûte demande, deux coups de tambour répondent.", None),
        ("state/peace-expired", "Offre sans réponse", "Les mêmes notes qui s'effacent, la feuille rangée.", None),
        ("state/peace-over", "La paix est finie", "Une dernière cloche, et les tambours reviennent.", None),
    ]),
    ("Nouveau : le clic droit", "La nouvelle roue, dans les trois styles. Chaque petit bruit tombe sur l'élément qui apparaît.", UI, _wheel()),
]

# (family, what ties it together, channel, [(files, name, what is heard, old one)])
FAMILIES = [
    ("Musique", "Six morceaux dans la même tonalité, bâtis sur le même motif de trois notes. Avant, les quatre fichiers de musique étaient vides.", MU, [
        ("music/menu", "Menu", "Une harpe seule, puis violoncelle, cor et cordes : la pièce s'éclaire.", None),
        ("music/borders", "Partie calme : frontières", "Trois temps, clarinette et harpe.", None),
        ("music/chancery", "Partie calme : chancellerie", "Un piano la nuit, des cordes derrière.", None),
        ("music/open-sea", "Partie calme : grand large", "De longs accords, un cor au loin.", None),
        ("music/staff", "En guerre : état-major", "Cordes pincées qui marchent, tambours étouffés, cors.", None),
        ("music/long-front", "En guerre : le front long", "Une marche lente, un chant de violoncelle.", None),
    ]),
    ("Moments d'État", "Le petit orchestre du pays. Le motif ouvre la partie, se termine dans la victoire, redescend dans la défaite.", E, [
        ("state/game-start", "Début de partie", "Le motif, laissé ouvert.", "game-start"),
        ("state/victory", "Victoire", "Le motif enfin complet, tout l'orchestre, sans fanfare.", "victory"),
        ("state/defeat", "Défaite", "Le motif redescend et la lumière s'éteint.", "defeat"),
        ("state/nation-falls", "Un pays est conquis", "Le motif, court, cors et tambour.", "conquered"),
        ("state/person-falls", "Le pays d'un ami tombe", "Le motif entier, plus grave.", "conquered"),
        ("state/great-power", "Rang ou objectif atteint", "Harpe et cor qui montent.", None),
        ("state/alliance-asked", "Demande d'alliance", "Une main tendue : la phrase reste ouverte.", "alliance-suggested"),
        ("state/alliance-signed", "Alliance signée", "La même phrase, avec sa réponse, puis le sceau.", "alliance-accepted"),
        ("state/alliance-refused", "Alliance refusée", "Deux notes de basson qui referment la phrase.", "alliance-declined"),
        ("state/alliance-ending", "Alliance bientôt finie", "Une horloge, et la phrase ouverte.", None),
        ("state/alliance-over", "Alliance terminée", "La phrase s'éteint.", None),
        ("state/betrayed", "Trahison", "Des cordes graves l'une contre l'autre, et trois coups, comme la fissure qui s'ouvre en trois : le seul son qui a le droit de faire mal.", "alliance-broken"),
        ("state/message", "Message", "Une dépêche : deux notes, une feuille.", "alliance-suggested"),
        ("state/emoji", "Réaction d'un joueur", "Deux petites notes de verre.", None),
        ("state/gift-in", "Don reçu", "Harpe et pièces.", None),
        ("state/gift-out", "Don envoyé", "Pièces qui s'éloignent.", None),
        ("state/gold-1 state/gold-2 state/gold-3", "Or gagné", "Une pièce sur du bois, jamais deux fois la même.", "ka-ching"),
        ("state/embargo", "Embargo posé", "La grille d'un port se ferme.", None),
        ("state/embargo-end", "Embargo levé", "La grille se rouvre.", None),
        ("state/pause", "Pause", "Deux notes qui descendent.", None),
        ("state/resume", "Reprise", "Deux notes qui remontent.", None),
    ]),
    ("Alertes", "Un signal par danger, reconnaissable sans regarder l'écran.", AL, [
        ("alert/attacked", "Attaque par la terre", "Deux coups de tambour à chaque chevron qui entre dans l'écran, un cor grave.", None),
        ("alert/skirmish", "Petite attaque", "Les mêmes deux coups, une seule fois, étouffés.", None),
        ("alert/landing", "Débarquement ennemi", "Une corne de brume, et une vague à chaque crête qui entre dans l'écran.", None),
        ("alert/air-raid", "Bombardement", "Une sirène à main, au loin, une fois, et sous elle les bombes qui éclatent au bord de l'écran.", None),
        ("alert/nuclear-atom", "Bombe atomique sur vous", "Le signal nucléaire, premier degré : un cœur qui bat avec la lumière au bord de l'écran.", "nuke-warning"),
        ("alert/nuclear-hydrogen", "Bombe H sur vous", "Le même, plus grave et plus long.", "nuke-warning"),
        ("alert/nuclear-mirv", "MIRV sur vous", "Le même, à son sommet.", "nuke-warning"),
        ("alert/carrier-near", "Porte-avions ennemi proche", "Une corne lourde et un grondement.", None),
        ("alert/blockade", "Port bloqué", "Une chaîne qui glisse maillon par maillon, une cloche à laquelle personne ne répond.", None),
        ("alert/bad-news", "Mauvaise nouvelle", "Trois notes graves qui descendent.", None),
        ("alert/notice", "Information", "Quelque chose à lire, rien à craindre.", None),
    ]),
    ("Ordres", "Ce que vous commandez : tambour, bottes, cloche de bord.", E, [
        ("order/attack-1 order/attack-2 order/attack-3", "Attaquer", "Deux coups de tambour, l'armée s'ébranle.", None),
        ("order/expand-1 order/expand-2 order/expand-3", "Avancer en terre libre", "Des bottes et de l'herbe.", None),
        ("order/march-few", "Touche G : les premières troupes", "Quatre soldats qui marchent. Le bourdonnement qui montait disparaît.", None),
        ("order/march-many", "Touche G : toute l'armée", "La même marche, à trente-quatre.", None),
        ("order/halt", "Touche G : arrivée", "Deux pas, puis le repos.", None),
        ("order/rally", "Touche H : tous aux frontières", "Un roulement court, des bottes qui se dispersent.", None),
        ("order/boat", "Envoyer un bateau", "L'eau, la coque, une corne courte.", "transport-ship"),
        ("order/plane", "Envoyer un avion", "Une hélice qui se lance.", None),
        ("order/ships", "Déplacer la flotte", "La cloche du quart.", None),
        ("order/retreat", "Retraite", "Le tambour redescend.", None),
        ("order/target", "Désigner une cible", "Une épingle plantée dans la carte.", None),
        ("order/aim", "Prendre une bombe ou un bâtiment", "Un petit objet qu'on soulève.", None),
        ("order/spawn", "Choisir son départ", "Le drapeau planté.", "spawn"),
    ]),
    ("Constructions", "Une pièce de bois posée sur la table des cartes, puis une seconde de vie du lieu.", E, [
        ("build/city", "Ville", "Marteaux, puis une cloche.", "build-city"),
        ("build/farm", "Ferme", "Une bêche, du blé, un grelot.", None),
        ("build/port", "Port", "Clapotis, amarre, cloche de quai.", "build-port"),
        ("build/factory", "Usine", "Une presse et sa vapeur.", "build-factory"),
        ("build/airport", "Aéroport", "Deux notes d'annonce, un avion au loin.", None),
        ("build/post", "Poste de défense", "Trois sacs de sable, une culasse.", "build-defense-post"),
        ("build/sam", "Défense antiaérienne", "Un moteur qui tourne, un verrou, un écho radar.", "sam-built"),
        ("build/silo", "Silo à missiles", "Une dalle qui glisse et se ferme.", "silo-built"),
        ("build/battery", "Batterie côtière", "La tourelle pivote, l'eau dessous.", None),
        ("build/station", "Gare", "Un sifflet et quatre bouffées.", "build-train-station"),
        ("build/warship", "Navire de guerre", "La coque glisse à l'eau, une corne.", "build-warship"),
        ("build/carrier", "Porte-avions", "La même mise à l'eau, bien plus lourde.", None),
        ("build/submarine", "Sous-marin", "Des bulles, un écho de sonar.", None),
        ("build/bomber", "Bombardier", "Les hélices se lancent.", None),
        ("build/oil", "Puits de pétrole", "Le balancier et le pétrole.", None),
        ("build/gas", "Gisement de gaz", "Un tuyau, un souffle, une vanne.", None),
        ("build/gold", "Mine d'or", "Deux coups de pioche, trois pépites.", None),
        ("build/grain", "Champs de céréales", "Deux coups de faux dans le blé.", None),
        ("build/uranium", "Mine d'uranium", "Un bourdon grave, un compteur.", None),
        ("build/plantation", "Plantation", "Des feuilles, un coup de machette, un oiseau.", None),
        ("build/fishery", "Pêcherie", "Un filet, des mouettes.", None),
        ("build/rare-earth", "Terres rares", "Une foreuse, trois cristaux.", None),
        ("build/lumber", "Exploitation forestière", "La hache, puis l'arbre.", None),
        ("build/upgrade", "Amélioration", "Un marteau et trois notes qui montent.", None),
        ("build/sell", "Démolition", "Des gravats et deux pièces.", None),
        ("build/captured", "Bâtiment pris", "Votre drapeau monte.", None),
        ("build/lost", "Bâtiment perdu", "Le drapeau descend.", None),
        ("build/destroyed", "Bâtiment détruit", "L'effondrement.", None),
        ("build/rubble", "Le quartier qui tombe", "Les maisons autour cèdent une à une, pendant cinq secondes.", None),
        ("build/off", "Bâtiment éteint par un Missile IEM", "Un relais tombe, la machine ralentit jusqu'à l'arrêt, trois étincelles courent encore.", None),
        ("build/on", "Bâtiment qui se rallume", "Le relais reprend, la machine remonte, deux notes claires.", None),
    ]),
    ("Armes et bombes", "Les bombes suivent les nouvelles scènes de l'écran : l'annonce, un silence, l'éclair, puis la longue retombée.", E, [
        ("war/omen-atom", "Bombe atomique : l'annonce", "Un souffle qui se tend.", None),
        ("war/atom-hit", "Bombe atomique : l'impact", "Un silence, l'éclair, le dôme de feu.", "atom-hit"),
        ("war/omen-hydrogen", "Bombe H : l'annonce", "Plus longue et plus grave.", None),
        ("war/hydrogen-hit", "Bombe H : l'impact", "Le silence, l'éclair, trois ondes, puis le champignon.", "hydrogen-hit"),
        ("war/omen-mirv", "MIRV : l'annonce", "Cinq secondes de tension.", None),
        ("war/mirv-opens", "MIRV : l'ouverture", "L'étoile s'ouvre, lumière froide.", None),
        ("war/mirv-lance-1 war/mirv-lance-2 war/mirv-lance-3 war/mirv-lance-4", "MIRV : une ogive", "Une lance de lumière.", None),
        ("war/mirv-end", "MIRV : l'embrasement final", "Un silence, la dernière lance, quatre ondes.", None),
        ("war/atom-launch", "Départ d'une bombe atomique", "Le silo s'ouvre, le moteur prend.", "atom-launch"),
        ("war/hydrogen-launch", "Départ d'une bombe H", "Plus lourd.", "hydrogen-launch"),
        ("war/mirv-launch", "Départ d'un MIRV", "Le plus lourd.", "mirv-launch"),
        ("war/strike-hit-1 war/strike-hit-2 war/strike-hit-3", "Missile ou bombe classique", "Un coup sourd, des débris.", None),
        ("war/omen-emp", "Missile IEM : l'annonce", "Un courant très fin qui monte.", None),
        ("war/emp-launch-1 war/emp-launch-2", "Départ d'un Missile IEM", "Un ressort qui lâche, un petit souffle qui s'éloigne.", None),
        ("war/emp-hit-1 war/emp-hit-2", "Missile IEM : l'impact", "Un coup sourd, la terre qui retombe, puis l'étincelle et le courant.", None),
        ("war/omen-strike", "Missile qui arrive", "Un sifflement court.", None),
        ("war/sam-launch-1 war/sam-launch-2", "Tir antiaérien", "La fusée part.", "sam-shoot"),
        ("war/intercept-1 war/intercept-2", "Bombe interceptée", "Une bouffée sèche là-haut, du métal, le soulagement.", "sam-hit"),
        ("war/sea-launch-1 war/sea-launch-2", "Tir d'un sous-marin", "Le missile sort de l'eau.", None),
        ("war/shell-1 war/shell-2 war/shell-3 war/shell-4", "Canon d'un navire", "Une poussée sur l'eau, au loin.", "warship-shot"),
        ("war/battery-shell-1 war/battery-shell-2", "Canon côtier", "Plus gros, à terre.", None),
        ("war/ship-hit-1 war/ship-hit-2", "Navire touché", "La coque résonne.", None),
        ("war/ship-sinks-1 war/ship-sinks-2", "Navire coulé", "L'explosion, la coque qui casse, l'eau qui se referme.", "warship-lost"),
        ("war/surface", "Sous-marin en surface", "L'eau s'ouvre.", None),
        ("war/dive", "Sous-marin en plongée", "L'eau se referme.", None),
        ("war/beach", "Débarquement", "La coque sur le sable, la rampe, des bottes dans l'eau.", None),
        ("war/jet-off-1 war/jet-off-2", "Chasseur qui décolle", "Un passage.", None),
        ("war/bomber-off", "Bombardier qui décolle", "Les hélices et le souffle.", None),
        ("war/paradrop", "Parachutage", "Des toiles qui s'ouvrent.", None),
    ]),
    ("Fronts", "Un fond qui grandit avec la résistance. On passe de l'un à l'autre sans coupure, et on entend le point le plus chaud. Montés ici de 6 décibels.", E, [
        ("war/front-advance", "Avance sans résistance", "Des bottes et l'herbe.", None),
        ("war/front-skirmish", "Escarmouche", "Quelques tirs lointains.", None),
        ("war/front-battle", "Bataille", "Tirs serrés, obus.", None),
        ("war/front-furnace", "Fournaise", "Un grondement continu.", None),
    ]),
    ("Événements mondiaux", "Une dépêche les annonce, puis on entend la chose là où elle frappe.", E, [
        ("world/news", "Annonce", "Un télescripteur, une feuille arrachée.", None),
        ("world/good-news", "Bonne nouvelle", "Le même, avec une harpe.", None),
        ("world/pirates", "Pirates", "Un petit moteur, des tirs.", None),
        ("world/sea-storm", "Tempête", "Vent, vagues, tonnerre au loin.", None),
        ("world/hurricane", "Ouragan", "Le même vent, mais qui tourne.", None),
        ("world/tsunami", "Tsunami", "La mer se retire, silence, puis le mur.", None),
        ("world/flood", "Inondations", "L'eau qui monte.", None),
        ("world/earthquake", "Séisme", "Le sol, puis ce qui tombe.", None),
        ("world/volcano", "Éruption", "Un grondement, l'explosion, les cendres.", None),
        ("world/forest-fire", "Feux de forêt", "Le crépitement et le souffle.", None),
        ("world/heatwave", "Canicule", "Des cigales dans un air immobile.", None),
        ("world/drought", "Sécheresse", "La terre qui craque.", None),
        ("world/sandstorm", "Tempête de sable", "Un souffle plein de grains.", None),
        ("world/great-cold", "Grand froid", "Un vent mince, des notes de glace.", None),
        ("world/sea-ice", "Banquise", "La glace qui gémit et se fend.", None),
        ("world/locusts", "Sauterelles", "Des millions d'ailes qui passent.", None),
        ("world/epidemic", "Épidémie", "Une cloche lointaine, une clarinette basse.", None),
        ("world/strike", "Grève des ports", "La foule, une corne coupée net, des chaînes.", None),
        ("world/coup", "Coup d'État", "Des bottes dans un couloir, une porte.", None),
        ("world/crash", "Krach", "Le téléscripteur s'emballe, les cordes glissent.", None),
        ("world/boom", "Ressource en hausse", "Une harpe et des pièces qui montent.", None),
        ("world/deposit", "Nouveau gisement", "Deux coups de pioche, et le filon répond.", None),
        ("world/over", "Fin d'un événement", "Le dossier se referme.", None),
        ("world/fireworks-1 world/fireworks-2", "Feu d'artifice", "Une fête vue de loin.", None),
    ]),
    ("Lieux", "Très bas dans le jeu, quand on s'approche de la carte. Montés ici de 12 décibels pour pouvoir les juger.", AM, [
        ("amb/space", "Depuis l'espace, autour du globe", "Plus de vent : un accord qui respire, des éclats de verre.", None),
        ("amb/sky", "Vue de très haut", "De l'air, et un accord presque muet.", None),
        ("amb/sea", "Mer", "La houle, une mouette de temps en temps.", None),
        ("amb/land", "Campagne", "Le vent, des oiseaux.", None),
        ("amb/south", "Campagne du Sud", "La pierre chaude, des cigales pas trop près.", None),
        ("amb/savanna", "Savane et steppe", "Les hautes herbes sèches, une tourterelle.", None),
        ("amb/jungle", "Forêt tropicale", "Les insectes, des gouttes, des oiseaux qui se répondent.", None),
        ("amb/desert", "Désert", "Le vent et le sable qu'il porte.", None),
        ("amb/cold", "Neige et montagne", "Un vent coupant qui siffle au loin.", None),
        ("amb/night", "Nuit", "Des grillons, sauf dans la neige.", None),
        ("amb/city", "Ville", "La rumeur, des voitures, des voix sans mots.", "city"),
        ("amb/factory", "Usine", "Une machine qui bat.", "factory"),
        ("amb/port", "Port", "Clapotis, amarres, une cloche.", None),
        ("amb/airport", "Aéroport", "Des avions au loin.", None),
        ("amb/farm", "Ferme", "Le blé et des grelots.", None),
        ("amb/silo", "Silo", "Un transformateur, du métal.", "missile-silo"),
        ("amb/radar", "Défense antiaérienne", "L'antenne tourne, un écho.", "sam-silo"),
        ("amb/pump", "Pétrole et gaz", "Le balancier.", None),
        ("amb/mine", "Mine", "Des pioches sous la terre.", None),
        ("amb/forest", "Forêt", "Des feuilles, une hache au loin.", None),
    ]),
]
for _folder, _name, _what in (
    ("atlas", "Boutons, style Atlas", "Du verre sous le doigt."),
    ("dossier", "Boutons, style Dossier", "Du bois, du papier, un tampon."),
    ("crise", "Boutons, style Salle de crise", "Les relais d'un pupitre."),
):
    FAMILIES.append((_name, _what, UI, [(f"ui/{_folder}/{g}", label, "", old) for g, label, old in GESTES]))
FAMILIES[:0] = LATEST
