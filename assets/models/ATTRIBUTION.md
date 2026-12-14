# Modelli anatomici

`corpo.bin` e i modelli in `distretti/` sono ricavati da **BodyParts3D**, © The Database Center for Life Science, distribuito con licenza
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

- Fonte: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/ (versione 4.0, albero part-of, OBJ 99%).
- Licenza: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
- Citazione: Mitsuhashi N. et al., *BodyParts3D: 3D structure database for anatomical concepts*, Nucleic Acids Res. 2009;37:D782–5, doi:10.1093/nar/gkn613.

**Modifiche:**
- sono state selezionate la pelle, lo scheletro e 12 gruppi di strutture (le zone della mappa);
- gli assi sono stati convertiti (Z-su → Y-su);
- le mesh sono state semplificate con meshoptimizer, da circa 1,7 milioni a circa 100.000 triangoli;
- le coordinate sono state quantizzate a 16 bit in un formato binario proprio.

Per i distretti sono state usate anche le strutture dell'albero IS-A (muscoli, tendini, nuclei encefalici), ritagliate attorno al distretto.

Gli script sono in `tools/build-corpo.mjs` e `tools/build-distretti.mjs`.

## Avatar femminile, seno e pelvi femminile

`corpo-donna.bin`, `distretti/seno.bin` e `distretti/pelvi-donna.bin` sono ricavati dal **Human Reference Atlas** (HuBMAP, National Institutes of Health), *3D Reference Organ Set United, Female* v1.10, distribuito con licenza [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

- Fonte: https://cdn.humanatlas.io/digital-objects/ref-organ/united-female/v1.10/assets/3d-vh-f-united.glb (https://humanatlas.io)
- Citazione: Börner K. et al., *Anatomical structures, cell types and biomarkers of the Human Reference Atlas*, Nat Cell Biol. 2021;23:1117–28, doi:10.1038/s41556-021-00788-6.

**Modifiche:** selezionate la pelle, alcune ossa e 10 gruppi di strutture per l'avatar; per i distretti le strutture di mammella e pelvi femminile; coordinate convertite in millimetri, mesh semplificate con meshoptimizer e quantizzate a 16 bit nello stesso formato degli altri modelli. Lo script è `tools/build-donna.mjs`.
