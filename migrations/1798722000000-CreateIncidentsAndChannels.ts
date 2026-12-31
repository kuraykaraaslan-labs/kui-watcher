import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateIncidentsAndChannels1798722000000 implements MigrationInterface {
    name = 'CreateIncidentsAndChannels1798722000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "channel" ("channelId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "channelKind" character varying NOT NULL, "shown" character varying NOT NULL, "target" character varying NOT NULL, "isActive" boolean NOT NULL DEFAULT true, "position" integer NOT NULL DEFAULT '1', "tags" character varying array NOT NULL DEFAULT '{}', "remindMinutes" integer, "quietFrom" character varying, "quietTo" character varying, "timeZone" character varying NOT NULL DEFAULT 'UTC', "lastSentAt" TIMESTAMP WITH TIME ZONE, "lastError" character varying, "lastErrorAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ce6adfd740251275f50001afe68" PRIMARY KEY ("channelId"))`);
        await queryRunner.query(`CREATE TABLE "incident_watch" ("incidentWatchId" uuid NOT NULL DEFAULT gen_random_uuid(), "incidentId" uuid NOT NULL, "watchId" uuid, "siteName" character varying NOT NULL, "watchName" character varying NOT NULL, "url" character varying NOT NULL, "downSince" TIMESTAMP WITH TIME ZONE NOT NULL, "upSince" TIMESTAMP WITH TIME ZONE, "reason" character varying, "detail" character varying, CONSTRAINT "PK_72ad87b027b9ccc3436e6b29479" PRIMARY KEY ("incidentWatchId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_176bed2288479273747e5ba311" ON "incident_watch" ("incidentId") `);
        await queryRunner.query(`CREATE INDEX "IDX_f4e3b75720ede98f2b98f0dbd6" ON "incident_watch" ("watchId") `);
        await queryRunner.query(`CREATE TABLE "incident" ("incidentId" uuid NOT NULL DEFAULT gen_random_uuid(), "openedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "confirmedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "closedAt" TIMESTAMP WITH TIME ZONE, "notifyAt" TIMESTAMP WITH TIME ZONE NOT NULL, "announcedAt" TIMESTAMP WITH TIME ZONE, "plannedUntil" TIMESTAMP WITH TIME ZONE, "acknowledgedAt" TIMESTAMP WITH TIME ZONE, "acknowledgedBy" character varying, "note" character varying NOT NULL DEFAULT '', CONSTRAINT "PK_35cfee23fed50bed186f2a3439e" PRIMARY KEY ("incidentId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_fbbfa6ba5e85ff6a527c1e968f" ON "incident" ("openedAt") `);
        await queryRunner.query(`CREATE TABLE "delivery" ("deliveryId" uuid NOT NULL DEFAULT gen_random_uuid(), "messageId" uuid NOT NULL, "channelId" uuid NOT NULL, "incidentId" uuid, "deliveryKind" character varying NOT NULL, "subject" character varying NOT NULL, "text" character varying NOT NULL, "data" jsonb NOT NULL, "isFallback" boolean NOT NULL DEFAULT false, "deliveryStatus" character varying NOT NULL DEFAULT 'WAITING', "attempts" integer NOT NULL DEFAULT '0', "nextAttemptAt" TIMESTAMP WITH TIME ZONE NOT NULL, "sentAt" TIMESTAMP WITH TIME ZONE, "error" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a314fbd74cf41c21e4a222ca71b" PRIMARY KEY ("deliveryId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_cdcd0daeeb8f7bfb1786eb0eb2" ON "delivery" ("messageId") `);
        await queryRunner.query(`CREATE INDEX "IDX_644c57548cc6bde67f54bea95a" ON "delivery" ("incidentId") `);
        await queryRunner.query(`CREATE INDEX "IDX_d2b78259b9cb6adecfd28c0ca2" ON "delivery" ("nextAttemptAt") `);
        await queryRunner.query(`CREATE TABLE "maintenance" ("maintenanceId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "tags" character varying array NOT NULL DEFAULT '{}', "startsAt" TIMESTAMP WITH TIME ZONE, "endsAt" TIMESTAMP WITH TIME ZONE, "schedule" character varying, "timeZone" character varying, "minutes" integer, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_maintenance_when" CHECK (("startsAt" IS NOT NULL AND "endsAt" > "startsAt") <> ("schedule" IS NOT NULL AND "minutes" > 0 AND "timeZone" IS NOT NULL)), CONSTRAINT "PK_2923739e1d5d8501a05c99b18c4" PRIMARY KEY ("maintenanceId"))`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "dependsOnId" uuid`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "channelIds" uuid array`);
        await queryRunner.query(`ALTER TABLE "watch" ADD "serverAddress" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_fe6c294f8310d8d5dfbde5e7d5" ON "watch" ("serverAddress") `);
        await queryRunner.query(`ALTER TABLE "watch" ADD CONSTRAINT "FK_5db021c4006c290845d9370e9ce" FOREIGN KEY ("dependsOnId") REFERENCES "watch"("watchId") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "incident_watch" ADD CONSTRAINT "FK_176bed2288479273747e5ba311b" FOREIGN KEY ("incidentId") REFERENCES "incident"("incidentId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "incident_watch" ADD CONSTRAINT "FK_f4e3b75720ede98f2b98f0dbd6a" FOREIGN KEY ("watchId") REFERENCES "watch"("watchId") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "delivery" ADD CONSTRAINT "FK_a85143d2e815c959277803e9f58" FOREIGN KEY ("channelId") REFERENCES "channel"("channelId") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "delivery" ADD CONSTRAINT "FK_644c57548cc6bde67f54bea95a9" FOREIGN KEY ("incidentId") REFERENCES "incident"("incidentId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "delivery" DROP CONSTRAINT "FK_644c57548cc6bde67f54bea95a9"`);
        await queryRunner.query(`ALTER TABLE "delivery" DROP CONSTRAINT "FK_a85143d2e815c959277803e9f58"`);
        await queryRunner.query(`ALTER TABLE "incident_watch" DROP CONSTRAINT "FK_f4e3b75720ede98f2b98f0dbd6a"`);
        await queryRunner.query(`ALTER TABLE "incident_watch" DROP CONSTRAINT "FK_176bed2288479273747e5ba311b"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP CONSTRAINT "FK_5db021c4006c290845d9370e9ce"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_fe6c294f8310d8d5dfbde5e7d5"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "serverAddress"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "channelIds"`);
        await queryRunner.query(`ALTER TABLE "watch" DROP COLUMN "dependsOnId"`);
        await queryRunner.query(`DROP TABLE "maintenance"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d2b78259b9cb6adecfd28c0ca2"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_644c57548cc6bde67f54bea95a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_cdcd0daeeb8f7bfb1786eb0eb2"`);
        await queryRunner.query(`DROP TABLE "delivery"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_fbbfa6ba5e85ff6a527c1e968f"`);
        await queryRunner.query(`DROP TABLE "incident"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f4e3b75720ede98f2b98f0dbd6"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_176bed2288479273747e5ba311"`);
        await queryRunner.query(`DROP TABLE "incident_watch"`);
        await queryRunner.query(`DROP TABLE "channel"`);
    }

}
