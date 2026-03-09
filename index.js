/**
 * @lightorm/core - Lightweight ORM-like interface
 *
 * Quick start:
 *   const orm = require('./index');
 *   orm.configure({ adapter: new orm.MemoryAdapter() });
 *   const User = orm.model('User', { id: { type: 'number', primary: true }, name: { type: 'string', required: true } });
 *   await User.create({ name: 'Alice' });
 */

const { model, configure, getRegistry, OrmError, ValidationError, NotFoundError, UniqueConstraintError } = require('./model');
const { MemoryAdapter } = require('./memory');
const { hasMany, hasOne, belongsTo, belongsToMany } = require('./relationships');
const { Schema } = require('./schema');

module.exports = {
  // Core
  model,
  configure,
  getRegistry,

  // Adapters
  MemoryAdapter,

  // Relationship helpers
  hasMany,
  hasOne,
  belongsTo,
  belongsToMany,

  // Schema
  Schema,

  // Errors
  OrmError,
  ValidationError,
  NotFoundError,
  UniqueConstraintError,
};
