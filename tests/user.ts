import { systemRepository } from '@/libs/typeorm';
import { User } from '@/modules/user/entities/User';

/** An administrator, as a sign-in through the other site would make one. */
export async function createAdmin(): Promise<User> {
  const repository = await systemRepository(User);
  return repository.save(repository.create({ name: 'Owner', userRole: 'ADMIN', userStatus: 'ACTIVE' }));
}
