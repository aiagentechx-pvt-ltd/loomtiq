# T03: Adopt the design's look as the loomtiq theme

| Field | Value |
| --- | --- |
| Area | `platform/ui/src/theme/` (`palette.ts`, `themes.ts`, `extra.ts`, `focus.css`), `platform/ui/DESIGN.md`, the sign-in page's colour variables in `platform/iam/src/sign-in-page.ts`, `tools/licenses/policy.json`, `package.json` |
| Goal | Every screen, and the sign-in page, uses the design's font, colours, radii and type scale, in light and dark |
| Contract | None. Token names stay the same; only their values, the font and the weights change |
| Generator | None |
| Depends on | The current theme files (`themes.ts`, `palette.ts`, `focus.css`), whose values this task changes. Before T02, so the shell is built on the new look |
| Size | About two days |

Owner decisions, 25 Nov 2026: D6 adopts the design's look. The owner allowed the OFL-1.1 licence and approved `@fontsource-variable/nunito` as a dependency.

## The design's values

From the design's "Unified status & UI system" board and the screens.

| Token role | Light value |
| --- | --- |
| Page canvas | `#f3f5f7` |
| Surface (cards, tables) | `#ffffff` |
| Text | `#1f2a33` |
| Secondary text | `#5b6873` |
| Border, divider | `#dfe5ea` |
| Control border | `#c9d3db` |
| Primary (buttons, focus ring) | `#2580a5`, chosen so white text on it passes contrast |
| Link and selected text | `#1b6688`; hover `#0e4a64` |
| Chrome (rail, top bar, navigation) | `#034f63`; hover `#04627a`; selected `#0a7ea4`; marker `#7fd8f0` |
| Table header | `#00789b` |
| Success text on fill | `#1d6b3a` on `#e5f4ea` |
| Warning text on fill | `#8a5300` on `#fdf1dc` |
| Error text on fill | `#a3262a` on `#fbe7e7` |
| Info text on fill | `#1b6688` on `#e3f1f8` |
| Management tag (indigo) | `#3949a1` on `#e7ebfb` |
| Neutral tag | `#44515c` on `#eef1f4` |
| Chart: available, allocated, QC pending, hold, quarantine, rejected | `#2f8f55`, `#4757b8`, `#8a97a3`, `#b7791f`, `#7b52c4`, `#c23b3e` |

**Type:** Nunito. Sizes 24, 16, 14 and 12; headings at weight 800; numbers in tables tabular. **Radius:** 6 for controls, 8 for cards. **Spacing:** 4, 8, 12, 16, 24. **Controls:** 38 px high on desktop, 44 px on tablets, 52 px on handhelds (the design's device rules).

## Do

1. **Font.**
   - Add `OFL-1.1` to the allowed licences in `tools/licenses/policy.json`. Note in the file, or in the licences README, that it was allowed for fonts on 25 Nov 2026 by the owner.
   - `pnpm add --save-exact @fontsource-variable/nunito` in the package that serves the web app's styles. Follow the README pattern for adding a dependency to one project.
   - Import the font once, where the theme's CSS is loaded. Set `fontFamily` in `palette.ts` to Nunito first, then the current system fallbacks.
   - The sign-in page in `platform/iam` must not load fonts from other sites (its rule). Serve the font file from IAM's own static path, or keep the system font there and write down why.
2. **Colours.** Set the light scheme in `palette.ts` from the table: the single home of hex values. Map each design role to the existing token it matches. Where the design has a role with no token (the table header), add it as an `--lq-*` extra in `extra.ts`, as DESIGN.md says.
3. **Chrome.** Add a chrome colour set for the design's teal (`#034f63`, with the hover, selected and marker values above), named for its colour, and make it the default for `topColour` and `railColour`. Keep the other sets, so saved layouts still load.
4. **Dark.** The design is drawn in light only. Derive dark values in the same hue family. Every pair must pass the existing contrast tests (`contrast.spec.ts`, `theme.contract.spec.ts`), which stay unchanged. Where a design colour fails a contrast test, adjust the value and list it in DESIGN.md's deviations table; never loosen a test.
5. **Weights and radius.** Allow weights 400, 600 and 800; headings use 800. Set the radius tokens to 6 (controls) and 8 (cards). Update DESIGN.md's type section and its "Not yet" section (the font is now shipped).
6. **Sign-in page.** `platform/iam/src/sign-in-page.ts` repeats the theme's values in its CSS variables. Update them to the same values, light and dark. Add a unit test that fails if the sign-in page's primary, text and canvas values differ from `palette.ts`, so the two can't drift apart again. Import the values if `platform/iam` may import from the theme; check `platform/iam/AGENTS.md` first.
7. Run the local gate. Build Storybook.

## Acceptance criteria and checks

- **AC1** The theme matches the design.
  - **TC1** (unit) The light scheme's canvas, surface, text, secondary, border, primary, link, chrome and status pairs equal the table above, except the deviations listed in DESIGN.md.
  - **TC2** (unit) `fontFamily` starts with Nunito; the theme sets heading weight 800 and radii 6 and 8.
- **AC2** Accessibility holds.
  - **TC3** The existing contrast and theme contract tests pass unchanged, in light and dark.
- **AC3** The font is shipped, not fetched.
  - **TC4** The built web app contains the Nunito woff2 file, and no built file references `fonts.googleapis.com` or `fonts.gstatic.com`.
  - **TC5** `pnpm licenses:check` (or the project's licence check) passes with `OFL-1.1` allowed.
- **AC4** Sign-in matches.
  - **TC6** (unit) The sign-in page's colour values equal `palette.ts` (the new test).
- **AC5** Saved layouts survive.
  - **TC7** (unit) A saved layout naming an old chrome colour still loads.
- **AC6** The gate and Storybook build pass.

## Out of scope

The app shell's structure (T02). Screen-by-screen layout changes. The handheld app's field theme.
