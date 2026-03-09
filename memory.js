/**
 * MemoryAdapter - In-process storage with full query execution
 * Pluggable: swap out for SQL/Mongo adapters without changing model API
 */

const OPERATORS = {
  eq: (a, b) => a === b,
  ne: (a, b) => a !== b,
  gt: (a, b) => a > b,
  gte: (a, b) => a >= b,
  lt: (a, b) => a < b,
  lte: (a, b) => a <= b,
  like: (a, b) => {
    // SQL-style LIKE: % = wildcard, _ = single char
    const regex = new RegExp(
      '^' + String(b).replace(/%/g, '.*').replace(/_/g, '.') + '$',
      'i'
    );
    return regex.test(String(a));
  },
  in: (a, b) => Array.isArray(b) && b.includes(a),
  notIn: (a, b) => Array.isArray(b) && !b.includes(a),
  isNull: (a) => a == null,
  isNotNull: (a) => a != null,
};

class MemoryAdapter {
  constructor() {
    // { modelName: Map<id, record> }
    this._tables = new Map();
    // { modelName: number } for auto-increment
    this._sequences = new Map();
  }

  _table(modelName) {
    if (!this._tables.has(modelName)) {
      this._tables.set(modelName, new Map());
    }
    return this._tables.get(modelName);
  }

  _nextId(modelName) {
    const current = this._sequences.get(modelName) ?? 0;
    const next = current + 1;
    this._sequences.set(modelName, next);
    return next;
  }

  // ─── Core Operations ─────────────────────────────────────────────────────────

  async insert(modelName, data, primaryKey) {
    const table = this._table(modelName);
    const id = data[primaryKey] != null ? data[primaryKey] : this._nextId(modelName);

    // Keep sequence in sync when IDs are manually provided
    if (typeof id === 'number') {
      const seq = this._sequences.get(modelName) ?? 0;
      if (id >= seq) this._sequences.set(modelName, id);
    }

    const record = { ...data, [primaryKey]: id };
    table.set(id, record);
    return { ...record };
  }

  async findById(modelName, id) {
    const record = this._table(modelName).get(id);
    return record ? { ...record } : null;
  }

  async find(modelName, query = {}) {
    const { filters = [], orFilters = [], orderBy = [], limit, offset = 0 } = query;
    let rows = Array.from(this._table(modelName).values()).map((r) => ({ ...r }));

    // AND filters
    if (filters.length > 0) {
      rows = rows.filter((row) => this._matchAll(row, filters));
    }

    // OR filter groups (each group is ANDed, groups are ORed)
    if (orFilters.length > 0) {
      rows = rows.filter((row) =>
        orFilters.some((group) => this._matchAll(row, group))
      );
    }

    // Sorting (multi-column)
    if (orderBy.length > 0) {
      rows.sort((a, b) => {
        for (const { field, direction } of orderBy) {
          const aVal = a[field];
          const bVal = b[field];
          if (aVal == null && bVal == null) continue;
          if (aVal == null) return direction === 'asc' ? 1 : -1;
          if (bVal == null) return direction === 'asc' ? -1 : 1;
          if (aVal < bVal) return direction === 'asc' ? -1 : 1;
          if (aVal > bVal) return direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }

    // Pagination
    if (offset > 0) rows = rows.slice(offset);
    if (limit != null) rows = rows.slice(0, limit);

    return rows;
  }

  async count(modelName, query = {}) {
    const { filters = [], orFilters = [] } = query;
    let rows = Array.from(this._table(modelName).values());

    if (filters.length > 0) {
      rows = rows.filter((row) => this._matchAll(row, filters));
    }

    if (orFilters.length > 0) {
      rows = rows.filter((row) =>
        orFilters.some((group) => this._matchAll(row, group))
      );
    }

    return rows.length;
  }

  async update(modelName, id, data, primaryKey) {
    const table = this._table(modelName);
    const existing = table.get(id);
    if (!existing) return null;

    const updated = { ...existing, ...data, [primaryKey]: id };
    table.set(id, updated);
    return { ...updated };
  }

  async delete(modelName, id) {
    const table = this._table(modelName);
    const existed = table.has(id);
    table.delete(id);
    return existed;
  }

  async deleteWhere(modelName, filters) {
    const table = this._table(modelName);
    const rows = await this.find(modelName, { filters });
    let count = 0;
    for (const row of rows) {
      const pk = Object.keys(row)[0]; // fallback; real use passes pk
      table.delete(row[pk]);
      count++;
    }
    return count;
  }

  async clear(modelName) {
    this._table(modelName).clear();
    this._sequences.delete(modelName);
  }

  async all(modelName) {
    return Array.from(this._table(modelName).values()).map((r) => ({ ...r }));
  }

  // ─── Unique Constraint Check ──────────────────────────────────────────────────

  async findByField(modelName, field, value) {
    const rows = Array.from(this._table(modelName).values());
    return rows.find((r) => r[field] === value) ?? null;
  }

  // ─── Internal ─────────────────────────────────────────────────────────────────

  _matchAll(row, filters) {
    return filters.every(({ field, op, value }) => {
      const fn = OPERATORS[op];
      if (!fn) throw new Error(`Unknown operator "${op}"`);
      return fn(row[field], value);
    });
  }
}

module.exports = { MemoryAdapter };
