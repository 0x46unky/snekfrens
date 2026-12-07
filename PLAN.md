# Snekfrens – Plan

Schlangenspiel im Browser mit Bestenliste und Mehrspieler für 2–8 Spieler auf einem gemeinsamen Feld.
Bauweise wie bei Ratne und Blockfrens: statische Seite (GitHub Pages), reines JavaScript ohne Build
und ohne Fremdbibliotheken, Supabase als Backend (nur über RPC-Funktionen), Deutsch/Englisch.

## Entscheidungen
| Thema | Entscheidung | Grund |
|---|---|---|
| Name/Optik | Eigener Name **Snekfrens**, eigene Farben und Figuren (Mäuse statt Äpfel) | eigenständiges Spiel; Ordnername „Schlong“ ist im Englischen ein Vulgärwort – nicht als Repo-/Seitenname nehmen |
| Hosting | GitHub Pages, keine Abhängigkeiten | wie Ratne/Blockfrens |
| Spieler | Dieselbe `players`-Tabelle wie Ratne/Blockfrens | ein Konto für alle Spiele; Spieler wird aus `fren.player`/`ratne.player` übernommen |
| Bestenliste | Neue Tabellen mit Präfix `snek_`; Zugriff nur über Funktionen | gleiches Sicherheitskonzept |
| Mehrspieler | Supabase Realtime (Broadcast), **Gastgeber rechnet** | ein gemeinsames Feld braucht eine Instanz, die über Zusammenstöße entscheidet |
| Takt | Web Worker als Taktgeber | läuft weiter, wenn der Gastgeber den Tab wechselt |
| Geheimnis | Die geheime Spieler-ID wird nie über Realtime gesendet | Spieler-ID ist das Passwort |

## Regeln
- **Solo**: Feld 20×20, eine Maus. Jede Maus +1 Länge und 10 × Level Punkte; alle 5 Mäuse ein Level,
  das Tempo steigt um 7 ms je Level (175 ms → 70 ms je Schritt). Eigener Körper = Ende.
- **Mehrspieler**: Feldgröße nach Spielerzahl:

  | Spieler | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
  |---|---|---|---|---|---|---|---|
  | Feld | 30×22 | 34×24 | 38×27 | 42×30 | 44×32 | 46×34 | 48×36 |
  | Felder je Spieler | 330 | 272 | 257 | 252 | 235 | 223 | 216 |

- Start auf einer Ellipse, alle im Uhrzeigersinn – niemand fährt frontal auf einen anderen zu.
- Mäuse: Anfangs eine; **alle 15 s eine Maus mehr gleichzeitig, höchstens so viele wie Spieler**.
  Mäuse bleiben still an ihrem Platz (als Mauskopf gezeichnet). Jede Maus +2 Länge.
- Tempo: 150 ms je Schritt, alle 20 s 4 ms schneller (min. 85 ms) – damit Runden enden.
- **Offene Ränder** (seit v2): Wer hinausfährt, kommt auf der gegenüberliegenden Seite wieder herein.
- Ausscheiden: eigener oder fremder Körper, Kopf an Kopf (beide). Der Körper verschwindet.
- Platz: Wer zuletzt übrig ist, gewinnt; bei gleichzeitigem Ausscheiden entscheidet die Länge.

## Mehrspieler-Ablauf
1. Raum anlegen → 4-stelliger Code + Link (`?raum=ABCD`); Gastgeber = älteste Sitzung.
2. `start` (Gastgeber → alle): Runde, Seed, Spielerliste (max. 8; weitere schauen zu), Gastgeber-ID. 3 s Countdown.
3. `turn` (Mitspieler → Gastgeber): Richtungswunsch. Der Gastgeber merkt sich bis zu 3 im Voraus.
4. `tick` (Gastgeber → alle, jeder Schritt): kompakter Stand – je Schlange Kopf + Richtungskette, Mäuse,
   Mäusezahl; im letzten Stand die Platzierungen (wird 3× gesendet).
5. Mitspieler weg (7 s ohne Lebenszeichen) → seine Schlange scheidet aus.
   Gastgeber weg oder 4 s kein Stand → Runde abgebrochen, zurück zur Lobby.

## Phasen
### Phase 1 – Spiel und Mehrspieler ✅ (Logik und Darstellung lokal getestet)
- Solo, Bestenliste Solo/Mehrspieler, Mehrspieler-Räume, Revanche, Zuschauer, eigene Töne
- Bot-Simulation 1–8 Spieler: Stand beim Zuschauer stimmt nach jedem Schritt mit dem Gastgeber überein
- ✅ `supabase/schema.sql` in Supabase ausgeführt
- ⬜ Bestenliste im Browser testen
- ⬜ Mehrspieler mit mehreren echten Geräten testen (Verzögerung, Abbrüche)

### Phase 2 – Feinschliff
- ⬜ Eigene Schlange beim Mitspieler sofort vorausberechnen (fühlt sich bei Verzögerung direkter an)
- ⬜ Weiche Bewegung (Zwischenbilder zwischen den Schritten)
- ⬜ Veröffentlichen auf GitHub Pages (Repo anlegen)

## Offene Punkte / Risiken
- **Verzögerung**: Mitspieler lenken mit einer Netz-Laufzeit Verzögerung (meist 50–150 ms ≈ ein Schritt);
  der Gastgeber hat keine. Für Freunde in Ordnung; sonst Phase 2.
- **Realtime-Kontingent**: Pro Schritt geht ein Stand an alle (~8–12/s). Im Free-Tier zählt Supabase
  Nachrichten je Empfänger: Eine 8er-Runde von 3 Minuten sind etwa 13 000 Nachrichten
  (Kontingent: 2 Mio./Monat, 100/s). Mehrere große Runden gleichzeitig können die 100/s erreichen.
- **Schummeln**: Der Gastgeber rechnet und könnte schummeln; jeder im Raum kann gefälschte Nachrichten
  senden (öffentlicher Kanal). Ergebnisse prüft der Server nur auf Plausibilität. Für eine
  Freundes-Bestenliste ausreichend.

## Dateien
```
index.html          Oberfläche
css/style.css       Gestaltung
js/config.js        Supabase-Projekt und öffentlicher Schlüssel
js/i18n.js          Texte DE/EN
js/engine.js        Spiellogik (ohne DOM), Übertragung des Spielstands
js/render.js        Zeichnen (Canvas)
js/input.js         Tastatur, Wischen, Touch-Tasten
js/online.js        Spieler + Bestenliste (Supabase RPC)
js/sound.js         Töne per WebAudio
js/realtime.js      Minimaler Supabase-Realtime-Client (WebSocket, Broadcast) – wie Blockfrens
js/versus.js        Räume, Lobby, Gastgeber/Mitspieler-Nachrichten
js/app.js           Verbindet alles
supabase/schema.sql Datenbank (einmal im SQL-Editor ausführen)
```
