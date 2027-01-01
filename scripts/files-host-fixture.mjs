import { filesHostCommands, filesHostSelectors } from '../apps/files_app/src/platform/host-manifest.mjs';
// Fixture-only compatibility. The shipped application does not publish bare
// host helpers; tests opt into these getters before navigation.
export async function installFilesHostFixture(context) {
  await context.addInitScript(({ commands, selectors }) => {
    for (const name of [...commands,...selectors]) {
      if (Object.prototype.hasOwnProperty.call(window,name)) continue;
      Object.defineProperty(window,name,{ configurable:true, get:()=>window.FigmigFilesHost?.[name],
        ...(name==='projectTrashFixtureRole'?{set:value=>window.FigmigFilesHost?.setProjectTrashFixtureRole(value)}:{}) });
    }
  },{commands:filesHostCommands,selectors:filesHostSelectors});
}
