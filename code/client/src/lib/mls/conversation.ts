/**
 * Conversations as MLS groups (RFC 9420), one leaf per device. One-to-one chats
 * are groups too. The cipher suite is a post-quantum hybrid (X-Wing).
 *
 * Every function returns the next state; nothing is mutated. MLS keys are used
 * once, so a caller must persist the new state before acting on the result.
 */
import {
  type ClientState,
  clientStateDecoder,
  clientStateEncoder,
  createApplicationMessage,
  createCommit,
  createGroup,
  decode,
  encode,
  generateKeyPackageWithKey,
  generateSignatureKeyPair,
  getCiphersuiteImpl,
  getGroupMembers,
  joinGroup,
  type KeyPackage,
  makeKeyPackageRef,
  mlsExporter,
  type MlsMessage,
  mlsMessageDecoder,
  mlsMessageEncoder,
  type PrivateKeyPackage,
  privateKeyPackageDecoder,
  privateKeyPackageEncoder,
  processMessage,
  type Proposal,
  type SignatureKeyPair,
  zeroOutUint8Array,
} from "ts-mls";
import {
  base64,
  copy,
  fromUtf8,
  pad,
  random,
  unbase64,
  unpad,
  utf8,
  type Bytes,
} from "./encoding.ts";
import {
  type AccountKey,
  authenticator,
  certifyDevice,
  type DeviceId,
  type PinStore,
  readCertificate,
  toCredential,
  verifyCertificate,
} from "./identity.ts";

export const CIPHERSUITE = "MLS_256_XWING_AES256GCM_SHA512_Ed25519";

const KEY_PACKAGE_SECONDS = BigInt(90 * 86400);

export interface Device extends DeviceId {
  signature: SignatureKeyPair;
  account: AccountKey;
}

export interface StoredKeyPackage {
  /** Published on the server; each one is used for a single join. */
  publicPackage: string;
  /** Stays on this device. */
  privatePackage: string;
}

let suite: ReturnType<typeof getCiphersuiteImpl> | undefined;
const cipherSuite = () => (suite ??= getCiphersuiteImpl(CIPHERSUITE));

async function context(pins: PinStore) {
  const auth = authenticator(pins);
  return {
    failures: auth.failures,
    mls: {
      cipherSuite: await cipherSuite(),
      authService: auth.service,
    },
  };
}

/** Surfaces why a device was refused instead of the library's generic error. */
async function guard<T>(
  pins: PinStore,
  work: (mls: Awaited<ReturnType<typeof context>>["mls"]) => Promise<T>,
) {
  const { mls, failures } = await context(pins);
  try {
    return await work(mls);
  } catch (err) {
    throw failures[0] ?? err;
  }
}

const wire = (message: MlsMessage) =>
  base64(encode(mlsMessageEncoder, message));

function parse(text: string) {
  const message = decode(mlsMessageDecoder, unbase64(text));
  if (!message) throw new Error("Malformed MLS message");
  return message;
}

export async function createDevice(
  account: AccountKey,
  userId: number,
): Promise<Device> {
  return {
    userId,
    deviceId: base64(random(16)),
    signature: await generateSignatureKeyPair(await cipherSuite()),
    account,
  };
}

/** One-time prekeys: lets others add this device while it is offline. */
export async function createKeyPackage(
  device: Device,
): Promise<StoredKeyPackage> {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const { publicPackage, privatePackage } = await generateKeyPackageWithKey({
    credential: toCredential(
      certifyDevice(device.account, device, device.signature.publicKey),
    ),
    signatureKeyPair: device.signature,
    cipherSuite: await cipherSuite(),
    lifetime: {
      notBefore: now - BigInt(3600),
      notAfter: now + KEY_PACKAGE_SECONDS,
    },
  });
  return {
    publicPackage: wire({
      version: 1,
      wireformat: 5,
      keyPackage: publicPackage,
    }),
    privatePackage: base64(encode(privateKeyPackageEncoder, privatePackage)),
  };
}

function readKeyPackage(text: string): KeyPackage {
  const message = parse(text);
  if (message.wireformat !== 5) throw new Error("Expected a key package");
  return message.keyPackage;
}

function readPrivate(text: string): PrivateKeyPackage {
  const value = decode(privateKeyPackageDecoder, unbase64(text));
  if (!value) throw new Error("Malformed private key package");
  return value;
}

