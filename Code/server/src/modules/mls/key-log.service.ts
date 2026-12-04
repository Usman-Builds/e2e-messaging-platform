import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const PAGE = 1000;
/** any constant: serialises appends so that indexes have no gaps */
const LOCK = 781_223;

const hash = (prefix: number, ...parts: Buffer[]) =>
  createHash('sha256')
    .update(Buffer.concat([Buffer.from([prefix]), ...parts]))
    .digest();

export const leafHash = (e: { index: number; userId: number; key: string }) =>
  hash(0, Buffer.from(`privy:key-log:v1|${e.index}|${e.userId}|${e.key}`));

/** The root of an RFC 6962 Merkle tree over the leaves. */
export function treeRoot(leaves: Buffer[]) {
  if (!leaves.length) return createHash('sha256').digest();
  const stack: { level: number; hash: Buffer }[] = [];
  for (const leaf of leaves) {
    let node = { level: 0, hash: leaf };
    while (stack.length && stack[stack.length - 1].level === node.level) {
      node = {
        level: node.level + 1,
        hash: hash(1, stack.pop()!.hash, node.hash),
      };
    }
    stack.push(node);
  }
  return stack.reduceRight(
    (root, node) => (root ? hash(1, node.hash, root) : node.hash),
    undefined as Buffer | undefined,
  )!;
}

/**
 * The public, append-only record of account keys. Clients download all of it and
 * refuse keys that are not in it, so the server cannot quietly show one person
 * a key that the owner never sees.
 */
@Injectable()
export class KeyLogService {
  private cached?: { size: number; root: string };

  constructor(private readonly prisma: PrismaService) {}

  async append(tx: Prisma.TransactionClient, userId: number, key: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK})`;
    const index = await tx.keyLogEntry.count();
    await tx.keyLogEntry.create({ data: { index, userId, key } });
  }

  private async head() {
    const size = await this.prisma.keyLogEntry.count();
    if (this.cached?.size !== size) {
      const rows = await this.prisma.keyLogEntry.findMany({
        where: { index: { lt: size } },
        orderBy: { index: 'asc' },
      });
      this.cached = {
        size,
        root: treeRoot(rows.map(leafHash)).toString('base64'),
      };
    }
    return this.cached;
  }

  async read(from: number) {
    const head = await this.head();
    const entries = await this.prisma.keyLogEntry.findMany({
      where: { index: { gte: Math.max(0, from), lt: head.size } },
      orderBy: { index: 'asc' },
      take: PAGE,
      select: { index: true, userId: true, key: true },
    });
    return { ...head, entries };
  }
}
