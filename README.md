# Snekfrens

Schlangenspiel im Browser: Mäuse fangen, wachsen, nicht anstoßen – die Ränder sind offen. Im Mehrspieler-Modus teilen sich
2–8 Spieler ein Feld, das mit der Spielerzahl wächst. Deutsch/Englisch, gemeinsame Bestenliste,
Spieler-Code wie bei Ratne und Blockfrens.

## Lokal starten
Im Projektordner: `python -m http.server 8000` und http://localhost:8000 öffnen
(direkt per `file://` funktionieren Bestenliste und Mehrspieler nicht zuverlässig).

## Einrichtung
1. `supabase/schema.sql` einmal im Supabase-Dashboard (SQL Editor) ausführen –
   im selben Projekt wie Ratne/Blockfrens (nutzt die Tabelle `players` und `register_player`).
2. Realtime muss öffentliche Kanäle erlauben (Standard).

## Steuerung
Pfeiltasten oder WASD lenken · P/Esc Pause (nur solo). Auf Touch-Geräten über das Feld wischen
oder die Tasten unter dem Feld nutzen.

## Mehrspieler
Raum erstellen → Code oder Link (`?raum=ABCD`) an Freunde schicken → Gastgeber startet.
Die Ränder sind offen – wer hinausfährt, kommt gegenüber wieder herein. Wer gegen einen Körper
oder Kopf stößt, scheidet aus – der Letzte gewinnt. Anfangs gibt es eine
Maus, alle 15 Sekunden eine mehr (höchstens so viele wie Spieler); das Tempo steigt langsam.
Der Browser des Gastgebers rechnet die Runde – verlässt er den Raum, wird sie abgebrochen.

## Datenschutz
Für Spieler werden nur Name und Ergebnisse gespeichert (Supabase, Frankfurt). In Räumen gehen nur
Name, Lenkbefehle und Spielfeld an die Mitspieler; die geheime Spieler-ID verlässt das Gerät nur
Richtung Datenbank. Kein Tracking, keine Werbung, keine externen Schriften.

Plan und nächste Schritte: [PLAN.md](PLAN.md).
