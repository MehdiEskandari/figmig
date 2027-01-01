// Account replacement intentionally retires every private owner. Browser checks
// restore their complete setup only after proving the old response was fenced.
export async function captureAccountFixture(page) {
  return page.evaluate(() => ({
    accounts: loadAccounts(), profile: { ...accountProfile },
    context: { workspaces: apiWorkspaces, workspaceId: apiWorkspaceId, userId: currentUserId, publicShare: publicShareFeatureEnabled },
    cards: fileCards, projects: apiProjects, organizations: apiOrganizations,
  }));
}
export async function restoreAccountFixture(page, snapshot, context = {}) {
  await page.evaluate(({ snapshot, context }) => {
    saveAccounts(snapshot.accounts);
    const app = window.FigmigFilesReact;
    app.restoreFilesWorkspaceContext({ ...snapshot.context, ...context });
    const p = snapshot.profile;
    app.acceptSettingsAccountProfile({ id: p.user_id, display_name: p.name, email: p.email, avatar_url: p.avatar, role: p.role, language: p.language });
    app.replaceCollectionOrganizations(snapshot.organizations);
    app.replaceProjectCollection(snapshot.projects);
    app.replaceCollectionCards(snapshot.cards);
    rebuildWorkspaceMenuFromApi(); syncWorkspaceRow();
  }, { snapshot, context });
}
