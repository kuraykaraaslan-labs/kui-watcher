import { MigrationInterface, QueryRunner } from "typeorm";

export class AddControlRoom1798779600000 implements MigrationInterface {
    name = 'AddControlRoom1798779600000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "contract" ("contractId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "provider" character varying NOT NULL DEFAULT '', "price" numeric(12,2), "currency" character varying NOT NULL, "everyMonths" integer, "endsAt" date, "isRenewed" boolean NOT NULL DEFAULT true, "remindDays" integer NOT NULL, "remindedFor" date, "note" character varying NOT NULL DEFAULT '', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_973644690f8ec06af4eebfd3a83" UNIQUE ("name"), CONSTRAINT "PK_6b91fc9f9dfe3ad77af696e14c0" PRIMARY KEY ("contractId"))`);
        await queryRunner.query(`CREATE TABLE "deployment" ("deploymentId" uuid NOT NULL DEFAULT gen_random_uuid(), "deployerId" uuid NOT NULL, "project" character varying NOT NULL, "number" integer NOT NULL, "status" character varying NOT NULL, "commit" character varying, "message" character varying, "startedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "finishedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_afc06ec5c25bcaf8dd7c29a21f3" UNIQUE ("deployerId", "project", "number"), CONSTRAINT "PK_7c48a752c638c2eba9887cd1d8d" PRIMARY KEY ("deploymentId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_686359b47ecd71435ef14be00c" ON "deployment" ("startedAt") `);
        await queryRunner.query(`ALTER TABLE "host" ADD "steps" character varying NOT NULL DEFAULT ''`);
        await queryRunner.query(`ALTER TABLE "host" ADD "notes" character varying NOT NULL DEFAULT ''`);
        await queryRunner.query(`ALTER TABLE "site" ADD "hostId" uuid`);
        await queryRunner.query(`ALTER TABLE "site" ADD "steps" character varying NOT NULL DEFAULT ''`);
        await queryRunner.query(`ALTER TABLE "site" ADD "notes" character varying NOT NULL DEFAULT ''`);
        await queryRunner.query(`CREATE INDEX "IDX_3e2966da813e3a4da7e0ef64f7" ON "site" ("hostId") `);
        await queryRunner.query(`ALTER TABLE "site" ADD CONSTRAINT "FK_3e2966da813e3a4da7e0ef64f71" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "deployment" ADD CONSTRAINT "FK_70db898ea0ed1020be837f53994" FOREIGN KEY ("deployerId") REFERENCES "deployer"("deployerId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "deployment" DROP CONSTRAINT "FK_70db898ea0ed1020be837f53994"`);
        await queryRunner.query(`ALTER TABLE "site" DROP CONSTRAINT "FK_3e2966da813e3a4da7e0ef64f71"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3e2966da813e3a4da7e0ef64f7"`);
        await queryRunner.query(`ALTER TABLE "site" DROP COLUMN "notes"`);
        await queryRunner.query(`ALTER TABLE "site" DROP COLUMN "steps"`);
        await queryRunner.query(`ALTER TABLE "site" DROP COLUMN "hostId"`);
        await queryRunner.query(`ALTER TABLE "host" DROP COLUMN "notes"`);
        await queryRunner.query(`ALTER TABLE "host" DROP COLUMN "steps"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_686359b47ecd71435ef14be00c"`);
        await queryRunner.query(`DROP TABLE "deployment"`);
        await queryRunner.query(`DROP TABLE "contract"`);
    }

}
