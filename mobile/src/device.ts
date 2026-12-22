import { AESEncryptionKey, AESSealedData, aesEncryptAsync, aesDecryptAsync, getRandomBytes, randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync } from 'expo-sqlite';
import type { Draft, LocalFile } from './contracts';

const hostScope = new URL(Constants.expoConfig?.extra?.apiOrigin || 'https://cropwatch-caraga.onrender.com');
const storageScope = hostScope.protocol.replace(':', '') + '.' + hostScope.host.replace(/[^a-zA-Z0-9.-]/g, '_');
const protectedOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
export const readSecret = (key: string) => SecureStore.getItemAsync(key, protectedOptions);
export const writeSecret = (key: string, value: string) => SecureStore.setItemAsync(key, value, protectedOptions);
export const dropSecret = (key: string) => SecureStore.deleteItemAsync(key, protectedOptions);
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (data: Uint8Array) => new TextDecoder().decode(data);
const dataDir = new Directory(Paths.document, 'cropwatch-encrypted-media-' + storageScope);
const tempDir = new Directory(Paths.cache, 'cropwatch-upload');
const root = () => dataDir.create({ intermediates: true, idempotent: true });
let opening: ReturnType<typeof openDatabaseAsync> | undefined;
const keys = new Map<string, Promise<AESEncryptionKey>>();

async function database() {
  opening ??= (async () => {
    const db = await openDatabaseAsync('cropwatch-' + storageScope + '.db');
    await db.execAsync(`
      pragma journal_mode=WAL;
      create table if not exists encrypted_drafts (
        owner text not null, id text not null, payload blob not null,
        primary key(owner,id)
      );
      create table if not exists encrypted_cache (
        owner text not null, key text not null, payload blob not null,
        primary key(owner,key)
      );
      create table if not exists encrypted_auth (id text primary key, payload blob not null);
    `);
    return db;
  })().catch(error => { opening = undefined; throw error; });
  return opening;
}

function deviceKey(account: string) {
  const present = keys.get(account);
  if (present) return present;
  const task = (async () => {
    const name = 'cropwatch.key.' + storageScope + '.' + account;
    const saved = await readSecret(name);
    if (saved) return AESEncryptionKey.import(saved, 'hex');
    const generated = await AESEncryptionKey.generate();
    await writeSecret(name, await generated.encoded('hex'));
    return generated;
  })().catch(error => { keys.delete(account); throw error; });
  keys.set(account, task);
  return task;
}

async function seal(account: string, label: string, bytes: Uint8Array) {
  const result = await aesEncryptAsync(bytes, await deviceKey(account), { additionalData: encode(label) });
  return result.combined();
}
async function open(account: string, label: string, bytes: Uint8Array) {
  const sealed = AESSealedData.fromCombined(bytes);
  const plaintext = await aesDecryptAsync(sealed, await deviceKey(account), {
    additionalData: encode(label), output: 'bytes',
  });
  const plaintextSize = sealed.combinedSize - sealed.ivSize - sealed.tagSize;
  // Some Android crypto providers return the full output buffer, including unused bytes.
  if (plaintext.byteLength < plaintextSize) throw new Error('The encrypted data is incomplete.');
  return plaintext.subarray(0, plaintextSize);
}
async function protectFile(account: string, label: string, bytes: Uint8Array, destination: File) {
  const directory = destination.parentDirectory;
  const tempName = randomUUID() + '.tmp';
  const pending = new File(directory, tempName);
  const protectedBytes = await seal(account, label, bytes);
  try {
    pending.create();
    await pending.write(protectedBytes);
    await pending.move(destination);
    if (!destination.exists || destination.size !== protectedBytes.length) {
      throw new Error('The encrypted attachment could not be saved. Keep the original file and try again.');
    }
  } catch (error) {
    // A native move can retarget the File handle. Only unlink the original temporary path.
    const incomplete = new File(directory, tempName);
    if (incomplete.exists) incomplete.delete();
    throw error;
  }
}

const missingAttachment = 'This saved file is missing from this device. Restore a synced copy or choose the file again.';

export function recoverAttachment(owner: string, item: LocalFile): LocalFile {
  const local = encryptedMedia(owner, item.id).exists;
  // An old account snapshot can lack the local flag even though this account still has the bytes.
  return { ...item, local, error: local || item.stageId ? undefined : missingAttachment };
}

