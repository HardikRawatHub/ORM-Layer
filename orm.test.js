/**
 * Test Suite for LightORM
 * Run with: node tests/orm.test.js
 */

const orm = require('./index');

// ─── Mini Test Framework ──────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.log(`  ✗ ${name}`);
    console.log(`    → ${err.message}`);
    failed++;
    failures.push({ name, error: err.message });
  }
}

function describe(label, fn) {
  console.log(`\n${label}`);
  return fn();
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

function assertEqual(a, b, msg) {
  if (a !== b) throw new Error(msg || `Expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}

function assertDeepEqual(a, b, msg) {
  const as = JSON.stringify(a);
  const bs = JSON.stringify(b);
  if (as !== bs) throw new Error(msg || `Expected ${bs}, got ${as}`);
}

// ─── Setup ────────────────────────────────────────────────────────────────────

orm.configure({ adapter: new orm.MemoryAdapter() });

function makeModels() {
  const User = orm.model('User_' + Date.now(), {
    id: { type: 'number', primary: true },
    name: { type: 'string', required: true, minLength: 2 },
    email: { type: 'string', unique: true },
    age: { type: 'number', min: 0, max: 150 },
    role: { type: 'string', enum: ['admin', 'user', 'guest'], default: 'user' },
    active: { type: 'boolean', default: true },
  });

  const Post = orm.model('Post_' + Date.now(), {
    id: { type: 'number', primary: true },
    title: { type: 'string', required: true },
    userId: { type: 'number', required: true },
    published: { type: 'boolean', default: false },
  });

  return { User, Post };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

async function main() {

  await describe('Model Definition', async () => {
    const { User } = makeModels();

    await test('inspect() returns correct metadata', async () => {
      const meta = User.inspect();
      assert(meta.name.startsWith('User_'), 'name correct');
      assert(meta.primaryKey === 'id', 'pk is id');
      assert(meta.fields.includes('name'), 'fields include name');
    });

    await test('schema rejects unknown field types', () => {
      try {
        orm.model('Bad_' + Date.now(), { x: { type: 'uuid' } });
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e.message.includes('Unknown field type'), e.message);
      }
    });
  });

  await describe('CRUD Operations', async () => {
    const { User } = makeModels();

    await test('create() inserts and returns record with auto-id', async () => {
      const user = await User.create({ name: 'Alice', email: 'alice@test.com' });
      assert(user.id === 1, `id should be 1, got ${user.id}`);
      assertEqual(user.name, 'Alice');
      assertEqual(user.role, 'user', 'default role applied');
      assertEqual(user.active, true, 'default active applied');
    });

    await test('create() increments IDs', async () => {
      const u2 = await User.create({ name: 'Bob', email: 'bob@test.com' });
      const u3 = await User.create({ name: 'Carol', email: 'carol@test.com' });
      assertEqual(u2.id, 2);
      assertEqual(u3.id, 3);
    });

    await test('findById() returns correct record', async () => {
      const user = await User.findById(1);
      assertEqual(user.name, 'Alice');
    });

    await test('findById() returns null for missing id', async () => {
      const user = await User.findById(9999);
      assertEqual(user, null);
    });

    await test('findByIdOrFail() throws for missing id', async () => {
      try {
        await User.findByIdOrFail(9999);
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.NotFoundError, 'NotFoundError thrown');
      }
    });

    await test('find() with conditions returns matching records', async () => {
      const results = await User.find({ name: 'Bob' });
      assertEqual(results.length, 1);
      assertEqual(results[0].name, 'Bob');
    });

    await test('all() returns all records', async () => {
      const all = await User.all();
      assert(all.length >= 3, `expected >= 3 records, got ${all.length}`);
    });

    await test('update() modifies fields', async () => {
      const updated = await User.update(1, { name: 'Alice Updated' });
      assertEqual(updated.name, 'Alice Updated');
      assertEqual(updated.id, 1, 'id preserved');
    });

    await test('delete() removes record', async () => {
      const temp = await User.create({ name: 'Temp', email: 'temp@test.com' });
      await User.delete(temp.id);
      const gone = await User.findById(temp.id);
      assertEqual(gone, null);
    });

    await test('delete() throws for missing id', async () => {
      try {
        await User.delete(9999);
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.NotFoundError);
      }
    });

    await test('createMany() inserts multiple records', async () => {
      const { User: U2 } = makeModels();
      const records = await U2.createMany([
        { name: 'X1', email: 'x1@test.com' },
        { name: 'X2', email: 'x2@test.com' },
        { name: 'X3', email: 'x3@test.com' },
      ]);
      assertEqual(records.length, 3);
    });
  });

  await describe('Validation', async () => {
    const { User } = makeModels();

    await test('required field throws ValidationError', async () => {
      try {
        await User.create({ email: 'noname@test.com' });
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.ValidationError, 'ValidationError thrown');
        assert(e.errors.some(err => err.includes('"name"')), 'mentions name field');
      }
    });

    await test('minLength validation', async () => {
      try {
        await User.create({ name: 'A', email: 'a@test.com' });
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.ValidationError);
        assert(e.errors.some(err => err.includes('minLength') || err.includes('characters')));
      }
    });

    await test('enum validation', async () => {
      try {
        await User.create({ name: 'EnumTest', email: 'enum@test.com', role: 'superuser' });
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.ValidationError);
      }
    });

    await test('min/max numeric validation', async () => {
      try {
        await User.create({ name: 'TooOld', email: 'old@test.com', age: 200 });
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.ValidationError);
      }
    });

    await test('unique constraint throws UniqueConstraintError', async () => {
      await User.create({ name: 'Unique1', email: 'unique@test.com' });
      try {
        await User.create({ name: 'Unique2', email: 'unique@test.com' });
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e instanceof orm.UniqueConstraintError, `Expected UniqueConstraintError, got ${e.constructor.name}: ${e.message}`);
      }
    });

    await test('partial update skips required check', async () => {
      const u = await User.create({ name: 'Partial', email: 'partial@test.com' });
      const updated = await User.update(u.id, { age: 30 });
      assertEqual(updated.age, 30);
    });
  });

  await describe('Query Builder', async () => {
    const { User } = makeModels();
    await User.createMany([
      { name: 'Alice', email: 'alice@q.com', age: 25, role: 'admin' },
      { name: 'Bob', email: 'bob@q.com', age: 30, role: 'user' },
      { name: 'Carol', email: 'carol@q.com', age: 22, role: 'user' },
      { name: 'Dave', email: 'dave@q.com', age: 35, role: 'admin' },
      { name: 'Eve', email: 'eve@q.com', age: 28, role: 'guest' },
    ]);

    await test('where() with object filters', async () => {
      const admins = await User.where({ role: 'admin' });
      assertEqual(admins.length, 2);
    });

    await test('where() with operator: gte', async () => {
      const older = await User.where('age', 'gte', 30);
      assertEqual(older.length, 2);
      assert(older.every(u => u.age >= 30));
    });

    await test('where() chained conditions (AND)', async () => {
      const result = await User.where('role', 'admin').where('age', 'lt', 30);
      assertEqual(result.length, 1);
      assertEqual(result[0].name, 'Alice');
    });

    await test('whereLike() pattern matching', async () => {
      const result = await User.whereLike('email', '%@q.com');
      assertEqual(result.length, 5);
    });

    await test('whereIn() membership check', async () => {
      const result = await User.whereIn('role', ['admin', 'guest']);
      assertEqual(result.length, 3);
    });

    await test('whereNull() / whereNotNull()', async () => {
      const { User: U } = makeModels();
      await U.create({ name: 'WithAge', email: 'wa@test.com', age: 20 });
      await U.create({ name: 'NoAge', email: 'na@test.com' });
      const noAge = await U.whereNull('age');
      assertEqual(noAge.length, 1);
      const withAge = await U.whereNotNull('age');
      assertEqual(withAge.length, 1);
    });

    await test('orderBy() ascending', async () => {
      const sorted = await User.orderBy('age', 'asc');
      assertEqual(sorted[0].name, 'Carol');
    });

    await test('orderBy() descending', async () => {
      const sorted = await User.orderBy('age', 'desc');
      assertEqual(sorted[0].name, 'Dave');
    });

    await test('limit() and offset()', async () => {
      const page1 = await User.orderBy('age').limit(2).offset(0);
      const page2 = await User.orderBy('age').limit(2).offset(2);
      assertEqual(page1.length, 2);
      assertEqual(page2.length, 2);
      assert(page1[0].age < page2[0].age, 'pages are different');
    });

    await test('paginate() helper', async () => {
      const result = await User.orderBy('id').paginate(1, 3);
      assertEqual(result.length, 3);
    });

    await test('paginated() returns metadata', async () => {
      const result = await User.orderBy('id').paginated(1, 2);
      assertEqual(result.data.length, 2);
      assertEqual(result.pagination.total, 5);
      assertEqual(result.pagination.pages, 3);
      assert(result.pagination.hasNext);
      assert(!result.pagination.hasPrev);
    });

    await test('select() returns only requested fields', async () => {
      const result = await User.where({ role: 'admin' }).select('name', 'age');
      assert(result.every(r => Object.keys(r).length === 2), 'only 2 fields');
      assert(result.every(r => 'name' in r && 'age' in r));
    });

    await test('count() returns correct number', async () => {
      const n = await User.where({ role: 'user' }).count();
      assertEqual(n, 2);
    });

    await test('exists() returns true when records exist', async () => {
      const exists = await User.where({ role: 'admin' }).exists();
      assert(exists === true);
    });

    await test('first() returns single record', async () => {
      const result = await User.orderBy('age').first();
      assertEqual(result.name, 'Carol');
    });

    await test('firstOrFail() throws when not found', async () => {
      try {
        await User.where({ role: 'superuser' }).firstOrFail();
        throw new Error('Should have thrown');
      } catch (e) {
        assert(e.message.includes('No matching record'));
      }
    });

    await test('await on QueryBuilder directly (thenable)', async () => {
      const results = await User.where({ role: 'guest' });
      assertEqual(results.length, 1);
      assertEqual(results[0].name, 'Eve');
    });
  });

  await describe('firstOrCreate / upsert', async () => {
    const { User } = makeModels();

    await test('firstOrCreate() creates when not found', async () => {
      const { record, created } = await User.firstOrCreate(
        { email: 'new@test.com' },
        { name: 'NewUser' }
      );
      assert(created === true);
      assertEqual(record.name, 'NewUser');
    });

    await test('firstOrCreate() finds when exists', async () => {
      await User.create({ name: 'Existing', email: 'exist@test.com' });
      const { record, created } = await User.firstOrCreate({ email: 'exist@test.com' }, { name: 'Other' });
      assert(created === false);
      assertEqual(record.name, 'Existing');
    });

    await test('upsert() creates new record', async () => {
      const { record, created } = await User.upsert(
        { email: 'upsert@test.com' },
        { name: 'Upserted' }
      );
      assert(created === true);
    });

    await test('upsert() updates existing record', async () => {
      await User.create({ name: 'Before', email: 'upd@test.com' });
      const { record, created } = await User.upsert(
        { email: 'upd@test.com' },
        { name: 'After' }
      );
      assert(created === false);
      assertEqual(record.name, 'After');
    });
  });

  await describe('Lifecycle Hooks', async () => {
    const HookUser = orm.model('HookUser_' + Date.now(), {
      id: { type: 'number', primary: true },
      name: { type: 'string', required: true },
      nameUpper: { type: 'string' },
    });

    const log = [];
    HookUser.beforeCreate((data) => {
      log.push('beforeCreate');
      return { ...data, nameUpper: data.name.toUpperCase() };
    });
    HookUser.afterCreate((record) => {
      log.push('afterCreate:' + record.id);
    });
    HookUser.beforeDelete(({ id }) => {
      log.push('beforeDelete:' + id);
    });

    await test('beforeCreate hook runs and can transform data', async () => {
      const u = await HookUser.create({ name: 'hooktest' });
      assertEqual(u.nameUpper, 'HOOKTEST');
    });

    await test('afterCreate hook fires', async () => {
      assert(log.some(e => e.startsWith('afterCreate:')));
    });

    await test('beforeDelete hook fires', async () => {
      const u = await HookUser.create({ name: 'deleteme' });
      await HookUser.delete(u.id);
      assert(log.some(e => e === `beforeDelete:${u.id}`));
    });
  });

  await describe('Type Coercion', async () => {
    const Typed = orm.model('Typed_' + Date.now(), {
      id: { type: 'number', primary: true },
      score: { type: 'number' },
      active: { type: 'boolean' },
      label: { type: 'string' },
    });

    await test('string → number coercion', async () => {
      const r = await Typed.create({ score: '42', label: 'test', active: true });
      assert(typeof r.score === 'number');
      assertEqual(r.score, 42);
    });

    await test('truthy value → boolean coercion', async () => {
      const r = await Typed.create({ score: 1, label: 'b', active: 1 });
      assert(typeof r.active === 'boolean');
      assertEqual(r.active, true);
    });
  });

  // ─── Summary ────────────────────────────────────────────────────────────────

  console.log(`\n${'─'.repeat(50)}`);
  console.log(`Results: ${passed} passed, ${failed} failed`);

  if (failures.length > 0) {
    console.log('\nFailed tests:');
    failures.forEach(f => console.log(`  ✗ ${f.name}: ${f.error}`));
    process.exit(1);
  } else {
    console.log('\n✅ All tests passed!');
  }
}

main().catch(console.error);
