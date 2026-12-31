import { MigrationInterface, QueryRunner } from "typeorm";

export class AddPlaces1798758000000 implements MigrationInterface {
    name = 'AddPlaces1798758000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "place" ("placeId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "tokenHash" character varying NOT NULL, "seenAt" TIMESTAMP WITH TIME ZONE, "version" character varying, "canTell" boolean NOT NULL DEFAULT false, "isToldAway" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_493d5e591af774a1587d363fb80" UNIQUE ("name"), CONSTRAINT "PK_d3a15d9a574e2f73da2479d7d32" PRIMARY KEY ("placeId"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_1ba1205a3f492460e56840ea21" ON "place" ("tokenHash") `);
        await queryRunner.query(`CREATE TABLE "place_check" ("placeCheckId" uuid NOT NULL DEFAULT gen_random_uuid(), "placeId" uuid NOT NULL, "watchId" uuid NOT NULL, "askedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "takenAt" TIMESTAMP WITH TIME ZONE, "answeredAt" TIMESTAMP WITH TIME ZONE, "checkResult" character varying, "reason" character varying, "detail" character varying, "totalMs" integer, CONSTRAINT "PK_a8048203b2724f6a6441cdec297" PRIMARY KEY ("placeCheckId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a8716eb1899ce2f797d2d6ebed" ON "place_check" ("askedAt") `);
        await queryRunner.query(`CREATE INDEX "IDX_07eb8a66a4e33408346a92021e" ON "place_check" ("watchId", "placeId", "askedAt") `);
        await queryRunner.query(`ALTER TABLE "place_check" ADD CONSTRAINT "FK_0e6d7012014794484a32dd960f9" FOREIGN KEY ("placeId") REFERENCES "place"("placeId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "place_check" ADD CONSTRAINT "FK_bb371bb52f2883bd22e8e6fa0c0" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "place_check" DROP CONSTRAINT "FK_bb371bb52f2883bd22e8e6fa0c0"`);
        await queryRunner.query(`ALTER TABLE "place_check" DROP CONSTRAINT "FK_0e6d7012014794484a32dd960f9"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_07eb8a66a4e33408346a92021e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a8716eb1899ce2f797d2d6ebed"`);
        await queryRunner.query(`DROP TABLE "place_check"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_1ba1205a3f492460e56840ea21"`);
        await queryRunner.query(`DROP TABLE "place"`);
    }

}
