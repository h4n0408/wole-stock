// Adapter type for the original easy-stock 1.7.4 KLineChart and kline helpers.
export type KLine = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount: number;
  previous_close?: number;
  avg_price?: number;
  change_percent?: number;
  turnover_rate?: number;
};
