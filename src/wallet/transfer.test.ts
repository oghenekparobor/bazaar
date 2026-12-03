import { describe, expect, it } from "vitest";
import { USDC_MINT } from "./balances";
import { addressProblem, transferInstructions } from "./transfer";

const A = "7v91N7iZ9mNicL8WfG6cgSCKyRXydQjLh6UYBWwm6y1Q", B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

describe("transfers", () => {
  it("refuses addresses that are not a wallet", () => {
    expect(addressProblem(B, A)).toBeNull();
    for (const bad of ["", "hello", A, USDC_MINT, "11111111111111111111111111111111", B.slice(0, 30)]) expect(addressProblem(bad, A)).toBeTruthy();
  });

  it("moves exactly the amounts asked for", async () => {
    const [make, usdc, sol] = await transferInstructions(A, B, 10.01, 0.05);
    expect(make.accounts!.length).toBe(6);
    const le = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset).getBigUint64(at, true);
    expect([usdc.data![0], le(usdc.data as Uint8Array, 1), usdc.data![9]]).toEqual([12, BigInt(10_010_000), 6]);
    expect(le(sol.data as Uint8Array, 4)).toBe(BigInt(50_000_000));
    expect(await transferInstructions(A, B, 0, 1)).toHaveLength(1);
  });
});
