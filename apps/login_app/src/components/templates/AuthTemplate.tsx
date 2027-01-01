import type { ReactNode } from 'react';
import { Button, FigmigMark } from '@figmig/ui';
import { translate, type Language } from '../../features/auth/messages';
import type { AuthMode } from '../../features/auth/types';
export function AuthTemplate({ title, lang, mode, onLanguage, children, development }: {
  title: string; lang: Language; mode: AuthMode; onLanguage(lang: Language): void; children: ReactNode; development?: ReactNode;
}) {
  return <div className="login-page-root">
    <a className="figmig-login-logo" href="/" aria-label="Figmig home"><FigmigMark size={40} tile/></a>
    <div className="login-language-toggle" role="group" aria-label={translate(lang, 'languageLabel')}>
      <Button data-login-lang="en" aria-pressed={lang === 'en'} onClick={() => onLanguage('en')}>English</Button>
      <Button data-login-lang="fa" aria-pressed={lang === 'fa'} onClick={() => onLanguage('fa')}>فارسی</Button>
    </div>
    <section id="loginSection" style={{ position: 'relative', minHeight: '100vh' }} className="flex flex-center" aria-labelledby="login-main-title" data-auth-mode={mode}>
      <div className="q-card q-card--dark q-dark q-card--flat no-shadow q-pa-lg q-mb-md login-card" style={{ backgroundColor: 'transparent' }}>
        <div className="q-card__section q-card__section--vert text-center q-pb-lg q-pt-0 p-mt-0"><div className="title-container"><h1 className="main-title" id="login-main-title">{title}</h1></div></div>
        <div className="q-card__section q-card__section--vert">{children}</div>
      </div>
      {development}
    </section>
  </div>;
}
