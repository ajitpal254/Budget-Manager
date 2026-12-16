// Integration-test helpers: an in-memory MongoDB and cookie-aware clients
// that attach the CSRF header the way the real frontend does.
const mongoose = require('mongoose');
const request = require('supertest');
const { CookieAccessInfo } = require('cookiejar');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;

const startDb = async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  // Index builds must finish before tests rely on unique constraints.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

const stopDb = async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
};

// Returns an agent whose mutating calls carry the CSRF token read from the
// cookie jar at send time, like the frontend does (the server rotates the
// cookie on login, register and /auth/me).
const newClient = async (app) => {
  const agent = request.agent(app);
  await agent.get('/api/auth/csrf-token');
  const csrf = () => agent.jar.getCookie('csrfToken', CookieAccessInfo.All)?.value ?? '';
  const wrap = (method) => (url) => agent[method](url).set('x-csrf-token', csrf());
  return {
    get: (url) => agent.get(url),
    post: wrap('post'), put: wrap('put'), patch: wrap('patch'), delete: wrap('delete')
  };
};

let counter = 0;
const registerUser = async (app, name = 'Test') => {
  const client = await newClient(app);
  const email = `${name.toLowerCase()}${++counter}@example.com`;
  const password = 'correct-horse-battery';
  const res = await client.post('/api/auth/register').send({ name, email, password });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { client, email, password, id: res.body.user._id };
};

module.exports = { startDb, stopDb, newClient, registerUser };
