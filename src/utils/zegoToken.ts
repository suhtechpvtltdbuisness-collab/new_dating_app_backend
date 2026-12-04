import crypto from "crypto";

/**
 * ZEGOCLOUD Token04, same layout as their official server assistant:
 * "04" + base64(expire int64 | iv length | iv | cipher length | AES-CBC cipher).
 */
export function generateToken04(
  appId: number,
  userId: string,
  serverSecret: string,
  ttlSeconds: number,
  payload = "",
): string {
  const ctime = Math.floor(Date.now() / 1000);
  const expire = ctime + ttlSeconds;
  const plain = JSON.stringify({
    app_id: appId,
    user_id: userId,
    nonce: crypto.randomInt(-2147483648, 2147483647),
    ctime,
    expire,
    payload,
  });

  const iv = Buffer.from(crypto.randomBytes(8).toString("hex"), "utf8"); // 16 bytes
  const cipher = crypto.createCipheriv("aes-256-cbc", Buffer.from(serverSecret, "utf8"), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);

  const head = Buffer.alloc(10);
  head.writeBigInt64BE(BigInt(expire), 0);
  head.writeUInt16BE(iv.length, 8);
  const size = Buffer.alloc(2);
  size.writeUInt16BE(encrypted.length, 0);

  return `04${Buffer.concat([head, iv, size, encrypted]).toString("base64")}`;
}
