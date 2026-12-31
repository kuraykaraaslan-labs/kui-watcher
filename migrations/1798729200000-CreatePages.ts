import { MigrationInterface, QueryRunner } from "typeorm";

export class CreatePages1798729200000 implements MigrationInterface {
    name = 'CreatePages1798729200000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "page_snapshot" ("snapshotId" uuid NOT NULL, "watchId" uuid NOT NULL, "takenAt" TIMESTAMP WITH TIME ZONE NOT NULL, "text" bytea NOT NULL, CONSTRAINT "PK_da4d6aeb41a79b092aad48d095f" PRIMARY KEY ("snapshotId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_599d4680bebe45730bbc4a91c6" ON "page_snapshot" ("watchId", "takenAt") `);
        await queryRunner.query(`CREATE TABLE "page_change" ("changeId" uuid NOT NULL, "watchId" uuid NOT NULL, "foundAt" TIMESTAMP WITH TIME ZONE NOT NULL, "beforeId" uuid, "afterId" uuid, "addedWords" integer NOT NULL, "removedWords" integer NOT NULL, "addedText" character varying NOT NULL, "removedText" character varying NOT NULL, "isRead" boolean NOT NULL DEFAULT false, "isKept" boolean NOT NULL DEFAULT false, "toldAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_eb11c8f33a5b259355677d151b8" PRIMARY KEY ("changeId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_4fe27183126d0378c7554a9d28" ON "page_change" ("foundAt") `);
        await queryRunner.query(`CREATE INDEX "IDX_a0bd0a76d358159dbaa31835f1" ON "page_change" ("beforeId") `);
        await queryRunner.query(`CREATE INDEX "IDX_16cdce7e1cc59c2eb3cb7d950f" ON "page_change" ("afterId") `);
        await queryRunner.query(`CREATE INDEX "IDX_aa5aaf045a3cd1ef7716da4778" ON "page_change" ("watchId", "foundAt") `);
        await queryRunner.query(`ALTER TABLE "watch" ADD "page" jsonb`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "pageMemory" jsonb`);
        await queryRunner.query(`ALTER TABLE "page_snapshot" ADD CONSTRAINT "FK_4735cc2b45739073a13ca249dd5" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "page_change" ADD CONSTRAINT "FK_9ccfc6677338126d4851ff72867" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "page_change" ADD CONSTRAINT "FK_a0bd0a76d358159dbaa31835f19" FOREIGN KEY ("beforeId") REFERENCES "page_snapshot"("snapshotId") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "page_change" ADD CONSTRAINT "FK_16cdce7e1cc59c2eb3cb7d950f2" FOREIGN KEY ("afterId") REFERENCES "page_snapshot"("snapshotId") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "page_change" DROP CONSTRAINT "FK_16cdce7e1cc59c2eb3cb7d950f2"`);
        await queryRunner.query(`ALTER TABLE "page_change" DROP CONSTRAINT "FK_a0bd0a76d358159dbaa31835f19"`);
        await queryRunner.query(`ALTER TABLE "page_change" DROP CONSTRAINT "FK_9ccfc6677338126d4851ff72867"`);
        await queryRunner.query(`ALTER TABLE "page_snapshot" DROP CONSTRAINT "FK_4735cc2b45739073a13ca249dd5"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "pageMemory"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "page"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_aa5aaf045a3cd1ef7716da4778"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_16cdce7e1cc59c2eb3cb7d950f"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a0bd0a76d358159dbaa31835f1"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4fe27183126d0378c7554a9d28"`);
        await queryRunner.query(`DROP TABLE "page_change"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_599d4680bebe45730bbc4a91c6"`);
        await queryRunner.query(`DROP TABLE "page_snapshot"`);
    }

}
