import { MigrationInterface, QueryRunner } from "typeorm";

export class AddHistoryAndStatusPages1798761600000 implements MigrationInterface {
    name = 'AddHistoryAndStatusPages1798761600000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "check_day" ("watchId" uuid NOT NULL, "startsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "checks" integer NOT NULL, "failures" integer NOT NULL, "medianMs" integer, "p95Ms" integer, CONSTRAINT "PK_1bcd52bb17cffbfb154eb9d290f" PRIMARY KEY ("watchId", "startsAt"))`);
        await queryRunner.query(`CREATE TABLE "check_hour" ("watchId" uuid NOT NULL, "startsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "checks" integer NOT NULL, "failures" integer NOT NULL, "medianMs" integer, "p95Ms" integer, CONSTRAINT "PK_60b7774e6ee3d26f65eacdb8c9e" PRIMARY KEY ("watchId", "startsAt"))`);
        await queryRunner.query(`CREATE TABLE "watch_span" ("watchSpanId" uuid NOT NULL DEFAULT gen_random_uuid(), "watchId" uuid NOT NULL, "kind" character varying NOT NULL, "since" TIMESTAMP WITH TIME ZONE NOT NULL, "until" TIMESTAMP WITH TIME ZONE, "plannedUntil" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_c464ee6f0b1cf39d7b5e3e246d6" PRIMARY KEY ("watchSpanId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_afb1dfadddb513ae0c48bacdac" ON "watch_span" ("watchId", "since") `);
        await queryRunner.query(`CREATE TABLE "status_page" ("statusPageId" uuid NOT NULL DEFAULT gen_random_uuid(), "slug" character varying NOT NULL, "title" character varying NOT NULL, "isPublished" boolean NOT NULL DEFAULT false, "showsAddresses" boolean NOT NULL DEFAULT false, "showsCauses" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_2d0164b783ccbe74fb9b12ce9c0" UNIQUE ("slug"), CONSTRAINT "PK_e75252b3b30ad16c5f47207a913" PRIMARY KEY ("statusPageId"))`);
        await queryRunner.query(`CREATE TABLE "status_item" ("statusPageId" uuid NOT NULL, "watchId" uuid NOT NULL, "label" character varying NOT NULL, "position" integer NOT NULL, CONSTRAINT "PK_fe4be9dc1960f459676ed8ae7eb" PRIMARY KEY ("statusPageId", "watchId"))`);
        await queryRunner.query(`ALTER TABLE "channel" ADD "isMonthly" boolean NOT NULL DEFAULT true`);
        await queryRunner.query(`ALTER TABLE "check_day" ADD CONSTRAINT "FK_d8c7a582971496fbd4daf963daf" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "check_hour" ADD CONSTRAINT "FK_d4d68729665cc081d840a5febbc" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "watch_span" ADD CONSTRAINT "FK_b28f46e29d84debf0b4fa938211" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "status_item" ADD CONSTRAINT "FK_b0d150d437ce186d3eddb35483b" FOREIGN KEY ("statusPageId") REFERENCES "status_page"("statusPageId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "status_item" ADD CONSTRAINT "FK_54d53f3e149b2d2f59b1cee396d" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "status_item" DROP CONSTRAINT "FK_54d53f3e149b2d2f59b1cee396d"`);
        await queryRunner.query(`ALTER TABLE "status_item" DROP CONSTRAINT "FK_b0d150d437ce186d3eddb35483b"`);
        await queryRunner.query(`ALTER TABLE "watch_span" DROP CONSTRAINT "FK_b28f46e29d84debf0b4fa938211"`);
        await queryRunner.query(`ALTER TABLE "check_hour" DROP CONSTRAINT "FK_d4d68729665cc081d840a5febbc"`);
        await queryRunner.query(`ALTER TABLE "check_day" DROP CONSTRAINT "FK_d8c7a582971496fbd4daf963daf"`);
        await queryRunner.query(`ALTER TABLE "channel" DROP COLUMN "isMonthly"`);
        await queryRunner.query(`DROP TABLE "status_item"`);
        await queryRunner.query(`DROP TABLE "status_page"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_afb1dfadddb513ae0c48bacdac"`);
        await queryRunner.query(`DROP TABLE "watch_span"`);
        await queryRunner.query(`DROP TABLE "check_hour"`);
        await queryRunner.query(`DROP TABLE "check_day"`);
    }

}
