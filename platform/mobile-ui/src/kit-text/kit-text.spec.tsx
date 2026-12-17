import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { KitText } from './kit-text';

it('I18N-floor TC5 the text takes the face of its weight in the chosen language, with other style kept', async () => {
  await render(
    <MobileUiProvider initialLocale="ta">
      <KitText style={{ fontSize: 14, fontWeight: '900' }}>words</KitText>
    </MobileUiProvider>,
  );
  const style = screen.getByText('words').props.style;
  expect(style).toEqual(
    expect.arrayContaining([{ fontSize: 14 }, { fontFamily: 'NotoSansTamil_900Black' }]),
  );
});
