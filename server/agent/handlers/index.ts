import 'server-only';
import type { ToolInput, ToolName } from '@/lib/agent/tools';
import type { AgentContext } from '../context';
import type { HandlerOut } from '../dispatch';
import { me } from './me';
import { vocabulary } from './vocabulary';
import { record } from './record';
import { recordMany } from './record-many';
import { report } from './report';
import { revise, undo } from './entries';
import { list } from './list';
import { adjust } from './adjust';
import { subscriptions } from './subscriptions';
import { alerts } from './alerts';

export const handlers: {
  [N in ToolName]: (ctx: AgentContext, input: ToolInput<N>) => Promise<HandlerOut>;
} = {
  me,
  vocabulary,
  record,
  record_many: recordMany,
  revise,
  undo,
  list,
  report,
  subscriptions,
  alerts,
  adjust,
};
