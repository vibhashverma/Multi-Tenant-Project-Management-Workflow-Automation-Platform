import { z } from 'zod';
import { prisma } from '../../lib/prisma';

/** Platform-wide configuration managed by platform administrators. */
export const platformSettingsSchema = z
  .object({
    allowRegistrations: z.boolean().default(true),
    maxOrganizationsPerUser: z.number().int().min(1).max(100).default(10),
    maintenanceBanner: z.string().max(300).default(''),
  })
  .strict();
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

const KEY = 'platform';

export async function getPlatformSettings(): Promise<PlatformSettings> {
  const row = await prisma.platformSetting.findUnique({ where: { key: KEY } });
  return platformSettingsSchema.parse(row?.value ?? {});
}

export async function updatePlatformSettings(patch: Partial<PlatformSettings>, updatedById: string) {
  const next = platformSettingsSchema.parse({ ...(await getPlatformSettings()), ...patch });
  await prisma.platformSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next, updatedById },
    update: { value: next, updatedById },
  });
  return next;
}
