# loomtiq theme design rules

Read this before you build or review a screen. It is the loomtiq theme design system, rewritten for people who build with `@loomtiq/ui`. It describes kit 1.2.0, "Clean Teal".

Every colour value lives in `src/theme/palette.ts` and nowhere else. This file names tokens and variables, not values. The one exception is the deviations table at the end.

Product code does not import `antd`. Use the components and controls that `@loomtiq/ui` exports. The antd token names below are for work inside `platform/ui`.

## How the theme reaches a screen

- `UiKitProvider` builds the theme with `buildTheme(scheme, density)` and sets the `--lq-*` variables from `src/theme/extra.ts` on its root element.
- `colorScheme` is `light`, `dark` or `system`. The default is `system`, which follows the operating system and changes without a reload.
- `density` is `compact`, `comfortable` or `spacious`. The default is `compact`.
- The outermost `UiKitProvider` also sets the page's `color-scheme` and the body's canvas and text colours, so native scrollbars and the page around the root follow the scheme. It puts them back when it unmounts.

- Values that antd has no token for (category tones, chart series, chrome, the changed-field colours) are `--lq-*` variables. Never copy a value out of `palette.ts` into a stylesheet. Use the variable.

- Do not hard-code antd's derived 1 to 10 palette steps.

## Principles

1. **Content leads, decoration follows.** Calm neutral surfaces, restrained category colour, compact labels, explicit status text.
2. **Colour organises, words decide.** A tone groups information. It never carries a state on its own. Every status has a visible word.
4. **Same screen in light and dark.** Dark swaps semantic colours. Information, actions and structure stay the same.
5. **Flat by default.** Cards rest flat on a hairline border. Only floating things (menus, popovers, dialogs, toasts) get a shadow.
6. **Dense, not cramped.** The type scale suits data-heavy screens: 13px controls and tables, 14px body.

## Content

- Use real product wording in sentence case. Buttons start with a verb: "Save changes", "Raise ticket".
- Every status is a word in a badge or chip, coloured by its pair: success, warning or error text on its `Bg` token.
- An error says what to do, under the field that caused it: "Enter a name."
- Keep units and precision explicit. Show an unavailable value as unavailable, never as zero.
- Money and numbers follow the tenant's locale: grouping and symbols come from `Intl` for the locale the screen is given (`en` groups `386,400.00`; `en-IN` groups `3,86,400.00`). Format money with `formatMoney` from `@loomtiq/money`, never through a JavaScript number. Dates are `DD/MM/YYYY`; format them with the helpers in `src/datetime/format.ts`.
- Fields have persistent labels. Never use a placeholder as the label.
- All visible copy is a key in `src/i18n/en.ts`.

## Colour

- Page: `colorBgLayout`. Cards, tables and dialogs: `colorBgContainer`. Quiet fills (table header, hover, read-only): `colorFillTertiary` and `colorFillAlter`.
- Text: `colorText`. Secondary text: `colorTextSecondary`. Headings use `colorTextHeading`, never the primary colour.
- Separators and decorative lines: `colorBorderSecondary` and `colorSplit`. Anything interactive (inputs, selects, checkboxes, outline buttons) is outlined in `colorBorder`, which holds 3:1.
- `colorPrimary`, `colorLink` and `colorPrimaryText` are the foreground roles: links, selected accents, current navigation. `colorPrimaryBg` and `controlItemBgActive` are the selected fill.
- Status: `colorSuccess`, `colorWarning`, `colorError` and `colorInfo`, each with `Bg` and `Text` aliases. Show a status as its `Text` colour on its `Bg` fill. Solid status fills with text on them, such as a solid `Tag` or a status `Badge` with text, are not used: the dark status fills are too light for a white label. The notification `Badge` count is the one solid fill with text, and the theme pins it to the danger button fill in both schemes.
- Disabled content uses `colorTextDisabled` on `colorBgContainerDisabled`. Use it for disabled content only.
- Dialog backdrop is `colorBgMask`.
- **Category tones** (cyan, orange, violet, amber, teal, blue, rose, indigo) are `--lq-tone-<name>`, `-strong`, `-soft` and `-border`.
  - The base tone is for rails, dots, bars, icons and chart series.
  - Chips, category badges and metric cards use `-strong` text on `-soft` with `-border`.
  - Untoned chips stay neutral. Use at most five tones on a screen.

- **Charts** use `--lq-chart-series-1` to `--lq-chart-series-4`, always with labels, markers or line styles. Never rely on colour alone.
- **Avatar identity colours** are `--lq-avatar-1` to `--lq-avatar-6`, each with `-ring`, and `--lq-avatar-text` for the white initials. `Avatar` picks one from a stable hash of its `seed` (`avatarTone`); a screen seeds every avatar of one person with the same key, such as the lowercased employee code, and draws a 2px surface gap, then a 2px ring in the `-ring` colour: a pale tint in light, the solid at 45% in dark. They are a product-owner exception (Administration overview) to the five-tone limit: drawn on avatars and on Quick access icon wells only, never on a chip, row, chart or text, and they carry who a person is, not a category or a status. Every pair holds white initials at 4.5:1 (`contrast.spec.ts`).
- **Changed fields** use `--lq-color-changed-bg` and `--lq-color-changed-border`. The "Changed" label is `--lq-color-changed-border` text.
- **Chrome** (header and side menu) uses `--lq-chrome-bg`, `--lq-chrome-text`, `--lq-chrome-text-active`, `--lq-chrome-hover`, one `--lq-chrome-marker` on the current item, `--lq-chrome-current` for the current item's text and `--lq-chrome-on-marker` for text drawn on the marker (the avatar initials). `--lq-color-inverse`, `--lq-color-inverse-text` and `--lq-color-inverse-text-secondary` are the inverse surface of toasts: the chrome colour with white text in light, and the light text colour with the canvas colour as text in dark. Page tooltips and the selected segment of a `Segmented` use the same inverse pair (the Tooltip and Segmented component tokens). `colorBgSpotlight` stays the chrome colour, and tooltips inside the header and rail keep it.
  - A region painted with a chrome colour set also sets `--lq-chrome-border`, `--lq-chrome-field` (the search button and create button fill) and `--lq-chrome-field-border`, scoped to that region. Every `--lq-chrome-*` variable of the set is set on the header element, on the header's popup layer and on the rail element, so each reads its own set. The shell root keeps Ink's values, which is why the sign-in page and the side panel border stay Ink.
