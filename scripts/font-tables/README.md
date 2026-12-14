# Font tables

Builds `src/lib/render/text/figtree.fonttable`, the font file the plot engine measures and draws
text with: Figtree at weights 400 and 600, its character map, advances, pair kerning and quadratic
outlines, in the layout described in `src/lib/render/font.ts`. The drawing tables (flattened
segments in bands) are derived from the outlines when the file is opened.

The source is the app's own variable Figtree subsets, `src/lib/assets/fonts/figtree-latin.woff2`
and `figtree-latin-ext.woff2`, instanced at each weight with fontkit.

## Outlines without overlaps

Figtree's variable outlines keep overlapping contours, drawn under the nonzero winding rule: the
two strokes of a caron or a circumflex, the bar of a dollar sign or of D with stroke. The engine's
coverage sums signed areas, so ink under two contours would count twice. The build therefore
replaces each glyph's contours by their union under the nonzero rule, with Skia's path ops
(`canvaskit-wasm`, pinned). Path ops cut quadratic curves where contours cross and keep them
quadratic, so the table holds the same kind of curves as before and no flattening happens at build
time. Path ops answer under the even-odd rule; the build rewinds the result so that holes run
against their outline. Points are then rounded to whole table units (1 / 16384 em).

The build checks every glyph against its source and stops on a failure:

- the area of the merged outline equals the exact nonzero-winding area of the source, within one
  table unit times the perimeter;
- every point of the merged outline lies within one table unit of the source outline, and for a
  glyph without overlaps every point of the source lies within one unit of the merged outline, so
  nothing is dropped or moved beyond rounding.

It prints the number of glyphs that had overlaps (100 code points with the present sources: 97 of
Figtree's and the three made signs below whose parts overlap) and the largest deviations. Without
the rounding, the union agrees with the source to 0.1 unit; rounding moves points by at most 0.9
unit.

## Made characters

The plots write characters the Figtree subsets lack. The build adds them (`SYNTHETIC` in
`build.mjs`) at both weights, only where the sources map nothing:

- spaces without ink at their Unicode widths: en, em, three-, four- and six-per-em, figure (the
  width of a digit), punctuation (of a full stop), thin (1/5 em, digit groups), hair (1/10 em),
  zero width and narrow no-break (1/5 em), U+2002 to U+200B and U+202F;
- element of (U+2208): a half ring as tall as an x, open to the right, with its arms and a middle
  bar, centred on the math axis (the height of the minus sign), its strokes as heavy as the minus
  sign;
- less- and greater-than or equal to (U+2264, U+2265): the face's own chevron at 0.8 of its height,
  with a bar of the minus sign's weight under it, the whole on the chevron's centre;
- rightwards and leftwards arrows (U+2192, U+2190): the face's up arrow turned a quarter about its
  centre, then placed on the math axis.

Made outlines go through the same union and checks as the others. A character neither the sources
nor this list hold draws nothing and is reported by the engine (rule emit-glyphs).

## Kerning

Kerning is the shaped advance of a pair minus the nominal advance, taken per subset. A pair whose
two characters live in different subsets (T followed by r with caron, say) has none, because the
sources hold none: each subset's GPOS kerns only the glyphs that subset maps. The latin-ext subset
carries T, r and other base glyphs as unmapped accent components, but none of its 573 kerning
pairs at weight 400 involves an unmapped glyph (T with r is -50 units in the latin subset and 0 in latin-ext). Kerning
those pairs needs the full, unsubsetted Figtree as the source.

## Rebuild

```sh
cd scripts/font-tables
npm install
npm run build
```

The output is deterministic for the same inputs and tool versions; commit the regenerated
`.fonttable`. The font test (`tests/render/font.test.ts`) pins a hash of the derived tables and a
few advances, and checks that no glyph has overlapping contours and that coverage gives each
glyph's nonzero-winding ink; update the hash when the font changes on purpose.

## License

Figtree is by Erik Kennedy and is licensed under the SIL Open Font License 1.1. The generated table
is a modified form of the font and is distributed under the same license.
