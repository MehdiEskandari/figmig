    (function () {
      var TAB_AUTH_STORAGE_KEY = 'figma.viewer.auth';
      var PUBLIC_SHARE_STORAGE_KEY = 'figma.public-share';
      function readPublicShare() {
        try {
          var params = new URLSearchParams(window.location.search || '');
          if (params.get('public') !== '1') return null;
          var raw = window.sessionStorage.getItem(PUBLIC_SHARE_STORAGE_KEY);
          var share = raw ? JSON.parse(raw) : null;
          var docId = String(params.get('doc') || '');
          if (!share || typeof share.token !== 'string' || !share.token) return null;
          if (!docId || String(share.document_id || '') !== docId) return null;
          return share;
        } catch (_) { return null; }
      }
      function readTabAuth() {
        try {
          var raw = window.sessionStorage.getItem(TAB_AUTH_STORAGE_KEY);
          return raw ? JSON.parse(raw) : null;
        } catch (_) { return null; }
      }
      function writeTabAuth(auth) {
        try {
          if (auth && auth.access_token) {
            window.sessionStorage.setItem(TAB_AUTH_STORAGE_KEY, JSON.stringify({
              access_token: auth.access_token,
              expires_at: auth.expires_at,
            }));
          } else {
            window.sessionStorage.removeItem(TAB_AUTH_STORAGE_KEY);
          }
        } catch (_) { /* storage unavailable */ }
      }
      function readActiveFromAccounts() {
        try {
          var raw = window.sessionStorage.getItem('figma.accounts');
          if (!raw) return null;
          var arr = JSON.parse(raw);
          if (!Array.isArray(arr)) return null;
          var active = arr.find(function (a) { return a && a.active; });
          return active && active.access_token ? active : null;
        } catch (_) { return null; }
      }
      function valid(tok) {
        return tok && typeof tok.access_token === 'string'
          && typeof tok.expires_at === 'number'
          && tok.expires_at >= Date.now();
      }
      function recoverable(tok) {
        // An expired access token is still enough to enter the loader: its
        // first 401 rotates through the HttpOnly refresh cookie.
        return valid(tok) || !!(tok && typeof tok.access_token === 'string' && tok.access_token);
      }
      function migrateLegacyCredentials() {
        try {
          var legacyAuthRaw = window.localStorage.getItem('figma.auth');
          var legacyAccountsRaw = window.localStorage.getItem('figma.accounts');
          if (!window.sessionStorage.getItem('figma.auth') && legacyAuthRaw) {
            var legacyAuth = JSON.parse(legacyAuthRaw);
            if (recoverable(legacyAuth)) {
              window.sessionStorage.setItem('figma.auth', JSON.stringify({
                access_token: legacyAuth.access_token,
                expires_at: legacyAuth.expires_at,
              }));
            }
          }
          if (!window.sessionStorage.getItem('figma.accounts') && legacyAccountsRaw) {
            var legacyAccounts = JSON.parse(legacyAccountsRaw);
            if (Array.isArray(legacyAccounts)) {
              window.sessionStorage.setItem('figma.accounts', JSON.stringify(
                legacyAccounts.map(function (account) {
                  return {
                    user_id: account && account.user_id || null,
                    email: account && account.email || '',
                    display_name: account && account.display_name || '',
                    avatar_url: account && account.avatar_url || null,
                    access_token: account && account.access_token || null,
                    expires_at: account && account.expires_at || null,
                    added_at: account && account.added_at || Date.now(),
                    active: !!(account && account.active),
                  };
                })
              ));
            }
          }
        } catch (_) { /* malformed legacy records are discarded below */ }
        try { window.localStorage.removeItem('figma.auth'); } catch (_) {}
        try { window.localStorage.removeItem('figma.accounts'); } catch (_) {}
      }
      // This marker is emitted only by the standalone converter, never by a URL.
      if (document.documentElement.dataset?.figmigLocal === 'true') {
        var localRoute = new URLSearchParams(window.location.search);
        if (!localRoute.has('doc') && !localRoute.has('public')) return;
      }
      migrateLegacyCredentials();
      try {
        // Public links use a dedicated per-tab grant. They never borrow or
        // overwrite normal account auth; viewer-loader validates the raw link
        // with the public API before any manifest is fetched or painted.
        var publicParams = new URLSearchParams(window.location.search || '');
        if (publicParams.get('public') === '1') {
          if (readPublicShare()) return;
          document.documentElement.style.visibility = 'hidden';
          window.location.replace('/files/');
          return;
        }
        // A design tab owns the account it was opened with. Account switching
        // in another /files/ tab must not silently change the identity used by
        // this tab's REST calls and realtime reconnects. An expired access
        // token remains tab-owned; viewer-loader rotates it through the
        // HttpOnly refresh cookie without borrowing global auth.
        var tabAuth = readTabAuth();
        if (recoverable(tabAuth)) return;
        var raw = window.sessionStorage.getItem('figma.auth');
        var parsed = raw ? JSON.parse(raw) : null;
        if (recoverable(parsed)) {
          writeTabAuth(parsed);
          return;
        }
        var active = readActiveFromAccounts();
        if (recoverable(active)) {
          window.sessionStorage.setItem('figma.auth', JSON.stringify({
            access_token: active.access_token,
            expires_at: active.expires_at,
          }));
          writeTabAuth(active);
          return;
        }
      } catch (_err) { /* fall through */ }
      writeTabAuth(null);
      document.documentElement.style.visibility = 'hidden';
      var here = window.location.pathname + window.location.search + window.location.hash;
      window.location.replace('/login/?return=' + encodeURIComponent(here));
    })();
