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

### A-3 Was gerade läuft
Wenn ein Modelltest läuft,
Dann sieht ein Admin das Modell, die Einstellungen, „Aufgabe n von m“ und seit wann sie läuft,
Und jede fertige Aufgabe mit Start, Ende, Dauer, Tokens, tok/s, Schritten, Weitergaben und Punkten,
Und läuft eine Aufgabe länger als eine Stunde, sagt die Seite, dass der Lauf wohl hängt.

### A-4 Vergleich und „Welches Modell für mich?“
Wenn Läufe da sind,
Dann zeigt die Seite je Suite eine Rangliste mit Balken (Punkte, Minuten, Tokens je Punkt) und Stärken und Schwächen,
Und je Zweck das beste Modell, Gleichstand innerhalb der Streuung und ein schnelleres, das fast so gut ist,
Und was nicht gemessen wurde, steht als „–“, nie als 0.

### A-5 Filter
Wenn ein Admin nach Suite, Denken, Websuche oder Art filtert,
Dann zeigen Vergleich, Empfehlung und Verlauf nur die passenden Läufe.

### A-6 Verlauf und ein Lauf im Ganzen
Wenn ein Admin im Verlauf einen Lauf antippt,
Dann sieht er jede Aufgabe jeder Probe mit ihren Zahlen und was ihr gefehlt hat.

### A-7 Nur mit Anmeldung
Wenn jemand die Seite nicht über die Anmeldung der Box öffnet,
Dann bekommt er nichts zu sehen; die Links bleiben unter /modelltest/, und die Seite lädt nichts von außen.

### A-8 Die Werkstatt schickt ein Spiel, die Spielhalle zeigt es
Wenn die Werkstatt ein Spiel aus dem Modelltest bewertet hat und es mit ihrem Schlüssel schickt,
Dann steht es in der Spielhalle unter seinem Spiel, mit dem Modell, seinen Punkten und dem Tag, das beste zuerst,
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
