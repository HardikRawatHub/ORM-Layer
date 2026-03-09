/**
 * QueryBuilder - Chainable API for building and executing queries
 * Supports filtering, sorting, pagination, field selection, and eager loading
 */

class QueryBuilder {
  constructor(adapter, schema, modelName) {
    this._adapter = adapter;
    this._schema = schema;
    this._modelName = modelName;

    // Query state
    this._filters = [];
    this._orFilters = [];
    this._orderBy = [];
    this._limitVal = null;
    this._offsetVal = 0;
    this._selectFields = null;
    this._includes = [];
    this._executed = false;
  }

  // ─── Filtering ───────────────────────────────────────────────────────────────

  /**
   * Add AND filter conditions
   * @param {Object|string} field - Field name or conditions object
   * @param {string} [op] - Operator: eq, ne, gt, gte, lt, lte, like, in, notIn, isNull, isNotNull
   * @param {*} [value] - Value to compare
   */
  where(field, op, value) {
    if (typeof field === 'object' && field !== null) {
      // Object shorthand: { name: 'John', age: 30 }
      for (const [k, v] of Object.entries(field)) {
        this._filters.push({ field: k, op: 'eq', value: v });
      }
    } else {
      // Positional: where('age', 'gte', 18) or where('name', 'John') → implicit eq
      const resolvedOp = value === undefined ? 'eq' : op;
      const resolvedValue = value === undefined ? op : value;
      this._filters.push({ field, op: resolvedOp, value: resolvedValue });
    }
    return this;
  }

  /**
   * Add OR filter group
   */
  orWhere(conditions) {
    if (!Array.isArray(conditions)) {
      throw new Error('orWhere expects an array of condition objects');
    }
    this._orFilters.push(
      conditions.map((c) =>
        typeof c === 'object' && 'field' in c
          ? c
          : Object.entries(c).map(([k, v]) => ({ field: k, op: 'eq', value: v }))[0]
      )
    );
    return this;
  }

  whereNull(field) {
    return this.where(field, 'isNull', null);
  }

  whereNotNull(field) {
    return this.where(field, 'isNotNull', null);
  }

  whereIn(field, values) {
    return this.where(field, 'in', values);
  }

  whereNotIn(field, values) {
    return this.where(field, 'notIn', values);
  }

  whereLike(field, pattern) {
    return this.where(field, 'like', pattern);
  }

  // ─── Sorting ─────────────────────────────────────────────────────────────────

  orderBy(field, direction = 'asc') {
    const dir = direction.toLowerCase();
    if (!['asc', 'desc'].includes(dir)) {
      throw new Error(`Invalid sort direction "${direction}". Use "asc" or "desc"`);
    }
    this._orderBy.push({ field, direction: dir });
    return this;
  }

  // ─── Pagination ───────────────────────────────────────────────────────────────

  limit(n) {
    if (!Number.isInteger(n) || n < 1) throw new Error('limit must be a positive integer');
    this._limitVal = n;
    return this;
  }

  offset(n) {
    if (!Number.isInteger(n) || n < 0) throw new Error('offset must be a non-negative integer');
    this._offsetVal = n;
    return this;
  }

  /**
   * Convenience: paginate(page, perPage)
   */
  paginate(page, perPage = 20) {
    if (page < 1) throw new Error('page must be >= 1');
    return this.limit(perPage).offset((page - 1) * perPage);
  }

  // ─── Field Selection ─────────────────────────────────────────────────────────

  select(...fields) {
    this._selectFields = fields.flat();
    return this;
  }

  // ─── Eager Loading ────────────────────────────────────────────────────────────

  include(...relations) {
    this._includes.push(...relations.flat());
    return this;
  }

  // ─── Execution ────────────────────────────────────────────────────────────────

  /**
   * Execute and return all matching records
   */
  async get() {
    const query = this._buildQuery();
    const rows = await this._adapter.find(this._modelName, query);
    return this._selectFields ? rows.map((r) => this._pickFields(r)) : rows;
  }

  /**
   * Execute and return first matching record or null
   */
  async first() {
    const results = await this.limit(1).get();
    return results[0] ?? null;
  }

  /**
   * Execute and return first matching record or throw
   */
  async firstOrFail() {
    const result = await this.first();
    if (!result) throw new Error(`${this._modelName}: No matching record found`);
    return result;
  }

  /**
   * Count matching records
   */
  async count() {
    const query = this._buildQuery();
    return this._adapter.count(this._modelName, query);
  }

  /**
   * Check if any matching records exist
   */
  async exists() {
    const n = await this.limit(1).count();
    return n > 0;
  }

  /**
   * Return paginated result with metadata
   */
  async paginated(page, perPage = 20) {
    const totalCount = await this.count();
    const data = await this.paginate(page, perPage).get();
    return {
      data,
      pagination: {
        total: totalCount,
        page,
        perPage,
        pages: Math.ceil(totalCount / perPage),
        hasNext: page * perPage < totalCount,
        hasPrev: page > 1,
      },
    };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  _buildQuery() {
    return {
      filters: this._filters,
      orFilters: this._orFilters,
      orderBy: this._orderBy,
      limit: this._limitVal,
      offset: this._offsetVal,
      includes: this._includes,
    };
  }

  _pickFields(record) {
    const result = {};
    for (const f of this._selectFields) {
      if (f in record) result[f] = record[f];
    }
    return result;
  }

  // Make it thenable so `await User.where(...)` works directly
  then(resolve, reject) {
    return this.get().then(resolve, reject);
  }

  catch(reject) {
    return this.get().catch(reject);
  }
}

module.exports = { QueryBuilder };