/** The server chooses routing ids, so the group id inside MLS names the chat. */
const groupId = (chatId: number) =>
  utf8(`privy:chat:${chatId}:${base64(random(16))}`);

export function chatOf(state: ClientState) {
  const match = /^privy:chat:(\d+):/.exec(fromUtf8(state.groupContext.groupId));
  if (!match) throw new Error("Unknown group id");
  return Number(match[1]);
}

const keyPackageRef = async (keyPackage: KeyPackage) =>
  base64(await makeKeyPackageRef(keyPackage, (await cipherSuite()).hash));

/** What a key package claims, so it can be checked before it is used. */
export async function inspectKeyPackage(text: string) {
  const keyPackage = readKeyPackage(text);
  const certificate = readCertificate(keyPackage.leafNode.credential);
  if (!verifyCertificate(certificate, keyPackage.leafNode.signaturePublicKey)) {
    throw new Error("Key package from an uncertified device");
  }
  return { ...certificate, ref: await keyPackageRef(keyPackage) };
}

/** The key packages a welcome is addressed to. */
export function welcomeRefs(welcome: string) {
  const message = parse(welcome);
  if (message.wireformat !== 3) throw new Error("Expected a welcome");
  return message.welcome.secrets.map((s) => base64(s.newMember));
}

export async function createConversation(
  device: Device,
  chatId: number,
  pins: PinStore,
) {
  const own = await createKeyPackage(device);
  return guard(pins, (mls) =>
    createGroup({
      context: mls,
      groupId: groupId(chatId),
      keyPackage: readKeyPackage(own.publicPackage),
      privateKeyPackage: readPrivate(own.privatePackage),
    }),
  );
}

export interface Member extends DeviceId {
  leaf: number;
  accountKey: string;
}

/** Who can read the conversation, according to its cryptographic state. */
export function members(state: ClientState): Member[] {
  const result: Member[] = [];
  // leaves sit at the even positions of the ratchet tree
  for (let leaf = 0; leaf * 2 < state.ratchetTree.length; leaf++) {
    const node = state.ratchetTree[leaf * 2];
    if (node?.nodeType !== 1) continue;
    const { userId, deviceId, accountKey } = readCertificate(
      node.leaf.credential,
    );
    result.push({ leaf, userId, deviceId, accountKey });
  }
  if (result.length !== getGroupMembers(state).length) {
    throw new Error("Could not read the member list");
  }
  return result;
}

/** The public signing key the group lists for each device, by user and device. */
export function signatureKeys(state: ClientState) {
  const result = new Map<string, Bytes>();
  for (const m of members(state)) {
    const node = state.ratchetTree[m.leaf * 2];
    if (node?.nodeType !== 1) continue;
    result.set(`${m.userId}:${m.deviceId}`, new Uint8Array(node.leaf.signaturePublicKey));
  }
  return result;
}

/**
 * A reset replaces every device a person had, so two account keys for one
 * person in the same group can only mean that one of them is an impostor.
 */
function checked(state: ClientState) {
  const keys = new Map<number, string>();
  for (const m of members(state)) {
    if ((keys.get(m.userId) ?? m.accountKey) !== m.accountKey) {
      throw new Error(`Two different security keys for user ${m.userId}`);
    }
    keys.set(m.userId, m.accountKey);
  }
  return state;
}

export const isActive = (state: ClientState) =>
  state.groupActiveState.kind === "active";

export const epoch = (state: ClientState) => Number(state.groupContext.epoch);

export interface Commit {
  state: ClientState;
  /** Broadcast to existing members. */
  commit: string;
  /** Sent to the devices that were just added. */
  welcome?: string;
}

/**
 * Adds and removes devices in one step, which also gives every remaining member
 * fresh keys. With nothing to change it only refreshes keys.
 *
 * The returned state is valid only if the server accepts the commit for this
 * epoch; otherwise discard it, process the winning commit and try again.
 */
export async function change(
  state: ClientState,
  pins: PinStore,
  { add = [], remove = [] }: { add?: string[]; remove?: DeviceId[] },
): Promise<Commit> {
  const roster = members(state);
  const removals: Proposal[] = remove.map((target) => {
    const found = roster.find(
      (m) => m.userId === target.userId && m.deviceId === target.deviceId,
    );
    if (!found) throw new Error("That device is not in the conversation");
    return { proposalType: 3, remove: { removed: found.leaf } };
  });
  const additions: Proposal[] = add.map((text) => ({
    proposalType: 1,
    add: { keyPackage: readKeyPackage(text) },
  }));

  return guard(pins, async (mls) => {
    const result = await createCommit({
      context: mls,
      state,
      extraProposals: [...removals, ...additions],
      ratchetTreeExtension: true,
    });
    result.consumed.forEach(zeroOutUint8Array);
    return {
      state: checked(result.newState),
      commit: wire(result.commit),
      welcome: result.welcome && wire(result.welcome),
    };
  });
}

