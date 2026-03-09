/**
 * Example: Blog system with relationships
 * Shows model definition, CRUD, querying, and eager loading
 */

const orm = require('./index');

// ─── Setup ────────────────────────────────────────────────────────────────────

orm.configure({ adapter: new orm.MemoryAdapter() });

// ─── Model Definitions ────────────────────────────────────────────────────────

const User = orm.model('User', {
  id:        { type: 'number', primary: true },
  name:      { type: 'string', required: true },
  email:     { type: 'string', unique: true, required: true },
  role:      { type: 'string', enum: ['admin', 'author', 'reader'], default: 'reader' },
  createdAt: { type: 'date', default: () => new Date() },
});

const Post = orm.model('Post', {
  id:        { type: 'number', primary: true },
  title:     { type: 'string', required: true, minLength: 3, maxLength: 200 },
  body:      { type: 'string', required: true },
  userId:    { type: 'number', required: true },
  published: { type: 'boolean', default: false },
  views:     { type: 'number', default: 0, min: 0 },
});

const Comment = orm.model('Comment', {
  id:     { type: 'number', primary: true },
  body:   { type: 'string', required: true },
  postId: { type: 'number', required: true },
  userId: { type: 'number', required: true },
});

const Tag = orm.model('Tag', {
  id:   { type: 'number', primary: true },
  name: { type: 'string', required: true, unique: true },
});

const PostTag = orm.model('PostTag', {
  id:     { type: 'number', primary: true },
  postId: { type: 'number', required: true },
  tagId:  { type: 'number', required: true },
});

// ─── Relationships ────────────────────────────────────────────────────────────

User
  .hasMany(() => Post, { foreignKey: 'userId', as: 'posts' })
  .hasMany(() => Comment, { foreignKey: 'userId', as: 'comments' });

Post
  .belongsTo(() => User, { foreignKey: 'userId', as: 'author' })
  .hasMany(() => Comment, { foreignKey: 'postId', as: 'comments' })
  .belongsToMany(() => Tag, { through: PostTag, foreignKey: 'postId', otherKey: 'tagId', as: 'tags' });

Comment
  .belongsTo(() => User, { foreignKey: 'userId', as: 'user' })
  .belongsTo(() => Post, { foreignKey: 'postId', as: 'post' });

// ─── Hooks ────────────────────────────────────────────────────────────────────

// Normalize email to lowercase before saving
User.beforeCreate((data) => ({
  ...data,
  email: typeof data.email === 'string' ? data.email.toLowerCase() : data.email,
}));

// Track view counts defensively
Post.beforeCreate((data) => ({
  ...data,
  views: 0,
}));

// ─── Main ─────────────────────────────────────────────────────────────────────

