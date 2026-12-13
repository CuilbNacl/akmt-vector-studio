import { useCallback, useEffect, useState } from 'react';
import StudioApp from './App';
import { GeneratorApp } from './generator/GeneratorApp';
import { AppLang, applyAppLanguage, getSavedLang } from './i18n/bilingual';

type WorkspaceMode = 'studio' | 'generator';

export default function RootApp() {
  const [mode, setMode] = useState<WorkspaceMode>('studio');
  const [generatorMounted, setGeneratorMounted] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('akmt-studio-theme') === 'light' ? 'light' : 'dark'
  );
  const [lang, setLang] = useState<AppLang>(() => getSavedLang());
  const [incomingAkmt, setIncomingAkmt] = useState<{
    name: string;
    bytes: Uint8Array;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('akmt-studio-theme', theme);
  }, [theme]);

  useEffect(() => {
    applyAppLanguage(lang);
  }, [lang, mode, generatorMounted]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleLang = useCallback(() => {
    setLang((l) => (l === 'zh' ? 'en' : 'zh'));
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
          lang={lang}
          onToggleLang={toggleLang}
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
            lang={lang}
            onToggleLang={toggleLang}
            onSwitchToStudio={switchToStudio}
            incomingAkmt={incomingAkmt}
          />
        </div>
      )}
    </>
  );
}
