import type { NavGroup, NavLink, NavSection } from '../nav-types';

export interface DerivedNav {
  modules: NavGroup[];
  module: NavGroup | undefined;
  sections: NavSection[];
  screens: NavLink[];
  selectedSection?: string;
}

/** Every screen of a module: its sections' links when it has sections, otherwise its links. */
export function moduleScreens(group: NavGroup): NavLink[] {
  return group.sections ? group.sections.flatMap((section) => section.links) : group.links;
}

/**
 * The modules to show, the module and section that hold `selectedKey`, and the screens to list.
 * A group with a flag set to false, or with no screens, is hidden. An unknown key selects the
 * first module and its first section.
 */
export function deriveNav(
  groups: NavGroup[],
  flags: Record<string, boolean>,
  selectedKey?: string,
): DerivedNav {
  const modules = groups.filter(
    (group) => moduleScreens(group).length > 0 && !(group.flag && flags[group.flag] === false),
  );
  const holds = (links: NavLink[]) => links.some((link) => link.key === selectedKey);
  const module = modules.find((group) => holds(moduleScreens(group))) ?? modules[0];
  if (!module) {
    return { modules, module: undefined, sections: [], screens: [] };
  }
  if (!module.sections) {
    return { modules, module, sections: [], screens: module.links };
  }
  const sections = module.sections.filter((section) => section.links.length > 0);
  const section = sections.find((entry) => holds(entry.links)) ?? sections[0];
  return {
    modules,
    module,
    sections,
    screens: section?.links ?? [],
    selectedSection: section?.key,
  };
}
