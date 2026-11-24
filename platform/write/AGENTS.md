# platform/write

The single write path for every product. No product domain and no imports from `products/`.


Where-used providers are registered on `WhereUsedRegistry` and read through the caller's transaction. They do not take locks and they do not open a second transaction. The using side must reject a link to an inactive record in its own write.
