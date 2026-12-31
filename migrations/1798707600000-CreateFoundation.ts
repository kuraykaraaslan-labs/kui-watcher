import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateFoundation1798707600000 implements MigrationInterface {
    name = 'CreateFoundation1798707600000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "audit_log" ("auditLogId" uuid NOT NULL DEFAULT gen_random_uuid(), "userId" uuid, "action" character varying NOT NULL, "target" character varying NOT NULL, "detail" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_16e719e570e70a2e277569d4d94" PRIMARY KEY ("auditLogId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_78e013ffae12f5a1fc1dbefff9" ON "audit_log" ("createdAt") `);
        await queryRunner.query(`CREATE TABLE "process_heartbeat" ("name" character varying NOT NULL, "seenAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_ea155559f9067a4cf70acf34222" PRIMARY KEY ("name"))`);
        await queryRunner.query(`CREATE TABLE "sso_attempt" ("idHash" character varying NOT NULL, "data" jsonb NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_9c4a0aad5f45d4725bdb8cc4714" PRIMARY KEY ("idHash"))`);
        await queryRunner.query(`CREATE INDEX "IDX_1d9e90ffea764c67ddd0114f89" ON "sso_attempt" ("expiresAt") `);
        await queryRunner.query(`CREATE TABLE "sso_role" ("name" character varying NOT NULL, "isAccepted" boolean NOT NULL DEFAULT false, "lastSeenAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c42dd933da590a74460338d4d72" PRIMARY KEY ("name"))`);
        // The names that administrators usually have. Everything else has to be accepted in the panel.
        await queryRunner.query(`INSERT INTO "sso_role" ("name", "isAccepted") VALUES ('administrators', true), ('administrator', true), ('admin', true)`);
        await queryRunner.query(`CREATE TABLE "user" ("userId" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying NOT NULL, "ssoIssuer" character varying, "ssoSubject" character varying, "userRole" character varying NOT NULL DEFAULT 'USER', "userStatus" character varying NOT NULL DEFAULT 'ACTIVE', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d72ea127f30e21753c9e229891e" PRIMARY KEY ("userId"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_user_sso" ON "user" ("ssoIssuer", "ssoSubject") `);
        await queryRunner.query(`CREATE TABLE "user_session" ("userSessionId" uuid NOT NULL DEFAULT gen_random_uuid(), "userId" uuid NOT NULL, "accessToken" character varying NOT NULL, "refreshToken" character varying NOT NULL, "previousRefreshToken" character varying, "rotatedAt" TIMESTAMP WITH TIME ZONE, "ssoSessionId" character varying, "ssoRoles" character varying array, "sessionStatus" character varying NOT NULL DEFAULT 'ACTIVE', "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_2306b5f7ff3c25f02ebb0db728c" UNIQUE ("accessToken"), CONSTRAINT "UQ_3c95f5a4cbd3bc44736fa8e6a0d" UNIQUE ("refreshToken"), CONSTRAINT "PK_0dc7097693f16307546bf046613" PRIMARY KEY ("userSessionId"))`);
        await queryRunner.query(`CREATE INDEX "IDX_b5eb7aa08382591e7c2d1244fe" ON "user_session" ("userId") `);
        await queryRunner.query(`CREATE INDEX "IDX_d65a859b9b8c486e7e4c1c0483" ON "user_session" ("previousRefreshToken") `);
        await queryRunner.query(`CREATE INDEX "IDX_d7a7b0ffb681150fb9df13c1ed" ON "user_session" ("ssoSessionId") `);
        await queryRunner.query(`ALTER TABLE "user_session" ADD CONSTRAINT "FK_b5eb7aa08382591e7c2d1244fe5" FOREIGN KEY ("userId") REFERENCES "user"("userId") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user_session" DROP CONSTRAINT "FK_b5eb7aa08382591e7c2d1244fe5"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d7a7b0ffb681150fb9df13c1ed"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d65a859b9b8c486e7e4c1c0483"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b5eb7aa08382591e7c2d1244fe"`);
        await queryRunner.query(`DROP TABLE "user_session"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_user_sso"`);
        await queryRunner.query(`DROP TABLE "user"`);
        await queryRunner.query(`DROP TABLE "sso_role"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_1d9e90ffea764c67ddd0114f89"`);
        await queryRunner.query(`DROP TABLE "sso_attempt"`);
        await queryRunner.query(`DROP TABLE "process_heartbeat"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_78e013ffae12f5a1fc1dbefff9"`);
        await queryRunner.query(`DROP TABLE "audit_log"`);
    }

}
