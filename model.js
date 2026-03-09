/**
 * Model - Static interface for database operations
 * Each call to model() returns a class with static CRUD + query methods
 */

const { Schema } = require('./schema');
const { RelationshipLoader } = require('./relationships');

// Global registry: modelName → Model class
const _registry = new Map();

// Shared adapter (set via configure())
let _adapter = null;

// Event hooks registry: modelName → { event: [handlers] }
const _hooks = new Map();

// ─── Lifecycle Hook Helper ────────────────────────────────────────────────────

function _runHooks(modelName, event, data) {
  const modelHooks = _hooks.get(modelName) ?? {};
  const handlers = modelHooks[event] ?? [];
  let result = data;
  for (const fn of handlers) {
    result = fn(result) ?? result;
  }
  return result;
}

// ─── Model Factory ────────────────────────────────────────────────────────────

function model(modelName, fields, options = {}) {
  if (!_adapter) {
    throw new Error('ORM not configured. Call orm.configure({ adapter }) first.');
  }

  const schema = new Schema(fields);
  const pk = schema.getPrimaryKey();
  const loader = new RelationshipLoader(_registry);

  // Relationship definitions: { name: Relationship }
  const _relations = {};

  class Model {
    // ─── Static Metadata ───────────────────────────────────────────────────────

    static get _modelName() { return modelName; }
    static get _schema() { return schema; }
    static get _pk() { return pk; }
    static get _adapter() { return _adapter; }

    // ─── Relationship Definition ───────────────────────────────────────────────

    static hasMany(relatedModelFn, opts = {}) {
      const name = opts.as || (typeof relatedModelFn === 'function'
        ? relatedModelFn().name.toLowerCase() + 's'
        : 'related');
      _relations[name] = { type: 'hasMany', relatedModelFn, options: opts };
      return this;
    }

    static hasOne(relatedModelFn, opts = {}) {
      const name = opts.as || (typeof relatedModelFn === 'function'
        ? relatedModelFn().name.toLowerCase()
        : 'related');
      _relations[name] = { type: 'hasOne', relatedModelFn, options: opts };
      return this;
    }

    static belongsTo(relatedModelFn, opts = {}) {
      const name = opts.as || (typeof relatedModelFn === 'function'
        ? relatedModelFn().name.toLowerCase()
        : 'related');
      _relations[name] = { type: 'belongsTo', relatedModelFn, options: opts };
      return this;
    }

    static belongsToMany(relatedModelFn, opts = {}) {
      const name = opts.as || (typeof relatedModelFn === 'function'
        ? relatedModelFn().name.toLowerCase() + 's'
        : 'related');
      _relations[name] = { type: 'belongsToMany', relatedModelFn, options: opts };
      return this;
    }

    // ─── Lifecycle Hooks ───────────────────────────────────────────────────────

    static beforeCreate(fn) { _addHook(modelName, 'beforeCreate', fn); return this; }
    static afterCreate(fn) { _addHook(modelName, 'afterCreate', fn); return this; }
    static beforeUpdate(fn) { _addHook(modelName, 'beforeUpdate', fn); return this; }
    static afterUpdate(fn) { _addHook(modelName, 'afterUpdate', fn); return this; }
    static beforeDelete(fn) { _addHook(modelName, 'beforeDelete', fn); return this; }
    static afterDelete(fn) { _addHook(modelName, 'afterDelete', fn); return this; }

    // ─── CRUD ──────────────────────────────────────────────────────────────────

    /**
     * Create a new record
     * @param {Object} data
     * @returns {Promise<Object>} The created record with assigned ID
     */
    static async create(data) {
      // Defaults → coerce types → run beforeCreate hook
      let payload = schema.applyDefaults(data);
      payload = schema.coerce(payload);
      payload = _runHooks(modelName, 'beforeCreate', payload);

      // Validate
      const { valid, errors } = schema.validate(payload);
      if (!valid) throw new ValidationError(modelName, errors);

      // Unique constraint check
      await _checkUnique(modelName, schema, payload, null);

      const record = await _adapter.insert(modelName, payload, pk);
      _runHooks(modelName, 'afterCreate', record);

      return record;
    }

    /**
     * Create multiple records at once
     * @param {Object[]} items
     * @returns {Promise<Object[]>}
     */
    static async createMany(items) {
      return Promise.all(items.map((item) => this.create(item)));
    }

    /**
     * Find a record by primary key
     * @param {number|string} id
     * @returns {Promise<Object|null>}
     */
    static async findById(id) {
      return _adapter.findById(modelName, id);
    }

    /**
     * Find a record by primary key or throw
     */
    static async findByIdOrFail(id) {
      const record = await this.findById(id);
      if (!record) throw new NotFoundError(modelName, id);
      return record;
    }

    /**
     * Find records matching a condition object (shorthand for .where().get())
     * @param {Object} conditions
     * @returns {Promise<Object[]>}
     */
    static async find(conditions = {}) {
      return this.where(conditions).get();
    }

    /**
     * Find first record matching conditions
     */
    static async findOne(conditions = {}) {
      return this.where(conditions).first();
    }

    /**
     * Return all records
     */
    static async all() {
      return _adapter.all(modelName);
    }

    /**
     * Update a record by primary key
     * @param {number|string} id
     * @param {Object} data
     * @returns {Promise<Object|null>}
     */
    static async update(id, data) {
      const existing = await _adapter.findById(modelName, id);
      if (!existing) throw new NotFoundError(modelName, id);

      let payload = schema.coerce(data);
      payload = _runHooks(modelName, 'beforeUpdate', { id, data: payload });

      if (payload && 'data' in payload) {
        // Hook returned { id, data } structure
        payload = payload.data;
      }

      const { valid, errors } = schema.validate(payload, { partial: true });
      if (!valid) throw new ValidationError(modelName, errors);

      await _checkUnique(modelName, schema, payload, id);

      const updated = await _adapter.update(modelName, id, payload, pk);
      _runHooks(modelName, 'afterUpdate', updated);

      return updated;
    }

    /**
     * Update multiple records matching conditions
     */
    static async updateWhere(conditions, data) {
      const records = await this.find(conditions);
      return Promise.all(records.map((r) => this.update(r[pk], data)));
    }

    /**
     * Delete a record by primary key
     * @param {number|string} id
     * @returns {Promise<boolean>}
     */
    static async delete(id) {
      _runHooks(modelName, 'beforeDelete', { id });
      const deleted = await _adapter.delete(modelName, id);
      if (!deleted) throw new NotFoundError(modelName, id);
      _runHooks(modelName, 'afterDelete', { id });
      return true;
    }

    /**
     * Delete all records matching conditions
     */
    static async deleteWhere(conditions) {
      const records = await this.find(conditions);
      let count = 0;
      for (const r of records) {
        await this.delete(r[pk]);
        count++;
      }
      return count;
    }

    /**
     * Find or create a record by conditions
     */
    static async firstOrCreate(conditions, defaults = {}) {
      const existing = await this.findOne(conditions);
      if (existing) return { record: existing, created: false };
      const record = await this.create({ ...conditions, ...defaults });
      return { record, created: true };
    }

    /**
     * Update or create a record
     */
    static async upsert(conditions, data) {
      const existing = await this.findOne(conditions);
      if (existing) {
        const updated = await this.update(existing[pk], data);
        return { record: updated, created: false };
      }
      const record = await this.create({ ...conditions, ...data });
      return { record, created: true };
    }

    /**
     * Count all or matching records
     */
    static async count(conditions = {}) {
      return this.where(conditions).count();
    }

    // ─── Query Builder Entry Points ────────────────────────────────────────────

    static where(field, op, value) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.where(field, op, value);
    }

    static orderBy(field, direction) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.orderBy(field, direction);
    }

    static limit(n) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.limit(n);
    }

    static select(...fields) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.select(...fields);
    }

    static include(...relations) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.include(...relations);
    }

    static whereLike(field, pattern) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.whereLike(field, pattern);
    }

    static whereIn(field, values) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.whereIn(field, values);
    }

    static whereNotIn(field, values) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.whereNotIn(field, values);
    }

    static whereNull(field) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.whereNull(field);
    }

    static whereNotNull(field) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.whereNotNull(field);
    }

    static orWhere(conditions) {
      const qb = new OrmQueryBuilder(_adapter, schema, modelName, _relations, loader, Model);
      return qb.orWhere(conditions);
    }

    // ─── Utility ───────────────────────────────────────────────────────────────

    /**
     * Wipe all records (useful for testing)
     */
    static async truncate() {
      return _adapter.clear(modelName);
    }

    /**
     * Return model metadata
     */
    static inspect() {
      return {
        name: modelName,
        primaryKey: pk,
        fields: Object.keys(schema.fields),
        relationships: Object.keys(_relations),
      };
    }
  }

  // Register in global registry
  _registry.set(modelName, Model);

  return Model;
}

