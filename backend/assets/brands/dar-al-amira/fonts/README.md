# Dar Al-Amira faces

| File | Family | Use |
| --- | --- | --- |
| `Amiri-Bold.ttf` | Amiri | Headings and product names (the storefront's heading face) |
| `ArefRuqaa-Bold.ttf` | Aref Ruqaa | The brand name and the motto only |

Both are the Arabic subsets Google Fonts serves to the storefront (`next/font/google` in
`apps/storefront/app/layout.tsx`), taken from its `.next/static/media` build as WOFF2 and decoded to
TrueType locally (no download). The glyph outlines and the GSUB/GPOS tables are unchanged, so libass
shapes and joins Arabic exactly as the site does.

The subsets have no Latin digits, no ellipsis and no punctuation like « » ·: `media/fonts.ts` draws any
line that needs one of those in IBM Plex Sans Arabic instead.

Licence: SIL Open Font License 1.1 (Amiri: Copyright 2010-2022 The Amiri Project Authors; Aref Ruqaa:
Copyright 2015-2022 The Aref Ruqaa Project Authors). Full text: `OFL.txt` beside the fonts.
