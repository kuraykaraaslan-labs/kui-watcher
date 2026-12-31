import { MigrationInterface, QueryRunner } from "typeorm";

export class AddEvents1798776000000 implements MigrationInterface {
    name = 'AddEvents1798776000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "event" ("eventId" uuid NOT NULL DEFAULT gen_random_uuid(), "hostId" uuid NOT NULL, "eventKey" character varying NOT NULL, "at" TIMESTAMP WITH TIME ZONE NOT NULL, "kind" character varying NOT NULL, "text" character varying NOT NULL, "isNew" boolean NOT NULL DEFAULT false, CONSTRAINT "UQ_8df78c651e9e6b85f95cdff9cbd" UNIQUE ("hostId", "eventKey"), CONSTRAINT "PK_4ee8fd974a5681971c4eb5bb585" PRIMARY KEY ("eventId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_569863f658353af4ecc774baaf" ON "event" ("at") `);
        await queryRunner.query(`ALTER TABLE "event" ADD CONSTRAINT "FK_fb103c0ac614a2d39d6b62de6fd" FOREIGN KEY ("hostId") REFERENCES "host"("hostId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "event" DROP CONSTRAINT "FK_fb103c0ac614a2d39d6b62de6fd"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_569863f658353af4ecc774baaf"`);
        await queryRunner.query(`DROP TABLE "event"`);
    }

}