// ─── ORM Query Builder (extends QueryBuilder with relation loading) ─────────────

const { QueryBuilder } = require('./query-builder');

class OrmQueryBuilder extends QueryBuilder {
  constructor(adapter, schema, modelName, relations, loader, ModelClass) {
    super(adapter, schema, modelName);
    this._relations = relations;
    this._loader = loader;
    this._ModelClass = ModelClass;
  }

  async get() {
    let rows = await super.get();

    // Eager-load included relations
    for (const name of this._includes) {
      const rel = this._relations[name];
      if (!rel) throw new Error(`Unknown relation "${name}" on ${this._modelName}`);

      const { type, relatedModelFn, options } = rel;
      const relatedModel = relatedModelFn();

      const fakeRelationship = { type, relatedModel, options };
      rows = await this._loader.load(rows, name, fakeRelationship, this._ModelClass);
    }

    return rows;
  }
}

// ─── Unique Constraint Helper ─────────────────────────────────────────────────

async function _checkUnique(modelName, schema, data, excludeId) {
  for (const field of schema.getUniqueFields()) {
    if (!(field in data) || data[field] == null) continue;
    const existing = await _adapter.findByField(modelName, field, data[field]);
    const pk = schema.getPrimaryKey();
    if (existing && existing[pk] !== excludeId) {
      throw new UniqueConstraintError(modelName, field, data[field]);
    }
  }
}

