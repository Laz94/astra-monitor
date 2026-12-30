import { concat, decoder, encoder, toHex } from './bytes';

/**
 * Шифрування обміну й резервних копій: AES-256-GCM із браузерного WebCrypto.
 * Формат шифротексту: 12 байтів IV, далі дані з міткою автентичності.
 */
const IV_BYTES = 12;
const KDF_ROUNDS = 600_000;
const BACKUP_MARK = 'ASTRA-BACKUP-1';

const sha256 = (t: string) => crypto.subtle.digest('SHA-256', encoder.encode(t));
const aesKey = (raw: BufferSource) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Тема виводиться з ключа односторонньо: із неї ключ не відновити. */
export const topicOf = async (key: string): Promise<string> =>
  `astra/${toHex(await sha256('t' + key)).slice(0, 32)}/`;
export const cipherOf = async (key: string): Promise<CryptoKey> => aesKey(await sha256('k' + key));

export async function seal(key: CryptoKey, data: unknown): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const text = encoder.encode(JSON.stringify(data));
  return concat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text)));
}

/** Кидає помилку, якщо ключ чужий або дані змінено дорогою. */
export async function open(key: CryptoKey, sealed: Uint8Array<ArrayBuffer>): Promise<any> {
  const iv = sealed.slice(0, IV_BYTES);
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed.slice(IV_BYTES));
  return JSON.parse(decoder.decode(text));
}

async function passwordKey(password: string, salt: BufferSource): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: KDF_ROUNDS },
    base,
    256,
  );
  return aesKey(bits);
}

const base64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
const unbase64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export const isBackup = (text: string): boolean => text.trimStart().startsWith(BACKUP_MARK);

/** Файл резервної копії: без пароля прочитати його неможливо, зокрема й авторам програми. */
export async function sealBackup(password: string, data: unknown): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const body = await seal(await passwordKey(password, salt), data);
  return `${BACKUP_MARK}\n${base64(salt)}\n${base64(body)}\n`;
}

export async function openBackup(password: string, text: string): Promise<any> {
  const [mark, salt, body] = text.trim().split(/\s+/);
  if (mark !== BACKUP_MARK || !salt || !body) throw new Error('Це не резервна копія Astra');
  try {
    return await open(await passwordKey(password, unbase64(salt)), unbase64(body));
  } catch {
    throw new Error('Неправильний пароль або файл пошкоджено');
  }
}
