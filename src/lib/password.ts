// Senhas guardadas como hash PBKDF2 (nunca em texto puro).
// Senhas antigas em texto puro continuam valendo e são convertidas no primeiro uso.
const PREFIX = 'pbkdf2';

const toHex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(buf as ArrayBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

async function derive(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100_000, hash: 'SHA-256' },
    key,
    256,
  );
  return toHex(bits);
}

export const isHashed = (stored: string) => stored.startsWith(`${PREFIX}$`);

export async function hashPassword(password: string): Promise<string> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  return `${PREFIX}$${salt}$${await derive(password, salt)}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  if (!isHashed(stored)) return stored === password;
  const [, salt, hash] = stored.split('$');
  return (await derive(password, salt)) === hash;
}
