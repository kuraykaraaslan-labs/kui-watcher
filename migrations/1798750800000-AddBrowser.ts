import { MigrationInterface, QueryRunner } from "typeorm";

export class AddBrowser1798750800000 implements MigrationInterface {
    name = 'AddBrowser1798750800000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "page_snapshot" ADD "shot" bytea`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "page_snapshot" DROP COLUMN "shot"`);
    }

}
