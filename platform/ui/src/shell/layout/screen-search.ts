import type { MessageKey } from '../../i18n/en';
import type { NavGroup } from '../nav-types';
import { deriveNav, moduleScreens } from './nav-model';

export interface ScreenMatch {
  key: string;
  labelKey: MessageKey;
  moduleKey: string;
  moduleLabelKey: MessageKey;
}

/**
 * The screens of the shown modules whose name or module name holds `query`, ignoring case and
 * the spaces around it. Screens matched by their own name come first, then those matched only by
 * their module, each in navigation order. An empty query returns every screen. `label` turns a
 * message key into the text the user reads.
 */
export function searchScreens(
  groups: NavGroup[],
  flags: Record<string, boolean>,
  query: string,
  label: (key: MessageKey) => string,
): ScreenMatch[] {
  const needle = query.trim().toLocaleLowerCase();
  const holds = (key: MessageKey) => label(key).toLocaleLowerCase().includes(needle);
  const byName: ScreenMatch[] = [];
  const byModule: ScreenMatch[] = [];
  for (const group of deriveNav(groups, flags).modules) {
    const moduleMatches = holds(group.labelKey);
    for (const link of moduleScreens(group)) {
      const match = {
        key: link.key,
        labelKey: link.labelKey,
        moduleKey: group.key,
        moduleLabelKey: group.labelKey,
      };
      if (holds(link.labelKey)) {
        byName.push(match);
      } else if (moduleMatches) {
        byModule.push(match);
      }
    }
  }
  return [...byName, ...byModule];
}
