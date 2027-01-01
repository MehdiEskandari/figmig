# Native scene-delta spatial-index evidence

This benchmark decides whether an interactive computed-scene transaction
should refit affected BVH leaves or synchronously rebuild the complete spatial
index. It was run in the Rust release profile on the named M2 Ultra machine.

The result did not support a dirty-count rebuild threshold. A one-leaf refit
had a 209 ns median versus 2.183 ms for a rebuild. With all 100,000 items
perturbed and all 6,250 leaves affected, refit remained 318.750 microseconds
median versus 2.096 ms for a rebuild, or 6.58 times faster.

The shipping decision is therefore:

- interactive transactions refit every affected leaf in the foreground;
- large bounds expansion and accumulated refit events only mark the index for
  idle maintenance;
- an idle rebuild does not change semantic, scene, or topology revision;
- query-quality degradation still needs separate real-document and
  pathological-relocation benchmarks before background scheduling is final.

The source data is in `native-scene-delta-spatial-m2-ultra.json`. This is an
isolated synthetic subsystem result. It does not establish full-editor large
document performance or a performance advantage over Figma.
