/** Which account key each person is expected to have. */
import { type PinStore, safetyNumber } from "../mls/identity.ts";
import type { Vault } from "./vault.ts";

export interface Pin {
  userId: number;
  key: string;
  /** compared in person, so a change must be approved before it is used */
  verified?: boolean;
  /** set after a change was accepted, until the user has seen the warning */
  previous?: string;
  /** a different key that was refused because the contact was verified */
  refused?: string;
}

export class Trust {
  private readonly vault: Vault;
  private readonly me: number;
  private readonly changed: () => void;

  constructor(vault: Vault, me: number, changed: () => void) {
    this.vault = vault;
    this.me = me;
    this.changed = changed;
  }

  get(userId: number) {
    return this.vault.get<Pin>("pin", userId);
  }

  private async save(pin: Pin) {
    await this.vault.put("pin", pin.userId, pin);
    this.changed();
  }

  readonly pins: PinStore = {
    get: async (userId) => (await this.get(userId))?.key,
    set: (userId, key) => this.save({ userId, key }),
    changed: async (userId, key) => {
      const pin = (await this.get(userId))!;
      // a new key for our own account means this device has been replaced
      if (userId === this.me) return false;
      if (pin.verified) {
        await this.save({ ...pin, refused: key });
        return false;
      }
      await this.save({ userId, key, previous: pin.key });
      return true;
    },
  };

  /** Pins a key learnt outside a conversation, with the same warnings. */
  async see(userId: number, key: string) {
    const pin = await this.get(userId);
    if (!pin) await this.pins.set(userId, key);
    else if (pin.key !== key && pin.refused !== key) {
      await this.pins.changed!(userId, key);
    }
    return (await this.get(userId))!;
  }

  async verify(userId: number, verified: boolean) {
    const pin = await this.get(userId);
    if (pin) await this.save({ ...pin, verified });
  }

  /** The user has read the warning, or approves a refused key. */
  async accept(userId: number) {
    const pin = await this.get(userId);
    if (!pin) return;
    await this.save({
      userId,
      key: pin.refused ?? pin.key,
      verified: pin.refused ? false : pin.verified,
    });
  }

  /** Unread warnings among these people. */
  async warnings(userIds: number[]) {
    const pins = await Promise.all(userIds.map((id) => this.get(id)));
    return pins.filter((p): p is Pin => !!(p?.previous || p?.refused));
  }

  async safetyNumber(mine: string, userId: number) {
    const pin = await this.get(userId);
    if (!pin) return undefined;
    return safetyNumber(
      { userId: this.me, accountKey: mine },
      { userId, accountKey: pin.refused ?? pin.key },
    );
  }
}
