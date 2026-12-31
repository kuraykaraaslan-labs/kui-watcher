import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSlowdown1798736400000 implements MigrationInterface {
    name = 'AddSlowdown1798736400000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "channel" ADD "isSlowed" boolean NOT NULL DEFAULT true`);
        await queryRunner.query(`ALTER TABLE "delivery" ADD "wasHeld" boolean NOT NULL DEFAULT false`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "delivery" DROP COLUMN "wasHeld"`);
        await queryRunner.query(`ALTER TABLE "channel" DROP COLUMN "isSlowed"`);
    }

}
