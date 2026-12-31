import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateSitesAndWatches1798714800000 implements MigrationInterface {
    name = 'CreateSitesAndWatches1798714800000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "site" ("siteId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "tags" character varying array NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_38c8bdebdd4a5c036f524f96a03" PRIMARY KEY ("siteId"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_9669a09fcc0eb6d2794a658f64" ON "site" ("name") `);
        await queryRunner.query(`CREATE TABLE "watch" ("watchId" uuid NOT NULL DEFAULT gen_random_uuid(), "siteId" uuid NOT NULL, "name" character varying NOT NULL, "watchKind" character varying NOT NULL DEFAULT 'HTTP', "url" character varying NOT NULL, "host" character varying NOT NULL, "settings" jsonb NOT NULL, "headerNames" character varying array NOT NULL DEFAULT '{}', "headers" character varying, "sample" jsonb, "intervalSeconds" integer, "schedule" character varying, "timeZone" character varying, "isPaused" boolean NOT NULL DEFAULT false, "plannedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "nextCheckAt" TIMESTAMP WITH TIME ZONE, "leaseId" uuid, "leaseUntil" TIMESTAMP WITH TIME ZONE, "watchState" character varying NOT NULL DEFAULT 'NEW', "stateSince" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "streak" integer NOT NULL DEFAULT '0', "isMeasured" boolean NOT NULL DEFAULT true, "lastCheckAt" TIMESTAMP WITH TIME ZONE, "lastMs" integer, "lastReason" character varying, "lastDetail" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_watch_rhythm" CHECK (("intervalSeconds" IS NULL) <> ("schedule" IS NULL)), CONSTRAINT "PK_998b5b2bc73d39350e82e82d189" PRIMARY KEY ("watchId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_5d2726e6565dafb075afc39235" ON "watch" ("siteId") `);
        await queryRunner.query(`CREATE INDEX "IDX_bc66feb785971b23f6d8c29d5b" ON "watch" ("nextCheckAt") `);
        // One partition per day, written by hand: TypeORM does not know them. The worker makes and drops the days.
        await queryRunner.query(`CREATE TABLE "check" ("checkId" uuid NOT NULL, "startedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "plannedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "watchId" uuid NOT NULL, "checkResult" character varying NOT NULL, "nameMs" integer, "connectMs" integer, "tlsMs" integer, "firstByteMs" integer, "totalMs" integer, "statusCode" integer, "reason" character varying, "detail" character varying, "evidence" jsonb, CONSTRAINT "PK_be82c22e05c570abe162f7864a1" PRIMARY KEY ("checkId", "startedAt")) PARTITION BY RANGE ("startedAt")`);
        await queryRunner.query(`CREATE INDEX "IDX_032ee1c7b3ba70dec769752e62" ON "check" ("watchId", "startedAt") `);
        await queryRunner.query(`ALTER TABLE "watch" ADD CONSTRAINT "FK_5d2726e6565dafb075afc39235e" FOREIGN KEY ("siteId") REFERENCES "site"("siteId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "check" ADD CONSTRAINT "FK_b3ed07c414947ac495e6c0b5f40" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "check" DROP CONSTRAINT "FK_b3ed07c414947ac495e6c0b5f40"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP CONSTRAINT "FK_5d2726e6565dafb075afc39235e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_032ee1c7b3ba70dec769752e62"`);
        await queryRunner.query(`DROP TABLE "check"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_bc66feb785971b23f6d8c29d5b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5d2726e6565dafb075afc39235"`);
        await queryRunner.query(`DROP TABLE "watch"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9669a09fcc0eb6d2794a658f64"`);
        await queryRunner.query(`DROP TABLE "site"`);
    }

}
