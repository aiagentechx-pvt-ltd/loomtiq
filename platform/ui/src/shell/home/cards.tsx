import { Button, Descriptions, Flex, Typography, theme } from 'antd';
import { useMessages } from '../../provider/use-ui';
import type { NavGroup } from '../nav-types';
import type { HomeFact } from '../my-home';

/** The user's working context as a description list; the widget frame supplies the card. */
export function WorkingContextBody({ facts }: { facts: readonly HomeFact[] }) {
  const t = useMessages();
  return (
    <Descriptions
      size="small"
      column={{ xs: 1, sm: 2, lg: 3 }}
      items={facts.map((fact) => ({
        key: fact.labelKey,
        label: t(fact.labelKey),
        children: fact.value,
      }))}
    />
  );
}

/** The screens the user may open, grouped by module; the widget frame supplies the card. */
export function ScreensBody({
  navigation,
  onNavigate,
}: {
  navigation: readonly NavGroup[];
  onNavigate: (key: string) => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const groups = navigation
    .map((group) => ({
      key: group.key,
      labelKey: group.labelKey,
      links: group.sections ? group.sections.flatMap((section) => section.links) : group.links,
    }))
    .filter((group) => group.links.length > 0);
  if (groups.length === 0) {
    return <Typography.Text type="secondary">{t('shell.accessDenied.none')}</Typography.Text>;
  }
  return (
    <Flex vertical gap={token.sizeSM}>
      {groups.map((group) => (
        <Flex key={group.key} align="baseline" gap={token.sizeSM} wrap>
          <Typography.Text strong style={{ minWidth: 160 }}>
            {t(group.labelKey)}
          </Typography.Text>
          {group.links.map((link) => (
            <Button key={link.key} type="link" onClick={() => onNavigate(link.key)}>
              {t(link.labelKey)}
            </Button>
          ))}
        </Flex>
      ))}
    </Flex>
  );
}
