import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';

/** Holds the socket server so any feature service can push events. */
@Injectable()
export class RealtimeService {
  private server?: Server;
  private connections = new Map<number, number>();

  attach(server: Server) {
    this.server = server;
  }

  static userRoom(userId: number) {
    return `user:${userId}`;
  }

  static sessionRoom(sessionId: string) {
    return `session:${sessionId}`;
  }

  emitToUser(userId: number, event: string, payload: unknown) {
    this.server?.to(RealtimeService.userRoom(userId)).emit(event, payload);
  }

  emitToUsers(userIds: number[], event: string, payload: unknown) {
    for (const id of new Set(userIds)) this.emitToUser(id, event, payload);
  }

  disconnectSession(sessionId: string) {
    this.server
      ?.in(RealtimeService.sessionRoom(sessionId))
      .disconnectSockets(true);
  }

  disconnectUser(userId: number) {
    this.server?.in(RealtimeService.userRoom(userId)).disconnectSockets(true);
  }

  /** Returns true when this is the user's first live connection. */
  connected(userId: number) {
    const count = (this.connections.get(userId) ?? 0) + 1;
    this.connections.set(userId, count);
    return count === 1;
  }

  /** Returns true when the user's last connection closed. */
  disconnected(userId: number) {
    const count = (this.connections.get(userId) ?? 1) - 1;
    if (count > 0) {
      this.connections.set(userId, count);
      return false;
    }
    this.connections.delete(userId);
    return true;
  }

  isOnline(userId: number) {
    return this.connections.has(userId);
  }
}
