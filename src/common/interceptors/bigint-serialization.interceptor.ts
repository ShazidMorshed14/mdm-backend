/** Ensures `JSON.stringify` / Express `res.json()` can serialize Prisma BigInt fields. */
export function setupBigIntSerialization(): void {
  if (
    typeof (BigInt.prototype as { toJSON?: () => string }).toJSON === "function"
  ) {
    return;
  }
  Object.defineProperty(BigInt.prototype, "toJSON", {
    value: function (this: bigint) {
      return this.toString();
    },
    configurable: true,
  });
}
