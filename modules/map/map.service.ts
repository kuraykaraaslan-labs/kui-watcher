import 'server-only';
import { systemDataSource } from '@/libs/typeorm';
import { Deployer } from '@/modules/deployer/entities/Deployer';
import { Host } from '@/modules/host/entities/Host';
import { Site } from '@/modules/site/entities/Site';
import { Watch } from '@/modules/watch/entities/Watch';
import { buildMap } from './map.build';
import type { MapView } from './map.types';

export default class MapService {
  static async get(): Promise<MapView> {
    const manager = (await systemDataSource()).manager;
    const answers = (await manager.find(Deployer)).flatMap(({ answer }) => answer ?? []);
    return buildMap(await manager.find(Host), await manager.find(Site), await manager.find(Watch, { order: { createdAt: 'ASC' } }), answers);
  }
}
