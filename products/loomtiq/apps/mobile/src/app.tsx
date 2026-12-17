import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { FloorFrame, MobileUiProvider, ScanDock } from '@loomtiq/mobile-ui';

export function App() {
  const [lastCode, setLastCode] = useState<string>();

  return (
    <MobileUiProvider>
      <StatusBar />
      <FloorFrame titleKey="shell.header.brand" statusKey="shell.connection.online">
        <ScanDock onScan={setLastCode} lastCode={lastCode} />
      </FloorFrame>
    </MobileUiProvider>
  );
}
