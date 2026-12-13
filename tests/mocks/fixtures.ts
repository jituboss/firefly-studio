/** Realistic replies for the reads the app leans on most, keyed by spec path. */
const paged = <T>(data: T[]) => ({
  data,
  meta: {
    pagination: {
      total: data.length,
      count: data.length,
      per_page: 50,
      current_page: 1,
      total_pages: 1,
    },
  },
});

const resource = <T extends object>(type: string, id: string, attributes: T) => ({
  type,
  id,
  attributes,
});

export const fixtures: Record<string, unknown> = {
  '/v1/about': {
    data: {
      version: '6.7.15',
      api_version: '6.7.15',
      php_version: '8.5.0',
      os: 'Linux',
      driver: 'pgsql',
    },
  },
  '/v1/about/user': {
    data: resource('users', '1', { email: 'owner@example.com', role: 'owner', blocked: false }),
  },
  '/v1/accounts': paged([
    resource('accounts', '1', {
      name: 'Everyday Checking',
      type: 'asset',
      current_balance: '2450.75',
      currency_code: 'EUR',
      currency_decimal_places: 2,
      active: true,
    }),
    resource('accounts', '2', {
      name: 'Savings',
      type: 'asset',
      current_balance: '12000.00',
      currency_code: 'EUR',
      currency_decimal_places: 2,
      active: true,
    }),
  ]),
  '/v1/budgets': paged([resource('budgets', '1', { name: 'Groceries', active: true })]),
  '/v1/transactions': paged([
    resource('transactions', '10', {
      group_title: null,
      transactions: [
        {
          transaction_journal_id: '10',
          type: 'withdrawal',
          date: '2026-01-14T09:30:00+00:00',
          amount: '42.10',
          description: 'Weekly shop',
          source_name: 'Everyday Checking',
          destination_name: 'Corner Market',
          currency_code: 'EUR',
          currency_decimal_places: 2,
        },
      ],
    }),
  ]),
};
