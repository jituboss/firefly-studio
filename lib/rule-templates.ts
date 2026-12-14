/** E11-07 — common recipes. Each opens in the builder, to be edited before saving. */
export const RULE_TEMPLATES = [
  {
    id: 'categorise-payee',
    label: 'Categorise by payee',
    title: 'Categorise the supermarket',
    triggers: [{ type: 'description_contains', value: 'Supermarket' }],
    actions: [{ type: 'set_category', value: 'Groceries' }],
  },
  {
    id: 'tag-subscription',
    label: 'Tag a subscription',
    title: 'Tag streaming payments',
    triggers: [{ type: 'description_contains', value: 'Netflix' }],
    actions: [{ type: 'add_tag', value: 'subscription' }],
  },
  {
    id: 'flag-large',
    label: 'Flag large expenses',
    title: 'Flag large expenses',
    triggers: [
      { type: 'transaction_type', value: 'withdrawal' },
      { type: 'amount_more', value: '500' },
    ],
    actions: [{ type: 'add_tag', value: 'large-expense' }],
  },
] as const;
