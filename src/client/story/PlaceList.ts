/**
 * The places a battle can be named after: real cities of the Earth and, for
 * fights at sea, its seas. One a line: latitude, longitude, the English name
 * and, after a slash, the French one when it differs. Written by hand; the
 * coordinates are checked by tests/client/story/Places.test.ts.
 */
export const CITIES = `
48.9 2.3 Paris
50.6 3.1 Lille
47.2 -1.6 Nantes
48.4 -4.5 Brest
44.8 -0.6 Bordeaux
43.6 1.4 Toulouse
43.3 5.4 Marseille
45.8 4.8 Lyon
48.6 7.7 Strasbourg
47.3 5.0 Dijon
45.8 3.1 Clermont-Ferrand
49.2 -0.4 Caen
47.9 1.9 Orléans
42.0 8.8 Ajaccio
50.8 4.4 Brussels/Bruxelles
52.4 4.9 Amsterdam
51.5 -0.1 London/Londres
52.5 -1.9 Birmingham
53.5 -2.2 Manchester
51.5 -2.6 Bristol
50.4 -4.1 Plymouth
54.6 -1.6 Durham
55.9 -3.2 Edinburgh/Édimbourg
57.5 -4.2 Inverness
54.6 -5.9 Belfast
53.3 -6.3 Dublin
51.9 -8.5 Cork
53.3 -9.0 Galway
64.1 -21.9 Reykjavík/Reykjavik
65.7 -18.1 Akureyri
59.9 10.8 Oslo
60.4 5.3 Bergen
63.4 10.4 Trondheim
67.3 14.4 Bodø
69.6 19.0 Tromsø
59.3 18.1 Stockholm
57.7 12.0 Gothenburg/Göteborg
55.6 13.0 Malmö
63.8 20.3 Umeå
67.9 20.2 Kiruna
55.7 12.6 Copenhagen/Copenhague
56.2 10.2 Aarhus
60.2 24.9 Helsinki
61.5 23.8 Tampere
65.0 25.5 Oulu
66.5 25.7 Rovaniemi
59.4 24.8 Tallinn
56.9 24.1 Riga
54.7 25.3 Vilnius
54.7 20.5 Königsberg
53.9 27.6 Minsk
52.4 31.0 Gomel
52.1 23.7 Brest-Litovsk
52.2 21.0 Warsaw/Varsovie
50.1 19.9 Kraków/Cracovie
54.4 18.6 Gdańsk
51.1 17.0 Wrocław
52.4 16.9 Poznań
52.5 13.4 Berlin
53.6 10.0 Hamburg/Hambourg
48.1 11.6 Munich
50.9 7.0 Cologne
50.1 8.7 Frankfurt/Francfort
51.3 12.4 Leipzig
48.8 9.2 Stuttgart
51.1 13.7 Dresden/Dresde
54.1 12.1 Rostock
47.4 8.5 Zurich
46.2 6.1 Geneva/Genève
48.2 16.4 Vienna/Vienne
47.3 11.4 Innsbruck
50.1 14.4 Prague
49.2 16.6 Brno
48.7 21.3 Košice
47.5 19.0 Budapest
46.3 20.1 Szeged
45.8 16.0 Zagreb
43.5 16.4 Split
44.8 20.5 Belgrade
43.9 18.4 Sarajevo
42.0 21.4 Skopje
41.3 19.8 Tirana
42.7 23.3 Sofia
43.2 27.9 Varna
44.4 26.1 Bucharest/Bucarest
46.8 23.6 Cluj
45.8 21.2 Timișoara
47.2 27.6 Iași
47.0 28.9 Chișinău
50.5 30.5 Kyiv/Kiev
49.8 24.0 Lviv
46.5 30.7 Odesa/Odessa
50.0 36.2 Kharkiv
48.5 35.0 Dnipro
48.0 37.8 Donetsk
44.6 33.5 Sevastopol/Sébastopol
38.0 23.7 Athens/Athènes
40.6 22.9 Thessaloniki/Thessalonique
35.3 25.1 Heraklion/Héraklion
37.1 22.4 Sparta/Sparte
35.2 33.4 Nicosia/Nicosie
41.9 12.5 Rome
45.5 9.2 Milan
45.1 7.7 Turin
45.4 12.3 Venice/Venise
43.8 11.3 Florence
40.9 14.3 Naples
41.1 16.9 Bari
40.4 18.2 Lecce
38.1 13.4 Palermo/Palerme
37.5 15.1 Catania/Catane
39.2 9.1 Cagliari
44.4 8.9 Genoa/Gênes
40.4 -3.7 Madrid
41.4 2.2 Barcelona/Barcelone
39.5 -0.4 Valencia/Valence
41.6 -0.9 Zaragoza/Saragosse
43.3 -2.9 Bilbao
42.6 -5.6 León
43.4 -8.4 A Coruña/La Corogne
37.4 -6.0 Seville/Séville
36.7 -4.4 Málaga/Malaga
37.2 -3.6 Granada/Grenade
38.7 -9.1 Lisbon/Lisbonne
41.1 -8.6 Porto
36.1 -5.4 Gibraltar
28.1 -15.4 Las Palmas
55.8 37.6 Moscow/Moscou
59.9 30.3 Saint Petersburg/Saint-Pétersbourg
58.5 31.3 Novgorod
54.8 32.0 Smolensk
51.7 36.2 Kursk/Koursk
51.7 39.2 Voronezh/Voronej
54.2 37.6 Tula/Toula
56.3 44.0 Nizhny Novgorod/Nijni Novgorod
57.6 39.9 Yaroslavl/Iaroslavl
55.8 49.1 Kazan
53.2 50.2 Samara
51.5 46.0 Saratov
48.7 44.5 Volgograd
47.2 39.7 Rostov
45.0 39.0 Krasnodar
46.3 48.0 Astrakhan
43.3 45.7 Grozny
43.6 39.7 Sochi/Sotchi
64.5 40.5 Arkhangelsk
69.0 33.1 Murmansk/Mourmansk
61.8 34.3 Petrozavodsk
59.2 39.9 Vologda
61.7 50.8 Syktyvkar
58.0 56.2 Perm
54.7 56.0 Ufa/Oufa
51.8 55.1 Orenburg/Orenbourg
56.8 60.6 Yekaterinburg/Iekaterinbourg
55.2 61.4 Chelyabinsk/Tcheliabinsk
57.2 65.5 Tyumen/Tioumen
55.0 73.4 Omsk
61.3 73.4 Surgut/Sourgout
67.5 64.1 Vorkuta/Vorkouta
66.5 66.6 Salekhard
69.3 88.2 Norilsk
55.0 82.9 Novosibirsk/Novossibirsk
56.5 85.0 Tomsk
56.0 92.9 Krasnoyarsk/Krasnoïarsk
58.5 92.2 Yeniseysk/Ienisseïsk
52.3 104.3 Irkutsk/Irkoutsk
56.1 101.6 Bratsk
51.8 107.6 Ulan-Ude/Oulan-Oude
52.0 113.5 Chita/Tchita
62.0 129.7 Yakutsk/Iakoutsk
71.6 128.9 Tiksi
67.6 133.4 Verkhoyansk/Verkhoïansk
59.6 150.8 Magadan
50.3 127.5 Blagoveshchensk/Blagovechtchensk
48.5 135.1 Khabarovsk
43.1 131.9 Vladivostok
47.0 142.7 Yuzhno-Sakhalinsk/Ioujno-Sakhalinsk
53.0 158.7 Petropavlovsk
64.7 177.5 Anadyr
41.0 29.0 Istanbul
39.9 32.9 Ankara
38.4 27.1 Izmir
36.9 30.7 Antalya
37.0 35.3 Adana
41.0 39.7 Trabzon/Trébizonde
39.9 41.3 Erzurum/Erzeroum
38.7 35.5 Kayseri
37.9 40.2 Diyarbakır
41.7 44.8 Tbilisi/Tbilissi
40.2 44.5 Yerevan/Erevan
40.4 49.9 Baku/Bakou
33.5 36.3 Damascus/Damas
36.2 37.2 Aleppo/Alep
34.7 36.7 Homs
34.6 38.3 Palmyra/Palmyre
33.9 35.5 Beirut/Beyrouth
31.8 35.2 Jerusalem/Jérusalem
32.8 35.0 Haifa/Haïfa
31.5 34.5 Gaza
31.9 35.9 Amman
29.5 35.0 Aqaba
33.3 44.4 Baghdad/Bagdad
36.3 43.1 Mosul/Mossoul
30.5 47.8 Basra/Bassorah
35.5 44.4 Kirkuk/Kirkouk
29.4 48.0 Kuwait City/Koweït
24.7 46.7 Riyadh/Riyad
21.5 39.2 Jeddah/Djeddah
24.5 39.6 Medina/Médine
27.5 41.7 Ha'il/Haïl
28.4 36.6 Tabuk/Tabouk
26.4 50.1 Dammam
25.3 51.5 Doha
24.5 54.4 Abu Dhabi/Abou Dabi
25.2 55.3 Dubai/Dubaï
23.6 58.4 Muscat/Mascate
17.0 54.1 Salalah
15.4 44.2 Sanaa
12.8 45.0 Aden
15.9 48.8 Shibam/Chibam
14.8 42.9 Hodeidah/Hodeïda
35.7 51.4 Tehran/Téhéran
32.7 51.7 Isfahan/Ispahan
38.1 46.3 Tabriz
36.3 59.6 Mashhad/Mechhed
29.6 52.5 Shiraz/Chiraz
30.3 57.1 Kerman
31.3 48.7 Ahvaz
27.2 56.3 Bandar Abbas
29.5 60.9 Zahedan
34.3 47.1 Kermanshah
38.0 58.4 Ashgabat/Achgabat
37.6 61.8 Merv
40.0 53.0 Türkmenbaşy
39.7 64.4 Bukhara/Boukhara
39.7 67.0 Samarkand/Samarcande
41.3 69.2 Tashkent/Tachkent
42.5 59.6 Nukus/Noukous
38.6 68.8 Dushanbe/Douchanbé
42.9 74.6 Bishkek/Bichkek
43.3 76.9 Almaty
51.2 71.4 Astana
49.8 73.1 Karaganda
47.1 51.9 Atyrau/Atyraou
43.7 51.2 Aktau/Aktaou
50.3 57.2 Aktobe
44.8 65.5 Kyzylorda
46.8 75.0 Balkhash/Balkhach
50.4 80.2 Semey/Semeï
34.5 69.2 Kabul/Kaboul
31.6 65.7 Kandahar
34.3 62.2 Herat/Hérat
36.7 67.1 Mazar-i-Sharif/Mazar-e-Charif
33.7 73.1 Islamabad
31.5 74.3 Lahore
24.9 67.0 Karachi
30.2 67.0 Quetta
34.0 71.5 Peshawar
30.2 71.5 Multan
25.1 62.3 Gwadar
34.1 74.8 Srinagar
28.6 77.2 Delhi
26.9 75.8 Jaipur
27.2 78.0 Agra
26.8 80.9 Lucknow
25.3 83.0 Varanasi/Bénarès
25.6 85.1 Patna
23.0 72.6 Ahmedabad
23.3 77.4 Bhopal
21.1 79.1 Nagpur
19.1 72.9 Mumbai/Bombay
18.5 73.9 Pune
17.4 78.5 Hyderabad
22.6 88.4 Kolkata/Calcutta
20.3 85.8 Bhubaneswar
17.7 83.2 Visakhapatnam
13.1 80.3 Chennai/Madras
13.0 77.6 Bengaluru/Bangalore
15.3 74.0 Goa
9.9 76.3 Kochi/Cochin
26.1 91.7 Guwahati
6.9 79.9 Colombo
9.7 80.0 Jaffna
27.7 85.3 Kathmandu/Katmandou
27.5 89.6 Thimphu/Thimphou
23.8 90.4 Dhaka/Dacca
22.3 91.8 Chittagong
16.8 96.2 Yangon/Rangoun
22.0 96.1 Mandalay
20.1 92.9 Sittwe
13.8 100.5 Bangkok
18.8 99.0 Chiang Mai
16.4 102.8 Khon Kaen
7.0 100.5 Hat Yai
18.0 102.6 Vientiane
19.9 102.1 Luang Prabang
11.6 104.9 Phnom Penh
13.4 103.9 Angkor
21.0 105.8 Hanoi/Hanoï
16.5 107.6 Huế/Hué
16.1 108.2 Da Nang
10.8 106.7 Saigon/Saïgon
3.1 101.7 Kuala Lumpur
5.4 100.3 Penang
1.3 103.8 Singapore/Singapour
1.6 110.3 Kuching
6.0 116.1 Kota Kinabalu
-6.2 106.8 Jakarta
-7.3 112.7 Surabaya
3.6 98.7 Medan
5.6 95.3 Banda Aceh
-3.0 104.8 Palembang
-0.9 100.4 Padang
-0.5 117.1 Samarinda
0.0 109.3 Pontianak
-5.1 119.4 Makassar
1.5 124.8 Manado
-8.7 115.2 Denpasar
-10.2 123.6 Kupang
-8.6 125.6 Dili
-3.7 128.2 Ambon
-0.9 131.3 Sorong
-2.5 140.7 Jayapura
14.6 121.0 Manila/Manille
10.3 123.9 Cebu
7.1 125.6 Davao
16.4 120.6 Baguio
25.0 121.6 Taipei
22.6 120.3 Kaohsiung
39.9 116.4 Beijing/Pékin
39.1 117.2 Tianjin
31.2 121.5 Shanghai
32.1 118.8 Nanjing/Nankin
30.6 114.3 Wuhan
30.3 120.2 Hangzhou
26.1 119.3 Fuzhou
28.2 113.0 Changsha
23.1 113.3 Guangzhou/Canton
22.3 114.2 Hong Kong
20.0 110.3 Haikou
22.8 108.3 Nanning
25.0 102.7 Kunming
26.6 106.7 Guiyang
29.6 106.6 Chongqing
30.7 104.1 Chengdu
34.3 108.9 Xi'an
34.7 113.6 Zhengzhou
36.7 117.0 Jinan
36.1 120.4 Qingdao
37.9 112.5 Taiyuan
40.8 111.7 Hohhot
41.8 123.4 Shenyang
43.9 125.3 Changchun
45.8 126.6 Harbin
49.2 119.7 Hailar
38.9 121.6 Dalian
36.1 103.8 Lanzhou
36.6 101.8 Xining
40.1 94.7 Dunhuang
43.8 87.6 Ürümqi
39.5 76.0 Kashgar/Kachgar
37.1 79.9 Hotan
41.7 82.9 Kucha/Koutcha
29.7 91.1 Lhasa/Lhassa
31.5 92.1 Nagqu
32.5 80.1 Shiquanhe
31.1 97.2 Chamdo
36.4 94.9 Golmud
47.9 106.9 Ulaanbaatar/Oulan-Bator
48.0 91.6 Khovd
43.6 104.4 Dalanzadgad
48.1 114.5 Choibalsan
37.6 127.0 Seoul/Séoul
35.2 129.1 Busan
39.0 125.8 Pyongyang
41.8 129.8 Chongjin
35.7 139.7 Tokyo
34.7 135.5 Osaka
35.0 135.8 Kyoto
35.2 136.9 Nagoya
34.4 132.5 Hiroshima
33.6 130.4 Fukuoka
32.7 129.9 Nagasaki
38.3 140.9 Sendai
43.1 141.4 Sapporo
36.6 136.7 Kanazawa
30.0 31.2 Cairo/Le Caire
31.2 29.9 Alexandria/Alexandrie
31.3 32.3 Port Said/Port-Saïd
25.7 32.6 Luxor/Louxor
24.1 32.9 Aswan/Assouan
27.2 31.2 Asyut/Assiout
29.2 25.5 Siwa
25.4 29.0 Mut/Mout
32.9 13.2 Tripoli
32.1 20.1 Benghazi
32.1 24.0 Tobruk/Tobrouk
31.2 16.6 Sirte/Syrte
27.0 14.4 Sabha/Sebha
24.2 23.3 Kufra/Koufra
30.1 9.5 Ghadames/Ghadamès
36.8 10.2 Tunis
34.7 10.8 Sfax
33.9 8.1 Tozeur
32.9 10.5 Tataouine
35.8 10.6 Sousse
36.8 3.1 Algiers/Alger
35.7 -0.6 Oran
36.4 6.6 Constantine
34.9 5.7 Biskra
32.5 3.7 Ghardaïa
31.9 5.3 Ouargla
31.6 -2.2 Béchar
27.9 -0.3 Adrar
27.2 2.5 In Salah
22.8 5.5 Tamanrasset
24.6 9.5 Djanet
27.7 -8.1 Tindouf
33.6 -7.6 Casablanca
34.0 -6.8 Rabat
31.6 -8.0 Marrakesh/Marrakech
34.0 -5.0 Fez/Fès
35.8 -5.8 Tangier/Tanger
35.2 -3.9 Al Hoceima
35.2 -2.9 Nador
30.4 -9.6 Agadir
27.2 -13.2 Laayoune/Laâyoune
23.7 -15.9 Dakhla
18.1 -16.0 Nouakchott
20.9 -17.0 Nouadhibou
20.5 -13.0 Atar
16.6 -7.3 Néma
14.7 -17.5 Dakar
16.0 -16.5 Saint-Louis
13.8 -13.7 Tambacounda
13.5 -16.6 Banjul
11.9 -15.6 Bissau
9.6 -13.6 Conakry
10.4 -9.3 Kankan
8.5 -13.2 Freetown
6.3 -10.8 Monrovia
12.6 -8.0 Bamako
14.5 -4.2 Mopti
16.8 -3.0 Timbuktu/Tombouctou
16.3 0.0 Gao
18.4 1.4 Kidal
22.7 -4.0 Taoudenni/Taoudéni
5.3 -4.0 Abidjan
7.7 -5.0 Bouaké
12.4 -1.5 Ouagadougou
11.2 -4.3 Bobo-Dioulasso
5.6 -0.2 Accra
6.7 -1.6 Kumasi/Koumassi
9.4 -0.8 Tamale
6.1 1.2 Lomé
6.4 2.4 Cotonou
13.5 2.1 Niamey
17.0 8.0 Agadez
13.8 9.0 Zinder
18.7 12.9 Bilma
6.5 3.4 Lagos
9.1 7.4 Abuja
12.0 8.5 Kano
11.8 13.2 Maiduguri
6.3 5.6 Benin City
4.8 7.0 Port Harcourt
13.1 5.2 Sokoto
3.9 11.5 Yaoundé
4.1 9.7 Douala
9.3 13.4 Garoua
12.1 15.0 N'Djamena/N'Djaména
13.8 20.8 Abéché
17.9 19.1 Faya
21.3 17.0 Bardaï
9.1 18.4 Sarh
4.4 18.6 Bangui
6.5 22.0 Bria
0.4 9.5 Libreville
-1.6 13.6 Franceville
-4.3 15.3 Brazzaville
-4.4 15.4 Kinshasa
1.6 16.1 Ouésso
0.5 25.2 Kisangani
0.0 18.3 Mbandaka
-5.9 22.4 Kananga
-11.7 27.5 Lubumbashi
-1.7 29.2 Goma
2.8 27.6 Isiro
15.6 32.5 Khartoum
19.6 37.2 Port Sudan/Port-Soudan
13.6 25.3 El Fasher/El Facher
13.2 30.2 El Obeid
19.2 30.5 Dongola
11.8 34.4 Ad-Damazin
4.9 31.6 Juba/Djouba
7.7 28.0 Wau/Waou
9.5 31.7 Malakal
9.0 38.7 Addis Ababa/Addis-Abeba
12.6 37.5 Gondar
9.3 42.1 Harar
7.7 36.8 Jimma
13.5 39.5 Mekele
15.3 38.9 Asmara
11.6 43.1 Djibouti
9.6 44.1 Hargeisa
2.0 45.3 Mogadishu/Mogadiscio
-0.4 42.5 Kismayo
8.4 48.5 Garowe/Garoowe
11.3 49.2 Bosaso/Bosasso
-1.3 36.8 Nairobi
-4.0 39.7 Mombasa
3.1 35.6 Lodwar
0.3 32.6 Kampala
-1.9 30.1 Kigali
-6.8 39.3 Dar es Salaam/Dar es Salam
-6.2 35.7 Dodoma
-2.5 32.9 Mwanza
-8.9 33.5 Mbeya
-6.2 39.2 Zanzibar
-8.8 13.2 Luanda
-12.8 15.7 Huambo
-15.0 13.5 Lubango
-9.5 16.3 Malanje
-11.8 19.9 Luena
-15.4 28.3 Lusaka
-12.8 28.2 Kitwe
-17.9 25.9 Livingstone
-17.8 31.1 Harare
-20.2 28.6 Bulawayo
-14.0 33.8 Lilongwe
-26.0 32.6 Maputo
-19.8 34.8 Beira
-15.1 39.3 Nampula
-16.2 33.6 Tete
-22.6 17.1 Windhoek
-22.7 14.5 Swakopmund
-26.6 15.2 Lüderitz
-19.6 18.1 Grootfontein
-24.7 25.9 Gaborone
-20.0 23.4 Maun
-25.7 28.2 Pretoria
-26.2 28.0 Johannesburg
-29.1 26.2 Bloemfontein
-28.7 24.8 Kimberley
-28.5 21.3 Upington
-29.9 31.0 Durban
-34.0 25.6 Port Elizabeth
-33.9 18.4 Cape Town/Le Cap
-18.9 47.5 Antananarivo
-18.1 49.4 Toamasina
-23.4 43.7 Toliara
-12.3 49.3 Antsiranana
-20.2 57.5 Port Louis/Port-Louis
61.2 -149.9 Anchorage
64.8 -147.7 Fairbanks
58.3 -134.4 Juneau
71.3 -156.8 Utqiagvik
64.5 -165.4 Nome
57.8 -152.4 Kodiak
60.7 -135.1 Whitehorse
64.1 -139.4 Dawson
68.4 -133.7 Inuvik
62.5 -114.4 Yellowknife
63.7 -68.5 Iqaluit
69.1 -105.1 Cambridge Bay
74.7 -94.8 Resolute
62.8 -92.1 Rankin Inlet
58.8 -94.2 Churchill
49.3 -123.1 Vancouver
53.9 -122.7 Prince George
53.5 -113.5 Edmonton
51.0 -114.1 Calgary
58.7 -111.1 Fort Chipewyan
52.1 -106.7 Saskatoon
50.4 -104.6 Regina
49.9 -97.1 Winnipeg
48.4 -89.2 Thunder Bay
43.7 -79.4 Toronto
45.4 -75.7 Ottawa
45.5 -73.6 Montreal/Montréal
46.8 -71.2 Quebec City/Québec
48.5 -81.3 Timmins
53.8 -78.9 Chisasibi
58.1 -68.4 Kuujjuaq
54.8 -66.8 Schefferville
53.3 -60.4 Goose Bay
44.6 -63.6 Halifax
47.6 -52.7 St. John's/Saint-Jean
64.2 -51.7 Nuuk
69.2 -51.1 Ilulissat
77.5 -69.2 Qaanaaq
65.6 -37.6 Tasiilaq
70.5 -22.0 Ittoqqortoormiit
60.7 -46.0 Qaqortoq
47.6 -122.3 Seattle
45.5 -122.7 Portland
43.6 -116.2 Boise
47.7 -117.4 Spokane
37.8 -122.4 San Francisco
34.1 -118.2 Los Angeles
32.7 -117.2 San Diego
36.2 -115.1 Las Vegas
39.5 -119.8 Reno
40.8 -111.9 Salt Lake City
33.4 -112.1 Phoenix
35.1 -106.6 Albuquerque
31.8 -106.5 El Paso
39.7 -105.0 Denver
46.6 -112.0 Helena
45.8 -108.5 Billings
42.8 -106.3 Casper
46.8 -100.8 Bismarck
44.1 -103.2 Rapid City
41.3 -95.9 Omaha
39.1 -94.6 Kansas City
37.7 -97.3 Wichita
35.5 -97.5 Oklahoma City
35.2 -101.8 Amarillo
32.8 -96.8 Dallas
29.8 -95.4 Houston
29.4 -98.5 San Antonio
30.0 -90.1 New Orleans/La Nouvelle-Orléans
35.1 -90.0 Memphis
38.6 -90.2 St. Louis/Saint-Louis
45.0 -93.3 Minneapolis
41.9 -87.6 Chicago
42.3 -83.0 Detroit
39.1 -84.5 Cincinnati
36.2 -86.8 Nashville
33.7 -84.4 Atlanta
32.3 -90.2 Jackson
32.8 -79.9 Charleston
30.3 -81.7 Jacksonville
28.5 -81.4 Orlando
25.8 -80.2 Miami
35.8 -78.6 Raleigh
37.5 -77.4 Richmond
38.9 -77.0 Washington
40.0 -75.2 Philadelphia/Philadelphie
40.4 -80.0 Pittsburgh
40.7 -74.0 New York
42.4 -71.1 Boston
42.9 -78.9 Buffalo
44.8 -68.8 Bangor
21.3 -157.9 Honolulu
32.5 -117.0 Tijuana
29.1 -111.0 Hermosillo
28.6 -106.1 Chihuahua
24.1 -110.3 La Paz
25.7 -100.3 Monterrey
25.5 -103.4 Torreón
23.2 -106.4 Mazatlán
20.7 -103.3 Guadalajara
19.4 -99.1 Mexico City/Mexico
19.2 -96.1 Veracruz
16.9 -99.9 Acapulco
17.1 -96.7 Oaxaca
21.0 -89.6 Mérida
21.2 -86.8 Cancún
14.6 -90.5 Guatemala City/Guatemala
17.3 -88.8 Belmopan
14.1 -87.2 Tegucigalpa
13.7 -89.2 San Salvador
12.1 -86.3 Managua
9.9 -84.1 San José
9.0 -79.5 Panama City/Panama
23.1 -82.4 Havana/La Havane
20.0 -75.8 Santiago de Cuba
18.0 -76.8 Kingston
18.5 -72.3 Port-au-Prince
18.5 -69.9 Santo Domingo/Saint-Domingue
18.5 -66.1 San Juan
10.7 -61.5 Port of Spain/Port-d'Espagne
4.7 -74.1 Bogotá/Bogota
6.2 -75.6 Medellín
3.4 -76.5 Cali
10.4 -75.5 Cartagena/Carthagène
4.1 -73.6 Villavicencio
-4.2 -69.9 Leticia
10.5 -66.9 Caracas
10.7 -71.6 Maracaibo
8.1 -63.5 Ciudad Bolívar
5.7 -67.6 Puerto Ayacucho
6.8 -58.2 Georgetown
5.9 -55.2 Paramaribo
4.9 -52.3 Cayenne
-0.2 -78.5 Quito
-2.2 -79.9 Guayaquil
-3.7 -73.2 Iquitos
-5.2 -80.6 Piura
-8.1 -79.0 Trujillo
-12.0 -77.0 Lima
-13.5 -72.0 Cusco/Cuzco
-16.4 -71.5 Arequipa
-16.5 -68.1 La Paz
-17.8 -63.2 Santa Cruz
-14.8 -64.9 Trinidad
-20.5 -66.8 Uyuni
-3.1 -60.0 Manaus
2.8 -60.7 Boa Vista
-1.5 -48.5 Belém
0.0 -51.1 Macapá
-2.4 -54.7 Santarém
-5.5 -47.5 Imperatriz
-2.5 -44.3 São Luís
-3.7 -38.5 Fortaleza
-8.1 -34.9 Recife
-13.0 -38.5 Salvador
-5.1 -42.8 Teresina
-10.2 -48.3 Palmas
-15.8 -47.9 Brasília/Brasilia
-16.7 -49.3 Goiânia
-15.6 -56.1 Cuiabá
-8.8 -63.9 Porto Velho
-10.0 -67.8 Rio Branco
-6.2 -57.8 Jacareacanga
-20.4 -54.6 Campo Grande
-19.9 -43.9 Belo Horizonte
-22.9 -43.2 Rio de Janeiro
-23.5 -46.6 São Paulo
-25.4 -49.3 Curitiba
-30.0 -51.2 Porto Alegre
-25.3 -57.6 Asunción/Asuncion
-22.4 -60.0 Filadelfia
-34.9 -56.2 Montevideo
-34.6 -58.4 Buenos Aires
-31.4 -64.2 Córdoba
-32.9 -60.7 Rosario
-26.8 -65.2 Tucumán
-24.8 -65.4 Salta
-32.9 -68.8 Mendoza
-38.7 -62.3 Bahía Blanca
-39.0 -68.1 Neuquén
-43.3 -65.1 Rawson
-45.9 -67.5 Comodoro Rivadavia
-51.6 -69.2 Río Gallegos
-54.8 -68.3 Ushuaia
-51.7 -57.9 Stanley
-18.5 -70.3 Arica
-23.6 -70.4 Antofagasta
-29.9 -71.3 La Serena
-33.4 -70.7 Santiago
-36.8 -73.0 Concepción
-41.5 -72.9 Puerto Montt
-53.2 -70.9 Punta Arenas
-33.9 151.2 Sydney
-37.8 145.0 Melbourne
-35.3 149.1 Canberra
-27.5 153.0 Brisbane
-34.9 138.6 Adelaide/Adélaïde
-32.0 115.9 Perth
-12.5 130.8 Darwin
-23.7 133.9 Alice Springs
-16.9 145.8 Cairns
-19.3 146.8 Townsville
-20.7 139.5 Mount Isa
-18.0 122.2 Broome
-20.3 118.6 Port Hedland
-30.7 121.5 Kalgoorlie
-32.0 141.5 Broken Hill
-31.5 131.8 Yalata
-14.5 132.3 Katherine
-42.9 147.3 Hobart
-36.8 174.8 Auckland
-41.3 174.8 Wellington
-43.5 172.6 Christchurch
-45.9 170.5 Dunedin
-9.4 147.2 Port Moresby
-6.7 147.0 Lae
-6.1 141.3 Kiunga
-18.1 178.4 Suva
-22.3 166.5 Nouméa
-9.4 160.0 Honiara
-17.7 168.3 Port Vila/Port-Vila
`;

