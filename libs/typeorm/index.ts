import 'server-only';
import 'reflect-metadata';
import { DataSource, type EntityTarget, type ObjectLiteral, type Repository } from 'typeorm';
import { serverEnv } from '@/libs/env.server';
import { storable } from '@/libs/storable';
import { ApiKey } from '@/modules/api_key/entities/ApiKey';
import { AuditLog } from '@/modules/audit_log/entities/AuditLog';
import { Channel } from '@/modules/channel/entities/Channel';
import { Delivery } from '@/modules/channel/entities/Delivery';
import { Check } from '@/modules/check/entities/Check';
import { CheckDay } from '@/modules/history/entities/CheckDay';
import { CheckHour } from '@/modules/history/entities/CheckHour';
import { WatchSpan } from '@/modules/history/entities/WatchSpan';
import { Contract } from '@/modules/contract/entities/Contract';
import { Deployed } from '@/modules/deployer/entities/Deployed';
import { Deployer } from '@/modules/deployer/entities/Deployer';
import { CloudAccount } from '@/modules/cloud/entities/CloudAccount';
import { Event } from '@/modules/event/entities/Event';
import { AgreedState } from '@/modules/host/entities/AgreedState';
import { Host } from '@/modules/host/entities/Host';
import { HostReport } from '@/modules/host/entities/HostReport';
import { HostState } from '@/modules/host/entities/HostState';
import { HostSummary } from '@/modules/host/entities/HostSummary';
import { Incident } from '@/modules/incident/entities/Incident';
import { IncidentWatch } from '@/modules/incident/entities/IncidentWatch';
import { Maintenance } from '@/modules/maintenance/entities/Maintenance';
import { PageChange } from '@/modules/page/entities/PageChange';
import { Picture } from '@/modules/picture/entities/Picture';
import { PageSnapshot } from '@/modules/page/entities/PageSnapshot';
import { Place } from '@/modules/place/entities/Place';
import { PlaceCheck } from '@/modules/place/entities/PlaceCheck';
import { ProcessHeartbeat } from '@/modules/process/entities/ProcessHeartbeat';
import { Site } from '@/modules/site/entities/Site';
import { WatchValue } from '@/modules/source/entities/WatchValue';
import { SsoAttempt } from '@/modules/sso/entities/SsoAttempt';
import { SsoRole } from '@/modules/sso/entities/SsoRole';
import { StatusItem } from '@/modules/status_page/entities/StatusItem';
import { StatusPage } from '@/modules/status_page/entities/StatusPage';
import { User } from '@/modules/user/entities/User';
import { UserSession } from '@/modules/user_session/entities/UserSession';
import { Watch } from '@/modules/watch/entities/Watch';

const ENTITIES = [User, UserSession, SsoRole, SsoAttempt, AuditLog, ProcessHeartbeat, Site, Watch, Check, Incident, IncidentWatch, Channel, Delivery, Maintenance, PageSnapshot, Place, PlaceCheck, PageChange, WatchValue, WatchSpan, CheckHour, CheckDay, StatusPage, StatusItem, ApiKey, Deployer, Host, HostReport, HostSummary, HostState, AgreedState, CloudAccount, Event, Deployed, Contract, Picture];

export function createSystemDataSource(migrations: string[] = []): DataSource {
  // With equal names TypeORM fails only on some writes, with a misleading message. Better to stop at the first query.
  if (new Set(ENTITIES.map(({ name }) => name)).size !== ENTITIES.length) {
    throw new Error('The build has shortened the names of the entity classes; server minification must stay off');
  }
  const source = new DataSource({
    type: 'postgres',
    url: serverEnv().DATABASE_URL,
    entities: ENTITIES,
    migrations,
    // gen_random_uuid() is built into PostgreSQL, so no extension is needed.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    synchronize: false,
    logging: ['error'],
    extra: { max: 5, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 10_000 },
  });
  // JSON columns refuse NUL and half characters, and text of others is cut in many places. One such letter must not undo a whole transaction.
  const prepare = source.driver.preparePersistentValue.bind(source.driver);
  source.driver.preparePersistentValue = (value, column) => prepare(column.type === 'jsonb' ? storable<unknown>(value) : value, column);
  return source;
}

let ready: Promise<DataSource> | undefined;

/** The one DataSource of the process, connected on first use. A failed connection is retried on the next call. */
export function systemDataSource(): Promise<DataSource> {
  ready ??= createSystemDataSource()
    .initialize()
    .catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
  return ready;
}

export async function systemRepository<T extends ObjectLiteral>(entity: EntityTarget<T>): Promise<Repository<T>> {
  return (await systemDataSource()).getRepository(entity);
}
