# T01: Restyle the sign-in page to the approved design

| Field | Value |
| --- | --- |
| Area | `platform/iam/src/sign-in-page.ts` and its tests. Nothing else |
| Goal | The sign-in page follows the approved design's layout: a brand panel with a moving "thread" on the left, and the sign-in form on the right. Sign-in behaves exactly as today |
| Contract | None for sign-in: the fields, states and endpoints don't change. IAM gains one **optional** setting, `IAM_SIGN_IN_BRAND`: a JSON object, read and checked in `platform/iam/src/env.ts` next to `IAM_DISPLAY_NAME`, the same way. Shape below |
| Generator | None |
| Copy this | The page's own pattern: plain HTML, CSS and one small script, visible words in `text`, colours from the CSS variables at the top. No UI library: `platform/iam/AGENTS.md` forbids importing `@loomtiq/ui` here |
| Depends on | The configurable display name (done) |
| Size | About a day. About 300 changed lines |

## The design

The owner approved the design on 25 Nov 2026 (D10): the sign-in screen AUTH-01 in the approved warehouse screen design, with its tablet layouts. It replaces this task's earlier plan, a 70:30 split with a pointer-reactive "threads" animation. Where this file and the design differ, this file wins: it removes everything the design shows that loomtiq doesn't do yet.

**Look.** Take the layout, structure, sizes and motion from the design. Take the font from the page's existing `--lq-*` variables. Colours are the design's wherever they pass WCAG contrast, else the kit's (owner, 25 Dec, #1412). The owner adopted the design's look (D6, 25 Nov); T03 changes those variables' values for every screen, this page included.

## Layout

| Window width | Brand panel | Form panel |
| --- | --- | --- |
| 1280 px and wider | Left, 58% (`flex: 1 1 58%`), full height | Right, 42%, white |
| 900 to 1279 px | 53%: smaller headline (40 px), captions under the steps hidden | 47% |
| Narrower than 900 px | A band above the form: product name, headline and the steps. No lead paragraph | Full width below. At 390 px wide the form is visible without scrolling |

Use container queries on a wrapper, as the design does, so the layout follows the page's width. Touch targets are at least 48 px high (buttons, fields), as drawn.

## Brand panel

From top to bottom, as drawn:

1. **Product name** (from the display name), with a short tag line beside it.
2. **Eyebrow**, **headline** and **lead**.
3. **The thread:** a row of steps, each an icon in a rounded square with a name and a one-line caption, joined by a rail. A small dot runs along the rail (7 s, linear, repeating). Under the row, a dashed loop with a short label.
4. **Footer chips:** short labels, for example the regions served.

**All of this text comes from configuration**, never from `platform/iam` code (rule 8: nothing about an industry, a country, an ERP or a client in platform code). The design's text is apparel-specific: "Apparel plant operations", the steps ASN → Gate → GRN → Inspection → Inventory → Issue, ERP names, countries. It goes in `IAM_SIGN_IN_BRAND`, and loomtiq's value is set in `.env.example` and `compose.yaml`, beside `IAM_DISPLAY_NAME`.

The setting's shape (all text plain, no HTML):

```json
{
  "tagLine": "Apparel plant operations",
  "eyebrow": "Gate · GRN · Inspection · Inventory",
  "headline": "From supplier truck to cutting table —",
  "headlineAccent": "one thread.",
  "lead": "Every roll and carton traced across your plants, in two-way sync with your ERP.",
  "steps": [{ "icon": "document", "name": "ASN", "caption": "Supplier packs" }],
  "loopLabel": "Two-way ERP sync",
  "chipsLabel": "Built for apparel plants in",
  "chips": ["India", "Bangladesh", "Sri Lanka"]
}
```

Every field is optional. `steps` holds at most 6 items, and `icon` is one of a fixed list that the page draws: `document`, `truck`, `gate`, `box`, `check`, `shelf`, `scissors`. Take loomtiq's values from the design, shortened where the design's text is longer than these fields allow.

- **No configuration:** the panel shows the mark and the product name only, on the plain panel background. No default headline, steps or chips.
- **Validation:** the setting is checked with zod at start-up (R11). A bad value fails start-up with an error naming the setting and the field. Limits: at most 6 steps and 4 chips. Icons come from a fixed list of names that the page draws as inline SVG. No HTML in the text.
- **Background:** the panel uses the design's woven pattern (two repeating linear gradients) in the design's dark teal.

## The form panel: what stays, what is restyled, what is dropped