/** Name after "Battle of" / "Bataille", its little word included. */
export const SEAS = `
56.0 3.0 the North Sea/de la mer du Nord
50.2 -1.5 the Channel/de la Manche
45.5 -5.0 the Bay of Biscay/du golfe de Gascogne
53.5 -5.3 the Irish Sea/de la mer d'Irlande
60.5 -1.3 Shetland/des Shetland
66.5 5.0 the Norwegian Sea/de la mer de Norvège
73.0 36.0 the Barents Sea/de la mer de Barents
57.5 19.5 the Baltic/de la Baltique
62.5 19.5 the Gulf of Bothnia/du golfe de Botnie
57.0 11.3 the Kattegat/du Kattegat
35.9 -6.5 Trafalgar/de Trafalgar
36.6 -2.5 Alboran/de la mer d'Alboran
39.5 5.0 the Balearics/des Baléares
42.5 7.0 the Ligurian Sea/de la mer de Ligurie
39.8 12.5 the Tyrrhenian Sea/de la mer Tyrrhénienne
37.2 11.4 Cape Bon/du cap Bon
34.5 14.5 the Gulf of Sidra/du golfe de Syrte
43.0 15.3 the Adriatic/de l'Adriatique
37.8 18.8 the Ionian Sea/de la mer Ionienne
38.0 25.3 the Aegean/de la mer Égée
33.8 27.5 Crete/de la Crète
33.8 33.0 the Levant/du Levant
43.3 34.0 the Black Sea/de la mer Noire
42.0 50.8 the Caspian/de la Caspienne
27.0 34.8 Sinai/du Sinaï
20.0 38.5 the Red Sea/de la mer Rouge
12.6 47.5 the Gulf of Aden/du golfe d'Aden
26.8 51.5 the Gulf/du Golfe
26.3 56.6 Hormuz/d'Ormuz
18.0 63.0 the Arabian Sea/de la mer d'Arabie
12.0 88.0 the Bay of Bengal/du golfe du Bengale
5.0 74.0 the Maldives/des Maldives
-18.0 41.5 the Mozambique Channel/du canal du Mozambique
-6.0 60.0 the Seychelles/des Seychelles
-20.0 75.0 the Indian Ocean/de l'océan Indien
-37.0 20.0 the Cape/du Cap
4.0 98.5 Malacca/de Malacca
9.5 102.5 the Gulf of Thailand/du golfe de Thaïlande
12.0 113.5 the South China Sea/de la mer de Chine
24.2 119.6 the Taiwan Strait/du détroit de Taïwan
29.0 125.0 the East China Sea/de la mer de Chine orientale
36.0 123.5 the Yellow Sea/de la mer Jaune
40.0 134.5 the Sea of Japan/de la mer du Japon
34.6 129.2 Tsushima/de Tsushima
54.0 149.5 the Sea of Okhotsk/de la mer d'Okhotsk
17.5 131.0 the Philippine Sea/de la mer des Philippines
10.7 125.8 Leyte/de Leyte
-5.0 112.0 the Java Sea/de la mer de Java
-5.5 127.0 the Banda Sea/de la mer de Banda
3.5 122.0 the Celebes Sea/de la mer de Célèbes
-10.5 134.0 the Arafura Sea/de la mer d'Arafura
-17.0 152.0 the Coral Sea/de la mer de Corail
-39.0 160.0 the Tasman Sea/de la mer de Tasman
-34.0 130.0 the Great Australian Bight/de la Grande Baie australienne
-15.0 115.0 Timor/de Timor
28.0 -177.0 Midway/de Midway
58.0 -178.0 the Bering Sea/de la mer de Béring
52.0 -170.0 the Aleutians/des Aléoutiennes
56.5 -145.0 the Gulf of Alaska/du golfe d'Alaska
40.0 -135.0 the Pacific/du Pacifique
21.0 -120.0 the Pacific/du Pacifique
0.0 -120.0 the Pacific/du Pacifique
-20.0 -100.0 the South Pacific/du Pacifique Sud
-45.0 -95.0 the South Pacific/du Pacifique Sud
-20.0 -150.0 Polynesia/de la Polynésie
5.0 170.0 Micronesia/de la Micronésie
35.0 160.0 the Pacific/du Pacifique
-0.8 -89.5 the Galápagos/des Galápagos
7.0 -80.5 Panama/de Panama
25.0 -90.5 the Gulf of Mexico/du golfe du Mexique
24.0 -80.8 Florida/de la Floride
15.0 -75.0 the Caribbean/des Caraïbes
15.0 -58.5 the Antilles/des Antilles
26.0 -62.0 the Sargasso Sea/de la mer des Sargasses
32.0 -65.0 Bermuda/des Bermudes
41.0 -66.0 Nantucket/de Nantucket
45.0 -50.0 Newfoundland/de Terre-Neuve
48.0 -61.5 the Saint Lawrence/du Saint-Laurent
60.0 -86.0 Hudson Bay/de la baie d'Hudson
58.5 -55.0 the Labrador Sea/de la mer du Labrador
70.0 -65.0 Baffin Bay/de la baie de Baffin
66.5 -27.5 the Denmark Strait/du détroit du Danemark
50.0 -30.0 the Atlantic/de l'Atlantique
35.0 -40.0 the Atlantic/de l'Atlantique
38.0 -27.0 the Azores/des Açores
30.0 -17.5 the Canaries/des Canaries
16.0 -23.0 Cape Verde/du Cap-Vert
2.0 -30.0 the Equator/de l'équateur
2.0 3.0 the Gulf of Guinea/du golfe de Guinée
-10.0 -5.0 Ascension/de l'Ascension
-20.0 -25.0 the South Atlantic/de l'Atlantique Sud
-35.5 -55.0 the Río de la Plata/du Río de la Plata
-51.0 -60.0 the Falklands/des Malouines
-45.0 -40.0 the South Atlantic/de l'Atlantique Sud
-58.0 -65.0 Cape Horn/du cap Horn
76.0 -10.0 the Greenland Sea/de la mer du Groenland
77.0 70.0 the Kara Sea/de la mer de Kara
75.0 130.0 the Laptev Sea/de la mer de Laptev
71.0 -140.0 the Beaufort Sea/de la mer de Beaufort
`;
