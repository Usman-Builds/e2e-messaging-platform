-- Switching to MLS starts clean (docs/E2EE.md): accounts, contacts and chats stay;
-- messages, old keys and stories are removed.
DELETE FROM "Status";

-- DropForeignKey
ALTER TABLE "ConversationKey" DROP CONSTRAINT "ConversationKey_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "ConversationKey" DROP CONSTRAINT "ConversationKey_userId_fkey";

-- DropForeignKey
ALTER TABLE "HiddenMessage" DROP CONSTRAINT "HiddenMessage_messageId_fkey";

-- DropForeignKey
ALTER TABLE "HiddenMessage" DROP CONSTRAINT "HiddenMessage_userId_fkey";

-- DropForeignKey
ALTER TABLE "Media" DROP CONSTRAINT "Media_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "Message" DROP CONSTRAINT "Message_conversationId_fkey";

-- DropForeignKey
ALTER TABLE "Message" DROP CONSTRAINT "Message_replyToId_fkey";

-- DropForeignKey
ALTER TABLE "Message" DROP CONSTRAINT "Message_senderId_fkey";

-- DropForeignKey
ALTER TABLE "MessageMedia" DROP CONSTRAINT "MessageMedia_mediaId_fkey";

-- DropForeignKey
ALTER TABLE "MessageMedia" DROP CONSTRAINT "MessageMedia_messageId_fkey";

-- DropForeignKey
ALTER TABLE "MessageReceipt" DROP CONSTRAINT "MessageReceipt_messageId_fkey";

-- DropForeignKey
ALTER TABLE "MessageReceipt" DROP CONSTRAINT "MessageReceipt_userId_fkey";

-- DropForeignKey
ALTER TABLE "Reaction" DROP CONSTRAINT "Reaction_messageId_fkey";

-- DropForeignKey
ALTER TABLE "Reaction" DROP CONSTRAINT "Reaction_userId_fkey";

-- DropForeignKey
ALTER TABLE "Star" DROP CONSTRAINT "Star_messageId_fkey";

-- DropForeignKey
ALTER TABLE "Star" DROP CONSTRAINT "Star_userId_fkey";

-- AlterTable
ALTER TABLE "Conversation" DROP COLUMN "currentKeyVersion",
DROP COLUMN "needsRekey";

-- AlterTable
ALTER TABLE "Media" DROP COLUMN "conversationId";

-- AlterTable
ALTER TABLE "Participant" DROP COLUMN "lastReadAt";

-- AlterTable
ALTER TABLE "Status" ADD COLUMN     "signature" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "StatusKey" DROP COLUMN "iv",
DROP COLUMN "wrapperPublicKey";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "encryptedPrivateKey",
DROP COLUMN "privateKeyIv",
DROP COLUMN "privateKeySalt",
DROP COLUMN "publicKey",
ADD COLUMN     "storyKey" TEXT,
ADD COLUMN     "storyKeySignature" TEXT;

-- DropTable
DROP TABLE "ConversationKey";

-- DropTable
DROP TABLE "HiddenMessage";

-- DropTable
DROP TABLE "Message";

-- DropTable
DROP TABLE "MessageMedia";

-- DropTable
DROP TABLE "MessageReceipt";

-- DropTable
DROP TABLE "Reaction";

-- DropTable
DROP TABLE "Star";

-- DropEnum
DROP TYPE "MessageType";

-- CreateTable
CREATE TABLE "MediaGrant" (
    "mediaId" TEXT NOT NULL,
    "conversationId" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaGrant_pkey" PRIMARY KEY ("mediaId","conversationId")
);

-- CreateIndex
CREATE INDEX "MediaGrant_conversationId_idx" ON "MediaGrant"("conversationId");

-- CreateIndex
CREATE INDEX "MediaGrant_expiresAt_idx" ON "MediaGrant"("expiresAt");

-- AddForeignKey
ALTER TABLE "MediaGrant" ADD CONSTRAINT "MediaGrant_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaGrant" ADD CONSTRAINT "MediaGrant_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

