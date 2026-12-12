// index.mjs: the Google no-backend PoC library (sign-in, user key store in app data, Sheets as database).
export const VERSION = 'v0.1.0';
export { GoogleApiError } from './errors.mjs';
export { createSession, SCOPES, SIGN_IN_SCOPES, TOKEN_HOSTS } from './token.mjs';
export { newUserKey, openUserKey, columnKey, encryptCell, decryptCell, isEncryptedCell, generateRecoveryPhrase, PBKDF2_ITERATIONS } from './keystore.mjs';
export { createAppData, KEY_FILE } from './appdata.mjs';
export { createSheets } from './sheets.mjs';
