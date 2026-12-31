import { MigrationInterface, QueryRunner } from "typeorm";

export class AddAgreedStates1798772400000 implements MigrationInterface {
    name = 'AddAgreedStates1798772400000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "cloud_account" ("cloudAccountId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "provider" character varying NOT NULL, "token" character varying NOT NULL, "askedAt" TIMESTAMP WITH TIME ZONE, "seenAt" TIMESTAMP WITH TIME ZONE, "problem" character varying, "found" character varying array NOT NULL DEFAULT '{}', "machines" integer NOT NULL DEFAULT '0', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_373405420bfbf63d9859022746a" UNIQUE ("name"), CONSTRAINT "PK_bd8accdaf72cfd02297cc74a79d" PRIMARY KEY ("cloudAccountId"))`);
        await queryRunner.query(`CREATE TABLE "agreed_state" ("agreedStateId" uuid NOT NULL DEFAULT gen_random_uuid(), "hostId" uuid NOT NULL, "topic" character varying NOT NULL, "lines" jsonb NOT NULL, "agreedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "agreedBy" character varying, "note" character varying NOT NULL DEFAULT '', CONSTRAINT "PK_0a209eab878c4fd3f4f87c8960d" PRIMARY KEY ("agreedStateId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_57fe0149d612c6770dd7712375" ON "agreed_state" ("hostId", "topic", "agreedAt") `);
        await queryRunner.query(`CREATE TABLE "host_state" ("hostId" uuid NOT NULL, "topic" character varying NOT NULL, "hash" character varying NOT NULL DEFAULT '', "lines" jsonb NOT NULL DEFAULT '{}', "seenAt" TIMESTAMP WITH TIME ZONE, "changedAt" TIMESTAMP WITH TIME ZONE, "told" character varying array NOT NULL DEFAULT '{}', "scan" jsonb, CONSTRAINT "PK_2236d2acdf8ab170e145e9d100b" PRIMARY KEY ("hostId", "topic"))`);
        await queryRunner.query(`ALTER TABLE "agreed_state" ADD CONSTRAINT "FK_257f5163e2892e47c7609faeda9" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "host_state" ADD CONSTRAINT "FK_afd229e5cf5566250bd20526a00" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "host_state" DROP CONSTRAINT "FK_afd229e5cf5566250bd20526a00"`);
        await queryRunner.query(`ALTER TABLE "agreed_state" DROP CONSTRAINT "FK_257f5163e2892e47c7609faeda9"`);
        await queryRunner.query(`DROP TABLE "host_state"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_57fe0149d612c6770dd7712375"`);
        await queryRunner.query(`DROP TABLE "agreed_state"`);
        await queryRunner.query(`DROP TABLE "cloud_account"`);
    }

}
