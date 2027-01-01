export class LazyJsonRecordMap {
  constructor(entries = []) {
    this.serializedById = new Map();
    this.materializedById = new Map();
    for (const [id, value] of entries) {
      if (id == null || value == null) continue;
      this.serializedById.set(id, JSON.stringify(value));
    }
  }

  static async fromEntries(entries = [], {
    yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0)),
    batchSize = 256,
    timeBudgetMs = 8,
    now = () => performance.now(),
  } = {}) {
    if (!Number.isInteger(batchSize) || batchSize <= 0) {
      throw new RangeError('batchSize must be a positive integer');
    }
    if (!Number.isFinite(timeBudgetMs) || timeBudgetMs < 0) {
      throw new RangeError('timeBudgetMs must be a nonnegative finite number');
    }
    if (typeof yieldToBrowser !== 'function' || typeof now !== 'function') {
      throw new TypeError('yieldToBrowser and now must be functions');
    }
    const records = new LazyJsonRecordMap();
    let visited = 0;
    let sliceStartedAt = now();
    // Callers must keep input records unchanged until construction completes.
    // Check the budget between batches, keeping fast inputs and the final
    // partial batch free of unnecessary scheduling turns.
    for (const [id, value] of entries) {
      if (visited > 0 && visited % batchSize === 0 && now() - sliceStartedAt >= timeBudgetMs) {
        await yieldToBrowser();
        sliceStartedAt = now();
      }
      if (id != null && value != null) {
        records.serializedById.set(id, JSON.stringify(value));
      }
      visited += 1;
    }
    return records;
  }

  get size() {
    return this.serializedById.size;
  }

  has(id) {
    return this.serializedById.has(id);
  }

  get(id) {
    if (!this.serializedById.has(id)) {
      return undefined;
    }
    if (!this.materializedById.has(id)) {
      this.materializedById.set(id, JSON.parse(this.serializedById.get(id)));
    }
    return this.materializedById.get(id);
  }

  delete(id) {
    this.materializedById.delete(id);
    return this.serializedById.delete(id);
  }

  clear() {
    this.serializedById.clear();
    this.materializedById.clear();
  }
}
