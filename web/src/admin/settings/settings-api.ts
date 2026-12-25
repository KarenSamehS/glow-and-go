import { adminQuery } from '../queries.ts';
import { sendToAdmin } from '../session.ts';

export interface Settings {
  depositPercent: string;
  discountLimitPercent: string;
  quoteHours: number;
  alexandriaFeeEgp: string;
  cairoUpTo2KgFeeEgp: string;
  cairoUpTo5KgFeeEgp: string;
  /** Null until it is set. Customers cannot pay before that. */
  instapayAddress: string | null;
}

export interface ExchangeRate {
  id: number;
  aedToEgp: string;
  effectiveFrom: string;
}

export const settings = () => adminQuery<Settings>('/admin/settings');
export const saveSettings = (values: Settings) =>
  sendToAdmin('PUT', '/admin/settings', values);

export const exchangeRates = () =>
  adminQuery<ExchangeRate[]>('/admin/exchange-rates');
export const addExchangeRate = (aedToEgp: string) =>
  sendToAdmin('POST', '/admin/exchange-rates', { aedToEgp });
