interface NamedItem {
  code: string;
  name: string;
}

/** The code and the name of an item, and the label of its variant when it has one. */
export function itemText(item: NamedItem, variant: { label: string } | null = null): string {
  const named = `${item.code} ${item.name}`;
  return variant === null ? named : `${named}, ${variant.label}`;
}
