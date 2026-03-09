/**
 * Schema - Handles field definitions, type coercion, and validation
 */

const FIELD_TYPES = {
  string: {
    coerce: (v) => (v == null ? v : String(v)),
    validate: (v) => typeof v === 'string',
    default: null,
  },
  number: {
    coerce: (v) => (v == null ? v : Number(v)),
    validate: (v) => typeof v === 'number' && !isNaN(v),
    default: null,
  },
  boolean: {
    coerce: (v) => (v == null ? v : Boolean(v)),
    validate: (v) => typeof v === 'boolean',
    default: null,
  },
  date: {
    coerce: (v) => (v == null ? v : v instanceof Date ? v : new Date(v)),
    validate: (v) => v instanceof Date && !isNaN(v.getTime()),
    default: null,
  },
  json: {
    coerce: (v) => (typeof v === 'string' ? JSON.parse(v) : v),
    validate: () => true,
    default: null,
  },
};

class Schema {
  constructor(fields) {
    this.fields = this._normalizeFields(fields);
  }

  _normalizeFields(fields) {
    const normalized = {};
    for (const [name, def] of Object.entries(fields)) {
      if (typeof def === 'string') {
        normalized[name] = { type: def };
      } else {
        normalized[name] = { ...def };
      }

      const field = normalized[name];
      if (!FIELD_TYPES[field.type]) {
        throw new Error(`Unknown field type "${field.type}" for field "${name}"`);
      }
    }
    return normalized;
  }

  /**
   * Coerce raw data into proper types based on schema
   */
  coerce(data) {
    const result = {};
    for (const [name, field] of Object.entries(this.fields)) {
      const typeDef = FIELD_TYPES[field.type];
      if (name in data) {
        result[name] = typeDef.coerce(data[name]);
      }
    }
    return result;
  }

  /**
   * Validate data against schema rules
   * Returns { valid: bool, errors: string[] }
   */
  validate(data, { partial = false } = {}) {
    const errors = [];

    for (const [name, field] of Object.entries(this.fields)) {
      const value = data[name];
      const typeDef = FIELD_TYPES[field.type];

      // Skip primary key on create (auto-assigned)
      if (field.primary && value == null) continue;

      // Required check (skip for partial updates)
      if (!partial && field.required && (value == null || value === '')) {
        errors.push(`Field "${name}" is required`);
        continue;
      }

      // Type check (only if value is present)
      if (value != null && !typeDef.validate(value)) {
        errors.push(`Field "${name}" must be of type ${field.type}`);
      }

      // Min/max for numbers
      if (field.min != null && value < field.min) {
        errors.push(`Field "${name}" must be >= ${field.min}`);
      }
      if (field.max != null && value > field.max) {
        errors.push(`Field "${name}" must be <= ${field.max}`);
      }

      // String length
      if (field.minLength != null && typeof value === 'string' && value.length < field.minLength) {
        errors.push(`Field "${name}" must have at least ${field.minLength} characters`);
      }
      if (field.maxLength != null && typeof value === 'string' && value.length > field.maxLength) {
        errors.push(`Field "${name}" must have at most ${field.maxLength} characters`);
      }

      // Enum check
      if (field.enum && value != null && !field.enum.includes(value)) {
        errors.push(`Field "${name}" must be one of: ${field.enum.join(', ')}`);
      }

      // Custom validator
      if (field.validator && value != null) {
        const result = field.validator(value);
        if (result !== true) {
          errors.push(typeof result === 'string' ? result : `Field "${name}" failed custom validation`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Return the primary key field name
   */
  getPrimaryKey() {
    for (const [name, field] of Object.entries(this.fields)) {
      if (field.primary) return name;
    }
    return 'id';
  }

  /**
   * Return all unique field names (excluding primary key)
   */
  getUniqueFields() {
    return Object.entries(this.fields)
      .filter(([, f]) => f.unique && !f.primary)
      .map(([name]) => name);
  }

  /**
   * Apply defaults to data
   */
  applyDefaults(data) {
    const result = { ...data };
    for (const [name, field] of Object.entries(this.fields)) {
      if (!(name in result) || result[name] == null) {
        if (field.default !== undefined) {
          result[name] = typeof field.default === 'function' ? field.default() : field.default;
        }
      }
    }
    return result;
  }
}

module.exports = { Schema, FIELD_TYPES };
