import { useEffect, useState } from 'react';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldButton } from '@loomtiq/mobile-ui';
import { z } from 'zod';
import { useFieldApi } from '../api/field-api-context';
import type { AppRoute } from '../navigation/routes';

/** What the person may do at the branch. Like the working context, it is served without the `/v1` prefix. */
const AUTH_MENU_PATH = '/auth/menu';
const grantsSchema = z.object({
  menus: z.array(z.object({ module: z.string(), menu: z.string(), actions: z.array(z.string()) })),
});
type Grant = z.infer<typeof grantsSchema>['menus'][number];

/** The screens that only some clients have. The home has no place for them, so its menu offers them. */
const GRANTED_SCREENS = [
  {
    labelKey: 'production.dispense.title',
    route: { name: 'dispense' },
    needs: { module: 'production', menu: 'dispensing', action: 'save' },
  },
] as const satisfies readonly {
  labelKey: MessageKey;
  route: AppRoute;
  needs: { module: string; menu: string; action: string };
}[];

/** One button for each such screen the person may use. It reads the rights when the menu is opened. */
export function GrantedScreens({ open }: { open: (route: AppRoute) => void }) {
  const api = useFieldApi();
  const [grants, setGrants] = useState<readonly Grant[]>([]);
  useEffect(() => {
    let current = true;
    api.read(AUTH_MENU_PATH, grantsSchema).then(
      ({ menus }) => {
        if (current) setGrants(menus);
      },
      // The connection strip already reports a failed call. Without the rights no screen is offered.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api]);
  return GRANTED_SCREENS.filter(({ needs }) =>
    grants.some(
      ({ module, menu, actions }) =>
        module === needs.module && menu === needs.menu && actions.includes(needs.action),
    ),
  ).map(({ labelKey, route }) => (
    <FieldButton key={route.name} labelKey={labelKey} onPress={() => open(route)} />
  ));
}
