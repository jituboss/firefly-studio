import type { Meta, StoryObj } from '@storybook/react-vite';
import { Amount } from '@/components/ui/amount';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { ProgressBar } from '@/components/ui/progress-bar';

const meta: Meta = { title: 'Primitives' };
export default meta;

export const Buttons: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Button>Default</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="ghost">Ghost</Button>
      <Button size="sm">Small</Button>
      <Button disabled>Disabled</Button>
    </div>
  ),
};

export const Badges: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Badge variant="income">Income</Badge>
      <Badge variant="expense">Expense</Badge>
      <Badge variant="warning">Warning</Badge>
      <Badge variant="secondary">Secondary</Badge>
    </div>
  ),
};

export const Money: StoryObj = {
  render: () => (
    <div className="flex flex-col items-start gap-1">
      <Amount value="1234.5" currency="EUR" />
      <Amount value="-99" currency="EUR" />
      <Amount value="0" currency="EUR" />
      <Amount value="4692202.5" currency="BDT" size="xl" tone="neutral" />
    </div>
  ),
};

export const FormAndProgress: StoryObj = {
  render: () => (
    <Card className="max-w-sm">
      <CardContent className="space-y-3 p-5">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" placeholder="Holiday fund" />
        </div>
        <ProgressBar value={60} label="Saved" />
        <ProgressBar value={100} over label="Over budget" />
      </CardContent>
    </Card>
  ),
};
