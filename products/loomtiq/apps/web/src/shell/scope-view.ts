import {
  translate,
  type MessageKey,
  type ScopeOption,
  type ScopeSwitcherProps,
} from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';

/** A branch by name once the branch list or the labels have loaded, and by id until then. */
export function branchName(menu: MenuResponse, branchId: string): string {
  return (
    menu.branchOptions?.find((branch) => branch.id === branchId)?.name ??
    menu.branchLabels?.find((label) => label.id === branchId)?.name ??
    branchId
  );
}

/** A branch's name, or undefined while neither the branch list nor the labels name it. */
export function knownBranchName(menu: MenuResponse, branchId: string): string | undefined {
  const name = branchName(menu, branchId);
  return name === branchId ? undefined : name;
}

/**
 * The branches the menu offers: `GET /auth/branches` once it has answered, else the menu's ids. A
 * branch this tab was refused (`gone`) stays in the list, shown as unavailable.
 */
function branchOptions(menu: MenuResponse, gone: readonly string[]): ScopeOption[] {
  const listed: ScopeOption[] = menu.branchOptions
    ? menu.branchOptions.map((branch) => ({ id: branch.id, label: branch.name, code: branch.code }))
    : menu.branches.map((id) => ({
        id,
        label: branchName(menu, id),
        code: menu.branchLabels?.find((label) => label.id === id)?.code,
      }));
  const missing = gone
    .filter((id) => !listed.some((option) => option.id === id))
    .map((id) => ({ id, label: branchName(menu, id) }));
  return [...listed, ...missing].map((option) =>
    gone.includes(option.id) && option.id !== menu.activeBranchId
      ? { ...option, unavailable: true }
      : option,
  );
}

/** The organisation name is the label in the scope switcher. The company name stays generic. */
export function toScopeSwitcher(
  menu: MenuResponse,
  wide: boolean,
  gone: readonly string[] = [],
): ScopeSwitcherProps {
  const organisationName = menu.organisationName ?? '';
  return {
    organisation:
      menu.assignment?.level === 'company' && organisationName ? organisationName : undefined,
    company:
      menu.assignment?.level === 'company' ? translate('shell.scope.company') : organisationName,
    branch: menu.activeBranchId ? branchName(menu, menu.activeBranchId) : '',
    branches: branchOptions(menu, gone),
    activeBranchId: menu.activeBranchId,
    corporate: menu.assignment?.level === 'corporate',
    wide,
  };
}

export function roleLabel(menu: MenuResponse): MessageKey | null {
  switch (menu.assignment?.level) {
    case 'corporate':
      return 'shell.user.role.corporate';
    case 'company':
      return 'shell.user.role.company';
    case 'branch':
      return 'shell.user.role.branch';
    case 'unit':
      return 'shell.user.role.unit';
    default:
      return null;
  }
}