// ─── Hook Registration ────────────────────────────────────────────────────────

function _addHook(modelName, event, fn) {
  if (!_hooks.has(modelName)) _hooks.set(modelName, {});
  const modelHooks = _hooks.get(modelName);
  if (!modelHooks[event]) modelHooks[event] = [];
  modelHooks[event].push(fn);
}

// ─── Error Classes ────────────────────────────────────────────────────────────

class OrmError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}

class ValidationError extends OrmError {
  constructor(modelName, errors) {
    super(`${modelName} validation failed: ${errors.join('; ')}`);
    this.errors = errors;
    this.modelName = modelName;
  }
}

class NotFoundError extends OrmError {
  constructor(modelName, id) {
    super(`${modelName} with id ${id} not found`);
    this.modelName = modelName;
    this.id = id;
  }
}

class UniqueConstraintError extends OrmError {
  constructor(modelName, field, value) {
    super(`${modelName}.${field} must be unique (value "${value}" already exists)`);
    this.modelName = modelName;
    this.field = field;
    this.value = value;
  }
}

// ─── ORM Configuration ────────────────────────────────────────────────────────

function configure({ adapter }) {
  if (!adapter) throw new Error('configure() requires an adapter');
  _adapter = adapter;
}

function getRegistry() {
  return _registry;
}

module.exports = {
  model,
  configure,
  getRegistry,
  OrmError,
  ValidationError,
  NotFoundError,
  UniqueConstraintError,
};
