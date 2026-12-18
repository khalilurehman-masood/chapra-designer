import { useEffect } from 'react';
import { useStore, type Screen } from '../store/store';
import { DesignPanel, WarningsBar } from './DesignPanel';
import { useT } from './i18n';
import { ProjectsScreen, RatesScreen } from './Screens';
import { Viewport } from './Viewport';

export function App() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const screen = useStore((s) => s.screen);
  const setScreen = useStore((s) => s.setScreen);
  const setLang = useStore((s) => s.setLang);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const name = useStore((s) => s.design.name);

  useEffect(() => {
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const tabs: Screen[] = ['design', 'rates', 'projects'];

  return (
    <div className={`app lang-${lang}`}>
      <header className="topbar">
        <div className="brand">
          <b>{t('appName')}</b>
          <span className="muted small">{name}</span>
        </div>
        <div className="top-actions">
          <button type="button" onClick={undo} disabled={!canUndo} title={t('undo')}>
            ↶
          </button>
          <button type="button" onClick={redo} disabled={!canRedo} title={t('redo')}>
            ↷
          </button>
          <button type="button" className="lang" onClick={() => setLang(lang === 'en' ? 'ur' : 'en')}>
            {lang === 'en' ? 'اردو' : 'English'}
          </button>
        </div>
      </header>
      <nav className="tabs">
        {tabs.map((k) => (
          <button key={k} type="button" className={screen === k ? 'on' : ''} onClick={() => setScreen(k)}>
            {t(k)}
          </button>
        ))}
      </nav>
      <main className={`main screen-${screen}`}>
        <Viewport visible={screen === 'design'} />
        {screen === 'design' && (
          <div className="side">
            <WarningsBar />
            <DesignPanel />
          </div>
        )}
        {screen === 'rates' && <RatesScreen />}
        {screen === 'projects' && <ProjectsScreen />}
      </main>
    </div>
  );
}
