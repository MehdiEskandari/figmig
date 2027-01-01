    (function () {
      try {
        var params = new URLSearchParams(window.location.search || '');
        if (params.get('public') !== '1') return;
        var role = '';
        var marker = null;
        try {
          var raw = window.sessionStorage.getItem('figma.public-share');
          marker = raw ? JSON.parse(raw) : null;
          if (!marker || String(marker.document_id || '') !== String(params.get('doc') || '')) {
            return;
          }
          role = String(marker.role || '').toLowerCase();
        } catch (_) { return; }
        if (role !== 'editor') role = 'viewer';
        function applyClass() {
          if (!document.body) {
            window.addEventListener('DOMContentLoaded', applyClass, { once: true });
            return;
          }
          document.body.classList.add('viewer-mode-public');
          document.body.classList.add('viewer-mode-public-role-' + role);
          document.body.setAttribute('data-share-role', role);
        }
        applyClass();
      } catch (_) {
        // Non-fatal — if URLSearchParams or localStorage explode we
        // fall back to the full editor chrome. Public-only routes
        // still get auth-gated above.
      }
    })();