export async function join(
  welcome: string,
  keyPackage: StoredKeyPackage,
  chatId: number,
  pins: PinStore,
) {
  const message = parse(welcome);
  if (message.wireformat !== 3) throw new Error("Expected a welcome");
  const state = await guard(pins, (mls) =>
    joinGroup({
      context: mls,
      welcome: message.welcome,
      keyPackage: readKeyPackage(keyPackage.publicPackage),
      privateKeys: readPrivate(keyPackage.privatePackage),
    }),
  );
  if (chatOf(state) !== chatId) {
    throw new Error("The server delivered an invitation for another chat");
  }
  return checked(state);
}

export async function encryptMessage(state: ClientState, value: unknown) {
  const result = await createApplicationMessage({
    context: (await context(emptyPins)).mls,
    state,
    message: pad(utf8(JSON.stringify(value))),
  });
  result.consumed.forEach(zeroOutUint8Array);
  return { state: result.newState, message: wire(result.message) };
}

// sending checks no credentials, so it needs no pins
const emptyPins: PinStore = {
  get: async () => undefined,
  set: async () => undefined,
};

export interface MembershipChange {
  by: Member;
  added: Member[];
  removed: Member[];
}

export type Received =
  | { kind: "message"; state: ClientState; sender: Member; value: unknown }
  | { kind: "change"; state: ClientState; change: MembershipChange };

const same = (a: DeviceId) => (b: DeviceId) =>
  a.userId === b.userId && a.deviceId === b.deviceId;

/**
 * Processes a message or commit from the server. The sender is whoever signed it
 * inside MLS, never what the server says. Replayed messages throw.
 */
export async function receive(
  state: ClientState,
  text: string,
  pins: PinStore,
): Promise<Received> {
  const message = parse(text);
  if (message.wireformat !== 1 && message.wireformat !== 2) {
    throw new Error("Unexpected MLS message");
  }
  const before = members(state);
  return guard(pins, async (mls) => {
    const result = await processMessage({
      context: mls,
      state,
      message,
      // only members may change a group: nothing from outside is accepted
      callback: (incoming) => {
        const from =
          incoming.kind === "commit"
            ? incoming.senderLeafIndex
            : incoming.proposal.senderLeafIndex;
        return from === undefined ? "reject" : "accept";
      },
    });
    result.consumed.forEach(zeroOutUint8Array);
    const sender = before.find((m) => m.leaf === result.senderLeafIndex);
    if (!sender) throw new Error("Message from outside the conversation");

    if (result.kind === "applicationMessage") {
      return {
        kind: "message",
        state: result.newState,
        sender,
        value: JSON.parse(fromUtf8(unpad(result.message))),
      };
    }
    if (result.actionTaken !== "accept") {
      throw new Error("Rejected a change from outside the conversation");
    }
    const after = members(
      isActive(result.newState) ? checked(result.newState) : result.newState,
    );
    return {
      kind: "change",
      state: result.newState,
      change: {
        by: sender,
        added: after.filter((m) => !before.some(same(m))),
        removed: before.filter((m) => !after.some(same(m))),
      },
    };
  });
}

/** A secret only current members can derive, bound to the given purpose. */
export async function exportSecret(
  state: ClientState,
  label: string,
  purpose: string,
  length = 32,
): Promise<Bytes> {
  return copy(
    await mlsExporter(
      state.keySchedule.exporterSecret,
      label,
      utf8(purpose),
      length,
      await cipherSuite(),
    ),
  );
}

export const hpke = async () => (await cipherSuite()).hpke;

export const serialize = (state: ClientState): Bytes =>
  copy(encode(clientStateEncoder, state));

export function deserialize(bytes: Uint8Array): ClientState {
  // The decoded state points into the bytes it came from, and using secrets
  // wipes them. Without a copy, a commit the server turns down would leave the
  // saved state damaged.
  const state = decode(clientStateDecoder, copy(bytes));
  if (!state) throw new Error("Stored conversation state is damaged");
  return state;
}
