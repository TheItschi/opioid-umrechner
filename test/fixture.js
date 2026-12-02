// Synthetischer Test-Datensatz: generische Namen, nur zum Prüfen der Rechenlogik.
export function fixture() {
  return {
    schema: 1,
    dataset: { id: 'test', name: 'Test-Datensatz', version: 't1', curator: 'Tests' },
    rules: {
      reductionOptions: [0, 25, 30, 50], reductionDefault: 30,
      bolusDivisors: [6, 7, 8, 9, 10], bolusDefault: 6,
      highMme: 120, highMmeReduction: 50,
      bolusAlternatives: ['ref_po', 'ref_sc'],
      ruleSources: { reduction: ['S1'], bolus: ['S2'], highMme: ['S1'] },
    },
    sources: { S1: { label: 'Quelle 1', url: 'https://example.org/1' }, S2: { label: 'Quelle 2' }, S3: { label: 'Quelle 3' } },
    opioids: [
      { id: 'ref_po', name: 'Referenz p.o.', unit: 'mg', factor: [1, 1], rapid: true, verified: true, src: ['S1'] },
      { id: 'ref_sc', name: 'Referenz s.c.', unit: 'mg', factor: [2, 3], rapid: true, verified: true, src: ['S2'] },
      { id: 'a_po', name: 'Wirkstoff A p.o.', unit: 'mg', factor: [1.5, 2], rapid: true, verified: true, src: ['S1'], maxDaily: 400, maxSrc: 'S3' },
      { id: 'b_po', name: 'Wirkstoff B p.o.', unit: 'mg', factor: [5, 7.5], rapid: true, verified: true, src: ['S1', 'S2'] },
      { id: 'patch', name: 'Pflaster', unit: 'ugh', factor: [100, 100], rapid: false, verified: true, src: ['S1'], note: 'Wirkbeginn verzögert.' },
      { id: 'c_unv', name: 'Wirkstoff C', unit: 'mg', factor: [2, 2], rapid: true, verified: false, src: ['S3'] },
      { id: 'spec', name: 'Spezial-Perfusor', unit: 'ugh', factor: [300, 300], rapid: false, verified: false, specialist: true, src: ['S3'] },
    ],
    hintOnly: [
      { id: 'hint_x', name: 'Ohne Umrechnung X', asTarget: 'Ziel: nur Titration.', asCurrent: 'Aktuell: keine Umrechnung.', src: ['S3'] },
    ],
  };
}
