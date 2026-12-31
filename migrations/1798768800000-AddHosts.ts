import { MigrationInterface, QueryRunner } from "typeorm";

export class AddHosts1798768800000 implements MigrationInterface {
    name = 'AddHosts1798768800000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "host" ("hostId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "tokenHash" character varying NOT NULL, "seenAt" TIMESTAMP WITH TIME ZONE, "agent" character varying, "address" character varying, "upSince" TIMESTAMP WITH TIME ZONE, "about" jsonb, "latest" jsonb, "topics" character varying array NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_d93daa8d96a567c9904ba530251" UNIQUE ("name"), CONSTRAINT "PK_5f0284bc45402e82f21211cbbbe" PRIMARY KEY ("hostId"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ea12deaf135563a11a7241ff47" ON "host" ("tokenHash") `);
        await queryRunner.query(`CREATE TABLE "host_report" ("hostId" uuid NOT NULL, "at" TIMESTAMP WITH TIME ZONE NOT NULL, "values" jsonb NOT NULL, CONSTRAINT "PK_d7d0b8b075394fe2da7f5c092c2" PRIMARY KEY ("hostId", "at"))`);
        await queryRunner.query(`CREATE INDEX "IDX_91015e215445331376e5d571e0" ON "host_report" ("at") `);
        await queryRunner.query(`CREATE TABLE "host_summary" ("hostId" uuid NOT NULL, "unit" character varying NOT NULL, "startsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "values" jsonb NOT NULL, CONSTRAINT "PK_f5f8ca860e3ab5e81c5e4cab5e9" PRIMARY KEY ("hostId", "unit", "startsAt"))`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "health" jsonb`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "hostId" uuid`);
        await queryRunner.query(`CREATE INDEX "IDX_d86ba5b0c2b101214efb3dff4e" ON "watch" ("hostId") `);
        await queryRunner.query(`ALTER TABLE "watch" ADD CONSTRAINT "FK_d86ba5b0c2b101214efb3dff4e9" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "host_report" ADD CONSTRAINT "FK_6bd19010c3350ff43c309c2540d" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "host_summary" ADD CONSTRAINT "FK_771c40f8fcf158cc60615ccfd3f" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "host_summary" DROP CONSTRAINT "FK_771c40f8fcf158cc60615ccfd3f"`);
        await queryRunner.query(`ALTER TABLE "host_report" DROP CONSTRAINT "FK_6bd19010c3350ff43c309c2540d"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP CONSTRAINT "FK_d86ba5b0c2b101214efb3dff4e9"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d86ba5b0c2b101214efb3dff4e"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "hostId"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "health"`);
        await queryRunner.query(`DROP TABLE "host_summary"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_91015e215445331376e5d571e0"`);
        await queryRunner.query(`DROP TABLE "host_report"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ea12deaf135563a11a7241ff47"`);
        await queryRunner.query(`DROP TABLE "host"`);
    }

}