async function run() {
  console.log('=== LightORM Blog Example ===\n');

  // ── 1. Create Users
  console.log('Creating users...');
  const alice = await User.create({ name: 'Alice', email: 'Alice@Blog.com', role: 'admin' });
  const bob   = await User.create({ name: 'Bob',   email: 'bob@blog.com',   role: 'author' });
  const carol = await User.create({ name: 'Carol', email: 'carol@blog.com', role: 'reader' });
  console.log(`  Created: ${[alice, bob, carol].map(u => u.name).join(', ')}`);
  console.log(`  Alice's email normalized: ${alice.email}`); // alice@blog.com

  // ── 2. Create Tags
  const [jsTag, tsTag, ormTag] = await Tag.createMany([
    { name: 'javascript' },
    { name: 'typescript' },
    { name: 'orm' },
  ]);

  // ── 3. Create Posts
  console.log('\nCreating posts...');
  const post1 = await Post.create({
    title: 'Getting started with LightORM',
    body: 'LightORM is a lightweight ORM-like interface...',
    userId: alice.id,
    published: true,
  });

  const post2 = await Post.create({
    title: 'Advanced Query Patterns',
    body: 'In this post we explore complex queries...',
    userId: bob.id,
    published: true,
  });

  const post3 = await Post.create({
    title: 'Draft: TypeScript Integration',
    body: 'Coming soon...',
    userId: alice.id,
    published: false,
  });

  // Attach tags via pivot table
  await PostTag.createMany([
    { postId: post1.id, tagId: jsTag.id },
    { postId: post1.id, tagId: ormTag.id },
    { postId: post2.id, tagId: jsTag.id },
    { postId: post3.id, tagId: tsTag.id },
    { postId: post3.id, tagId: ormTag.id },
  ]);

  console.log(`  Created ${await Post.count()} posts`);

  // ── 4. Create Comments
  await Comment.createMany([
    { body: 'Great post!', postId: post1.id, userId: bob.id },
    { body: 'Very helpful, thanks.', postId: post1.id, userId: carol.id },
    { body: 'Looking forward to this.', postId: post3.id, userId: carol.id },
  ]);

  // ── 5. Basic Queries
  console.log('\n── Basic Queries ──');

  const published = await Post.where({ published: true }).orderBy('id');
  console.log(`Published posts: ${published.map(p => p.title).join(', ')}`);

  const alicePosts = await Post.where('userId', alice.id);
  console.log(`Alice's posts: ${alicePosts.length} total`);

  // ── 6. Advanced Queries
  console.log('\n── Advanced Queries ──');

  // Posts with views >= 0 by alice or bob
  const recentPosts = await Post
    .where('published', true)
    .where('views', 'gte', 0)
    .orderBy('id', 'desc')
    .limit(2);
  console.log(`Recent published (limit 2): ${recentPosts.map(p => p.title).join(', ')}`);

  // Paginated results
  const page = await Post.orderBy('id').paginated(1, 2);
  console.log(`Page 1 of ${page.pagination.pages} (${page.pagination.total} total): ${page.data.map(p => p.title).join(', ')}`);

  // Count posts per user
  const aliceCount = await Post.where('userId', alice.id).count();
  const bobCount = await Post.where('userId', bob.id).count();
  console.log(`Alice: ${aliceCount} posts, Bob: ${bobCount} posts`);

  // ── 7. Eager Loading / Relationships
  console.log('\n── Eager Loading ──');

  // Load post with its author and comments
  const postWithRelations = await Post
    .where({ id: post1.id })
    .include('author', 'comments', 'tags');

  const p = postWithRelations[0];
  console.log(`Post: "${p.title}"`);
  console.log(`  Author: ${p.author?.name}`);
  console.log(`  Comments: ${p.comments?.length} (${p.comments?.map(c => c.body.substring(0,20)).join(' | ')})`);
  console.log(`  Tags: ${p.tags?.map(t => t.name).join(', ')}`);

  // Load user with their posts
  const usersWithPosts = await User
    .where('role', 'in', ['admin', 'author'])
    .include('posts')
    .orderBy('name');

  for (const u of usersWithPosts) {
    console.log(`  ${u.name} (${u.role}): ${u.posts?.length} posts`);
  }

  // ── 8. Update & Upsert
  console.log('\n── Update & Upsert ──');

  const updated = await Post.update(post1.id, { views: 42 });
  console.log(`Updated "${updated.title}" views: ${updated.views}`);

  const { record: tagResult, created } = await Tag.upsert(
    { name: 'javascript' },
    { name: 'javascript' }
  );
  console.log(`Tag upsert: "${tagResult.name}" (created: ${created})`);

  // ── 9. Field Selection
  console.log('\n── Field Selection ──');
  const titlesOnly = await Post.where({ published: true }).select('id', 'title');
  console.log(`Published post titles: ${titlesOnly.map(p => p.title).join(', ')}`);
  console.log(`Fields returned: ${Object.keys(titlesOnly[0]).join(', ')}`);

  // ── 10. firstOrCreate
  console.log('\n── firstOrCreate ──');
  const { record: dave, created: daveCreated } = await User.firstOrCreate(
    { email: 'dave@blog.com' },
    { name: 'Dave', role: 'author' }
  );
  console.log(`Dave ${daveCreated ? 'created' : 'found'}: ${dave.name}`);

  // ── 11. Error Handling
  console.log('\n── Error Handling ──');

  try {
    await User.create({ name: 'X' }); // missing required email
  } catch (e) {
    if (e instanceof orm.ValidationError) {
      console.log(`ValidationError: ${e.errors.join(', ')}`);
    }
  }

  try {
    await User.create({ name: 'Duplicate', email: alice.email }); // duplicate email
  } catch (e) {
    if (e instanceof orm.UniqueConstraintError) {
      console.log(`UniqueConstraintError: ${e.message}`);
    }
  }

  try {
    await User.findByIdOrFail(99999); // not found
  } catch (e) {
    if (e instanceof orm.NotFoundError) {
      console.log(`NotFoundError: ${e.message}`);
    }
  }

  console.log('\n✅ Example complete!');
}

run().catch(console.error);
