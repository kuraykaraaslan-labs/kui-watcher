import { MigrationInterface, QueryRunner } from "typeorm";

export class AddPictures1798783200000 implements MigrationInterface {
    name = 'AddPictures1798783200000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "watch_picture" ("watchId" uuid NOT NULL, "url" character varying NOT NULL, "picture" bytea, "takenAt" TIMESTAMP WITH TIME ZONE, "triedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "dueAt" TIMESTAMP WITH TIME ZONE NOT NULL, "problem" character varying, CONSTRAINT "PK_0c2b5703b5c4c17c8789d6350d3" PRIMARY KEY ("watchId"))`);
        await queryRunner.query(`ALTER TABLE "watch_picture" ADD CONSTRAINT "FK_0c2b5703b5c4c17c8789d6350d3" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "watch_picture" DROP CONSTRAINT "FK_0c2b5703b5c4c17c8789d6350d3"`);
        await queryRunner.query(`DROP TABLE "watch_picture"`);
    }

}
