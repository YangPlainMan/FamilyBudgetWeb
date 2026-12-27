// AES-256-GCM backup encryption shared by backup.mjs and restore-backup.mjs.
//
// Format (JSON envelope, versioned):
//   {
//     "format": "familybudget-backup-v1-encrypted",
//     "version": 1,
//     "algorithm": "aes-256-gcm",
//     "kdf": { "name": "scrypt", "N": 16384, "r": 8, "p": 1, "salt": "<base64>" },
//     "iv": "<base64, 12 bytes>",
//     "tag": "<base64, 16 bytes>",
//     "data": "<base64 ciphertext>"
//   }
// A fresh random salt (16 bytes) and IV (12 bytes) are generated per backup.
// The format/version string is bound as AEAD additional authenticated data.

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync
} from 'node:crypto'

export const ENCRYPTED_BACKUP_FORMAT = 'familybudget-backup-v1-encrypted'
export const ENCRYPTED_BACKUP_VERSION = 1

const ALGORITHM = 'aes-256-gcm'
const KDF_NAME = 'scrypt'
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_LENGTH = 32
const SALT_LENGTH = 16
const IV_LENGTH = 12
const TAG_LENGTH = 16
const AAD = Buffer.from(
  `${ENCRYPTED_BACKUP_FORMAT}:v${ENCRYPTED_BACKUP_VERSION}`
)

const deriveKey = (passphrase, salt) =>
  scryptSync(passphrase, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024
  })

export const isEncryptedBackup = (value) =>
  Boolean(
    value &&
    typeof value === 'object' &&
    value.format === ENCRYPTED_BACKUP_FORMAT
  )

export const encryptBackup = (plaintext, passphrase) => {
  if (!passphrase) throw new Error('缺少备份口令')
  const salt = randomBytes(SALT_LENGTH)
  const iv = randomBytes(IV_LENGTH)
  const key = deriveKey(passphrase, salt)
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: TAG_LENGTH
  })
  cipher.setAAD(AAD)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    algorithm: ALGORITHM,
    kdf: {
      name: KDF_NAME,
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      salt: salt.toString('base64')
    },
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ciphertext.toString('base64')
  }
}

const decodeField = (value, field, expectedLength) => {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`加密备份缺少字段：${field}`)
  }
  const buffer = Buffer.from(value, 'base64')
  if (expectedLength && buffer.length !== expectedLength) {
    throw new Error(`加密备份字段长度无效：${field}`)
  }
  return buffer
}

export const decryptBackup = (envelope, passphrase) => {
  if (!passphrase) throw new Error('缺少备份口令')
  if (!isEncryptedBackup(envelope)) throw new Error('不是加密备份格式')
  if (envelope.version !== ENCRYPTED_BACKUP_VERSION) {
    throw new Error(`不支持的加密备份版本：${envelope.version}`)
  }
  if (envelope.algorithm !== ALGORITHM) {
    throw new Error(`不支持的加密算法：${envelope.algorithm}`)
  }
  if (!envelope.kdf || envelope.kdf.name !== KDF_NAME) {
    throw new Error('不支持的密钥派生方式')
  }
  // Reject unexpected scrypt costs from untrusted files.
  if (
    Number(envelope.kdf.N) !== SCRYPT_N ||
    Number(envelope.kdf.r) !== SCRYPT_R ||
    Number(envelope.kdf.p) !== SCRYPT_P
  ) {
    throw new Error('不支持的 scrypt 参数')
  }
  try {
    const salt = decodeField(envelope.kdf.salt, 'kdf.salt', SALT_LENGTH)
    const iv = decodeField(envelope.iv, 'iv', IV_LENGTH)
    const tag = decodeField(envelope.tag, 'tag', TAG_LENGTH)
    const data = decodeField(envelope.data, 'data')
    const key = deriveKey(passphrase, salt)
    const decipher = createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: TAG_LENGTH
    })
    decipher.setAAD(AAD)
    decipher.setAuthTag(tag)
    const plaintext = Buffer.concat([decipher.update(data), decipher.final()])
    return JSON.parse(plaintext.toString('utf8'))
  } catch {
    throw new Error('解密失败：备份口令错误或备份文件已损坏')
  }
}
