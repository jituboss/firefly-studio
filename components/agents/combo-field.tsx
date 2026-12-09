'use client';

import * as React from 'react';
import { Combobox } from '@/components/ui/combobox';

/**
 * A text field that suggests names from Firefly as you type, inside a plain (uncontrolled) form:
 * the picker is controlled, and a hidden input carries its value into the form data. Free text
 * stays allowed; the server checks the name exists.
 */
export function ComboField({
  name,
  id,
  endpoint,
  types,
  defaultValue = '',
  placeholder,
  label,
}: {
  name: string;
  id: string;
  endpoint: 'accounts' | 'categories';
  /** Firefly's account types for `accounts`, e.g. `Revenue account`. */
  types?: string;
  defaultValue?: string;
  placeholder?: string;
  label: string;
}) {
  const [value, setValue] = React.useState(defaultValue);
  const extraQuery = React.useMemo(() => (types ? { types } : undefined), [types]);
  return (
    <>
      <input type="hidden" name={name} value={value} />
      <Combobox
        id={id}
        endpoint={endpoint}
        value={value}
        onChange={(next) => setValue(next)}
        placeholder={placeholder}
        extraQuery={extraQuery}
        label={label}
      />
    </>
  );
}