- The light teal for tints and secondary actions is `--lq-primary-tint`.
- `--lq-canvas`, `--lq-surface`, `--lq-text`, `--lq-text-secondary` and `--lq-primary` mirror the antd tokens for plain CSS. `--lq-inset` is the recessed fill (table header and totals, key caps, multi-select tags), muted in light and the canvas in dark. `--lq-hover` is the hover fill for menu items, options and rows, muted in light and the border colour in dark.
- Popups, dialogs and drawers sit on `colorBgElevated`: the surface in light and the muted colour in dark. `--lq-negative` is the error text colour, used for the invalid-field border.
- `--lq-border` is the hairline between resting regions and `--lq-muted` the quiet fill, for plain CSS. `--lq-primary-soft` is the selected fill. `--lq-warning` on `--lq-warning-soft` is a warning note, and `--lq-negative` on `--lq-negative-soft` an error summary. `--lq-control-border` outlines a plain control and `--lq-disabled` is disabled content.
- No `--lq-*` extra is named `--lq-color-<antd token>`. With the `lq` prefix, antd declares that name on its own components.


## Themes

Light is the first theme. Dark changes the semantic colours rather than inverting the page: deep teal-grey surfaces, and foreground roles that lighten within the same hue. Buttons keep their light-theme fills in dark so that white labels hold 4.5:1.

Do not branch on the scheme in a screen. Use tokens and variables, and the right value arrives in both. In a test or story, force one with `colorScheme`.

## Density

Colours, radii and shadows are the same in every density. Sizes change, and so does the text in fields, options and tables (13 compact, 14 comfortable).

|                                      | Compact (Console, the default) | Comfortable (Workspace) | Spacious    |
| ------------------------------------ | ------------------------------ | ----------------------- | ----------- |
| `controlHeight` (SM and LG)          | 32 (24, 40)                    | 36 (28, 40)             | 48 (36, 60) |
| Text in fields, options, table, grid | 13                             | 14                      | 13          |
| AG Grid row and header               | 36 and 40                      | 44 and 36               | 56 and 52   |
| antd table cell padding (block)      | 8                              | 10                      | 18          |

Comfortable is the size of the C1–C3 component pages in the approved screen design. Only comfortable also sets these sizes (`comfortableSizes` in `themes.ts`):

- button padding 14 (10 small) with a 6px icon gap
- tabs 40 high, 24 apart
- 28px pagination items
- 18px checkboxes and radios
- a 36 by 20 switch
- 32px date cells
- 24px step icons

The grid's cell padding is 12 in comfortable and 16 otherwise. The type roles are the same in every density: tooltips 12, form labels and the breadcrumb 13. So are the alert padding (9 10 9 14) and the dialog title (16).

The numbers live in `densityMetrics` in `src/theme/themes.ts`. The grid reads them through `src/theme/grid.ts`, and `--lq-grid-row-height` and `--lq-grid-header-height` carry them to CSS. Master lists and the current app are compact. The shell layout's `density` sets it for the shell. A Workspace screen outside that gets it by nesting a `UiKitProvider` with `density="comfortable"`. A nested provider takes the time zone, colour scheme and density it is not given from the provider around it, and leaves the document alone.

antd `Table` headers use the same cell padding as rows, so in comfortable both are about 44px high. The 36px header applies to AG Grid only.

## Typography

- Roles:
  - body: `fontSize` 14
  - controls, tables and menus: 13, set per component (Button, Input, Select, Table, Menu)
  - captions: `fontSizeSM` 12
- Figures use tabular numerals and align right.
- A record's code (employee, branch, unit, cost centre) is `Code`, or the grid's `code` column type: the body font in tabular figures, in the colour of where it sits. Never monospace, a chip or the primary colour. A short class code (CO, RO, BR) stays `.lq-code-tag`.

## Space and shape

- Space is a 4px grid: `sizeUnit` 4 and `sizeStep` 4. Use the antd `size*` and `margin*` tokens, not loose pixel values.


- `boxShadow` and `boxShadowSecondary` are the floating shadow, two layers, with its own dark value. Cards have no shadow.
- Shell measures: `--lq-header-height` and `--lq-sider-collapsed-width`, with the other shell sizes in `src/theme/shell-metrics.ts`. The screen list's width is the layout's `siderWidth`.

## Motion

- Every duration and curve lives in `src/theme/motion.ts`. antd's `motionDurationFast`, `motionDurationMid`, `motionDurationSlow`, `motionEaseInOut` and `motionEaseOut` are set from it, in every scheme and density, page and chrome.
- Durations: fast 120ms for hover, press and focus; mid 200ms for menus, popovers, drawers and the side panel; slow 280ms for page-level changes. Plain CSS reads `--lq-motion-fast`, `--lq-motion-mid` and `--lq-motion-slow`, never a loose value.
- Curves: `--lq-motion-ease` for things that enter or change, `--lq-motion-ease-exit` for things that leave.
- Animate `opacity` and `transform` only. Nothing that moves the layout (width, height, margins, position).
- Reduced motion: when the system asks for it, `UiKitProvider` builds the theme with `motion: false`, so antd skips its animations, and `focus.css` cuts every transition and animation under `.lq-root` to 0.01ms.
- The values are the kit's first choice and are open for design to confirm.

## States

