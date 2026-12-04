-- AlterTable
ALTER TABLE "Call" ADD COLUMN     "group" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "calleeId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "CallMember" (
    "callId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "joinedAt" TIMESTAMP(3),
    "leftAt" TIMESTAMP(3),
    "declined" BOOLEAN NOT NULL DEFAULT false,
    "deviceId" TEXT,
    "joinKey" TEXT,
    "sfuSession" TEXT,
    "published" JSONB NOT NULL DEFAULT '[]',
    "pulled" JSONB NOT NULL DEFAULT '[]',
    "ready" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CallMember_pkey" PRIMARY KEY ("callId","userId")
);

-- CreateIndex
CREATE INDEX "CallMember_userId_idx" ON "CallMember"("userId");

-- CreateIndex
CREATE INDEX "Call_conversationId_status_idx" ON "Call"("conversationId", "status");

-- AddForeignKey
ALTER TABLE "CallMember" ADD CONSTRAINT "CallMember_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallMember" ADD CONSTRAINT "CallMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
