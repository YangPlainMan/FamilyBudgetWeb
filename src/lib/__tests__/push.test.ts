import { describe, expect, it } from 'vitest'
import { VAPID_PUBLIC_KEY, urlBase64ToUint8Array } from '../push'

describe('web push helpers', () => {
  it('decodes the URL-safe base64 VAPID public key to an uncompressed P-256 point', () => {
    const bytes = urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(bytes).toHaveLength(65)
    expect(bytes[0]).toBe(0x04)
  })

  it('handles url-safe characters and missing padding', () => {
    // base64url of bytes [0xfb, 0xff, 0x01]
    const bytes = urlBase64ToUint8Array('-_8B')
    expect(Array.from(bytes)).toEqual([0xfb, 0xff, 0x01])
  })
})
