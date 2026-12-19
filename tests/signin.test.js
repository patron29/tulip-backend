const request = require('supertest');
const mongoose = require('mongoose');

// The token checks are tested in socialAuth.test.js. Here a "token" is
// simply the identity the provider would have confirmed.
jest.mock('../utils/socialAuth', () => {
  const actual = jest.requireActual('../utils/socialAuth');
  const verify = async (token) => JSON.parse(token);
  return { ...actual, verifyGoogleIdToken: verify, verifyAppleIdToken: verify };
});

const app = require('../server');
const User = require('../models/User');

beforeAll(() => mongoose.connect(process.env.MONGODB_TEST_URI));
beforeEach(() => User.deleteMany({}));
afterAll(async () => {
  await User.deleteMany({});
  await mongoose.connection.close();
});

const post = (path, body) => request(app).post(`/api/auth/${path}`).send(body);
const social = (provider, identity) => post(provider, { idToken: JSON.stringify(identity) });
const person = { email: 'person@example.com', password: 'right-password', name: 'Person' };
const google = { providerId: 'g-1', email: person.email, name: 'Person' };
const apple = { providerId: 'a-1', email: person.email };

describe('Google and Apple sign-in', () => {
  test.each([
    ['google', google],
    ['apple', apple],
  ])('%s does not join an account that was made with a password', async (provider, identity) => {
    await post('signup', person);

    const res = await social(provider, identity);
    expect(res.statusCode).toBe(409);
    expect(res.body.data).toBeUndefined();

    const user = await User.findOne({ email: person.email });
    expect(user.googleId).toBeUndefined();
    expect(user.appleId).toBeUndefined();
  });

  test('creates one account and finds it again', async () => {
    const first = await social('google', google);
    const again = await social('google', google);
    expect(first.statusCode).toBe(200);
    expect(again.body.data.user.id).toBe(first.body.data.user.id);
  });

  test('joins Google and Apple when both confirmed the same email', async () => {
    const viaGoogle = await social('google', google);
    const viaApple = await social('apple', apple);
    expect(viaApple.statusCode).toBe(200);
    expect(viaApple.body.data.user.id).toBe(viaGoogle.body.data.user.id);

    const later = await social('apple', { providerId: 'a-1', email: null });
    expect(later.body.data.user.id).toBe(viaGoogle.body.data.user.id);
  });

  test('a first sign-in without an email explains what to do', async () => {
    const res = await social('apple', { providerId: 'a-2', email: null });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/share your email/);
  });
});
