import { MigrationInterface, QueryRunner } from "typeorm";

export class AddFacts1798754400000 implements MigrationInterface {
    name = 'AddFacts1798754400000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "watch" ADD "fact" jsonb`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "factMemory" jsonb`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "beatHash" character varying`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "beatSecret" character varying`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "endsAt" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "warnedDays" integer`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_af086866e2bbf5bde2deb05168" ON "watch" ("beatHash") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_af086866e2bbf5bde2deb05168"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "warnedDays"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "endsAt"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "beatSecret"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "beatHash"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "factMemory"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "fact"`);
    }

}
