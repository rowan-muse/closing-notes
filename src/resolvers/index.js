import Resolver from '@forge/resolver';
import { kvs, WhereConditions } from '@forge/kvs';
import { randomUUID } from 'node:crypto';
import { makeHandlers } from '../handlers';

const resolver = new Resolver();
const h = makeHandlers({ kvs, WhereConditions, uuid: randomUUID });

resolver.define('list', async ({ context }) => h.list(context));
resolver.define('add', async ({ payload, context }) => h.add(payload, context));
resolver.define('close', async ({ payload, context }) => h.close(payload, context));

export const handler = resolver.getDefinitions();
