-- Status online petugas di dashboard (Issue #79)
ALTER TABLE "users" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
