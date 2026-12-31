import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSources1798743600000 implements MigrationInterface {
    name = 'AddSources1798743600000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "watch_value" ("watchId" uuid NOT NULL, "at" TIMESTAMP WITH TIME ZONE NOT NULL, "value" double precision NOT NULL, CONSTRAINT "PK_edff32b5af59c056d8c14f31c96" PRIMARY KEY ("watchId", "at"))`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "source" jsonb`);
        await queryRunner.query(`ALTER TABLE "page_change" ADD "summary" character varying`);
        await queryRunner.query(`ALTER TABLE "watch_value" ADD CONSTRAINT "FK_327f5dad1c55b611f21ea1c9e1b" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "watch_value" DROP CONSTRAINT "FK_327f5dad1c55b611f21ea1c9e1b"`);
        await queryRunner.query(`ALTER TABLE "page_change" DROP COLUMN "summary"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "source"`);
        await queryRunner.query(`DROP TABLE "watch_value"`);
    }

}
