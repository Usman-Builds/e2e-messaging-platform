-- AlterTable
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

-- Accounts that exist now are trusted as they are; only later ones are asked.
UPDATE "User" SET "emailVerifiedAt" = NOW();
