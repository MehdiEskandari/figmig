import { Button } from '@figmig/ui';
import { GoogleMark } from '../atoms/GoogleMark';
import { GithubMark } from '../atoms/GithubMark';
import { translate, type Language } from '../../features/auth/messages';
export function OAuthButtons({ lang, onStart, busy }: { lang: Language; busy: boolean; onStart(provider: 'google' | 'github'): void }) {
  return <>{(['google', 'github'] as const).map(provider => <Button key={provider} data-oauth={provider} disabled={busy} onClick={() => onStart(provider)} className={`q-btn q-btn-item non-selectable no-outline q-btn--flat q-btn--rectangle q-btn--actionable q-focusable q-hoverable full-width q-py-sm login-option-button oauth-btn login-${provider}-button`}>
    <span className="q-btn__content text-center col items-center q-anchor--skip justify-center row">{provider === 'google' ? <GoogleMark/> : <GithubMark/>}<span className="text-caption">{translate(lang, provider)}</span></span>
  </Button>)}<p className="login-auth-separator">{translate(lang, 'or')}</p></>;
}
