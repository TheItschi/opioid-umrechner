# Opioid-Umrechner

Offline-fähige Web-App (PWA) zur Opioidrotation für medizinisches Fachpersonal. Sie läuft im Browser und lässt sich unter iOS über „Zum Home-Bildschirm“ installieren. Es gibt keine Abhängigkeiten, keinen Build-Schritt und kein Backend.

**Die Software enthält keine Umrechnungsdaten.** Faktoren, Höchstdosen, Hinweise, Regeln und Quellen stammen aus einem separaten, signierten Datensatz. Mitgeliefert wird nur ein kleiner Demo-Datensatz (`data/demo.json`). Die App kennzeichnet ihn deutlich, er ist nicht für die Patientenversorgung gedacht.

> Kein zugelassenes Medizinprodukt. Die Ergebnisse sind eine Orientierung für die Umstellung, anschließend nach Wirkung titrieren.

## Struktur

```
src/dataset.js          Datensatz prüfen (validate), normalisieren, Signatur verifizieren (Ed25519, WebCrypto)
src/calc.js             Rechenkern ohne eingebaute Daten: createEngine(model).convert(...)
src/keys.js             vertrauenswürdige öffentliche Schlüssel der Datensatz-Herausgeber
schema/                 JSON-Schema des Datensatzformats (Dokumentation)
data/demo.json          Demo-Datensatz
test/                   node:test mit synthetischem Test-Datensatz
app.js, index.html      Oberfläche
sw.js                   Service Worker (cache-first), VERSION bei Änderungen erhöhen
```

```bash
npm test                        # Node >= 20
python3 -m http.server 8080     # lokal testen
```

## Datensatz

Format: siehe `schema/dataset.schema.json`. Alle Faktoren beziehen sich auf Morphin p.o. (= 1) und werden als Spanne `[min, max]` angegeben.

Importierte Datensätze müssen signiert sein:

```json
{ "format": "opioid-dataset-signed", "keyId": "…", "payload": "<Datensatz als JSON-Text>", "signature": "<Ed25519, Base64>" }
```

Signiert werden die exakten UTF-8-Bytes von `payload`. Die App importiert nur Datensätze, deren `keyId` in `src/keys.js` eingetragen ist und deren Signatur gültig ist. Danach prüft sie den Inhalt mit `validate()`. Ein fehlerhafter Datensatz wird nie zum Rechnen verwendet.

In der Oberfläche:
- Herausgeber und Version stehen oben und bei jedem Ergebnis.
- Ein abgelaufener Datensatz (`validUntil`) löst eine deutliche Warnung aus.
- Der Import erfolgt über „Datensatz“ → „Datensatz importieren“. Die Datei wird nur lokal auf dem Gerät gespeichert, beim Start wird ihre Signatur erneut geprüft.

Signaturen in WebCrypto (Ed25519) unterstützen Safari ab 17, Chrome ab 137 und Firefox ab 129.

## Rechenweg

1. Tagesdosis in mg/d umrechnen (µg/h × 24 / 1000).
2. Morphinäquivalent als Spanne: Σ Dosis × [Faktor min, Faktor max].
3. Zieldosis als weiteste Spanne: [MME_min / Ziel_max, MME_max / Ziel_min].
4. Reduktion anwenden. Optionen, Voreinstellung und die Warnschwelle „hohe MME“ kommen aus dem Datensatz.
5. Bedarfsdosis: 1/n der reduzierten Tagesdosis, im Zielopioid (falls `rapid`) und in den Alternativen aus `rules.bolusAlternatives`.

## Lizenz

Die Software steht unter der **GNU Affero General Public License v3.0** (`AGPL-3.0-only`, siehe `LICENSE`). Wer die App verändert und anderen über ein Netzwerk bereitstellt, muss den geänderten Quellcode ebenfalls zugänglich machen (§ 13 AGPL). Die App verlinkt dazu in der Fußzeile auf dieses Repository.

Ausgenommen sind:
- Schrift Atkinson Hyperlegible Next: SIL Open Font License (`fonts/OFL.txt`)
- Kopfbild: Foto von Wolf Art auf Pexels (Pexels-Lizenz), bearbeitet
- Datensätze: Sie unterliegen der Lizenz ihres Herausgebers und sind nicht Teil dieser Software. Ausgenommen ist der Demo-Datensatz `data/demo.json`.

Technische Umsetzung © Icsezer Consulting 2026, Kontakt: info@icsezer.de
