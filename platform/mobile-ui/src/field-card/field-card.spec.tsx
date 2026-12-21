import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { loomtiqTheme } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { FieldCard, type FieldCardTone } from './field-card';

const colours = loomtiqTheme.light;

const expectedByTone: Record<
  FieldCardTone,
  { backgroundColor: string; borderColor: string; borderWidth: number }
> = {
  plain: { backgroundColor: colours.surface, borderColor: colours.border, borderWidth: 1 },
  ok: {
    backgroundColor: colours.tones.teal.soft,
    borderColor: colours.tones.teal.border,
    borderWidth: 1,
  },
  warning: {
    backgroundColor: colours.tones.amber.soft,
    borderColor: colours.tones.amber.border,
    borderWidth: 1,
  },
  error: {
    backgroundColor: colours.tones.rose.soft,
    borderColor: colours.tones.rose.border,
    borderWidth: 1,
  },
  accent: { backgroundColor: colours.surface, borderColor: colours.primary, borderWidth: 2 },
};

it.each(Object.keys(expectedByTone) as FieldCardTone[])(
  'MUI-FA02 TC1 the %s card draws its token colours',
  async (tone) => {
    await render(
      <MobileUiProvider>
        <FieldCard tone={tone}>
          <Text>Body</Text>
        </FieldCard>
      </MobileUiProvider>,
    );
    const card = screen.getByText('Body').parent;
    expect(StyleSheet.flatten(card?.props.style)).toMatchObject(expectedByTone[tone]);
  },
);

it('MUI-FA02 TC1 the card shows its heading from the catalogue', async () => {
  await render(
    <MobileUiProvider>
      <FieldCard labelKey="floor.signIn.eyebrow">
        <Text>Body</Text>
      </FieldCard>
    </MobileUiProvider>,
  );
  expect(screen.getByText('Sign in')).toBeTruthy();
});

it('MUI-F1 TC1 the card heading is announced as a header', async () => {
  await render(
    <MobileUiProvider>
      <FieldCard labelKey="floor.signIn.eyebrow">
        <Text>Body</Text>
      </FieldCard>
    </MobileUiProvider>,
  );
  expect(screen.getByRole('header', { name: 'Sign in' })).toBeTruthy();
});

it('MUI-F1 TC2 the card heading keeps its eyebrow style', async () => {
  await render(
    <MobileUiProvider>
      <FieldCard labelKey="floor.signIn.eyebrow">
        <Text>Body</Text>
      </FieldCard>
    </MobileUiProvider>,
  );
  const style = StyleSheet.flatten(screen.getByRole('header', { name: 'Sign in' }).props.style);
  expect(style).toMatchObject({
    fontSize: 11,
    fontFamily: 'Nunito_900Black',
    letterSpacing: 0.77,
    textTransform: 'uppercase',
    color: colours.secondary,
  });
  expect(style.margin).toBeUndefined();
});
