import { createOAuthReturnHandoff } from '../../../../packages/session/src/oauth-return';
import type { AuthStore } from '../features/auth/auth-store';

export function startOAuth(provider: 'google' | 'github', {
  store, handoff, returnPath, origin, apiBase, navigate,
}: {
  store: AuthStore; handoff: ReturnType<typeof createOAuthReturnHandoff>;
  returnPath: string; origin: string; apiBase: string; navigate(url: string): void;
}) {
  // Cancel and erase secrets without permanently disabling a BFCache-restored form.
  store.getState().setMode('username');
  if (!handoff.save(returnPath, origin)) {
    store.setState({ error: { key: 'errSessionStorage' } });
    return;
  }
  navigate(`${apiBase}/v1/auth/oauth/${provider}/start`);
}