- Focus is visible on every interactive element. The ring is `--lq-color-focus-ring`. Inside the header and side menu it is the set's `textActive` (white on Ink), because the teal ring is too faint on the chrome: `.lq-chrome` sets `--lq-color-focus-ring` to `--lq-chrome-text-active`, and the chrome theme sets `colorPrimaryBorder`, which antd's menu uses for its ring, to the same colour. Tenant branding cannot change the focus ring (technical plan D21).
- A choice drawn as a tile or swatch hides its radio input, so the ring goes on the tile. A tile carries the class `lq-choice-tile`, and `focus.css` draws the ring on `.lq-root .lq-choice-tile:has(:focus-visible)`. This uses the CSS `:has()` selector. antd 6.6.8 already uses `:has(:focus-visible)` for this same wrapper, so the kit rule adds no new browser requirement.
- `colorPrimaryBorder` is set to the primary colour, so antd's focus outlines hold 3:1.
- Primary and danger buttons use their own fills in both schemes, with hover and active states and a white label. In dark, a default button's hover and pressed text and border are the dark primary, because antd would otherwise derive them from the light fills.
- Icon-only Delete stays a neutral icon button with an accessible name. Only a text-labelled Delete is danger styled.
- Loading keeps the layout: skeleton rows, and a spinner for short waits.

