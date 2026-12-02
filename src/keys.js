// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Icsezer Consulting
// Vertrauenswürdige Signaturschlüssel für Datensätze (Ed25519, öffentlicher Schlüssel, raw, Base64).
// Nur Datensätze, die mit dem passenden privaten Schlüssel signiert sind, werden importiert.
// Eigenen Schlüssel erzeugen: im Daten-Repo `node tools/keygen.mjs`, dann den öffentlichen Schlüssel hier eintragen.
globalThis.OPIOID_TRUSTED_KEYS = {
  'icsezer-2026': 'bkm/i82z6VEnUh0nnLW+pR8v4y90rd6LvznUk/bYXUs=',   // Icsezer Consulting, erzeugt 02.12.2026
};
