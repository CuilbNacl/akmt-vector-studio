import { useCallback, useEffect, useState } from 'react';
import StudioApp from './App';
import { GeneratorApp } from './generator/GeneratorApp';

type WorkspaceMode = 'studio' | 'generator';

export default function RootApp() {
  const [mode, setMode] = useState<WorkspaceMode>('studio');
  const [generatorMounted, setGeneratorMounted] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('akmt-studio-theme') === 'light' ? 'light' : 'dark'
  );
  const [incomingAkmt, setIncomingAkmt] = useState<{
    name: string;
    bytes: Uint8Array;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('akmt-studio-theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const switchToGenerator = useCallback(() => {
    setGeneratorMounted(true);
    setMode('generator');
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }, []);

  const switchToStudio = useCallback(() => {
    setMode('studio');
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }, []);

  const handleSendAkmtToGenerator = useCallback((name: string, bytes: Uint8Array) => {
    setGeneratorMounted(true);
    setMode('generator');
    setIncomingAkmt({ name, bytes, nonce: Date.now() });
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }, []);

  return (
    <>
      <div style={{ display: mode === 'studio' ? 'block' : 'none', height: '100vh', width: '100vw', overflow: 'hidden' }}>
        <StudioApp
          active={mode === 'studio'}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSwitchToGenerator={switchToGenerator}
          onSendAkmtToGenerator={handleSendAkmtToGenerator}
        />
      </div>
      {generatorMounted && (
        <div style={{ display: mode === 'generator' ? 'block' : 'none', height: '100vh', width: '100vw', overflow: 'hidden' }}>
          <GeneratorApp
            active={mode === 'generator'}
            theme={theme}
            onToggleTheme={toggleTheme}
            onSwitchToStudio={switchToStudio}
            incomingAkmt={incomingAkmt}
          />
        </div>
      )}
    </>
  );
}
