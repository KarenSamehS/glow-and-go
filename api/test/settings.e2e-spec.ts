import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { cairoDay } from '../src/common/cairo-day';
import type { PrismaClient } from '../src/generated/prisma/client';
import { bodyOf, createAdmin, logIn, startTestApp } from './test-app';
import { createTestDatabase } from './test-database';

const STARTING_ROWS = {
  deposit_percent: '30',
  discount_limit_percent: '20',
  quote_hours: '24',
  delivery_fee_alexandria_egp: '70',
  delivery_fee_cairo_up_to_2kg_egp: '140',
  delivery_fee_cairo_up_to_5kg_egp: '190',
};
const SETTINGS = {
  depositPercent: '30',
  discountLimitPercent: '20',
  quoteHours: 24,
  alexandriaFeeEgp: '70',
  cairoUpTo2KgFeeEgp: '140',
  cairoUpTo5KgFeeEgp: '190',
  instapayAddress: null,
};
const DAY = 24 * 60 * 60 * 1000;

describe('Settings (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let prisma: PrismaClient;
  let token: string;

  beforeAll(async () => {
    let url: string;
    ({ url, prisma } = await createTestDatabase('settings'));
    await createAdmin(prisma);
    app = await startTestApp(url);
    token = await logIn(app);
  });

  beforeEach(async () => {
    await prisma.batch.deleteMany();
    await prisma.setting.deleteMany();
    await prisma.setting.createMany({
      data: Object.entries(STARTING_ROWS).map(([key, value]) => ({
        key,
        value,
      })),
    });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const getPublic = () =>
    request(app.getHttpServer()).get('/api/v1/settings/public').expect(200);
  const get = () =>
    request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set('Authorization', token)
      .expect(200);
  const put = (body: object) =>
    request(app.getHttpServer())
      .put('/api/v1/admin/settings')
      .set('Authorization', token)
      .send(body);

  describe('GET /settings/public', () => {
    it('shows customers these and nothing else', async () => {
      await put({ ...SETTINGS, instapayAddress: 'example@instapay' });
      expect(await bodyOf(getPublic())).toEqual({
        depositPercent: '30',
        quoteHours: 24,
        alexandriaFeeEgp: '70.00',
        cairoUpTo2KgFeeEgp: '140.00',
        cairoUpTo5KgFeeEgp: '190.00',
        nextBatchDate: null,
      });
    });

    const batch = (days: number, status: 'open' | 'ordered' = 'open') => ({
      name: `In ${days} days`,
      orderDate: new Date(cairoDay(new Date(Date.now() + days * DAY))),
      status,
    });

    it('shows the first open batch from today on', async () => {
      await prisma.batch.createMany({
        data: [batch(9), batch(4), batch(2, 'ordered'), batch(-1)],
      });
      expect(await bodyOf(getPublic())).toMatchObject({
        nextBatchDate: cairoDay(new Date(Date.now() + 4 * DAY)),
      });
    });

    it('still shows a batch on its own day', async () => {
      await prisma.batch.createMany({ data: [batch(0), batch(4)] });
      expect(await bodyOf(getPublic())).toMatchObject({
        nextBatchDate: cairoDay(new Date()),
      });
    });
  });

  describe('/admin/settings', () => {
    it('reads the starting settings, with no InstaPay address', async () => {
      expect(await bodyOf(get())).toEqual(SETTINGS);
    });

    it('saves every setting', async () => {
      const changed = {
        depositPercent: '40',
        discountLimitPercent: '25.5',
        quoteHours: 48,
        alexandriaFeeEgp: '0',
        cairoUpTo2KgFeeEgp: '150',
        cairoUpTo5KgFeeEgp: '200',
        instapayAddress: 'example@instapay',
      };
      expect(await bodyOf(put(changed).expect(200))).toEqual(changed);
      expect(await bodyOf(get())).toEqual(changed);
      expect(await bodyOf(getPublic())).toMatchObject({ depositPercent: '40' });
    });

    it('takes the InstaPay address away again', async () => {
      await put({ ...SETTINGS, instapayAddress: 'a@instapay' }).expect(200);
      await put(SETTINGS).expect(200);
      expect(await bodyOf(get())).toEqual(SETTINGS);
    });

    it.each([
      ['a missing setting', { quoteHours: undefined }],
      ['a missing InstaPay address', { instapayAddress: undefined }],
      ['an unknown setting', { exchangeRate: '16.5' }],
      ['no deposit', { depositPercent: '0' }],
      ['a deposit above 100%', { depositPercent: '101' }],
      ['a discount above 100%', { discountLimitPercent: '100.01' }],
      ['no hours to pay', { quoteHours: 0 }],
      ['more than a week to pay', { quoteHours: 169 }],
      ['hours sent as text', { quoteHours: '24' }],
      ['a negative fee', { alexandriaFeeEgp: '-1' }],
      ['a fee with piastres', { cairoUpTo2KgFeeEgp: '140.50' }],
      ['an empty InstaPay address', { instapayAddress: '' }],
      ['a space in the address', { instapayAddress: 'a b@instapay' }],
      ['an invisible mark in it', { instapayAddress: '\u200ea@instapay' }],
    ])('refuses %s and changes nothing', async (_name, change) => {
      await put({ ...SETTINGS, depositPercent: '50', ...change }).expect(400);
      expect(await bodyOf(get())).toEqual(SETTINGS);
    });
  });
});
