// Feature hosts are connected; publish initial chrome and start account bootstrap.
// Menu/search document listeners belong to the disposable typed carrier owner.
window.FigmigFilesReact.startFilesNavigation();

syncFilterLabels();
syncTabButtons();
syncUpgradeTriggerState(false);
syncProfileChrome();
syncWorkspaceRow();
syncPageChrome();
syncWorkspaceButtonState();
renderCards();
applyInitialProfileModalState();

// M13.3: fetch the real workspace + document list, then wire
// the Import button. The first render intentionally stays on the
// skeleton state so stale/local seed data never flashes before
// `bootstrapFromApi` returns live rows.
renderStarredSidebarList();

void bootstrapFromApi().then(applyInitialUpgradeModalState);
// M14.x: if the URL carries an `#invite=fmwi_...` fragment (admin
// pasted the invite link in email/Slack), run the accept flow on
// load. The handler waits for auth + bootstrap then prompts the
// user before joining the workspace.
maybeHandleInviteToken();
// Task 334: post-Stripe-checkout return. On `?billing=success`
// show a toast, invalidate the admin overview cache (so the new
// plan tier shows up everywhere), and reload `/files/` without
// the query param so a refresh later doesn't re-toast. On
// `?billing=cancelled` the user backed out of Stripe — silently
// strip the param so the URL bar reads clean.
// Task 341: `?billing=managed` is the customer-portal return URL.
// We toast a hint that webhook-driven changes can lag by ~1min
// (no state refresh — the webhook events keep cached slices in
// sync) and strip the param.
(function maybeHandleBillingReturn() {
  const billing = runtimeParams.get("billing");
  if (billing !== "success" && billing !== "cancelled" && billing !== "managed") return;
  if (billing === "success") {
    try { showToast("Returned from checkout. Refreshing subscription details."); } catch (_err) { /* no-op */ }
    window.FigmigFilesReact.invalidateWorkspaceSettings(apiWorkspaceId);
    window.FigmigFilesReact.invalidateWorkspaceDashboard(apiWorkspaceId);
    window.FigmigFilesReact.invalidateWorkspaceBilling(apiWorkspaceId);
  }
  if (billing === "managed") {
    try {
      showToast("Returned from Stripe — settings will reflect any changes within 1 minute");
    } catch (_err) { /* no-op */ }
  }
  // Strip the query param so re-mounting the page doesn't replay
  // the toast. We use `replace` so the cleaned URL doesn't add a
  // history entry. For success we also force a full reload so
  // every cached slice (sidebar plan badge, workspace badges,
  // admin tiles) re-hydrates against the new tier.
  let cleanedBillingReturn = "/files/";
  try {
    const cleaned = new URL(window.location.href);
    cleaned.searchParams.delete("billing");
    cleanedBillingReturn = cleaned.pathname + cleaned.search + cleaned.hash;
    window.history.replaceState({}, "", cleanedBillingReturn);
  } catch (_err) { /* no-op */ }
  if (billing === "success") {
    window.location.replace(cleanedBillingReturn);
  }
})();