export async function loadDrafts(owner: string) {
  const db = await database();
  const rows = await db.getAllAsync<{ id: string; payload: Uint8Array }>(
    'select id,payload from encrypted_drafts where owner=?', [owner],
  );
  const drafts = await Promise.all(rows.map(async row => {
    const draft = JSON.parse(decode(await open(owner, row.id, row.payload))) as Draft;
    const files = draft.files.map(item => recoverAttachment(owner, item));
    return { ...draft, files, status: draft.status === 'submitting' ? 'waiting' as const : draft.status };
  }));
  return drafts.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function storeDraft(owner: string, draft: Draft) {
  const db = await database();
  const payload = await seal(owner, draft.id, encode(JSON.stringify(draft)));
  await db.runAsync('insert into encrypted_drafts values(?,?,?) on conflict(owner,id) do update set payload=excluded.payload',
    [owner, draft.id, payload]);
}

const encryptedMedia = (owner: string, id: string) => new File(dataDir, owner + '-' + id + '.bin');
export async function holdFile(owner: string, asset: { uri: string; name: string; type: string; size: number }) {
  if (Paths.availableDiskSpace < Math.max(16 * 1024 ** 2, 3 * asset.size)) {
    throw new Error('Storage is low. Free space before adding this attachment.');
  }
  root();
  const id = randomUUID();
  const original = new File(asset.uri);
  const bytes = await original.bytes();
  if (!bytes.length || bytes.length !== asset.size) throw new Error('This file changed while it was being selected. Choose it again.');
  await protectFile(owner, id, bytes, encryptedMedia(owner, id));
  return { id, name: asset.name, type: asset.type, size: asset.size, local: true } satisfies LocalFile;
}
export function eraseFile(owner: string, item: LocalFile) {
  const file = encryptedMedia(owner, item.id);
  if (item.local && file.exists) file.delete();
}
export async function eraseDraft(owner: string, draft: Draft) {
  const db = await database();
  await db.runAsync('delete from encrypted_drafts where owner=? and id=?', [owner, draft.id]);
  for (const item of draft.files) eraseFile(owner, item);
}
// Keep the camera bridge's short-lived plaintext under the same crash cleanup
// policy as upload previews. holdFile encrypts the chosen photo before returning.
export async function withCameraPhoto(base64: string, work: (file: File) => Promise<void>) {
  const dir = new Directory(tempDir, randomUUID());
  dir.create({ intermediates: true });
  try {
    const photo = new File(dir, 'capture.jpg');
    photo.create();
    await photo.write(base64, { encoding: 'base64' });
    await work(photo);
  } finally {
    if (dir.exists) dir.delete();
  }
}

export async function withPlainFile<T>(owner: string, item: LocalFile, work: (file: File) => Promise<T>) {
  const encrypted = encryptedMedia(owner, item.id);
  if (!encrypted.exists) throw new Error(missingAttachment);
  if (Paths.availableDiskSpace < item.size + 4 * 1024 ** 2) {
    throw new Error('Storage is low. Free space to open this saved attachment.');
  }
  const dir = new Directory(tempDir, randomUUID());
  dir.create({ intermediates: true });
  const file = new File(dir, item.name.replace(/[^A-Za-z0-9_. -]/g, '_').replace(/^\.+/, '') || 'attachment');
  try {
    const bytes = await open(owner, item.id, await encrypted.bytes()).catch(() => {
      throw new Error('This saved attachment could not be opened. Choose the file again.');
    });
    if (bytes.length !== item.size) throw new Error('This saved attachment is incomplete. Choose the file again.');
    file.create();
    await file.write(bytes);
    return await work(file);
  } finally {
    if (dir.exists) dir.delete();
  }
}

export function clearUploadScratch() {
  if (tempDir.exists) tempDir.delete();
}
export function lockWorkspace(owner: string) {
  keys.delete(owner);
}
export const newRevokeKey = () => Array.from(getRandomBytes(32), byte => byte.toString(16).padStart(2, '0')).join('');

export const authStorage = {
  async getItem(name: string) {
    const row = await (await database()).getFirstAsync<{ payload: Uint8Array }>(
      'select payload from encrypted_auth where id=?', [name],
    );
    return row ? decode(await open('auth', name, row.payload)) : null;
  },
  async setItem(name: string, value: string) {
    const payload = await seal('auth', name, encode(value));
    await (await database()).runAsync('insert into encrypted_auth values(?,?) on conflict(id) do update set payload=excluded.payload', [name, payload]);
  },
  async removeItem(name: string) {
    await (await database()).runAsync('delete from encrypted_auth where id=?', [name]);
  },
};

export async function storeCache(owner: string, key: string, data: unknown) {
  const bytes = encode(JSON.stringify({ data, at: Date.now() }));
  if (bytes.length > 450_000) return;
  const payload = await seal(owner, 'cache:' + key, bytes);
  await (await database()).runAsync('insert into encrypted_cache values(?,?,?) on conflict(owner,key) do update set payload=excluded.payload',
    [owner,key,payload]);
}

export async function loadCache<T>(owner: string, key: string, ttl: number) {
  const row = await (await database()).getFirstAsync<{ payload:Uint8Array }>('select payload from encrypted_cache where owner=? and key=?',[owner,key]);
  if (!row) return;
  const record = JSON.parse(decode(await open(owner, 'cache:' + key, row.payload))) as { data:T; at:number };
  const age = Date.now()-record.at;
  return age >= 0 && age <= ttl ? record : undefined;
}

// A field draft is encrypted with its owner's key. Keep existing drafts across
// reauthentication only. FieldLens checks the live assignment and eligible day
// before restoring one. Explicit sign-out and denied access still clear everything.
export async function clearSessionCache(owner: string, reason: 'expired' | 'forbidden' | 'sign-out') {
  if (reason !== 'expired') return clearCache(owner);
  const db = await database();
  await db.runAsync("delete from encrypted_cache where owner=? and key not glob 'investigation:*'", [owner]);
}

export async function clearCache(owner: string, key?: string) {
  const db = await database();
  if (key) await db.runAsync('delete from encrypted_cache where owner=? and key=?',[owner,key]);
  else await db.runAsync('delete from encrypted_cache where owner=?',[owner]);
}
