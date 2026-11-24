import type { WorkingContext } from '@loomtiq/contracts';
import type { HomeGreeting } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';

/** The greeting line. `lastSignInAt` is left out when the context was not read. */
export function homeGreeting(menu: MenuResponse, context?: WorkingContext): HomeGreeting {
  if (!context) {
    return { name: menu.user.displayName ?? menu.user.loginId, code: menu.user.loginId };
  }
  return {
    name: context.employee.name,
    code: context.employee.code,
    ...(context.division ? { division: context.division.name } : {}),
    lastSignInAt: context.lastSignInAt,
  };
}
