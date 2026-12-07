# Änderungen

Kennung jeder Version: **vN**. Sie steht unten auf der Seite („Snekfrens vN“), als Git-Tag
und im Namen zugehöriger SQL-Dateien (`supabase/vN_….sql`).

| Version | Neu | SQL-Update |
|---|---|---|
| **v5** | Tempo steigt sanfter: solo 7 ms je Level (statt 10), Mehrspieler 4 ms alle 20 s (statt 5) | – |
| **v4** | Startgeschwindigkeit 20 % langsamer (solo 175 ms, Mehrspieler 150 ms je Schritt) | – |
| **v3** | Mäuse als Mauskopf gezeichnet; Mäuse bleiben still an ihrem Platz | – |
| **v2** | Ränder sind offen: Wer hinausfährt, kommt auf der gegenüberliegenden Seite wieder herein (solo und Mehrspieler) | – |
| **v1** | Solo-Spiel, Bestenliste Solo/Mehrspieler, Mehrspieler-Räume für 2–8 Spieler auf einem gemeinsamen Feld (Gastgeber rechnet), mitwachsendes Feld, mehr Mäuse mit der Zeit, Revanche, Zuschauer, eigene Töne | `schema.sql` (Grundlage) |

## Neue Version veröffentlichen
1. `APP_VERSION` in `js/app.js` und alle `?v=` in `index.html` auf die neue Nummer setzen.
2. Braucht die Version Änderungen an der Datenbank: `supabase/vN_beschreibung.sql` anlegen,
   denselben Inhalt an `supabase/schema.sql` anhängen und **zuerst in Supabase ausführen**.
3. Diese Tabelle ergänzen, committen, Git-Tag setzen (`git tag -a vN -m vN`) und hochladen (`git push --follow-tags`).
