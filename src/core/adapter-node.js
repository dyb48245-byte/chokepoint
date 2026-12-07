/**
 * Node.js Native Relate Adapter wrapping @relate/relate@1.5.0 (Rust C ABI v2 via koffi).
 * Supports persistent single-file `.rl` databases, directories, `:memory:`,
 * real explicit transactions (begin / commit / rollback), and PROFILE plan trees.
 */

import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { Database } = require('@relate/relate');

export class NodeRelateAdapter {
  constructor(dbPath = ':memory:', options = {}) {
    this.engineName = '@relate/relate@1.5.0 (Native Rust C ABI)';
    this.dbPath = dbPath;
    this.readOnly = Boolean(options?.readOnly);
    this.supportsTransactions = true;
    this.db = Database.open(dbPath, options);
    this.conn = this.db.connect();
    this.lastBookmark = null;
  }

  query(cypher, params = undefined) {
    const res = params && Object.keys(params).length > 0
      ? this.conn.query(cypher, params)
      : this.conn.query(cypher);
    const meta = res.consume();
    if (meta.bookmark) this.lastBookmark = meta.bookmark;
    return {
      columns: res.columns,
      rows: res.rows,
      stats: res.stats,
      queryType: res.queryType,
      plan: res.plan || null,
      notifications: res.notifications || [],
      bookmark: meta.bookmark || null,
      elapsedMs: Number((meta.elapsedMs || 0).toFixed(3)),
      parseMs: Number((meta.parseMs || 0).toFixed(3)),
      planMs: Number((meta.planMs || 0).toFixed(3)),
      executeMs: Number((meta.executeMs || 0).toFixed(3))
    };
  }

  begin() {
    this.conn.begin();
  }

  commit() {
    const bm = this.conn.commit();
    if (bm) this.lastBookmark = bm;
    return bm;
  }

  rollback() {
    this.conn.rollback();
  }

  /**
   * Executes a counterfactual mutation inside a REAL Relate transaction,
   * runs `measureFn`, and rolls back cleanly so the durable graph is untouched.
   */
  rehearseTransaction(mutateFn, measureFn) {
    this.begin();
    try {
      mutateFn();
      return measureFn();
    } finally {
      this.rollback();
    }
  }

  reset() {
    this.query('MATCH (n) DETACH DELETE n');
  }

  close() {
    if (this.db && !this.readOnly && this.dbPath !== ':memory:' && typeof this.db.checkpoint === 'function') {
      try {
        this.db.checkpoint();
      } catch {
        // Ignore checkpoint error on already-flushed store
      }
    }
    if (this.conn && typeof this.conn.close === 'function') {
      this.conn.close();
    }
    if (this.db && typeof this.db.close === 'function') {
      this.db.close();
    }
    this.conn = null;
    this.db = null;
  }
}
