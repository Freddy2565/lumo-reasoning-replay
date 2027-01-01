// Minimal stub for @protontech/crypto — only used so the module graph resolves
// in the standalone harness; the tests mock encryption/encryptionParams anyway.
export const CryptoProxy = {
    encryptMessage: async () => ({ message: new Uint8Array() }),
    decryptMessage: async () => new Uint8Array(),
};
export const decryptData = async () => ({ toBase64: () => '', toUint8Array: () => new Uint8Array() });
export const encryptData = async () => ({ toBase64: () => '', toUint8Array: () => new Uint8Array() });
export const exportKey = async () => new Uint8Array();
export const generateKey = async () => ({});
export const importKey = async () => ({});
export const uint8ArrayToUtf8String = (u: Uint8Array) => new TextDecoder().decode(u);
export const utf8StringToUint8Array = (s: string) => new TextEncoder().encode(s);
