# Abläufe — what the family sees these apps do

Every program of the household writes down its behaviour as numbered
scenarios („Abläufe“, owner 2026-11-12), in plain German, as the family or
the owner would tell it: what they see and do, not how the code does it.
Each scenario is proven by at least one test that names its id;
`scripts/ablaeufe.py` fails CI otherwise.

The format: a heading that starts with the id and one sentence, then two to
five short lines Wenn/Dann (also „Und“). The id is `<PREFIX>-<n>`, one
prefix per repo, numbers never reused. A test names it in a comment or its
name: `// Ablauf A-1` (`# Ablauf A-1, A-2` for several, `ablauf:A-1` in a
test title).

```
### A-1 Ein Satz, was passiert
Wenn jemand …
Dann sieht er …
```

A feature PR adds or changes its scenario and the test naming it. A
scenario no test proves yet is in `scripts/ablaeufe-baseline.txt`, which
only shrinks (laib's `docs/ABLAEUFE.md` is the example).

## Die Apps

### A-1 Die Werkstatt schickt einen Lauf, die Seite zeigt ihn
Wenn die Werkstatt nach einer Aufgabe oder am Ende eines Laufs den Lauf mit ihrem Schlüssel schickt,
Dann steht er auf der Seite Modelltest mit seinen Punkten,
Und schickt sie denselben Lauf noch einmal, ersetzt der neue den alten.

### A-2 Ohne den Schlüssel wird nichts gespeichert
Wenn jemand ohne den richtigen Schlüssel einen Lauf oder einen Fortschritt schickt, oder etwas, das kein Lauf ist,
Dann lehnt die Seite ab und speichert nichts.

### A-3 Was gerade läuft, in einer Zeile
Wenn ein Modelltest läuft, aus dem Plan oder von Hand gestartet,
Dann sieht ein Admin oben auf der Übersicht, vor allen Ergebnissen, eine Zeile „Läuft: Modell · Sammlung k/n · seit wann“, und ein Tipp darauf öffnet ihre Karte auf dem Auftragsbrett,
Und die Zeit zählt weiter, die Zeile erneuert sich von selbst,
Und läuft eine Aufgabe länger als eine Stunde, steht dahinter „hängt wohl“,
Und läuft nichts, wartet nichts und schlug nichts fehl, steht dort nichts.

### A-4 Nur ehrliche Zahlen, kurz
Wenn Läufe da sind,
Dann zeigt die Übersicht je Aufgabensammlung nur Tests, die alle Aufgaben ihrer heutigen Fassung gelöst haben und deren Aufgaben alle bewertet sind, je Modell und Einstellung den neuesten, mit Prozent; wie viele Aufgaben es sind, steht an der Sammlung,
Und sichtbar sind je Sammlung die besten Modelle der Box und Claude zum Vergleich, die übrigen hinter „+ k weitere“,
Und ein Spiel zählt nur, wenn es mit seinem Kern als Tor bewertet wurde, und nur mit der Aufgabenstellung und dem Prüfer von heute,
Und ältere Fassungen, halbe Läufe, Aufgaben mit Fehler oder ohne Bewertung zählen nicht; wie viele Tests so wegfallen, steht unter „Wie gezählt wird“.

### A-5 Was wartet
Wenn Tests geplant sind oder ein Befehl nach dem laufenden noch weitere Modelle hat,
Dann stehen ihre Modelle in ihrer Reihenfolge in einer Zeile unter dem laufenden („danach: …“, ohne laufenden Test „Geplant: …“), mehr als drei als „+k“.

### A-6 Was in den letzten 24 Stunden fehlschlug
Wenn ein Test in den letzten 24 Stunden abbrach, eine Aufgabe mit Fehler endete oder die Werkstatt ihn ablehnte,
Dann steht der neueste in einer Zeile „Fehler: Modell, Sammlung, Uhrzeit, Grund in höchstens sechs Worten“, dahinter wie viele weitere,
Und ein Test, der gut endete, steht dort nicht,
Und ein alter Link auf die frühere Unterseite oder einen einzelnen Lauf führt zur Übersicht.

### A-7 Nur mit Anmeldung
Wenn jemand die Seite nicht über die Anmeldung der Box öffnet,
Dann bekommt er nichts zu sehen; die Links bleiben unter /modelltest/, und die Seite lädt nichts von außen.

### A-17 Ein Test startet jetzt, nicht erst nachts
Wenn ein Admin auf „Tests planen“ Modelle antippt und „Jetzt starten“ drückt,
Dann zeigt der Knopf sofort „Startet …“, die Übersicht oben „Startet gleich: Modell · Sammlung …“ und, solange etwas anderes läuft oder die Grafikkarte belegt ist, warum es noch wartet,
Und die Werkstatt beginnt in der nächsten Minute, sobald kein anderer Test läuft, in der Reihenfolge, in der er die Modelle angetippt hat; dann steht dort „Läuft: …“, am Ende „fertig“ oder der Fehler mit seinem Satz,
Und hat die Werkstatt seit drei Minuten nicht nachgesehen, sagt die Zeile das; der Test bleibt vorgemerkt.

### A-18 Alle Gruppen auf einmal
Wenn ein Admin bei „Welche Aufgaben?“ „Alle Gruppen“ wählt,
Dann wird je Modell jede Sammlung ein eigener Test (Einfach, Echte Fälle, Knifflig, Im Netz, Im Haus, Spiele), in dieser Reihenfolge.

### A-19 Ein Modell von der Box entfernen
Wenn ein Admin bei einem Modell „Entfernen“ tippt und die eine Rückfrage bestätigt,
Dann legt die Werkstatt eine Karte in Laibs Inbox an, und die Seite zeigt „Wartet auf deine Freigabe (Karte #N)“; das Modell des Haushalts hat keinen solchen Knopf,
Und nach dem Ja verschwindet das Modell aus der Liste, seine Testergebnisse bleiben mit „nicht mehr auf der Box“,
Und lehnt er die Karte ab, steht das als Fehler da, und das Modell bleibt wählbar.

### A-8 Die Werkstatt schickt ein Spiel, die Spielhalle zeigt es
Wenn die Werkstatt ein Spiel aus dem Modelltest bewertet hat und es mit ihrem Schlüssel schickt,
Dann steht es in der Spielhalle unter seinem Spiel, mit dem Modell, seinen Punkten und dem Tag, das beste zuerst (je Modell eine Karte, A-24),
Und schickt sie dasselbe Spiel noch einmal, ersetzt das neue das alte.

### A-9 Ohne den Schlüssel oder ohne Spiel wird nichts gespeichert
Wenn jemand ohne den richtigen Schlüssel etwas schickt, oder etwas, das kein Spiel ist,
Dann lehnt die Spielhalle ab und speichert nichts,
Und ist noch kein Spiel da, sagt die Seite, dass die Spiele nach dem nächsten Modelltest kommen.

### A-10 Die Spielhalle nur mit Anmeldung
Wenn jemand die Spielhalle nicht über die Anmeldung der Box öffnet,
Dann bekommt er weder die Liste noch ein Spiel zu sehen, und kein Spiel fragt ein Modell.

### A-11 Ein Spiel läuft abgeschirmt
Wenn jemand ein Spiel öffnet,
Dann läuft es in einem abgeschirmten Rahmen ohne Netz: es erreicht weder eine andere Seite der Box noch die Anmeldung,
Und nur seine Fragen an ./agent gehen über die Spielhalle hinaus, oben steht, wie viele Züge die KI gemacht hat.

### A-12 Die Seiten einer Voxel-Welt fragen das Haushaltsmodell mit
Wenn ein Agent in einer Voxel-Welt seinen nächsten Zug erfragt,
Dann antwortet das Haushaltsmodell, das ohnehin geladen ist, nebenher,
Und die Spielhalle nimmt dafür nie die Grafikkarte: der Bote und die Stimme antworten wie immer.

### A-13 Ohne freies Haushaltsmodell gibt es sofort den Standardzug
Wenn die Grafikkarte gerade für etwas anderes belegt ist, das Haushaltsmodell lädt oder nicht geladen ist, schon einen anderen Zug beantwortet, zu langsam ist oder etwas anderes antwortet,
Dann bekommt der Agent sofort den Standardzug „halten“ mit dem Grund, und das Spiel läuft weiter.

### A-14 Die Züge sind begrenzt
Wenn ein Zuschauer mehr als 20 Züge in der Minute erfragt, oder alle zusammen mehr als 60,
Dann werden die weiteren zum Standardzug, bis die Minute um ist.

### A-15 Ein Agent lernt im Spiel aus seinen Zügen
Wenn ein Agent einer Voxel-Welt seinen Zug erfragt und die Regeln, seine Lage und seine Merksätze von früher mitschickt,
Dann liest das Haushaltsmodell sie mit, und seine Antwort darf einen neuen Merksatz tragen: schlichter Text, höchstens 120 Zeichen,
Und einen längeren oder einen mit Zeichen wie < oder { lässt die Spielhalle weg; der Zug gilt trotzdem.

### A-16 Ein Spiel merkt sich etwas auf diesem Gerät
Wenn ein Spiel etwas in seinem Speicher ablegt (etwa die Merksätze seiner Agenten),
Dann findet es das beim nächsten Öffnen auf demselben Gerät wieder,
Und es erreicht dabei nur seinen eigenen Speicher, keinen eines anderen Spiels und nichts der Spielhalle.

### A-20 Ein gewünschtes Spiel steht oben unter „Gewünscht“
Wenn der Besitzer sich ein Spiel gewünscht hat („Bau mir ein Spiel …“) und die Werkstatt es gebaut, angespielt und mit ihrem Schlüssel geschickt hat,
Dann steht es in der Spielhalle zuoberst unter „Gewünscht“, mit seinem Namen, wer es gebaut hat, dem Tag und dem Wunsch, das neueste zuerst; darunter die Spiele aus dem Modelltest wie bisher,
Und schickt sie dasselbe Spiel noch einmal, ersetzt die neue Fassung die alte,
Und ist kein gewünschtes Spiel da, gibt es den Abschnitt nicht.

### A-21 Ein gewünschtes Spiel braucht einen schlichten Namen
Wenn die Werkstatt ein gewünschtes Spiel ohne Namen schickt, mit einem Namen über 80 Zeichen, einem Wunsch über 300 Zeichen oder mit Zeichen wie < oder { darin,
Dann lehnt die Spielhalle ab und speichert nichts.

### A-24 Je Spiel steht jedes Modell einmal da, mit seinem besten Lauf
Wenn ein Modell dasselbe Spiel in mehreren Modelltests gebaut hat,
Dann zeigt die Spielhalle unter dem Spiel eine Karte je Modell, mit seinem besten Lauf (bei gleichen Punkten dem neuesten), die besten zuerst und höchstens fünf,
Und darunter klappt „Alle N Läufe zeigen“ jeden Lauf knapp auf (Modell · Punkte · Tag), jeder spielbar,
Und ein gewünschtes Spiel, das die Werkstatt mehrmals gebaut hat, steht unter „Gewünscht“ einmal, in seiner neuesten Fassung,
Und kein Lauf wird gelöscht: jeder öffnet sich weiter unter seiner Adresse.

## Saugroboter ohne Cloud (bumper)

### A-22 Ein anderer Schlüssel macht neue Zertifikate, die alten bleiben aufgehoben
Wenn der Roboter mit den Zertifikaten des Cloud-Ersatzes nicht spricht und der Owner `KEY_TYPE` von ec auf rsa stellt (oder zurück),
Dann macht der Cloud-Ersatz beim nächsten Start neue Zertifikate mit dieser Art Schlüssel, und die alten liegen daneben in einem Ordner `alt-…`,
Und bleibt die Art gleich, bleiben die Zertifikate, wie sie sind,
Und bei einer anderen Angabe als ec oder rsa startet er nicht und sagt, warum; kein Schlüssel steht je im Protokoll.

### A-23 Nach dem Saugen holt die Box die WLAN-Karte des Roboters
Wenn der Saugroboter fertig gesaugt hat (oder die Box ihn neu kennt und noch keine WLAN-Karte hat),
Dann fragt die Box ihn nach der Karte, auf der er beim Saugen das WLAN gemessen hat, und hebt sie auf, eingeteilt in gut, mittel und schwach,
Und Homes bekommt sie nur mit seinem Schlüssel; solange es keine gibt, sagt die Box „noch nicht gemessen“,
Und antwortet der Roboter nicht oder lehnt ab, bleibt die alte Karte, und das Protokoll sagt, woran es lag.

### A-77 Die Box merkt genau einmal, dass der Roboter fertig gesaugt hat
Wenn der Saugroboter saugt und dabei jede Minute meldet, wie viel er schon geschafft hat,
Dann ist das für die Box noch kein Ende: fertig ist er erst, wenn er meldet, dass er nicht mehr saugt (er fährt zur Station oder bleibt stehen), oder wenn sein Abschlussbericht kommt,
Und 90 Sekunden danach fragt die Box ihn einmal nach der WLAN-Karte, und das Protokoll sagt einmal „reinigung-zu-ende“, mit Fläche und Dauer,
Und eine Pause, nach der er weitersaugt, ist kein Ende; ein Roboter, der nie sagt, ob er saugt, ist 90 Sekunden nach seiner letzten Meldung fertig.

### A-81 Jede Karte des Roboters behält ihre eigene WLAN-Messung
Wenn der Saugroboter erst oben saugt und danach unten, auf einer anderen Karte,
Dann bleibt die Messung von oben, und die von unten kommt dazu: die Box hebt je Karte die neueste Messung auf,
Und saugt er wieder oben, ersetzt die neue Messung nur die alte von oben,
Und Homes bekommt die neueste wie bisher und daneben die Messung jeder Karte, mit ihrer Karte und wann sie gemessen wurde,
Und die eine Messung, die die Box bisher aufhob, wird beim ersten Start einmal zur Messung ihrer Karte, und das Protokoll sagt es.

## Rundgang durchs Haus (rundgang)

### A-25 Der Rundgang öffnet auf der Karte, „Hineingehen“ führt in den Raum
Wenn jemand aus der Familie den Rundgang öffnet,
Dann sieht er sein Haus von oben, das Erdgeschoss füllt den Bildschirm, oben die Geschosse (von unten nach oben), die Lupe und der Stapel der Ebenen,
Und tippt er einen Raum an und dann „Hineingehen“, steht er in Augenhöhe in diesem Raum (neben den Möbeln, nie in einem), oben steht „Erdgeschoss · <Raum>“,
Und mit dem linken Daumen (oder W A S D) geht er, mit dem rechten (oder der Maus) sieht er sich um, eine kleine Karte in der Ecke zeigt, wo er steht und wohin er schaut,
Und „Zur Karte“ oben links ist der eine Weg zurück: dasselbe Geschoss, so vergrößert wie vorher, das Blatt des Raums offen, und ein Pfeil zeigt, wo er zuletzt stand.

### A-26 Wände halten auf, Türen lassen durch
Wenn jemand auf eine Wand zugeht,
Dann bleibt er vor ihr stehen,
Und durch eine Tür kommt er in den nächsten Raum, dessen Name oben erscheint.

### A-27 Die Treppe geht man hoch und runter
Wenn jemand auf die Treppe zugeht und weitergeht (Daumen nach vorn oder W),
Dann steigt er Stufe für Stufe, das Auge hebt sich mit jeder Stufe ohne Sprung, und auf den Stufen geht er langsamer,
Und um eine gewendelte Ecke führt ihn die Treppe herum, der Blick dreht mit,
Und an der offenen Seite hält ihn das Geländer, er fällt nicht vom Lauf,
Und oben ist er im anderen Geschoss: oben steht „1 OG · …“, die kleine Karte zeigt dieses Geschoss, und „Zur Karte“ zeigt dieses Geschoss von oben,
Und durch das Treppenloch sieht er das Geschoss darüber und darunter,
Und ein Raum mit eigenem Boden (ein halbes Geschoss) liegt auf seiner Höhe.

### A-28 Ohne Hausplan sagt die Seite es
Wenn auf der Box noch kein Hausplan liegt,
Dann steht dort „Noch kein Haus hinterlegt“ und was dann geht,
Und ist der Plan kaputt, steht dort „Der Hausplan ist nicht lesbar“, nie ein roher Fehler.

### A-29 Der Rundgang nur mit Anmeldung
Wenn jemand die Seite oder den Hausplan ohne die Anmeldung der Box abruft,
Dann bekommt er nichts davon zu sehen.

### A-30 Im Rundgang stehen die echten Möbel und Geräte
Wenn der Rundgang zu einem Raum Möbel von den Fotos kennt (aus „Möbel erkennen“) und Homes Geräte mit Raum,
Dann stehen sie als einfache Blöcke und Lampen, Rollos und Lautsprecher in ihrem Raum,
Und was nur vermutet oder dessen Platz nur geschätzt ist, ist heller gezeichnet und sagt es beim Näherkommen,
Und was man ansieht, nennt eine kleine Zeile daneben, nie breiter als der größte Teil des Bildschirms, „vermutet“ klein und grau dahinter,
Und hat ein Raum Fotos (die der Rundgang selbst behält, nie die von Homes), hängt an seiner Wand ein kleiner Bilderrahmen, der das Foto groß öffnet.

### A-31 Eine Lampe im Rundgang schalten
Wenn jemand auf eine Lampe schaut und tippt (oder sie antippt),
Dann steht dort sofort „schaltet …“, und danach leuchtet sie (in ihrer Farbe) oder ist aus,
Und geschaltet wird für die angemeldete Person, mit den Regeln von Homes,
Und geht es nicht, steht dort der Satz von Homes, zum Beispiel „Tore und Türen schaltest du in Homes, dort fragt es vorher nach.“

### A-32 Ohne Homes geht der Rundgang weiter
Wenn Homes nicht antwortet,
Dann kann man trotzdem durchs Haus gehen, und oben unter dem Raumnamen steht „Geräte gerade nicht erreichbar“, mit einem ×, das den Hinweis wegnimmt,
Und sobald Homes wieder antwortet, sind die Geräte wieder da.

### A-33 Eine erkannte Lampe ist das echte Gerät
Wenn eine Lampe von den Fotos (zum Beispiel „Hängeleuchte über dem Esstisch“) mit einem echten Gerät verbunden ist,
Dann hängt dieses Gerät im Rundgang als diese Lampe von der Decke über dem Esstisch, und die Lampe steht nicht noch einmal als Block da,
Und sie leuchtet, wenn das Gerät an ist, und ein Tippen schaltet sie wie jede andere Lampe,
Und ein Fernseher hängt an seiner Wand und leuchtet, während er spielt.

### A-34 Die Möbel stehen, wo die Fotos sie zeigen
Wenn Homes zu einem Raum Möbel von den Fotos kennt, jedes mit den Worten, wo es steht („unter dem Fenster“, „neben dem Kamin“, „vor dem Sofa“, „um den Tisch herum“),
Dann stellt der Rundgang jedes Ding an diese Stelle des Hausplans: unter das Fenster, an den Kamin, neben die Tür, die Stühle um den Tisch, den Couchtisch vor das Sofa, die Lampe über den Tisch, den Teppich darunter,
Und kein Ding steht im Schwenk einer Tür, vor der Treppe, im Weg zwischen zwei Türen oder auf einem anderen,
Und was keine Stelle nennt, steht an einer freien Wand, und was keinen Platz findet, fehlt mit seinem Grund im Protokoll.

### A-35 Draußen ist offen, Glas ist Glas, jeder Raum hat seine Farben
Wenn der Hausplan einen Balkon oder eine Terrasse kennt, eine Schiebetür, eine Glaswand oder die Farben eines Raums,
Dann steht man auf dem Balkon unter freiem Himmel hinter einem Geländer, das einen aufhält,
Und durch den offenen Flügel einer Schiebetür geht man hinaus, an ihrer festen Hälfte nicht,
Und eine Glaswand ist durchsichtig bis unter die Decke,
Und Wände, Boden und Decke tragen die Farben und das Muster (Stein, Holz, Fliesen) aus dem Plan.

### A-36 Wo der Sauger nie hinkommt, steht ein Möbel
Wenn Roberts Karte auf einem Geschoss liegt (seine drei Passpunkte im Hausplan oder von einem Admin gelegt) und der Rundgang diese Karte behält,
Dann findet der Rundgang auf Roberts Karte, wo er in einem Raum nie hinkommt: ein L, ein langes Stück an der Wand, ein Rechteck, eine Wolke aus Tisch- und Stuhlbeinen,
Und ein schmaler Streifen an der Wand ist die Wand, ein einzelner Fleck ist Rauschen, und ein Raum, in dem er kaum war, bleibt bei den Regeln,
Und eine Karte, die der Sauger seitdem neu gezeichnet hat, wird nicht benutzt,
Und liegt die Karte gespiegelt, ist auch der Weg zu Roberts Karte gespiegelt.

### A-37 Ein Möbel nimmt seinen Umriss aus Roberts Karte
Wenn ein Fleck auf Roberts Karte zu einem erkannten Ding passt (das Sofa zum L, der Schrank zum langen Stück an der Wand, der Esstisch zu den Beinen),
Dann steht das Ding genau dort, so gedreht und so groß wie der Fleck (der Tisch in seiner eigenen Größe), ein L-Sofa als L,
Und was sich nach ihm richtet (die Lampe über dem Tisch, das Bild über dem Sofa), steht bei ihm, Türschwenk und Wege bleiben frei,
Und ein großer Fleck, zu dem nichts passt, steht als „Unbekanntes Möbelstück“ da, ein kleiner nicht,
Und jede Entscheidung steht im Protokoll.

### A-38 Ohne Ausrichtung bleibt alles, wie es war
Wenn auf einem Geschoss keine Karte von Robert liegt oder die Karte nicht lesbar ist (was Homes noch an Ausrichtung schickt, zählt nicht),
Dann stehen die Möbel genau wie vorher nach den Regeln,
Und behält der Rundgang eine Karte von Robert, die noch nicht liegt, fragt die Karte einen Admin unten „Robert hat eine neue Karte gezeichnet.“ (A-84).

### A-39 Ein Admin verschiebt ein Möbel
Wenn ein Admin auf der Karte ein Möbel antippt und in seinem Blatt „Verschieben“ tippt,
Dann zieht ein Finger es an seinen Platz, zwei Finger drehen es, und unten stehen nur „Fertig“ und „Abbrechen“; ein Ziehen ohne „Verschieben“ schiebt nur die Karte,
Und „Fertig“ sagt sofort „Speichert …“, danach steht das Blatt des Möbels wieder da mit „Gespeichert“ oder in einfachen Worten, warum nicht (dann bleibt „Fertig“),
Und das Möbel bleibt dort, auch nach einer neuen Erkennung, die es gleich nennt, vor Roberts Karte und den Regeln,
Und „Abbrechen“ stellt es zurück, „Zurücksetzen“ im Blatt gibt es Roberts Karte und den Regeln zurück,
Und wer kein Admin ist, sieht im Blatt nur Name und Größe, keinen dieser Knöpfe, und darf nichts speichern.

### A-40 Die Möbel sehen aus wie Möbel
Wenn Homes zu einem Raum Möbel kennt,
Dann erkennt man sie auf einen Blick: ein Stuhl hat Sitz (unter der Tischplatte), Lehne und vier Beine, ein Tisch Platte und Beine, ein Sofa Polster, Lehne und Armlehnen (ein Ecksofa als L), ein Schrank seine Türen, ein Regal seine Böden, eine Pflanze Topf und Blätter,
Und Stühle, die Homes als eine Gruppe kennt („Esszimmerstühle“), stehen so oft da, wie ihr Name sagt (sonst so viele um den Tisch passen), und jeder heißt einzeln („Esszimmerstuhl“),
Und draußen ist Himmel, auf der Terrasse ein Geländer mit Handlauf, hinter der Glasfront Rasen, und die Ecken der Räume sind etwas dunkler.

### A-41 Was nur vermutet und leicht erfunden ist, steht nicht da
Wenn nur ein Modell einen Fernseher, einen Bildschirm, ein Bild oder Dekoration vermutet und niemand „stimmt“ gesagt hat,
Dann zeichnet der Rundgang es nicht, und das Protokoll sagt warum,
Und vermutet ein Modell ein zweites Ding derselben Art im Raum (einen zweiten Schrank, einen zweiten Fernseher), steht nur das sichere da,
Und was der Besitzer in Homes bestätigt hat, steht immer da.

### A-42 Ein Raum, den der Hausplan einrichtet, zeigt genau das
Wenn ein Raum im Hausplan seine Einrichtung hat (jedes Möbel mit Name, Form, Platz, Drehung, Maßen und Farbe, von Hand nach den Fotos),
Dann steht genau das da: jedes Möbel an seinem Platz, in seiner Form und Farbe, mit seinem Namen, nichts weggelassen, nichts von den Regeln oder Roberts Karte dazu, nichts von dem, was die Modelle auf den Fotos gesehen haben,
Und eine Lampe, die Homes mit einem Gerät verbunden hat, ist die Lampe der Einrichtung, die ihr Name meint („über der Badewanne“), sie leuchtet und schaltet dort; was keinen Partner findet, sagt das Protokoll,
Und was ein Admin von Hand gestellt hat, steht, wo er es hingestellt hat,
Und ein Raum, den Homes nicht kennt (ein Keller ohne Geräte), wird trotzdem eingerichtet gezeigt.

### A-43 Das Haus als 3D-Datei
Wenn ein Admin im Blatt der Ebenen (der Stapel oben rechts) „Roberts Karten verwalten“ und darunter „Als 3D-Datei speichern“ tippt,
Dann steht sofort „Speichert …“ auf dem Knopf, und danach lädt der Browser haus-<Datum>.glb herunter und sagt, wie groß sie ist (oder in einfachen Worten, warum nicht),
Und die Datei ist glTF 2.0: Wände mit Öffnungen, Böden, Decken, Treppen, jedes Möbel in seiner Form und Farbe, je Geschoss, Raum und Ding ein Knoten mit deutschem Namen, in Metern, dazu Raum, Bereich und Gerät,
Und sie öffnet sich in Blender und jedem glTF-Betrachter,
Und wer kein Admin ist, sieht den Knopf nicht.

### A-44 Roberts Karte liegt direkt auf dem Haus
Wenn der Hausplan für ein Geschoss Roberts Karte mit drei Passpunkten auf das Haus legt (die `roboterkarte`, auch gespiegelt) und der Rundgang genau diese Karte für das Geschoss behält,
Dann nimmt der Rundgang die Flecken aus ihr, auch ohne Plan-Foto, und sagt im Protokoll, wie viel von Roberts Boden in den Räumen liegt,
Und Räume mit eigener Einrichtung bleiben genau so, die anderen Räume des Geschosses bekommen ihre Flecken, auch die, die Homes nicht kennt,
Und hat Robert die Karte neu gezeichnet (eine andere Kennung oder Größe), wird sie nicht benutzt, das Protokoll sagt es und ein Admin liest „Robert hat die Karte neu gezeichnet – sie muss neu ausgerichtet werden.“,
Und jeder schaltet in den Ebenen „Wo Robert war“ an und sieht die Karte unter dem Plan, so wie sie liegt.

### A-45 Der Rundgang legt Roberts Karte selbst hin
Wenn ein Admin eine Karte von Robert auflegt, die noch nie lag,
Dann steht sofort „Sucht, wo sie ungefähr liegt …“, und nach ein paar Sekunden liegt sie dort, wo am meisten von Roberts Boden in den Räumen liegt,
Und gesucht wird Drehung, Spiegelung, Maßstab (4,5 bis 5,5 cm je Pixel) und Lage,
Und von dort legt er sie von Hand weiter (A-67), „Fertig“ speichert sie neben dem Hausplan (roboterkarte.json, vor dem Feld im Plan), die Möbel stehen danach so,
Und findet die Suche nichts, liegt sie in der Mitte des Geschosses; wer kein Admin ist, darf weder suchen noch speichern.

### A-46 Vom Podest ins halbe Geschoss
Wenn die Treppe ein Podest hat, von dem eine Tür in einen Raum auf halber Höhe geht,
Dann geht er vom Podest durch die Tür hinein, und oben steht dieser Raum mit seinem Geschoss,
Und zurück aufs Podest und die Treppe hinunter ist er wieder im Erdgeschoss.

### A-47 Eine Treppe, von der der Plan nur den Umriss kennt
Wenn im Hausplan eine Treppe nur ihren Umriss und ihre Stufen hat,
Dann macht der Rundgang daraus selbst einen geraden Lauf oder zwei Läufe mit einem Podest dazwischen, unten dort, wo man herankommt,
Und man geht sie genauso hoch und runter.

### A-48 Möbel erkennen läuft im Rundgang
Wenn ein Admin in Homes im Blatt eines Raums mit Fotos „Möbel erkennen“ tippt,
Dann holt der Rundgang die neuesten Fotos des Raums aus Homes (höchstens sechs, 1024 Pixel) und zeigt sie nacheinander Inkling 2 Mini und Qwen 3.6, nur über das Sprachmodell der Box,
Und Homes liest währenddessen, welches Modell gerade lädt oder schaut, und danach je Modell seine Zeile, eine Liste (was beide sahen sicher, was eines sah vermutet) und welches Ding welches Gerät ist,
Und läuft schon eine Erkennung, startet keine zweite; ohne Sprachmodell auf der Box startet keine, und was schon erkannt ist, bleibt zu sehen,
Und nur Homes fragt dort, mit seinem Schlüssel, nie über die Anmeldung der Box.

### A-49 Der Besitzer sagt, was stimmt, und wie es heißt
Wenn der Besitzer in Homes zu einem erkannten Ding „stimmt“, „stimmt nicht“, einen neuen Namen („Esstisch“ statt „Schreibtisch“), ein Gerät oder „Ausblenden“ sagt oder ein fehlendes Ding ergänzt,
Dann behält der Rundgang sein Wort am Ding, auch über die nächste Erkennung, und der neue Name steht in der Liste, der Name der Modelle daneben,
Und der Rundgang zeichnet das Ding unter dem neuen Namen und als das, was der Name sagt (ein Esstisch ist ein Tisch),
Und ein leerer Name gibt den Namen der Modelle zurück.

### A-51 Ein Gerät finden und an seinen Platz ziehen
Wenn jemand die Karte eines Geschosses sieht,
Dann steht jedes Gerät des Geschosses als rundes Zeichen seiner Art da (Lampe, Fernseher, Lautsprecher, Rollo, Schalter, Fühler, Schloss), keines auf einem anderen, und ein Gerät ohne Platz steht mit den anderen seines Raums um die Raummitte verteilt, nie auf einem Fleck,
Und den Namen eines Geräts zeigt ein Tippen darauf, ohne den Raumnamen davor und nie über einem anderen (A-80),
Und die Lupe findet nach Name, Raum oder Art („TV“ oder „Fernseher“ findet die Fernseher, Soundbars und Lautsprecher, „Lampe“ die Lampen, „Ofen“ den Kaminofen) (A-90),
Und ein Admin tippt im Blatt eines Geräts „Verschieben“, zieht es und tippt „Fertig“: sofort „Speichert …“, danach „Gespeichert“, und es steht dort, auch im Rundgang, vor dem Platz aus Homes' Hauskarte.

### A-52 Der Kaminofen und der Fernseher sehen aus wie sie
Wenn im Raum ein Kaminofen steht (die Form `kamin`, schmal und niedriger als die Decke) oder ein Fernseher auf einer Kiste,
Dann steht der Ofen als schwarzer Kastenofen da, vorn eine große Glastür und an der Seite ein Glasfenster, hinter denen das Feuer glüht, darunter das Fach mit dem Holz, oben das Rohr, das hochgeht und nach hinten in die Wand biegt,
Und der Fernseher ist ein flacher Bildschirm auf seinem Fuß auf der Kiste, der leuchtet, während er spielt,
Und ein Tippen auf beide zeigt ihr Blatt mit ihrem Namen, und die Suche findet sie.

### A-53 Jede Tür ist offen, auf jedem Geschoss und vom Podest aus
Wenn jemand vor einer Tür steht, auch vor einer Tür vom Podest einer Treppe oder neben dem Kamin,
Dann ist die Öffnung frei von ihrer Schwelle bis zu ihrem Sturz, und keine Wand eines anderen Geschosses steht halb davor,
Und eine Tür vom Podest in ein halbes Geschoss beginnt auf der Höhe des Podests, man geht hindurch,
Und die Seite prüft beim Start jede Tür selbst und schreibt ins Protokoll, ob sie frei ist und was sonst darin steht.

### A-54 Was hinter einer Wand steht, wird nicht genannt
Wenn jemand im Flur steht und hinter der Wand ein Möbel oder Gerät eines anderen Raums nah ist,
Dann steht sein Name nicht auf der Wand,
Und sieht er es durch eine Tür oder im selben Raum, wird es genannt wie bisher.

### A-55 Was im Plan ein Gerät ist, leuchtet und schaltet dort
Wenn ein Ding der Einrichtung ein Gerät nennt (`geraet`: eine Hängeleuchte, Spots in der Decke, ein Fluter am Boden, eine Leiste unter dem Schrank, eine Waschmaschine an einer Steckdose, ein Bewegungsmelder), auch mehrere Dinge dasselbe (drei Spots an einem Dimmer),
Dann ist jedes dieser Dinge das Gerät: es leuchtet in der echten Farbe der Lampe, wenn sie an ist, und ein Tippen auf irgendeines schaltet sie alle, wie jedes Gerät,
Und ein Spot sitzt bündig in der Decke mit einem weichen Lichtkegel darunter, ein Fluter unter 60 cm steht am Boden und taucht die Wand darüber in sein Licht, eine Leiste leuchtet nach unten,
Und was keine Lampe ist (die Waschmaschine), steht als es selbst da, mit einem kleinen Licht darauf, das an oder aus sagt,
Und ein Bewegungsmelder ist klein an seiner Wand, sein Licht pulsiert, solange er etwas sieht; ein Tippen sagt, was er sieht und was er misst („18,5 °C“), er schaltet nichts,
Und das Gerät steht auf der Karte an diesem Ding, nicht noch einmal für sich; ein Ding ohne `geraet` ist nur ein Möbel; auf der Karte eines Admins ist ein Spot ein kleiner Ring und ein Melder ein Punkt.

### A-56 Eine Jalousie hängt an ihrem Fenster
Wenn eine Jalousie (ein `cover`) keinen Platz hat, weder im Plan noch von Homes noch von einem Admin,
Dann hängt sie über einem Fenster (oder einer Schiebetür) ihres Raums: dem auf der Seite, die ihr Name nennt („Esszimmer…“ auf der Essseite), sonst dem größten,
Und sie ist so weit unten, wie sie wirklich ist: zu über das ganze Fenster, offen oben in ihrem Kasten,
Und ein Tippen auf sie im Rundgang öffnet oder schließt sie bei einem Homes, das nicht sagt, wie man sie tippt; sagt Homes „nur das Blatt“ (`tippen: blatt`), nennt das Tippen ihren Zustand und dass die Karte sie bedient.

### A-57 Gehen mit dem Joystick
Wenn jemand den Rundgang öffnet, auf dem Telefon oder am Computer,
Dann steht unten links immer ein Joystick, ein Kreis mit einem Knopf, über den Geschoss-Knöpfen und nicht auf der kleinen Karte,
Und wer den Knopf zieht, geht in diese Richtung, je weiter, desto schneller (auf einer Treppe die Treppe entlang); beim Loslassen springt er zurück und das Gehen hört auf,
Und wer anderswo zieht, sieht sich um und geht dabei nicht.

### A-58 Die Karte zoomen
Wenn jemand auf der Karte mit zwei Fingern auseinanderzieht oder am Computer das Rad dreht,
Dann wird der Plan dort größer, wo die Finger oder die Maus sind, und ein Finger oder zwei schieben ihn; die Namen bleiben gleich groß und lesbar,
Und ein Tipp auf das Geschoss, das gerade gezeigt wird, zeigt wieder das ganze Geschoss,
Und ein Admin zieht auch vergrößert ein Möbel an seinen Platz.

### A-59 Ein Tippen schaltet, das Blatt zeigt den Rest
Wenn jemand auf der Karte eine Lampe, einen Schalter oder einen Fernseher antippt (Homes sagt `tippen: schalten`),
Dann schaltet es sofort: unten öffnet sich das Blatt des Geräts mit „… schaltet …“ und danach dem Satz von Homes, und das Zeichen leuchtet oder nicht,
Und im Blatt stehen sein Zustand, der Schalter und, wo Homes es erlaubt, die Helligkeit als Regler und die Farben als Knöpfe (A-89),
Und eine Jalousie, ein Schloss, ein Backofen, ein Sensor und Robert (`tippen: blatt`) öffnen nur ihr Blatt: die Jalousie mit ihrer Höhe als Regler und „Auf“ „Stopp“ „Zu“, der Sensor mit seinem Wert, Robert wie in A-92,
Und die Karte wird über dem Blatt kleiner und zeigt das gewählte Ding weiter; ein Tipp auf leeren Boden schließt das Blatt, ein Ziehen schiebt nur die Karte,
Und geht es nicht, steht der Satz von Homes im Blatt, nach zehn Sekunden ohne Antwort „Keine Antwort – versuch es gleich noch einmal.“

### A-60 Roberts Karte liegt unter dem Plan, für alle
Wenn Roberts Karte auf einem Geschoss liegt,
Dann kann jeder im Blatt der Ebenen (der Stapel oben rechts) „Wo Robert war“ einschalten und sieht die Karte unter dem Plan,
Und das Gerät merkt sich, ob sie an ist, auch nach dem nächsten Öffnen.

### A-61 Durch eine Decke scheint nichts
Wenn jemand in einem Raum nach oben sieht,
Dann sieht er die Decke und nichts vom Geschoss darüber (keine Wand, kein Möbel, keine Kante), außer durch das Treppenloch,
Und ein Spot über ihm ist ein kleiner Ring in der Decke, keine große Scheibe.

### A-62 Roberts WLAN-Messung im Haus
Wenn Robert auf einer Karte gemessen hat, wie gut das WLAN ist, und der Plan des Geschosses auf genau dieser Karte liegt,
Dann hat das Blatt der Ebenen „WLAN“; eingeschaltet zeigt die Karte gut, mittel und schwach in drei Farben, und nur dann steht im Blatt, was die Farben heißen und von welchem Tag die Messung ist, und im Rundgang färbt „WLAN“ den Boden leicht,
Und liegt der Plan auf einer anderen Karte als die Messung, sagt das Blatt das in einem Satz, statt etwas Falsches zu zeigen.

### A-82 Jedes Geschoss zeigt sein eigenes WLAN
Wenn Robert erst oben auf seiner Karte vom 1 OG gesaugt hat und danach unten auf der vom Erdgeschoss,
Dann zeigt „WLAN“ auf dem Erdgeschoss die Messung der Erdgeschoss-Karte und auf dem 1 OG die der 1-OG-Karte, jede mit ihrem Tag,
Und kein Geschoss zeigt die Messung eines anderen; die Karte wird an ihrer Nummer oder an ihrem Namen erkannt.

### A-63 Backofen und Mikrowelle im Hochschrank
Wenn die Einrichtung einen Backofen oder eine Mikrowelle (die Form `geraet`) in einem Hochschrank nennt,
Dann sieht man an der Front des Schranks die Tür aus dunklem Glas mit Griff und darüber die Leiste mit Knöpfen und Anzeige,
Und liegt das Gerät im Plan im Schrank, steht seine Front trotzdem vorn am Schrank, nie in ihm versteckt.

### A-64 Bad und Treppe, wie sie sind
Wenn die Einrichtung ein Waschbecken, eine Toilette, eine Dusche oder einen Spiegel mit Licht nennt,
Dann steht jedes als es selbst da (Becken, Schüssel mit Deckel und Spülkasten, Duschwanne mit Glas, Spiegel mit Leuchte),
Und nennt eine Treppe ihre Ausstattung (`ausstattung`: der Handlauf an der Wand, offene Holzstufen auf schwarzen Wangen, Stufenlichter an einem Gerät), sieht die Treppe so aus: keine Setzstufen, der runde Handlauf an der Wand, eine halbhohe Wand mit Eichenkante am Podest,
Und die Stufenlichter leuchten mit ihrem Gerät, ein Tippen schaltet es.

### A-65 Das Dach über dem obersten Geschoss
Wenn der Plan eines Geschosses sein Dach nennt (`dach`: Neigung, Flächen, First, Traufe),
Dann steht draußen ein Satteldach mit dreieckigen Giebeln, keine senkrechte Wand über der Traufe; wo hinten keine Dachfläche ist (eine Gaube, eine Dachterrasse), bleibt die Wand senkrecht, mit einem flachen Dach darüber,
Und drinnen enden die Wände an der Schräge, und ein Fenster über der Dachfläche sitzt als Dachfenster in der Schräge.

### A-66 Eine Jalousie über Glastüren
Wenn eine Tür aus Glas ist (eine Schiebetür, „Glas“ im Hinweis) oder ein Fenster oder eine Tür im Plan seine Jalousie nennt (`jalousie`: die Entität),
Dann hängt die Jalousie dort, vor jeder anderen Wahl, eine Jalousie auch über mehreren Öffnungen (die Glasfront und die Terrassentür),
Und eine geschlossene Jalousie vor einer Tür hält niemanden auf: man geht hindurch.

### A-67 Roberts Karte von Hand auflegen, sie rastet ein
Wenn ein Admin im Blatt der Ebenen „Roberts Karte ausrichten“ tippt (oder „Seine Karte“ in Roberts Blatt, oder „Auflegen“ in der Frage nach einer neuen Karte),
Dann liegt Roberts Karte halb durchsichtig über dem Plan, so wie sie jetzt liegt, und unten stehen nur „Fertig“, „Abbrechen“ und „Spiegeln“,
Und ein Finger zieht sie, zwei Finger drehen sie (fest bei Roberts 5 cm je Pixel),
Und beim Loslassen steht „Sucht, wo sie genau passt …“, und der Rundgang sucht in der Nähe (bis 20° gedreht, bis 1 m verschoben); liegt sie dort deutlich besser und ist die Stelle sicher (Roberts Karte deckt dort mindestens die Hälfte der Räume des Geschosses), rastet sie ein („Eingerastet: Sie liegt auf den Wänden.“), sonst bleibt sie, wo die Hand sie hinlegte („Liegt, wie du sie hingelegt hast.“) — eine gut gelegte Karte rastet nie weg, und eine Karte, die an zwei Stellen fast gleich gut passt, rastet nirgends hin,
Und wer sie danach wieder anfasst, hat sie wieder dort, wo er sie hingelegt hatte, und dieses Loslassen rastet nicht,
Und „Fertig“ behält die Lage, die Karte liegt sofort so da; geht das Speichern schief, steht der Grund in einem deutschen Satz da und die Lage bleibt; „Abbrechen“ lässt alles wie vorher.

### A-68 Alles im Plan lässt sich stellen und in der Größe ändern, ein Gerät ist ein Zeichen
Wenn ein Admin auf der Karte einen von mehreren gleich benannten Deckenspots verschiebt,
Dann bewegt sich nur dieser und bleibt dort (gespeichert unter seinem Namen und seiner Nummer),
Und im Blatt eines Schranks machen „−“ und „+“ Breite, Tiefe und Höhe je 5 cm kleiner oder größer und „↺“ „↻“ drehen ihn um 15°, gespeichert wie sein Platz; geht das schief, sagt ein Satz warum,
Und zwei Lautsprecher, die ein Gerät sind, lassen sich einzeln stellen und sind beide das Gerät,
Und ein Gerät, das HA mehrfach führt (der Fernseher als tv, tv_2, wohnzimmer_tv), ist auf der Karte ein einziges Zeichen.

### A-69 Den Grundriss eines Geschosses hochladen und auflegen
Wenn ein Admin im Blatt der Ebenen „Grundriss hochladen“ tippt und ein Foto oder Bild des Grundrisses wählt,
Dann macht die Seite daraus ein JPEG von höchstens 3072 Pixeln, der Rundgang behält es neu gemacht, und es liegt sofort halb durchsichtig über dem Plan, über das ganze Geschoss gelegt, Roberts Karte darunter, wo es eine gibt,
Und ein Finger zieht es, zwei Finger drehen und skalieren es, „Spiegeln“ wendet es, und „Fertig“ behält die Lage als drei Passpunkte; geht das schief oder ist es kein Bild, sagt ein deutscher Satz warum, und nichts ist verloren,
Und „Grundriss ausrichten“ legt ihn später wieder von Hand, „Grundriss löschen“ fragt erst und nimmt ihn weg,
Und jeder in der Familie hat ihn danach in den Ebenen als „Grundriss“, ändern kann ihn nur ein Admin.

### A-70 Das Blatt eines Raums: Geräte, Saugen, Fotos, Möbel erkennen
Wenn jemand auf der Karte einen Raum antippt (oder Homes' Link `?raum=<Bereich>` ihn öffnet),
Dann zeigt sein Blatt seinen Namen, wie viele seiner Lampen an sind, jedes Gerät als Zeile (ein Tipp schaltet, was ein Tippen schaltet, sonst öffnet er das Blatt des Geräts), „Hier saugen“ (A-92), „Hineingehen“ (A-25) und seine Fotos, die der Rundgang behält (ein Tipp zeigt eines groß),
Und ein Admin sieht darunter „Foto hinzufügen“ (ein Panorama, mindestens doppelt so breit wie hoch, bleibt breiter; höchstens 30 je Raum; jedes Foto lässt sich löschen), „Möbel erkennen“ und „Raum ändern“; erst dieser Knopf zeigt Name und Bereich in Home Assistant,
Und ein Name oder ein anderer Bereich wird gespeichert und gilt über dem Plan; ohne Bereich sagt das Blatt, dass der Raum dann keine Fotos und Geräte hat,
Und „Möbel erkennen“ schickt die neuesten Fotos an die Modelle der Box und zeigt, was gerade läuft; danach sagt er bei jedem Ding „Stimmt“, „Stimmt nicht“ oder „Umbenennen“ und wählt für eine erkannte Lampe ihr Gerät; ohne Modell auf der Box sagt das Blatt das,
Und ein Familienmitglied kann nichts davon ändern.

### A-72 Der Rundgang behält Roberts Karten selbst
Wenn Homes weitergibt, was Home Assistant über die Sauger sagt (`GET /intern/rundgang/sauger.json`, jede Minute gefragt),
Dann behält der Rundgang die aktive Karte eines Saugers, sobald HA sie neu gezeichnet hat (dieselbe nicht noch einmal), höchstens 20 je Sauger,
Und eine Karte, deren Name ein Geschoss sagt („EG“), legt er auf dieses Geschoss, die einzige Karte eines Saugers auf das Geschoss seines Bereichs, eine Karte ohne solchen Hinweis auf keines; was er einmal entschieden hat, entscheidet er nicht neu,
Und meldet der Sauger eine Karte 14 Tage nicht mehr, vergisst er sie samt Bild; ein Homes ohne diese Weitergabe (404) ist kein Fehler; jeder Schritt steht in einer Zeile im Protokoll.

### A-73 Die Karte eines Geschosses kommt vom Rundgang selbst
Wenn eine Karte, die der Rundgang behält, auf einem Geschoss liegt,
Dann nimmt er Liste und Bild nur von sich selbst, nie von Homes: die Möbel stehen auf Roberts Flecken, die Ebene „Roberts Karte“ ist da, „Karte ausrichten“ findet sie,
Und Roberts WLAN-Messung kommt aus Homes' `sauger.json` und liegt nur auf dem Geschoss ihrer Karte; was Homes' Haus selbst an Karten, Ausrichtung und WLAN nennt, zählt nicht.

### A-74 Roberts Karten im Blatt der Ebenen
Wenn ein Admin das Blatt der Ebenen öffnet,
Dann sieht er dort zuerst nur, was man oft tut (die Ebenen, „Roberts Karte ausrichten“, den Grundriss); erst „Roberts Karten verwalten“ zeigt unter „Roberts Karten“ die Karten, die auf diesem Geschoss liegen, und darunter die anderen, jede mit Bild, Name, Sauger und wer sie wohin gelegt hat (ein Bild, das nicht kommt, bleibt ein leerer Rahmen), und „Als 3D-Datei speichern“ (A-43),
Und wählt er für eine Karte ein Geschoss oder „keine Etage“, steht sofort „Speichert …“ darunter und danach der Satz des Servers; geht es schief, sagt ein Satz warum und die Wahl bleibt wie vorher,
Und „Löschen“ fragt erst und nimmt die Karte dann weg, bis Robert sie neu zeichnet; ein Familienmitglied sieht nichts davon.

### A-83 Der Name einer Karte sagt ihr Geschoss, wie man ihn auch schreibt
Wenn eine Karte von Robert „1.OG“, „1. OG“, „OG“ oder „1. Stock“ heißt und Home Assistant das Geschoss „Obergeschoss“ oder „1 OG“ nennt,
Dann legt der Rundgang die Karte selbst auf dieses Geschoss, wie „EG“ auf das Erdgeschoss,
Und eine Karte, die nur eine Nummer hat, legt er auf keines: danach fragt die Karte (A-84).

### A-84 Eine neue Karte von Robert fragt einmal, unten auf der Karte
Wenn Robert eine Karte meldet, die auf keinem Geschoss liegt (kein Name sagt eins, kein Admin hat eins oder „keine Etage“ gewählt), oder eine Karte auf einem Geschoss liegt, die noch nicht aufgelegt ist,
Dann steht für einen Admin unten auf der Karte eine einzige Frage: „Robert hat eine neue Karte gezeichnet.“ mit „Auflegen“ und „Später“,
Und weiß der Rundgang ihr Geschoss nicht, fragt „Auflegen“ erst „Auf welchem Geschoss hat Robert sie gezeichnet?“ mit einem Knopf je Geschoss: ein Tipp sagt sofort „Speichert …“, und danach liegt die Karte auf diesem Geschoss zum Auflegen von Hand (A-67); geht es schief, sagt ein Satz warum und die Knöpfe sind wieder da,
Und „Später“ nimmt die Frage für diese Karte auf diesem Gerät weg; ein Familienmitglied sieht sie nie.

### A-75 Homes' Hauskarte fragt das Hausmodell des Rundgangs
Wenn Homes mit seinem Schlüssel `GET /intern/hauskarte.json` fragt (nie über die Anmeldung),
Dann bekommt es je Geschoss jede Karte darauf mit ihrem Bild (`/intern/hauskarte/karte/<sauger>/<hex>`) und jedes Gerät, das ein Admin gestellt hat, als Anteil des Kartenbilds,
Und ein Gerät, dessen Platz der Rundgang nur schätzt, und ein Möbel sind nicht dabei,
Und ein Platz, der noch auf eine gelegte Karte wartet (`kartenplaetze.json`, als Anteil des Kartenbilds), kommt so, wie er dort steht; legt ein Admin die Karte des Geschosses, steht er in der nächsten Minute in Metern in `platz.json`.

### A-85 Ein Admin legt die Zeichnung jedes Geschosses für Homes ab
Wenn ein Admin den Rundgang öffnet und die Geräte geladen sind,
Dann zeichnet seine Seite jedes Geschoss so, wie die Karte der Familie es auf einem Telefon ganz zeigt, und schickt jede Zeichnung, die anders ist als die abgelegte,
Und der Rundgang prüft sie streng und behält sie ganz oder gar nicht; eine falsche lässt die alte stehen,
Und öffnet er die Seite wieder, ohne dass sich etwas geändert hat, schickt sie nichts,
Und die Seite eines Familienmitglieds schickt nie eine Zeichnung, und der Rundgang nähme sie nicht.

### A-86 Homes' Hauskarte bekommt die Geschosse des Rundgangs mit ihrer Zeichnung
Wenn Homes mit seinem Schlüssel `GET /intern/hauskarte.json` fragt,
Dann steht jedes Geschoss des Plans, das ein Geschoss in Home Assistant ist, darin, auch ohne Karte von Robert, von unten nach oben (Keller, Erdgeschoss, 1 OG), mit dem Namen, den der Rundgang zeigt, und seiner abgelegten Zeichnung,
Und danach die Geschosse, die nur eine Karte haben,
Und die gelegte Karte eines Geschosses sagt, wie ihr Bild auf dem Plan liegt (Anteile des Bilds → Meter), so dass Homes sie unter die Zeichnung legen kann.

### A-87 Die Karte der Familie malt die Zeichnung
Wenn jemand die Karte öffnet,
Dann malt sie das Geschoss aus derselben Zeichnung, die Homes bekommt: jede Wand, jedes Gerät da, wo die Zeichnung es hinlegt (beiseitegeschoben mit einem dünnen Strich zu seinem Platz), jeden Raumnamen an seiner Stelle.

### A-88 Die Hilfe im Rundgang kommt einmal, klein und unten
Wenn jemand auf einem Gerät zum ersten Mal in einen Raum hineingeht,
Dann steht die Hilfe („Kreis unten links: gehen …“) klein unten über dem Kreis, nie mitten im Bild, und verblasst nach etwa vier Sekunden,
Und hat er einmal gegangen oder sich umgesehen, kommt sie auf diesem Gerät nie wieder.

### A-78 Die kleine Karte im Rundgang zeigt die Geräte und die Ebenen
Wenn jemand im Rundgang (3D) geht,
Dann zeigt die kleine Karte oben rechts sein Geschoss mit jedem Gerät darauf, als dasselbe Zeichen wie auf der Karte, nur kleiner, und so, wie es gerade ist: eine Lampe, die an ist, leuchtet in ihrer Farbe,
Und schaltet er eine Lampe, ist sie auf der kleinen Karte gleich an oder aus,
Und hat er auf der Karte „Wo Robert war“, „Grundriss“ oder „WLAN“ eingeschaltet, liegen diese Ebenen auch auf der kleinen Karte, die Geräte darüber.

### A-79 Jedes Geschoss zeigt nur sich selbst
Wenn jemand auf der Karte ein Geschoss wählt oder im Rundgang auf einem Geschoss steht,
Dann zeichnen die Karte und die kleine Karte nur dieses Geschoss: seine Räume, Wände, Treppen, Möbel und Geräte, seine gelegte Karte von Robert und sein WLAN,
Und nichts eines anderen Geschosses: keine Wand, kein Raum, kein Dach, keine Gaube oder Terrasse darüber oder darunter, keine Karte und kein WLAN eines anderen Geschosses,
Und das Geschoss füllt die Fläche allein; wo nur ein anderes Geschoss etwas hat, bleibt die Fläche leer,
Und ein Raum, den zwei Geschosse aufschreiben (eine Garage ein halbes Geschoss tiefer), steht nur auf dem Geschoss, auf dessen Höhe er liegt, mit seinen Wänden,
Und ein Raum, den man nicht betritt und der außerhalb des Hauses liegt (ein Schuppen), ist Boden mit seinem Namen, ohne Wände wie ein Zimmer; ein Hohlraum im Haus bleibt, wie er ist.

### A-80 Eine Karte in der Mitte, ein Blatt unten
Wenn jemand den Rundgang auf dem Telefon öffnet,
Dann füllt die Karte den Bildschirm, und oben stehen nur die Geschosse (Keller · Erdgeschoss · 1 OG, das gezeigte hervorgehoben), die Lupe und der Stapel der Ebenen,
Und es gibt keine Reiter, keinen Umschalter „2D | 3D“, keinen Modus „Einrichten“ und keine Knopfreihe unter der Karte,
Und was zu einem Ding gehört, steht in einem einzigen Blatt unten, wenn man es antippt; was ein Admin ändern darf, steht nur in seinem Blatt und nur für ihn,
Und auf einem neuen Gerät sind „Wo Robert war“, „WLAN“ und „Grundriss“ aus,
Und kein Satz erklärt, was die Karte schon zeigt, und keine Überschrift wiederholt das Geschoss,
Und auf der Karte steht jeder Raum einmal mit seinem Namen, blass in seiner Mitte, nie auf einem Gerät, und gar nicht, wo der Raum zu klein dafür ist; die Treppe heißt „Treppe“,
Und sonst steht dort kein Wort: Möbel sind nur ihre Formen, und den Namen eines Geräts zeigt ein Tippen darauf,
Und ein Deckenspot oder Sensor aus dem Plan ist dort kein leerer Kreis: ein Spot leuchtet nur, solange seine Lampe an ist, ein Sensor fehlt; geschaltet wird am Zeichen des Geräts,
Und kein Name auf der Karte ist abgeschnitten: er steht ganz da, kürzer („Tisch“ statt „Couchtisch“) oder gar nicht, und ein Tippen sagt ihn ganz,
Und das WLAN liegt so hell über dem Plan, dass seine Wände lesbar bleiben.

### A-89 Helligkeit, Farbe, Jalousie und Robert über Homes
Wenn jemand im Blatt einer Lampe den Regler der Helligkeit loslässt, eine Farbe tippt, im Blatt einer Jalousie ihre Höhe stellt oder „Auf“, „Stopp“, „Zu“ tippt, oder im Blatt von Robert „Alles saugen“ oder „Zur Station“,
Dann schickt der Rundgang das als ein `tun` mit seinem `wert` an Homes, für die angemeldete Person, und Homes prüft es wie auf seinen eigenen Seiten,
Und im Blatt steht sofort „schaltet …“, danach Homes' Satz, und Regler, Farbe und Zustand sind, wie Homes sie jetzt sagt,
Und was es nicht gibt (ein unbekanntes `tun`, eine Helligkeit über 100, ein Raum mit falschem Namen), schickt der Rundgang gar nicht erst weiter, sondern sagt es in einem Satz; was Homes ablehnt, sagt Homes' Satz.

### A-90 Suchen findet alles im Haus
Wenn jemand oben die Lupe tippt und ein Wort schreibt („Lampe“, „Sofa“, „Küche“),
Dann stehen darunter die Geräte, Möbel und Räume aller Geschosse, die es nennen, das Passendste zuerst, jedes mit Art, Raum und Geschoss,
Und ein Tipp auf einen Treffer zeigt sein Geschoss, rückt ihn ins Bild und öffnet sein Blatt (eine Lampe schaltet dabei nicht),
Und findet die Suche nichts, steht dort „Nichts gefunden für „…“.“

### A-91 Mit einem Homes von vorher geht alles wie bisher
Wenn Homes keine der neuen Angaben schickt (kein `tippen`, keine Helligkeit, keine Farben, keine Höhe, kein Akku, kein `hier_saugen`),
Dann schaltet ein Tipp auf ein Gerät, das sich schalten lässt, es um wie bisher, auch eine Jalousie,
Und im Blatt stehen nur Zustand und Schalter, kein Regler, keine Farbe, kein „Auf“ „Stopp“ „Zu“ und kein „Hier saugen“,
Und nichts wirft einen Fehler.

### A-93 Ein Raum hat überall einen Namen
Wenn der Plan einen Raum anders nennt als Home Assistant („Wohnen“, in HA „Wohnzimmer“),
Dann heißt er im ganzen Rundgang so wie auf der Karte: im Blatt des Raums, in den Blättern und Zeilen seiner Geräte und Möbel, in der Suche, unter seinen Fotos und im Rundgang drinnen,
Und den Namen aus Home Assistant sieht man nur dort, wo man den Bereich wählt („Raum ändern“).

### A-92 Robert im Blatt, und ein Raum allein gesaugt
Wenn jemand Robert auf der Karte antippt,
Dann zeigt sein Blatt, was er tut und wie voll sein Akku ist, mit „Alles saugen“, „Zur Station“ und „Seine Karte“ (die Ebene „Wo Robert war“; ein Admin legt sie damit auf),
Und das Blatt eines Raums, den Robert allein saugen kann (Homes nennt ihn in `hier_saugen` des Raums), hat „Hier saugen“: ein Tipp schickt Robert in diesen Raum, mit „Robert fährt los …“ und danach Homes' Satz,
Und ein Raum, der sich seinen Bereich in Home Assistant mit einem anderen teilt (Essen und Wohnen), hat ihn auch und schickt Robert in diesen Bereich; das Blatt eines Admins sagt dort, dass die Fotos und „Möbel erkennen“ beim anderen Raum stehen,
Und ein Raum, den Homes nicht nennt, hat den Knopf nicht.

