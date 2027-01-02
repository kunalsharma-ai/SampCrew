import { Injectable, RequestMethod, type PipeTransform, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ModuleRef } from '@nestjs/core';
import { REALM_KEY } from '../../platform/authz/decorators';
import { requestContext } from '../../platform/context/request-context';
import { Errors } from '../../platform/http/errors';
import { PlatformAccessSyncController } from '../access-sync/access-sync.controller';
import { PlatformConfigurationController } from '../access-sync/feature-flow.controller';
import { PlatformBillingController } from '../billing/platform-billing.controller';
import { PlatformCareerController } from '../career-enquiry/career.controller';
import { ConsoleController } from '../console/console.controller';
import { ConsoleEmailStudioController } from '../email-studio/email-studio.controller';
import { PlatformHelpController } from '../help/help.controller';
import { PlatformIntegrationCatalogueController } from '../integration-hub/hub.controller';
import { PlatformController, PlatformIntegrationsController } from '../platform-admin/platform.controller';
import { PlatformSamConnectController } from '../sam-connect/sam-connect.controller';
import { ConsoleWebsiteController } from '../website/website.controller';

const CONTROLLERS: Type<unknown>[] = [
  ConsoleController, PlatformController, PlatformIntegrationsController, PlatformBillingController, PlatformHelpController, ConsoleWebsiteController, PlatformAccessSyncController,
  PlatformConfigurationController, PlatformCareerController, PlatformIntegrationCatalogueController, PlatformSamConnectController, ConsoleEmailStudioController,
];
type Values = Record<string, unknown>;
type Arg = { index: number; data?: string; pipes: (PipeTransform | Type<PipeTransform>)[] };
interface Route { controller: Type<unknown>; handler: string; args: [type: number, arg: Arg][]; capability?: string }

function routesOf(controller: Type<unknown>): [string, Route][] {
  const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto).flatMap((handler): [string, Route][] => {
    const fn = handler === 'constructor' ? null : proto[handler];
    const method = typeof fn === 'function' ? (Reflect.getMetadata(METHOD_METADATA, fn) as RequestMethod | undefined) : undefined;
    if (method === undefined) return [];
    const path = [base, Reflect.getMetadata(PATH_METADATA, fn as object) as string].map((p) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/');
    const args = Object.entries((Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, handler) ?? {}) as Record<string, Arg>).map(([k, a]): [number, Arg] => [Number(k.split(':')[0]), a]);
    const realm = Reflect.getMetadata(REALM_KEY, fn as object) as { realm: string; capability?: string } | undefined;
    return realm?.realm === 'platform' ? [[`${RequestMethod[method]} /${path.replace(/^platform\/?/, '')}`, { controller, handler, args, capability: realm.capability }]] : [];
  });
}
export const CONSOLE_ROUTES = new Map(CONTROLLERS.flatMap(routesOf));

/**
 * Runs a route of SampCrew's own Console for the Master Console: the same permission, the same check of the input and
 * the same code. So a rule changed there holds here too, and there is no second copy of any. Deletes need the password
 * of a Console admin, which the Master Console does not have, so they are not run.
 */
@Injectable()
export class ConsoleRoutes {
  constructor(private readonly modules: ModuleRef) {}

  /** `name` is the method and the path below /platform, such as "PATCH /tenants/:id/status". The answer is as the Console gets it. */
  async call<T = any>(name: string, { params = {}, query = {}, body }: { params?: Record<string, string>; query?: Values; body?: unknown } = {}): Promise<T> {
    const route = CONSOLE_ROUTES.get(name);
    // Only a command may change something: it is the one that sets this hook (master.service.ts).
    if (!name.startsWith('GET ') && !requestContext.get()?.beforeCommit) throw new Error(`${name} outside a command`);
    if (!route || name.startsWith('DELETE ')) throw new Error(`No Console route ${name}`);
    if (route.capability && !requestContext.platformActor().permissions.includes(route.capability)) throw Errors.forbidden(`This connection is not allowed to do this (${route.capability})`);
    const args: unknown[] = [];
    for (const [type, { index, data, pipes }] of route.args) {
      const source = type === RouteParamtypes.PARAM ? params : type === RouteParamtypes.QUERY ? query : type === RouteParamtypes.BODY ? body : undefined;
      let value = data ? (source as Values | undefined)?.[data] : source;
      for (const p of pipes) value = await (typeof p === 'function' ? new p() : p).transform(value, { type: 'custom' });
      args[index] = value;
    }
    const target = this.modules.get<Record<string, (...a: unknown[]) => unknown>>(route.controller as never, { strict: false });
    const answer = await target[route.handler]!(...args);
    return (answer === undefined ? null : JSON.parse(JSON.stringify(answer))) as T;
  }
}
