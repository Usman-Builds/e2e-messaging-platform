import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Conversation, Participant, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';

export type Membership = Participant & { conversation: Conversation };

@Injectable()
export class MembershipService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** Non-members get 404 so that chat ids cannot be probed. */
  async require(userId: number, conversationId: number): Promise<Membership> {
    const row = await this.prisma.participant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      include: { conversation: true },
    });
    if (!row) throw new NotFoundException('Chat not found');
    return row;
  }

  async requireGroup(userId: number, groupId: number, roles?: Role[]) {
    const membership = await this.require(userId, groupId);
    if (membership.conversation.type !== 'GROUP') {
      throw new NotFoundException('Group not found');
    }
    if (roles && !roles.includes(membership.role)) {
      throw new ForbiddenException('You do not have permission to do that');
    }
    return membership;
  }

  async memberIds(conversationId: number) {
    const rows = await this.prisma.participant.findMany({
      where: { conversationId },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /** One-to-one chats accept new content only between unblocked contacts. */
  async assertCanPost(membership: Membership) {
    if (membership.conversation.type !== 'DIRECT') return;
    const other = (await this.memberIds(membership.conversationId)).find(
      (id) => id !== membership.userId,
    );
    if (
      other === undefined ||
      !(await this.access.areContacts(membership.userId, other))
    ) {
      throw new ForbiddenException('You can only message your contacts');
    }
  }
}
