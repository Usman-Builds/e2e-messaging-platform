-- CreateTable
CREATE TABLE "KeyLogEntry" (
    "index" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KeyLogEntry_pkey" PRIMARY KEY ("index")
);

-- Accounts that published a key before the log existed
INSERT INTO "KeyLogEntry" ("index", "userId", "key")
SELECT (row_number() OVER (ORDER BY "id")) - 1, "id", "identityKey"
FROM "User"
WHERE "identityKey" IS NOT NULL;
