# loomtiq

First loomtiq product. Nx tag `product:loomtiq`.

- `apps/api` is the NestJS host. It wires modules and serves HTTP.
- `apps/web` is the React and Vite host.
- `e2e` is the browser smoke test of the running product (`pnpm e2e`).
- `modules/` holds the edition's own modules, each tagged with its industry. Industry-neutral modules are in `core/`.
- `contracts/` is reserved for event schemas and shared enums. It is not a project yet.

The api and web hosts are not the worker, and this product does not import another product.
