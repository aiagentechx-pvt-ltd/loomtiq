import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';
import { translate } from '@loomtiq/i18n';

export function App() {
  return (
    <View>
      <StatusBar />
      <Text>{translate('shell.header.brand')}</Text>
    </View>
  );
}
