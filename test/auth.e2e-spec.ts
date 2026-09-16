import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { createGlobalValidationPipe } from '../src/common/pipes/validation.pipe';
import { AppGqlExceptionFilter } from '../src/common/filters/gql-exception.filter';

describe('Auth & GraphQL E2E Flow', () => {
  let app: INestApplication;
  const randomPhone = `09${Math.floor(10000000 + Math.random() * 90000000)}`;
  const testEmail = `e2e_${Date.now()}@routeshare.vn`;
  let authToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(createGlobalValidationPipe());
    app.useGlobalFilters(new AppGqlExceptionFilter());
    await app.init();
  }, 60000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('1. signUp: should register a new Driver user', async () => {
    const mutation = `
      mutation SignUp($input: SignUpInput!) {
        signUp(input: $input) {
          accessToken
          user {
            id
            phoneNumber
            email
            role
            profile {
              fullName
            }
          }
        }
      }
    `;

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: mutation,
        variables: {
          input: {
            phoneNumber: randomPhone,
            email: testEmail,
            password: 'StrongPassword123!',
            fullName: 'Nguyen Van Lai Xe',
            role: 'DRIVER',
          },
        },
      })
      .expect(200);

    const body = res.body;
    expect(body.errors).toBeUndefined();
    expect(body.data.signUp.accessToken).toBeDefined();
    expect(body.data.signUp.user.phoneNumber).toBe(randomPhone);
    expect(body.data.signUp.user.role).toBe('DRIVER');
    expect(body.data.signUp.user.profile.fullName).toBe('Nguyen Van Lai Xe');

    authToken = body.data.signUp.accessToken;
  }, 30000);

  it('2. signIn: should authenticate user with phone and password', async () => {
    const mutation = `
      mutation SignIn($input: SignInInput!) {
        signIn(input: $input) {
          accessToken
          user {
            id
            phoneNumber
            role
          }
        }
      }
    `;

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .send({
        query: mutation,
        variables: {
          input: {
            emailOrPhone: randomPhone,
            password: 'StrongPassword123!',
          },
        },
      })
      .expect(200);

    const body = res.body;
    expect(body.errors).toBeUndefined();
    expect(body.data.signIn.accessToken).toBeDefined();
    expect(body.data.signIn.user.phoneNumber).toBe(randomPhone);
  }, 30000);

  it('3. me: should retrieve current user profile with valid Bearer token', async () => {
    const query = `
      query Me {
        me {
          id
          phoneNumber
          email
          role
          profile {
            fullName
          }
        }
      }
    `;

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ query })
      .expect(200);

    const body = res.body;
    expect(body.errors).toBeUndefined();
    expect(body.data.me.phoneNumber).toBe(randomPhone);
    expect(body.data.me.role).toBe('DRIVER');
  }, 30000);

  it('4. me: should reject request without token (401 Unauthorized)', async () => {
    const query = `
      query Me {
        me {
          id
        }
      }
    `;

    const res = await request(app.getHttpServer())
      .post('/graphql')
      .send({ query })
      .expect(200);

    expect(res.body.errors).toBeDefined();
    expect(res.body.errors[0].message).toContain('Unauthorized');
  }, 30000);
});
