/**
 * Relationships - Define associations between models
 * Supports: hasOne, hasMany, belongsTo, belongsToMany (many-to-many)
 */

class Relationship {
  constructor(type, relatedModelFn, options = {}) {
    this.type = type;
    this._relatedModelFn = relatedModelFn; // Lazy getter to avoid circular refs
    this.options = options;
  }

  get relatedModel() {
    return this._relatedModelFn();
  }
}

/**
 * User.hasMany(Post, { foreignKey: 'userId' })
 * → user.posts → Post.where('userId', user.id)
 */
function hasMany(relatedModelFn, options = {}) {
  return new Relationship('hasMany', relatedModelFn, options);
}

/**
 * User.hasOne(Profile, { foreignKey: 'userId' })
 * → user.profile → Profile.where('userId', user.id).first()
 */
function hasOne(relatedModelFn, options = {}) {
  return new Relationship('hasOne', relatedModelFn, options);
}

/**
 * Post.belongsTo(User, { foreignKey: 'userId' })
 * → post.user → User.findById(post.userId)
 */
function belongsTo(relatedModelFn, options = {}) {
  return new Relationship('belongsTo', relatedModelFn, options);
}

/**
 * Post.belongsToMany(Tag, { through: PostTag, foreignKey: 'postId', otherKey: 'tagId' })
 * → post.tags → Tags joined via pivot table
 */
function belongsToMany(relatedModelFn, options = {}) {
  return new Relationship('belongsToMany', relatedModelFn, options);
}

/**
 * RelationshipLoader - loads related data for a set of records
 */
class RelationshipLoader {
  constructor(registry) {
    this._registry = registry; // Map<modelName, ModelClass>
  }

  async load(records, relationName, relationship, parentModel) {
    if (!Array.isArray(records) || records.length === 0) return records;

    const { type, relatedModel, options } = relationship;

    switch (type) {
      case 'hasMany':
        return this._loadHasMany(records, relationName, relatedModel, options, parentModel);
      case 'hasOne':
        return this._loadHasOne(records, relationName, relatedModel, options, parentModel);
      case 'belongsTo':
        return this._loadBelongsTo(records, relationName, relatedModel, options, parentModel);
      case 'belongsToMany':
        return this._loadBelongsToMany(records, relationName, relatedModel, options, parentModel);
      default:
        throw new Error(`Unknown relationship type: ${type}`);
    }
  }

  async _loadHasMany(records, name, RelatedModel, options, ParentModel) {
    const pk = ParentModel._schema.getPrimaryKey();
    const fk = options.foreignKey || `${ParentModel._modelName.toLowerCase()}Id`;

    const parentIds = records.map((r) => r[pk]);
    const related = await RelatedModel.where(fk, 'in', parentIds).get();

    // Group by foreign key
    const grouped = new Map();
    for (const r of related) {
      const key = r[fk];
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(r);
    }

    return records.map((r) => ({
      ...r,
      [name]: grouped.get(r[pk]) ?? [],
    }));
  }

  async _loadHasOne(records, name, RelatedModel, options, ParentModel) {
    const rows = await this._loadHasMany(records, name, RelatedModel, options, ParentModel);
    // Unwrap array → single record
    return rows.map((r) => ({
      ...r,
      [name]: Array.isArray(r[name]) ? (r[name][0] ?? null) : r[name],
    }));
  }

  async _loadBelongsTo(records, name, RelatedModel, options, ParentModel) {
    const fk = options.foreignKey || `${RelatedModel._modelName.toLowerCase()}Id`;
    const relatedPk = RelatedModel._schema.getPrimaryKey();

    const foreignIds = [...new Set(records.map((r) => r[fk]).filter((v) => v != null))];
    const related = await RelatedModel.where(relatedPk, 'in', foreignIds).get();

    const byId = new Map(related.map((r) => [r[relatedPk], r]));

    return records.map((r) => ({
      ...r,
      [name]: byId.get(r[fk]) ?? null,
    }));
  }

  async _loadBelongsToMany(records, name, RelatedModel, options, ParentModel) {
    const { through: PivotModel, foreignKey, otherKey } = options;
    if (!PivotModel) throw new Error('belongsToMany requires a "through" pivot model');

    const pk = ParentModel._schema.getPrimaryKey();
    const fk = foreignKey || `${ParentModel._modelName.toLowerCase()}Id`;
    const ok = otherKey || `${RelatedModel._modelName.toLowerCase()}Id`;
    const relatedPk = RelatedModel._schema.getPrimaryKey();

    const parentIds = records.map((r) => r[pk]);
    const pivots = await PivotModel.where(fk, 'in', parentIds).get();

    const relatedIds = [...new Set(pivots.map((p) => p[ok]))];
    const related = await RelatedModel.where(relatedPk, 'in', relatedIds).get();

    const relatedById = new Map(related.map((r) => [r[relatedPk], r]));

    // Group by parent id
    const grouped = new Map();
    for (const pivot of pivots) {
      if (!grouped.has(pivot[fk])) grouped.set(pivot[fk], []);
      const rel = relatedById.get(pivot[ok]);
      if (rel) grouped.get(pivot[fk]).push(rel);
    }

    return records.map((r) => ({
      ...r,
      [name]: grouped.get(r[pk]) ?? [],
    }));
  }
}

module.exports = { Relationship, RelationshipLoader, hasMany, hasOne, belongsTo, belongsToMany };