- A block that cannot show its content draws its state (the canvas's State illustrations and Block states boards): the drawing, a short title, the reason in secondary text, and at most one action, centred. `StateArt` holds the drawings, 120 by 96 in a block and 200 by 160 on a full page (`size="page"`), drawn only from `--lq-*` variables so they follow the scheme; they are `aria-hidden`, and the title carries the meaning.
  - `ErrorState` shows "Did not load" with Try again, or "Connection lost" when the browser reports it is offline. A failed request alone does not prove the connection is gone.
  - `NoAccessState` shows "No access" with the screen's own message, and takes an action such as Request access. A screen that is nothing but this message uses `size="page"`: the larger drawing and a `fontSizeHeading2` title (the canvas draws 18px, which the type scale does not have).
  - A block under 200px tall, such as a My Home widget, shows an icon instead of the drawing.
- Information uses the blue tone, except in an alert: the C1 canvas draws an information alert in the primary colour on `colorPrimaryBg`. A changed field uses the amber tone with its strong border.
- A field shows focus, and a problem, as its border plus a 1px ring of the same colour outside it (`activeShadow`), which reads as the canvas's 2px border. Its hover border is the text colour.

## Shell and layout

- The shell layout is one plain object, `LayoutConfig`, in `src/shell/layout/config.ts`. It holds the rail, the header colour (`topColour`), the rail colour (`railColour`), the navigation layout (`nav`), the tabs bar (`tabs`), the navigation side, collapse, widths, side panel, page chrome, status bar, theme and density. ADR-0015 has the reasons.
- `LayoutProvider` holds it and mounts the `UiKitProvider` from its theme and density. Read or change the saved layout with `useLayout()`: `config` and `update(patch)`. The shell renders the saved layout. It is kept in the browser's local storage and merged over the defaults on load.
- The five presets are data in `layoutPresets`: Default, Classic, Compact, Light and Focus. A preset is a patch, and `activePreset(config)` returns the first preset whose fields the config matches, or null. `availablePresets` drops a preset whose layout row is not available. Every row is available, so all five show.
- The Layout and colours screen edits a draft, not the saved layout. `useLayoutDraft()` gives the draft API:
  - `draft` is the saved config while no draft is open, and `dirty` is true when the draft differs from it. `dirty` ignores `collapsed`, `siderWidth`, `aside.open` and `aside.width`, which the shell changes as it is used. `preset` is `activePreset(draft)`.
  - `set(patch)` and `choose(key)` change the draft. `save()` makes it the saved config and does nothing unless `dirty`. `discard()` drops it. `reset()` saves the default layout: every field returns to its default, including the side panel mode, page chrome, the status bar and resizable, and the theme is dark when the operating system prefers dark at that moment, else light, except the four view fields above (`collapsed`, `siderWidth`, `aside.open`, `aside.width`), which keep their current values.
  - `undo()` restores the saved config and the draft as they were before the last save or reset, one level. It keeps the current fold and widths. `canUndo` says whether there is one to restore.
  - The screen leaves a dirty draft in the provider when it unmounts. The host page must call `discard()` when it leaves (the web host does, in `layout-screen-page.tsx`).
  - `update(patch)` from `useLayout()` changes the saved config and also reaches an open draft, so a fold or resize made while the screen is open is not lost.
- The screen is `LayoutScreen` from `@loomtiq/ui/layout-screen`, loaded from a lazy route so it stays out of the sign-in chunk. The web app reaches it from the account menu item "Layout and colours", at `/settings/layout`. The route has no permission, because it edits the signed-in user's own view. Its handle sets `ownsFrame`: a host route that draws its own `PageFrame` sets it so the host does not draw a second page heading. The web route page guards leaving with unsaved changes, reading `dirty` from `useLayoutDraft()` and passing it to the session's dirty flag, which also drives the switch guard and the browser's unload prompt.
  - The controls are radio groups, each named with its section heading. A group that is off is disabled and says why in text tied to the group with `aria-describedby`: the rail group on a layout with no rail, and the rail colour on a layout with neither a rail nor a tree. Swatches have an edge on every swatch, a tick on the chosen one, and the kit's focus ring through `lq-choice-tile`.
  - The preview is the real `ShellFrame` with `preview` set, on a fixed 1280 x 800 stage scaled to the width it is given and never scaled up. On the side-by-side layout screen it is also scaled to the room left below it (never under 0.4), so the whole picture shows without scrolling. It uses sample navigation and pages (home, an orders list and a purchase form), is `inert` and `aria-hidden`, and sits behind an element with `role="img"` whose label describes the draft.
  - Save and Reset sit in the page actions, and `Ctrl S` saves. After Save or Reset a toast with Undo opens at the bottom of the viewport, clear of Reset, Save and the header, as a status notification, rendered after the page actions so Undo is the next tab stop. After Save, focus moves to Reset, because Save turns off as it succeeds. The toast closes when the draft changes again, because an Undo then would drop the newer edits.
  - The default layout is still layout A, the current look. Changing it to the board's default (layout L) is step 5 of the design and needs an amendment to ADR-0015.
- Navigation layouts: all eleven rows of `navLayouts` are drawn. The parts layout A uses (rail, strip bar, side list, side group) and the menu button load with the shell; the other parts sit in `parts/more.ts`, which `lazyPart` loads in its own chunk on first use, inside a `Suspense` boundary per region. The layout screen calls `preloadNavParts()` when it opens, so its preview does not wait.
  - L: the strip holds the module's sections, each a menu of its screens (a module with no sections lists its screens). The row wraps rather than folding into an overflow menu, because a folded section could not open its own menu.
  - C: the side column is a tree of every module, then its sections and screens, painted with the rail colour. The current module starts open, and a module the selection moves to opens too.
  - D and E: the modules are a row in the header. In D a module opens its first screen and the side list groups its screens. In E a module opens the mega menu, its sections as columns of screens across the top of the page. The row sits after the branch button (`ShellFrame` draws `header`, then the top part, then `headerEnd`). On a wide screen it takes room before the search does, up to 480px (`clamp(0px, 100vw - 1000px, 480px)`), and the modules that do not fit fold into antd's overflow menu.
  - F: one header button names the current module and opens a menu of modules; the strip has two rows, the sections and the current section's screens.
  - G: a module on the rail with more than one screen opens a fly-out beside it with the module's sections and screens. It opens when the pointer rests on the module for 150ms, without moving focus, and closes 300ms after the pointer leaves both the module and the fly-out (`flyHoverDelay` in `shell-frame.tsx`). A click or Enter opens it too, and a fly-out opened that way, or clicked while the pointer holds it open, takes focus and stays until it is closed. A module with one screen has no fly-out: its button opens the screen, and on the icons rail it keeps its tooltip. With the rail hidden the drawer lists screens as well as modules.
  - H: the strip is a trail of the module, section and screen, each a button with a menu of the others at its level.
  - J: a Menu button before the page title opens every module and screen as a tree. The title row (`lq-frame-title-row`) always wraps the title slot, so the slot keeps its node on every layout.
  - K: the header's menu button opens the drawer, which lists modules and screens on any width.
  - A fly-out (E, G) or the title menu takes focus when it opens, closes on Escape with focus back on its opener, and closes on a press outside it. Picking a screen closes it. The preview draws the fly-out open on the current module. On a narrow screen every layout uses the drawer: the header, title and fly-out parts give way, and only the strip of a row whose drawer lists one section's screens stays.
  - Dropdowns and menus that these parts open stay inside their own `nav`, so they keep the region's theme and landmark.
  - The look comes from the spec's parts table and the antd tokens. The approved screen design was not available for this change, so it has not been checked against the board.
- Tabs bar: `tabs` in `LayoutConfig` shows a row of the screens opened this session under the header and the strip, on any layout. `AppShell` keeps the list in `sessionStorage` and gives `ShellFrame` `openScreens` and `onCloseScreen`; the preview passes a fixed sample list. It is a `nav` named "Open screens" of buttons with `aria-current`, not `role="tab"`, and one screen stays mounted. Switching goes through `onNavigate`, so the unsaved-changes guard runs. My Home (key `my-home`) is first and has no close button. The bar uses antd tokens only, reads no layout id, and never remounts `main`.
- My Home: `MyHome` (`src/shell/my-home.tsx`) is the landing page. An optional `greeting` heads it: "Good morning, <name>" by the browser clock, then the division, the employee code and the last sign-in in the branch time zone ("First sign-in" when `lastSignInAt` is null, nothing when it is absent), each left out when not given. Below it are the user's widgets. The web app serves it at `/`, open to every signed-in user, and adds a Home module with the `my-home` screen to the navigation. Not built yet: figures and waiting lists.
- My Home grid: widgets sit on a 12-column grid with a `token.size` gap. A widget's span depends on the width: at <768 every widget spans 12, from 768 to 1199 a span up to 6 becomes 6 and a wider one 12, and from 1200 it keeps its saved span (3, 4, 5, 6, 7, 8 or 12).
- My Home widgets: a widget declares an id, a label key, a screen key or none, a default span and a component. It is never drawn or offered without its screen (`canUse(screenKey)`), though a saved key the user cannot open is kept. With no saved layout every usable widget is placed in registry order at its default span. Each widget has its own boundary: a failure shows "Did not load" and "Try again", and the others keep working.
- My Home customising: Customise opens an editing mode with Add widget (a panel with search and two lists, "On My Home" and "Add"), Remove, Reset and Done. Suggestions are the usable widgets not placed and not dismissed, shown under "Suggested"; they can be hidden or removed one at a time. Adding ("1 widget added", "{count} widgets added"), hiding the suggestions ("Suggestions hidden") and Reset ("My Home reset") show a toast with Undo; Remove and removing one suggestion do not. Each widget can also be arranged, as on a phone: drag its card onto another to move it there (a later card lands after the target, an earlier one before it; the dragged card fades and the target shows a dashed primary outline), or use its Arrange menu (the more icon before Remove) with Size (Small 4, Medium 6, Large 8, Full width 12; a saved 3, 5 or 7 shows as the nearest, a tie as the smaller), Move earlier and Move later. Size is offered from 1200px only, since narrower grids flatten spans. Moves and sizes save at once with no toast, work on ids so saved widgets the user cannot open keep their place, and keep focus on the moved widget's Arrange button. Dragging uses the browser's own drag and drop, with no library; on touch screens the menu is the way to move.
- My Home look:
  - The Add widget panel is 340px wide from antd's `sm` breakpoint (576px) and the full width below it, so no strip of the page shows beside it. The title sits left and the close button right. The search is a Filled field with its label kept visible. Each row is 44px, inset 20px; the check mark (success colour) and the 28px outlined add button share one column.
  - A toast raised while the panel is open is a quiet line in the panel's footer: the text, then a link-style Undo. The floating toast on the page is unchanged.
  - Suggestion chips are 32px pills, each an add part and a 14px dismiss mark. The dashed add tile in Customise is 160px tall with the plus over the label in the link colour.
  - A widget that fails shows "Did not load" with the unplugged-cable icon on the warning tone and Try again, centred, with no sentence.

- Quick access (`QuickAccess`): a 5-column widget of shortcut tiles, four a row. Each tile is a 40px icon well (radius 10px, the module's rail icon at 20px in `--lq-avatar-text` on an avatar identity colour, `--lq-avatar-1` to `-6`, one per module) over a 12px semi-bold one-line label. The last tile is a dashed Add (`colorBorder`, secondary text), the only tile when nothing is saved. Add opens a panel like Add widget: "Search screens", then "In Quick access" (each with a Remove text icon button) and "Add" (each with an outlined add button, disabled at the limit). The host passes the placed and available screens, already limited to those the user may open; the web app stores the screen keys in `quickAccess` and never rewrites a saved key the user lost.
- My Home list widgets: a widget that is a list sets `flush`, so its body runs to the card's edges, and draws `lq-home-rows`: 48px rows under a hairline, inset 20px, each a link with a 32px soft icon tile, the name in the label weight, what it is in the secondary colour, and a short "when" on the right from `formatBranchRecent` (the time today, the weekday for the six days before, then the day and month, all at the branch). With no rows it shows one line in the secondary colour ("Nothing yet"), 120px tall, with no picture and no button.
- My Home Recent: `RecentBody` lists the screens and records opened lately. The web app records them in the shell layout (`recentFor`, `recordRecent`), in `localStorage` under the tenant and the user, at most 20 and the same path at most once a minute. A screen is listed by its name; a record by the last part of its path, with its screen's name beside it. No status is shown, since it would go stale. It shows five a page; with more, a footer under the rows gives the range ("1–5 of 12") and previous and next icon buttons, the grid pager's `lq-grid-pager` look. On draw it leaves out a screen the user no longer holds and an item of a branch other than the tab's; no route marks its records as a branch's yet, so today every item is kept with no branch. Every list is removed when the session ends: sign-out, time-out, or signed in elsewhere.
- My Home My tickets: `TicketsBody` lists the user's own newest tickets in the same rows: the number, the status and when it last changed. No frame draws its body (the canvas names it only in the Add widget panel), so it follows Recent. The rows are not links, since the web app has no tickets route yet. It shows a skeleton while reading and "No tickets" with none; a failed read is the frame's "Did not load". The web app reads `GET /support/tickets?scope=mine` and shows five; the widget needs `support.tickets.view`, and a refresh that fails keeps the rows already shown.
- My Home Periods: `PeriodsBody` lists periods of the year the header holds in the same rows: the period's name, its state (Open, Soft closed, Closed) and "Current" on the right for the period being worked in, marked `aria-current="date"`. No frame draws its body (the canvas names it only in the Add widget panel), so it follows Recent. The web app shares the year menu's `GET /auth/financial-years` read and shows five periods around the earliest one not closed, or the last five in a year with all closed; until `GET /auth/context` carries the business date the date is not used. It shows a skeleton while reading and "No periods" with no branch or no years; a failed read is the frame's "Did not load".
- My Home host: the host passes `home` (the saved layout, `null` for the default, `undefined` while reading), `editable` (`false` after a failed read, so Customise is not offered) and `onSave(next | null)`. The web app keeps them in the user's preferences (`useHomePreferences`), and the greeting, `widgets` and `canUse` come from its registry and menu. The greeting reads `GET /auth/context` and falls back to the menu while that read is pending or when it fails. The web app places no "Where you are working" or "Your screens" widget: the canvas draws neither.
- Change password: `AppShell` takes `onChangePassword`, which adds "Change password" to the account menu just before Sign out. The web app answers it with the change-password dialog from `@loomtiq/access/ui`, loaded lazily on first open so it stays out of the shell chunk. `TextField` takes `autoComplete="current-password"` for a field that asks for the password in use; other password fields stay `new-password`.
- Regions: the header, the module rail, the screen list, the work area, the side panel and the status bar. The work area's `main` (the skip link's target) holds the page title slot, the page and the footer slot. The header stays one row: the branch button's text is cut short, and the account shows initials (the user menu names the user). The rail and the screen list follow `navSide`. The side panel sits opposite them, and pushes the work area or floats over it (`aside.mode`).
- The header band is 52px, left to right: the "All modules" button (with `modules`, it opens the All modules launcher; without it, the product switcher shows for two or more products), the logo, the branch button (the scope switcher), the search button, then the financial-year chip, Create, notifications and the account. The search, chip and Create button show only when `AppShell` gets `globalSearch`, `year` or `onCreate`.
- Header search documents (`documentSearch`): with it, the search reads "Search screens and documents" and the dialog shows scope chips (All, Screens, Documents) under the field, as `aria-pressed` buttons. From two characters it asks the host 200 ms after the last key and cancels the request a newer query replaces; the Screens chip sends nothing. Matching screens come first, then a "Documents" group: a violet icon well, the number in the strong weight, the party or subject, and a short note in the secondary colour. A quiet line under the list says "Searching documents…", that documents did not load, that more matched, or that some may be missing. With nothing at all it says "Nothing matches".
- Header search (`globalSearch`, canvas "Command search mockup"): the header shows a search button (search icon, "Search", the `Ctrl K` key; up to 340px, on `--lq-chrome-field`). The button, `Ctrl K` or `Cmd K` opens the command search: a dialog `min(640px, 100vw - 32px)` wide, 96px from the top, outside the chrome layer and named by the search label.
  - The field is a borderless combobox at the top with `Esc` on its right. It fills the top of the dialog, so its focus indicator is a 2px `--lq-color-focus-ring` line under the field rather than a ring round it (a deliberate exception to the focus rule above). It lists the screens in `navigation`, which holds only the screens the user may open, filtered by screen name or module name with `searchScreens` (`src/shell/layout/screen-search.ts`): screens matched by name come first, then those matched only by their module.
  - Each option is a 44px row: a 28px cyan icon well, the screen with the matched text in the primary colour, and its module. The active option has the primary-soft fill and an `Enter` key. The arrow keys move it (`aria-activedescendant`); Enter or a click opens the screen through `onNavigate` and moves focus to `main`.
  - With nothing left it shows a search icon, "No screens match “…”" and Clear search. A footer lists ↑↓ Move, Enter Open and Esc Close, and hides below 576px.
  - Escape or a click on the mask closes it and puts focus back on the element that had it before, or on `main`.
- The status bar (`statusBar`: `environment`, `businessDate`, `version`, `onHelpdesk`, `onHelp`) shows when the layout's `statusBar` is on and the prop is given.
- The branch button opens "Change branch": a search field labelled "Search branches", then each branch as a `menuitemradio` with its name and code (`ScopeOption.code`), the current one checked. Search matches the name or the code; with nothing left it says "No match" with "Clear". A branch marked `unavailable` (the web app marks one the API refused with `AUTH-006`) shows "Unavailable" and is disabled. One branch shows as text, with no chevron and no menu. The search takes focus when the menu opens, the arrow keys move through the branches, and Escape or a choice closes it with focus back on the button. While `scope.switching` is set the button spins and the page is hidden under a skeleton, still mounted, so a refused switch leaves it as it was. A new `scope.switched.key` shows the "Now in <branch>" toast (`role="status"`, bottom centre, ten seconds) with Undo, which asks to switch back through the same guard. `scope.switched.notice` replaces the text: the web app uses it when the tab's branch left the user's scope and the tab fell back to the default ("Hillside plant is no longer available. Now in Riverside plant."), with no Undo. The button's accessible name is "Branch: <company>, <branch>", or "Branch: <branch>" with no company.

- Financial-year chip (`year`: `years`, `currentId`, `onChange`, `switched`). With two or more years it opens "Change financial year": each year with an Open or Closed chip, the current one checked, arrow keys and Escape as in the branch menu. With one year it is text, with no chevron and no menu; with none it is not drawn. A closed year reads "FY … · View only" with a lock, on the warning pair (`colorWarningText` on `colorWarningBg`). A change goes through the same unsaved-changes guard as the branch, naming both years, and ends with "Now in FY …" and Undo; `switched.notice` replaces that text, with no Undo, when the held year closed and the tab moved.
- Notifications (`notifications`, canvas C1 frames C1Notifications and C1DarkNotifications): the bell carries the solid count badge, `9+` above nine, with the count as screen-reader text. It opens a 380px panel: "Notifications" and Mark all read (off when nothing is unread), then All and Unread tabs, Unread with its count. Each row is 56px: a 32px icon tile in its tone (`-strong` on `-soft`: warning amber, error rose, success teal, info blue), the title from the catalogue, the subject and any note in the secondary colour, and the time from `formatBranchRecent` over an unread dot whose word is screen-reader text. A row the user can no longer open has no link. It shows a skeleton while reading, "All caught up" with no rows, and the widget's "Did not load" with Try again. There is no "View all" until the inbox exists. The host reads the rows when the panel opens; without `notifications` the bell reads "All caught up".
- All modules launcher (`modules`: `pinned`, `onPinChange`). A sheet that drops from under the header (an antd top `Drawer`, offset by `headerHeight`, so the grid button stays in view and closes it), its content centred at 1120px: a filled "Find a module" field with an Esc hint and a close button, then the modules the user holds as tiles (a 36px icon well and the name) that fill the row, grouped Standard and Operations (`NavGroup.category`) with a count. A tile opens the module's first screen. "Pin to rail" shows on hover or focus; a pinned tile keeps a quiet pin, which unpins. Typing filters by name and Enter opens the first match; no match says "No match" with Clear. Escape, the mask, the close button and the grid button close it with focus back on the button, and Tab stays inside. The rail then shows fixed modules (`NavGroup.fixed`, My Home), the pinned modules in navigation order, and "More", which opens the launcher. `pinned: null` means every module. At most 12 pins: at the limit, unpinned tiles offer no pin. The narrow-screen drawer lists every module whatever the pins, as it is the only module switch there. The launcher portals into the chrome layer, as the header menus do.
- Account menu (`UserMenu`): the user's initials, name and code (`userCode`; the role without it), then "My profile" (`onOpenProfile`), "Change password", "Layout and colours" and "Keyboard shortcuts", then "Sign out" in the error colour. The canvas draws only My profile and Change password above Sign out; the other two stay because the layout screen and the shortcut list have no other way in.
- My profile (`MyProfile`, controlled; the page frame gives the "My profile" title). Identity and Access on the left (4 of 12 columns), Preferences and Sign-in on the right (8), one column below 992px. Identity is the 72px initials, name, code with an Active or Inactive chip, Designation and Email, and a quiet "Set by admin" foot with a lock. Access lists role and branch chips; the default branch has a star and a hidden "Default". Preferences: Theme (Light, Dark, System, a segmented control, which is the layout's theme), Default branch (a select of the user's branches with codes; a save says "Default branch saved" with Undo, a refusal shows under the field), Start on (My Home or a screen the user holds), and Table rows (Comfortable or Compact, the layout's density; Spacious shows neither). Sign-in: the password's change date with Change password, the last sign-in, and the device count with "Sign out everywhere", which asks first, names how many other devices it ends, and is not offered when this is the only session. Loading shows skeleton cards; a failed read shows "Did not load" with Try again.
- The layout's theme may be `system`, which follows `prefers-color-scheme` live (`useSchemeOf`).
- Unsaved-changes guard for a switch: `useSwitchGuard` (`src/components/switch-guard.tsx`) knows nothing of what is switched, so the branch menu uses it and the year menu can. A clean page switches at once. A dirty one (`scope.dirty`) gets the "Unsaved changes" dialog naming the change ("Riverside plant", an arrow, "Hillside plant") with "Discard changes", "Stay here" (focused) and, only when the form gave a save (`scope.onSaveDirty`, resolving `true` once saved), "Save and switch". Focus returns to the control that asked once the dialog closes. antd's `Modal` has no `role` prop, so the dialog is a `dialog`, not an `alertdialog`. `UnsavedChangesGuard` stays for leaving a record.
  - The rail has a 1px inset edge in the set's border colour on the side facing the work area, for every set including Ink. In the navigation drawer the rail copy keeps the page surface for Cloud and renders as Ink for every other colour.
  - Every set has a `disabled` text colour for menus and popups. The board gives none, so each is chosen to hold 4.5:1 on the set's background.
  - Each set also has `current` (the current item's text), `onMarker` (text on the marker) and `buttonHover` (the create button's icon and border on hover and when pressed). A set may give `fieldHover` and `fieldActive`, the financial-year chip's fill when hovered and pressed; without them antd derives the fill from the base theme (Ink).
  - Values that differ from the design board are marked † in `palette.ts`, with the board value in a comment.
- Shell sizes antd has no token for are in `src/theme/shell-metrics.ts`. Region styling is component tokens: `buildChromeTheme` for the header and rail, `shellRegionThemes` for the screen list, module bar and status bar.
- Breadcrumb: the web app builds it for every registered screen from the route registry (`crumbsFor` in the web shell), so no route types its own. It is the module, each screen whose path holds this one, the screen, then the open record. An ancestor the user may open is a link, and so is the screen while a record is open; the last item carries `aria-current="page"`, and separators are hidden from screen readers. `PageFrame` takes `onCrumb(href)`, so a plain click goes through the host router and its unsaved-changes guard; a modified click is left to the browser.
- Page chrome is the page title, breadcrumb, actions and footer bar. `PageFrame` renders it. `pageChrome: 'shell'` puts it in the shell's header and footer slots, the bars above and below the page inside `main`. `'page'` keeps it inside the page. The document scrolls as a whole: the slots scroll with the page, and an overlay side panel is as tall as the work area.
- A page opts into the side panel with `PageFrame`'s `aside={{ titleKey, content }}`. The shell adds the toggle and owns the panel. An overlay panel takes focus when it is opened (not when a page loads with it already open), and Escape inside it closes it and puts focus back on the toggle. A page that needs to open or close it calls `useAside()`. Outside the shell there is no panel. A page puts its actions in `footer`, and a count or status in `footerStart`.
- Folds:
  - First load: the web app starts with the screen list folded below 1600px, unless the old navigation pin says otherwise, and dark when the operating system is (`layoutFromPin`, read once, applied only while no layout is stored).
  - Runtime: below 1280px the screen list folds for display only. The saved fold is left alone.
  - Below 992px the rail and screen list become a drawer, and the side panel becomes a bottom sheet.
- Density has three levels, `compact`, `comfortable` and `spacious`, as in the table above. The layout's `density` sets it for the whole shell. The Compact preset uses compact.

- Sign-in: `SignInPage` has two variants. `redirect` (the default) is one link to the identity provider and no fields. `form` takes an employee code and password and hands them to `onSubmit`. The form has seven states: default, returning, wrong, inactive, timed-out, elsewhere and signing-in. The page sits on the chrome colour in both schemes, with the card on a page surface. The notice board, environment, business date, version, company, support email and support contact are props, and each is hidden when absent.
- Branch step: `ChooseBranchPage` is the page after sign-in when a person has several branches and none is their default. It has a top bar (product, initials, Sign out), a "Welcome, {name}" greeting and a grid of branch cards on `--lq-canvas`; each card is one button, so one click or Enter opens that branch, and a list of `searchFrom` (default 8) or more gets a search field. "Always open the branch I choose after I sign in" (only with several branches) is reported as `makeDefault`; `opening` disables every card, and `lost`, `failed` and `defaultNotSaved` show an alert that takes focus. The page sends nothing itself.
- No branch: `NoBranchPage` is the page for a signed-in person with no branch to work in. It shares the branch step's frame (`BranchStepFrame`: card, user card with "Sign out", footer). `state` picks the page: "No branch assigned yet", "Your branch is no longer available" (naming the lost branch when known), "Access requested" (the request's facts as a list, "Check again"), "Request not approved" (with the desk's note, "Request again") and "Branch assigned" ("Open <branch>"). An approved request whose branch is not yet open stays on the "Access requested" page, marked "Approved, not yet open to you". The request form is the page's own step: "Branch you need" (required, checked before sending) and an optional note, both outlined; `sending` holds it with no "Go back"; `sendFailed` keeps the entries, says "The request was not sent" and takes focus; `fieldErrors` puts an API refusal on its field and focus there. "Go back" returns focus to the button that opened the form. The email lines show only with `supportEmail`. Dates use the kit's helpers ("18 Nov 2026, 10:42"), not the frames' `18/11/2026`.
- Session screens. `SessionTimeoutDialog` is the idle warning, "Still there?", with an M:SS countdown in tabular figures (`.lq-session-clock`, in the primary colour and the error colour in the last ten seconds; the modal is portalled outside the provider, so it takes theme tokens, not `--lq-*` variables), and "Sign out" and "Stay signed in" (focused). Escape counts as staying. A screen reader hears the time once when the warning opens and once more at ten seconds, not every tick. The lock screen is `SignInPage` with `unlock: { idleMinutes }`: the password alone, "Sign in again", its own wrong-password message, and `notice: { kind: 'busy' }` for a 503. The web app puts it in `.lq-lock-layer`, a fixed layer over the shell, which stays mounted and `inert` beneath it so unsaved input survives an unlock.

- With the rail hidden, the header shows the navigation menu button (the one narrow screens get). Its drawer lists the modules on a wide screen, and modules and screens on a narrow one. "All modules" is the product switcher.
- Add a layout option as a field in the type, the schema and the default, plus a story. Add a preset as an entry in `layoutPresets`.
- Add a navigation layout as a row in `navLayouts`; add a part under `src/shell/layout/parts/` and register it; the shared suite in `nav-layouts.spec.tsx` then covers it. ADR-0018 has the reasons.

## Record forms

- A record page is `EntityPage`: the fields in a card at most 880px wide, then Cancel and Save in a bar that stays in view, at the card's right edge. A record form in a drawer is different: `.lq-drawer-form` with `fieldset.lq-form-section` groups (below).
- Group fields with `FormSection` (`.lq-record-section`: a 16px title, one optional line of legal or statutory context) or, in `EntityForm`, with a field's `section`. Fields sit in two columns where there is room and one on a narrow screen; a multi-line field takes the row. `EntityForm`'s `lead` puts a value the form does not edit, such as a fixed code, first in the first group.
- Labels are 13px at the label weight. A hint and an error are one 12px line under the control. A read-only text field is filled, not outlined.
- Text fields turn browser autofill off: codes and names are business data, and the browser must not offer what was typed elsewhere. Password fields keep their `autoComplete` value.

- A filter that narrows the whole page, such as the company a list belongs to, sits in `.lq-page-filter`, at most 360px wide. (`.lq-filter-row` is the filter bar inside a table card.)

## Lists, drawers and buttons

- `DataGrid` takes `rowHeight` and `headerHeight` and passes them to the grid theme, which sets each cell's line-height from them. Size a grid only through those props, never with CSS on `.ag-*`.
- `ListPage` draws its tabs, toolbar, grid and pager in one flat card (`.lq-list-card`, `borderRadiusLG`). Tab counts are count chips; the accessible name stays "Active 8". The search is a Filled field with its label kept visible. Row actions are a link-style Edit and a small icon button named "Row actions". The pager's steps are icon buttons named "Previous page" and "Next page".
- `EntityDrawer` re-provides the kit inside its title, body and footer, because antd renders the drawer outside the page root. A screen may pass `title` (a node, such as the record's name) in place of `titleKey`.
- `Button` takes `kind`: `text` or `link` for low-weight actions inside a control or a list.
- `ReviewDialog` re-provides the kit inside its body too, so a review's lists, chips and notes use the kit classes.
- A fixed list beside the record on view sits with it in one flat card (`.lq-split-card`): `.lq-nav-item` rows with `aria-current` on the open one, and `.lq-nav-count` for a count beside the name.
- A record form in a drawer sits in `.lq-drawer-form`; a titled group of fields is a `fieldset.lq-form-section`, set apart by a hairline. `.lq-avatar` (the `Avatar` component) is a person's initials, never a status: a neutral circle, or with `seed` the person's identity colour (see Colour).


## Shared pieces from the C1–C3 pages

- `InlineAlert` (from `@loomtiq/ui/form`): an alert that stays until dealt with. A 600 title, at most one supporting line, one action (a link, or a bordered button with `button`) before the dismiss control, and no dismiss control unless `onDismiss` is given. A problem is `role="alert"`, the other tones `role="status"`.
- `Kbd`: an 11px key cap on the inset fill, for menus, buttons, tooltips and key hints. It and the `StatusChip` dot take their colours from the provider's scheme, not from `--lq-*` variables, because menus, popovers and drawers are portalled outside the provider's element.
- `StatusChip` takes `dot` for the C3 status dot: `true` uses the tone's category colour (success teal, warning amber, error rose, info blue, primary cyan), or name a tone (Sent back is `warning` with `dot="orange"`). The `primary` tone is for a posted or completed state. The word stays with the caller.
- Toasts (`UndoToast`, `StatusToast`) are 13px on the inverse surface, padded 10 16.
- `ChipTabs` (from `@loomtiq/ui/form`): a row of chips that switch what a card shows, such as a queue's kinds or a period, each with an optional count. It is a tablist: the selected chip is on `--lq-primary-soft` with the primary text and border, only it is in the Tab order, and the arrow keys, Home and End move between chips.

Not built yet; each waits for a product that needs it: the page banner, command palette, field message with a 2px status border at rest, the dialog shell (icon tile, object card, a padded header, body and bordered footer: antd 6.6.8 keeps those Modal paddings internal), sized drawers, amount and date fields, attachment upload, block states with the state illustrations, page header variants, filter chips and saved views, view settings, row actions, the line-items grid, the approval trail and the key rail. Grouped rows need AG Grid Enterprise.

## Iconography

- Line icons, drawn in `currentColor`, 16px in controls.
- Icon-only controls need an accessible name. Keep text labels on primary navigation.
- Do not add an icon package that technical plan D21 does not name.

## Deviations from the kit

The kit's own values fail the repo's 4.5:1 text and 3:1 non-text contrast tests in places. The theme uses a value from the kit's palette that passes. A contrast threshold is never lowered to make a kit value fit.

| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |

`contrast.spec.ts` holds the contrast pairs for both schemes. It reads the header and side menu tokens through the real provider nesting. Do not remove or reclassify a pair to make a value pass.

## Not yet

- The 44px controls under 40rem wait for the responsive Workspace.
- The kit's 56 HTML component patterns are not bundled. Build with the `@loomtiq/ui` components.
