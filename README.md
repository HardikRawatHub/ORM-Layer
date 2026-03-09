# LightORM

A lightweight, zero-dependency ORM-like interface for JavaScript. Supports model definition with schema validation, a chainable query builder, full CRUD, lifecycle hooks, type coercion, and relationship loading (hasOne, hasMany, belongsTo, belongsToMany).

---

## Table of Contents

- [Installation & Setup](#installation--setup)
- [Model Definition](#model-definition)
- [Field Types & Options](#field-types--options)
- [CRUD Operations](#crud-operations)
- [Query Builder](#query-builder)
- [Relationships](#relationships)
- [Lifecycle Hooks](#lifecycle-hooks)
- [Error Handling](#error-handling)
- [API Reference](#api-reference)
- [Architecture](#architecture)

---

## Installation & Setup

```bash
# No external dependencies required
node blog.js              # run the blog example
node orm.test.js          # run the test suite
```

### Configure the adapter

```js
const orm = require('./index');

orm.configure({ adapter: new orm.MemoryAdapter() });
```

The `MemoryAdapter` stores all data in-process. It's a drop-in — swap it for a SQL/Mongo adapter later without touching your model code.

---

## Model Definition

```js
const User = orm.model('User', {
  id:    { type: 'number', primary: true },
  name:  { type: 'string', required: true, minLength: 2, maxLength: 100 },
  email: { type: 'string', unique: true, required: true },
  role:  { type: 'string', enum: ['admin', 'user', 'guest'], default: 'user' },
  age:   { type: 'number', min: 0, max: 150 },
  active:{ type: 'boolean', default: true },
});
```

---

## Field Types & Options

### Supported types

| Type      | JS type | Notes |
|-----------|---------|-------|
| `string`  | String  | |
| `number`  | Number  | Coerces from strings |
| `boolean` | Boolean | Coerces from truthy values |
| `date`    | Date    | Coerces from strings / timestamps |
| `json`    | any     | No type validation |

### Field options

| Option      | Type       | Description |
|-------------|------------|-------------|
| `primary`   | boolean    | Marks this as the primary key (auto-incremented if omitted on create) |
| `required`  | boolean    | Value must be present on create |
| `unique`    | boolean    | Enforces uniqueness across all records |
| `default`   | any / fn   | Value or factory function used when field is absent |
| `min`       | number     | Minimum numeric value |
| `max`       | number     | Maximum numeric value |
| `minLength` | number     | Minimum string length |
| `maxLength` | number     | Maximum string length |
| `enum`      | any[]      | Value must be one of these |
| `validator` | `(v) => true \| string` | Custom function; return `true` to pass, string to fail with that message |

---

## CRUD Operations

```js
// Create
const user = await User.create({ name: 'Alice', email: 'alice@example.com' });
// → { id: 1, name: 'Alice', email: 'alice@example.com', role: 'user', active: true }

// Bulk create
const users = await User.createMany([
  { name: 'Bob',   email: 'bob@example.com' },
  { name: 'Carol', email: 'carol@example.com' },
]);

// Read by primary key
const user = await User.findById(1);            // → record | null
const user = await User.findByIdOrFail(1);      // → record | throws NotFoundError

// Read with conditions
const admins = await User.find({ role: 'admin' });  // → array
const first  = await User.findOne({ role: 'admin' });   // → record | null

// All records
const all = await User.all();

// Update
const updated = await User.update(1, { name: 'Alice Smith' });
await User.updateWhere({ role: 'guest' }, { active: false });

// Delete
await User.delete(1);                           // throws NotFoundError if not found
const count = await User.deleteWhere({ active: false });

// Count
const n = await User.count({ role: 'admin' });

// Find-or-create
const { record, created } = await User.firstOrCreate(
  { email: 'dave@example.com' },
  { name: 'Dave', role: 'author' }
);

// Upsert (update if exists, create if not)
const { record, created } = await User.upsert(
  { email: 'dave@example.com' },
  { name: 'Dave Updated' }
);

// Clear all records (testing utility)
await User.truncate();
```

---

## Query Builder

All query methods return a `QueryBuilder` which is also a thenable — you can `await` it directly or chain more methods.

### Filtering

```js
// Object shorthand (all conditions ANDed)
await User.where({ role: 'admin', active: true });

// With operator
await User.where('age', 'gte', 18);
await User.where('name', 'like', 'A%');         // SQL-style: % wildcard, _ single char

// Chained AND
await User.where('role', 'admin').where('age', 'lt', 30);

// Convenience helpers
await User.whereIn('role', ['admin', 'author']);
await User.whereNotIn('role', ['guest']);
await User.whereNull('deletedAt');
await User.whereNotNull('verifiedAt');
await User.whereLike('email', '%@company.com');

// OR groups
await User.orWhere([
  { field: 'role', op: 'eq', value: 'admin' },
  { field: 'role', op: 'eq', value: 'author' },
]);
```

#### Available operators

| Operator   | Meaning |
|------------|---------|
| `eq`       | `===` (default) |
| `ne`       | `!==` |
| `gt`       | `>` |
| `gte`      | `>=` |
| `lt`       | `<` |
| `lte`      | `<=` |
| `like`     | SQL LIKE pattern (`%` = any, `_` = one char, case-insensitive) |
| `in`       | Value is in array |
| `notIn`    | Value is not in array |
| `isNull`   | Value is null/undefined |
| `isNotNull`| Value is not null/undefined |

### Sorting

```js
await User.orderBy('name', 'asc');    // or 'desc'
await User.orderBy('role').orderBy('name');  // multi-column sort
```

### Pagination

```js
// Manual
await User.orderBy('id').limit(10).offset(20);

// Convenience
await User.orderBy('id').paginate(page, perPage);   // → records[]

// With metadata
const result = await User.orderBy('id').paginated(1, 10);
// → {
//     data: [...],
//     pagination: { total, page, perPage, pages, hasNext, hasPrev }
//   }
```

### Field selection

```js
const rows = await User.where({ role: 'admin' }).select('id', 'name', 'email');
// → [{ id, name, email }, ...]
```

### Aggregates

```js
const count  = await User.where({ active: true }).count();
const exists = await User.where({ role: 'admin' }).exists();  // → boolean
```

### First / fail

```js
const user = await User.orderBy('createdAt', 'desc').first();    // → record | null
const user = await User.where({ email: 'x@y.com' }).firstOrFail();  // throws if not found
```

---

## Relationships

Define associations on models after creation. All relationship methods are chainable.

```js
User
  .hasMany(() => Post, { foreignKey: 'userId', as: 'posts' })
  .hasOne(() => Profile, { foreignKey: 'userId', as: 'profile' });

Post
  .belongsTo(() => User, { foreignKey: 'userId', as: 'author' })
  .hasMany(() => Comment, { foreignKey: 'postId', as: 'comments' })
  .belongsToMany(() => Tag, {
    through: PostTag,     // pivot model
    foreignKey: 'postId',
    otherKey: 'tagId',
    as: 'tags',
  });
```

### Eager loading

```js
// Load posts with their author and comments in one call
const posts = await Post
  .where({ published: true })
  .include('author', 'comments', 'tags')
  .orderBy('id');

posts[0].author;    // → { id, name, email, ... }
posts[0].comments;  // → [{ id, body, ... }, ...]
posts[0].tags;      // → [{ id, name }, ...]
```

### Relationship types

| Type            | Description |
|-----------------|-------------|
| `hasMany`       | One-to-many. Parent has many children via a foreign key on the child. |
| `hasOne`        | One-to-one. Parent has one child via a foreign key on the child. |
| `belongsTo`     | Inverse of hasMany/hasOne. Child holds the foreign key. |
| `belongsToMany` | Many-to-many via a pivot/junction model. |

---

## Lifecycle Hooks

Hooks fire before/after each operation. `before*` hooks can transform data by returning a new object.

```js
// Normalize data before saving
User.beforeCreate((data) => ({
  ...data,
  email: data.email.toLowerCase(),
  createdAt: new Date(),
}));

User.afterCreate((record) => {
  console.log(`New user created: ${record.id}`);
});

User.beforeUpdate((data) => {
  return { ...data, updatedAt: new Date() };
});

User.afterUpdate((record) => { /* audit log */ });

User.beforeDelete(({ id }) => {
  console.log(`Deleting user ${id}`);
});

User.afterDelete(({ id }) => { /* cleanup */ });
```

Available hooks: `beforeCreate`, `afterCreate`, `beforeUpdate`, `afterUpdate`, `beforeDelete`, `afterDelete`.

---

## Error Handling

```js
const { ValidationError, NotFoundError, UniqueConstraintError } = require('./index');

try {
  await User.create({ email: 'missing-name@test.com' });
} catch (e) {
  if (e instanceof ValidationError) {
    console.log(e.errors);    // ['Field "name" is required']
    console.log(e.modelName); // 'User'
  }
}

try {
  await User.create({ name: 'Dup', email: 'existing@test.com' });
} catch (e) {
  if (e instanceof UniqueConstraintError) {
    console.log(e.field);  // 'email'
    console.log(e.value);  // 'existing@test.com'
  }
}

try {
  await User.findByIdOrFail(999);
} catch (e) {
  if (e instanceof NotFoundError) {
    console.log(e.id);        // 999
    console.log(e.modelName); // 'User'
  }
}
```

All custom errors extend `OrmError` which extends `Error`.

---

## API Reference

### `orm.configure({ adapter })`
Set the storage adapter. Must be called before any `model()` calls.

### `orm.model(name, fields, options?)`
Define and register a model. Returns a class with static methods.

### Model static methods

| Method | Returns |
|--------|---------|
| `create(data)` | `Promise<record>` |
| `createMany(items[])` | `Promise<record[]>` |
| `findById(id)` | `Promise<record \| null>` |
| `findByIdOrFail(id)` | `Promise<record>` or throws |
| `find(conditions)` | `Promise<record[]>` |
| `findOne(conditions)` | `Promise<record \| null>` |
| `all()` | `Promise<record[]>` |
| `update(id, data)` | `Promise<record>` |
| `updateWhere(conditions, data)` | `Promise<record[]>` |
| `delete(id)` | `Promise<true>` or throws |
| `deleteWhere(conditions)` | `Promise<number>` (count) |
| `count(conditions?)` | `Promise<number>` |
| `firstOrCreate(conditions, defaults?)` | `Promise<{ record, created }>` |
| `upsert(conditions, data)` | `Promise<{ record, created }>` |
| `truncate()` | `Promise<void>` |
| `inspect()` | `{ name, primaryKey, fields, relationships }` |

### Query builder methods (all chainable, `await`-able)

`where`, `orWhere`, `whereNull`, `whereNotNull`, `whereIn`, `whereNotIn`, `whereLike`, `orderBy`, `limit`, `offset`, `paginate`, `select`, `include`

Terminal methods: `get()`, `first()`, `firstOrFail()`, `count()`, `exists()`, `paginated(page, perPage)`

---

## Architecture

```
index.js                   Public API surface
model.js                   Model factory + static CRUD methods
query-builder.js           Chainable query DSL (thenable)
schema.js                  Field types, validation, coercion, defaults
relationships.js           hasOne/hasMany/belongsTo/belongsToMany + eager loader
memory.js                  In-memory adapter (Map-based, full query execution)
orm.test.js                Test suite
blog.js                    Full blog system with relationships
```

The adapter interface is small and intentional — any adapter needs to implement: `insert`, `findById`, `find`, `count`, `update`, `delete`, `clear`, `all`, `findByField`. This makes it straightforward to add a SQLite or PostgreSQL adapter without touching the model or query builder layers.
