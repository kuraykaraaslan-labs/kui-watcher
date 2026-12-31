import { MigrationInterface, QueryRunner } from "typeorm";

export class TightenAccess1798786800000 implements MigrationInterface {
    name = 'TightenAccess1798786800000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" ADD "ssoRoles" character varying array`);
        await queryRunner.query(`ALTER TABLE "user" ADD "ssoSeenAt" TIMESTAMP WITH TIME ZONE`);
        // Keys go on working for whoever signed in a short time ago.
        await queryRunner.query(`UPDATE "user" u SET "ssoRoles" = s."ssoRoles", "ssoSeenAt" = s."createdAt" FROM (SELECT DISTINCT ON ("userId") "userId", "ssoRoles", "createdAt" FROM "user_session" WHERE "ssoRoles" IS NOT NULL ORDER BY "userId", "createdAt" DESC) s WHERE s."userId" = u."userId"`);
        // Names that were made from an address with a query, which may hold a key.
        await queryRunner.query(`UPDATE "status_item" SET "label" = split_part("label", '?', 1) WHERE "label" ~ '^[^ ?]+\\.[^ ?]+\\?[^ ]+$'`);
        await queryRunner.query(`UPDATE "incident_watch" SET "siteName" = split_part("siteName", '?', 1) WHERE "siteName" ~ '^[^ ?]+\\.[^ ?]+\\?[^ ]+$'`);
        await queryRunner.query(`UPDATE "site" SET "name" = split_part("name", '?', 1) || ' ' || left("siteId"::text, 4) WHERE "name" ~ '^[^ ?]+\\.[^ ?]+\\?[^ ]+$'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "ssoSeenAt"`);
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "ssoRoles"`);
    }

}
