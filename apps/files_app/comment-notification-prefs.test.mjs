import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('./src/features/settings/preferences-policy.ts',import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});
const {radioMappings}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
test('global file-comment radios persist email-only one-hot preferences',()=>{
  for(const [choice,values]of Object.entries(radioMappings.fileComments)){
    assert.equal(Object.keys(values).length,3);assert.equal(Object.keys(values).every(key=>key.startsWith('email.comments.global.')),true);assert.equal(Object.values(values).filter(Boolean).length,1);
    assert.equal(values[`email.comments.global.${{all:'everything',mentions:'mentions',none:'nothing'}[choice]}`],true);
  }
});
