import { MigrationInterface, QueryRunner } from "typeorm";

export class AddConnections1798765200000 implements MigrationInterface {
    name = 'AddConnections1798765200000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "api_key" ("apiKeyId" uuid NOT NULL DEFAULT gen_random_uuid(), "userId" uuid NOT NULL, "name" character varying NOT NULL, "keyHash" character varying NOT NULL, "scope" character varying NOT NULL DEFAULT 'READ', "lastUsedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_73c82e6a8ac3a48701b2e77f91c" UNIQUE ("name"), CONSTRAINT "PK_bb44f960e117679a11f6b89bbcc" PRIMARY KEY ("apiKeyId"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4aacb7c1641a74534c8a96c4dc" ON "api_key" ("keyHash") `);
        await queryRunner.query(`CREATE TABLE "deployer" ("deployerId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "url" character varying NOT NULL, "token" character varying NOT NULL, "askedAt" TIMESTAMP WITH TIME ZONE, "seenAt" TIMESTAMP WITH TIME ZONE, "answer" jsonb, "problem" character varying, "hidden" character varying array NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_13318e7cfe3403789e9286facea" UNIQUE ("name"), CONSTRAINT "PK_4f506d6ae2b7c433c317aa6ee92" PRIMARY KEY ("deployerId"))`);
        await queryRunner.query(`ALTER TABLE "incident" ADD "deployment" jsonb`);
        await queryRunner.query(`ALTER TABLE "api_key" ADD CONSTRAINT "FK_277972f4944205eb29127f9bb6c" FOREIGN KEY ("userId") REFERENCES "user"("userId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "api_key" DROP CONSTRAINT "FK_277972f4944205eb29127f9bb6c"`);
        await queryRunner.query(`ALTER TABLE "incident" DROP COLUMN "deployment"`);
        await queryRunner.query(`DROP TABLE "deployer"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4aacb7c1641a74534c8a96c4dc"`);
        await queryRunner.query(`DROP TABLE "api_key"`);
    }

}
