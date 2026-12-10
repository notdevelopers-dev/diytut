# Fonts

Typeface **e-Ukraine** (Ministry of Digital Transformation of Ukraine), used in the design:

- `e-Ukraine-Regular.otf`, `e-Ukraine-Medium.otf` — body text and labels
- `e-UkraineHead-Regular.otf` — headings
- `e-UkraineHead-LOGO.otf` — the ДійТут logo

Source: the official archives `e-Ukraine.zip` and `e-Ukraine-Head.zip` from
https://thedigital.gov.ua/fonts. The font is published under CC BY 4.0
(attribution: the Ministry and the Committee for Digital Transformation of Ukraine).
The archives do not include a license file, so the license is taken from that
site's statement and from the typeface's public mirror.

The `@font-face` rules are in `src/styles/globals.css`; `index.html` preloads all four
files so text does not render in a system font first and then switch.
