# schema-playground

A small Vite app that renders the schema packages: a review queue grid, a purchase-order form, line items, input sheets, lookups, the designers, the iframe bridge, and a strict content-security-policy page. The Playwright and accessibility tests run against its production preview.

```bash
pnpm exec nx run schema-playground:serve          # dev server on 4173
pnpm exec nx run schema-playground:e2e            # builds, serves the preview on 4176, runs Playwright
pnpm exec nx run schema-playground:check-bundle   # the production bundle holds no development marker
```

`pnpm exec playwright install chromium` installs the browser once. The pages are selected by the `view` query parameter (`form`, `lines`, `line-commit`, `designer`, `grid-designer`, `sheet`, `lookup`, `csp`, `embed`, `rows`, `editors`). The default page is the review queue. The fixtures under `src` are demo data.