| Design element | Decision | Why |
| --- | --- | --- |
| "Sign in" title, "Welcome back" line | Restyle | Today's page has a title; take its words from `text` |
| Employee code field | Restyle | Keep today's label "Employee code". The design's "Work email or employee ID" needs email sign-in, which doesn't exist |
| Password field with Show/Hide | Restyle | Exists today |
| Caps Lock hint under the password | **Add** (owner may veto) | Small, client-side only (`getModifierState('CapsLock')`), no server change |
| Wrong-password message | Restyle | Show only what today's endpoint returns. Don't add "3 tries left": IAM slows repeated tries down rather than counting them, so it has no number to show |
| Locked message | Restyle | Today's throttled state, in the design's red alert box. Don't add "15 minutes" or "5 wrong tries" unless the endpoint returns them |
| "Keep me signed in" | Restyle | Shown only when the customer's policy allows it, as today. Don't write "30 days": the policy doesn't expose a duration |
| Returning person ("not you?") | Restyle | Exists today; the design doesn't draw it, so follow the form's style |
| Forced new password step | Restyle | Exists today (`#change-password`). Same panel, same fields and rules, in the design's field and button style. The owner confirmed it stays (25 Nov) |
| Support-desk notices | Keep, restyled | They exist today. The design draws "All systems normal" in the footer instead. Keep the notices board below the form, in the design's amber alert style. Since #1412 it shows the customer's own current notices |
| Footer: Help, Privacy, Terms, copyright | Restyle | Since #1412 the footer shows only the environment label (`IAM_ENVIRONMENT_LABEL`) |
| "Continue with company SSO" and the "or" divider | **Drop** | SSO isn't built yet (ADR-0010 is proposed) |
| Language picker | **Drop** | Not built. The page's words are in `text`, so a language choice can come later |
| "Forgot password?" link | **Drop** | No reset flow exists |
| "On a shared floor device?" badge link | **Drop** | The floor app and badge sign-in don't exist yet |
| Two-step notice | **Drop** | No two-step sign-in. The owner decided it isn't needed now (25 Nov) |
| Workspace badge (the client's group, its address, "Change") | **Drop** | Needs tenant routing, and the client's name must never be written in code |

## Constraints the design doesn't show

- **Light and dark.** The design is drawn in light only. Today's page supports both, and `sign-in-page.spec.ts` tests both. In dark, the brand panel stays dark and the form panel uses the dark surface variables.
- **Reduced motion.** With `prefers-reduced-motion: reduce`, the dot stands still partway along the rail, as the design's own CSS does.
- **No outside resources.** No fonts, scripts or images from other sites, as today. Icons are inline SVG.
- **Focus.** The first focus is still the employee code field, or the password field for a returning person.

## Acceptance criteria and checks

- **AC1** The layout follows the table above.
  - **TC1** (unit) The page renders the brand panel, then the form panel. The CSS holds the 58/42 split and the container breakpoints at 1279 and 900 px.
  - **TC2** (manual, by the owner) At 1440, 1194, 834 and 390 px wide, in light and dark, the page matches the design's layouts. The implementer writes in the pull request how to start IAM locally to check it, or that it can't start without Docker.
- **AC2** Sign-in behaves exactly as before.
  - **TC3** The existing tests (`sign-in-page.spec.ts`, `sign-in-page-api.integration.spec.ts`) pass unchanged. Every state still renders: first visit, returning person, wrong code or password, access not active, timed out, signed in elsewhere, signing in, and the forced new password.
- **AC3** The brand text is configuration.
  - **TC4** (unit) With no brand configuration, the panel shows the mark and the product name only.
  - **TC5** (unit) With a sample configuration, every headline, step and chip comes from it. a search of `platform/iam/src` for industry, country and ERP names prints nothing.
  - **TC6** (unit, `env.spec.ts`) A configuration with 7 steps, an unknown icon, or `<` in a field fails start-up with an error naming `IAM_SIGN_IN_BRAND` and the field.
- **AC4** Motion is safe.
  - **TC7** (unit) The CSS has the reduced-motion rule that stops the dot.
- **AC5** Accessible.
  - **TC8** An axe check (`axe-core`, already a dependency) reports no violations in light and dark. Text on the brand panel keeps a contrast ratio of at least 4.5:1.
- **AC6** All visible words are in `text` or in the configuration.
  - **TC9** (unit) No visible word is written into the HTML directly.

## Out of scope

SSO, two-step sign-in, email sign-in, password reset, the language picker, floor badge sign-in, and tenant routing: each is its own task with a contract, when the owner asks for it. The plant picker after sign-in (AUTH-03) is the branch step, restyled in [T04](T04-choose-branch-page-redesign.md). Adopting the design's font (D6).
