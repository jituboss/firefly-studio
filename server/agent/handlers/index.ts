import 'server-only';
import type { ToolInput, ToolName } from '@/lib/agent/tools';
import type { AgentContext } from '../context';
import type { HandlerOut } from '../dispatch';
import { me } from './me';
import { vocabulary } from './vocabulary';
import { record } from './record';
import { report } from './report';
import { revise, undo } from './entries';
import { list } from './list';
import { adjust } from './adjust';

export const handlers: {
  [N in ToolName]: (ctx: AgentContext, input: ToolInput<N>) => Promise<HandlerOut>;
} = { me, vocabulary, record, revise, undo, list, report, adjust };
