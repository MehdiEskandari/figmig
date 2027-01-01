import {
  allDesignReferences,
  designReferenceCacheRoot,
  syncDesignReferenceLibrary,
} from '../apps/agent_app/design-reference-library.mjs';

const references = allDesignReferences();
const result = await syncDesignReferenceLibrary();

console.log(`Design reference cache: ${designReferenceCacheRoot()}`);
console.log(`Ready: ${result.downloaded.length}/${references.length}`);
result.downloaded.forEach(({ reference, path }) => {
  console.log(`  ready ${reference.id} -> ${path}`);
});
if (result.failed.length) {
  result.failed.forEach((reference) => console.error(`  failed ${reference.id} (${reference.sourceUrl})`));
  process.exitCode = 1;
}
